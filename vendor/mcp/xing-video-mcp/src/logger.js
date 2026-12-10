import { redact } from './redact.js';

/**
 * Logs go to stderr only: stdout is reserved for the MCP stdio protocol.
 */
export function createLogger({ name = 'xing-video-mcp', extraSecrets = [] } = {}) {
  const write = (level, message) => {
    const line = `[${name}] ${new Date().toISOString()} ${level} ${redact(message, extraSecrets)}`;
    process.stderr.write(`${line}\n`);
  };
  return {
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  };
}
