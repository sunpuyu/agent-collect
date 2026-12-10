#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig, missingKeyMessage, readApiKey } from './config.js';
import { createLogger } from './logger.js';
import { buildServer } from './server.js';
import { VERSION } from './version.js';

const config = loadConfig();
const logger = createLogger();

let keyState = 'missing';
try {
  const found = readApiKey(config);
  if (found) keyState = found.source;
} catch (error) {
  keyState = 'error';
  logger.error(`读取 key 失败：${error.message}`);
}

const { server } = buildServer({ config, version: VERSION, logger });
const transport = new StdioServerTransport();
await server.connect(transport);

logger.info(
  `v${VERSION} ready (key=${keyState}, base=${config.baseUrl}, model=${config.model}, data=${config.dataDir})`,
);
if (keyState === 'missing' || keyState === 'error') logger.warn(missingKeyMessage(config));

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    logger.info(`收到 ${signal}，退出`);
    try {
      await server.close();
    } catch {
      // Best-effort shutdown.
    }
    process.exit(0);
  });
}

process.on('unhandledRejection', (reason) => {
  logger.error(`unhandledRejection: ${reason?.stack || reason}`);
});
process.on('uncaughtException', (error) => {
  logger.error(`uncaughtException: ${error?.stack || error}`);
});
