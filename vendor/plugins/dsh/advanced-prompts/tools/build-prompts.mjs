// Regenerate client.js from a prompts markdown file.
// Usage: node tools/build-prompts.mjs [path/to/prompts.md]
// Default source: ../prompts.md (the copy shipped with this plugin).
// Point it at your live collection, e.g.
//   node tools/build-prompts.mjs "C:\Users\sunpu\Downloads\AI高级提示词合集.md"
// then reinstall / reload the plugin so the new client.js is picked up.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const source = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'prompts.md');
const template = fs.readFileSync(path.join(root, 'client.template.js'), 'utf8');
const lines = fs.readFileSync(source, 'utf8').split(/\r?\n/);

const SKIP = new Set(['目录', '使用建议']);
const prompts = [];
let current = null;

const flush = () => {
  if (!current) return;
  if (current.body) prompts.push(current);
  current = null;
};

for (const line of lines) {
  const heading = /^##\s+(.+?)\s*$/.exec(line);
  if (heading) {
    flush();
    let name = heading[1].replace(/^\d+\.\s*/, '').replace(/^附：/, '').trim();
    if (SKIP.has(name)) { current = null; continue; }
    current = { id: 'p' + (prompts.length + 1), name, body: '', scene: '' };
    continue;
  }
  if (!current) continue;
  const original = /^\*\*提示词原文\*\*：(.*)$/.exec(line);
  const quote = /^>\s?(.*)$/.exec(line);
  const scene = /^\*\*适用场景\*\*：(.*)$/.exec(line);
  if (original) current.body = original[1].trim();
  else if (quote && !current.body) current.body = quote[1].trim();
  if (scene) current.scene = scene[1].trim();
}
flush();

// Menu order: put the alignment opener (in-your-own-words) first.
const opener = prompts.findIndex((p) => p.name === 'in-your-own-words');
if (opener > 0) prompts.unshift(prompts.splice(opener, 1)[0]);
prompts.forEach((p, i) => { p.id = 'p' + (i + 1); });

if (prompts.length === 0) {
  console.error('No prompts parsed from ' + source);
  process.exit(1);
}
const out = template.replace('__PROMPTS__', JSON.stringify(prompts, null, 2));
fs.writeFileSync(path.join(root, 'client.js'), out);
console.log('Wrote client.js with ' + prompts.length + ' prompts from ' + source);
for (const p of prompts) console.log('  ' + p.id + ' ' + p.name);
