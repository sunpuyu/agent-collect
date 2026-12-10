#!/usr/bin/env node
/**
 * 清洗 cc-switch 备份库里的明文凭据。
 *
 * 为什么需要：cc-switch 每次启动会往 ~/.cc-switch/backups/ 写一份 db 快照，
 * 里面是 MCP 的 env、provider 的 api key、settings 里的 token——全是明文，而且永不清理。
 * 本脚本把值替换成 REDACTED，再 VACUUM 把空闲页清掉，结构保留、凭据清除。
 *
 * 用法：
 *   node tools/ac/scripts/scrub-cc-switch-backups.mjs            # 只体检，列出哪些文件含明文
 *   node tools/ac/scripts/scrub-cc-switch-backups.mjs --apply    # 就地清洗（先自己备份整个目录更保险）
 *
 * 依赖 Node 内置的 node:sqlite（Node ≥ 22.5），不需要装包。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const SK = /\bsk-[A-Za-z0-9_-]{20,}/g;
const SENSITIVE_KEY = /(api[_-]?key|apikey|token|secret|password|authorization|auth[_-]?key)/i;
const ENV_NAME = /^[A-Z][A-Z0-9_]{2,}$/; // 变量名不是密钥
const backupDir = path.join(os.homedir(), '.cc-switch', 'backups');
const apply = process.argv.includes('--apply');

const { DatabaseSync } = await import('node:sqlite');

function scrubJson(value, stats) {
  if (Array.isArray(value)) return value.map((v) => scrubJson(v, stats));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && SENSITIVE_KEY.test(k) && v.length >= 16 && !ENV_NAME.test(v)) {
        out[k] = 'REDACTED';
        stats.fields++;
      } else {
        out[k] = scrubJson(v, stats);
      }
    }
    return out;
  }
  if (typeof value === 'string') {
    const replaced = value.replace(SK, 'REDACTED');
    if (replaced !== value) stats.sk++;
    return replaced;
  }
  return value;
}

function scrubString(v, stats) {
  let out = v.replace(SK, (m) => {
    stats.sk++;
    return 'REDACTED';
  });
  const head = out.trimStart()[0];
  if (head === '{' || head === '[') {
    try {
      out = JSON.stringify(scrubJson(JSON.parse(out), stats));
    } catch {
      /* 不是完整 JSON，字符串替换已经做过 */
    }
  }
  return out;
}

function countSecrets(file) {
  const latin = fs.readFileSync(file).toString('latin1');
  return (latin.match(SK) || []).length;
}

function scrub(file) {
  const db = new DatabaseSync(file);
  const stats = { sk: 0, fields: 0 };
  let updated = 0;
  const tables = db.prepare("select name from sqlite_master where type='table'").all().map((t) => t.name);
  for (const t of tables) {
    for (const c of db.prepare(`pragma table_info(${t})`).all()) {
      let rows;
      try {
        rows = db.prepare(`select rowid as rid, ${JSON.stringify(c.name)} as v from ${t}`).all();
      } catch {
        continue; // 有些表带巨大的整数列，单列查询更稳
      }
      const stmt = db.prepare(`update ${t} set ${JSON.stringify(c.name)} = ? where rowid = ?`);
      for (const r of rows) {
        if (typeof r.v !== 'string') continue;
        const next = scrubString(r.v, stats);
        if (next !== r.v) {
          stmt.run(next, r.rid);
          updated++;
        }
      }
    }
  }
  db.exec('VACUUM');
  const check = db.prepare('pragma integrity_check').get();
  db.close();
  return { updated, stats, integrity: Object.values(check)[0], left: countSecrets(file) };
}

if (!fs.existsSync(backupDir)) {
  console.log(`没有备份目录：${backupDir}`);
  process.exit(0);
}

const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db')).map((f) => path.join(backupDir, f));
if (!files.length) {
  console.log('备份目录里没有 .db 文件。');
  process.exit(0);
}

let total = 0;
for (const file of files) {
  const before = countSecrets(file);
  total += before;
  if (!before) {
    console.log(`✓ ${path.basename(file)}  没有明文密钥`);
    continue;
  }
  if (!apply) {
    console.log(`! ${path.basename(file)}  含 ${before} 处明文密钥（加 --apply 清洗）`);
    continue;
  }
  const res = scrub(file);
  console.log(
    `${res.left ? '✗' : '✓'} ${path.basename(file)}  改了 ${res.updated} 个值（sk ${res.stats.sk}、敏感字段 ${res.stats.fields}），integrity=${res.integrity}，残留 ${res.left}`,
  );
}

if (!apply && total) {
  console.log(`\n共 ${total} 处。确认后运行：node tools/ac/scripts/scrub-cc-switch-backups.mjs --apply`);
} else if (!apply) {
  console.log('\n都很干净。');
}
