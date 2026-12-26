import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/data.json'), 'utf8'));
const entities = [...data.bars, ...data.ktv];
const errors = [];
const hashes = new Map();
let refs = 0;

for (const entity of entities) {
  const images = entity.images || [];
  const meta = entity.imageSeo || [];
  if (images.length !== meta.length) errors.push(`${entity.name}: images/imageSeo lệch số lượng`);
  for (let i = 0; i < images.length; i++) {
    refs++;
    const src = images[i];
    if (/\/(?:9life|\d{2})\.webp$/i.test(src)) errors.push(`${entity.name}: tên ảnh cũ ${src}`);
    if (!meta[i]?.alt || !meta[i]?.title || !meta[i]?.caption) errors.push(`${entity.name}: thiếu metadata ảnh ${i + 1}`);
    for (const base of ['content', '.']) {
      const file = path.join(ROOT, base, src.replace(/^\//, ''));
      if (!fs.existsSync(file)) errors.push(`${entity.name}: thiếu file ${base}/${src}`);
    }
    const file = path.join(ROOT, 'content', src.replace(/^\//, ''));
    if (fs.existsSync(file)) {
      const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      const same = hashes.get(hash) || [];
      same.push(src);
      hashes.set(hash, same);
    }
  }
}

for (const same of hashes.values()) if (same.length > 1) errors.push(`Ảnh trùng hash: ${same.join(', ')}`);

const sitemap = fs.readdirSync(ROOT).filter(f => /^sitemap-[a-z-]+\.xml$/.test(f)).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
const sitemapImages = (sitemap.match(/<image:image>/g) || []).length;
const expectedSitemapImages = [...data.bars, ...data.ktv].filter(x => !x.hidden).reduce((n, x) => n + (x.images || []).length, 0);
if (!sitemap.includes('xmlns:image=')) errors.push('Sitemap thiếu namespace image');
if (sitemapImages !== expectedSitemapImages) errors.push(`Sitemap có ${sitemapImages}/${expectedSitemapImages} ảnh`);

let imgTags = 0;
let noAlt = 0;
const skip = new Set(['.git', 'node_modules', 'content', 'src', 'scripts']);
function scanHtml(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !skip.has(entry.name)) scanHtml(path.join(dir, entry.name));
    if (!entry.isFile() || !/\.html$/i.test(entry.name)) continue;
    const html = fs.readFileSync(path.join(dir, entry.name), 'utf8');
    for (const match of html.matchAll(/<img\b[^>]*>/g)) {
      imgTags++;
      if (!/\balt=/.test(match[0])) noAlt++;
    }
  }
}
scanHtml(ROOT);
if (noAlt) errors.push(`${noAlt}/${imgTags} thẻ img thiếu alt`);

const example = fs.readFileSync(path.join(ROOT, 'karaoke/karaoke-top-one-ktv-ngoc-khanh/index.html'), 'utf8');
if (!example.includes('karaoke-top-one-ktv-ngoc-khanh-khong-gian-karaoke-ha-noi-topchill.webp')) errors.push('Trang mẫu chưa dùng filename mới');
if (!example.includes('ImageObject')) errors.push('Trang mẫu thiếu ImageObject');

const result = { entities: entities.length, imageRefs: refs, uniqueHashes: hashes.size, sitemapImages, htmlImgTags: imgTags, htmlImgMissingAlt: noAlt, errors: errors.length };
console.log(JSON.stringify(result, null, 2));
if (errors.length) {
  console.error(errors.slice(0, 30).join('\n'));
  process.exit(1);
}
