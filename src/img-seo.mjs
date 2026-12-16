// Chuẩn SEO ảnh TopChill (chạy lại bao nhiêu lần cũng được):
//  1. Ảnh mới có tên vô nghĩa (01.webp, 9life.webp, IMG_123.webp, ảnh.webp...) → đổi thành
//     <ten-quan>-<loai>-<thanh-pho>-khong-gian-NN-topchill.webp và sửa đường dẫn trong content/ + src/.
//  2. Ghi metadata EXIF + XMP vào từng file WebP (tiêu đề, mô tả, nơi đăng TopChill.vn, link trang quán)
//     bằng cách chèn chunk, KHÔNG nén lại ảnh nên chất lượng giữ nguyên.
//     Tiêu đề/mô tả lấy từ imageSeo trong data.json nếu có (cùng alt/title/caption hiển thị trên web).
//     KHÔNG ghi địa chỉ/số nhà vào metadata (chỉ khu vực + thành phố) – quyết định 16/12/2026.
//     Bản quyền ghi trung thực: ảnh TopChill tự có → © TopChill.vn; ảnh sưu tầm/ảnh minh hoạ → ghi rõ nguồn.
// Dùng: node src/img-seo.mjs        (sửa thật)
//       node src/img-seo.mjs --check (chỉ báo ảnh chưa chuẩn, exit 1 nếu có)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const SITE = 'https://topchill.vn';
const BRAND = 'TopChill.vn';
const HOT = '0838 000 222';
const CITY = { hn: 'Hà Nội', sg: 'Sài Gòn', dn: 'Đà Nẵng', nt: 'Nha Trang', pq: 'Phú Quốc', dl: 'Đà Lạt', hp: 'Hải Phòng', vt: 'Vũng Tàu', ql: 'Hạ Long', ct: 'Cần Thơ', hue: 'Huế', bd: 'Bình Dương' };
const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
  .toLowerCase().replace(/&/g, ' va ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const ascii = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, '');
const MEANINGLESS = /^(\d+|9life|img[_-]?\d*|image\d*|anh\d*|photo\d*|dsc[_-]?\d+|screenshot.*|[a-f0-9]{16,})\.webp$/i;

const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/data.json'), 'utf8'));
const BARS = DATA.bars || [], KTV = DATA.ktv || [];
const barSlug = b => { const s = slugify(b.name); return BARS.some(x => x !== b && slugify(x.name) === s) ? s + '-' + slugify(CITY[b.city] || '') : s; };

// ---------- thông tin từng ảnh theo quán ----------
const info = new Map(); // '/img/...' → {owner, i}
const owners = [];
for (const b of BARS) {
  const city = CITY[b.city] || '', type = b.type || 'Bar';
  // Tránh lặp "Thành phố Hạ Long, Hạ Long" khi khu vực đã chứa tên thành phố.
  const where = b.area && city && b.area.toLowerCase().includes(city.toLowerCase()) ? b.area : [b.area, city].filter(Boolean).join(', ');
  owners.push({ e: b, kind: 'bar', name: b.name, url: `${SITE}/bar/${barSlug(b)}/`,
    prefix: `${slugify(b.name)}-${slugify(type)}-${slugify(city)}-khong-gian-`,
    alt: i => `${b.name} – ${type} tại ${where}${i ? ' – ảnh ' + (i + 1) : ''}`,
    desc: `${b.name}, ${type.toLowerCase()} ${where ? 'tại ' + where : ''}. Đặt bàn qua ${BRAND}, hotline ${HOT}.`,
    keywords: [b.name, `${type.toLowerCase()} ${city.toLowerCase()}`, `bar ${city.toLowerCase()}`, 'đặt bàn bar', 'TopChill'] });
}
for (const k of KTV) {
  const area = (k.area || '').replace(/^(Quận|Huyện|Thị xã)\s+/i, '');
  owners.push({ e: k, kind: 'ktv', name: k.name, url: `${SITE}/karaoke/${k.slug || slugify(k.name)}/`,
    prefix: `${k.slug || slugify(k.name)}-khong-gian-karaoke-ha-noi-`,
    alt: i => `${k.name} – karaoke ${area ? area + ', ' : ''}Hà Nội${i ? ' – ảnh ' + (i + 1) : ''}`,
    desc: `${k.name}, quán karaoke ${area ? area + ', ' : ''}Hà Nội. Đặt phòng hát qua ${BRAND}, hotline ${HOT}.`,
    keywords: [k.name, `karaoke ${area.toLowerCase()}`.trim(), 'karaoke hà nội', 'TopChill'] });
}
for (const o of owners) (o.e.images || []).forEach((p, i) => { if (!info.has(p)) info.set(p, { o, i }); });

// ---------- đổi tên ảnh có tên vô nghĩa ----------
const abs = p => path.join(ROOT, 'content', p);
const rename = new Map();
for (const o of owners) {
  const imgs = o.e.images || [];
  imgs.forEach((p, i) => {
    if (!MEANINGLESS.test(path.posix.basename(p)) || !fs.existsSync(abs(p))) return;
    const dir = path.posix.dirname(p);
    let n = i + 1, np;
    do { np = `${dir}/${o.prefix}${String(n).padStart(2, '0')}-topchill.webp`; n++; } while (fs.existsSync(abs(np)) || [...rename.values()].includes(np));
    rename.set(p, np);
  });
}
if (!CHECK && rename.size) {
  for (const [a, b] of rename) fs.renameSync(abs(a), abs(b));
  const texts = []; const tw = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name);
    if (f.isDirectory()) { if (!p.endsWith(path.join('content', 'img'))) tw(p); } else if (/\.(md|json|html|js|mjs|css)$/.test(f.name) && !p.endsWith('img-seo.mjs')) texts.push(p); } };
  tw(path.join(ROOT, 'content')); tw(path.join(ROOT, 'src'));
  const re = new RegExp([...rename.keys()].sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  for (const p of texts) { const s = fs.readFileSync(p, 'utf8'); const t = s.replace(re, k => rename.get(k)); if (t !== s) fs.writeFileSync(p, t); }
  for (const [a, b] of rename) { const v = info.get(a); info.delete(a); info.set(b, v); }
}

// ---------- metadata ----------
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function metaFor(p) {
  const v = info.get(p);
  if (!v) { const name = path.posix.basename(path.posix.dirname(p)).replace(/^\d+-/, '').replace(/-/g, ' ');
    return { title: name, desc: `${name} – ảnh đăng trên ${BRAND}`, url: SITE + '/', keywords: [name, 'TopChill'], creator: '', rights: `Đăng trên ${BRAND}`, credit: BRAND }; }
  const { o, i } = v, e = o.e;
  const seo = (e.imageSeo || []).find(m => m.src === p) || (e.imageSeo || [])[i] || {};
  const own = !e.stockImage && !(e.photoSources || []).length && !e.source9lifeId;
  const st = e.stockImage;
  return {
    title: seo.title || o.alt(i), desc: [seo.caption || seo.alt || o.alt(i), o.desc].join('. ').replace(/\.\./g, '.'),
    url: o.url, keywords: o.keywords,
    creator: own ? BRAND : (st ? st.credit : ''),
    rights: own ? `© ${BRAND}` : st ? `Ảnh minh hoạ ${st.credit} (${st.source}) – ${st.notice}` : `Ảnh sưu tầm, bản quyền thuộc chủ sở hữu ảnh. ${BRAND} đăng để giới thiệu địa điểm; chủ ảnh cần gỡ liên hệ ${HOT}.`,
    credit: own ? BRAND : st ? `${st.credit} / ${BRAND}` : `Ảnh sưu tầm – đăng trên ${BRAND}`,
  };
}
function exifTiff(tags) {
  tags = tags.filter(t => t[1]).sort((a, b) => a[0] - b[0]);
  const vals = tags.map(([, s]) => Buffer.concat([Buffer.from(ascii(s), 'latin1'), Buffer.from([0])]));
  const ifdLen = 2 + tags.length * 12 + 4; let off = 8 + ifdLen;
  const head = Buffer.alloc(8 + ifdLen); head.write('II', 0, 'latin1'); head.writeUInt16LE(42, 2); head.writeUInt32LE(8, 4);
  head.writeUInt16LE(tags.length, 8); const extra = [];
  tags.forEach(([tag], i) => { const e = 10 + i * 12, v = vals[i];
    head.writeUInt16LE(tag, e); head.writeUInt16LE(2, e + 2); head.writeUInt32LE(v.length, e + 4);
    if (v.length <= 4) v.copy(head, e + 8); else { head.writeUInt32LE(off, e + 8); extra.push(v); off += v.length; if (v.length % 2) { extra.push(Buffer.from([0])); off++; } } });
  head.writeUInt32LE(0, 10 + tags.length * 12);
  return Buffer.concat([head, ...extra]);
}
function xmp(m) {
  const kw = m.keywords.map(k => `<rdf:li>${xmlEsc(k)}</rdf:li>`).join('');
  return Buffer.from(`<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(m.title)}</rdf:li></rdf:Alt></dc:title>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(m.desc)}</rdf:li></rdf:Alt></dc:description>
${m.creator ? `<dc:creator><rdf:Seq><rdf:li>${xmlEsc(m.creator)}</rdf:li></rdf:Seq></dc:creator>\n` : ''}<dc:publisher><rdf:Bag><rdf:li>${BRAND}</rdf:li></rdf:Bag></dc:publisher>
<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(m.rights)}</rdf:li></rdf:Alt></dc:rights>
<dc:subject><rdf:Bag>${kw}</rdf:Bag></dc:subject>
<photoshop:Credit>${xmlEsc(m.credit)}</photoshop:Credit><photoshop:Source>${BRAND}</photoshop:Source>
<xmpRights:WebStatement>${xmlEsc(m.url)}</xmpRights:WebStatement>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`, 'utf8');
}
const chunk = (id, data) => { const h = Buffer.alloc(8); h.write(id, 0, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data, data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]); };
function readChunks(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') throw new Error('không phải WebP');
  const out = []; let p = 12;
  while (p + 8 <= buf.length) { const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4); out.push({ id, data: buf.subarray(p + 8, p + 8 + len) }); p += 8 + len + (len % 2); }
  return out;
}
function tagWebp(buf, m) {
  const ch = readChunks(buf);
  let w, h, flags = 0;
  const vx = ch.find(c => c.id === 'VP8X');
  if (vx) { flags = vx.data[0]; w = vx.data.readUIntLE(4, 3) + 1; h = vx.data.readUIntLE(7, 3) + 1; }
  else {
    const v8 = ch.find(c => c.id === 'VP8 '), vl = ch.find(c => c.id === 'VP8L');
    if (v8) { w = v8.data.readUInt16LE(6) & 0x3fff; h = v8.data.readUInt16LE(8) & 0x3fff; }
    else if (vl) { const b = vl.data.readUInt32LE(1); w = (b & 0x3fff) + 1; h = ((b >>> 14) & 0x3fff) + 1; if ((b >>> 28) & 1) flags |= 0x10; }
    else throw new Error('không đọc được kích thước');
  }
  if (ch.some(c => c.id === 'ALPH')) flags |= 0x10;
  flags |= 0x08 | 0x04;
  const x = Buffer.alloc(10); x[0] = flags; x.writeUIntLE(w - 1, 4, 3); x.writeUIntLE(h - 1, 7, 3);
  const exif = exifTiff([[0x010E, m.desc], [0x013B, m.creator], [0x8298, m.rights], [0x0131, BRAND]]);
  const body = Buffer.concat([chunk('VP8X', x), ...ch.filter(c => !['VP8X', 'EXIF', 'XMP '].includes(c.id)).map(c => chunk(c.id, c.data)), chunk('EXIF', exif), chunk('XMP ', xmp(m))]);
  const hd = Buffer.alloc(12); hd.write('RIFF', 0, 'latin1'); hd.writeUInt32LE(body.length + 4, 4); hd.write('WEBP', 8, 'latin1');
  return Buffer.concat([hd, body]);
}

// ---------- chạy ----------
const files = [];
const walk = (a, rel) => { if (!fs.existsSync(a)) return; for (const f of fs.readdirSync(a, { withFileTypes: true })) {
  if (f.isDirectory()) walk(path.join(a, f.name), rel + '/' + f.name); else if (/\.webp$/i.test(f.name)) files.push(rel + '/' + f.name); } };
walk(path.join(ROOT, 'content/img/bars'), '/img/bars');
walk(path.join(ROOT, 'content/img/ktv'), '/img/ktv');
let bad = 0, tagged = 0, badName = 0;
for (const f of files) {
  if (MEANINGLESS.test(path.posix.basename(f))) { badName++; bad++; if (CHECK) console.log('Tên vô nghĩa:', f); continue; }
  const buf = fs.readFileSync(abs(f)); const want = tagWebp(buf, metaFor(f));
  if (want.equals(buf)) continue;
  bad++;
  if (CHECK) { console.log('Thiếu/sai metadata:', f); continue; }
  fs.writeFileSync(abs(f), want); tagged++;
}
const missing = [...info.keys()].filter(p => !fs.existsSync(abs(p)));
console.log(`Ảnh: ${files.length} | chưa chuẩn: ${bad} | đổi tên: ${CHECK ? 0 : rename.size} | gắn metadata: ${tagged} | tên vô nghĩa còn lại: ${badName} | data trỏ ảnh không tồn tại: ${missing.length}`);
if (missing.length) console.log(missing.slice(0, 20).join('\n'));
if (CHECK && (bad || missing.length)) process.exit(1);
