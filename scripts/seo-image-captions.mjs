// Cập nhật alt, title, caption riêng cho từng ảnh quán bar và karaoke trong content/data.json (imageSeo).
// Chỉ sửa chữ trong imageSeo: không đổi tên file, không đụng content/img. Chạy lại nhiều lần vẫn cho cùng kết quả.
//   node scripts/seo-image-captions.mjs          ghi data.json
//   node scripts/seo-image-captions.mjs --check  chỉ báo số mục sẽ đổi, thoát mã 1 nếu còn alt trùng trong một quán
// Quy tắc: xem src/anh-chu-thich.mjs.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildImageSeo, cityNames } from '../src/anh-chu-thich.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'content/data.json');
const CHECK = process.argv.includes('--check');
const raw = fs.readFileSync(FILE, 'utf8');
const data = JSON.parse(raw);
const CITY = cityNames(fs.readFileSync(path.join(ROOT, 'src/app.html'), 'utf8'), vm.runInNewContext);

let venues = 0, changed = 0, images = 0, dupVenues = [];
for (const [kind, list] of [['bar', data.bars || []], ['ktv', data.ktv || []]]) {
  for (const v of list) {
    if (!(v.images || []).length) continue;
    const next = buildImageSeo(v, { kind, city: kind === 'ktv' ? 'Hà Nội' : (CITY[v.city] || '') });
    venues++; images += next.length;
    if (JSON.stringify(next) !== JSON.stringify(v.imageSeo || [])) { changed++; v.imageSeo = next; }
    const alts = next.map(m => m.alt), caps = next.map(m => m.caption);
    if (new Set(alts).size !== alts.length || new Set(caps).size !== caps.length) dupVenues.push(`${kind}:${v.name}`);
  }
}
console.log(`imageSeo: ${venues} quán, ${images} ảnh, ${changed} quán ${CHECK ? 'sẽ đổi' : 'đã cập nhật'}.`);
if (dupVenues.length) console.log(`Còn alt/caption trùng trong ${dupVenues.length} quán: ${dupVenues.slice(0, 10).join(', ')}`);
if (!CHECK && changed) {
  // Giữ đúng kiểu thụt lề và xuống dòng của file gốc.
  const indent = (raw.match(/^\{\r?\n([ \t]+)"/) || [, '  '])[1];
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  fs.writeFileSync(FILE, JSON.stringify(data, null, indent).replace(/\n/g, eol) + (raw.endsWith('\n') ? eol : ''));
}
if (CHECK && dupVenues.length) process.exit(1);
