import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'content', 'data.json');
const TARGET = 5;
const CONCURRENCY = 6;
const CITY = { hn: 'Hà Nội', sg: 'Sài Gòn', dn: 'Đà Nẵng', nt: 'Nha Trang', pq: 'Phú Quốc', dl: 'Đà Lạt', hp: 'Hải Phòng', vt: 'Vũng Tàu', ql: 'Hạ Long', ct: 'Cần Thơ', hue: 'Huế', bd: 'Bình Dương' };
const slugify = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
  .toLowerCase().replace(/&/g, ' va ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error(`${cmd} thoát ${code}: ${err.slice(-800)}`)));
  });
}

async function getJson(url, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 TopChill image curator' }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { last = e; await sleep(700 * (i + 1)); }
  }
  throw last;
}

async function download(url, file, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 TopChill image curator' }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length < 5000) throw new Error(`file quá nhỏ: ${b.length}`);
      await fs.writeFile(file, b);
      return;
    } catch (e) { last = e; await sleep(700 * (i + 1)); }
  }
  throw last;
}

function logicalImageKey(url) {
  const n = decodeURIComponent(new URL(url).pathname.split('/').pop() || '').toLowerCase();
  return n.replace(/_[a-f0-9]{24,}(?=\.[a-z]+$)/, '').replace(/_\d{2,4}x\d{2,4}(?=\.[a-z]+$)/, '');
}

async function convertToFullHd(src, dst) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src,
    '-vf', "scale='if(gte(iw,ih),1920,-2)':'if(gte(iw,ih),-2,1920)':flags=lanczos,unsharp=5:5:0.35:3:3:0.15",
    '-c:v', 'libwebp', '-quality', '84', '-compression_level', '5', '-preset', 'photo', '-an', dst]);
}

const data = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
const jobs = [];
for (const [kind, list] of [['bar', data.bars || []], ['ktv', data.ktv || []]]) {
  for (const entity of list) {
    if (entity.hidden || (entity.images || []).length >= TARGET) continue;
    const productUrl = (entity.sources || []).find(s => /^https:\/\/www\.9life\.com\.vn\/products\//.test(s));
    if (productUrl) jobs.push({ kind, entity, productUrl });
  }
}

let done = 0, added = 0, failed = 0;
const failures = [];
async function processJob(job) {
  const { kind, entity, productUrl } = job;
  try {
    const product = await getJson(productUrl.replace(/\/$/, '') + '.js');
    const unique = [];
    const seen = new Set();
    for (const u of product.images || []) {
      const key = logicalImageKey(u);
      if (!seen.has(key)) { seen.add(key); unique.push(u); }
    }
    const current = [...(entity.images || [])];
    const wanted = unique.slice(current.length, TARGET);
    if (!wanted.length) return;
    const venueSlug = entity.slug || slugify(entity.name);
    const relDir = kind === 'bar'
      ? `/img/bars/${entity.city}/${entity.id}-${venueSlug}`
      : `/img/ktv/${venueSlug}`;
    const absDir = path.join(ROOT, 'content', relDir.replace(/^\//, ''));
    await fs.mkdir(absDir, { recursive: true });
    for (const [offset, sourceUrl] of wanted.entries()) {
      const index = current.length + offset + 1;
      const fileName = kind === 'bar'
        ? `${venueSlug}-${slugify(entity.type || 'bar')}-${slugify(CITY[entity.city] || entity.city)}-khong-gian-${String(index).padStart(2, '0')}-topchill.webp`
        : `${venueSlug}-khong-gian-karaoke-ha-noi-${String(index).padStart(2, '0')}-topchill.webp`;
      const rel = `${relDir}/${fileName}`;
      const dst = path.join(absDir, fileName);
      const tmp = path.join(os.tmpdir(), `topchill-${process.pid}-${kind}-${entity.id}-${index}.img`);
      await download(sourceUrl, tmp);
      try { await convertToFullHd(tmp, dst); } finally { await fs.rm(tmp, { force: true }); }
      current.push(rel);
      const place = kind === 'bar' ? `${entity.area ? entity.area + ', ' : ''}${CITY[entity.city] || ''}` : `${entity.area || ''}, Hà Nội`;
      entity.imageSeo ||= [];
      entity.imageSeo.push({
        src: rel,
        alt: `${entity.name} – không gian ${kind === 'bar' ? (entity.type || 'bar').toLowerCase() : 'karaoke'} tại ${place} – ảnh ${index}`,
        title: `${entity.name} – ${kind === 'bar' ? `${entity.type || 'Bar'} ${CITY[entity.city] || ''}` : 'karaoke Hà Nội'} | TopChill`,
        caption: `Không gian thực tế ${entity.name}${entity.addr ? ` tại ${entity.addr}` : ''}`,
        credit: '9Life',
        source: productUrl
      });
      added++;
    }
    entity.images = current;
  } catch (e) {
    failed++;
    failures.push(`${kind} ${entity.id} ${entity.name}: ${e.message}`);
  } finally {
    done++;
    if (done % 20 === 0 || done === jobs.length) console.log(`Tiến độ ${done}/${jobs.length}; thêm ${added}; lỗi ${failed}`);
  }
}

let cursor = 0;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (cursor < jobs.length) await processJob(jobs[cursor++]);
}));
data.updated = new Date().toISOString().slice(0, 10);
await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2) + '\n');
await fs.writeFile(path.join(ROOT, 'scripts', 'fill-9life-galleries-report.json'), JSON.stringify({ jobs: jobs.length, added, failed, failures }, null, 2) + '\n');
console.log(JSON.stringify({ jobs: jobs.length, added, failed }, null, 2));
