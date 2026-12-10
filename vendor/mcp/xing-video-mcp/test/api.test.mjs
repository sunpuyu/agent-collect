import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ALT_SUBMIT_PATH, XingVideoApi, XingVideoError } from '../src/xing-api.js';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeApi(fetchImpl, overrides = {}) {
  return new XingVideoApi({
    baseUrl: 'https://example.test',
    getApiKey: async () => 'sk-unit-test-000000',
    fetchImpl,
    ...overrides,
  });
}

test('buildBody: text-to-video keeps ratio and parameters', () => {
  const api = makeApi(async () => jsonResponse({}));
  const body = api.buildBody({
    prompt: '一只猫在草地上奔跑',
    resolution: '480p',
    ratio: '9:16',
    duration: 8,
    seed: -1,
    promptExtend: false,
    watermark: true,
  });
  assert.equal(body.model, 'Xing-Video2.1');
  assert.deepEqual(body.input, { prompt: '一只猫在草地上奔跑' });
  assert.deepEqual(body.parameters, {
    resolution: '480P',
    ratio: '9:16',
    duration: 8,
    seed: -1,
    prompt_extend: false,
    watermark: true,
  });
});

test('buildBody: images drop ratio and add media entries', () => {
  const api = makeApi(async () => jsonResponse({}));
  const body = api.buildBody({
    prompt: '镜头推进',
    firstFrameUrl: 'https://cdn.example.com/a.png',
    lastFrameUrl: 'https://cdn.example.com/b.png',
    ratio: '9:16',
    resolution: '720P',
  });
  assert.equal(body.parameters.ratio, undefined);
  assert.equal(body.parameters.resolution, '720P');
  assert.deepEqual(body.input.media, [
    { type: 'first_frame', url: 'https://cdn.example.com/a.png' },
    { type: 'last_frame', url: 'https://cdn.example.com/b.png' },
  ]);
});

test('buildBody: rejects invalid input', () => {
  const api = makeApi(async () => jsonResponse({}));
  assert.throws(() => api.buildBody({ prompt: '' }), XingVideoError);
  assert.throws(() => api.buildBody({ prompt: 'x'.repeat(5001) }), /prompt 过长/);
  assert.throws(() => api.buildBody({ prompt: '中'.repeat(2501) }), /中文最多 2500/);
  assert.throws(() => api.buildBody({ prompt: 'x', duration: 4 }), /5 到 15/);
  assert.throws(() => api.buildBody({ prompt: 'x', seed: -2 }), /seed/);
  assert.throws(() => api.buildBody({ prompt: 'x', firstFrameUrl: 'ftp://example.com/a.png' }), /http/);
});

test('create: falls back to the alternate submit route on 404', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/xingchenVideoGen/')) return jsonResponse({ message: 'not found' }, 404);
    return jsonResponse({ output: { task_id: 'task-alt', task_status: 'PENDING' }, request_id: 'req-alt' });
  };
  const api = makeApi(fetchImpl);
  const created = await api.create({ prompt: 'hello' });
  assert.equal(created.taskId, 'task-alt');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].endsWith(ALT_SUBMIT_PATH));
  assert.equal(calls[1], 'https://example.test' + ALT_SUBMIT_PATH);
});

test('create: surfaces business errors from HTTP 200 payloads', async () => {
  const api = makeApi(async () => jsonResponse({ code: 'InvalidParameter', message: 'prompt 不合法' }));
  await assert.rejects(() => api.create({ prompt: 'hello' }), (error) => {
    assert.equal(error.code, 'InvalidParameter');
    assert.match(error.message, /prompt 不合法/);
    return true;
  });
});

test('query: maps task output fields', async () => {
  let seenUrl = '';
  const api = makeApi(async (url) => {
    seenUrl = String(url);
    return jsonResponse({
      output: {
        task_id: 'task-1',
        task_status: 'succeeded',
        video_url: '/file/task-1.mp4',
        orig_prompt: 'p1',
        actual_prompt: 'p2',
      },
      request_id: 'req-1',
      usage: { duration: 5 },
    });
  });
  const remote = await api.query('task-1');
  assert.equal(seenUrl, 'https://example.test/v1/tasks/task-1');
  assert.equal(remote.status, 'SUCCEEDED');
  assert.equal(remote.videoUrl, '/file/task-1.mp4');
  assert.equal(remote.actualPrompt, 'p2');
  assert.deepEqual(remote.usage, { duration: 5 });
});

test('download: retries with the API key when the proxy answers 401', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xing-video-mcp-'));
  const destination = path.join(dir, 'video.mp4');
  const attempts = [];
  const fetchImpl = async (url, init = {}) => {
    attempts.push(init.headers || {});
    if (attempts.length === 1) return new Response('denied', { status: 401 });
    return new Response(Buffer.from('video-bytes'));
  };
  const api = makeApi(fetchImpl);
  const result = await api.download('task-1', '/file/task-1.mp4', destination);
  assert.equal(result.bytes, 'video-bytes'.length);
  assert.equal(await fsp.readFile(destination, 'utf8'), 'video-bytes');
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].Authorization, undefined);
  assert.match(attempts[1].Authorization, /^Bearer sk-unit-test/);
  await fsp.rm(dir, { recursive: true, force: true });
});
