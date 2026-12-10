// TopChill – alt, title, chú thích (caption) riêng cho từng ảnh của quán bar và karaoke.
// Dùng chung cho scripts/seo-image-captions.mjs (ghi vào content/data.json) và src/build.mjs (lưới an toàn khi quán mới chưa có imageSeo).
// Hàm chạy lại nhiều lần vẫn cho cùng kết quả.
//
// Quy tắc cho mỗi ảnh (giữ thứ tự của images[], khớp mục cũ theo src):
// - Ảnh minh họa (alt/caption có "minh họa"): giữ nguyên alt, title, caption.
// - Alt theo mẫu cũ (rỗng hoặc bắt đầu bằng "<Tên quán> – "): sinh lại theo mẫu
//     alt     "<Tên quán> – <loại> <khu vực>, <TP>: <nhãn> ảnh N/M"
//     caption "<Nhãn> <Tên quán>, <loại> ở <khu vực>, <TP> – ảnh N/M"
// - Alt viết tay (mô tả nội dung ảnh): giữ alt, caption. Chỉ thêm " – ảnh N/M" khi bị trùng với ảnh khác cùng quán.
// - Title mọi ảnh (trừ ảnh minh họa): "<Tên quán> – <loại> <TP> – ảnh N/M | TopChill".
// - Luôn giữ credit, source.
// Nhãn lấy theo tên file nếu có gợi ý (san-khau, quay-bar, ban-vip…), mặc định "không gian".

const HINTS = [
  ['san-khau', 'sân khấu'], ['quay-bar', 'quầy bar'], ['ban-vip', 'bàn VIP'], ['phong-vip', 'phòng VIP'],
  ['phong-hat', 'phòng hát'], ['mat-tien', 'mặt tiền'], ['loi-vao', 'lối vào'], ['sanh', 'sảnh'],
  ['ngoai-troi', 'khu ngoài trời'], ['san-thuong', 'sân thượng'], ['ho-boi', 'hồ bơi'], ['do-uong', 'đồ uống'],
];
const TYPE_LABEL = { Rooftop: 'Rooftop bar' };

const isStock = m => /minh h[oọ]a/i.test(`${m.alt || ''} ${m.caption || ''}`);
const NUM_TAIL = /\s*[–-]\s*ảnh\s+\d+(\s*\/\s*\d+)?\s*$/i;
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);

/** Nhãn ảnh theo tên file, ví dụ "...-quay-bar-02-topchill.webp" → "quầy bar". */
export function imageLabel(src) {
  const f = String(src || '').split('/').pop().toLowerCase();
  for (const [k, v] of HINTS) if (new RegExp(`(^|-)${k}(-\\d{2})?-`).test(f)) return v;
  return 'không gian';
}

/** "Quận 1 (P. Bến Thành)" + "Sài Gòn" → "Quận 1, Sài Gòn"; "TP. Nha Trang" + "Nha Trang" → "Nha Trang". */
export function placeOf(area, city) {
  let a = String(area || '').replace(/\s*\(.*?\)\s*/g, ' ').split(',')[0].replace(/\s+cũ$/i, '').replace(/\s+/g, ' ').trim();
  a = a.replace(/^(Quận|Huyện|Thị xã|Phường|Xã|TP\.?|Thành phố)\s+(?=\D)/i, '').trim();
  if (!city) return a;
  if (!a || a.toLowerCase() === city.toLowerCase()) return city;
  if (a.toLowerCase().includes(city.toLowerCase())) return a;
  return `${a}, ${city}`;
}

/**
 * Trả về imageSeo mới cho một quán.
 * @param {object} v quán (name, type, area, images, imageSeo)
 * @param {{kind:'bar'|'ktv', city:string}} o city: tên thành phố hiển thị (Hà Nội, Sài Gòn…)
 */
export function buildImageSeo(v, { kind, city }) {
  const images = (v.images || []).filter(Boolean);
  const old = new Map((v.imageSeo || []).filter(m => m && m.src).map(m => [m.src, m]));
  const name = String(v.name || '').trim();
  const typeLabel = kind === 'ktv' ? 'Karaoke' : (TYPE_LABEL[v.type] || v.type || 'Bar');
  const typeLow = kind === 'ktv' ? 'karaoke' : typeLabel.toLowerCase();
  const place = placeOf(v.area, city);
  const M = images.length;
  const out = images.map((src, i) => {
    const m = old.get(src) || {};
    const n = i + 1, nm = M > 1 ? `${n}/${M}` : '';
    const keep = { ...(m.credit ? { credit: m.credit } : {}), ...(m.source ? { source: m.source } : {}) };
    if (m.alt && isStock(m)) return { src, alt: m.alt, title: m.title || m.alt, caption: m.caption || m.alt, ...keep, _fixed: true };
    const title = `${name} – ${typeLabel} ${city || ''}`.trim() + (nm ? ` – ảnh ${nm}` : '') + ' | TopChill';
    const tpl = !m.alt || m.alt.startsWith(`${name} – `);
    if (tpl) {
      const label = imageLabel(src);
      const ref = /tham khảo/i.test(m.caption || '') ? 'Ảnh tham khảo: ' : '';
      const alt = `${name} – ${typeLabel} ${place}: ${label}` + (nm ? ` ảnh ${nm}` : ' quán');
      const caption = `${ref}${ref ? label : cap1(label)} ${name}, ${typeLow} ở ${place}` + (nm ? ` – ảnh ${nm}` : '');
      return { src, alt, title, caption, ...keep, _fixed: true };
    }
    return { src, alt: m.alt.replace(NUM_TAIL, ''), title, caption: (m.caption || m.alt).replace(NUM_TAIL, ''), ...keep, _nm: nm };
  });
  // Alt/caption viết tay bị trùng trong cùng quán: thêm số thứ tự ảnh.
  for (const f of ['alt', 'caption']) {
    const seen = new Map();
    for (const m of out) seen.set(m[f], (seen.get(m[f]) || 0) + 1);
    for (const m of out) if (!m._fixed && seen.get(m[f]) > 1 && m._nm) m[f] += ` – ảnh ${m._nm}`;
  }
  return out.map(({ _fixed, _nm, ...m }) => m);
}

/** Đọc tên thành phố (id → tên) từ src/app.html, như build. */
export function cityNames(appHtml, runInNewContext) {
  const ci = appHtml.indexOf('const CITIES=['), ce = appHtml.indexOf('const cityName', ci);
  if (ci < 0 || ce < 0) return {};
  return Object.fromEntries(runInNewContext(appHtml.slice(ci, ce) + ';CITIES').map(c => [c.id, c.name]));
}
