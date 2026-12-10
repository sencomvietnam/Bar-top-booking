import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImageSeo } from '../src/anh-chu-thich.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = path.join(ROOT, 'content/data.json');
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));

const stock = [
  {
    id: 'photo-1475721027785-f74eccf877e2',
    page: 'https://unsplash.com/photos/LETdkk7wHQk',
    credit: 'Kane Reinholdtsen / Unsplash',
    alt: 'Micro karaoke trong không gian biểu diễn'
  },
  {
    id: 'photo-1741594347991-4ad8bb863eb5',
    page: 'https://unsplash.com/photos/bJnJO4DTczw',
    credit: 'Singa Karaoke / Unsplash',
    alt: 'Khách hát karaoke trước màn hình trong phòng KTV'
  },
  {
    id: 'photo-1738156674456-97cdf7793bb7',
    page: 'https://unsplash.com/photos/zddcsUv2DUE',
    credit: 'Singa Karaoke / Unsplash',
    alt: 'Nhóm bạn hát trong phòng karaoke'
  },
  {
    id: 'photo-1738156793840-e7ad46384761',
    page: 'https://unsplash.com/photos/ql98Uga1IvA',
    credit: 'Singa Karaoke / Unsplash',
    alt: 'Nhóm khách vui chơi trong phòng karaoke'
  },
  {
    id: 'photo-1648237409808-aa4649c07ec8',
    page: 'https://unsplash.com/photos/uNj9-Ex697U',
    credit: 'Chad Stembridge / Unsplash',
    alt: 'Micro và ánh đèn neon trong không gian giải trí'
  },
  {
    id: 'photo-1760598742492-7ad941e658e5',
    page: 'https://unsplash.com/photos/41j1aAy78Ok',
    credit: 'Feel Karaoke / Unsplash',
    alt: 'Phòng karaoke hiện đại với ánh đèn neon'
  }
];

let renamed = 0;
let filled = 0;
for (const [index, k] of (data.ktv || []).entries()) {
  const oldImages = Array.isArray(k.images) ? k.images : [];
  const images = [];
  const prevSeo = new Map((k.imageSeo || []).map(m => [m.src, m]));
  const carried = []; // giữ alt/caption viết tay khi đổi tên file

  for (let i = 0; i < oldImages.length; i++) {
    const oldUrl = oldImages[i];
    let newUrl = oldUrl;
    if (oldUrl.endsWith('/9life.webp')) {
      const fileName = `${k.slug}-khong-gian-karaoke-ha-noi-topchill.webp`;
      newUrl = oldUrl.replace(/9life\.webp$/, fileName);
    } else if (/\/\d+\.webp$/i.test(oldUrl)) {
      const fileName = `${k.slug}-khong-gian-karaoke-ha-noi-${String(i + 1).padStart(2, '0')}-topchill.webp`;
      newUrl = oldUrl.replace(/[^/]+$/, fileName);
    }
    const oldFile = path.join(ROOT, 'content', oldUrl.replace(/^\//, ''));
    const newFile = path.join(ROOT, 'content', newUrl.replace(/^\//, ''));
    if (oldFile !== newFile && fs.existsSync(oldFile) && !fs.existsSync(newFile)) fs.renameSync(oldFile, newFile);
    if (oldUrl !== newUrl) renamed++;
    images.push(newUrl);
    carried.push({ ...(prevSeo.get(oldUrl) || {}), src: newUrl });
  }

  if (k.slug === 'karaoke-5-sao-34') {
    const s = stock.at(-1);
    const fileName = `${k.slug}-anh-minh-hoa-karaoke-ha-noi.webp`;
    images.splice(0, images.length, `/img/ktv/${k.slug}/${fileName}`);
    k.stockImage = {
      sourceId: s.id,
      source: s.page,
      credit: s.credit,
      notice: 'Ảnh minh họa không gian karaoke, không phải ảnh xác minh tại địa điểm'
    };
  }

  if (!images.length) {
    const s = stock[filled % stock.length];
    const fileName = `${k.slug}-anh-minh-hoa-karaoke-ha-noi.webp`;
    images.push(`/img/ktv/${k.slug}/${fileName}`);
    k.stockImage = {
      sourceId: s.id,
      source: s.page,
      credit: s.credit,
      notice: 'Ảnh minh họa không gian karaoke, không phải ảnh xác minh tại địa điểm'
    };
    filled++;
  }

  k.images = images;
  // alt, title, caption riêng cho từng ảnh: xem src/anh-chu-thich.mjs (ảnh minh họa giữ chữ "minh họa").
  const seed = images.map((src, i) => {
    const isStock = i === 0 && k.stockImage;
    const sourceStock = isStock ? stock.find(s => s.id === k.stockImage.sourceId) : null;
    return isStock
      ? { src, alt: `${sourceStock.alt} – minh họa cho ${k.name}`, title: `${k.name} – karaoke ${k.area}, Hà Nội`, caption: k.stockImage.notice, credit: k.stockImage.credit, source: k.stockImage.source }
      : (carried[i] && carried[i].src === src ? carried[i] : { src });
  });
  k.imageSeo = buildImageSeo({ ...k, images, imageSeo: seed }, { kind: 'ktv', city: 'Hà Nội' });
}

fs.writeFileSync(dataFile, JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({ karaoke: data.ktv.length, renamed, filled }, null, 2));
