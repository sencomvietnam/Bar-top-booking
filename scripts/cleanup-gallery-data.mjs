import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(ROOT, 'content', 'data.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
let removed = 0, realigned = 0;

for (const entity of [...(data.bars || []), ...(data.ktv || [])]) {
  const seoBySrc = new Map((entity.imageSeo || []).filter(x => x?.src).map(x => [x.src, x]));
  const seen = new Set(), images = [];
  for (const src of entity.images || []) {
    const abs = path.join(ROOT, 'content', src.replace(/^\//, ''));
    if (!fs.existsSync(abs)) continue;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    if (seen.has(hash)) { fs.rmSync(abs, { force: true }); removed++; continue; }
    seen.add(hash); images.push(src);
  }
  const imageSeo = images.map((src, i) => seoBySrc.get(src) || {
    src,
    alt: `${entity.name} – không gian địa điểm – ảnh ${i + 1}`,
    title: `${entity.name} | TopChill`,
    caption: `Hình ảnh ${entity.name}${entity.addr ? ` tại ${entity.addr}` : ''}`
  });
  if ((entity.imageSeo || []).length !== imageSeo.length || (entity.images || []).length !== images.length) realigned++;
  entity.images = images; entity.imageSeo = imageSeo;
}

fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({ removedDuplicateFiles: removed, realignedEntities: realigned }, null, 2));
