import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Small JSON task store. Writes are serialized and atomic (temp file + rename)
 * so several tool calls can update it without losing records.
 */
export class TaskStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.writeQueue = Promise.resolve();
  }

  async readAll() {
    let text;
    try {
      text = await fsp.readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`任务记录文件损坏：${this.filePath}`);
    }
    if (data && typeof data === 'object' && data.tasks && typeof data.tasks === 'object') return data.tasks;
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
    return {};
  }

  async writeAll(tasks) {
    await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify({ version: 1, tasks }, null, 2);
    await fsp.writeFile(temp, payload, 'utf8');
    await fsp.rename(temp, this.filePath);
  }

  enqueue(work) {
    const run = this.writeQueue.then(work, work);
    // Keep the chain alive even if one caller fails.
    this.writeQueue = run.catch(() => {});
    return run;
  }

  async get(taskId) {
    const all = await this.readAll();
    return all[taskId] || null;
  }

  async list(limit = 20) {
    const all = await this.readAll();
    return Object.values(all)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, Math.max(1, limit));
  }

  async upsert(patch) {
    const taskId = String(patch.taskId || '');
    if (!taskId) throw new Error('upsert 需要 taskId');
    return this.enqueue(async () => {
      const all = await this.readAll();
      const now = new Date().toISOString();
      const existing = all[taskId] || {};
      const next = { ...existing, ...patch, taskId, updatedAt: now };
      if (!next.createdAt) next.createdAt = now;
      all[taskId] = next;
      await this.writeAll(all);
      return next;
    });
  }

  async remove(taskId) {
    return this.enqueue(async () => {
      const all = await this.readAll();
      const existed = Boolean(all[taskId]);
      delete all[taskId];
      await this.writeAll(all);
      return existed;
    });
  }
}
