import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig, readApiKey } from '../src/config.js';
import { buildServer } from '../src/server.js';
import { VERSION } from '../src/version.js';
import { startMockApi } from './mock-api.mjs';

const KEY = 'sk-test-1234567890';

let mock;

before(async () => {
  mock = await startMockApi({ apiKey: KEY, pollsBeforeSuccess: 1 });
});

after(async () => {
  await mock?.close();
});

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xing-video-mcp-it-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Connect a real MCP Client to the server through the SDK in-memory transport.
 * The server is built from a config produced by the same loadConfig() the stdio
 * entrypoint uses, with an explicit env object standing in for process.env.
 */
async function createPair({ env = {}, argv = [] } = {}) {
  const config = loadConfig({ argv, env });
  const logs = [];
  const logger = {
    info: (message) => logs.push(message),
    warn: (message) => logs.push(message),
    error: (message) => logs.push(message),
  };
  const { server } = buildServer({ config, version: 'test', logger });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'xing-video-mcp-test', version: '0.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    server,
    config,
    logs,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function parse(result) {
  const text = result.content?.find((item) => item.type === 'text')?.text;
  assert.ok(text, 'tool result should include text content');
  return JSON.parse(text);
}

function envFor(dataDir, extra = {}) {
  return {
    XING_VIDEO_API_KEY: KEY,
    XING_VIDEO_BASE_URL: mock.baseUrl,
    XING_VIDEO_DATA_DIR: dataDir,
    XING_VIDEO_POLL_SECONDS: '2',
    ...extra,
  };
}

test('loadConfig reads the key injected by the MCP client env', () => {
  const config = loadConfig({
    env: { XING_VIDEO_API_KEY: KEY, XING_VIDEO_BASE_URL: mock.baseUrl, XING_VIDEO_DATA_DIR: os.tmpdir() },
    argv: [],
  });
  assert.equal(config.baseUrl, mock.baseUrl);
  assert.deepEqual(readApiKey(config), { key: KEY, source: 'env:XING_VIDEO_API_KEY' });
});

test('package metadata points at the bundled standalone entry', async () => {
  const pkg = JSON.parse(await fsp.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.main, 'dist/index.mjs');
  assert.equal(pkg.bin['xing-video-mcp'], 'dist/index.mjs');
  assert.ok(pkg.files.includes('dist'));
});

test('loadConfig accepts TELEAI_API_KEY as an alias', () => {
  const config = loadConfig({ env: { TELEAI_API_KEY: KEY }, argv: [] });
  assert.equal(readApiKey(config).source, 'env:TELEAI_API_KEY');
});

test('loadConfig ignores an empty --key-file argument', () => {
  const config = loadConfig({ env: {}, argv: ['--key-file'] });
  assert.equal(config.keyFile, '');
  assert.equal(readApiKey(config), null);
});

test('tools/list exposes the six Xing-Video tools', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const { tools } = await pair.client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    [
      'xing_video_download',
      'xing_video_generate',
      'xing_video_key_status',
      'xing_video_list',
      'xing_video_status',
      'xing_video_wait',
    ],
  );
  for (const tool of tools) assert.ok(tool.description, `${tool.name} should have a description`);
});

test('key status reports env injection without leaking the key', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const data = parse(await pair.client.callTool({ name: 'xing_video_key_status', arguments: {} }));
  assert.equal(data.configured, true);
  assert.equal(data.source, 'env:XING_VIDEO_API_KEY');
  assert.equal(data.model, 'Xing-Video2.1');
  assert.ok(!JSON.stringify(data).includes(KEY));
  assert.ok(!pair.logs.join('\n').includes(KEY));
});

test('generate then wait downloads the mp4 into the output directory', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const generated = parse(
    await pair.client.callTool({
      name: 'xing_video_generate',
      arguments: { prompt: '一只橘猫在草地上奔跑，阳光明媚', resolution: '480P', duration: 5 },
    }),
  );
  assert.equal(generated.ok, true);
  assert.match(generated.taskId, /^task-\d+$/);
  assert.equal(generated.status, 'PENDING');
  assert.deepEqual(generated.warnings, []);

  const waited = parse(
    await pair.client.callTool({
      name: 'xing_video_wait',
      arguments: { task_id: generated.taskId, timeout_seconds: 30 },
    }),
  );
  assert.equal(waited.ok, true);
  assert.equal(waited.timedOut, false);
  assert.equal(waited.status, 'SUCCEEDED');
  assert.ok(waited.localFile.endsWith('.mp4'));
  assert.equal(await fsp.readFile(waited.localFile, 'utf8'), 'FAKE-MP4-DATA');

  const status = parse(
    await pair.client.callTool({ name: 'xing_video_status', arguments: { task_id: generated.taskId } }),
  );
  assert.equal(status.status, 'SUCCEEDED');
  assert.equal(status.localFile, waited.localFile);

  const stored = JSON.parse(await fsp.readFile(path.join(dataDir, 'tasks.json'), 'utf8'));
  assert.ok(stored.tasks[generated.taskId]);
  assert.ok(!pair.logs.join('\n').includes(KEY));
});

test('last-frame submission returns the known-issue warning', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const data = parse(
    await pair.client.callTool({
      name: 'xing_video_generate',
      arguments: {
        prompt: '首尾帧测试',
        first_frame_url: 'https://cdn.example.com/first.png',
        last_frame_url: 'https://cdn.example.com/last.png',
      },
    }),
  );
  assert.equal(data.ok, true);
  assert.ok(data.warnings.some((item) => item.includes('last_frame')));
  assert.ok(data.warnings.some((item) => item.includes('InternalError')));
  assert.equal(mock.state.submissions.at(-1).body.input.media.length, 2);
});

test('invalid image url is rejected before any paid request', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const before = mock.state.submissions.length;
  const result = await pair.client.callTool({
    name: 'xing_video_generate',
    arguments: { prompt: '无效 URL', first_frame_url: 'not-a-url' },
  });
  assert.equal(result.isError, true);
  const text = result.content.find((item) => item.type === 'text')?.text || '';
  assert.match(text, /http/i);
  assert.equal(mock.state.submissions.length, before);
});

test('failed remote task surfaces code and message', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  const data = parse(
    await pair.client.callTool({ name: 'xing_video_status', arguments: { task_id: 'bad-task' } }),
  );
  assert.equal(data.status, 'FAILED');
  assert.equal(data.error.code, 'InternalError');
  assert.match(data.error.message, /算法回调数据处理异常/);
});

test('list returns locally stored tasks', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({ env: envFor(dataDir) });
  t.after(() => pair.close());

  await pair.client.callTool({ name: 'xing_video_generate', arguments: { prompt: '任务 A' } });
  await pair.client.callTool({ name: 'xing_video_generate', arguments: { prompt: '任务 B' } });

  const data = parse(await pair.client.callTool({ name: 'xing_video_list', arguments: {} }));
  assert.equal(data.ok, true);
  assert.ok(data.count >= 2);
  assert.equal(data.outputDir, path.join(dataDir, 'videos'));
  assert.ok(data.tasks.every((item) => item.taskId && item.status));
});

test('missing key gives setup instructions and sends no request', async (t) => {
  const dataDir = await tempDir(t);
  const pair = await createPair({
    env: { XING_VIDEO_BASE_URL: mock.baseUrl, XING_VIDEO_DATA_DIR: dataDir },
  });
  t.after(() => pair.close());

  const status = parse(await pair.client.callTool({ name: 'xing_video_key_status', arguments: {} }));
  assert.equal(status.configured, false);
  assert.match(status.hint, /XING_VIDEO_API_KEY/);

  const before = mock.state.submissions.length;
  const result = await pair.client.callTool({ name: 'xing_video_generate', arguments: { prompt: '没有 key' } });
  assert.equal(result.isError, true);
  assert.match(parse(result).error, /XING_VIDEO_API_KEY/);
  assert.equal(mock.state.submissions.length, before);
});

test('key-file fallback works and never appears in logs', async (t) => {
  const dataDir = await tempDir(t);
  const keyFile = path.join(dataDir, 'key.txt');
  await fsp.writeFile(keyFile, `${KEY}\n`, 'utf8');
  const pair = await createPair({
    env: {
      XING_VIDEO_BASE_URL: mock.baseUrl,
      XING_VIDEO_DATA_DIR: dataDir,
      XING_VIDEO_POLL_SECONDS: '2',
    },
    argv: ['--key-file', keyFile],
  });
  t.after(() => pair.close());

  const status = parse(await pair.client.callTool({ name: 'xing_video_key_status', arguments: {} }));
  assert.equal(status.configured, true);
  assert.equal(status.source, 'key-file');

  const generated = parse(
    await pair.client.callTool({ name: 'xing_video_generate', arguments: { prompt: 'key 文件测试' } }),
  );
  assert.equal(generated.ok, true);
  assert.ok(!pair.logs.join('\n').includes(KEY));
});
