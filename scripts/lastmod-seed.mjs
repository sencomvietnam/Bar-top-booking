#!/usr/bin/env node
/*
 * Gieo src/seo/lastmod.json MỘT LẦN từ lịch sử git, để sitemap có ngày đổi nội dung thật
 * ngay từ bản build đầu (không phải ngày build). Các bản build sau tự giữ ngày khi mã băm không đổi.
 *
 *   node scripts/lastmod-seed.mjs [--base <rev>] [--dry]
 *
 * Quy tắc:
 *  - Trang quán (bar, karaoke): ngày commit gần nhất (giờ VN) mà bản ghi quán trong content/data.json đổi,
 *    bỏ qua các trường không hiện trên trang (imageSeo, pin, sources…, như LM_SKIP trong src/build.mjs).
 *  - Trang tổng hợp (thành phố, khu vực, loại quán, trang chủ…): ngày lớn nhất của các trang quán và bài viết
 *    mà nó liên kết trong <main>.
 *  - Trang không liên kết tới quán/bài nào: ngày commit gần nhất vào src/ (không tính merge) tại --base.
 * Mã băm lấy từ chính bản build chạy trong script, nên bản build kế tiếp sẽ giữ nguyên các ngày này.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'src/seo/lastmod.json');
const LM_SKIP = ['imageSeo', 'hue', 'pin', 'sources', 'photoSources', 'source9lifeId', 'verify', 'wardFrom', 'segRank']; // giữ khớp src/build.mjs
const args = process.argv.slice(2);
const BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'HEAD';
const DRY = args.includes('--dry');

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30 });
const vnDay = iso => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const sig = v => JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k]) => !LM_SKIP.includes(k))));

// 1. Build vào thư mục tạm, lấy mã băm từng trang và danh sách liên kết.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lastmod-seed-'));
const infoFile = path.join(tmp, 'info.json');
execFileSync(process.execPath, ['src/build.mjs'], {
  cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, OUT_DIR: path.join(tmp, 'out'), LASTMOD_INFO: infoFile },
});
const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
const state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });

// 2. Ngày đổi gần nhất của từng quán theo lịch sử content/data.json.
const seen = new Map();
const commits = git('log', '--reverse', '--format=%H %cI', BASE, '--', 'content/data.json').trim().split('\n').map(l => l.split(' '));
for (const [h, ci] of commits) {
  let d;
  try { d = JSON.parse(git('show', `${h}:content/data.json`)); } catch { continue; }
  const day = vnDay(ci);
  for (const [kind, list] of [['bar', d.bars], ['ktv', d.ktv]]) for (const v of list || []) {
    if (v.id == null) continue;
    const k = `${kind}:${v.id}`, s = sig(v), o = seen.get(k);
    if (!o || o[0] !== s) seen.set(k, [s, day]);
  }
}
const srcDay = vnDay(git('log', '-1', '--no-merges', '--format=%cI', BASE, '--', 'src').trim());

// 3. Gán ngày.
const today = info.today, venueDay = {}, out = {}, by = { venue: 0, venueMiss: 0, hub: 0, none: 0 };
for (const [p, i] of Object.entries(info.pages)) if (i.venue) {
  const s = seen.get(i.venue);
  venueDay[p] = s ? s[1] : srcDay;
  s ? by.venue++ : by.venueMiss++;
}
for (const p of Object.keys(state)) {
  const i = info.pages[p] || {};
  let d = venueDay[p];
  if (!d) {
    const ds = (i.links || []).map(l => venueDay[l] || info.lastmod[l]).filter(Boolean).map(x => String(x).slice(0, 10));
    if (ds.length) { d = ds.sort().pop(); by.hub++; } else { d = srcDay; by.none++; }
  }
  out[p] = [d > today ? today : d, state[p][1]];
}

const txt = '{\n' + Object.keys(out).sort().map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(out[k])}`).join(',\n') + '\n}\n';
if (!DRY) fs.writeFileSync(FILE, txt);
const count = {};
for (const [d] of Object.values(out)) count[d] = (count[d] || 0) + 1;
console.log(`${commits.length} commit data.json, ngày src gần nhất ${srcDay}.`);
console.log(`Trang quán: ${by.venue} theo lịch sử, ${by.venueMiss} không tìm thấy (dùng ngày src). Trang tổng hợp: ${by.hub}. Không liên kết: ${by.none}.`);
console.log(Object.entries(count).sort().map(([d, n]) => `${d}: ${n}`).join('\n'));
console.log(DRY ? '(--dry: chưa ghi file)' : `Đã ghi ${path.relative(ROOT, FILE)} (${Object.keys(out).length} trang).`);
