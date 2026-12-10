import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { Studio } from '../src/studio.js';
import { TaskStore } from '../src/store.js';

test('Studio.wait times out without throwing or resubmitting', async () => {
  const api = {
    create: async () => {
      throw new Error('wait() must not submit a new task');
    },
    query: async () => ({
      taskId: 'task-running',
      status: 'RUNNING',
      videoUrl: '',
      code: '',
      message: '',
      usage: null,
      requestId: 'req-1',
    }),
  };
  const store = new TaskStore(`${os.tmpdir()}/xing-video-mcp-never-${process.pid}.json`);
  const studio = new Studio({ api, store, outputDir: os.tmpdir(), pollSeconds: 0.01 });

  const started = Date.now();
  const result = await studio.wait('task-running', { timeoutMs: 120, download: false });
  assert.equal(result.timedOut, true);
  assert.equal(result.remote.status, 'RUNNING');
  assert.ok(result.attempts >= 1);
  assert.ok(Date.now() - started < 3000);
  await store.remove('task-running').catch(() => {});
});
