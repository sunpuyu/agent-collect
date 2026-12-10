/** 终端输出：中文表格按双宽字符对齐，不引入依赖。 */
const FULL_WIDTH = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u;

export function width(str) {
  let w = 0;
  for (const ch of String(str)) w += FULL_WIDTH.test(ch) ? 2 : 1;
  return w;
}

export function pad(str, targetWidth) {
  const s = String(str ?? '');
  const diff = targetWidth - width(s);
  return diff > 0 ? s + ' '.repeat(diff) : s;
}

export function table(headers, rows) {
  const all = [headers, ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((r) => width(r[i] ?? ''))));
  const line = (r) => r.map((c, i) => pad(c ?? '', widths[i])).join('  ').trimEnd();
  return [line(headers), widths.map((w) => '-'.repeat(w)).join('  '), ...rows.map(line)].join('\n');
}

export const ok = (msg) => `  ✓ ${msg}`;
export const warn = (msg) => `  ! ${msg}`;
export const bad = (msg) => `  ✗ ${msg}`;
export const info = (msg) => `  · ${msg}`;
