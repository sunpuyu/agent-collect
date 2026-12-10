import http from 'node:http';
import { ALT_SUBMIT_PATH, DEFAULT_SUBMIT_PATH } from '../src/xing-api.js';

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

/**
 * Minimal mock of the Xing-Video gateway: submit, poll and file proxy.
 */
export async function startMockApi({
  apiKey = 'sk-test-1234567890',
  pollsBeforeSuccess = 1,
  primary404 = false,
  videoBytes = 'FAKE-MP4-DATA',
} = {}) {
  const state = {
    submissions: [],
    polls: new Map(),
    authHeaders: [],
  };
  let baseUrl = '';
  let counter = 0;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');

    if (req.method === 'GET' && url.pathname.startsWith('/v1/tasks/')) {
      const taskId = decodeURIComponent(url.pathname.slice('/v1/tasks/'.length));
      const auth = req.headers.authorization || '';
      state.authHeaders.push(auth);
      if (auth !== `Bearer ${apiKey}`) return sendJson(res, 401, { message: 'invalid api key' });

      if (taskId.startsWith('bad')) {
        return sendJson(res, 200, {
          output: { task_id: taskId, task_status: 'FAILED', code: 'InternalError', message: '算法回调数据处理异常' },
          request_id: `req-${taskId}`,
        });
      }

      const polls = (state.polls.get(taskId) || 0) + 1;
      state.polls.set(taskId, polls);
      if (polls <= pollsBeforeSuccess) {
        return sendJson(res, 200, {
          output: { task_id: taskId, task_status: 'RUNNING' },
          request_id: `req-${taskId}`,
        });
      }
      return sendJson(res, 200, {
        output: {
          task_id: taskId,
          task_status: 'SUCCEEDED',
          video_url: `${baseUrl}/files/${encodeURIComponent(taskId)}.mp4`,
          orig_prompt: 'mock prompt',
          actual_prompt: 'mock prompt extended',
        },
        request_id: `req-${taskId}`,
        usage: { duration: 5 },
      });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/files/')) {
      const body = Buffer.from(videoBytes);
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': body.length });
      return res.end(body);
    }

    if (req.method === 'POST' && (url.pathname === DEFAULT_SUBMIT_PATH || url.pathname === ALT_SUBMIT_PATH)) {
      if (primary404 && url.pathname === DEFAULT_SUBMIT_PATH) {
        return sendJson(res, 404, { message: 'route not found' });
      }
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${apiKey}`) return sendJson(res, 401, { message: 'invalid api key' });
      let body = {};
      try {
        body = JSON.parse(rawBody || '{}');
      } catch {
        return sendJson(res, 400, { message: 'invalid json' });
      }
      const taskId = `task-${++counter}`;
      state.submissions.push({ path: url.pathname, body, auth });
      return sendJson(res, 200, {
        output: { task_id: taskId, task_status: 'PENDING' },
        request_id: `req-${taskId}`,
      });
    }

    return sendJson(res, 404, { message: `no route: ${req.method} ${url.pathname}` });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    baseUrl,
    state,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
