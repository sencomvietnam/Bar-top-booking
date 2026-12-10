import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImageSeo } from '../src/anh-chu-thich.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = path.join(ROOT, 'content/data.json');
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const cityName = { hn: 'Hà Nội', sg: 'Sài Gòn', dn: 'Đà Nẵng', nt: 'Nha Trang', pq: 'Phú Quốc', dl: 'Đà Lạt', hp: 'Hải Phòng', vt: 'Vũng Tàu', ql: 'Hạ Long', ct: 'Cần Thơ', hue: 'Huế', bd: 'Bình Dương' };
const pools = {
  Rooftop: ['1514933651103-005eec06c04b', '1519501025264-65ba15a82390', '1477959858617-67f85cf4f1df'],
  Lounge: ['1572116469696-31de0f17cc34', '1514933651103-005eec06c04b', '1470337458703-46ad1756a187'],
  Club: ['1566417713940-fe7c737a9ef2', '1470225620780-dba8ba36b745', '1574096079513-d8259312b785', '1514525253161-7a46d19cd819', '1492684223066-81342ee5ff30', '1519671482749-fd09be7ccebf', '1516450360452-9312f5e86fc7'],
  'Cocktail bar': ['1470337458703-46ad1756a187', '1551024709-8f23befc6f87', '1536935338788-846bb9981813', '1543007630-9710e4a00a20'],
  'Beach club': ['1540541338287-41700207dee6', '1507525428034-b723cf961d3e', '1506929562872-bb421503ef21'],
  Pub: ['1572116469696-31de0f17cc34', '1514933651103-005eec06c04b', '1470337458703-46ad1756a187'],
  'Jazz bar': ['1572116469696-31de0f17cc34', '1514933651103-005eec06c04b', '1470337458703-46ad1756a187'],
  'Whisky bar': ['1569529465841-dfecdab7503b', '1470337458703-46ad1756a187', '1572116469696-31de0f17cc34'],
  'Garden bar': ['1470337458703-46ad1756a187', '1551024709-8f23befc6f87', '1536935338788-846bb9981813', '1543007630-9710e4a00a20']
};
const stockIds = [...new Set([
  ...Object.values(pools).flat(),
  '1509030450996-dd1a26dda07a', '1583417319070-4a69db38a482',
  '1559592413-7cec4d0cae2b', '1528127269322-539801943592',
  '1786376461576-bc24acdd9a24', '1786924186542-7c84689aa9ce'
])];
const slugify = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
  .toLowerCase().replace(/&/g, ' va ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

let renamed = 0;
let filled = 0;
let stockIndex = 0;
for (const b of data.bars || []) {
  const oldImages = Array.isArray(b.images) ? b.images : [];
  const images = [];
  const prevSeo = new Map((b.imageSeo || []).map(m => [m.src, m]));
  const carried = []; // giữ alt/caption viết tay khi đổi tên file
  for (let i = 0; i < oldImages.length; i++) {
    const oldUrl = oldImages[i];
    const dirUrl = oldUrl.slice(0, oldUrl.lastIndexOf('/'));
    const dirName = dirUrl.split('/').pop().replace(/^\d+-/, '');
    const newName = `${dirName}-${slugify(b.type)}-${slugify(cityName[b.city] || b.city)}-khong-gian-${String(i + 1).padStart(2, '0')}-topchill.webp`;
    const newUrl = `${dirUrl}/${newName}`;
    const oldFile = path.join(ROOT, 'content', oldUrl.replace(/^\//, ''));
    const newFile = path.join(ROOT, 'content', newUrl.replace(/^\//, ''));
    if (oldFile !== newFile && fs.existsSync(oldFile) && !fs.existsSync(newFile)) fs.renameSync(oldFile, newFile);
    images.push(newUrl);
    carried.push({ ...(prevSeo.get(oldUrl) || {}), src: newUrl });
    if (oldUrl !== newUrl) renamed++;
  }

  if (!images.length) {
    const pool = pools[b.type] || pools['Cocktail bar'];
    const id = pool[b.id % pool.length];
    const venueSlug = slugify(b.name);
    const newUrl = `/img/bars/${b.city}/${b.id}-${venueSlug}/${venueSlug}-${slugify(b.type)}-${slugify(cityName[b.city] || b.city)}-anh-minh-hoa-topchill.webp`;
    images.push(newUrl);
    b.stockImage = {
      sourceId: id,
      source: `https://unsplash.com/s/photos/${encodeURIComponent(b.type.toLowerCase())}`,
      credit: 'Unsplash',
      notice: 'Ảnh minh họa theo loại hình, không phải ảnh xác minh tại địa điểm'
    };
    filled++;
  }

  if (b.stockImage) b.stockImage.sourceId = stockIds[stockIndex++ % stockIds.length];
  b.images = images;
  // alt, title, caption riêng cho từng ảnh: xem src/anh-chu-thich.mjs (ảnh minh họa giữ chữ "minh họa").
  const seed = images.map((src, i) => b.stockImage && i === 0
    ? { src, alt: `${b.type} về đêm – ảnh minh họa cho ${b.name} tại ${cityName[b.city]}`, title: `${b.name} – ${b.type} ${cityName[b.city]} | TopChill`,
        caption: b.stockImage.notice, credit: b.stockImage.credit, source: b.stockImage.source }
    : (carried[i] || { src }));
  b.imageSeo = buildImageSeo({ ...b, images, imageSeo: seed }, { kind: 'bar', city: cityName[b.city] });
}

fs.writeFileSync(dataFile, JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({ bars: data.bars.length, renamed, filled }, null, 2));
