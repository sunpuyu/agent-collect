import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Durable task list kept in one JSON file. Writes are serialized and atomic
 * (temp file + rename) so a crash cannot leave a truncated record set.
 */
export class TaskStore {
  constructor(file) {
    this.file = file;
    this.tasks = new Map();
    this.loaded = false;
    this.writing = Promise.resolve();
  }

  async load() {
    if (this.loaded) return this;
    try {
      const text = await fsp.readFile(this.file, 'utf8');
      const data = JSON.parse(text);
      for (const task of data?.tasks ?? []) this.tasks.set(task.id, task);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        // A corrupt file must not stop the plugin; keep a copy for inspection.
        try {
          await fsp.rename(this.file, `${this.file}.corrupt-${Date.now()}`);
        } catch {
          /* ignore */
        }
      }
    }
    this.loaded = true;
    return this;
  }

  list() {
    return [...this.tasks.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  get(id) {
    return this.tasks.get(id);
  }

  async upsert(task) {
    this.tasks.set(task.id, task);
    await this.flush();
    return task;
  }

  async remove(id) {
    const existed = this.tasks.delete(id);
    if (existed) await this.flush();
    return existed;
  }

  flush() {
    this.writing = this.writing
      .catch(() => {
        /* a failed write must not poison later writes */
      })
      .then(() => this.write());
    return this.writing;
  }

  async write() {
    const data = JSON.stringify({ version: 1, tasks: this.list() }, null, 2);
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.${process.pid}.tmp`;
    await fsp.writeFile(temp, data, 'utf8');
    await fsp.rename(temp, this.file);
  }
}
