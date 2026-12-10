/** 本机安装记录：~/.agent-collect/state.json，不进 git。 */
import fs from 'node:fs';
import path from 'node:path';
import { stateDir, statePath } from './paths.mjs';

export function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return { version: 1, entries: {} };
  }
}

export function writeState(state) {
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

export function recordInstall(id, detail) {
  const state = readState();
  state.entries = state.entries || {};
  state.entries[id] = { at: new Date().toISOString(), ...detail };
  writeState(state);
  return state;
}

export function clearInstall(id) {
  const state = readState();
  if (state.entries) delete state.entries[id];
  writeState(state);
}

export function statePathForDisplay() {
  return path.relative(process.cwd(), statePath) || statePath;
}
