// KIỂM TRA (chỉ đọc, KHÔNG sửa file ảnh) chuẩn SEO ảnh dùng trong bài Cẩm nang.
// Ảnh kho do ChatGPT phụ trách: script này chỉ báo lỗi để chuyển cho ChatGPT sửa.
// Dùng: node src/check-img-seo.mjs <slug1> <slug2> ...   (không truyền slug = bài có date hôm nay)
//       node src/check-img-seo.mjs --all                  (toàn bộ bài viết)
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BLOG = path.join(ROOT, 'content/blog');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/data.json'), 'utf8'));
const SEO = new Map();
for (const x of [...(data.bars || []), ...(data.ktv || [])]) for (const m of x.imageSeo || []) SEO.set(m.src, m);

const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const args = process.argv.slice(2);
const files = fs.readdirSync(BLOG).filter(f => f.endsWith('.md') && !/^draft:\s*true/m.test(fs.readFileSync(path.join(BLOG, f), 'utf8'))).filter(f => {
  if (args.includes('--all')) return true;
  if (args.length) return args.includes(f.replace(/\.md$/, ''));
  return new RegExp(`^date:\\s*${today}`, 'm').test(fs.readFileSync(path.join(BLOG, f), 'utf8'));
});

function webpMeta(file) {
  const d = fs.readFileSync(file), out = { exif: false, xmp: '', size: d.length };
  if (d.toString('ascii', 0, 4) !== 'RIFF' || d.toString('ascii', 8, 12) !== 'WEBP') return { ...out, notWebp: true };
  for (let i = 12; i + 8 <= d.length;) {
    const t = d.toString('ascii', i, i + 4), n = d.readUInt32LE(i + 4);
    if (t === 'EXIF') out.exif = true;
    if (t === 'XMP ') out.xmp = d.toString('utf8', i + 8, i + 8 + n);
    i += 8 + n + (n & 1);
  }
  return out;
}
const words = s => String(s || '').trim().split(/\s+/).filter(Boolean).length;

let total = 0, bad = 0;
for (const f of files) {
  const md = fs.readFileSync(path.join(BLOG, f), 'utf8');
  const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
  const imgs = [];
  const cover = fm.match(/^cover:\s*"?([^"\n]+)"?/m)?.[1], coverAlt = fm.match(/^coverAlt:\s*"?([^"\n]+?)"?$/m)?.[1];
  if (cover) imgs.push({ src: cover.trim(), alt: coverAlt, where: 'cover' });
  for (const m of md.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) imgs.push({ src: m[2], alt: m[1], where: 'thân bài' });
  const issues = [];
  for (const im of imgs) {
    total++;
    const p = [], file = path.join(ROOT, 'content', im.src.replace(/^\//, ''));
    const name = path.basename(im.src);
    if (!fs.existsSync(file)) p.push('KHÔNG TỒN TẠI');
    else {
      const m = webpMeta(file);
      if (m.notWebp) p.push('không phải WebP');
      if (!m.exif) p.push('thiếu EXIF');
      if (!m.xmp) p.push('thiếu XMP');
      else if (!/topchill/i.test(m.xmp)) p.push('XMP không có TopChill');
      if (m.size > 350 * 1024) p.push(`nặng ${Math.round(m.size / 1024)}KB (>350KB)`);
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+){3,}-topchill\.webp$/.test(name)) p.push('tên file sai quy luật <ten-quan>-...-topchill.webp');
    const s = SEO.get(im.src);
    if (!s) p.push('thiếu imageSeo trong data.json');
    else for (const k of ['alt', 'title', 'caption']) if (!s[k]) p.push(`imageSeo thiếu ${k}`);
    const w = words(im.alt);
    if (w < 8 || w > 15) p.push(`alt trong bài ${w} từ (cần 8–15) ← người viết bài sửa`);
    if (p.length) { bad++; issues.push(`  - [${im.where}] ${im.src}\n      ${p.join('; ')}`); }
  }
  console.log(`${issues.length ? '✗' : '✓'} ${f} (${imgs.length} ảnh)${issues.length ? '\n' + issues.join('\n') : ''}`);
}
console.log(`\nTổng: ${total} ảnh, ${bad} ảnh có vấn đề.${bad ? ' Lỗi về file/tên/metadata/imageSeo → chuyển ChatGPT sửa; lỗi alt trong bài → người viết bài sửa.' : ''}`);
