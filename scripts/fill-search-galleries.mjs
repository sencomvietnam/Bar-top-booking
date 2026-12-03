import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'content', 'data.json');
const TARGET = 3;
const CITY = { hn: 'Hà Nội', sg: 'Sài Gòn', dn: 'Đà Nẵng', nt: 'Nha Trang', pq: 'Phú Quốc', dl: 'Đà Lạt', hp: 'Hải Phòng', vt: 'Vũng Tàu', ql: 'Hạ Long', ct: 'Cần Thơ', hue: 'Huế', bd: 'Bình Dương' };
const COMMON = new Set('bar club lounge pub karaoke hotel restaurant cafe coffee beer garden sky rooftop nightclub the and grill ktv dj'.split(' '));
const slugify = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/&/g, ' va ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const norm = s => slugify(s).replace(/-/g, ' ');
const htmlDecode = s => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function run(cmd, args, capture = false) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', capture ? 'pipe' : 'ignore', 'pipe'] });
    let out = '', err = '';
    p.stdout?.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    p.on('error', reject); p.on('close', code => code === 0 ? resolve(out) : reject(new Error(`${cmd} thoát ${code}: ${err.slice(-500)}`)));
  });
}

async function fetchText(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text();
}
async function download(url, file) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer());
  if (b.length < 15000) throw new Error(`file quá nhỏ ${b.length}`); await fs.writeFile(file, b);
}
async function dimensions(file) {
  const s = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', file], true);
  const [w, h] = s.trim().split('x').map(Number); return { w, h };
}
async function convert(src, dst) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', "scale='if(gte(iw,ih),1920,-2)':'if(gte(iw,ih),-2,1920)':flags=lanczos,unsharp=5:5:0.35:3:3:0.15", '-c:v', 'libwebp', '-quality', '84', '-compression_level', '5', '-preset', 'photo', '-an', dst]);
}

function bingResults(html) {
  const out = [];
  for (const m of html.matchAll(/\bm="([^"]+)"/g)) {
    try { const x = JSON.parse(htmlDecode(m[1])); if (x.murl && x.purl) out.push(x); } catch {}
  }
  return out;
}
function scoreResult(x, entity) {
  const hay = norm(`${x.t || ''} ${x.desc || ''} ${x.purl || ''}`);
  const tokens = norm(entity.name).split(/\s+/).filter(t => t.length >= 3 && !COMMON.has(t));
  const hits = tokens.filter(t => hay.includes(t)).length;
  const phrase = hay.includes(norm(entity.name)) ? 8 : 0;
  const location = [CITY[entity.city], entity.area, entity.addr].map(norm).flatMap(s => s.split(/\s+/)).filter(t => t.length >= 4 && !COMMON.has(t));
  const locHits = location.filter(t => hay.includes(t)).length;
  const preferred = /facebook|instagram|tripadvisor|foody|googleusercontent|hstatic|hotel|official/i.test(`${x.purl} ${x.murl}`) ? 2 : 0;
  return phrase + hits * 2 + Math.min(locHits, 3) + preferred;
}

const data = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
const jobs = [];
for (const [kind, list] of [['bar', data.bars || []], ['ktv', data.ktv || []]]) for (const entity of list) {
  if (!entity.hidden && (entity.images || []).length < TARGET) jobs.push({ kind, entity });
}
const report = [];
for (const [ji, { kind, entity }] of jobs.entries()) {
  const need = TARGET - (entity.images || []).length;
  const query = `"${entity.name}" ${CITY[entity.city] || 'Hà Nội'} ${entity.area || ''}`;
  let candidates = [];
  try {
    const html = await fetchText(`https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1&tsc=ImageBasicHover`);
    if (ji === 0) { const mi = html.indexOf('murl'); console.log(`Bing HTML ${html.length} bytes, first murl ${mi}: ${html.slice(Math.max(0, mi - 100), mi + 250)}`); }
    const raw = bingResults(html).map(x => ({ ...x, score: scoreResult(x, entity) })).sort((a, b) => b.score - a.score);
    if (ji === 0) console.log(`Bing parsed ${raw.length}, top ${raw.slice(0, 5).map(x => `${x.score}:${x.t}`).join(' | ')}`);
    candidates = raw.filter(x => x.score >= 5);
  } catch (e) { report.push({ name: entity.name, need, added: 0, error: `search: ${e.message}` }); continue; }
  const venueSlug = entity.slug || slugify(entity.name);
  const relDir = kind === 'bar' ? `/img/bars/${entity.city}/${entity.id}-${venueSlug}` : `/img/ktv/${venueSlug}`;
  const absDir = path.join(ROOT, 'content', relDir.replace(/^\//, '')); await fs.mkdir(absDir, { recursive: true });
  let added = 0; const used = new Set(); const picked = [];
  for (const x of candidates) {
    if (added >= need || used.has(x.murl)) break; used.add(x.murl);
    const tmp = path.join(os.tmpdir(), `topchill-search-${process.pid}-${kind}-${entity.id}-${used.size}.img`);
    try {
      await download(x.murl, tmp); const { w, h } = await dimensions(tmp);
      if (Math.max(w, h) < 800 || Math.min(w, h) < 450 || Math.max(w, h) / Math.min(w, h) > 2.2) throw new Error(`kích thước không đạt ${w}x${h}`);
      const index = entity.images.length + 1;
      const fileName = kind === 'bar'
        ? `${venueSlug}-${slugify(entity.type || 'bar')}-${slugify(CITY[entity.city] || entity.city)}-khong-gian-${String(index).padStart(2, '0')}-topchill.webp`
        : `${venueSlug}-khong-gian-karaoke-ha-noi-${String(index).padStart(2, '0')}-topchill.webp`;
      const rel = `${relDir}/${fileName}`, dst = path.join(absDir, fileName); await convert(tmp, dst);
      entity.images.push(rel); entity.imageSeo ||= [];
      const place = kind === 'bar' ? `${entity.area ? entity.area + ', ' : ''}${CITY[entity.city] || ''}` : `${entity.area || ''}, Hà Nội`;
      entity.imageSeo.push({ src: rel, alt: `${entity.name} – không gian ${kind === 'bar' ? (entity.type || 'bar').toLowerCase() : 'karaoke'} tại ${place} – ảnh ${index}`, title: `${entity.name} – ${kind === 'bar' ? `${entity.type || 'Bar'} ${CITY[entity.city] || ''}` : 'karaoke Hà Nội'} | TopChill`, caption: `Hình ảnh ${entity.name}${entity.addr ? ` tại ${entity.addr}` : ''}`, credit: new URL(x.purl).hostname.replace(/^www\./, ''), source: x.purl });
      entity.photoSources = [...new Set([...(entity.photoSources || []), x.purl])]; entity.sources = [...new Set([...(entity.sources || []), x.purl])];
      added++; picked.push({ score: x.score, page: x.purl, image: x.murl, size: `${w}x${h}` });
    } catch {} finally { await fs.rm(tmp, { force: true }); }
  }
  report.push({ name: entity.name, need, added, query, picked, candidatePreview: candidates.slice(0, 5).map(x => ({ score: x.score, title: x.t, page: x.purl, image: x.murl })) });
  console.log(`${ji + 1}/${jobs.length} ${entity.name}: +${added}/${need}`); await sleep(250);
}
data.updated = new Date().toISOString().slice(0, 10);
await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2) + '\n');
await fs.writeFile(path.join(ROOT, 'scripts', 'fill-search-galleries-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ jobs: jobs.length, added: report.reduce((n, x) => n + x.added, 0), complete: report.filter(x => x.added === x.need).length }, null, 2));
