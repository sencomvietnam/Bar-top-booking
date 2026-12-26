// Báo cho Bing, Yandex và các công cụ dùng IndexNow biết trang nào mới hoặc vừa đổi.
// Dùng: node src/indexnow.mjs all            → gửi toàn bộ trang trong sitemap
//       node src/indexnow.mjs --git A B      → gửi mọi trang đổi nội dung giữa 2 commit (CI dùng HEAD~1 HEAD)
//       node src/indexnow.mjs file1 ...      → gửi các file html đã đổi (đường dẫn trong repo)
//       thêm --thu                           → chỉ in danh sách URL, không gửi
// Không cắt bớt: gửi đủ mọi URL, chia lô tối đa 10.000 URL mỗi lần (giới hạn của IndexNow).
// --git bỏ qua trang chỉ đổi mã ?v= (build nào cũng đổi mã này ở mọi trang) và trang noindex cả trước lẫn sau khi đổi.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/config.json'), 'utf8'));
const SITE = CFG.siteUrl.replace(/\/$/, '');
const LO = 10000;
const keyFile = fs.readdirSync(path.join(ROOT, 'public')).find(f => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) { console.log('Chưa có file khoá IndexNow, bỏ qua.'); process.exit(0); }
const key = keyFile.replace('.txt', '');
const THU = process.argv.includes('--thu');
const args = process.argv.slice(2).filter(a => a !== '--thu');
// File html không phải trang web: trang 404, khu quản trị/viết bài, file nguồn.
const BO = /^(404\.html|quan-ly|viet-bai|mau-bia|huy-hieu\/x|src\/|content\/|scripts\/|public\/|node_modules\/|\.github\/)/;
const toUrl = f => `${SITE}/${f.replace(/^\.\//, '').replace(/index\.html$/, '')}`;
const NOINDEX = /<meta name="robots" content="[^"]*noindex/i;

function git(...a) {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
}
// Đọc nhiều file ở các commit trong một lần gọi git.
function readBlobs(specs) {
  const r = spawnSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: specs.join('\n') + '\n', maxBuffer: 1 << 30 });
  const buf = r.stdout, out = [];
  let i = 0;
  for (let k = 0; k < specs.length; k++) {
    const nl = buf.indexOf(10, i), head = buf.toString('utf8', i, nl).split(' ');
    if (head[1] === 'missing') { out.push(null); i = nl + 1; continue; }
    const n = +head[2];
    out.push(buf.toString('utf8', nl + 1, nl + 1 + n));
    i = nl + 1 + n + 1;
  }
  return out;
}

let urls = [];
if (args[0] === 'all') {
  // sitemap.xml là mục lục; địa chỉ trang nằm trong các tệp sitemap-*.xml
  const sm = fs.readdirSync(ROOT).filter(f => /^sitemap-[a-z-]+\.xml$/.test(f)).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
} else if (args[0] === '--git') {
  const [a, b] = [args[1] || 'HEAD~1', args[2] || 'HEAD'];
  const files = git('-c', 'core.quotepath=off', 'diff', '--name-status', '--no-renames', a, b, '--', '*.html')
    .split('\n').filter(Boolean).map(l => l.split('\t')).filter(([, f]) => !BO.test(f));
  const sua = files.filter(([s]) => s === 'M').map(([, f]) => f);
  const cu = readBlobs(sua.map(f => `${a}:${f}`)), moi = readBlobs(sua.map(f => `${b}:${f}`));
  const ma = s => s.replace(/\?v=[0-9a-z]+/g, '?v=');
  let chiMa = 0, noindex = 0;
  const doi = new Map(sua.map((f, k) => [f, [cu[k], moi[k]]]));
  for (const [s, f] of files) {
    if (s === 'M') {
      const [x, y] = doi.get(f);
      if (ma(x) === ma(y)) { chiMa++; continue; }
      if (NOINDEX.test(x) && NOINDEX.test(y)) { noindex++; continue; }
    } else if (s === 'A' && NOINDEX.test(readBlobs([`${b}:${f}`])[0] || '')) { noindex++; continue; }
    urls.push(toUrl(f));   // trang xoá (D) vẫn gửi để công cụ tìm kiếm biết trang đã bỏ
  }
  console.log(`IndexNow ${a}..${b}: ${files.length} file html đổi, ${chiMa} chỉ đổi mã ?v=, ${noindex} trang noindex, còn ${urls.length} trang đổi nội dung.`);
} else {
  for (const f of args) {
    if (!/\.html$/.test(f) || BO.test(f.replace(/^\.\//, ''))) continue;
    urls.push(toUrl(f));
  }
}
urls = [...new Set(urls)].filter(u => !/\/(quan-ly|viet-bai|mau-bia)\//.test(u));
if (!urls.length) { console.log('Không có URL cần gửi.'); process.exit(0); }
if (THU) { console.log(urls.join('\n')); console.log(`(--thu) ${urls.length} URL, chưa gửi.`); process.exit(0); }

const host = new URL(SITE).host;
let loi = 0;
for (let i = 0; i < urls.length; i += LO) {
  const lo = urls.slice(i, i + LO);
  let st = 0;
  for (let lan = 0; lan < 3; lan++) {
    if (lan) await new Promise(r => setTimeout(r, 30000 * lan));
    try {
      const r = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key, keyLocation: `${SITE}/${keyFile}`, urlList: lo }),
      });
      st = r.status;
    } catch (e) { st = 0; console.log(`IndexNow: lỗi mạng ${e.message}`); }
    if (st !== 429 && st < 500 && st !== 0) break;
  }
  console.log(`IndexNow: lô ${i / LO + 1}: gửi ${lo.length} URL → HTTP ${st}`);
  if (st !== 200 && st !== 202) loi++;
}
console.log(`IndexNow: tổng ${urls.length} URL, ${loi ? loi + ' lô lỗi' : 'không lô nào lỗi'}.`);
process.exit(loi ? 1 : 0);
