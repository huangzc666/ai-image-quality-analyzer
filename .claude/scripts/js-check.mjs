#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────
// js-check.mjs — PostToolUse hook：编辑 .js 后即时语法检查
// 从 stdin 读 hook JSON，取 file_path，若是 .js 跑 node --check
// 失败时 stderr 输出红字提示，退出码 2（hook 会把 stderr 反馈给 Claude）
// ─────────────────────────────────────────────────────────────────────────
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const RED = '\x1b[31m', RST = '\x1b[0m';

// 读 stdin（hook 传入 JSON）
let raw = '';
try {
  raw = fs.readFileSync(0, 'utf8');
} catch { process.exit(0); } // 无 stdin 直接放行

let file;
try {
  const j = JSON.parse(raw);
  file = j.tool_input?.file_path;
} catch { process.exit(0); } // 解析失败放行

if (!file || !file.endsWith('.js')) process.exit(0);

const r = spawnSync('node', ['--check', file]);
if (r.status !== 0) {
  const err = r.stderr.toString().split('\n').filter(Boolean).slice(0, 3).join('\n');
  process.stderr.write(`${RED}⚠ JS 语法错误（${file}）：${RST}\n${err}\n`);
  process.exit(2); // 非 0 退出码 → hook 把 stderr 反馈给 Claude，促使修复
}
process.exit(0);
