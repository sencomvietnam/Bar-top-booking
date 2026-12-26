// TopChill – bộ build trang tĩnh chuẩn SEO. Không cần cài thư viện: `node src/build.mjs`
// Nguồn: src/app.html (app + dữ liệu bar), src/seo-data.mjs (nội dung thành phố), content/blog/*.md (bài viết)
// Đầu ra: thư mục gốc repo (GitHub Pages phục vụ trực tiếp).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { barStory, TYPE, COMMON_TIPS } from './bar-story.mjs';
import { CITY_SEO } from './seo-data.mjs';
import { LOGO } from './logo.mjs';
import { tcScore, TC_CRITERIA } from './score.mjs';
import { scrubVenue, makeAnSoNha } from './an-so-nha.mjs';
import { buildImageSeo } from './anh-chu-thich.mjs';
/* sharp (optionalDependencies): sinh ảnh nhỏ cho srcset ảnh tự host. Không cài được hoặc NO_THUMBS=1 thì build vẫn chạy, ảnh giữ bản gốc, không srcset. */
let sharp = null;
if (process.env.NO_THUMBS !== '1') { try { sharp = (await import('sharp')).default; } catch { console.log('Không nạp được sharp: bỏ qua ảnh nhỏ (srcset ảnh tự host).'); } }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Thư mục đầu ra: mặc định gốc repo (GitHub Pages). Cloudflare Pages dùng OUT_DIR=dist để chỉ đưa bản build lên, không kèm mã nguồn.
const OUT = process.env.OUT_DIR ? path.resolve(ROOT, process.env.OUT_DIR) : ROOT;
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/config.json'), 'utf8'));
const PROMO = CFG.promo || { max: 15, golden: '19:00–21:00', advance: 'trước 24h' };
const SITE = CFG.siteUrl.replace(/\/$/, '');
const BASE = CFG.basePath.endsWith('/') ? CFG.basePath : CFG.basePath + '/';
const INDEX = !!CFG.allowIndexing;
const TODAY = new Date().toISOString().slice(0, 10);
const GENERATED = []; // các thư mục/tệp do build sinh ra (để dọn sạch khi build lại)

/* ---------- tiện ích ---------- */
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
  .toLowerCase().replace(/&/g, ' va ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const fmt = n => Number(n).toLocaleString('vi-VN');
const url = p => SITE + '/' + p.replace(/^\//, '');          // URL tuyệt đối
/* Danh sách SEO (src/seo/*.txt): mỗi dòng một đường dẫn, phần sau dấu # là ghi chú.
   - noindex-s3.txt: trang S3 tuần 1, đặt meta robots "noindex, follow" và bỏ khỏi sitemap.xml; trang và link nội bộ giữ nguyên.
   - sitemap-anh-bo.txt: ảnh không đưa vào image:image của sitemap.xml; file ảnh và ảnh trên trang giữ nguyên. */
const seoList = f => { const p = path.join(ROOT, 'src/seo', f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split(/\r?\n/).map(x => x.replace(/#.*/, '').trim()).filter(Boolean) : []; };
const NOINDEX_FOLLOW = new Set(seoList('noindex-s3.txt').map(x => x.replace(/^https?:\/\/[^/]+/, '').replace(/^\//, '')));
const SITEMAP_IMG_SKIP = new Set(seoList('sitemap-anh-bo.txt').map(x => x.replace(/^https?:\/\/[^/]+/, '')));
/* Title/meta viết tay cho trang quán (src/seo/bar-title-meta.json, khoá = slug): thay title/meta tự sinh ở <title>, og:title,
   meta description, og:description; không cắt bớt, chỉ cảnh báo khi title > 65 hoặc meta > 160 ký tự. Slug, tên quán trong JSON-LD giữ nguyên.
   h1: thay chữ thẻ H1 (breadcrumb, các H2, JSON-LD vẫn dùng tên quán). mo: đoạn mở 30–55 chữ ngay dưới H1. Trang quán đã đóng hoặc tạm ngừng (offBarPage) không dùng hai trường này.
   afterDesc: đoạn thêm ngay sau đoạn mô tả đầu tiên của mục "Giới thiệu". descReplace: [chữ cũ, chữ mới] chỉ sửa mô tả quán trên trang đó (data.json, thẻ quán ở trang khác giữ nguyên). */
const BAR_SEO = (() => { const p = path.join(ROOT, 'src/seo/bar-title-meta.json'); if (!fs.existsSync(p)) return {};
  return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(p, 'utf8'))).filter(([k]) => !k.startsWith('_'))); })();
/* Cụm khu vực viết tay cho trang loại hình × thành phố (src/seo/landing-areas.json, khoá = đường dẫn trang, vd "lounge-ha-noi/"):
   thay cụm khu vực tự sinh ở meta description và đoạn mở đầu khi danh sách khu bị lặp (vd "Hoàn Kiếm, Quận Hoàn Kiếm"). */
const LAND_AREAS = (() => { const p = path.join(ROOT, 'src/seo/landing-areas.json'); if (!fs.existsSync(p)) return {};
  return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(p, 'utf8'))).filter(([k]) => !k.startsWith('_'))); })();
/* Nội dung viết tay cho trang loại hình hoặc khu vực (src/seo/hub-seo.json, khoá = đường dẫn trang): title, desc, intro, faq và danh sách quán. */
const HUB_SEO = (() => { const p = path.join(ROOT, 'src/seo/hub-seo.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {}; })();
/* Khối trả lời nhanh (src/seo/tra-loi-nhanh.json, 24/12/2026): title, desc, dòng ✓ dưới H1, bảng chọn nhanh và FAQ riêng cho trang thành phố, loại hình, khu vực.
   h1, mo (25/12/2026): thay chữ thẻ H1 và thêm đoạn mở ngay dưới H1, chỉ cho trang loại hình × thành phố (landingPage). */
const NHANH = (() => { const p = path.join(ROOT, 'src/seo/tra-loi-nhanh.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {}; })();
/* Chữ H1 và đoạn mở viết tay. Lưới ẩn số nhà ở write() bỏ qua <h1> nên H1 viết tay phải lọc tại đây; đoạn mở được lọc ở write() như các đoạn khác. */
const h1Tay = t => esc(anSoNha(t));
const moHtml = (t, nut) => t ? `<p class="mo">${esc(t)}</p>${nut}` : ''; // có đoạn mở thì nút Đặt Bàn Ngay đứng ngay sau, để vẫn nằm ở màn hình đầu điện thoại
const moLech = (h1, mo) => { const n = String(mo || '').trim().split(/\s+/).filter(Boolean).length;
  return [h1 && h1.length > 60 ? `h1 ${h1.length} ký tự` : '', mo && (n < 30 || n > 55) ? `mo ${n} chữ` : ''].filter(Boolean); };
const hubBars = o => { const q = HUB_SEO[o.path]?.quan; return q ? q.map(s => BARS.find(b => b.path === `bar/${s}/`) || (() => { throw new Error(`hub-seo.json: không có quán ${s}`); })()) : o.bars; };
const href = p => BASE + p.replace(/^\//, '');              // đường dẫn trong site
const UNS = (id, w) => /^(https?:|\/)/.test(id) ? id : `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w || 800}&q=70`;
/* Trang ẩn (noindex) không nhận link từ trang đang hiện (23/12/2026). src/seo/link-trang-an.json: trang ẩn → trang đích đang index.
   - Trang khác: link trỏ sang trang đích. Trên chính trang đích và /so-do-web/: tên để dạng chữ (sơ đồ web thì bỏ cả dòng).
   - ItemList trong JSON-LD bỏ mục trỏ tới trang ẩn và đánh số lại. Trang ẩn thì giữ nguyên link để khách đang xem vẫn đi tiếp được.
   Muốn mở lại một trang: xoá dòng của trang đó ở noindex-s3.txt và ở tệp JSON này. */
const LINK_AN = (() => { const p = path.join(ROOT, 'src/seo/link-trang-an.json'); if (!fs.existsSync(p)) return {};
  return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(p, 'utf8'))).filter(([k]) => !k.startsWith('_'))); })();
const linkAn = (rel, html) => {
  const p = rel.replace(/index\.html$/, '');
  if (!/(^|\/)index\.html$/.test(rel) || LINK_AN[p] !== undefined || NOINDEX_FOLLOW.has(p)) return html;
  const tim = h => { const m = /^([^"#?]*)/.exec(h)[1]; const k = m.startsWith(SITE + '/') ? m.slice(SITE.length + 1) : m.startsWith(BASE) ? m.slice(BASE.length) : ''; return k && LINK_AN[k] !== undefined ? k : ''; };
  if (p === 'so-do-web/') html = html.replace(/<li><a href="([^"]*)">[^<]*<\/a><\/li>/g, (m, h) => tim(h) ? '' : m);
  html = html.replace(/<a\b([^>]*?)\shref="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (m, a, h, b, t) => {
    const k = tim(h); if (!k) return m;
    const d = LINK_AN[k];
    if (d === '') return m; // chỉ bỏ ở sơ đồ web
    if (/btn-ghost/.test(a + b) && t.trim() === 'Xem chi tiết') return ''; // không còn trang chi tiết để xem
    return d === p || p === 'so-do-web/' ? `<span${a}${b}>${t}</span>` : `<a${a} href="${href(d)}"${b}>${t}</a>`;
  });
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (m, a, j, z) => {
    if (!j.includes('"ItemList"')) return m;
    let o; try { o = JSON.parse(j); } catch { return m; }
    let doi = false;
    const di = x => { if (Array.isArray(x)) return x.forEach(di); if (!x || typeof x !== 'object') return;
      if (x['@type'] === 'ItemList' && Array.isArray(x.itemListElement)) { const l = x.itemListElement.filter(e => !tim(String(e.url || e.item?.url || e.item || '')));
        if (l.length !== x.itemListElement.length) { doi = true; x.itemListElement = l.map((e, i) => ({ ...e, position: i + 1 })); if (x.numberOfItems) x.numberOfItems = l.length; } }
      Object.values(x).forEach(di); };
    di(o);
    return doi ? a + JSON.stringify(o).replace(/</g, '\\u003c') + z : m;
  });
};
function write(rel, html) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (/\.html$/.test(rel)) html = linkAn(rel, html);
  if (HIDE_ADDR && /\.(html|xml|txt|json)$/.test(rel)) html = anSoNha(html, rel);
  if (/(^|\/)index\.html$/.test(rel)) lmNote(rel.replace(/index\.html$/, ''), html);
  fs.writeFileSync(f, html);
  GENERATED.push(rel);
}
/* lastmod thật cho sitemap.xml. src/seo/lastmod.json lưu mỗi trang: [ngày đổi nội dung gần nhất (giờ VN), mã băm nội dung].
   - Trang quán (bar/…, karaoke/…): băm dữ liệu của quán sau khi build xử lý (bỏ trường nội bộ, chữ ảnh SEO, thứ tự ghim) cùng hotline, khuyến mãi chung.
   - Trang khác: băm HTML, bỏ phần đổi theo ngày build (mã ?v=, "cập nhật dd/mm/yyyy") và phần chỉ là giao diện
     (thẻ <link> preload/preconnect/stylesheet, khối <style>, <noscript> rỗng sau khi bỏ link; gộp khoảng trắng). Đổi font/CSS không làm đổi lastmod;
     title, meta, JSON-LD và nội dung trang vẫn được băm.
   Mã băm khác lần trước thì ngày = hôm nay. Bài blog vẫn dùng `updated`. Build trên GitHub commit lại tệp này.
   Sửa giao diện trang quán mà muốn báo Google đọc lại: tăng LASTMOD_REV. Mốc ban đầu: scripts/lastmod-seed.mjs. */
const LASTMOD_FILE = path.join(ROOT, 'src/seo/lastmod.json');
const LASTMOD_REV = 1;
const LM_SIG = new Map(), LM_VKEY = new Map(), LM_HASH = new Map(), LM_INFO = process.env.LASTMOD_INFO ? {} : null;
const h12 = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const LM_SKIP = ['imageSeo', 'hue', 'pin', 'sources', 'photoSources', 'source9lifeId', 'verify', 'wardFrom', 'segRank'];
const lmSig = (kind, v, extra) => h12(JSON.stringify([LASTMOD_REV, kind, CFG.hotline, PROMO, Object.fromEntries(Object.entries(v).filter(([k]) => !LM_SKIP.includes(k))), extra || null]));
// srcset/sizes trên <img> và 2 lệnh gỡ chúng trong HEAD_SCRIPT chỉ là thuộc tính tải ảnh: bỏ khỏi chữ ký để thêm/sửa srcset không đổi lastmod (và không gửi IndexNow) cả loạt trang.
const LM_SRCSET_JS = "el.removeAttribute('srcset');el.removeAttribute('sizes');";
const lmStrip = html => html.replace(/<img\b[^>]*>/g, t => t.replace(/\s(?:srcset|sizes)="[^"]*"/g, '')).split(LM_SRCSET_JS).join('').replace(/<link rel="(?:preload|preconnect|dns-prefetch|stylesheet)"[^>]*>/g, '').replace(/<style[^>]*>[\s\S]*?<\/style>/g, '').replace(/<noscript>\s*<\/noscript>/g, '').replace(/\s+/g, ' ');
function lmNote(p, html) {
  const sig = LM_SIG.get(p);
  LM_HASH.set(p, sig || h12(lmStrip(html).split(`?v=${STAMP}`).join('?v=').split(fmtDate(TODAY)).join('').split(fmtDate(TODAY_VN)).join('').split(TODAY).join('').split(TODAY_VN).join('')));
  if (LM_INFO) { const main = (html.match(/<main[\s\S]*?<\/main>/) || [html])[0];
    LM_INFO[p] = { venue: LM_VKEY.get(p) || null, links: [...new Set([...main.matchAll(/href="(?:https?:\/\/[^/"]+)?\/((?:bar|karaoke|blog)\/[a-z0-9-]+\/)"/g)].map(m => m[1]))] }; }
}
const clip = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, c.lastIndexOf(' ')).replace(/[,.;:–-]+$/, '') + '…'; };
const fmtDate = d => { const [y, m, dd] = String(d).split('-'); return `${dd}/${m}/${y}`; };

/* ---------- 1. Dữ liệu từ app ---------- */
/* Dữ liệu bar, khuyến mãi, dải tin: content/data.json (sửa bằng trang /quan-ly/) */
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/data.json'), 'utf8'));
const TODAY_ISO = new Date().toISOString().slice(0, 10);
/* Ẩn địa chỉ chi tiết: chỉ hiện khu vực, khách nhắn/gọi tổng đài để nhận địa chỉ.
   Chỉ xử lý lúc build, không sửa data.json (admin vẫn giữ địa chỉ gốc). */
const HIDE_ADDR = CFG.hideAddress !== false;
/* Sếp chốt 08/12/2026: bỏ cả số nhà, tên đường khỏi mọi chữ khách thấy và Google đọc (mô tả, chú thích ảnh, JSON-LD,
   sitemap ảnh, blog, dữ liệu nhúng). Chỉ giữ phường (lấy từ dữ liệu sẵn có, không đoán) kèm khu vực. Xem src/an-so-nha.mjs.
   Lớp 1: dữ liệu từng quán. Lớp 2 (write): lưới an toàn cho chữ tự do còn lại, giữ nguyên title, H1, og:title và tên quán. */
const AN_LOG = process.env.AN_SO_NHA_LOG ? [] : null;
/* Ô bảng blog chỉ ghi địa chỉ: thay bằng "phường, khu vực" của quán cùng hàng (tìm theo tên hoặc link), không thấy thì "—". */
let CELL_MAP = null;
const cellKey = t => String(t).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cellLoc = row => {
  if (!CELL_MAP) {
    CELL_MAP = new Map();
    const add = (k, v) => { if (k) CELL_MAP.set(k, CELL_MAP.has(k) && CELL_MAP.get(k) !== v ? '' : v); };
    for (const b of [...(DATA.bars || []), ...(DATA.ktv || [])].filter(x => !x.hidden)) {
      const v = [b.ward, String(b.area || '').replace(/\s*\(.*?\)/, '')].filter(Boolean).join(', ');
      add(cellKey(b.name), v); add('/' + slugify(b.name) + '/', v);
    }
  }
  const href = row.match(/href="(?:https?:\/\/[^/"]+)?\/(?:bar|karaoke)(\/[a-z0-9-]+\/)"/);
  if (href && CELL_MAP.get(href[1])) return CELL_MAP.get(href[1]);
  for (const c of row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)) { const v = CELL_MAP.get(cellKey(c[1])); if (v) return v; }
  return '';
};
/* Giữ nguyên tên quán và tiêu đề bài blog (thẻ bài, link chân trang, JSON-LD headline); năm trước tên thành phố không phải số nhà.
   Hai danh sách đọc ở lần ghi trang đầu tiên, lúc đã có POSTS và CITIES. */
/* Tên riêng bắt đầu bằng số, không có trong data.json nhưng được nhắc trong bài: không phải số nhà. */
const TEN_CO_SO = ['7 Bridges Brewing', '7 Bridges', '7 Thao Dien', '3 Cô Tiên', 'The 50 Discovery'];
const anSoNha = HIDE_ADDR ? makeAnSoNha(() => [...TEN_CO_SO.flatMap(n => [n, esc(n)]), ...[...(DATA.bars || []), ...(DATA.ktv || [])].map(b => b.name).flatMap(n => [n, esc(n)]),
  ...POSTS.map(p => p.title).flatMap(t => [t, esc(t), JSON.stringify(t).slice(1, -1)])], AN_LOG, cellLoc, () => CITIES.map(c => c.name)) : (t => t);
/* Địa chỉ gốc chỉ giữ trong bộ nhớ để xếp quán vào trang khu vực theo tuyến biển (Mỹ Khê); không in ra trang nào. */
const RAW_ADDR = new Map((DATA.bars || []).map(b => [b.id, String(b.addr || '')]));
if (HIDE_ADDR) {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/app.html'), 'utf8'), ci = appSrc.indexOf('const CITIES=['), ce = appSrc.indexOf('const cityName', ci);
  const CITY_NAME = Object.fromEntries((ci < 0 || ce < 0 ? [] : vm.runInNewContext(appSrc.slice(ci, ce) + ';CITIES')).map(c => [c.id, c.name]));
  for (const b of DATA.bars || []) scrubVenue(b, CITY_NAME[b.city] || '');
  for (const k of DATA.ktv || []) scrubVenue(k, 'Hà Nội');
}
/* Giá tham khảo cho quán chưa có giá: trung vị các quán cùng thành phố + loại hình (đánh dấu priceEst = ước tính) */
{
  const known = DATA.bars.filter(b => !b.hidden && b.priceKnown !== false && b.price && b.price[0] > 0);
  const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
  const r50 = v => Math.max(100, Math.round(v / 50) * 50);
  const est = (b) => {
    for (const f of [x => x.city === b.city && x.type === b.type, x => x.type === b.type, () => true]) {
      const g = known.filter(f); if (g.length >= 3) return [r50(med(g.map(x => x.price[0]))), r50(med(g.map(x => x.price[1])))];
    }
    return [300, 700];
  };
  for (const b of DATA.bars) if (!b.hidden && (b.priceKnown === false || !b.price || !b.price[0])) { b.price = est(b); b.priceKnown = true; b.priceEst = true; }
}
/* K18: nhãn "đối tác" chỉ gắn cho quán có trong src/config.json > partnersConfirmed (danh sách Sếp xác nhận, S6).
   Quán còn lại không hiện nhãn/phân khúc "Đối tác". Bỏ mọi câu, mục nhắc 9Life trong mô tả và "Điểm nổi bật".
   Trường bản quyền ảnh (creditText/acquireLicensePage) giữ nguyên tới khi có S15. */
const PARTNER_OK = new Set(CFG.partnersConfirmed || []);
const no9 = t => !/9\s*life/i.test(t);
const ktvSeg = k => k.segment === 'Đối tác' && !PARTNER_OK.has(k.slug) && !PARTNER_OK.has(k.id) ? '' : (k.segment || '');
/* Trạng thái quán (24/12/2026): trường "status" của quán trong content/data.json, cũng chỉnh được ở /quan-ly/.
   Bỏ trống: đang nhận đặt bàn. "closed": đã ngừng hoạt động. "paused": tạm ngừng nhận đặt bàn.
   "renamed": quán đã đổi tên, TopChill ngừng nhận đặt bàn (không ghi quán đóng cửa).
   Quán có status chỉ còn trang riêng (offBarPage: dòng trạng thái + quán đang mở gần đó), không có trong BARS nên tự rời mọi danh sách,
   số đếm, gợi ý và form chọn quán. Quán mở lại: xoá trường "status", mọi chỗ trở lại như cũ. */
const BAR_STATUS = {
  closed: { label: 'Đã ngừng hoạt động', title: 'đã ngừng hoạt động' },
  paused: { label: 'Tạm ngừng nhận đặt bàn', title: 'tạm ngừng nhận đặt bàn' },
  renamed: { label: 'Quán đã đổi tên, TopChill ngừng nhận đặt bàn tại đây', title: 'TopChill ngừng nhận đặt bàn' },
};
for (const b of DATA.bars) if (b.status && !BAR_STATUS[b.status]) throw new Error(`content/data.json: quán "${b.name}" có status "${b.status}", chỉ dùng ${Object.keys(BAR_STATUS).join(', ')} hoặc bỏ trống.`);
const prepBar = b => {
  const x = { ...b };
  if (x.promoUntil && x.promoUntil < TODAY_ISO) { x.bonus = 'Ưu đãi mới đang cập nhật, chat tổng đài để hỏi'; x.bonusNote = ''; }
  x.images = (x.images || []).map(p => p.startsWith('/') ? (CFG.basePath.replace(/\/$/, '') + p) : p);
  x.tc = tcScore(x);
  return x;
};
const LIVE_BARS = DATA.bars.filter(b => !b.hidden && !b.status).map(prepBar);
const OFF_BARS = DATA.bars.filter(b => !b.hidden && b.status).map(prepBar);
let APP = fs.readFileSync(path.join(ROOT, 'src/app.html'), 'utf8');
{ const a = APP.indexOf('const BARS=['), marker = APP.indexOf('const pad=', a), z = APP.lastIndexOf('];', marker);
  if (a < 0 || z < 0) throw new Error('Không tìm thấy BARS trong app.html');
  APP = APP.slice(0, a) + 'const BARS=' + JSON.stringify(LIVE_BARS) + ';' + APP.slice(z + 2);
  APP = APP.replace('const KTV=[];', 'const KTV=' + JSON.stringify((DATA.ktv || []).filter(k => !k.hidden).sort((a, b) => (a.pin || 999) - (b.pin || 999)).slice(0, 8).map(k => ({ n: k.name, s: k.slug, a: String(k.area || '').replace(/^(Quận|Huyện|Thị xã)\s*/i, ''), ad: HIDE_ADDR ? (k.ward || '') : String(k.addr || '').split(', Phường')[0], g: ktvSeg(k), p: k.price || [], h: k.hours || '', i: (k.images || [])[0] || '' }))).replace(/</g, '\\u003c') + ';');
  { const BK = CFG.web3formsKey ? { kind: 'w3f', url: 'https://api.web3forms.com/submit', key: CFG.web3formsKey }
      : CFG.bookingEndpoint ? { kind: 'url', url: CFG.bookingEndpoint }
      : CFG.bookingEmail ? { kind: 'fs', url: 'https://formsubmit.co/ajax/' + CFG.bookingEmail } : null;
    APP = APP.replace("const BOOKING=null;", 'const BOOKING=' + JSON.stringify(BK) + ';'); }
  APP = APP.split('__PROMO_MAX__').join(String(PROMO.max)).split('__PROMO_GOLDEN__').join(PROMO.golden).split('__PROMO_ADV__').join(PROMO.advance);
  APP = APP.split('__TEL__').join(CFG.hotline.replace(/\s/g, '')).split('__HOTLINE__').join(CFG.hotline);
  APP = APP.replace(/const CONTACT=\{[^}]*\};/, 'const CONTACT=' + JSON.stringify({ tel: CFG.hotline.replace(/\s/g, ''), show: CFG.hotline, zalo: CFG.zalo || CFG.hotline.replace(/\s/g, ''), tg: CFG.telegram || '', tgUser: (CFG.telegramUser || '').replace(/^@/, '') }) + ';');
  APP = APP.replace('/*TC_LOOK*/', () => fs.readFileSync(path.join(ROOT, 'src/look.css'), 'utf8'));
  APP = APP.replace('const TICKER=[];', 'const TICKER=' + JSON.stringify(DATA.ticker || []).replace(/</g, '\\u003c') + ';');
  // font tự host: chèn @font-face (src/fonts.css) vào đầu <style> của trang chủ, đường dẫn font tính từ gốc site
  if (!APP.includes('/*TC_FONTS*/')) throw new Error('Không thấy /*TC_FONTS*/ trong app.html');
  APP = APP.replace('/*TC_FONTS*/', () => fs.readFileSync(path.join(ROOT, 'src/fonts.css'), 'utf8').replace(/url\(fonts\//g, `url(${BASE}assets/fonts/`)); }
function grab(start, end) {
  const a = APP.indexOf(start); const b = APP.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('Không tìm thấy dữ liệu: ' + start);
  return APP.slice(a, b);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  grab('const CITIES=[', 'const cityName') +
  grab('const BARS=[', 'const pad=') +
  grab('const MENU={', 'const GROUPS=') +
  grab('const POOL={', 'function imgTag') +
  ';this.out={CITIES,BARS,MENU,POOL,TYPE_POOL,CITY_IMG};', ctx);
const { CITIES, BARS, MENU, POOL, TYPE_POOL, CITY_IMG } = ctx.out;
/* K30: dữ liệu nhúng trong /, /kham-pha/, /hoi-nhom/ bỏ trường nguồn nội bộ (source9lifeId, sources, photoSources)
   và imageSeo (app không dùng). Giữ priceEst: app dùng để hiện "(tham khảo)" cạnh giá ước tính. Chỉ lọc bản nhúng vào app, sau khi build đã đọc BARS đầy đủ ở trên:
   trang quán, JSON-LD ảnh và sitemap ảnh vẫn dùng imageSeo như cũ. */
{ const APP_DROP = ['source9lifeId', 'sources', 'photoSources', 'imageSeo', 'ward', 'wardFrom'];
  const appBar = b => {
    const x = Object.fromEntries(Object.entries(b).filter(([k]) => !APP_DROP.includes(k)));
    // facts.sources: URL nguồn, nhiều slug có số nhà, tên đường. App không dùng.
    if (x.facts && 'sources' in x.facts) { const { sources, ...f } = x.facts; x.facts = f; }
    // App chỉ in giờ khi đã xác minh, giống trang quán.
    if (x.hoursKnown !== true) x.hoursKnown = false;
    // Tốc độ trang chủ: app không đọc facts/verify/stockImage; khung quán chỉ cần 6 ảnh đầu (trang quán vẫn đủ ảnh).
    delete x.facts; delete x.guide; delete x.verify; delete x.stockImage;
    if (Array.isArray(x.images) && x.images.length > 6) x.images = x.images.slice(0, 6);
    return x;
  };
  const full = 'const BARS=' + JSON.stringify(LIVE_BARS) + ';', i = APP.indexOf(full);
  if (i < 0) throw new Error('K30: không tìm thấy BARS đã nhúng trong app.html');
  APP = APP.slice(0, i) + 'const BARS=' + JSON.stringify(LIVE_BARS.map(appBar)) + ';' + APP.slice(i + full.length); }
const pad = n => String(n).padStart(2, '0');
const P = b => b.partner !== false;
/* Giờ mở cửa chỉ in khi đã xác minh (hoursKnown === true), giống JSON-LD. Quán chưa xác minh (false hoặc chưa có trường) hiện câu gọi xác nhận. */
const hoursOk = b => b.hoursKnown === true;
/* Giờ khác nhau theo ngày: facts.openDays ghi phần khác, facts.ld là openingHours cho JSON-LD (vd On The Rocks). */
const hoursFull = b => b.facts?.ld && b.facts.openDays ? `${b.hours} (${b.facts.openDays})` : b.hours;
const hoursTxt = b => hoursOk(b) ? b.hours : b.guide?.hoursCell || (b.guide?.hoursNote ? 'Chưa xác nhận giờ cụ thể, gọi tổng đài trước khi đi' : 'Mở tối đến khuya, gọi xác nhận');
/* Điểm TopChill: điểm biên tập (src/score.mjs), không phải đánh giá của khách */
const tcBadge = b => b.tc ? `<span class="tcsc" title="Điểm TopChill: điểm biên tập theo không gian, âm nhạc, giá, vị trí"><b>${b.tc.s.toFixed(1)}</b>Điểm TopChill</span>` : '';
const priceTxtS = b => b.priceKnown === false ? 'Gọi để giữ bàn' : `${b.priceEst ? 'Khoảng ' : ''}${b.price[0]}k–${b.price[1]}k/người`;
// Gallery ảnh: vuốt ngang trên điện thoại, lưới trên máy tính, bấm để phóng to (lightbox).
const galSrc = u => /^https?:/.test(u) ? u : (BASE + String(u).replace(/^\//, ''));
/* Kích thước thật của ảnh WebP trong content/ (đọc 30 byte đầu tệp, không cần thư viện). Ảnh ngoài hoặc không đọc được: null. */
const DIM = new Map();
function imgDim(u) {
  if (!u || /^https?:/.test(u)) return null;
  if (DIM.has(u)) return DIM.get(u);
  let d = null;
  try {
    const rel = String(u).startsWith(BASE) ? String(u).slice(BASE.length) : String(u).replace(/^\/+/, '');
    const fd = fs.openSync(path.join(ROOT, 'content', rel), 'r'), b = Buffer.alloc(30);
    fs.readSync(fd, b, 0, 30, 0); fs.closeSync(fd);
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const t = b.toString('ascii', 12, 16);
      if (t === 'VP8X') d = [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      else if (t === 'VP8 ') d = [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      else if (t === 'VP8L') { const x = b.readUInt32LE(21); d = [1 + (x & 0x3fff), 1 + ((x >>> 14) & 0x3fff)]; }
    }
  } catch { d = null; }
  if (d && !(d[0] > 0 && d[1] > 0)) d = null;
  DIM.set(u, d);
  return d;
}
const dimAttr = u => { const d = imgDim(u); return d ? ` width="${d[0]}" height="${d[1]}"` : ''; };
/* Ảnh dạng ImageObject cho JSON-LD trang quán: đủ contentUrl, caption, width, height. */
/* Bản quyền ảnh (19/12/2026): ảnh sạch = ảnh tự host img/bars|ktv, không có trong sitemap-anh-bo.txt, không minh hoạ, không Unsplash, không 9Life.
   Ảnh sạch chưa ghi nguồn: creditText/creator/copyrightNotice TopChill. Ảnh có nguồn (foody, Google Maps…) giữ nguồn; ảnh 9Life không khai credit (xem la9Life).
   Mọi ImageObject có caption: thiếu chú thích thì lấy alt, title, rồi tên trang. */
const TC_CREDIT = { creditText: 'TopChill', creator: { '@type': 'Organization', name: 'TopChill', url: SITE + '/' }, copyrightNotice: 'TopChill' };
const relImg = u => { const s = String(u || '').replace(/^https?:\/\/[^/]+/, ''); return '/' + (s.startsWith(BASE) ? s.slice(BASE.length) : s.replace(/^\/+/, '')); };
const cleanImg = (src, m = {}) => !!src && /^\/img\/(bars|ktv)\//.test(relImg(src)) && !SITEMAP_IMG_SKIP.has(relImg(src)) && !m.illus
  && !/minh h[oọ]a/i.test(`${m.alt || ''} ${m.caption || ''}`) && !/unsplash|9\s*life/i.test(m.credit || '');
/* Ảnh 9Life (23/12/2026): không khai creditText/acquireLicensePage trong JSON-LD vì link nguồn chứa số nhà, tên đường; cũng không gắn credit TopChill. */
const la9Life = m => /9\s*life/i.test(`${m.credit || ''} ${m.source || ''}`);
const imgCredit = (src, m = {}) => la9Life(m) ? {} : ({ ...(m.credit ? { creditText: m.credit } : cleanImg(src, m) ? TC_CREDIT : {}), ...(m.source ? { acquireLicensePage: m.source } : {}) });
const capOf = (m, cap) => m.caption || m.alt || m.title || cap || undefined;
const ldImage = (src, m, cap) => { const d = imgDim(src); return { '@type': 'ImageObject', contentUrl: absImg(src), name: m.title, caption: capOf(m, cap), ...(d ? { width: d[0], height: d[1] } : {}), ...imgCredit(src, m) }; };
/* Chú thích hiện dưới mỗi ảnh (figcaption, chữ nhỏ đè lên đáy ảnh, không đổi kích thước ô). Ảnh đầu tải ngay, các ảnh sau lazy (lead: false thì ảnh đầu cũng lazy, dùng khi trang đã có ảnh LCP riêng như trang karaoke). */
function galleryHtml(list, metaOf, name, bare = false, { set = 'bar', lead = true } = {}) {
  if (!list || !list.length) return '';
  const items = list.map((u, i) => { const m = metaOf(i), cap = m.caption || m.alt, ss = imgSet(galSrc(u), i ? 'gal' : set); return `<a class="gal-it"${i === 4 && list.length > 5 ? ` data-more="+${list.length - 5}"` : ''} href="${esc(galSrc(u))}"><figure class="gal-fig"><img src="${esc(galSrc(u))}"${ss ? ` srcset="${esc(ss.srcset)}" sizes="${ss.sizes}"` : ''} alt="${esc(m.alt)}" title="${esc(m.title || m.alt)}"${dimAttr(u)} ${i || !lead ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async"><figcaption class="gal-cap">${esc(cap)}</figcaption></figure></a>`; }).join('');
  const inner = `<div class="gal${list.length === 1 ? ' one' : ''}" data-gal aria-label="Ảnh ${esc(name)}">${items}</div>${list.length > 1 ? `<p class="gal-hint">📷 ${list.length} ảnh · vuốt để xem, chạm để phóng to</p>` : ''}`;
  return (bare ? `<div class="gal-sec">${inner}</div>` : `<section class="gal-sec"><div class="wrap">${inner}</div></section>`) + GAL_JS;
}
const GAL_JS = `<script>(function(){if(window.__gal)return;window.__gal=1;var L,I,C,N,list=[],k=0,x0=null;function mk(){L=document.createElement('div');L.className='lb';L.innerHTML='<button class="lb-x" aria-label="Đóng">✕</button><button class="lb-p" aria-label="Ảnh trước">‹</button><img alt=""><button class="lb-n" aria-label="Ảnh sau">›</button><div class="lb-c"></div>';document.body.appendChild(L);I=L.querySelector('img');C=L.querySelector('.lb-c');L.querySelector('.lb-x').onclick=cl;L.querySelector('.lb-p').onclick=function(e){e.stopPropagation();go(-1)};L.querySelector('.lb-n').onclick=function(e){e.stopPropagation();go(1)};L.onclick=function(e){if(e.target===L)cl()};L.addEventListener('touchstart',function(e){x0=e.touches[0].clientX},{passive:true});L.addEventListener('touchend',function(e){if(x0==null)return;var d=e.changedTouches[0].clientX-x0;if(Math.abs(d)>40)go(d<0?1:-1);x0=null})}function sh(){var a=list[k];I.src=a.href;I.alt=a.querySelector('img').alt;var f=a.querySelector('figcaption'),c=f?f.textContent:(a.dataset.cap||'');C.textContent=/\\d\\/\\d+\\)?$/.test(c)?c:(k+1)+'/'+list.length+(c?' · '+c:'')}function go(d){k=(k+d+list.length)%list.length;sh()}function cl(){L.classList.remove('on');document.documentElement.style.overflow=''}document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-gal] a');if(!a)return;e.preventDefault();if(!L)mk();list=[].slice.call(a.parentNode.querySelectorAll('a'));k=list.indexOf(a);sh();L.classList.add('on');document.documentElement.style.overflow='hidden'});document.addEventListener('keydown',function(e){if(!L||!L.classList.contains('on'))return;if(e.key==='Escape')cl();if(e.key==='ArrowRight')go(1);if(e.key==='ArrowLeft')go(-1)})})();</script>`;
// Nhóm khách phù hợp theo loại hình — luôn ghi rõ là ƯỚC TÍNH, không phải số liệu quán công bố.
const GROUP_EST = { Club: [4, 20], Lounge: [2, 12], Rooftop: [2, 10], 'Cocktail bar': [2, 6], Pub: [2, 12], 'Beach club': [2, 15], 'Jazz bar': [2, 6], 'Whisky bar': [2, 6], 'Garden bar': [2, 10] };
const FIT_EST = { Club: 'nhóm bạn quẩy, sinh nhật, tiệc cuối năm', Lounge: 'tiếp khách, sinh nhật, nhóm bạn trò chuyện', Rooftop: 'hẹn hò, ngắm thành phố, tiếp khách', 'Cocktail bar': 'hẹn hò, nhóm nhỏ thưởng thức cocktail', Pub: 'nhóm bạn uống bia, xem bóng đá, liên hoan', 'Beach club': 'nhóm bạn, du lịch, ngắm hoàng hôn', 'Jazz bar': 'hẹn hò, nghe nhạc sống', 'Whisky bar': 'tiếp khách, nhâm nhi whisky', 'Garden bar': 'nhóm bạn, ngồi ngoài trời' };
function quickFacts(b, c) {
  const f = b.facts || {}, pk = b.priceKnown !== false, hk = hoursOk(b), L = [];
  L.push(`<b>${esc(b.name)}</b> là ${esc(b.type.toLowerCase())} ở ${esc([b.ward, b.area].filter(Boolean).join(', '))}, ${esc(c.name)}${b.addr ? `, địa chỉ ${esc(b.addr)}` : ''}.`);
  if (hk) L.push(`Giờ mở cửa: ${esc(b.hours)}${f.openDays ? ` (${esc(f.openDays)})` : ''}${f.hoursNote ? ` <em class="muted">(có nguồn ghi ${esc(f.hoursNote)})</em>` : ''}.`);
  else if (b.guide?.hoursNote) L.push(`Giờ mở cửa: ${esc(b.guide.hoursNote)}.`);
  else if (f.hoursNote) L.push(`Giờ mở cửa: theo nguồn công khai khoảng ${esc(f.hoursNote)} <em class="muted">(các nguồn ghi khác nhau, gọi tổng đài xác nhận)</em>.`);
  else if (f.openDays) L.push(`Ngày mở cửa: ${esc(f.openDays)}.`);
  if (f.capacity) L.push(`Sức chứa: khoảng ${fmt(f.capacity)} khách.`);
  if (f.vip) L.push(f.vip === true ? 'Có khu/bàn VIP.' : `VIP: ${esc(String(f.vip).replace(/\.$/, ''))}.`);
  if (f.minSpend) L.push(`Giá bàn / chi phí vào cửa: ${esc(String(f.minSpend).replace(/\.$/, ''))}.`);
  if (f.privateRoom === true) L.push('Có phòng riêng (private room) cho nhóm.');
  L.push(pk ? `Mức chi tham khảo: ${fmt(b.price[0] * 1000)}đ – ${fmt(b.price[1] * 1000)}đ mỗi người.` : 'Mức chi: chưa có giá công bố, gọi tổng đài để hỏi.');
  if (b.music || f.music) L.push(`Nhạc: ${esc(f.music || b.music)}.`);
  if (f.dress || b.dress) L.push(`Dress code: ${esc(f.dress || b.dress)}.`);
  if (f.age) L.push(`Độ tuổi: chỉ nhận khách ${esc(f.age)}, mang CCCD.`);
  (f.highlights || []).filter(h => !/sức chứa/i.test(h)).slice(0, 3).forEach(h => L.push(`${esc(h)}.`.replace(/\.\.$/, '.')));
  const g = b.guide ? null : GROUP_EST[b.type];
  if (g && !f.capacity) L.push(`Nhóm phù hợp: khoảng ${g[0]}–${g[1]} người <em class="muted">(ước tính theo loại hình)</em>.`);
  if (!b.guide && FIT_EST[b.type]) L.push(`Hợp với: ${FIT_EST[b.type]} <em class="muted">(ước tính)</em>.`);
  L.push(`Đặt bàn: gọi tổng đài TopChill ${esc(CFG.hotline)}, không cần cọc${P(b) ? `, giảm ${b.deal}% bill` : ''}.`);
  return `<h2 style="margin-top:28px">Thông tin nhanh về ${esc(b.name)}</h2>
    <ul class="qfacts">${L.map(x => `<li>${x}</li>`).join('')}</ul>
    <p class="muted" style="font-size:12px">${b.guide ? '' : 'Mục ghi "ước tính" là TopChill ước lượng, không phải quán công bố. '}Thông tin có thể thay đổi, gọi ${esc(CFG.hotline)} để xác nhận.</p>`;
}
const ALL_BARS = [...BARS, ...OFF_BARS]; // cả quán đang ngừng: slug, chữ ảnh, nguồn ảnh
for (const b of ALL_BARS) {
  if (!P(b)) { b.deal = 0; b.gpct = 0; b.bonus = ''; b.rating = null; b.reviews = 0; }
  const o = +b.hours.slice(0, 2); let c = +b.hours.slice(8, 10); if (c <= o) c += 24;
  b.gLabel = `${pad(o)}:00–${pad((o + 2) % 24)}:00`;
  b.slug = slugify(b.name);
  b.path = `bar/${b.slug}/`;
}
for (const c of CITIES) { c.n = BARS.filter(b => b.city === c.id).length; c.slug = 'bar-' + slugify(c.name); c.path = c.slug + '/'; c.seo = CITY_SEO[c.id] || {}; }
const cityOf = id => CITIES.find(c => c.id === id);
for (const b of ALL_BARS) if (ALL_BARS.some(x => x !== b && slugify(x.name) === slugify(b.name))) { b.slug = slugify(b.name) + '-' + slugify(cityOf(b.city).name); b.path = `bar/${b.slug}/`; }
APP = APP.replace('const SLUGS={};', 'const SLUGS=' + JSON.stringify(Object.fromEntries(BARS.map(b => [b.id, b.slug]))) + ';');
const rankOrder = { top: 0, hot: 1, null: 2 };
const pinOf = b => b.pin || 999;
const ranked = list => list.slice().sort((a, b) => (pinOf(a) - pinOf(b)) || (rankOrder[a.boost] - rankOrder[b.boost]) || (P(b) - P(a)) || (b.rating || 0) - (a.rating || 0) || ((b.tc?.s || 0) - (a.tc?.s || 0)));
const TYPE_SLUG = { 'Rooftop': 'rooftop-bar', 'Club': 'club', 'Pub': 'pub', 'Lounge': 'lounge', 'Cocktail bar': 'cocktail-bar', 'Jazz bar': 'jazz-bar', 'Whisky bar': 'whisky-bar', 'Beach club': 'beach-club', 'Garden bar': 'garden-bar' };
const typeName = t => { const l = (TYPE[t] || {}).label || t.toLowerCase(); return l.charAt(0).toUpperCase() + l.slice(1); };
const LAND = {};   // `${city}|${type}` -> { path, name, type, city, bars }
for (const c of CITIES) {
  const types = [...new Set(BARS.filter(b => b.city === c.id).map(b => b.type))];
  for (const t of types) {
    const list = ranked(BARS.filter(b => b.city === c.id && b.type === t));
    if (list.length >= 2 && TYPE_SLUG[t]) LAND[c.id + '|' + t] = { path: `${TYPE_SLUG[t]}-${slugify(c.name)}/`, name: `${typeName(t)} ${c.name}`, type: t, city: c.id, bars: list };
  }
}
// Trang theo khu vực (bar Hoàn Kiếm, bar Bãi Cháy...): chỉ tạo khi khu có từ 3 quán trở lên
const AREA_DEF = [
  ['hn', 'hoan-kiem', 'Hoàn Kiếm', 'Hoàn Kiếm', 'Khu phố cổ và quanh hồ Hoàn Kiếm là nơi tập trung nhiều sky bar, cocktail bar kín đáo và club của Hà Nội. Các quán nằm gần nhau nên bạn dễ đi bộ ghé vài nơi trong một tối.'],
  ['hn', 'ba-dinh', 'Ba Đình', 'Ba Đình|Trúc Bạch', 'Ba Đình có khu ven hồ Tây, khu Trúc Bạch và các khách sạn cao tầng, nơi có nhiều club lớn, rooftop và quán bia thủ công.'],
  ['hn', 'yen-phu', 'Yên Phụ', 'Yên Phụ', 'Khu ven hồ Tây thuộc quận Ba Đình là nơi tập trung một số club lớn của Hà Nội. Các club nằm gần nhau nên dễ di chuyển giữa các quán.', false, 'ba-dinh'],
  ['sg', 'quan-1', 'Quận 1', 'Quận 1|Q1|Bến Nghé|Bến Thành', 'Quận 1 là trung tâm Sài Gòn, nơi tập trung rooftop khách sạn, cocktail bar và speakeasy, nhiều quán nằm gần phố đi bộ Nguyễn Huệ và chợ Bến Thành.'],
  ['dn', 'hai-chau', 'Hải Châu', 'Hải Châu', 'Hải Châu là quận trung tâm Đà Nẵng ven sông Hàn, có rooftop nhìn ra sông và cầu, cùng nhiều quán cocktail, pub trong phố.'],
  ['dn', 'my-khe', 'Mỹ Khê', 'Võ Nguyên Giáp|Mỹ Khê', 'Dọc biển Mỹ Khê có rooftop khách sạn cao tầng và beach bar nhìn thẳng ra biển.', true],
  ['dn', 'an-thuong', 'An Thượng', 'An Thượng', 'An Thượng là khu phố Tây gần biển Mỹ Khê, quận Ngũ Hành Sơn, có nhiều quán nhỏ, cocktail bar và beach club.'],
  ['dl', 'truong-cong-dinh', 'Trương Công Định', 'Trương Công Định', 'Khu trung tâm Đà Lạt gần chợ Đà Lạt sôi động về đêm, có nhiều quán cocktail và pub nằm sát nhau.', false, true],
  ['nt', 'tran-phu-nha-trang', 'Trần Phú (Nha Trang)', 'Trần Phú', 'Dải ven biển trung tâm Nha Trang là nơi tập trung rooftop khách sạn, beach club và club lớn.', false, true],
  ['nt', 'pho-tay-nha-trang', 'phố Tây Nha Trang', 'Nguyễn Thiện Thuật|Trần Quang Khải|Biệt Thự', 'Phố Tây Nha Trang gần biển trung tâm, có nhiều pub và bar mở khuya.', false, true],
  ['pq', 'duong-dong', 'Dương Đông', 'Dương Đông', 'Dương Đông là trung tâm đảo Phú Quốc, có pub, cocktail bar và beach bar.'],
  ['pq', 'bai-truong', 'Bãi Trường', 'Bãi Trường|Dương Tơ', 'Bãi Trường là bờ biển phía tây nam Phú Quốc, có nhiều resort, beach club và rooftop ngắm hoàng hôn.'],
  ['ql', 'bai-chay', 'Bãi Cháy', 'Bãi Cháy|Sun World', 'Bãi Cháy là khu du lịch chính của Hạ Long với bãi tắm, phố cổ Sun World và khách sạn ven vịnh, nơi tập trung club, pub và beach club.'],
  ['ql', 'hong-gai', 'Hồng Gai', 'Hồng Gai', 'Hồng Gai nằm phía bên kia cầu Bãi Cháy, yên tĩnh hơn khu du lịch, có quán cocktail nhỏ và rooftop khách sạn.'],
  ['vt', 'bai-sau', 'Bãi Sau', 'Bãi Sau|Thùy Vân|Thắng Tam', 'Bãi Sau là bãi biển dài của Vũng Tàu, có beach bar, pub và rooftop khách sạn.'],
  ['vt', 'bai-truoc', 'Bãi Trước', 'Bãi Trước|Hạ Long|Quang Trung|Lý Tự Trọng|Phường 1|Phường 2', 'Bãi Trước là khu trung tâm Vũng Tàu, có pub, cocktail bar và quán nhạc sống.'],
  ['hp', 'hong-bang', 'Hồng Bàng', 'Hồng Bàng', 'Hồng Bàng là quận trung tâm Hải Phòng, có nhiều cocktail bar, pub bia thủ công và rooftop.'],
  ['hue', 'pho-tay-hue', 'phố Tây Huế', 'khu phố Tây', 'Phố Tây Huế gần sông Hương là nơi tập trung pub và bar của thành phố.'],
  ['ct', 'ninh-kieu', 'Ninh Kiều', 'Ninh Kiều', 'Ninh Kiều là quận trung tâm Cần Thơ gần bến Ninh Kiều, có nhiều club, beer club và lounge.'],
  ['bd', 'thu-dau-mot', 'Thủ Dầu Một', 'Thủ Dầu Một', 'Thủ Dầu Một là trung tâm tỉnh Bình Dương, có pub, beer bar và lounge.'],
];
// to: URL cũ của khu này từng có trang. Khi khu không đủ quán, URL cũ thành trang chuyển hướng về khu `to` (true: về trang thành phố).
const AREA_ALL = AREA_DEF.map(([city, key, name, pat, intro, byRaw, to]) => {
  const re = new RegExp(pat, 'i');
  const bars = ranked(BARS.filter(b => b.city === city && re.test(`${b.area} ${b.addr}${byRaw ? ' ' + (RAW_ADDR.get(b.id) || '') : ''}`)));
  return { city, key, name, pat, intro, bars, to, path: `bar-${key}/` };
});
const AREAS = AREA_ALL.filter(A => A.bars.length >= 3);
const areasOf = b => AREAS.filter(A => A.bars.includes(b));

// Sự kiện & lịch DJ: chỉ hiện sự kiện chưa qua ngày (giờ Việt Nam)
const TODAY_VN = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const EVENTS = (DATA.events || []).map(e => ({ ...e, bar: BARS.find(b => b.id === e.barId) }))
  .filter(e => e.bar && e.date >= TODAY_VN && e.name)
  .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
const barImgs = b => { if (b.images && b.images.length) return b.images.concat((POOL[TYPE_POOL[b.type]] || POOL.cocktail).slice(0, 1)); const p = POOL[TYPE_POOL[b.type]] || POOL.cocktail; const k = b.id % p.length; return p.slice(k).concat(p.slice(0, k)).slice(0, 3); };
const cityImgs = c => (CITY_IMG[c.id] || []).concat(POOL.club.slice(0, 2));
const bookHref = b => href('') + '?dat=' + b.id;

/* ảnh có dự phòng: thử lần lượt các ảnh, hết thì ẩn để lộ nền gradient */
function img(ids, w, alt, { eager = false, ratio = [16, 9], title = '', set = '' } = {}) {
  ids = [].concat(ids).filter(Boolean);
  const s = imgSet(ids[0], set, w);
  return `<img src="${esc(UNS(ids[0], w))}"${s ? ` srcset="${esc(s.srcset)}" sizes="${s.sizes}"` : ''} data-c="${esc(ids.slice(1).join('|'))}" data-w="${w}" alt="${esc(alt)}"${title ? ` title="${esc(title)}"` : ''} width="${w}" height="${Math.round(w * ratio[1] / ratio[0])}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

/* ---------- Ảnh đáp ứng (srcset) ----------
   Mỗi loại khung ảnh có bộ chiều rộng và sizes riêng, khớp CSS trong src/site.css:
   hero  .phero toàn chiều ngang.
   bar   ảnh đầu trang quán: hero và ảnh gallery đầu dùng chung một bộ srcset + sizes nên trình duyệt chỉ tải 1 tệp
         (điện thoại ẩn hero, gallery rộng 84%).
   card  .card-ph 16:9.   fs  .fs-ph 16:10.
   list  .bitem-ph: máy tính rộng 300px; điện thoại rộng 104px, cao ~160px, ảnh phủ khung nên cần ~228px chiều ngang.
   Ảnh Unsplash: lấy cỡ qua tham số w (widths). Ảnh tự host (content/img/bars|ktv, .webp): build sinh bằng sharp 2 bản rộng 400 và 800px
   dùng chung cho mọi khung (LOCAL_W, để repo không phình), ảnh gốc là cỡ lớn nhất. Riêng ảnh dọc/gần vuông trong khung cố định tỉ lệ
   (card, fs) thì cắt sẵn đúng tỉ lệ ở giữa ảnh, giống hệt object-fit:cover, để không tải phần bị che. Chỉ sinh bản nhỏ hơn ảnh gốc. */
/* 23/12/2026: trên điện thoại sizes ghi nhỏ hơn ô thật (hero/bar/ktv 66vw, list 132px) để máy màn hình 3x lấy bản 800 cho ảnh lớn và bản 400 cho ảnh nhỏ
   trong danh sách, thay vì tải ảnh gốc 1200–1440px. Độ nét còn khoảng 1,7–2,2 điểm ảnh cho mỗi điểm hiển thị. */
const IMGSET = {
  hero: { widths: [480, 800, 1200], sizes: '(max-width:720px) 66vw, 100vw' },
  bar: { widths: [480, 800, 1200], sizes: '(max-width:720px) 66vw, 100vw' },
  card: { widths: [400, 800], crop: [16, 9], sizes: '(max-width:720px) 100vw, (max-width:900px) 50vw, 360px' },
  fs: { widths: [400, 800], crop: [16, 10], sizes: '(max-width:720px) 228px, 290px' }, // điện thoại ~255px: lấy chung bản 400 với danh sách
  list: { widths: [400, 800], sizes: '(max-width:720px) 132px, 400px' },
  // ảnh chính trang karaoke .kv-dt .kv-img.big: dưới 860px rộng hết màn hình, từ 860px là cột 1.1fr của .kv-head (~560px).
  // Ảnh đầu gallery dùng chung bộ này nên trình duyệt lấy lại đúng tệp đã tải.
  ktv: { widths: [480, 800, 1200], sizes: '(max-width:720px) 66vw, (max-width:859px) 100vw, (max-width:1120px) 52vw, 560px' },
  // Ảnh thứ 2 trở đi trong bộ ảnh quán và ảnh trong thân bài viết (23/12/2026): chỉ dùng bản rộng 800. Trên điện thoại ghi 66vw (ô thật ~84–92vw)
  // để máy màn hình 3x cũng lấy bản 800 (nét ~2,2 lần ô hiển thị) thay vì ảnh gốc 1200–1440px. Bấm phóng to vẫn mở ảnh gốc.
  gal: { widths: [400, 800], local: [800], sizes: '(max-width:720px) 66vw, 290px' },
  post: { widths: [400, 800, 1200], local: [800], sizes: '(max-width:720px) 66vw, 760px' },
};
const LOCAL_W = [400, 800];
const THUMBS = new Map(); // tệp ảnh nhỏ (tương đối OUT) -> { src: tệp gốc (tương đối content/), w, h, crop: [left, top, width, height] | null }
function imgSet(u, kind, maxW = 1400) {
  const S = kind && IMGSET[kind];
  if (!S || !u) return null;
  if (!/^(https?:|\/)/.test(u)) { // mã ảnh Unsplash
    const ws = [...new Set(S.widths.filter(w => w < maxW).concat(maxW))];
    return { srcset: ws.map(w => `${UNS(u, w)} ${w}w`).join(', '), sizes: S.sizes };
  }
  if (!sharp || /^https?:/.test(u) || /[\s,]/.test(u)) return null;
  const s = String(u), rel = s.startsWith(BASE) ? s.slice(BASE.length) : s.replace(/^\/+/, '');
  if (!/^img\/(bars|ktv)\/.+\.webp$/i.test(rel)) return null;
  const d = imgDim(u);
  if (!d) return null;
  const [W, H] = d, pre = s.slice(0, s.length - rel.length);
  let crop = null, cw = W, ch = H;
  if (S.crop && W / H < 1.2) {
    const r = S.crop[0] / S.crop[1];
    if (W / H > r + 0.01) { cw = Math.round(H * r); crop = [Math.floor((W - cw) / 2), 0, cw, H]; }
    else if (W / H < r - 0.01) { ch = Math.round(W / r); crop = [0, Math.floor((H - ch) / 2), W, ch]; }
  }
  const cand = new Map();
  for (const w0 of S.local || LOCAL_W) {
    const w = Math.min(w0, cw);
    if (!crop && w >= W) continue;
    const t = rel.replace(/\.webp$/i, crop ? `-c${S.crop[0]}x${S.crop[1]}w${w}.webp` : `-w${w}.webp`); // mỗi tỉ lệ cắt một tên riêng (card 16:9 → -c16x9w400, fs 16:10 → -c16x10w400)
    THUMBS.set(t, { src: rel, w, h: Math.round(w * ch / cw), crop });
    cand.set(w, pre + t);
  }
  if (!crop) cand.set(W, s); // không cắt: ảnh gốc là cỡ lớn nhất
  if (!cand.size || (!crop && cand.size < 2)) return null;
  return { srcset: [...cand].sort((a, b) => a[0] - b[0]).map(([w, x]) => `${x} ${w}w`).join(', '), sizes: S.sizes };
}
/* Sinh các ảnh nhỏ đã đăng ký trong THUMBS (sau khi đã chép ảnh gốc sang OUT/img). Ảnh nào lỗi thì chép ảnh gốc vào đúng tên đó để không có link 404. */
/* Tốc độ trang chủ (22/12): thẻ quán và karaoke trong app hiển thị rộng tối đa ~400px nhưng dữ liệu nhúng trỏ ảnh gốc 1200–1440px (~200KB).
   Đổi ảnh tự host trong BARS/KTV nhúng sang bản rộng 800px do sharp sinh (makeThumbs; ảnh lỗi thì chép ảnh gốc vào đúng tên nên không 404).
   Chỉ đổi đường dẫn trong bản nhúng của app, không đụng tệp ảnh gốc hay content/data.json. Không có sharp: giữ nguyên ảnh gốc. */
const thumbUrl = (u, max = 800) => {
  const s = imgSet(u, 'list'); if (!s) return u;
  const c = s.srcset.split(', ').map(x => { const i = x.lastIndexOf(' '); return [x.slice(0, i), parseInt(x.slice(i + 1), 10)]; });
  return (c.filter(x => x[1] <= max).pop() || c[0])[0];
};
for (const key of ['const BARS=', 'const KTV=']) {
  const a = APP.indexOf(key); if (a < 0) continue;
  const z = APP.indexOf(';\n', a), seg = APP.slice(a, z);
  APP = APP.slice(0, a) + seg.replace(/"(\/?img\/(?:bars|ktv)\/[^"\s,]+\.webp)"/g, (m, u) => JSON.stringify(thumbUrl(u))) + APP.slice(z);
}
async function makeThumbs() {
  if (!sharp || !THUMBS.size) return;
  const t0 = Date.now(), jobs = [...THUMBS];
  let k = 0, made = 0, bad = 0, bytes = 0;
  const run = async () => {
    while (k < jobs.length) {
      const [t, j] = jobs[k++], dst = path.join(OUT, t), src = path.join(ROOT, 'content', j.src);
      try {
        const inp = fs.readFileSync(src);
        let p = sharp(inp);
        if (j.fit) { // bản cắt contain: cả ảnh nằm giữa khung, phần thừa là chính ảnh đó phóng to, làm mờ và tối đi
          const [iw, ih] = j.fit, top = Math.floor((j.h - ih) / 2), left = Math.floor((j.w - iw) / 2);
          const small = await sharp(inp).resize(Math.max(8, Math.ceil(j.w / 16)), Math.max(8, Math.ceil(j.h / 16)), { fit: 'cover' }).blur(2).modulate({ brightness: 0.55 }).png().toBuffer();
          const bg = await sharp(small).resize(j.w, j.h).blur(6).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          p = p.resize(iw, ih, { fit: 'fill' }).extend({ top, bottom: j.h - ih - top, left, right: j.w - iw - left, background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .composite([{ input: bg.data, raw: bg.info, blend: 'dest-over' }]);
        } else {
          if (j.crop) p = p.extract({ left: j.crop[0], top: j.crop[1], width: j.crop[2], height: j.crop[3] });
          p = p.resize(j.w, j.h);
        }
        const buf = await p.keepMetadata().webp(j.q ? { quality: j.q, effort: 6 } : { quality: 75, effort: 4 }).toBuffer();
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, buf); made++; bytes += buf.length;
      } catch (e) {
        bad++;
        try { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); } catch { /* bỏ qua */ }
        if (bad <= 5) console.log('Không tạo được ảnh nhỏ ' + t + ': ' + e.message);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, run));
  console.log(`Ảnh nhỏ (srcset): ${made} tệp, ${(bytes / 1048576).toFixed(1)} MB, ${bad} lỗi (đã chép ảnh gốc thay), ${Math.round((Date.now() - t0) / 1000)} giây.`);
}

/* ---------- 2. Markdown tối giản ---------- */
function parseFront(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {}; let body = src;
  if (m) {
    body = src.slice(m[0].length);
    for (const line of m[1].split(/\r?\n/)) {
      const mm = line.match(/^([a-zA-Z_]+):\s*(.*)$/); if (!mm) continue;
      let v = mm[2].trim();
      if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
      else v = v.replace(/^["']|["']$/g, '').replace(/\\"/g, '"');
      meta[mm[1]] = v;
    }
  }
  return { meta, body };
}
function inline(s) {
  s = esc(s);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
    const ext = /^https?:/.test(u) && !u.startsWith(SITE);
    const h = u.startsWith('/') ? href(u) : u;
    return `<a href="${h}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
  });
  return s;
}
function md(src) {
  const lines = src.replace(/\r/g, '').split('\n');
  const out = []; const toc = []; const faq = []; const imgs = []; let inFaq = false; let curQ = null;
  let i = 0;
  /* Câu trả lời FAQ dùng cho JSON-LD: bỏ thẻ và trả lại ký tự mà inline() đã mã hoá (&amp; → &), để FAQPage ghi đúng chữ. */
  const pushFaqText = t => { if (inFaq && curQ) curQ.a += (curQ.a ? ' ' : '') + t.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); };
  while (i < lines.length) {
    let l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{2,3})\s+(.*)$/))) {
      const lvl = m[1].length; const text = m[2].trim(); const id = slugify(text);
      if (lvl === 2) { toc.push({ id, text }); inFaq = /câu hỏi thường gặp|hỏi đáp|faq/i.test(text); curQ = null; }
      if (lvl === 3 && inFaq) { curQ = { q: text, a: '' }; faq.push(curQ); }
      out.push(`<h${lvl} id="${id}">${inline(text)}</h${lvl}>`); i++; continue;
    }
    if ((m = l.match(/^!\[([^\]]*)\]\(([^)\s]+)\)/))) {
      const src = m[2].replace(/^unsplash:/, '');
      imgs.push({ src, alt: m[1] });
      out.push(`<figure><div class="ph-box">${img([src].concat(POOL.cocktail.slice(0, 1)), 1200, m[1], { set: 'post' })}</div>${m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : ''}</figure>`); i++; continue;
    }
    if (/^:::cta/.test(l)) {
      const buf = []; i++; while (i < lines.length && !/^:::/.test(lines[i])) buf.push(lines[i++]); i++;
      const [title, ...rest] = buf.filter(x => x.trim());
      out.push(`<aside class="ctabox"><b>${inline(title || 'Đặt bàn qua TopChill')}</b>${rest.length ? `<p>${inline(rest.join(' '))}</p>` : ''}<a class="btn btn-gold" href="${href('')}">Đặt Bàn Ngay</a></aside>`);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`); pushFaqText(buf.join(' ')); continue;
    }
    if (/^\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(rows[0]); const body = rows.slice(2).map(cells);
      out.push(`<div class="tbl"><table><thead><tr>${head.map(h => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td${c.replace(/\]\([^)]*\)/g, '').length > 60 ? ' class="dai"' : ''}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l); const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      pushFaqText(items.join('. '));
      continue;
    }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#{2,3}\s|!\[|>|\||\s*([-*]|\d+\.)\s|:::)/.test(lines[i])) buf.push(lines[i++]);
    const p = inline(buf.join(' ')); out.push(`<p>${p}</p>`); pushFaqText(p);
  }
  const text = src.replace(/[#>*|\-\[\]()!:]/g, ' ');
  const words = text.split(/\s+/).filter(Boolean).length;
  return { html: out.join('\n'), toc, faq, words, imgs };
}

/* ---------- 3. Bài viết ---------- */
const ALL_POSTS = fs.readdirSync(path.join(ROOT, 'content/blog')).filter(f => f.endsWith('.md')).map(f => {
  const { meta, body } = parseFront(fs.readFileSync(path.join(ROOT, 'content/blog', f), 'utf8'));
  const r = md(body);
  const slug = meta.slug || f.replace(/\.md$/, '');
  return {
    file: f, slug, path: `blog/${slug}/`, title: meta.title || slug, seoTitle: meta.seoTitle || '', description: meta.description || '',
    keyword: meta.keyword || '', date: meta.date || TODAY, updated: meta.updated || meta.date || TODAY,
    cover: meta.cover || POOL.cocktail[0], coverAlt: meta.coverAlt || meta.title, tags: [].concat(meta.tags || []),
    bars: [].concat(meta.bars || []), barsTitle: meta.barsTitle || '', city: meta.city || '', author: meta.author || CFG.defaultAuthor,
    draft: meta.draft === 'true', ...r, minutes: Math.max(2, Math.round(r.words / 220)),
  };
});
const POSTS = ALL_POSTS.filter(p => !p.draft && !postHeld(p)).sort((a, b) => b.date.localeCompare(a.date));
// Bài có trong content/blog/ nhưng chưa lên web (không có trang, không vào sitemap):
// - date sau hôm nay (giờ Việt Nam): hẹn ngày, bản build 0h05 hằng ngày sẽ đăng đúng ngày;
// - date sau blogFreeze.after mà slug không có trong blogFreeze.allow: đang tạm dừng đăng bài mới (K29, từ 07/12/2026).
function postHeld(p) {
  const F = CFG.blogFreeze || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return `date "${p.date}" không đúng dạng YYYY-MM-DD`;
  if (p.date > TODAY_VN) return `hẹn đăng ngày ${p.date}`;
  if (F.after && p.date > F.after && !(F.allow || []).includes(p.slug)) return `tạm dừng đăng bài mới sau ${F.after} (thêm slug vào blogFreeze.allow để đăng)`;
  return '';
}
{
  const held = ALL_POSTS.filter(p => !p.draft && postHeld(p)).map(p => `  - ${p.file}: ${postHeld(p)}`);
  if (held.length) console.log(`Bài chưa đăng (${held.length}):\n${held.join('\n')}`);
}
/* Bài trụ cột của từng thành phố (khoá = id trong CITIES, giá trị = slug bài trong content/blog/). Sửa ở đây là đủ:
   - trang thành phố ghim bài này lên đầu mục "Cẩm nang đi bar";
   - trang chủ link tới các bài này ở khối "Cẩm nang bar theo thành phố", theo đúng thứ tự dưới đây (xếp theo thứ tự CITIES). */
const PILLAR = {
  hn: 'top-bar-ha-noi', sg: 'bar-sai-gon', dn: 'bar-da-nang', nt: 'bar-nha-trang', pq: 'bar-phu-quoc', dl: 'bar-da-lat',
  hp: 'bar-hai-phong', vt: 'bar-vung-tau', ql: 'bar-ha-long', ct: 'bar-can-tho', hue: 'bar-hue', bd: 'bar-binh-duong',
};
const postBySlug = slug => POSTS.find(p => p.slug === slug);
/* Bài đang lên web và đang index: có trong POSTS (không nháp, không hẹn ngày, không bị tạm dừng) và không có trong src/seo/noindex-s3.txt. */
const postIndexed = p => !!p && POSTS.includes(p) && !NOINDEX_FOLLOW.has(p.path);
/* Mùa Countdown 2027: link về bài countdown cùng thành phố ở bài viết, trang quán, trang chủ. Tự tắt từ 02/01/2027. */
const COUNTDOWN_ON = TODAY_VN <= '2027-01-01';
const countdownOf = c => { const p = COUNTDOWN_ON && c ? postBySlug('countdown-' + slugify(c.name)) : null; return postIndexed(p) ? p : null; };
/* Ngày trong JSON-LD bài viết: ISO 8601 có múi giờ Việt Nam. Frontmatter chỉ có ngày thì lấy giờ cố định 08:00; ngày giữ nguyên. */
const ldDate = d => { const m = String(d).match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?)?$/); return m ? `${m[1]}T${m[2] || '08:00'}${m[3] || ':00'}+07:00` : d; };

/* ---------- 4. Khung trang ---------- */
/* Hotline dạng quốc tế cho JSON-LD, sinh từ CFG.hotline theo cách nhóm số sẵn có: "0838 000 222" → "+84-838-000-222".
   Chữ hiển thị, link tel: và Zalo trên web vẫn dùng CFG.hotline như cũ. */
const intlTel = s => { const g = String(s || '').trim().split(/[\s.\-]+/).filter(Boolean); if (!g.length) return ''; if (g[0].startsWith('+')) return g.join('-'); g[0] = g[0].replace(/^0/, ''); return ['+84', ...g].join('-'); };
/* Một contactPoint duy nhất cho thực thể #org trên mọi trang (trang chủ, /gioi-thieu/, publisher của blog...): tổng đài 24/7, ghi giờ
   bằng OpeningHoursSpecification đủ 7 ngày. Hotline ghi ở đây, không để telephone ở gốc Organization: TopChill không có địa chỉ công khai,
   mà Rich Results Test báo thiếu address khi Organization có telephone ở gốc (Phòng SEO TopChill, 18/12/2026). */
const CONTACT_POINT = { '@type': 'ContactPoint', telephone: intlTel(CFG.hotline), contactType: 'customer service', areaServed: 'VN', availableLanguage: 'Vietnamese',
  hoursAvailable: { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: '00:00', closes: '23:59' } };
const ORG = { '@type': 'Organization', '@id': SITE + '/#org', name: CFG.siteName, alternateName: ['TopChill.vn', 'Top Chill'], url: SITE + '/', logo: { '@type': 'ImageObject', url: url('icon-512.png'), width: 512, height: 512, caption: 'Logo TopChill' }, image: url('logo-topchill.jpg'), description: 'TopChill là nền tảng đặt bàn bar, lounge, club tại Việt Nam: tổng đài giữ bàn 24/7, không cần cọc, thông tin bar có nguồn rõ ràng.', areaServed: 'VN',
  contactPoint: CONTACT_POINT };
/* Bản khai ngắn cùng @id cho trang chỉ trỏ tới #org (trang quán, /diem-topchill/): name, url, logo; không sameAs. Trang đã có ORG đầy đủ thì không khai thêm. */
const ORG_MIN = { '@context': 'https://schema.org', '@type': 'Organization', '@id': ORG['@id'], name: ORG.name, url: ORG.url, logo: ORG.logo };
function breadcrumbLd(items) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it[0], item: url(it[1]) })) };
}
/* Địa chỉ trong JSON-LD quán: chỉ phường/quận + thành phố + VN, không có streetAddress (Sếp chốt không công khai số nhà, tên đường). */
function placeAddr(ward, area, region) {
  const loc = [...new Set([ward, String(area || '').replace(/\s*\(.*?\)\s*/g, ' ').trim()].filter(Boolean))].join(', ');
  return { '@type': 'PostalAddress', ...(loc ? { addressLocality: loc } : {}), ...(region ? { addressRegion: region } : {}), addressCountry: 'VN' };
}
/* Quán trùng tên ở thành phố khác: H1 thêm tên thành phố (slug, tên trong data.json giữ nguyên). */
let DUP_NAMES = null;
function h1Name(b, c) {
  if (!DUP_NAMES) {
    const m = new Map();
    for (const x of ALL_BARS) { const k = x.name.trim().toLowerCase(); m.set(k, (m.get(k) || new Set()).add(x.city)); }
    DUP_NAMES = new Set([...m].filter(([, v]) => v.size > 1).map(([k]) => k));
  }
  return DUP_NAMES.has(b.name.trim().toLowerCase()) && !b.name.toLowerCase().includes(c.name.toLowerCase()) ? `${b.name} ${c.name}` : b.name;
}
function crumbsHtml(items) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${items.map((it, i) => i < items.length - 1 ? `<a href="${href(it[1])}">${esc(it[0])}</a><span aria-hidden="true">›</span>` : `<span aria-current="page">${esc(it[0])}</span>`).join('')}</nav>`;
}
function faqLd(list) {
  return list.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: list.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) } : null;
}
function faqHtml(list) {
  return `<div class="faq">${list.map(f => `<details><summary>${esc(f.q)}</summary><div>${esc(f.a)}</div></details>`).join('')}</div>`;
}
/* Google Ads: thẻ toàn trang + chuyển đổi "liên hệ" khi khách bấm Gọi / Zalo / Telegram hoặc gửi số điện thoại */
/* Mở Zalo/Telegram ngay ở cú chạm đầu (22/12/2026). zalo.me và t.me trên điện thoại chỉ là trang trung gian: tải xong mới chạy script gọi app,
   lúc đó không còn "cú chạm" của khách nên Chrome Android hay chặn (tab trắng, phải bấm lại). Android: đổi link sang intent:// ngay trong cú chạm,
   chưa cài app thì về link web. iPhone: bỏ target=_blank để Universal Link mở thẳng app. Trình duyệt trong app (Facebook, TikTok…): giữ link web. */
const CONTACT_JS = `<script>(function(){var U=navigator.userAgent,A=/Android/i.test(U),I=/iPhone|iPad|iPod/i.test(U),W=/FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Zalo|Line\\/|; wv\\)/i.test(U);
function to(u){if(!A||W)return u;var m=/^https:\\/\\/zalo\\.me\\/(\\d+)/.exec(u),f=';S.browser_fallback_url='+encodeURIComponent(u)+';end';if(m)return 'intent://zaloapp.com/qr/link/'+m[1]+'#Intent;scheme=zalo;package=com.zing.zalo'+f;m=/^https:\\/\\/t\\.me\\/\\+?(\\d+)$/.exec(u);return m?'intent://resolve?phone='+m[1]+'#Intent;scheme=tg'+f:u}
window.tcOpen=function(u){if(A||I)location.href=to(u);else window.open(u,'_blank','noopener')};
if(A||I)document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="https://zalo.me/"],a[href^="https://t.me/"]');if(!a)return;var h=a.getAttribute('href'),t=a.getAttribute('target');a.removeAttribute('target');a.setAttribute('href',to(h));setTimeout(function(){a.setAttribute('href',h);if(t)a.setAttribute('target',t)},800)})})();</script>
`;
const ADS_TAG = (CFG.googleAdsId || CFG.ga4Id) ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${CFG.ga4Id || CFG.googleAdsId}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());${CFG.ga4Id ? `gtag('config','${CFG.ga4Id}');` : ''}${CFG.googleAdsId ? `gtag('config','${CFG.googleAdsId}');` : ''}
(function(){var ID='${CFG.googleAdsId}/',L=${JSON.stringify(CFG.googleAdsLabels || {})};
function conv(label){if(label)try{gtag('event','conversion',{send_to:ID+label})}catch(e){}}
var GA={call:'click_call',zalo:'click_zalo',telegram:'click_telegram',form:'generate_lead'};
var last=0;window.tcConv=function(kind){var now=Date.now();if(now-last<1500)return;last=now;conv(L[kind]);if(GA[kind])try{gtag('event',GA[kind],{method:kind,page_path:location.pathname})}catch(e){}};
document.addEventListener('click',function(e){var t=e.target;if(!t||!t.closest)return;var a=t.closest('a[href^="tel:"],a[href*="zalo.me"],a[href*="t.me/"],#bkZalo,#bkTg,[data-fbzalo]');if(!a)return;var h=a.getAttribute('href')||'';if(h.indexOf('tel:')===0&&!(window.matchMedia&&matchMedia('(pointer:coarse)').matches)&&!/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent))return;
tcConv(h.indexOf('tel:')===0?'call':(h.indexOf('zalo.me')>-1||a.id==='bkZalo'||a.hasAttribute('data-fbzalo'))?'zalo':(h.indexOf('t.me/')>-1||a.id==='bkTg')?'telegram':'')},true);
var sc=false;addEventListener('scroll',function(){if(sc)return;var d=document.documentElement;if((scrollY+innerHeight)/d.scrollHeight>=0.75){sc=true;conv(L.scroll75)}},{passive:true});
var sec=0,tm=setInterval(function(){if(document.visibilityState!=='visible')return;if(++sec>=30){conv(L.stay30s);clearInterval(tm)}},1000)})();</script>
` : '';
/* Bảo mật: CSP (chỉ chạy code từ nguồn cho phép), khoá tên miền, chống nhúng khung */
const ALLOWED_HOSTS = ['topchill.vn', 'www.topchill.vn', 'localhost', '127.0.0.1'];
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://embed.tawk.to https://*.tawk.to https://www.gstatic.com https://apis.google.com https://www.googletagmanager.com https://*.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://*.google.com https://*.google.com.vn https://*.google-analytics.com https://*.analytics.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.tawk.to",
  "font-src 'self' data: https://fonts.gstatic.com https://*.tawk.to",
  "img-src 'self' data: blob: https://images.unsplash.com https://*.tawk.to https://*.googleusercontent.com https://www.googletagmanager.com https://*.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://*.google.com https://*.google.com.vn https://*.google-analytics.com https://*.analytics.google.com",
  "connect-src 'self' https://www.googletagmanager.com https://*.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://*.google.com https://*.google.com.vn https://*.google-analytics.com https://*.analytics.google.com https://api.web3forms.com https://ntfy.sh https://formsubmit.co https://api.github.com https://raw.githubusercontent.com https://*.tawk.to wss://*.tawk.to https://*.googleapis.com https://*.firebaseio.com",
  "media-src 'self' data: blob:",
  "frame-src https://td.doubleclick.net https://*.doubleclick.net https://www.googletagmanager.com https://*.tawk.to https://*.firebaseapp.com https://accounts.google.com https://lookerstudio.google.com https://datastudio.google.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  'upgrade-insecure-requests',
].join('; ');
const SECURITY_TAGS = `<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="format-detection" content="telephone=no">
<script>(function(){var H=${JSON.stringify(ALLOWED_HOSTS)},h=location.hostname;
if(top!==self){try{top.location.replace(self.location.href)}catch(e){document.documentElement.style.display='none'}}
if(location.protocol!=='file:'&&H.indexOf(h)<0&&!/(^|\.)topchill\.pages\.dev$/.test(h)){document.documentElement.style.display='none';addEventListener('DOMContentLoaded',function(){document.documentElement.style.display='';document.body.innerHTML='<div style="font:16px/1.6 system-ui,sans-serif;max-width:520px;margin:18vh auto;padding:24px;color:#fff;background:#140c1e;border-radius:18px;text-align:center">Đây là bản sao trái phép của TopChill.<br>Trang chính thức: <a style="color:#ff6fb5" href="https://topchill.vn">topchill.vn</a></div>';document.body.style.background='#0b0710'});setTimeout(function(){location.replace('https://topchill.vn'+location.pathname)},4000)}})();</script>`;
const HEAD_SCRIPT = `<script>var t='dark';try{t=localStorage.getItem('topchill-theme')||'dark'}catch(e){}document.documentElement.setAttribute('data-theme',t);
document.addEventListener('error',function(e){var el=e.target;if(!el||el.tagName!=='IMG'||!el.dataset||el.dataset.c===undefined||el.classList.contains('ph'))return;var r=el.dataset.c.split('|').filter(Boolean);if(r.length){el.dataset.c=r.slice(1).join('|');el.removeAttribute('srcset');el.removeAttribute('sizes');el.src=/^https?:/.test(r[0])?r[0]:'https://images.unsplash.com/photo-'+r[0]+'?auto=format&fit=crop&w='+el.dataset.w+'&q=70'}else{el.style.visibility='hidden'}},true);</script>`;

function headTags({ title, desc, pathRel, image, type = 'website', noindex = false, ld = [], preload = '' }) {
  const robots = (!INDEX || noindex) ? 'noindex, nofollow' : NOINDEX_FOLLOW.has(pathRel) ? 'noindex, follow' : 'index, follow, max-image-preview:large';
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots}">
${SECURITY_TAGS}
<link rel="canonical" href="${url(pathRel)}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${esc(CFG.siteName)}">
<meta property="og:locale" content="vi_VN">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url(pathRel)}">
<meta property="og:image" content="${esc(/^\//.test(image || '') ? url(image) : UNS(image || POOL.cocktail[0], 1200))}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b0710">
<meta name="color-scheme" content="dark">
<link rel="icon" href="${href('favicon.ico')}" sizes="48x48">
<link rel="icon" href="${href('favicon-96.png')}" type="image/png" sizes="96x96">
<link rel="icon" href="${href('favicon-192.png')}" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${href('icon-192.png')}">
<link rel="manifest" href="${href('manifest.webmanifest')}">
${preload}${CONTACT_JS}${noindex ? '' : ADS_TAG}${FONT_PRELOAD()}
<link rel="preconnect" href="https://images.unsplash.com">
<link rel="stylesheet" href="${href('assets/site.css')}?v=${STAMP}">
${ld.filter(Boolean).map(x => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('\n')}
${HEAD_SCRIPT}`;
}
const STAMP = Date.now().toString(36);
// Font tự host: src/fonts/*.woff2, khai báo trong src/fonts.css (ghép vào đầu assets/site.css và vào <style> trang chủ).
// Preload 2 file dùng ngay ở màn hình đầu: chữ thường (Be Vietnam Pro 400) và tiêu đề (Oswald, 1 file biến thiên cho 400–700).
const FONT_PRELOAD = () => ['be-vietnam-pro-400.woff2', 'oswald-400-700.woff2'].map(f => `<link rel="preload" href="${href('assets/fonts/' + f)}" as="font" type="font/woff2" crossorigin>`).join('');
// chat.css chỉ dùng cho nút/khung chat do chat.js (defer) chèn vào, nên nạp không chặn hiển thị trang.
const CHAT_TAGS = () => `<link rel="stylesheet" href="${href('assets/chat.css')}?v=${STAMP}" media="print" onload="this.media='all'"><noscript><link rel="stylesheet" href="${href('assets/chat.css')}?v=${STAMP}"></noscript>\n<script src="${href('assets/chat-data.js')}?v=${STAMP}" defer></script>\n<script src="${href('assets/chat.js')}?v=${STAMP}" defer></script>\n<script src="${href('assets/music.js')}?v=${STAMP}" defer></script>\n<script src="${href('assets/install.js')}?v=${STAMP}" defer></script>\n<script src="${href('assets/hscroll.js')}?v=${STAMP}" defer></script>\n<script src="${href('assets/booksheet.js')}?v=${STAMP}" defer></script>`;
const NAV = [['bar-ha-noi/', 'Bar Hà Nội'], ['bar-sai-gon/', 'Bar Sài Gòn'], ['bar-da-nang/', 'Bar Đà Nẵng'], ['karaoke-ha-noi/', '🎤 Karaoke'], ['blog/', 'Cẩm nang']];
/* Nút đặt bàn đầu trang: trang quán mở đặt đúng quán, bài viết và trang thành phố tới danh sách quán đúng thành phố, trang khác về trang chủ. */
const headBook = o => {
  if (o.book) return o.book;
  const b = /^bar\//.test(o.pathRel || '') && BARS.find(x => x.path === o.pathRel);
  if (b) return `data-booklink="${esc(b.name)}" href="${bookHref(b)}"`;
  const c = o.active && !o.noindex && CITIES.find(x => x.path === o.active);
  return `href="${c ? href('kham-pha/') + '?tp=' + c.id : href('')}"`;
};
function header(active, book = `href="${href('')}"`, cta = 'Đặt Bàn Ngay') {
  const links = NAV.map(([p, t]) => `<a href="${href(p)}"${active === p ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  return `<header class="hdr"><div class="wrap hdr-in">
  <a class="logo" href="${href('')}" aria-label="TopChill trang chủ">${LOGO('')}</a>
  <nav class="nav" aria-label="Chính">${links}</nav>
  <div class="hdr-cta"><a class="btn btn-gold" ${book}>${esc(cta)}</a></div>
</div><div class="wrap subnav">${links}</div></header>`;
}
function footer() {
  const cityLinks = CITIES.filter(c => BARS.some(b => b.city === c.id)).map(c => `<a href="${href(c.path)}">Bar ${esc(c.name)}</a>`).join('');
  /* Trước 02/01/2027 chân trang dẫn về các bài countdown; sau đó tự quay lại 5 bài mới nhất */
  const cdFoot = COUNTDOWN_ON ? ['countdown-ha-noi', 'countdown-sai-gon', 'countdown-da-nang', 'countdown-nha-trang', 'di-bar-dem-31-12-het-bao-nhieu-tien'].map(s => POSTS.find(p => p.path === `blog/${s}/`)).filter(Boolean) : [];
  const postLinks = (cdFoot.length ? cdFoot : POSTS.slice(0, 5)).map(p => `<a href="${href(p.path)}">${esc(p.title.split(':')[0])}</a>`).join('');
  return `<footer class="foot"><div class="wrap foot-grid">
  <div><a class="logo" href="${href('')}">${LOGO('')}</a>
    <p style="margin-top:10px">Đặt bàn bar, lounge, club khắp Việt Nam. Đặt bàn không cần cọc, hỗ trợ 24/7, hạng thành viên giảm đến 10% bill.</p>
    <p class="note">© ${new Date().getFullYear()} TopChill.vn. Bảo lưu mọi quyền. Nghiêm cấm sao chép giao diện, nội dung và mã nguồn.</p>
    <p class="note">Thông tin bar tổng hợp từ nguồn công khai, có thể thay đổi; gọi ${esc(CFG.hotline)} để xác nhận trước khi đi. Uống có trách nhiệm, không lái xe sau khi uống rượu bia.</p></div>
  <div><h3>Bar theo thành phố</h3>${cityLinks}</div>
  <div><h3>Cẩm nang</h3>${postLinks}<a href="${href('blog/')}">Tất cả bài viết</a></div>
  <div><h3>TopChill</h3><a href="${href('gioi-thieu/')}">Giới thiệu TopChill</a><a href="${href('so-do-web/')}">Sơ đồ web</a><a href="${href('su-kien/')}">Sự kiện &amp; lịch DJ</a><a href="${href('thanh-vien/')}">Hạng thành viên</a><a href="${href('chu-bar/')}">Dành cho chủ bar</a><a href="${href('huy-hieu/')}">Huy hiệu đối tác</a><a href="${href('diem-topchill/')}">Điểm TopChill</a><a href="tel:${CFG.hotline.replace(/\s/g, '')}">Hotline ${esc(CFG.hotline)}</a><a href="https://zalo.me/${CFG.zalo}" target="_blank" rel="noopener">Zalo ${esc(CFG.hotline)}</a><a href="https://t.me/${CFG.telegram}" target="_blank" rel="noopener">Telegram ${esc(CFG.hotline)}</a></div>
</div></footer>`;
}

const TELN = CFG.hotline.replace(/\s/g, '');
/* Dải khuyến mãi kéo khách gọi điện: % to + điều kiện đặt trước / giờ vàng. */
const promoStrip = () => `<aside class="promo" aria-label="Ưu đãi đặt bàn"><div class="wrap promo-in"><div class="promo-t"><b class="promo-pct">GIẢM ĐẾN ${PROMO.max}% BILL</b><span>Đặt bàn ${esc(PROMO.advance)} hoặc đến <b>giờ vàng ${esc(PROMO.golden)}</b></span></div><div class="promo-acts"><a class="promo-call" href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> Gọi giữ ưu đãi</a><a class="promo-zalo" href="${ZALO_URL}" target="_blank" rel="noopener"><i class="ic ic-chat" aria-hidden="true"></i> Nhắn Zalo</a></div><small class="promo-n">Mức giảm tuỳ bar, tổng đài báo cụ thể khi bạn gọi. Không cần cọc, hỗ trợ 24/7.</small></div></aside>`;
/* Ảnh LCP: preload ảnh đầu tiên có fetchpriority="high" trong thân trang (kèm srcset/sizes nếu có), để trình duyệt tải ngay khi đọc <head>.
   Có srcset thì không ghi href: trình duyệt không hiểu imagesrcset bỏ qua preload thay vì tải nhầm ảnh gốc. */
function lcpPreload(body) {
  const m = /<img\b[^>]*\bfetchpriority="high"[^>]*>/.exec(body);
  if (!m) return '';
  const at = n => { const r = new RegExp(`\\s${n}="([^"]*)"`).exec(m[0]); return r ? r[1] : ''; };
  const src = at('src'), set = at('srcset'), sz = at('sizes');
  if (set) return `<link rel="preload" as="image" imagesrcset="${set}" imagesizes="${sz}" fetchpriority="high">`;
  return src ? `<link rel="preload" as="image" href="${src}" fetchpriority="high">` : '';
}
function page(opts, body, { promo = true, callBar = true } = {}) {
  return `<!doctype html>
<html lang="vi">
<head>
${headTags({ ...opts, preload: lcpPreload(body) })}
</head>
<body>
${header(opts.active, headBook(opts), opts.cta)}
<main>
${promo ? promoStrip() : ''}
${body}
</main>
${footer()}
${callBar ? mctaBar() : ''}
${CHAT_TAGS()}
</body>
</html>
`;
}
const ZALO_URL = `https://zalo.me/${CFG.zalo || CFG.hotline.replace(/\s/g, '')}`;
const ADDR_ASK = `<br><small><a href="tel:${CFG.hotline.replace(/\s/g, '')}">Gọi</a> hoặc <a href="${ZALO_URL}" target="_blank" rel="noopener">nhắn Zalo</a> để nhận địa chỉ chính xác</small>`;
const TG_URL = `https://t.me/${CFG.telegram || ('+84' + CFG.hotline.replace(/\s/g, '').replace(/^0/, ''))}`;
/* 3 nút liên hệ: Gọi · Zalo · Tele (dùng cho thanh dưới và trong từng quán) */
const C3_LINKS = (n = '') => `<a class="btn call" href="tel:${TELN}" aria-label="Gọi tổng đài TopChill ${esc(CFG.hotline)}${n}"><i class="ic ic-call" aria-hidden="true"></i> Gọi</a><a class="btn zalo" href="${ZALO_URL}" target="_blank" rel="noopener" aria-label="Nhắn Zalo tổng đài TopChill${n}"><i class="ic ic-chat" aria-hidden="true"></i> Zalo</a><a class="btn tele" href="${TG_URL}" target="_blank" rel="noopener" aria-label="Nhắn Telegram tổng đài TopChill${n}"><i class="ic ic-tele" aria-hidden="true"></i> Tele</a>`;
const C3 = (label = 'Liên hệ giữ bàn ngay') => `<div class="c3w"><small>${esc(label)}</small><div class="c3">${C3_LINKS()}</div></div>`;
const mctaBar = () => `<div class="mcta mcta2"><div class="mcta-why">Gọi tổng đài: giảm đến ${PROMO.max}% bill · 0đ cọc · hỗ trợ 24/7</div>${C3_LINKS()}</div>`;

/* ---------- 5. Thẻ dùng chung ---------- */
// opts.desc === false: thẻ không in mô tả bài (khối "Cẩm nang liên quan" ở trang hub). Gọi qua .map(postCard) thì opts là số thứ tự, vẫn in mô tả.
function postCard(p, opts) {
  const desc = !(opts && opts.desc === false);
  return `<a class="card" href="${href(p.path)}"><div class="card-ph">${img([p.cover, POOL.cocktail[1]], 640, p.coverAlt, { set: 'card' })}</div><div class="card-b"><span class="meta"><span>${fmtDate(p.updated)}</span><span>${p.minutes} phút đọc</span></span><h3>${esc(p.title)}</h3>${desc ? `<p>${esc(p.description)}</p>` : ''}</div></a>`;
}
/* ---------- Khối "Cẩm nang liên quan" ở trang loại hình × thành phố, khu vực, nhu cầu (21/12/2026) ----------
   Tối đa 6 bài đang lên web và đang index (postIndexed: qua blogFreeze, không nháp, không noindex), xếp theo:
   (a) bài có link tới chính trang hub; (b) bài cùng thành phố và cùng loại hình (trang khu vực: cùng khu, trang nhu cầu: đúng nhu cầu);
   (c) bài cùng thành phố; (d) chỉ khi (a)–(c) chưa đủ 4 bài: bài chung toàn quốc (không gắn thành phố) cùng loại hình.
   "Cùng loại hình": tag bài khớp loại hình, slug bài bắt đầu bằng slug loại hình, hoặc bài nhắc tới quán có trong trang hub.
   Thẻ bài không in mô tả và bỏ bài có tiêu đề nói về cọc, giảm giá: khối mới không thêm chữ nào về cọc, giảm giá vào trang hub
   (nhiều mô tả bài có "không cần cọc", "giờ vàng", "giảm đến 40%"). Ảnh thẻ lazy-load sẵn trong img(), khối không có JS. */
const TYPE_TAGS = {
  'Rooftop': ['Rooftop', 'Rooftop bar', 'Sky bar'], 'Club': ['Club'], 'Pub': ['Pub', 'Beer club', 'Bia thủ công'], 'Lounge': ['Lounge'],
  'Cocktail bar': ['Cocktail bar', 'Speakeasy'], 'Jazz bar': ['Jazz bar'], 'Whisky bar': ['Whisky bar', 'Whisky'],
  'Beach club': ['Beach club', 'Beach bar'], 'Garden bar': ['Garden bar'],
};
const NEED_TAGS = { 'vip': ['Giá bàn VIP', 'Bàn VIP'], 'sinh-nhat': ['Sinh nhật'], 'nhom-dong': ['Nhóm đông'], 'tiep-khach': ['Tiếp khách'] };
const POST_PROMO_RE = /cọc|giảm|%|giờ vàng|ưu đãi|khuyến mãi/i;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const linksTo = (p, rel) => new RegExp(`href="(?:${reEsc(SITE)})?${reEsc(href(rel))}(?:#[^"]*)?"`).test(p.html);
const postInCity = (p, cid) => p.city === cid || p.tags.some(t => slugify(t) === slugify(cityOf(cid).name));
const postNoCity = p => !p.city && !CITIES.some(c => p.tags.some(t => slugify(t) === slugify(c.name)));
// H: { path, city, tags: tag cùng loại (chữ thường hoặc có dấu đều được), slugs: tiền tố slug bài cùng loại, bars: quán trong trang hub }
function hubPosts(H) {
  const tags = new Set(H.tags.map(slugify)), barSlugs = new Set(H.bars.map(b => b.slug));
  const rows = POSTS.filter(p => postIndexed(p) && !POST_PROMO_RE.test(p.title)).map((p, i) => {
    const overlap = p.bars.filter(s => barSlugs.has(s)).length;
    const kind = overlap > 0 || p.tags.some(t => tags.has(slugify(t))) || H.slugs.some(s => p.slug === s || p.slug.startsWith(s + '-'));
    const city = postInCity(p, H.city), a = linksTo(p, H.path);
    const tier = a ? 0 : city && kind ? 1 : city ? 2 : kind && postNoCity(p) ? 3 : 9;
    return { p, i, tier, kind: city && kind ? 1 : 0, city: city ? 1 : 0, overlap };
  }).filter(r => r.tier < 9).sort((x, y) => (x.tier - y.tier) || (y.kind - x.kind) || (y.city - x.city) || (y.overlap - x.overlap) || (x.i - y.i));
  const main = rows.filter(r => r.tier < 3).slice(0, 6);
  const fill = main.length < 4 ? rows.filter(r => r.tier === 3).slice(0, 4 - main.length) : [];
  return main.concat(fill).map(r => r.p);
}
const HUB_POSTS = new Map(); // đường dẫn hub -> số bài trong khối (in ra cuối build)
function hubPostsHtml(H) {
  const list = hubPosts(H);
  HUB_POSTS.set(H.path, list.length);
  return list.length ? `<section class="sec"><div class="wrap"><h2>Cẩm nang liên quan</h2><div class="cards">${list.map(p => postCard(p, { desc: false })).join('')}</div></div></section>` : '';
}
function barCardSmall(b) {
  const c = cityOf(b.city);
  return `<a class="card" href="${href(b.path)}"><div class="card-ph">${img(barImgs(b), 640, `${b.name} – ${b.type} ${c.name}`, { set: 'card' })}</div><div class="card-b"><span class="meta">${tcBadge(b)}<span>${esc(c.name)}</span><span>${esc(b.type)}</span></span><h3>${esc(b.name)}</h3><p class="muted" style="font-size:13px">📍 ${esc([b.addr, b.addr && b.addr.includes(b.area) ? '' : b.area, c.name].filter(Boolean).join(', '))}</p><p>${P(b) ? `Giảm ${b.deal}% bill${b.gpct ? ` · giờ vàng ${b.gLabel} giảm thêm ${b.gpct}%` : ''}` : `📞 Gọi tổng đài nhận ưu đãi đến ${PROMO.max}%, không cần cọc`}</p></div></a>`;
}

/* ---------- 6. Trang thành phố ---------- */
/* Quán chưa xác nhận còn mở: không nêu là quán mở muộn nhất. Xoá khỏi đây khi đã có xác nhận. */
const CHUA_CHAC = new Set(['pavo-cuisine-va-mixology', 'habana-colorful-beach-bar',
  // Google Maps ngày 24/12/2026 ghi đã đóng, tạm đóng, đổi chỗ hoặc không còn hồ sơ
  'booze-cruise-sports-bar-va-grill', 'the-escape-bar-va-cafe', 'anchor-bar-thuy-van', 'tgt-disco-club', 'fleur-d-or-maison-bar', 'the-mine-bar', 'b21-bar', 'heyla-cocktail-bar', 'eywa-cocktail-va-eatery', 'legi-cocktails-va-dining', 'hiraeth-cocktail-bar-va-kitchen', 'royal-disco', 'cat-ba-sky-bar', 'barlab', 'teatro-club', 'sky21-bar-va-lounge', 'fom-club', 'van-cocktail-bar', 'xk-club', 'inu-beer-club-va-lounge',
  'the-black-sheep', 'the-fog-bar', 'brothers-pub', 'funky-bar-halong', 'mode-dj-lounge', 'leon-bar', 'chill-pub', 'hot-pub-cafe-va-lounge', 'pineapple-beach-bar', 'envy-lounge-bar', 'oasis-bar-va-restaurant', 'the-s-hookah', 'nep-bar', 'rumor-lounge',
  // địa chỉ trên web nay là quán khác, hoặc hồ sơ gần đúng đã ghi đóng
  'golf-club', 'karma-night-club-da-nang', 'century-pub-va-beer-garden', 'imperial-dragon-lounge', 'ocean-bar-va-lounge', 'top-beach-club', 'the-grand-anan-hotel-nightclub', 'oasis-bar', 'sax-n-art-jazz-club', 'vita-club', 'tiem-bia-nha-an']);
/* Kèm ngày mở cửa nếu quán không mở cả tuần (vd Weeknd Hanoi: Thứ Năm – Chủ nhật). */
const gioNgay = b => b.facts?.openDays ? `${b.hours} (${b.facts.openDays})` : b.hours;
const gioDong = b => +b.hours.slice(8, 10) + (+b.hours.slice(8, 10) < 12 ? 24 : 0) + +b.hours.slice(11, 13) / 60;
/* Quán đóng trước 0h thì không gọi là mở khuya nhất: thành phố đó còn quán khuya hơn nhưng chưa xác nhận giờ (vd Huế). */
const moMuon = bars => bars.filter(b => hoursOk(b) && !CHUA_CHAC.has(b.slug) && gioDong(b) >= 24).sort((a, b) => gioDong(b) - gioDong(a))[0];
/* Trả về phần dùng chung của một trang có trong NHANH: { title, desc, tick (ul dưới H1), chon (bảng chọn nhanh), faq }. Trang không có thì trả {}. */
function nhanh(pathRel, bars, cho) {
  const N = NHANH[pathRel];
  if (!N) return {};
  const bySlug = s => { const b = ALL_BARS.find(x => x.slug === s); if (!b) throw new Error(`tra-loi-nhanh.json (${pathRel}): không có quán ${s}`); return BARS.includes(b) && !b.status && !CHUA_CHAC.has(s) ? b : null; };
  const thay = x => x.replaceAll('{n}', bars.length).replaceAll('{nam}', TODAY.slice(0, 4));
  const dem = {}; for (const b of bars) dem[b.type] = (dem[b.type] || 0) + 1;
  const loai = Object.entries(dem).sort((a, b) => b[1] - a[1]);
  const priced = bars.filter(b => b.priceKnown !== false && b.price && b.price[1] > 0), late = moMuon(bars);
  const dong = [
    loai.length > 1 ? `${bars.length} quán: ${loai.slice(0, 3).map(([t, k]) => `${k} ${(TYPE[t] || {}).label || t.toLowerCase()}`).join(', ')}${loai.length > 3 ? ' và loại khác' : ''}` : `${bars.length} quán trong danh sách`,
    priced.length > 2 ? `Mức chi tham khảo: ${fmt(Math.min(...priced.map(b => b.price[0])) * 1000)}đ–${fmt(Math.max(...priced.map(b => b.price[1])) * 1000)}đ mỗi người` : '',
    late ? `Mở khuya nhất, đã xác nhận giờ: <a href="${href(late.path)}">${esc(late.name)}</a>, ${gioNgay(late)}` : '',
    N.khu ? esc(N.khu) : '',
  ].filter(Boolean);
  const hang = (N.chon || []).map(r => ({ nhu: r.nhu, q: r.quan.map(bySlug).filter(Boolean), t: r.trang })).filter(r => r.q.length || r.t);
  const link = r => [...r.q.map(b => `<a href="${href(b.path)}">${esc(b.name)}</a>`), ...(r.t ? [`<a href="${href(r.t[0])}">Xem tất cả: ${esc(r.t[1])}</a>`] : [])].join(', ');
  const faq = (N.faq || []).map(f => {
    let ok = (f.can || []).every(bySlug);
    const a = f.a.replace(/\{gio:([^}]+)\}/g, (_, s) => { const b = bySlug(s); if (!b || !hoursOk(b)) { ok = false; return ''; } return gioNgay(b); });
    if (!ok) console.log(`tra-loi-nhanh.json (${pathRel}): ẩn câu "${f.q}" vì có quán không còn đủ dữ liệu.`);
    return ok ? { q: f.q, a } : null;
  }).filter(Boolean);
  return { title: N.title && thay(N.title), desc: N.desc && thay(N.desc), h1: N.h1 && thay(N.h1), mo: N.mo && thay(N.mo), faq,
    tick: `<ul class="nhanh">${dong.map(x => `<li>${x}</li>`).join('')}</ul>`,
    chon: lead => hang.length ? `<section class="sec"><div class="wrap narrow">
  <h2>Chọn nhanh ${esc(cho)} theo nhu cầu</h2>
  <div class="prose chon"><div class="tbl"><table><thead><tr><th>Bạn muốn</th><th>Quán gợi ý</th></tr></thead><tbody>${hang.map(r => `<tr><td>${esc(r.nhu)}</td><td>${link(r)}</td></tr>`).join('')}</tbody></table></div>
  <p>${lead}</p></div>
</div></section>` : '' };
}
/* Bài chuẩn bị cho đêm 31/12 không gắn thành phố: link từ trang chủ và trang thành phố, tự ẩn từ 02/01/2027. */
const DEM_3112 = [['di-bar-dem-31-12-het-bao-nhieu-tien', 'Đi bar đêm 31/12 hết bao nhiêu tiền'], ['countdown-khong-dat-ban-truoc', 'Chưa đặt bàn thì làm gì'], ['dat-ban-nhom-dong-dem-31-12', 'Đặt bàn cho nhóm đông'], ['dem-31-12-cho-cap-doi', 'Đêm 31/12 cho cặp đôi'], ['mac-gi-di-countdown-2027', 'Mặc gì đi countdown'], ['dem-31-12-ve-bang-gi', 'Về bằng gì sau nửa đêm'], ['tet-duong-lich-2027-di-choi-dem-o-dau', 'Tết Dương lịch đi chơi đêm ở đâu'], ['rooftop-xem-phao-hoa-sai-gon-2027', 'Rooftop xem pháo hoa Sài Gòn', 'sg']];
const dem3112 = cid => COUNTDOWN_ON ? DEM_3112.filter(x => !x[2] || !cid || x[2] === cid).map(x => ({ p: postBySlug(x[0]), t: x[1] })).filter(x => postIndexed(x.p)) : [];
const dem3112Html = (cid, cls) => dem3112(cid).map(x => `<a${cls ? ` class="${cls}"` : ''} href="${href(x.p.path)}">${esc(x.t)}</a>`).join('');

function cityFaq(c, bars, coGio) {
  if (!bars.length) return [];
  const priced = bars.filter(b => b.priceKnown !== false), partners = bars.filter(P), golds = partners.filter(b => b.gpct);
  const out = [];
  if (priced.length) out.push({ q: `Giá đi bar ở ${c.name} khoảng bao nhiêu?`, a: `Mức chi phổ biến tại các bar trong danh sách ở ${c.name} từ ${fmt(Math.min(...priced.map(b => b.price[0])) * 1000)}đ đến ${fmt(Math.max(...priced.map(b => b.price[1])) * 1000)}đ mỗi người. Bàn VIP thường có mức chi tối thiểu cao hơn.${partners.length ? ` Đặt qua TopChill tại bar đối tác được giảm thẳng vào bill.` : ''}` });
  const late = moMuon(bars);
  if (late && !coGio) out.push({ q: `Bar ở ${c.name} mở cửa đến mấy giờ?`, a: `Phần lớn bar ở ${c.name} mở từ chiều tối đến khuya. Trong các quán đã xác nhận giờ, ${late.name} mở muộn nhất, khung giờ ${gioNgay(late)}.` });
  out.push({ q: `Đặt bàn bar ${c.name} qua TopChill như thế nào?`, a: `Chọn bar, chọn ngày giờ và số khách rồi gửi yêu cầu. Tổng đài TopChill gọi lại xác nhận. Có thể gọi hoặc nhắn Zalo ${CFG.hotline} để đặt nhanh.` });
  if (golds.length) { const g = golds.slice().sort((a, b) => b.gpct - a.gpct)[0]; out.push({ q: `Giờ vàng ở bar ${c.name} là gì?`, a: `Giờ vàng là 2 giờ đầu sau khi bar đối tác mở cửa. Đến trong khung này được giảm thêm. Hiện ${g.name} giảm giờ vàng ${g.gpct}% từ ${g.gLabel}.` }); }
  return out;
}

/* ---------- 7b. Trang loại hình × thành phố (pub-ha-noi, rooftop-bar-sai-gon...) ---------- */
function landingPage(L) {
  const c = cityOf(L.city), t = L.type, T = TYPE[t], bars = hubBars(L), n = bars.length, X = HUB_SEO[L.path] || {}, N = nhanh(L.path, bars, L.name);
  const seed = c.n + t.length + n;
  const label = typeName(t);
  const H = hubImages(L.path, bars);
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path], [L.name, L.path]];
  const priced = bars.filter(b => b.priceKnown !== false && b.price && b.price[1] > 0);
  const lo = priced.length ? Math.min(...priced.map(b => b.price[0])) : 0, hi = priced.length ? Math.max(...priced.map(b => b.price[1])) : 0;
  const areas = [...new Set(bars.map(b => b.area))];
  const names = bars.slice(0, 3).map(b => b.name);
  const areaTxt = LAND_AREAS[L.path];
  const title = N.title || X.title || clip(`${L.name}: ${n} quán nổi bật, địa chỉ, giá tham khảo`, 65);
  const desc = N.desc || X.desc || clip(`${L.name}: ${n} quán ở ${areaTxt || areas.slice(0, 3).join(', ')}. Xem địa chỉ, ảnh, mức chi${lo ? ` ${fmt(lo * 1000)}đ–${fmt(hi * 1000)}đ` : ''} và đặt bàn không cần cọc qua TopChill.`, 158);
  const intro = X.intro || `${n} ${T.label} ở ${c.name} được TopChill tổng hợp, nằm ở ${areaTxt || areas.slice(0, 3).join(', ') + (areas.length > 3 ? ' và các khu khác' : '')}.${lo ? ` Mức chi tham khảo khoảng ${fmt(lo * 1000)}đ đến ${fmt(hi * 1000)}đ mỗi người.` : ''} Gọi ${CFG.hotline} hoặc để lại số, tổng đài giữ bàn, không cần cọc.`;
  const coNhac = bars.some(b => b.music); // không quán nào có dữ liệu nhạc: thay cột trống bằng loại hình
  const rowTable = `<div class="tbl"><table><thead><tr><th>Quán</th><th>Khu vực</th><th>${coNhac ? 'Âm nhạc' : 'Loại hình'}</th><th>Mức chi tham khảo</th></tr></thead><tbody>${bars.map(b => `<tr><td><a href="${href(b.path)}">${esc(b.name)}</a></td><td>${esc(b.area)}</td><td>${esc(coNhac ? b.music || '–' : b.type)}</td><td>${b.priceKnown !== false && b.price[1] > 0 ? `${fmt(b.price[0] * 1000)}đ – ${fmt(b.price[1] * 1000)}đ` : 'Liên hệ'}</td></tr>`).join('')}</tbody></table></div>`;
  const byArea = areas.map(a => { const xs = bars.filter(b => b.area === a); return `<li><b>${esc(a)}:</b> ${xs.map(b => `<a href="${href(b.path)}">${esc(b.name)}</a>`).join(', ')}</li>`; }).join('');
  const others = Object.values(LAND).filter(x => x.city === L.city && x !== L);
  const sameType = Object.values(LAND).filter(x => x.type === t && x.city !== L.city);
  const tips = [...T.tips, COMMON_TIPS[seed % COMMON_TIPS.length], COMMON_TIPS[1], COMMON_TIPS[4]].filter((x, i, a) => a.indexOf(x) === i).slice(0, 5);
  const faq = [...(N.faq || []), ...X.faq || [
    { q: `${L.name} nào đáng đi?`, a: `${names.join(', ')} là những quán đang nằm đầu danh sách ${L.name} trên TopChill. Bạn chọn theo khu vực và mức chi, rồi gọi ${CFG.hotline} để tổng đài giữ bàn.` },
    ...(lo ? [{ q: `Đi ${T.label} ở ${c.name} hết bao nhiêu tiền?`, a: `Mức chi tham khảo khoảng ${fmt(lo * 1000)}đ đến ${fmt(hi * 1000)}đ mỗi người cho 2–3 đồ uống. Đây là giá tham khảo, giá thực tế tuỳ đồ uống và ngày đi.` }] : []),
    { q: `Có cần đặt bàn trước khi đi ${T.label} ở ${c.name} không?`, a: `Nên đặt trước vào tối thứ 6, thứ 7 và dịp lễ. Đặt qua TopChill không cần cọc: bạn gọi ${CFG.hotline}, nhắn Zalo hoặc để lại số, tổng đài gọi lại xác nhận.` },
    { q: `Nên đi ${T.label} ở ${c.name} vào lúc nào?`, a: `Thời điểm thường được chọn là ${T.best}.` },
  ]];
  const nut = `<div class="hero-cta"><a class="btn btn-gold btn-lg" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></div>`;
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <section class="phero">${heroImg(H, cityImgs(c), `${L.name} về đêm`)}
    <div class="phero-in">
      <span class="eyebrow">${n} quán · cập nhật ${fmtDate(TODAY)}</span>
      <h1>${N.h1 ? h1Tay(N.h1) : esc(L.name)}</h1>${moHtml(N.mo, nut)}
      ${N.tick || `<p class="lead">${esc(intro)}</p>`}
      ${N.mo ? '' : nut}
    </div>
  </section>
</div>
${N.chon ? N.chon(esc(intro)) : ''}
<section class="sec"><div class="wrap">
  <h2>${n} ${esc(T.label)} ${esc(c.name)} nổi bật</h2>
  <p class="lead-p" style="margin-bottom:18px">Thông tin tổng hợp từ nguồn công khai và có thể thay đổi. Gọi ${esc(CFG.hotline)} để xác nhận giờ mở cửa và giữ bàn.</p>
  <ol class="blist">${bitems(bars, c)}</ol>
</div></section>
<section class="sec"><div class="wrap narrow">
  <h2>So sánh nhanh ${esc(L.name)}</h2>
  ${rowTable}
</div></section>
<section class="sec"><div class="wrap narrow">
  <h2>Đi ${esc(T.label)} ở ${esc(c.name)}: nên biết gì?</h2>
  <div class="prose">
    <p>${esc(T.space[seed % T.space.length])}</p>
    <p>Các quán ${esc(T.label)} ở ${esc(c.name)} thường hợp với ${esc(T.who)}. Thời điểm hay được chọn là ${esc(T.best)}.</p>
    <h3>Khu vực có ${esc(T.label)} ở ${esc(c.name)}</h3>
    <ul>${byArea}</ul>
    <h3>Lưu ý khi đi</h3>
    <ul>${tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>
  <aside class="ctabox"><b>Đặt bàn ${esc(L.name)}</b><p>Gọi ${esc(CFG.hotline)} hoặc để lại số điện thoại, tổng đài TopChill giữ bàn giúp bạn, không cần cọc.</p><a class="btn btn-gold" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></aside>
</div></section>
${hubGallery(H, `Ảnh không gian ${L.name}`)}
<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp về ${esc(L.name)}</h2>${faqHtml(faq)}</div></section>
${hubPostsHtml({ path: L.path, city: c.id, tags: TYPE_TAGS[L.type] || [L.type], slugs: [TYPE_SLUG[L.type]], bars })}
<section class="sec"><div class="wrap">
  <h2>Loại hình khác ở ${esc(c.name)}</h2>
  <div class="citylinks"><a href="${href(c.path)}">Tất cả bar ${esc(c.name)}</a>${others.map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div>
  ${sameType.length ? `<h2 style="margin-top:28px">${esc(label)} ở thành phố khác</h2><div class="citylinks">${sameType.map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div>` : ''}
</div></section>`;
  const ld = [breadcrumbLd(crumbs),
    { '@context': 'https://schema.org', '@type': 'ItemList', name: L.name, itemListElement: bars.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: url(b.path), name: b.name })) },
    faqLd(faq), hubPageLd(L.path, title, H)];
  write(L.path + 'index.html', page({ title, desc, pathRel: L.path, image: H.og || cityImgs(c)[0], ld, active: c.path }, body, { mcta: mctaBar('Đặt Bàn Ngay', href('kham-pha/') + '?tp=' + c.id) }));
}


/* ---------- 7b2. Trang theo nhu cầu (VIP, sinh nhật, nhóm đông, tiếp khách) ---------- */
const NEED_DEF = [
  { key: 'vip', slug: 'bar-vip', label: 'Bar có bàn VIP', types: ['Club', 'Lounge', 'Rooftop', 'Whisky bar'], score: b => (b.facts?.vip ? 3 : 0) + (b.facts?.minSpend ? 1 : 0),
    intro: 'Danh sách bar, club, lounge có khu bàn VIP hoặc sofa riêng cho nhóm muốn ngồi thoáng, gần sân khấu, có phục vụ riêng.',
    crit: 'Quán có thông tin khu VIP, giá bàn công bố được xếp trước. Quán chưa công bố được đánh dấu "Hỏi tổng đài" để bạn xác nhận trước khi đi.',
    tips: ['Hỏi rõ mức chi tối thiểu (minimum spend) của từng hạng bàn, đã gồm VAT và phí dịch vụ chưa.', 'Bàn VIP cuối tuần hết sớm, nên giữ trước 1–2 ngày.', 'Nhóm trên 10 người nên hỏi bàn ghép hoặc khu riêng.', 'Mang CCCD, club chỉ nhận khách từ 18 tuổi.'] },
  { key: 'sinh-nhat', slug: 'bar-sinh-nhat', label: 'Bar tổ chức sinh nhật', types: ['Club', 'Lounge', 'Rooftop', 'Pub', 'Beach club'], score: b => (b.facts?.vip ? 2 : 0) + (b.facts?.capacity ? 1 : 0),
    intro: 'Gợi ý bar, lounge, rooftop hợp tổ chức sinh nhật: có bàn nhóm, nhạc vui, nhiều quán nhận mang bánh hoặc hỗ trợ trang trí.',
    crit: 'Ưu tiên quán có bàn nhóm, khu VIP hoặc sức chứa lớn. Việc mang bánh, trang trí, bắn pháo giấy tuỳ quy định từng quán, tổng đài sẽ hỏi giúp bạn.',
    tips: ['Báo trước số khách và giờ đến để quán xếp bàn đủ chỗ.', 'Hỏi quán có cho mang bánh, có phụ thu cắt bánh không.', 'Muốn trang trí bàn, chiếu tên lên màn LED thì hỏi trước 1 ngày.', 'Đi nhóm đông nên đặt bàn VIP hoặc sofa để ngồi chung.'] },
  { key: 'nhom-dong', slug: 'bar-nhom-dong', label: 'Bar cho nhóm đông', types: ['Club', 'Pub', 'Beach club', 'Lounge'], score: b => (b.facts?.capacity || 0) / 100,
    intro: 'Bar, club, pub rộng, nhiều bàn lớn, hợp nhóm 10–30 người đi liên hoan, tất niên, team building buổi tối.',
    crit: 'Quán có sức chứa công bố lớn được xếp trước. Quán chưa công bố sức chứa thì nhóm phù hợp là ước tính theo loại hình.',
    tips: ['Đặt trước ít nhất 1 ngày với nhóm trên 10 người.', 'Hỏi quán có khu riêng, ghép bàn dài hay sofa lớn.', 'Thống nhất ngân sách mỗi người trước để chọn hạng bàn.', 'Về bằng taxi hoặc xe công nghệ, không lái xe sau khi uống.'] },
  { key: 'tiep-khach', slug: 'bar-tiep-khach', label: 'Bar tiếp khách', types: ['Lounge', 'Rooftop', 'Whisky bar', 'Cocktail bar', 'Jazz bar'], score: b => (b.facts?.vip ? 1 : 0),
    intro: 'Lounge, rooftop, whisky bar không gian sang, nhạc vừa phải, đủ yên để nói chuyện: hợp tiếp đối tác, khách công ty buổi tối.',
    crit: 'Chọn quán nhạc không quá lớn, chỗ ngồi sofa hoặc view đẹp. Mức chi là giá tham khảo, gọi tổng đài để hỏi bàn yên tĩnh.',
    tips: ['Đặt bàn góc hoặc khu ít ồn, tránh sát loa.', 'Rooftop nên đến trước 19h để có bàn view đẹp.', 'Hỏi trước quán có xuất hoá đơn VAT không.', 'Dress code smart casual là an toàn nhất.'] },
];
const NEEDS = [];
for (const cid of ['hn', 'sg', 'dn']) {
  const c = cityOf(cid);
  for (const d of NEED_DEF) {
    const pool = BARS.filter(b => b.city === cid && !b.verify && d.types.includes(b.type));
    if (pool.length < 5) continue;
    const order = ranked(pool);
    const bars = pool.slice().sort((a, b) => (d.score(b) - d.score(a)) || (order.indexOf(a) - order.indexOf(b))).slice(0, 10);
    NEEDS.push({ ...d, city: cid, c, name: `${d.label} ${c.name}`, path: `${d.slug}-${slugify(c.name)}/`, bars });
  }
}
function needPage(N) {
  const c = N.c, bars = N.bars, n = bars.length;
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path], [N.name, N.path]];
  const priced = bars.filter(b => b.priceKnown !== false && b.price && b.price[1] > 0);
  const lo = priced.length ? Math.min(...priced.map(b => b.price[0])) : 0, hi = priced.length ? Math.max(...priced.map(b => b.price[1])) : 0;
  const withFacts = bars.filter(b => b.facts);
  const title = clip(`${N.name}: ${n} quán, giá bàn, sức chứa`, 60);
  const desc = clip(`${N.name}: ${bars.slice(0, 3).map(b => b.name).join(', ')}… So sánh sức chứa, khu VIP, giá bàn, giờ mở cửa. Đặt bàn không cọc.`, 145);
  const cap = b => b.facts?.capacity ? `~${fmt(b.facts.capacity)} khách` : (GROUP_EST[b.type] ? `${GROUP_EST[b.type][0]}–${GROUP_EST[b.type][1]} người/nhóm*` : '–');
  const vipTxt = b => b.facts?.minSpend ? esc(b.facts.minSpend) : b.facts?.vip ? 'Có khu VIP' : 'Hỏi tổng đài';
  const table = `<div class="tbl"><table><thead><tr><th>Quán</th><th>Khu vực</th><th>Sức chứa</th><th>VIP / giá bàn</th><th>Mức chi tham khảo</th><th>Giờ mở cửa</th></tr></thead><tbody>${bars.map(b => `<tr><td><a href="${href(b.path)}">${esc(b.name)}</a></td><td>${esc(b.area)}</td><td>${cap(b)}</td><td>${vipTxt(b)}</td><td>${b.priceKnown !== false ? `${fmt(b.price[0] * 1000)}đ–${fmt(b.price[1] * 1000)}đ` : 'Liên hệ'}</td><td>${esc(hoursTxt(b))}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted" style="font-size:12px;margin-top:8px">* Ước tính theo loại hình, không phải số quán công bố. Sức chứa, giá bàn có số cụ thể lấy từ nguồn công khai của quán, kiểm tra ${fmtDate(TODAY)}; có thể thay đổi.</p>`;
  const sib = NEEDS.filter(x => x.city === N.city && x !== N), same = NEEDS.filter(x => x.key === N.key && x !== N);
  const top = bars[0];
  const H = hubImages(N.path, bars);
  const faq = [
    { q: `${N.name} nào nên đi?`, a: `${bars.slice(0, 4).map(b => b.name).join(', ')} đang đứng đầu danh sách ${N.name.toLowerCase()} trên TopChill. Gọi ${CFG.hotline} để tổng đài kiểm tra bàn trống tối nay.` },
    ...(withFacts.some(b => b.facts.minSpend) ? [{ q: `Giá bàn VIP ở ${c.name} bao nhiêu?`, a: withFacts.filter(b => b.facts.minSpend).slice(0, 3).map(b => `${b.name}: ${b.facts.minSpend}`).join('. ') + '. Giá theo công bố của quán, có thể thay đổi.' }] : []),
    ...(withFacts.some(b => b.facts.capacity) ? [{ q: `Bar nào ở ${c.name} có sức chứa lớn?`, a: withFacts.filter(b => b.facts.capacity).sort((a, b) => b.facts.capacity - a.facts.capacity).slice(0, 4).map(b => `${b.name} khoảng ${fmt(b.facts.capacity)} khách`).join(', ') + ' (theo nguồn công khai).' }] : []),
    ...(lo ? [{ q: `Đi ${N.label.toLowerCase()} ở ${c.name} hết bao nhiêu tiền?`, a: `Mức chi tham khảo khoảng ${fmt(lo * 1000)}đ đến ${fmt(hi * 1000)}đ mỗi người, chưa tính bàn VIP có mức chi tối thiểu riêng.` }] : []),
    { q: `Đặt ${N.label.toLowerCase()} qua TopChill có cần cọc không?`, a: `Không. Gọi ${CFG.hotline}, nhắn Zalo hoặc để lại số trên web, tổng đài gọi lại xác nhận bàn, số khách và giờ đến.` },
  ];
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <section class="phero">${heroImg(H, barImgs(top), `${N.name}: ${top.name}`)}
    <div class="phero-in">
      <span class="eyebrow">${n} quán · cập nhật ${fmtDate(TODAY)}</span>
      <h1>${esc(N.name)}</h1>
      <p class="lead">${esc(N.intro)}</p>
      <div class="hero-cta"><a class="btn btn-gold btn-lg" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></div>
    </div>
  </section>
</div>
<section class="sec"><div class="wrap narrow">
  <h2>So sánh nhanh ${esc(N.name)}</h2>
  <p class="lead-p" style="margin-bottom:14px">${esc(N.crit)}</p>
  ${table}
</div></section>
<section class="sec"><div class="wrap">
  <h2>${n} quán ${esc(N.label.toLowerCase())} ở ${esc(c.name)}</h2>
  <ol class="blist">${bitems(bars, c)}</ol>
</div></section>
<section class="sec"><div class="wrap narrow">
  <h2>Kinh nghiệm đặt ${esc(N.label.toLowerCase())}</h2>
  <div class="prose"><ul>${N.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
  ${N.key === 'sinh-nhat' ? `<p>Xem thêm <a href="${href('blog/to-chuc-sinh-nhat-o-bar/')}">kinh nghiệm tổ chức sinh nhật ở bar</a>.</p>` : ''}</div>
  <aside class="ctabox"><b>Giữ bàn ${esc(N.name)}</b><p>Gọi ${esc(CFG.hotline)} hoặc để lại số, tổng đài TopChill hỏi bàn trống, giá bàn và giữ chỗ giúp bạn, không cần cọc.</p><a class="btn btn-gold" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></aside>
</div></section>
${hubGallery(H, `Ảnh không gian ${N.name}`)}
<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp</h2>${faqHtml(faq)}</div></section>
${hubPostsHtml({ path: N.path, city: c.id, tags: NEED_TAGS[N.key] || [], slugs: [N.slug], bars })}
<section class="sec"><div class="wrap">
  <h2>Nhu cầu khác ở ${esc(c.name)}</h2>
  <div class="citylinks"><a href="${href(c.path)}">Tất cả bar ${esc(c.name)}</a>${sib.map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div>
  ${same.length ? `<h2 style="margin-top:28px">${esc(N.label)} ở thành phố khác</h2><div class="citylinks">${same.map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div>` : ''}
</div></section>`;
  const ld = [breadcrumbLd(crumbs),
    { '@context': 'https://schema.org', '@type': 'ItemList', name: N.name, itemListElement: bars.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: url(b.path), name: b.name })) },
    faqLd(faq), hubPageLd(N.path, title, H)];
  write(N.path + 'index.html', page({ title, desc, pathRel: N.path, image: H.og || barImgs(top)[0], ld, active: c.path }, body, { mcta: mctaBar('Đặt Bàn Ngay', href('kham-pha/') + '?tp=' + c.id) }));
}

/* ---------- 7c. Trang khu vực ---------- */
/* Khu trong AREA_DEF chưa đủ 3 quán: không có trang riêng (build vẫn dọn thư mục của mọi khu trong AREA_DEF).
   Khu từng có trang (có `to`): URL cũ thành trang chuyển hướng về khu gần nhất hoặc trang thành phố:
   meta refresh 0 + canonical + noindex, không ghi tên khu, không vào sitemap. */
function areaRedirect(A) {
  const to = AREAS.find(x => x.key === A.to), c = cityOf(A.city);
  const dest = to ? to.path : BARS.some(b => b.city === A.city) ? c.path : '';
  const name = to ? `Bar ${to.name}` : dest ? `Bar ${c.name}` : 'TopChill';
  write(A.path + 'index.html', `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>${esc(name)} – TopChill</title>
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="${url(dest)}">
<meta http-equiv="refresh" content="0; url=${href(dest)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
<p>Trang đã chuyển. <a href="${href(dest)}">Xem ${esc(name)}</a>.</p>
</body>
</html>
`);
}
function areaPage(A) {
  const c = cityOf(A.city), bars = hubBars(A), n = bars.length, X = HUB_SEO[A.path] || {}, N = nhanh(A.path, bars, `bar ${A.name}`);
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path], [`Bar ${A.name}`, A.path]];
  const priced = bars.filter(b => b.priceKnown !== false && b.price && b.price[1] > 0);
  const lo = priced.length ? Math.min(...priced.map(b => b.price[0])) : 0, hi = priced.length ? Math.max(...priced.map(b => b.price[1])) : 0;
  const types = [...new Set(bars.map(b => b.type))];
  const cityTag = A.name.includes(c.name) ? '' : `, ${c.name}`;
  const title = N.title || X.title || clip(`Bar ${A.name}${cityTag}: ${n} quán, địa chỉ, giá tham khảo`, 65);
  const desc = N.desc || X.desc || clip(`Bar ${A.name}${cityTag}: ${n} quán ${types.slice(0, 3).map(t => t.toLowerCase()).join(', ')}. Địa chỉ, ảnh, mức chi${lo ? ` ${fmt(lo * 1000)}đ–${fmt(hi * 1000)}đ` : ''}, đặt bàn không cần cọc qua TopChill.`, 158);
  const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`bar ${A.name}, ${c.name}`);
  const early = bars.filter(b => /Rooftop|Cocktail bar|Lounge|Whisky bar|Jazz bar|Garden bar|Beach club/.test(b.type)).slice(0, 2);
  const late = bars.filter(b => /Club|Pub/.test(b.type)).slice(0, 2);
  const link = b => `<a href="${href(b.path)}">${esc(b.name)}</a>`;
  const route = early.length && late.length
    ? `<p>Một tối gợi ý: bắt đầu ở ${early.map(link).join(' hoặc ')} để ngồi trò chuyện, ngắm cảnh lúc đầu buổi tối, sau khoảng 22h chuyển sang ${late.map(link).join(' hoặc ')} khi không khí sôi động hơn.</p>`
    : `<p>Các quán ở ${esc(A.name)} khá gần nhau, bạn có thể chọn 2–3 quán cùng kiểu rồi ghé lần lượt trong một tối.</p>`;
  const others = AREAS.filter(x => x.city === A.city && x !== A);
  const lands = Object.values(LAND).filter(x => x.city === A.city);
  const evs = EVENTS.filter(e => bars.includes(e.bar));
  const H = hubImages(A.path, bars);
  const faq = [...(N.faq || []), ...X.faq || [
    { q: `Bar ${A.name} nào đáng đi?`, a: `${bars.slice(0, 3).map(b => b.name).join(', ')} là những quán đang ở đầu danh sách bar ${A.name} trên TopChill. Gọi ${CFG.hotline} để tổng đài tư vấn và giữ bàn.` },
    ...(lo ? [{ q: `Đi bar ở ${A.name} hết bao nhiêu tiền?`, a: `Mức chi tham khảo khoảng ${fmt(lo * 1000)}đ đến ${fmt(hi * 1000)}đ mỗi người cho 2–3 đồ uống, tuỳ quán và đồ uống bạn chọn.` }] : []),
    { q: `Có cần đặt bàn trước khi đi bar ở ${A.name} không?`, a: `Nên đặt trước vào tối thứ 6, thứ 7 và dịp lễ. Đặt qua TopChill không cần cọc: gọi ${CFG.hotline}, nhắn Zalo hoặc để lại số, tổng đài gọi lại xác nhận.` },
  ]];
  const lead = `${esc((X.intro || A.intro))} TopChill tổng hợp ${n} quán ở đây${lo ? `, mức chi tham khảo ${fmt(lo * 1000)}đ–${fmt(hi * 1000)}đ mỗi người` : ''}.`;
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <section class="phero">${heroImg(H, barImgs(bars[0]), `Bar ${A.name}, ${c.name} về đêm`)}
    <div class="phero-in">
      <span class="eyebrow">${n} quán · ${esc(c.name)} · cập nhật ${fmtDate(TODAY)}</span>
      <h1>Bar ${esc(A.name)}</h1>
      ${N.tick || `<p class="lead">${lead}</p>`}
      <div class="hero-cta"><a class="btn btn-gold btn-lg" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></div>
    </div>
  </section>
</div>
${N.chon ? N.chon(lead) : ''}
<section class="sec"><div class="wrap">
  <h2>${n} bar ${esc(A.name)} nổi bật</h2>
  <p class="lead-p" style="margin-bottom:18px">Thông tin tổng hợp từ nguồn công khai và có thể thay đổi. <a href="${esc(mapUrl)}" target="_blank" rel="noopener">Xem khu vực trên Google Maps</a>.</p>
  <ol class="blist">${bitems(bars, c)}</ol>
</div></section>
${evs.length ? `<section class="sec"><div class="wrap narrow"><h2>Sự kiện sắp tới ở ${esc(A.name)}</h2>${eventList(evs)}</div></section>` : ''}
<section class="sec"><div class="wrap narrow">
  <h2>Đi bar ở ${esc(A.name)}: gợi ý cho một tối</h2>
  <div class="prose">${route}
    <div class="tbl"><table><thead><tr><th>Quán</th><th>Loại hình</th><th>${HIDE_ADDR ? 'Khu vực' : 'Địa chỉ'}</th><th>Mức chi tham khảo</th></tr></thead><tbody>${bars.map(b => `<tr><td>${link(b)}</td><td>${esc(b.type)}</td><td>${esc(b.addr || [b.ward, b.area].filter(Boolean).join(', '))}</td><td>${b.priceKnown !== false && b.price[1] > 0 ? `${fmt(b.price[0] * 1000)}đ – ${fmt(b.price[1] * 1000)}đ` : 'Liên hệ'}</td></tr>`).join('')}</tbody></table></div>
    <h3>Lưu ý khi đi</h3>
    <ul>${[COMMON_TIPS[0], COMMON_TIPS[1], X.tip || 'Các quán trong khu khá gần nhau, nên đi bộ hoặc gọi xe thay vì tự lái.', COMMON_TIPS[3], COMMON_TIPS[4]].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>
  <aside class="ctabox"><b>Đặt bàn bar ${esc(A.name)}</b><p>Gọi ${esc(CFG.hotline)} hoặc để lại số điện thoại, tổng đài TopChill giữ bàn giúp bạn, không cần cọc.</p><a class="btn btn-gold" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></aside>
</div></section>
${hubGallery(H, `Ảnh không gian bar ${A.name}`)}
<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp về bar ${esc(A.name)}</h2>${faqHtml(faq)}</div></section>
${hubPostsHtml({ path: A.path, city: c.id, tags: [A.name, ...A.pat.split('|')], slugs: [], bars })}
<section class="sec"><div class="wrap">
  <h2>Khu vực và loại hình khác ở ${esc(c.name)}</h2>
  <div class="citylinks"><a href="${href(c.path)}">Tất cả bar ${esc(c.name)}</a>${others.map(x => `<a href="${href(x.path)}">Bar ${esc(x.name)}</a>`).join('')}${lands.map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div>
</div></section>`;
  const ld = [breadcrumbLd(crumbs),
    { '@context': 'https://schema.org', '@type': 'ItemList', name: `Bar ${A.name}`, itemListElement: bars.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: url(b.path), name: b.name })) },
    faqLd(faq), ...evs.map(eventLd), hubPageLd(A.path, title, H)];
  write(A.path + 'index.html', page({ title, desc, pathRel: A.path, image: H.og || barImgs(bars[0])[0], ld, active: c.path }, body, { mcta: mctaBar('Đặt Bàn Ngay', href('kham-pha/') + '?tp=' + c.id) }));
}

/* ---------- 7d. Sự kiện & lịch DJ ---------- */
const absImg = u => /^\//.test(u) ? url(u) : UNS(u, 1200);
function eventLd(e) {
  const b = e.bar, c = cityOf(b.city);
  const ld = { '@context': 'https://schema.org', '@type': 'Event', name: e.name, startDate: `${e.date}T${e.start}:00+07:00`,
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', '@id': url(b.path) + '#place', name: b.name, address: placeAddr(b.ward, b.area, c.name) },
    image: [absImg(barImgs(b)[0])], description: e.desc || `${e.name} tại ${b.name}, ${c.name}.`,
    organizer: { '@type': 'Organization', name: b.name, url: url(b.path) }, url: url('su-kien/') + '#' + e.id };
  if (e.end) { const next = e.end <= e.start; const d = new Date(e.date + 'T00:00:00Z'); if (next) d.setUTCDate(d.getUTCDate() + 1); ld.endDate = `${d.toISOString().slice(0, 10)}T${e.end}:00+07:00`; }
  if (e.artist) ld.performer = { '@type': 'PerformingGroup', name: e.artist };
  return ld;
}
const DOW = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const evDate = d => { const x = new Date(d + 'T00:00:00Z'); return `${DOW[x.getUTCDay()]}, ${d.split('-').reverse().join('/')}`; };
function eventList(evs) {
  return `<div class="evlist">${evs.map(e => { const b = e.bar, c = cityOf(b.city); return `<article class="evitem" id="${esc(e.id)}">
    <div class="evdate"><b>${e.date.slice(8, 10)}/${e.date.slice(5, 7)}</b><small>${esc(e.start)}${e.end ? '–' + esc(e.end) : ''}</small></div>
    <div class="evb"><h3>${esc(e.name)}</h3>
      <p class="meta"><span>${evDate(e.date)}</span><span><a href="${href(b.path)}">${esc(b.name)}</a></span><span>${esc(b.area)}, ${esc(c.name)}</span>${e.artist ? `<span>${esc(e.artist)}</span>` : ''}</p>
      ${e.desc ? `<p>${esc(e.desc)}</p>` : ''}
      <p class="meta">${e.price ? `<span>${esc(e.price)}</span>` : ''}${e.source ? `<span><a href="${esc(e.source)}" target="_blank" rel="nofollow noopener">Nguồn</a></span>` : ''}</p>
      <a class="btn btn-gold" href="${bookHref(b)}">Đặt Bàn Ngay</a>
    </div></article>`; }).join('')}</div>`;
}

/* ---------- GHÉP BÀN: bảng tin đã duyệt (data.ghepban) + form gửi yêu cầu về email tổng đài ---------- */
const GHEP = (DATA.ghepban || []).filter(g => g.date >= TODAY_VN).map(g => ({ ...g, bar: BARS.find(b => b.id === g.barId) })).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
const GHEP_OK = (DATA.ghepok || []).slice().sort((a, b) => b.date.localeCompare(a.date)).map(g => ({ ...g, bar: BARS.find(b => b.id === g.barId) }));
const ghepWho = (nam, nu) => [nam ? `${nam} nam` : '', nu ? `${nu} nữ` : ''].filter(Boolean).join(' + ') || '—';
function ghepCfg(extra) {
  return Object.assign({ nt: CFG.ntfyTopic || '', tel: TELN, hotline: CFG.hotline,
    cities: Object.fromEntries(CITIES.map(c => [c.id, c.name])), bars: BARS.map(b => [b.id, b.city, b.name, href(b.path)]),
    adminPub: DATA.ghepAdmin || null,
    static: GHEP.map(g => ({ t: 'post', code: g.code, city: g.city || (g.bar && g.bar.city), barId: g.barId || 0, date: g.date, time: g.time || '21:00', age: g.age || '', haveNam: g.haveNam || 0, haveNu: g.haveNu || 0, needNam: g.needNam || 0, needNu: g.needNu || 0, note: g.note || '' })),
    okList: GHEP_OK.slice(0, 12).map(g => ({ summary: g.summary || '', place: g.bar ? g.bar.name : ((cityOf(g.city) || {}).name || ''), date: g.date })) }, extra || {});
}
function ghepPage() {
  const crumbs = [['Trang chủ', ''], ['Ghép bàn', 'ghep-ban/']];
  const cityOpts = CITIES.filter(c => BARS.some(b => b.city === c.id)).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  const NT = CFG.ntfyTopic || '';
  const LIVE = !!NT;
  const cfg = ghepCfg();
  const H = tienIchImages('ghep-ban/');
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <header class="post-head gb-head">
    <span class="eyebrow">Mới · Ghép bàn online</span>
    <h1>Ghép bàn đi bar: bàn nam tìm nữ, bàn nữ tìm nam</h1>
    <p class="lead">Đi ít người mà muốn bàn vui hơn? Đăng bàn của bạn, người khác bấm <b>Xin vào bàn</b>, bạn <b>tự duyệt</b>. Bàn đủ người, tổng đài TopChill gọi chốt và giữ bàn, không cần cọc. Số điện thoại không hiện công khai.</p>
    <div class="gb-cta"><a class="btn btn-gold btn-lg" href="#dang-tin">✍️ Đăng bàn của bạn</a><a class="gb-call" href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> Gọi ${esc(CFG.hotline)}</a></div>
  </header>
</div>
<section class="sec gb-done" id="da-ghep" hidden><div class="wrap">
  <div class="gb-bar"><h2>✅ Bàn đã ghép thành công <small id="gbDoneN"></small></h2></div>
  <div class="gb-oklist" id="gbDone"></div>
</div></section>
<section class="sec" id="dang-tim"><div class="wrap">
  <div class="gb-bar"><h2>🔴 Bàn đang thiếu người</h2><div class="gb-filter" id="gbFilter"></div></div>
  <div class="gb-list" id="gbList"></div>
  <p class="gb-empty" id="gbEmpty">Chưa có bàn nào đang tìm người ghép. Hãy là người đầu tiên <a href="#dang-tin">đăng bàn</a>, hoặc gọi <a href="tel:${TELN}">${esc(CFG.hotline)}</a> để tổng đài tìm giúp.</p>
</div></section>
<section class="sec" id="dang-tin"><div class="wrap narrow">
  <form class="gb-form" id="gbForm" novalidate>
    <h2>Đăng bàn của bạn</h2>
    <p class="help">${LIVE ? 'Tin hiện ngay trên bảng' : 'Tổng đài duyệt rồi tin hiện trên trang này'} với <b>mã ghép bàn</b>. Số điện thoại của bạn luôn ẩn, chỉ hiện cho người bạn duyệt vào bàn.</p>
    <div class="gb-g2"><label>Thành phố<select name="city" required>${cityOpts}</select></label><label>Quán muốn đi<select name="bar"><option value="">Chưa chọn, nhờ tổng đài gợi ý</option></select></label></div>
    <div class="gb-g2"><label>Ngày<input type="date" name="date" required></label><label>Giờ đến<input type="time" name="time" value="21:00" required></label></div>
    <fieldset><legend>Bàn của bạn đang có</legend><div class="gb-g2"><label>Nam<input type="number" name="haveNam" min="0" max="20" value="2" inputmode="numeric"></label><label>Nữ<input type="number" name="haveNu" min="0" max="20" value="0" inputmode="numeric"></label></div></fieldset>
    <fieldset><legend>Cần ghép thêm</legend><div class="gb-quick" id="gbQuick"><button type="button" data-q="0,2">Cần 2 nữ</button><button type="button" data-q="2,0">Cần 2 nam</button><button type="button" data-q="0,3">Cần 3 nữ</button><button type="button" data-q="3,0">Cần 3 nam</button></div><div class="gb-g2"><label>Nam<input type="number" name="needNam" min="0" max="20" value="0" inputmode="numeric"></label><label>Nữ<input type="number" name="needNu" min="0" max="20" value="2" inputmode="numeric"></label></div></fieldset>
    <div class="gb-g2"><label>Độ tuổi mong muốn<input name="age" maxlength="20" placeholder="VD: 22–30"></label><label>Tên gọi<input name="name" maxlength="40" placeholder="Không bắt buộc"></label></div>
    <label>Ghi chú cho bàn ghép <small>(hiện công khai, không ghi SĐT/link)</small><input name="note" maxlength="140" placeholder="VD: Nhóm vui vẻ, thích EDM, chia bill"></label>
    <label>Số điện thoại <small>(luôn ẩn, chỉ hiện cho người bạn duyệt vào bàn)</small><input name="phone" type="tel" inputmode="tel" maxlength="15" placeholder="09xx xxx xxx" required></label>
    <label class="gb-chk"><input type="checkbox" name="adult" required> Tất cả thành viên trong bàn đã đủ 18 tuổi</label>
    <label class="gb-chk"><input type="checkbox" name="rules" required> Tôi đồng ý quy định: ghép bàn để giao lưu, chia bill; không môi giới, không mua bán dâm, không quấy rối. Tin vi phạm bị xoá và chặn số.</label>
    <input type="checkbox" name="botcheck" class="gb-hp" tabindex="-1" autocomplete="off">
    <button class="btn btn-gold btn-lg" type="submit">🔥 Đăng bàn ghép</button>
    <p class="gb-msg" id="gbMsg" role="status"></p>
  </form>
  <div class="prose" style="margin-top:22px">
    <h2>Ghép bàn trên TopChill hoạt động thế nào?</h2>
    <ol><li><b>Đăng yêu cầu:</b> chọn thành phố, quán, giờ đến, bàn bạn có bao nhiêu nam, nữ và cần ghép thêm ai.</li><li><b>${LIVE ? 'Hiện ngay:' : 'Tổng đài duyệt:'}</b> ${LIVE ? 'tin lên bảng ngay với mã ghép bàn, tự ẩn sau 12 tiếng hoặc khi qua ngày.' : 'gọi lại xác nhận, sau đó tin hiện trên bảng với mã ghép bàn.'}</li><li><b>Xin vào bàn:</b> người khác bấm "Xin vào bàn", chọn nhóm mấy nam mấy nữ.</li><li><b>Chủ bàn duyệt:</b> bạn bấm Duyệt hoặc Từ chối ngay trên thẻ bàn (dùng đúng máy đã đăng). Bàn đủ người tự hiện ở mục "Bàn đã ghép thành công".</li><li><b>Hẹn nhau:</b> sau khi duyệt, hai bên thấy số điện thoại của nhau và chat riêng trong thẻ bàn để hẹn giờ, chỗ gặp. Tổng đài giữ bàn, không cần cọc.</li></ol>
    <h2>Quy định an toàn</h2>
    <ul><li>Chỉ dành cho người từ 18 tuổi, quán có thể kiểm tra CCCD.</li><li>Số điện thoại và tin nhắn trong bàn được mã hoá, chỉ người trong bàn và tổng đài TopChill đọc được. Không đăng số điện thoại, link, mạng xã hội trong ghi chú công khai.</li><li>Nghiêm cấm môi giới, mua bán dâm, gạ gẫm, quấy rối. TopChill xoá tin và chặn số vi phạm.</li><li>Gặp mặt ở nơi công cộng, tự giữ đồ uống của mình, về bằng taxi hoặc xe công nghệ.</li><li>Gặp sự cố, gọi ngay tổng đài ${esc(CFG.hotline)}.</li></ul>
  </div>
</div></section>
${hubGallery(H, 'Ảnh không gian bar, club có thể chọn khi ghép bàn')}
<script>window.GB_CFG=${JSON.stringify(cfg).replace(/</g, '\\u003c')};</script><script src="${href('assets/ghep.js')}?v=${STAMP}" defer></script>`;
  const ld = [breadcrumbLd(crumbs)];
  write('ghep-ban/index.html', page({ title: 'Ghép bàn đi bar: bàn nam tìm nữ, bàn nữ tìm nam | TopChill', desc: 'Ghép bàn đi bar, club online: bàn nam cần thêm nữ, bàn nữ cần thêm nam. Xin vào bàn, chủ bàn tự duyệt, tổng đài TopChill giữ bàn, không cần cọc.', pathRel: 'ghep-ban/', ...withPageImg('ghep-ban/', 'Ghép bàn đi bar', ld, { H }), active: 'ghep-ban/' }, body, { mcta: mctaBar('Đăng bàn ghép', '#dang-tin') }));
}

/* ================= KARAOKE / KTV (tách riêng khỏi bar) ================= */
const KTV_SEG = ['Đối tác', 'VIP', 'Tầm trung', 'Bình dân'];
const ktvClean = k => ({ ...k, segRank: KTV_SEG.indexOf(k.segment), segment: ktvSeg(k),
  desc: String(k.desc || '').split(/(?<=[.!?])\s+/).filter(no9).join(' '),
  features: (k.features || []).filter(f => no9(f) && !(/đối tác/i.test(f) && ktvSeg(k) !== 'Đối tác')) });
const segLabel = sg => sg === 'Đối tác' ? '⭐ TOP ĐỐI TÁC' : sg;
const ktvArea = a => String(a || '').replace(/^(Quận|Huyện|Thị xã|Q\.|H\.)\s*/i, '').trim();
const ktvSlug = k => k.slug || slugify(k.name + (k.addr ? '-' + k.addr.split(',')[0] : ''));
const KTV = (DATA.ktv || []).filter(k => !k.hidden).map(k => ktvClean({ ...k, area: ktvArea(k.area), addr: String(k.addr || '').replace(/,?\s*(TP\.?|Thành phố)\s*Hà Nội\s*$/i, ''), slug: ktvSlug(k), path: `karaoke/${ktvSlug(k)}/`, images: (k.images || []).map(p => p.startsWith('/') ? (CFG.basePath.replace(/\/$/, '') + p) : p) }))
  .sort((a, b) => ((a.pin || 999) - (b.pin || 999)) || (a.segRank - b.segRank));
/* alt, title, chú thích riêng cho từng ảnh (src/anh-chu-thich.mjs). content/data.json đã có sẵn (scripts/seo-image-captions.mjs);
   đây là lưới an toàn khi quán mới hoặc ảnh mới thêm từ /quan-ly/ chưa có imageSeo khớp với images. */
const seoReady = v => (v.imageSeo || []).length === (v.images || []).length && v.imageSeo.every((m, j) => m && m.src === v.images[j] && m.alt);
for (const b of ALL_BARS) if (!seoReady(b)) b.imageSeo = buildImageSeo(b, { kind: 'bar', city: cityOf(b.city).name });
for (const k of KTV) if (!seoReady(k)) k.imageSeo = buildImageSeo(k, { kind: 'ktv', city: 'Hà Nội' });
/* Alt ảnh quán phải có tên thành phố (24/12/2026): thiếu thì thêm vào cuối, trước đuôi ", TopChill" nếu có. */
{ const coTp = (alt, tp) => alt.toLowerCase().includes(tp.toLowerCase()) || (tp === 'Sài Gòn' && /hồ chí minh|tp\.? ?hcm|saigon/i.test(alt)) || (tp === 'Hạ Long' && /quảng ninh|móng cái|uông bí|quảng yên|cẩm phả/i.test(alt));
  const them = (e, tp) => (e.imageSeo || []).forEach(m => { if (m.alt && !coTp(m.alt, tp)) m.alt = /,\s*TopChill\s*$/i.test(m.alt) ? m.alt.replace(/,\s*TopChill\s*$/i, `, ${tp}, TopChill`) : `${m.alt.replace(/[\s.]+$/, '')}, ${tp}`; });
  for (const b of ALL_BARS) them(b, cityOf(b.city).name);
  for (const k of KTV) them(k, 'Hà Nội'); }
const SRC_META = new Map(); // đường dẫn ảnh -> imageSeo của quán/karaoke (bài blog tra nguồn ảnh)
for (const e of [...ALL_BARS, ...KTV]) (e.imageSeo || []).forEach((m, i) => { const s = (e.images || [])[i] || m.src; if (s && !SRC_META.has(relImg(s))) SRC_META.set(relImg(s), m); });
const ktvAddr = k => HIDE_ADDR ? [k.ward, k.area].filter(Boolean).join(', ') : (k.addr && k.addr.toLowerCase().includes(k.area.toLowerCase())) ? k.addr : [k.addr, k.area].filter(Boolean).join(', ');
const ktvPrice = k => k.price && k.price.length === 2 ? `${k.price[0]}k–${k.price[1]}k/giờ` : 'Gọi để lấy bàn ngay';
/* Mốc thời gian của giờ, giá karaoke lấy từ nguồn ngoài (k.ref, 23/12/2026): luôn hiện kèm con số. */
const ktvRef = k => k.ref ? ` (tham khảo, ${k.ref})` : '';
const ktvPriceRef = k => ktvPrice(k) + (k.price && k.price.length === 2 ? ktvRef(k) : '');
const MEMBER_BN = () => `<a class="mbn" href="${href('thanh-vien/')}"><span>🎁</span><span class="mbn-t"><b>Thành viên<i class="mbn-x"> TopChill</i></b> · ưu đãi mỗi tháng<i class="mbn-x">, giảm đến 10% bill</i></span><span class="mbn-go">Đăng ký ›</span></a>`;
const imageSeo = (entity, i, fallback) => (entity.imageSeo || [])[i] || { src: (entity.images || [])[i], alt: fallback, title: fallback, caption: fallback };
/* ---------- Ảnh lớn trên Google (18/12/2026) ----------
   Trang tổng hợp (thành phố, loại hình, nhu cầu, khu vực): ảnh chính riêng từng trang là ảnh thật của quán (không phải ảnh minh hoạ/Unsplash),
   ngang, rộng ≥1200px, của quán xếp đầu danh sách và chưa làm ảnh chính trang khác. Có srcset 400/800/gốc, og:image, JSON-LD image,
   sitemap ảnh và 4 ảnh thân bài có alt + chú thích (lazy, không ảnh hưởng LCP).
   Trang có trong src/seo/anh-lon.txt có thêm 3 bản cắt 16:9, 4:3, 1:1 (rộng tối đa 1200px) cho JSON-LD và og:image 16:9. */
const ANH_LON = new Set(seoList('anh-lon.txt'));
const HERO_USED = new Set(), HUB_IMGS = new Map();
const isIllus = m => /minh h[oọ]a/i.test(`${m.alt || ''} ${m.caption || ''}`) || /unsplash/i.test(m.credit || '');
const realImgs = (b, minW = 1200, minR = 1.25) => (b.imageSeo || []).map((m, i) => ({ ...m, src: (b.images || [])[i] || m.src, b }))
  .filter(m => m.src && /^\//.test(m.src) && !isIllus(m) && !/9\s*life/i.test(m.credit || '') && !SITEMAP_IMG_SKIP.has(m.src.replace(/^\/+/, '/')) && (d => !!d && d[0] >= minW && d[0] / d[1] >= minR)(imgDim(m.src)));
/* Ảnh chính trang quán/karaoke (19/12/2026): ảnh sạch đầu tiên, kể cả khi ảnh đầu trong data là ảnh 9Life. Không có ảnh sạch: null, trang giữ như cũ. */
const mainImg = b => realImgs(b, 0, 0)[0] || null;
/* Ảnh chính trang tổng hợp: ưu tiên ảnh ngang ≥1200px, rồi ảnh ≥800px (ngang, vuông, dọc) của quán xếp đầu, chưa làm ảnh chính trang khác
   và không phải ảnh chính của trang quán. Hết thì cho dùng lại ảnh chính trang quán, rồi ảnh sạch bất kỳ. Không có ảnh sạch nào: null. */
const HERO_TIERS = [[1200, 1.25], [800, 1.25], [800, 1], [800, 0]];
function pickHero(list) {
  const first = pickHero.first || (pickHero.first = new Set([...BARS, ...KTV].flatMap(x => [(x.images || [])[0], (mainImg(x) || {}).src]).filter(Boolean)));
  for (const reuse of [false, true]) for (const [w, r] of HERO_TIERS) for (const b of list) {
    const m = realImgs(b, w, r).find(x => !HERO_USED.has(x.src) && !HUB_BO.has(x.src) && (reuse || !first.has(x.src)));
    if (m) return m;
  }
  for (const b of list) { const m = realImgs(b, 800, 0)[0] || realImgs(b, 0, 0)[0]; if (m) return m; }
  return null;
}
// Ảnh không đưa vào bộ ảnh trang tổng hợp: trùng ảnh khác của cùng quán, cận ly, cận dọc (24/12/2026). Trang quán vẫn giữ.
const HUB_BO = new Set(seoList('anh-khong-vao-bo-anh.txt'));
function hubImages(pathRel, bars, { gallery = true, crop = ANH_LON.has(pathRel), chon = [] } = {}) {
  // Ảnh chính ưu tiên quán chắc còn mở; không quán nào có ảnh hợp lệ thì mới lấy như cũ.
  let hero = pickHero(bars.filter(b => !b.status && !CHUA_CHAC.has(b.slug))) || pickHero(bars);
  if (hero) HERO_USED.add(hero.src);
  // Alt/chú thích của trang quán ghi "không gian ảnh 2/5": trên trang tổng hợp đổi thành "không gian quán".
  const tidy = m => m && ({ ...m, ...Object.fromEntries(['alt', 'title', 'caption'].filter(k => m[k]).map(k => [k, String(m[k]).replace(/:\s*không gian ảnh \d+\/\d+\s*$/i, ': không gian quán')])) });
  hero = tidy(hero);
  const gal = [];
  const used = new Set([hero && hero.src, ...HUB_BO]);
  // Bộ ảnh chỉ lấy quán chắc còn mở.
  bars = bars.filter(b => !b.status && !CHUA_CHAC.has(b.slug));
  if (gallery) {
    // Ảnh chọn tay (chon) đứng trước, vẫn qua đủ bộ lọc; ảnh nào không còn hợp lệ thì các vòng dưới lấy ảnh khác bù vào.
    for (const s of chon) for (const b of bars) { const m = realImgs(b, 800).find(x => x.src === s && !used.has(s)); if (m) { gal.push(m); used.add(s); break; } }
    for (const b of bars) { if (gal.length >= 5) break; if ((hero && b === hero.b) || gal.some(m => m.b === b)) continue; const m = realImgs(b, 800).find(x => !used.has(x.src)); if (m) { gal.push(m); used.add(m.src); } }
    // Ít quán có ảnh thật: lấy thêm ảnh khác của các quán trong danh sách (kể cả quán của ảnh chính) cho đủ 5 (lưới .gal 5 ô).
    for (const b of bars) { if (gal.length >= 5) break; for (const m of realImgs(b, 800)) { if (gal.length >= 5) break; if (!used.has(m.src)) { gal.push(m); used.add(m.src); } } }
    // Vẫn dưới 3 ảnh ngang: nhận thêm ảnh vuông, ảnh dọc rộng ≥800px, mỗi quán một ảnh trước.
    if (gal.length < 3) for (let v = 0; v < 3; v++) for (const b of bars) { if (gal.length >= 5) break; const m = realImgs(b, 800, 0.7).find(x => !used.has(x.src)); if (m) { gal.push(m); used.add(m.src); } }
    gal.splice(0, gal.length, ...gal.map(tidy));
  }
  const crops = hero && crop ? ratioCrops(hero.src) : [];
  // Sitemap ảnh của trang: 3 bản cắt + ảnh chính + ảnh thân bài.
  HUB_IMGS.set(pathRel, [...crops.map(c => ({ src: c.src, alt: hero.alt, title: hero.title, caption: hero.caption })), hero, ...gal].filter(Boolean).map(m => ({ src: m.src, alt: m.alt, title: m.title, caption: m.caption })));
  // Chỉ còn đúng 2 ảnh (quán khác đã đóng hoặc chỉ có ảnh 9Life): thêm ảnh chính của trang vào cuối cho đủ 3. Chỉ dùng để hiện; JSON-LD và sitemap đã có ảnh này.
  const show = gal.length === 2 && hero && bars.includes(hero.b) && !HUB_BO.has(hero.src) ? [...gal, hero] : gal;
  return { hero, gal, show, crops, og: crops.length ? crops[0].src : hero ? hero.src : null };
}
/* Trang không có danh sách quán riêng (trang chủ, khám phá, ghép bàn, sơ đồ web, blog, giới thiệu…): ảnh chính là ảnh sạch của quán xếp đầu. */
const pageImages = (pathRel, list, opt = {}) => hubImages(pathRel, list || ranked(BARS), { gallery: false, ...opt });
/* Bộ ảnh toàn cảnh chọn tay cho hai trang tiện ích (24/12/2026). Không đụng HERO_USED nên ảnh chính các trang khác giữ nguyên. */
const ANH_TIEN_ICH = {
  'ghep-ban/': [
    '/img/bars/hn/213-cosmos-club/cosmos-club-club-ha-noi-khong-gian-04-topchill.webp',
    '/img/bars/ql/161-h-club/h-club-club-ha-long-khong-gian-09-topchill.webp',
    '/img/bars/vt/202-anora-cocktail-bar/anora-cocktail-bar-cocktail-bar-vung-tau-khong-gian-03-topchill.webp',
    '/img/bars/sg/222-weeknd-sgn/weeknd-sgn-club-sai-gon-khong-gian-07-topchill.webp',
    '/img/bars/hp/321-new-mdm-club/new-mdm-club-club-hai-phong-khong-gian-09-topchill.webp'],
  'diem-topchill/': [
    '/img/bars/sg/221-district-k/district-k-club-sai-gon-khong-gian-07-topchill.webp',
    '/img/bars/hn/370-two-schmucks/two-schmucks-hanoi-lounge-ha-noi-khong-gian-09-topchill.webp',
    '/img/bars/dl/315-monaco-bar-restaurant/monaco-bar-restaurant-club-da-lat-khong-gian-09-topchill.webp',
    '/img/bars/hue/121-zenith-bar/zenith-bar-rooftop-hue-khong-gian-02-topchill.webp',
    '/img/bars/dn/297-koto-club/koto-club-da-nang-club-da-nang-khong-gian-11-topchill.webp'],
};
const tienIchImages = pathRel => pageImages(pathRel, null, { gallery: true, chon: ANH_TIEN_ICH[pathRel] });
/* og:image + primaryImageOfPage/image cho trang đó: thêm nút WebPage riêng, hoặc gộp vào nút trang đã có (into). Không có ảnh sạch: giữ ảnh cũ (fallback). */
const withPageImg = (pathRel, name, ld, { list, type = 'WebPage', into, fallback, H = pageImages(pathRel, list) } = {}) => {
  if (!H.hero) return { image: fallback, ld };
  if (into) { Object.assign(into, pageImgLd(H, name)); return { image: H.og, ld }; }
  return { image: H.og, ld: [...ld, hubPageLd(pathRel, name, H, type)] };
};
/* Trang quán/karaoke có ảnh sạch: image = ảnh chính, 3 bản cắt của ảnh chính, rồi các ảnh còn lại (ảnh rộng ≥1200px trước). Sitemap ảnh thêm 3 bản cắt. */
const mainLdImages = (e, main, crops, cap) => {
  const wide = i => (imgDim(e.images[i]) || [0])[0] >= 1200, rest = (e.imageSeo || []).map((_, i) => i).filter(i => e.images[i] !== main.src);
  return [ldImage(main.src, main, cap), ...crops.map(x => cropLd(x, main, cap)), ...rest.filter(wide).concat(rest.filter(i => !wide(i))).map(i => ldImage(e.images[i], e.imageSeo[i], cap))];
};
const mainPageLd = (pathRel, name, main, cap, about) => ({ '@context': 'https://schema.org', '@type': 'WebPage', '@id': url(pathRel) + '#webpage', url: url(pathRel), name, inLanguage: 'vi-VN', about: { '@id': about }, primaryImageOfPage: ldImage(main.src, main, cap) });
const mainFirst = (e, main) => { const o = (e.images || []).map((_, i) => i), mi = main ? o.findIndex(i => e.images[i] === main.src) : -1; if (mi > 0) o.unshift(...o.splice(mi, 1)); return o; };
/* 3 bản 16:9, 4:3, 1:1 (19/12/2026: dạng contain, không cắt mất quán). Cả ảnh nằm giữa khung; phần thừa là chính ảnh đó phóng to,
   làm mờ và tối đi. Tỉ lệ ảnh lệch dưới 3% so với khung thì cắt nhẹ giữa ảnh. Không phóng to ảnh.
   Cỡ tối đa ~810 nghìn điểm ảnh mỗi bản (Google khuyên ≥800 nghìn): 1200×675, 1040×780, 900×900; webp chất lượng 45 cho nhẹ (trung bình ~48 KB mỗi bản).
   Sinh bằng sharp cùng lúc với ảnh nhỏ srcset (makeThumbs). */
const RATIOS = [[16, 9, 1200], [4, 3, 1040], [1, 1, 900]], CROP_Q = 45;
function ratioCrops(src) {
  const d = imgDim(src); if (!sharp || !d) return [];
  const s = String(src), rel = s.startsWith(BASE) ? s.slice(BASE.length) : s.replace(/^\/+/, ''), pre = s.slice(0, s.length - rel.length);
  if (!/^img\/(bars|ktv)\/.+\.webp$/i.test(rel)) return [];
  const [W, H] = d, sr = W / H;
  return RATIOS.map(([a, b, maxW]) => {
    const r = a / b, t = rel.replace(/\.webp$/i, `-r${a}x${b}.webp`);
    if (Math.abs(sr / r - 1) < 0.03) {
      const cw = sr > r ? Math.round(H * r) : W, ch = sr > r ? H : Math.round(W / r), w = Math.min(maxW, cw), h = Math.round(w / r);
      THUMBS.set(t, { src: rel, w, h, crop: [Math.floor((W - cw) / 2), Math.floor((H - ch) / 2), cw, ch], q: CROP_Q });
      return { src: pre + t, w, h, from: src };
    }
    const fw = sr > r ? W : H * r, k = Math.min(1, maxW / fw), w = Math.round(fw * k), h = Math.round(w / r);
    THUMBS.set(t, { src: rel, w, h, crop: null, fit: [Math.min(w, Math.round(W * k)), Math.min(h, Math.round(H * k))], q: CROP_Q });
    return { src: pre + t, w, h, from: src };
  });
}
const cropLd = (c, m, cap) => ({ '@type': 'ImageObject', contentUrl: absImg(c.src), url: absImg(c.src), width: c.w, height: c.h, ...(m.title ? { name: m.title } : {}), ...(capOf(m, cap) ? { caption: capOf(m, cap) } : {}), ...imgCredit(c.from || c.src, m) });
/* primaryImageOfPage + image (3 bản cắt, ảnh chính, ảnh thân bài) cho nút trang trong JSON-LD. */
const pageImgLd = (H, cap) => !H.hero ? {} : { primaryImageOfPage: ldImage(H.hero.src, H.hero, cap), image: [...H.crops.map(c => cropLd(c, H.hero, cap)), ldImage(H.hero.src, H.hero, cap), ...H.gal.map(m => ldImage(m.src, m, cap))] };
/* JSON-LD CollectionPage cho trang tổng hợp: primaryImageOfPage = ảnh chính; image = 3 bản cắt (nếu có) + ảnh chính + ảnh thân bài. */
const hubPageLd = (pathRel, name, H, type = 'CollectionPage') => !H.hero ? null : { '@context': 'https://schema.org', '@type': type, '@id': url(pathRel) + '#webpage', url: url(pathRel), name, inLanguage: 'vi-VN', ...pageImgLd(H, name) };
const heroImg = (H, fbIds, fbAlt) => H.hero ? img([H.hero.src, ...[].concat(fbIds)], 1400, H.hero.alt || fbAlt, { eager: true, title: H.hero.title || '', set: 'hero' }) : img(fbIds, 1400, fbAlt, { eager: true, set: 'hero' });
const hubGallery = (H, heading) => H.show.length < 3 ? '' : `<section class="sec"><div class="wrap"><h2>${esc(heading)}</h2>${galleryHtml(H.show.map(m => m.src), i => ({ alt: H.show[i].alt, title: H.show[i].title, caption: H.show[i].caption }), heading, true, { lead: false })}</div></section>`;
const ktvPh = (k, w = 640, opt = {}) => {
  if (!k.images || !k.images.length) return `<div class="kv-ph" aria-hidden="true"><span>🎤</span>${k.segment ? `<i>${esc(k.segment)}</i>` : ''}</div>`;
  const meta = imageSeo(k, 0, `${k.name} – karaoke ${k.area}, Hà Nội`);
  return img(k.images, w, meta.alt, { ratio: [16, 10], title: meta.title, set: 'list', ...opt });
};
function ktvCard(k, i) {
  return `<article class="kv-card" data-seg="${esc(k.segment)}" data-area="${esc(k.area)}">
  <a class="kv-img" href="${href(k.path)}">${ktvPh(k)}${k.segment ? `<span class="kv-seg">${esc(segLabel(k.segment))}</span>` : ''}${i != null ? `<span class="kv-no">#${i + 1}</span>` : ''}</a>
  <div class="kv-b"><h3><a href="${href(k.path)}">${esc(k.name)}</a></h3>
  <p class="kv-ad">📍 ${esc(ktvAddr(k))}</p>
  <p class="kv-meta"><span>💰 ${esc(ktvPrice(k))}</span>${k.hours ? `<span>🕘 ${esc(k.hours)}</span>` : ''}${k.ref ? `<span>${esc(ktvRef(k).trim())}</span>` : ''}</p>
  <div class="kv-acts"><a class="kv-call" href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> Gọi ngay</a>${LINK_AN[k.path] !== undefined ? `<a class="kv-book" href="https://zalo.me/${CFG.zalo}" target="_blank" rel="noopener nofollow">Đặt phòng</a>` : `<a class="kv-book" href="${href(k.path)}#dat-phong">Đặt phòng</a>`}</div></div></article>`;
}
function ktvListPage() {
  if (!KTV.length) return;
  const crumbs = [['Trang chủ', ''], ['Karaoke Hà Nội', 'karaoke-ha-noi/']];
  const areaCount = KTV.reduce((m, k) => (m[k.area] = (m[k.area] || 0) + 1, m), {});
  const areas = Object.keys(areaCount).sort((a, b) => areaCount[b] - areaCount[a]);
  const faq = [
    { q: 'Karaoke ở Hà Nội giá bao nhiêu một giờ?', a: 'Tuỳ phân khúc. Quán bình dân thường khoảng 100.000–200.000đ/giờ, tầm trung 100.000–300.000đ/giờ, phòng VIP từ khoảng 350.000đ/giờ trở lên. Giá thay đổi theo giờ và ngày, gọi tổng đài để được báo giá chính xác.' },
    { q: 'Đặt phòng karaoke qua TopChill có cần cọc không?', a: `Không. Gọi ${CFG.hotline} hoặc để lại số trên trang quán, tổng đài giữ phòng và gọi lại xác nhận.` },
    { q: 'Karaoke Hà Nội nào mở xuyên đêm?', a: 'Một số quán mở 24/7 hoặc đến 2–4 giờ sáng. Xem giờ mở cửa trên từng thẻ quán và gọi tổng đài để xác nhận.' }];
  const ld = [breadcrumbLd(crumbs), { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Karaoke Hà Nội', itemListElement: KTV.map((k, i) => ({ '@type': 'ListItem', position: i + 1, url: url(k.path), name: k.name })) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }];
  const H = hubImages('karaoke-ha-noi/', KTV, { crop: false });
  const body = `
<div class="kv-hero"><div class="wrap">${crumbsHtml(crumbs)}
  <div class="kv-switch"><a href="${href('bar-ha-noi/')}">🍸 Đi Bar</a><a class="on" href="${href('karaoke-ha-noi/')}" aria-current="page">🎤 Hát Karaoke</a></div>
  <h1>Karaoke Hà Nội <span>– đặt phòng KTV nhanh</span></h1>
  <p class="lead kv-lead">${KTV.length} quán karaoke, KTV ở Hà Nội từ phòng VIP sang trọng đến quán bình dân cho nhóm bạn. Gọi tổng đài giữ phòng, không cần cọc.</p>
  <div class="kv-cta kv-cta-l"><a class="kv-call big" href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> Gọi giữ phòng ${esc(CFG.hotline)}</a></div>
</div></div>
<section class="sec"><div class="wrap">
  <div class="kv-filter" id="kvSeg"><button type="button" class="on" data-s="">Tất cả</button>${KTV_SEG.filter(sg => KTV.some(k => k.segment === sg)).map(sg => `<button type="button" data-s="${sg}">${sg === 'VIP' ? '👑 ' : sg === 'Đối tác' ? '⭐ ' : ''}${sg === 'Đối tác' ? 'Top đối tác' : sg}</button>`).join('')}</div>
  <div class="kv-filter sm" id="kvArea"><button type="button" class="on" data-a="">Mọi quận</button>${areas.map(a => `<button type="button" data-a="${esc(a)}">${esc(a)} <small>${areaCount[a]}</small></button>`).join('')}</div>
  <div class="kv-grid" id="kvGrid">${KTV.map((k, i) => ktvCard(k, i)).join('')}</div>
  <p class="kv-note">Giá phòng và giờ mở cửa là thông tin tham khảo từ nguồn công khai, có thể thay đổi. Gọi ${esc(CFG.hotline)} để tổng đài xác nhận trước khi đến.</p>
</div></section>
${hubGallery(H, 'Không gian phòng karaoke Hà Nội')}
<section class="sec"><div class="wrap narrow prose">
  <h2>Chọn quán karaoke Hà Nội thế nào?</h2>
  <ul><li><b>Đi nhóm đông, tổ chức sinh nhật, tiếp khách:</b> chọn quán VIP có phòng lớn, âm thanh tốt, phục vụ đồ ăn.</li><li><b>Nhóm bạn, sinh viên:</b> quán bình dân, tầm trung ở Cầu Giấy, Đống Đa giá mềm, nhiều phòng.</li><li><b>Hát xuyên đêm:</b> ưu tiên quán mở 24/7 hoặc đến 2–4 giờ sáng.</li></ul>
  <h2>Câu hỏi thường gặp</h2>${faq.map(f => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}
  <p>Muốn đi bar sau khi hát? Xem <a href="${href('bar-ha-noi/')}">bar Hà Nội</a> hoặc <a href="${href('blog/club-ha-noi/')}">club Hà Nội</a>.</p>
</div></section>
<script>(function(){var s='',a='';function f(){[].forEach.call(document.querySelectorAll('#kvGrid .kv-card'),function(c){c.hidden=(s&&c.dataset.seg!==s)||(a&&c.dataset.area!==a)})}
function on(box,b){[].forEach.call(box.children,function(x){x.classList.toggle('on',x===b)})}
document.getElementById('kvSeg').onclick=function(e){var b=e.target.closest('button');if(!b)return;s=b.dataset.s;on(this,b);f()};
document.getElementById('kvArea').onclick=function(e){var b=e.target.closest('button');if(!b)return;a=b.dataset.a;on(this,b);f()}})();</script>`;
  write('karaoke-ha-noi/index.html', page({ title: `Karaoke Hà Nội: ${KTV.length} quán KTV, phòng VIP, giá phòng (${new Date().getFullYear()})`, desc: 'Karaoke Hà Nội: quán KTV VIP, tầm trung, bình dân ở Cầu Giấy, Đống Đa, Ba Đình, Thanh Xuân kèm địa chỉ, giá phòng/giờ, giờ mở cửa. Đặt phòng không cần cọc.', pathRel: 'karaoke-ha-noi/', ...withPageImg('karaoke-ha-noi/', 'Karaoke Hà Nội', ld, { H, type: 'CollectionPage' }), active: 'karaoke-ha-noi/' }, body, { mcta: mctaBar('Đặt phòng', '#kvGrid', 'Gọi giữ phòng'), promo: false }));
}
/* Hỏi đáp trang karaoke (21/12/2026): 3–4 câu, chỉ trang đang index (trang trong src/seo/noindex-s3.txt không thêm, lastmod giữ nguyên).
   Chỉ dùng trường có trong DATA.ktv: khu vực (ktvAddr, ẩn số nhà khi HIDE_ADDR), giờ mở cửa chỉ khi có hours, giá chỉ khi có price,
   điểm nổi bật từ features khi còn thiếu câu (bỏ dòng nói về giá, cọc, ưu đãi), cách giữ phòng qua tổng đài. Không có chữ nào về cọc, giảm giá. */
function ktvFaq(k) {
  if (NOINDEX_FOLLOW.has(k.path)) return [];
  const hl = CFG.hotline, faq = [];
  faq.push({ q: `${k.name} ở khu vực nào?`, a: `${k.name} ở ${ktvAddr(k)}, Hà Nội.${HIDE_ADDR ? ` Gọi ${hl} hoặc nhắn Zalo để nhận địa chỉ chính xác.` : ''}` });
  const own = (k.seo && k.seo.faq) || [], has = re => own.some(f => re.test(f.q));
  faq.push(...own);
  if (k.hours && !has(/mấy giờ/i)) faq.push({ q: `${k.name} mở cửa mấy giờ?`, a: `${k.name} ${/^mở/i.test(k.hours) ? k.hours.charAt(0).toLowerCase() + k.hours.slice(1) : 'mở cửa ' + k.hours}${ktvRef(k)}. Giờ có thể thay đổi, gọi ${hl} để xác nhận trước khi đến.` });
  if (k.price && k.price.length === 2 && !has(/giá/i)) faq.push({ q: `Giá phòng ở ${k.name} bao nhiêu?`, a: `Giá phòng ${k.ref ? '' : 'tham khảo '}${ktvPriceRef(k)}. Giá có thể thay đổi, gọi ${hl} để xác nhận trước khi đến.` });
  const feats = (k.features || []).filter(f => !/giá|cọc|giảm|ưu đãi|%/i.test(f)).slice(0, 3);
  if (faq.length < 3 && feats.length) faq.push({ q: `${k.name} có gì nổi bật?`, a: feats.map(f => f.replace(/[.\s]+$/, '')).join('. ') + '.' });
  faq.push({ q: `Đặt phòng ở ${k.name} thế nào?`, a: `Gọi ${hl}, nhắn Zalo hoặc Telegram để giữ phòng, hoặc gửi yêu cầu ở mục Đặt phòng trên trang này. Tổng đài gọi lại xác nhận phòng.` });
  if (faq.length < 3) faq.push({ q: `Có đặt phòng ${k.name} online được không?`, a: 'Có. Chọn ngày, giờ đến, số người, loại phòng (phòng thường, phòng VIP, phòng tiệc lớn), nhập số điện thoại rồi gửi yêu cầu giữ phòng. Tổng đài gọi lại xác nhận.' });
  return faq;
}
function ktvPage(k) {
  const crumbs = [['Trang chủ', ''], ['Karaoke Hà Nội', 'karaoke-ha-noi/'], [k.name, k.path]];
  const faq = ktvFaq(k);
  const near = KTV.filter(x => x !== k && (x.area === k.area || (k.segment && x.segment === k.segment))).slice(0, 3);
  const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(k.name + ', ' + k.addr + ', ' + k.area + ', Hà Nội');
  const main = mainImg(k), ord = mainFirst(k, main), capK = `${k.name} – karaoke ${k.area}, Hà Nội`;
  const kv = main ? { ...k, images: ord.map(i => k.images[i]), imageSeo: ord.map(i => (k.imageSeo || [])[i] || imageSeo(k, i, `${k.name} – ảnh ${i + 1}`)) } : k;
  const kCrops = main && ANH_LON.has(k.path) ? ratioCrops(main.src) : [];
  const ldImages = main ? mainLdImages(k, main, kCrops, capK) : (k.imageSeo || []).map((m, i) => ldImage(k.images[i], m, capK));
  const ldReal = ldImages.filter(x => !/unsplash/i.test(x.creditText || ''));
  HUB_IMGS.set(k.path, [...kCrops.map(x => ({ src: x.src, alt: main.alt, title: main.title, caption: main.caption })), ...(k.imageSeo || [])]);
  const ld = [breadcrumbLd(crumbs), main ? mainPageLd(k.path, k.name, main, capK, url(k.path) + '#place') : null, { '@context': 'https://schema.org', '@type': 'EntertainmentBusiness', '@id': url(k.path) + '#place', name: k.name, url: url(k.path), ...(ldReal.length ? { image: ldReal } : {}), address: placeAddr(k.ward, k.area, 'Hà Nội'), ...(k.price && k.price.length === 2 ? { priceRange: `${k.price[0]}.000–${k.price[1]}.000 VND/giờ` } : {}) }, faqLd(faq)];
  const body = `
<div class="kv-hero kv-dt"><div class="wrap">${crumbsHtml(crumbs)}
  <div class="kv-head"><div class="kv-img big">${ktvPh(kv, 1200, { eager: true, set: 'ktv' })}<a class="kv-back" href="${href('karaoke-ha-noi/')}" aria-label="Quay lại danh sách karaoke">‹</a>${k.segment ? `<span class="kv-seg">${esc(segLabel(k.segment))}</span>` : ''}
    <div class="kv-ov"><span class="kv-eb">🎤 Karaoke · ${esc(k.area)}</span><h1>${esc(k.name)}</h1><p class="kv-ad">📍 ${esc(ktvAddr(k))}, Hà Nội · ${HIDE_ADDR ? `<a href="${ZALO_URL}" target="_blank" rel="noopener">Nhắn lấy địa chỉ</a>` : `<a href="${maps}" target="_blank" rel="noopener">Chỉ đường</a>`}</p></div></div>
  <div class="kv-side">
  <div class="kv-facts"><div><small>Giá phòng</small><b>${esc(ktvPrice(k))}</b></div><div><small>Giờ mở cửa</small><b>${esc(k.hours || 'Gọi hỏi')}</b></div>${k.ref ? `<div><small>Giờ, giá tham khảo</small><b>${esc(k.ref)}</b></div>` : ''}${k.segment ? `<div><small>Phân khúc</small><b>${esc(k.segment)}</b></div>` : ''}</div>
  ${k.features && k.features.length ? `<div class="kv-feat">${k.features.slice(0, 4).map(f => `<span>✓ ${esc(f)}</span>`).join('')}</div>` : ''}
  ${C3('Gọi, nhắn Zalo hoặc Telegram để giữ phòng')}<div class="kv-cta"><a class="kv-book big" href="#dat-phong">📝 Đặt phòng online</a></div>
  <p class="kv-free">Không cần cọc · tổng đài xác nhận phòng trong vài phút</p>${MEMBER_BN()}</div></div>
</div></div>
<script>(function(){var a=document.querySelector('.kv-back');if(!a)return;a.addEventListener('click',function(e){try{if(document.referrer&&new URL(document.referrer).origin===location.origin&&history.length>1){e.preventDefault();history.back()}}catch(x){}})})();</script>
${k.images && k.images.length > 1 ? galleryHtml(kv.images, i => imageSeo(kv, i, `${k.name} – ảnh ${i + 1}`), k.name, false, { set: 'ktv', lead: false }) : ''}
<section class="sec"><div class="wrap narrow prose">
  <h2>Giới thiệu ${esc(k.name)}</h2>${k.desc ? `<p>${esc(k.desc)}</p>` : ''}
  ${k.stockImage ? `<p class="kv-note">${esc(k.stockImage.notice)} · <a href="${esc(k.stockImage.source)}" target="_blank" rel="nofollow noopener">${esc(k.stockImage.credit)}</a></p>` : ''}
  ${k.features && k.features.length ? `<h3>Điểm nổi bật</h3><ul>${k.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
  <table class="kv-tb"><tr><th>${HIDE_ADDR ? 'Khu vực' : 'Địa chỉ'}</th><td>${esc(ktvAddr(k))}, Hà Nội${HIDE_ADDR ? ADDR_ASK : ''}</td></tr>${k.segment ? `<tr><th>Phân khúc</th><td>${esc(k.segment)}</td></tr>` : ''}<tr><th>Giá phòng${k.ref ? '' : ' tham khảo'}</th><td>${esc(ktvPriceRef(k))}</td></tr><tr><th>Giờ mở cửa</th><td>${k.hours ? esc(k.hours + ktvRef(k)) : 'Gọi tổng đài để xác nhận'}</td></tr></table>
  ${k.seo && k.seo.bang ? `<h3>Giá phòng theo số người${esc(ktvRef(k))}</h3><table class="kv-tb">${k.seo.bang.map(x => `<tr><th>${esc(x[0])}</th><td>${esc(x[1])}</td></tr>`).join('')}</table>` : ''}
  <p class="kv-note">Thông tin tổng hợp từ nguồn công khai, giá và giờ có thể thay đổi. Gọi ${esc(CFG.hotline)} để xác nhận trước khi đến.${k.seo && k.seo.src.length ? ` Tham khảo: ${k.seo.src.map(x => `<a href="${esc(x.u)}" target="_blank" rel="nofollow noopener">${esc(x.n)}</a>`).join(', ')} (xem 23/12/2026).` : ''}</p>
</div></section>
<section class="sec" id="dat-phong"><div class="wrap narrow">
  <form class="gb-form kv-form" id="kvForm" novalidate><h2>🎤 Đặt phòng ${esc(k.name)}</h2>
    <div class="gb-g2"><label>Ngày<input type="date" name="date"></label><label>Giờ đến<input type="time" name="time" value="20:00"></label></div>
    <div class="gb-g2"><label>Số người<input type="number" name="n" min="1" max="50" value="6"></label><label>Loại phòng<select name="room"><option>Phòng thường</option><option>Phòng VIP</option><option>Phòng tiệc lớn</option></select></label></div>
    <label>Số điện thoại<input name="phone" type="tel" inputmode="tel" maxlength="15" placeholder="09xx xxx xxx"></label>
    <input type="checkbox" name="botcheck" class="gb-hp" tabindex="-1" autocomplete="off">
    <button class="btn btn-gold btn-lg" type="submit">Gửi yêu cầu giữ phòng</button><p class="gb-msg" id="kvMsg" role="status"></p></form>
</div></section>
${faq.length ? `<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp về ${esc(k.name)}</h2>${faqHtml(faq)}</div></section>` : ''}
${near.length ? `<section class="sec"><div class="wrap"><h2>Karaoke gần đây</h2><div class="kv-grid">${near.map(x => ktvCard(x)).join('')}</div><p style="margin-top:12px"><a href="${href('karaoke-ha-noi/')}">Xem tất cả karaoke Hà Nội →</a></p></div></section>` : ''}
<script>(function(){var f=document.getElementById('kvForm'),m=document.getElementById('kvMsg'),t=new Date(Date.now()+7*3600e3).toISOString().slice(0,10);f.date.value=t;f.date.min=t;
f.onsubmit=function(e){e.preventDefault();if(f.botcheck.checked)return;var ph=f.phone.value.replace(/\\D/g,'');if(!/^(0|84)\\d{9}$/.test(ph)){m.textContent='Nhập số điện thoại hợp lệ để tổng đài gọi lại.';m.className='gb-msg bad';return}
m.textContent='Đang gửi…';m.className='gb-msg';var d=f.date.value.split('-').reverse().join('/');try{window.TCLive&&TCLive.book({kind:'Đặt phòng karaoke',bar:${JSON.stringify(k.name)},date:d,time:f.time.value,guests:f.n.value,table:f.room.value,phone:ph})}catch(e){}
fetch('https://api.web3forms.com/submit',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({access_key:${JSON.stringify(CFG.web3formsKey || '')},subject:'Đặt phòng karaoke: '+${JSON.stringify(k.name)}+' · '+f.time.value+' '+d+' · '+f.n.value+' người · '+ph,from_name:'TopChill karaoke','Quán':${JSON.stringify(k.name + ' – ' + k.addr + ', ' + k.area)},'Ngày':d,'Giờ':f.time.value,'Số người':f.n.value,'Loại phòng':f.room.value,'SĐT':ph})}).then(function(r){return r.json()}).then(function(j){if(j.success===false)throw 0;m.innerHTML='✅ Đã gửi! Tổng đài sẽ gọi lại xác nhận phòng trong vài phút.';m.className='gb-msg ok';try{window.tcConv&&tcConv('form');gtag('event','generate_lead',{method:'karaoke'})}catch(e){}})
.catch(function(){m.innerHTML='Chưa gửi được. Gọi <a href="tel:${TELN}">${esc(CFG.hotline)}</a> để giữ phòng.';m.className='gb-msg bad'})}})();</script>`;
  LM_SIG.set(k.path, lmSig('ktv', k, faq.length ? { faq } : null)); LM_VKEY.set(k.path, 'ktv:' + k.id); // trang không có hỏi đáp: chữ ký giữ nguyên như cũ
  write(k.path + 'index.html', page({ title: k.seo ? k.seo.title : clip(`${k.name} – karaoke ${k.area}, Hà Nội: giá phòng, đặt phòng`, 65), desc: k.seo ? k.seo.desc : clip(`${k.name} ở ${ktvAddr(k)}, Hà Nội. ${k.segment ? `${k.segment}, ` : ''}${ktvPrice(k)}. Xem giờ mở cửa và đặt phòng karaoke không cần cọc qua TopChill.`, 160), pathRel: k.path, image: kCrops.length ? kCrops[0].src : main ? main.src : undefined, ld, active: 'karaoke-ha-noi/' }, body, { mcta: mctaBar('Đặt phòng', '#dat-phong', 'Gọi giữ phòng'), promo: false }));
}

/* Sơ đồ web dạng HTML: mọi trang bar, karaoke, bài viết đều có liên kết nội bộ từ một trang được thu thập thường xuyên. */
function sitemapPage() {
  const crumbs = [['Trang chủ', ''], ['Sơ đồ web', 'so-do-web/']];
  const byCity = CITIES.map(c => ({ c, bars: ranked(BARS.filter(b => b.city === c.id)) })).filter(x => x.bars.length);
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <header class="post-head"><h1>Sơ đồ web TopChill</h1><p class="lead">Tất cả bar, lounge, club, quán karaoke và bài cẩm nang trên TopChill.</p></header>
  <section class="sm-sec"><h2>Trang chính</h2><ul class="sm-list"><li><a href="${href('')}">Trang chủ</a></li><li><a href="${href('ghep-ban/')}">Ghép bàn đi bar</a></li>${KTV.length ? `<li><a href="${href('karaoke-ha-noi/')}">Karaoke Hà Nội</a></li>` : ''}<li><a href="${href('blog/')}">Cẩm nang đi bar</a></li><li><a href="${href('su-kien/')}">Sự kiện &amp; lịch DJ</a></li><li><a href="${href('gioi-thieu/')}">Giới thiệu</a></li></ul></section>
  ${byCity.map(x => `<section class="sm-sec"><h2><a href="${href(x.c.path)}">Bar ${esc(x.c.name)}</a> <small>${x.bars.length}</small></h2><ul class="sm-list">${x.bars.map(b => `<li><a href="${href(b.path)}">${esc(b.name)}</a></li>`).join('')}</ul></section>`).join('')}
  ${KTV.length ? `<section class="sm-sec"><h2><a href="${href('karaoke-ha-noi/')}">Karaoke Hà Nội</a> <small>${KTV.length}</small></h2><ul class="sm-list">${KTV.map(k => `<li><a href="${href(k.path)}">${esc(k.name)}</a></li>`).join('')}</ul></section>` : ''}
  <section class="sm-sec"><h2>Theo loại hình</h2><ul class="sm-list">${Object.values(LAND).map(L => `<li><a href="${href(L.path)}">${esc(L.name)}</a></li>`).join('')}</ul></section>
  <section class="sm-sec"><h2>Theo khu vực</h2><ul class="sm-list">${AREAS.map(A => `<li><a href="${href(A.path)}">${esc(A.name)}</a></li>`).join('')}</ul></section>
  <section class="sm-sec"><h2>Cẩm nang</h2><ul class="sm-list">${POSTS.map(p => `<li><a href="${href(p.path)}">${esc(p.title)}</a></li>`).join('')}</ul></section>
</div>`;
  write('so-do-web/index.html', page({ title: 'Sơ đồ web TopChill: tất cả bar, club, karaoke, cẩm nang', desc: 'Danh sách đầy đủ bar, lounge, club theo thành phố, quán karaoke Hà Nội và bài cẩm nang đi bar trên TopChill.', pathRel: 'so-do-web/', ...withPageImg('so-do-web/', 'Sơ đồ web TopChill', [breadcrumbLd(crumbs)]) }, body, { promo: false }));
}
function eventsPage() {
  const crumbs = [['Trang chủ', ''], ['Sự kiện & lịch DJ', 'su-kien/']];
  const byCity = CITIES.map(c => ({ c, evs: EVENTS.filter(e => e.bar.city === c.id) })).filter(x => x.evs.length);
  const body = `
<div class="wrap narrow">${crumbsHtml(crumbs)}
  <header class="post-head">
    <span class="eyebrow">Cập nhật ${fmtDate(TODAY)}</span>
    <h1>Sự kiện bar, club &amp; lịch DJ sắp tới</h1>
    <p class="lead">Lịch sự kiện, đêm nhạc và DJ tại các bar, club trên TopChill. Thông tin được tổng đài xác nhận với quán, sự kiện đã qua tự ẩn. Gọi ${esc(CFG.hotline)} để giữ bàn, không cần cọc.</p>
  </header>
  ${byCity.length ? `<div class="citylinks" style="margin-bottom:18px">${byCity.map(x => `<a href="#tp-${x.c.id}">${esc(x.c.name)} <small>${x.evs.length}</small></a>`).join('')}</div>` + byCity.map(x => `<section id="tp-${x.c.id}" style="margin-top:28px"><h2>Sự kiện ở ${esc(x.c.name)}</h2>${eventList(x.evs)}</section>`).join('')
    : `<div class="prose"><p>TopChill đang cập nhật lịch sự kiện tuần này. Bạn muốn biết tối nay quán nào có DJ hay nhạc sống, gọi <a href="tel:${CFG.hotline.replace(/\s/g, '')}">${esc(CFG.hotline)}</a> để tổng đài tư vấn.</p><p>Xem trước các quán: <a href="${href('club-ha-noi/')}">club Hà Nội</a>, <a href="${href('blog/top-bar-ha-noi/')}">top bar Hà Nội</a>, <a href="${href('bar-sai-gon/')}">bar Sài Gòn</a>.</p></div>`}
  <aside class="ctabox"><b>Chủ bar muốn đăng sự kiện?</b><p>Gửi lịch DJ, đêm nhạc, khuyến mãi theo dịp cho tổng đài ${esc(CFG.hotline)}, TopChill đăng miễn phí.</p><a class="btn btn-gold" href="${href('chu-bar/')}">Dành cho chủ bar</a></aside>
</div>`;
  const ld = [breadcrumbLd(crumbs), ...EVENTS.map(eventLd)];
  write('su-kien/index.html', page({ title: 'Sự kiện bar, club & lịch DJ sắp tới | TopChill', desc: 'Lịch sự kiện, đêm nhạc, DJ tại bar, club Hà Nội, Sài Gòn, Đà Nẵng và các thành phố. Xem lịch và giữ bàn không cần cọc qua TopChill.', pathRel: 'su-kien/', ld, noindex: !EVENTS.length }, body));
  return !EVENTS.length;
}

function bitems(bars, c) {
  return bars.map((b, i) => `<li class="bitem ${b.boost === 'top' ? 'top' : ''}">
    <div class="bitem-ph">${img(barImgs(b), 600, `${b.name} – ${b.type} ở ${b.area}, ${c.name}`, { eager: i === 0, set: 'list' })}<span class="rk">#${i + 1}</span></div>
    <div class="bitem-b">
      <span class="meta">${tcBadge(b)}<span>${esc(b.area)}</span><span>${esc(b.type)}</span></span>
      <h3><a href="${href(b.path)}">${esc(b.name)}</a></h3>
      <p>${esc(b.desc)}</p>
      ${P(b) ? `<div class="chips on-surface"><span class="chip gold">Giảm ${b.deal}% bill</span>${b.gpct ? `<span class="chip neon">⚡ Giờ vàng ${b.gLabel} -${b.gpct}%</span>` : ''}${b.bonus ? `<span class="chip">🎁 ${esc(b.bonus)}</span>` : ''}</div>` : ''}
      <span class="meta"><span>${hoursOk(b) ? 'Giờ mở ' : ''}${hoursTxt(b)}</span><span>${priceTxtS(b)}</span>${b.music ? `<span>${esc(b.music)}</span>` : ''}${b.addr ? `<span>${esc(b.addr)}</span>` : ''}</span>
      <div class="acts"><a class="btn btn-gold" href="${bookHref(b)}">Đặt Bàn Ngay</a><a class="btn btn-ghost" href="${href(b.path)}">Xem chi tiết</a></div>
    </div></li>`).join('');
}

/* Flash sale: top 5 bar của thành phố + đếm ngược giờ vàng thật (theo giờ máy khách). */
const FS_JS = `<script>(function(){var g=${JSON.stringify(PROMO.golden)}.match(/(\\d{1,2}):\\d{2}\\D+(\\d{1,2}):\\d{2}/)||[0,19,21],a=+g[1]*3600,z=+g[2]*3600;function p(v){return(v<10?'0':'')+v}function t(){var d=Math.floor((Date.now()/1000+25200)%86400),s,l,live=0;if(d<a){s=a-d;l='Giờ vàng bắt đầu sau'}else if(d<z){s=z-d;l='Giờ vàng kết thúc sau';live=1}else{s=86400-d+a;l='Giờ vàng tối mai bắt đầu sau'}document.querySelectorAll('[data-fscd]').forEach(function(e){e.querySelector('[data-fslbl]').innerHTML=(live?'<span class="fs-live">ĐANG DIỄN RA</span> ':'')+l;e.querySelector('[data-fsclk]').innerHTML='<i>'+p(Math.floor(s/3600))+'</i><i>'+p(Math.floor(s%3600/60))+'</i><i>'+p(s%60)+'</i>'})}t();setInterval(t,1000)})();</script>`;
function flashBlock(c, bars) {
  const top = bars.slice(0, 5); if (!top.length) return '';
  const cards = top.map((b, i) => `<article class="fs-card"><a class="fs-ph" href="${href(b.path)}">${img(barImgs(b), 640, `${b.name} – ${b.type} ${c.name}`, { ratio: [16, 10], set: 'fs' })}<span class="fs-no">#${i + 1}</span><span class="fs-off">${P(b) && b.deal ? `<small>GIẢM</small>${b.deal + (b.gpct || 0)}%` : `<small>GIẢM ĐẾN</small>${PROMO.max}%`}</span><span class="fs-gv">⚡ Giờ vàng ${esc(PROMO.golden)}</span></a>
  <div class="fs-b"><h3><a href="${href(b.path)}">${esc(b.name)}</a></h3><div class="fs-ad">📍 ${esc([b.addr, b.addr && b.addr.includes(b.area) ? '' : b.area].filter(Boolean).join(', '))}</div>
  <a class="fs-call" href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> GỌI GIỮ ƯU ĐÃI</a><a class="fs-bk" href="${bookHref(b)}">hoặc đặt bàn online</a></div></article>`).join('');
  return `<section class="flash" aria-label="Flash sale bar ${esc(c.name)}"><div class="wrap">
  <div class="fs-head"><span class="fs-bolt" aria-hidden="true">⚡</span><div class="fs-ttl"><h2>FLASH SALE BAR ${esc(c.name.toUpperCase())}</h2><p>Top 5 tối nay · giảm đến <b>${PROMO.max}% bill</b> khi đặt ${esc(PROMO.advance)} hoặc giờ vàng ${esc(PROMO.golden)}</p></div>
  <div class="fs-cd" data-fscd><small><span data-fslbl>Giờ vàng mỗi tối</span></small><div class="fs-clock" data-fsclk><i>${esc(PROMO.golden)}</i></div></div></div>
  <div class="fs-row">${cards}</div>
  <p class="fs-note">Mức giảm tuỳ bar, tổng đài báo cụ thể khi bạn gọi. Không cần cọc, hỗ trợ 24/7.</p>
</div></section>${FS_JS}`;
}
function cityPage(c) {
  const bars = ranked(BARS.filter(b => b.city === c.id));
  const S = c.seo, N = nhanh(c.path, bars, `bar ${c.name}`);
  const title = N.title ? N.title : bars.length ? clip(`Bar ${c.name}: ${bars.length} bar, lounge, club nổi bật, đặt bàn nhanh (${new Date().getFullYear()})`, 65) : `Bar ${c.name}: đặt bàn bar, lounge, club giảm giá`;
  const desc = N.desc || S.description || `Danh sách bar ${c.name} nổi bật: rooftop, lounge, club. Xem giá, giờ mở cửa, giá tham khảo và đặt bàn không cần cọc qua TopChill.`;
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path]];
  const faq = [...(N.faq || []), ...cityFaq(c, bars, (N.faq || []).some(f => /mở khuya|có mở khuya|sau nửa đêm|sau 23h|giờ sáng/.test(f.q)))]; // đã có câu giờ khuya viết tay thì bỏ câu tự sinh
  const lead = esc(S.intro || `Tổng hợp bar, lounge, club ở ${c.name} được khách đặt nhiều nhất trên TopChill.`), dem = bars.length ? dem3112Html(c.id) : '';
  /* Cẩm nang đi bar: 6 bài đang index. Bài trụ cột (PILLAR) đứng đầu, rồi bài countdown-<thành phố> và club-<thành phố> nếu có, rồi bài cùng thành phố mới nhất trước.
     Chưa đủ 6 thì thêm bài chung (không gắn thành phố, không gắn tag thành phố khác), mới nhất trước. */
  const tagCity = (p, x) => p.tags.some(t => slugify(t) === slugify(x.name));
  const related = [postBySlug(PILLAR[c.id]), postBySlug('countdown-' + slugify(c.name)), postBySlug('club-' + slugify(c.name)),
    ...POSTS.filter(p => p.city === c.id || tagCity(p, c)),
    ...POSTS.filter(p => !p.city && !CITIES.some(x => x.id !== c.id && tagCity(p, x)))]
    .filter((p, i, a) => postIndexed(p) && a.indexOf(p) === i).slice(0, postBySlug('countdown-' + slugify(c.name)) ? 7 : 6);
  const list = bitems(bars, c);
  const H = hubImages(c.path, bars);
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <section class="phero">${heroImg(H, cityImgs(c), `Bar ${c.name} về đêm`)}
    <div class="phero-in">
      <span class="eyebrow">${fmt(c.n)} bar · cập nhật ${fmtDate(TODAY)}</span>
      ${c.id === 'hn' && KTV.length ? `<div class="kv-switch"><a class="on bar" href="${href(c.path)}" aria-current="page">🍸 Đi Bar</a><a href="${href('karaoke-ha-noi/')}">🎤 Hát Karaoke</a></div>` : ''}
      <h1>Bar ${esc(c.name)}</h1>
      ${N.tick || `<p class="lead">${lead}</p>`}
      <div class="hero-cta"><a class="btn btn-gold btn-lg" href="${href('kham-pha/')}?tp=${c.id}">Đặt Bàn Ngay</a></div>
    </div>
  </section>
</div>
${flashBlock(c, bars)}
${N.chon ? N.chon(lead) : ''}
<section class="sec"><div class="wrap">
  <h2>${bars.length || ''} bar ${esc(c.name)} nổi bật</h2>
  <p class="lead-p" style="margin-bottom:18px">Bar đối tác có ưu đãi khi đặt qua TopChill được xếp trước. Các bar còn lại đặt bàn qua tổng đài, thông tin tổng hợp từ nguồn công khai và có thể thay đổi.</p>
  ${bars.length ? `<ol class="blist">${list}</ol>` : `<p class="muted">TopChill đang cập nhật danh sách bar tại ${esc(c.name)}. Gọi ${esc(CFG.hotline)} để được tư vấn chỗ đi tối nay.</p>`}
</div></section>
${S.areas ? `<section class="sec"><div class="wrap narrow">
  <h2>Khu vực đi bar nổi tiếng ở ${esc(c.name)}</h2>
  <div class="prose">${S.areas.map(a => `<h3>${esc(a[0])}</h3><p>${esc(a[1])}</p>`).join('')}</div>
</div></section>` : ''}
${S.tips ? `<section class="sec"><div class="wrap narrow">
  <h2>Kinh nghiệm đi bar ${esc(c.name)}</h2>
  <div class="prose"><ul>${S.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>
</div></section>` : ''}
${bars.length ? hubGallery(H, `Ảnh không gian bar ${c.name}`) : ''}
${faq.length ? `<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp về bar ${esc(c.name)}</h2>${faqHtml(faq)}</div></section>` : ''}
${related.length ? `<section class="sec"><div class="wrap"><h2>Cẩm nang đi bar</h2><div class="cards">${related.map(postCard).join('')}</div></div></section>` : ''}
${dem ? `<section class="sec"><div class="wrap"><h2>Chuẩn bị cho đêm 31/12</h2><div class="citylinks">${dem}</div></div></section>` : ''}
${AREAS.filter(x => x.city === c.id).length ? `<section class="sec"><div class="wrap"><h2>Bar ${esc(c.name)} theo khu vực</h2><div class="citylinks">${AREAS.filter(x => x.city === c.id).map(x => `<a href="${href(x.path)}">Bar ${esc(x.name)} <small>${x.bars.length}</small></a>`).join('')}</div></div></section>` : ''}
${EVENTS.some(e => e.bar.city === c.id) ? `<section class="sec"><div class="wrap narrow"><h2>Sự kiện sắp tới ở ${esc(c.name)}</h2>${eventList(EVENTS.filter(e => e.bar.city === c.id).slice(0, 6))}<p><a href="${href('su-kien/')}">Xem tất cả sự kiện →</a></p></div></section>` : ''}
${NEEDS.some(x => x.city === c.id) ? `<section class="sec"><div class="wrap"><h2>Tìm bar ${esc(c.name)} theo nhu cầu</h2><div class="citylinks">${NEEDS.filter(x => x.city === c.id).map(x => `<a href="${href(x.path)}">${esc(x.name)}</a>`).join('')}</div></div></section>` : ''}
${Object.values(LAND).filter(x => x.city === c.id).length ? `<section class="sec"><div class="wrap"><h2>Tìm bar ${esc(c.name)} theo loại hình</h2><div class="citylinks">${Object.values(LAND).filter(x => x.city === c.id).map(x => `<a href="${href(x.path)}">${esc(x.name)} <small>${x.bars.length}</small></a>`).join('')}</div></div></section>` : ''}
<section class="sec"><div class="wrap"><h2>Bar ở thành phố khác</h2><div class="citylinks">${CITIES.filter(x => x.id !== c.id && BARS.some(b => b.city === x.id)).map(x => `<a href="${href(x.path)}">Bar ${esc(x.name)}</a>`).join('')}</div></div></section>`;
  const ld = [
    breadcrumbLd(crumbs),
    bars.length ? { '@context': 'https://schema.org', '@type': 'ItemList', name: `Top bar ${c.name}`, itemListElement: bars.map((b, i) => ({ '@type': 'ListItem', position: i + 1, url: url(b.path), name: b.name })) } : null,
    faqLd(faq),
    bars.length ? hubPageLd(c.path, title, H) : null,
  ];
  write(c.path + 'index.html', page({ title, desc, pathRel: c.path, image: (bars.length && H.og) || cityImgs(c)[0], ld, active: c.path, noindex: !bars.length }, body, { mcta: bars.length ? mctaBar('Đặt Bàn Ngay', href('') + '#tp-' + c.id) : '' }));
  return { path: c.path, noindex: !bars.length };
}

/* ---------- 7. Trang bar ---------- */
const GIU_TITLE = new Set(['barlab', 'oasis-bar', 'knight-beer-club', 'the-diners-club', 'the-s-hookah', 'kaizen-club', 'the-grand-anan-hotel-nightclub', 'nep-bar', 'ocean-bar-va-lounge', 'hop-sky-bar']);
/* Trang quán đã ngừng hoạt động hoặc tạm ngừng nhận đặt bàn (BAR_STATUS): giữ URL và ảnh, không có nút, form, ưu đãi, giờ mở cửa, giá.
   Title/meta viết tay của quán (bar-title-meta.json) tạm không dùng, có lại khi bỏ "status". */
const KHONG_GOI_Y = new Set([...GIU_TITLE, 'heyla-cocktail-bar', 'habana-colorful-beach-bar', 'pavo-cuisine-va-mixology']); // chưa chắc còn mở (rà 23/12/2026)
function offBarPage(b) {
  const c = cityOf(b.city), st = BAR_STATUS[b.status], type = b.type.toLowerCase(), closed = b.status === 'closed', renamed = b.status === 'renamed';
  const h1 = h1Name(b, c), full = b.name.includes(c.name) ? b.name : `${b.name} ${c.name}`;
  const title = [`${full}: ${st.title}, quán đang mở gần đó`, `${full}: ${st.title}`].find(x => x.length <= 65) || clip(`${b.name}: ${st.title}`, 65);
  const desc = clip(`${b.name}, ${type} ở ${b.area}, ${c.name}, ${closed ? 'đã ngừng hoạt động' : renamed ? 'đã đổi tên, TopChill ngừng nhận đặt bàn' : 'đang tạm ngừng nhận đặt bàn'}. ${renamed ? 'Xem ảnh quán và quán khác gần đó.' : 'Xem ảnh quán và các quán khác đang mở cùng khu vực.'}`, 160);
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path], [b.name, b.path]];
  // Gợi ý: cùng khu vực trước (cùng loại hình lên đầu), thiếu thì thêm quán cùng thành phố. Bỏ quán chưa xác minh còn mở.
  const pool = ranked(BARS.filter(x => x.city === b.city && !x.verify && !KHONG_GOI_Y.has(x.slug)));
  const same = pool.filter(x => x.area === b.area), near = [...same.filter(x => x.type === b.type), ...same.filter(x => x.type !== b.type)].slice(0, 6);
  const more = near.length >= 3 ? [] : pool.filter(x => !near.includes(x)).slice(0, 3 - near.length);
  const nearH2 = near.length && !more.length ? `Quán đang mở ở ${b.area}, ${c.name}` : `Quán đang mở ở ${c.name}`;
  const line = closed ? `${b.name} đã ngừng hoạt động. TopChill không còn nhận đặt bàn tại quán này.`
    : renamed ? `Địa điểm này không còn mang tên ${b.name}. TopChill đã ngừng nhận đặt bàn tại đây.`
    : `TopChill đang tạm ngừng nhận đặt bàn tại ${b.name}. Trang này sẽ cập nhật khi TopChill nhận đặt bàn trở lại.`;
  const faq = [{ q: closed ? `${b.name} còn mở cửa không?` : `${b.name} có đang nhận đặt bàn không?`, a: `${line} Quán khác đang mở ở ${more.length ? '' : b.area + ', '}${c.name}: ${[...near, ...more].slice(0, 3).map(x => x.name).join(', ')}.`.replace(/\.\.$/, '.') }];
  const main = mainImg(b), ord = mainFirst(b, main), capB = `${b.name} – ${b.type} ở ${b.area}, ${c.name}`;
  const hero = imageSeo(b, ord.length ? ord[0] : 0, capB);
  const links = AREAS.filter(A => A.city === b.city && new RegExp(A.pat, 'i').test(`${b.area} ${b.addr}`));
  const body = `
<div class="wrap${(b.images || []).length ? ' bhead' : ''}">${crumbsHtml(crumbs)}
  <section class="phero">${img(main ? [main.src, ...barImgs(b).filter(x => x !== main.src)] : barImgs(b), 1400, hero.alt, { eager: true, title: hero.title, set: (b.images || []).length ? 'bar' : 'hero' })}
    <div class="phero-in">
      <span class="eyebrow">${esc(b.type)} · ${esc(b.area)}, ${esc(c.name)}</span>
      <h1>${esc(h1)}</h1>
      <p class="bar-off"><b>${esc(st.label)}</b></p>
      <p class="lead">${esc(line)}</p>
      <div class="hero-cta"><a class="btn btn-ghost" href="#quan-gan-do">Xem quán đang mở gần đó</a></div>
    </div>
  </section>
  ${galleryHtml(ord.map(i => b.images[i]), j => imageSeo(b, ord[j], `${b.name} ${c.name} ảnh ${ord[j] + 1}`), b.name, true)}
</div>
<section class="sec" id="quan-gan-do"><div class="wrap"><h2>${esc(nearH2)}</h2><div class="cards">${[...near, ...more].map(barCardSmall).join('')}</div>
  <p style="margin-top:16px">${links.map(A => `<a class="btn btn-ghost" href="${href(A.path)}">Bar ${esc(A.name)}</a> `).join('')}<a class="btn btn-ghost" href="${href(c.path)}">Xem tất cả bar ${esc(c.name)}</a></p></div></section>
<section class="sec"><div class="wrap narrow"><h2>Giới thiệu ${esc(b.name)}</h2>
  <div class="prose">${closed ? '<p class="muted">Thông tin TopChill ghi lại khi quán còn hoạt động:</p>' : renamed ? `<p class="muted">Thông tin TopChill ghi lại khi quán còn mang tên ${esc(b.name)}:</p>` : ''}<p>${esc(b.desc)}</p></div>
  <h2 style="margin-top:28px">Câu hỏi thường gặp về ${esc(b.name)}</h2>${faqHtml(faq)}</div></section>`;
  const crops = main && ANH_LON.has(b.path) ? ratioCrops(main.src) : [];
  const ldImgs = (main ? mainLdImages(b, main, crops, capB) : (b.imageSeo || []).map((m, i) => ldImage(b.images[i], m, capB))).filter(x => !/unsplash/i.test(x.creditText || ''));
  HUB_IMGS.set(b.path, [...crops.map(x => ({ src: x.src, alt: main.alt, title: main.title, caption: main.caption })), ...(b.imageSeo || [])]);
  const biz = { '@context': 'https://schema.org', '@type': 'BarOrPub', '@id': url(b.path) + '#place', name: b.name, url: url(b.path), description: `${b.name}: ${st.title}.`, ...(ldImgs.length ? { image: ldImgs } : {}), address: placeAddr(b.ward, b.area, c.name) };
  const ld = [breadcrumbLd(crumbs), main ? mainPageLd(b.path, full, main, capB, url(b.path) + '#place') : null, biz, faqLd(faq)];
  LM_SIG.set(b.path, lmSig('bar-off', b)); LM_VKEY.set(b.path, 'bar:' + b.id);
  write(b.path + 'index.html', page({ title, desc, pathRel: b.path, image: crops.length ? crops[0].src : main ? main.src : barImgs(b)[0], ld, active: c.path, cta: 'Tìm quán khác' }, body, { promo: false, callBar: false }));
}
function barPage(b) {
  const c = cityOf(b.city), p = P(b), hk = hoursOk(b), pk = b.priceKnown !== false;
  const ov = BAR_SEO[b.slug] || null;
  const title0 = ov && ov.title ? ov.title : clip(p ? `${b.name} ${c.name}: giá, menu, đặt bàn giảm ${b.deal}%` : (`${b.name} ${c.name}: giá, địa chỉ, giờ mở cửa, đặt bàn`.length <= 65 ? `${b.name} ${c.name}: giá, địa chỉ, giờ mở cửa, đặt bàn` : `${b.name} ${c.name}: giá, địa chỉ, đặt bàn`), 65);
  // Quán chưa xác nhận giờ: không hứa "giờ mở cửa" ở title. Quán nghi đóng cửa hoặc đang chờ xác nhận giữ nguyên.
  const title = hk || GIU_TITLE.has(b.slug) ? title0 : title0.replace(/, giờ mở cửa(?=,)/, '');
  // Mô tả ngắn hơn 120 ký tự: thêm dòng nhạc của quán và phần có trên trang, không đổi câu ưu đãi.
  const moTa = x => (`${b.name}, ${b.type.toLowerCase()} ở ${b.area}, ${c.name}.${hk ? ` Mở ${hoursFull(b)}.` : ''}${pk ? ` ${b.price[0]}k–${b.price[1]}k/người.` : ''}${x} ${p ? `Đặt qua TopChill giảm ${b.deal}%${b.gpct ? `, giờ vàng giảm thêm ${b.gpct}%` : ''}${b.bonus ? ', ' + b.bonus.toLowerCase() : ''}.` : `${b.desc} Đặt bàn nhanh qua tổng đài TopChill.`}`);
  const them = ov && ov.desc || GIU_TITLE.has(b.slug) ? [''] : ['', b.music && b.music.length <= 60 ? ` Nhạc: ${b.music.replace(/\.$/, '')}.` : '', ' Xem ảnh không gian và mức chi tham khảo.', ' Xem ảnh không gian.'];
  const du = [them[0], (them[1] || '') + (them[2] || ''), them[1] || '', them[2] || '', them[3] || ''].find((x, i) => i ? x && moTa(x).length >= 110 && moTa(x).length <= 160 : moTa(x).length >= 120) ?? '';
  const desc = ov && ov.desc ? ov.desc : clip(moTa(du), 160);
  const crumbs = [['Trang chủ', ''], [`Bar ${c.name}`, c.path], [b.name, b.path]];
  const menu = [];
  const where = [b.addr || b.ward, b.addr && b.addr.includes(b.area) ? '' : b.area, b.area && b.area.includes(c.name) ? '' : c.name].filter(Boolean).join(', ');
  const faq = [];
  if (hk) faq.push({ q: `${b.name} mở cửa mấy giờ?`, a: `${b.name} mở cửa từ ${b.hours}${b.facts?.openDays ? ` (${b.facts.openDays})` : ''}.${b.gpct ? ` Giờ vàng ${b.gLabel} được giảm thêm ${b.gpct}% khi đặt bàn qua TopChill.` : ''} Giờ có thể thay đổi vào dịp lễ, nên gọi ${CFG.hotline} để xác nhận.` });
  // Quán chưa có trường hoursKnown: bỏ giờ mở cửa nhưng giữ nguyên câu giờ vàng đang có (không bỏ chữ khuyến mãi).
  else if (b.hoursKnown === undefined && b.gpct) faq.push({ q: `${b.name} mở cửa mấy giờ?`, a: `Giờ mở cửa của ${b.name} chưa được xác minh, nên gọi ${CFG.hotline} để xác nhận trước khi đi. Giờ vàng ${b.gLabel} được giảm thêm ${b.gpct}% khi đặt bàn qua TopChill.` });
  if (pk || menu.length) faq.push({ q: `Đi ${b.name} hết bao nhiêu tiền?`, a: `${pk ? `Mức chi tham khảo ${fmt(b.price[0] * 1000)}đ–${fmt(b.price[1] * 1000)}đ mỗi người.` : ''} ${menu.length ? `Đồ uống nổi bật: ${menu.map(m => `${m[0]} ${fmt(m[1])}.000đ`).join(', ')}.` : ''}${p ? ` Đặt qua TopChill được giảm ${b.deal}% tổng bill.` : ''}`.trim() });
  if (b.dress || b.music) faq.push({ q: `${b.name} có dress code không?`, a: `${b.dress ? `Dress code: ${b.dress}.` : 'Nên mặc lịch sự, smart casual.'}${b.music ? ` Nhạc: ${b.music}.` : ''}` });
  faq.push({ q: `${b.name} ở đâu?`, a: HIDE_ADDR ? `${b.name} nằm ở khu vực ${where}. Gọi ${CFG.hotline} hoặc nhắn Zalo để nhận địa chỉ chính xác và giữ bàn.` : `${b.name} nằm tại ${where}.` });
  const mapUrl = HIDE_ADDR ? '' : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([b.name, b.addr, b.area, c.name].filter(Boolean).join(', '));
  const story = barStory(b, { esc, fmt, land: LAND[b.city + '|' + b.type], areas: areasOf(b), c, href, hotline: CFG.hotline, bars: ranked(BARS.filter(x => !NOINDEX_FOLLOW.has(x.path))), P, pk, hk, mapUrl, hoursFull: hoursFull(b) });
  faq.push(...story.extraFaq);
  if (b.guide?.faq) {   // guide đã có câu "<tên quán> ở đâu?" thì bỏ câu tự sinh trùng
    const co = new Set(b.guide.faq.map(x => x.q)), i = faq.findIndex(x => co.has(x.q));
    if (i >= 0) faq.splice(i, 1);
    faq.unshift(...b.guide.faq);
  }
  const others = ranked(BARS.filter(x => x.city === b.city && x.id !== b.id)).slice(0, 3);
  // Quán có mặt trong bài countdown của thành phố: bài đó đứng đầu.
  const cdBar = countdownOf(c);
  const morePosts = (cdBar && cdBar.bars.includes(b.slug) ? [cdBar] : []).concat(POSTS.filter(x => x.bars.includes(b.slug) || x.city === b.city), POSTS).filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 3);
  const offers = p ? `<h2>Ưu đãi khi đặt qua TopChill</h2>
    <div class="perkbox">
      <div class="perk"><b class="v">-${b.deal}%</b><div><b>Giảm thẳng vào bill</b><small>Quét mã QR tại quầy khi thanh toán.</small></div></div>
      ${b.gpct ? `<div class="perk n"><b class="v">-${b.gpct}%</b><div><b>Giờ vàng ${b.gLabel}</b><small>Đến trong khung này, giảm thêm, cộng dồn.</small></div></div>` : ''}
      ${b.bonus ? `<div class="perk"><b class="v">🎁</b><div><b>${esc(b.bonus)}</b><small>${esc(b.bonusNote || 'Tặng tại bàn theo điều kiện của bar.')}${b.promoUntil ? ' · Hạn đến ' + fmtDate(b.promoUntil) : ''}</small></div></div>` : ''}
      <div class="perk"><b class="v">-10%</b><div><b>Giảm thêm theo hạng thành viên</b><small>Silver 5%, Vàng 8%, Platinum 10% bill. Newbie: hỗ trợ 24/7, không cần cọc.</small></div></div>
    </div>` : `<h2>Đặt bàn qua TopChill</h2>
    <div class="perkbox"><div class="perk"><b class="v">📞</b><div><b>Tổng đài giữ bàn giúp bạn</b><small>Giảm đến ${PROMO.max}% bill khi đặt ${esc(PROMO.advance)} hoặc đến giờ vàng ${esc(PROMO.golden)}, mức giảm tuỳ bar. Gọi <a href="tel:${TELN}">${esc(CFG.hotline)}</a> để tổng đài báo ưu đãi và giữ bàn.</small></div></div></div>`;
  // Ảnh chính = ảnh sạch đầu tiên (hero, ảnh đầu gallery, og:image, primaryImageOfPage, phần tử đầu JSON-LD image). Quán không có ảnh sạch giữ thứ tự data.
  const main = mainImg(b), ord = mainFirst(b, main), capB = `${b.name} – ${b.type} ở ${b.area}, ${c.name}`;
  const heroImageMeta = imageSeo(b, ord.length ? ord[0] : 0, capB);
  const nut = `<div class="hero-cta"><a class="btn btn-gold btn-lg" href="${bookHref(b)}">Đặt Bàn Ngay</a></div>`;
  const body = `
<div class="wrap${(b.images || []).length ? ' bhead' : ''}">${crumbsHtml(crumbs)}
  <section class="phero">${img(main ? [main.src, ...barImgs(b).filter(x => x !== main.src)] : barImgs(b), 1400, heroImageMeta.alt, { eager: true, title: heroImageMeta.title, set: (b.images || []).length ? 'bar' : 'hero' })}
    <div class="phero-in">
      <span class="eyebrow">${esc(b.type)} · ${esc(b.area)}, ${esc(c.name)}${b.boost === 'top' ? ' · Top ' + esc(c.name) : ''}</span>
      <h1>${ov && ov.h1 ? h1Tay(ov.h1) : esc(h1Name(b, c))}</h1>${moHtml(ov && ov.mo, nut)}
      <p class="lead">${b.tc ? `<a class="tcsc" href="#diem-topchill"><b>${b.tc.s.toFixed(1)}</b>Điểm TopChill</a> · ` : ''}${b.rating ? `<span class="rate">★ ${b.rating.toFixed(1)}</span> · ${fmt(b.reviews)} đánh giá · ` : ''}${esc(b.music || b.type)}</p>
      ${p ? `<div class="chips"><span class="chip gold">Giảm ${b.deal}% bill</span>${b.gpct ? `<span class="chip neon">⚡ Giờ vàng ${b.gLabel} -${b.gpct}%</span>` : ''}${b.bonus ? `<span class="chip">🎁 ${esc(b.bonus)}</span>` : ''}</div>` : ''}
      ${C3('Gọi, nhắn Zalo hoặc Telegram để giữ bàn')}${ov && ov.mo ? '' : nut}${MEMBER_BN()}
      ${b.stockImage ? `<span class="muted" style="font-size:12px;color:#cfc6dd">${esc(b.stockImage.notice)}</span>` : ''}
    </div>
  </section>
  ${galleryHtml(ord.map(i => b.images[i]), j => imageSeo(b, ord[j], `${b.name} ${c.name} ảnh ${ord[j] + 1}`), b.name, true)}
</div>
<section class="sec"><div class="wrap grid2">
  <div>
    <h2>Giới thiệu ${esc(b.name)}</h2>
    <div class="prose"><p>${esc(ov && ov.descReplace ? b.desc.replace(ov.descReplace[0], ov.descReplace[1]) : b.desc)}</p>${ov && ov.afterDesc ? `<p>${esc(ov.afterDesc)}</p>` : ''}</div>
    ${quickFacts(b, c)}
    ${tcBlock(b)}
    <h2 style="margin-top:28px">Thông tin cần biết</h2>
    <table class="info"><tbody>
      <tr><th scope="row">${HIDE_ADDR ? 'Khu vực' : 'Địa chỉ'}</th><td>${esc(where)}${HIDE_ADDR ? ADDR_ASK : ''}</td></tr>
      <tr><th scope="row">Giờ mở cửa</th><td>${esc(hoursTxt(b))}${hk && b.facts?.openDays ? ` (${esc(b.facts.openDays)})` : ''}</td></tr>
      ${b.gpct ? `<tr><th scope="row">Giờ vàng</th><td>${b.gLabel}, giảm thêm ${b.gpct}%</td></tr>` : ''}
      <tr><th scope="row">Mức chi</th><td>${pk ? `${fmt(b.price[0] * 1000)}đ – ${fmt(b.price[1] * 1000)}đ / người${b.priceEst ? ' <small>(tham khảo)</small>' : ''}` : 'Gọi để giữ bàn'}<br><small><a href="tel:${TELN}"><i class="ic ic-call" aria-hidden="true"></i> Gọi để giữ bàn</a></small></td></tr>
      ${b.music ? `<tr><th scope="row">Nhạc</th><td>${esc(b.music)}</td></tr>` : ''}
      ${b.dress ? `<tr><th scope="row">Dress code</th><td>${esc(b.dress)}</td></tr>` : ''}
    </tbody></table>
    ${b.stockImage ? `<p class="muted" style="font-size:12px;margin-top:8px">${esc(b.stockImage.notice)} · <a href="${esc(b.stockImage.source)}" target="_blank" rel="nofollow noopener">${esc(b.stockImage.credit)}</a>.</p>` : ''}
    ${story.html}
    ${EVENTS.some(e => e.bar === b) ? `<h2 style="margin-top:28px">Sự kiện sắp tới tại ${esc(b.name)}</h2>${eventList(EVENTS.filter(e => e.bar === b))}` : ''}
  </div>
  <div class="side-sticky">
    ${offers}
    <div class="sidebox"><b>Cần giữ bàn gấp?</b><p>Gọi <a href="tel:${CFG.hotline.replace(/\s/g, '')}">${esc(CFG.hotline)}</a> hoặc để lại số, tổng đài gọi lại trong vài phút.</p><a class="btn btn-gold" href="${bookHref(b)}">Đặt Bàn Ngay</a></div>
  </div>
</div></section>
<section class="sec"><div class="wrap narrow"><h2>Câu hỏi thường gặp về ${esc(b.name)}</h2>${faqHtml(faq)}</div></section>
${others.length ? `<section class="sec"><div class="wrap"><h2>Bar khác ở ${esc(c.name)}</h2><div class="cards">${others.map(barCardSmall).join('')}</div><p style="margin-top:16px"><a class="btn btn-ghost" href="${href(c.path)}">Xem tất cả bar ${esc(c.name)}</a></p></div></section>` : ''}
${morePosts.length ? `<section class="sec"><div class="wrap"><h2>Cẩm nang đi bar</h2><div class="cards">${morePosts.map(postCard).join('')}</div></div></section>` : ''}`;
  const barCrops = main && ANH_LON.has(b.path) ? ratioCrops(main.src) : [];
  const bizImages = main ? mainLdImages(b, main, barCrops, capB) : (b.imageSeo || []).map((m, i) => ldImage(b.images[i], m, capB));
  HUB_IMGS.set(b.path, [...barCrops.map(x => ({ src: x.src, alt: main.alt, title: main.title, caption: main.caption })), ...(b.imageSeo || [])]);
  /* Không ghi hotline TopChill vào telephone của quán (số đó thuộc Organization); đặt bàn qua TopChill ghi bằng ReserveAction. */
  const bizReal = GIU_TITLE.has(b.slug) ? bizImages : bizImages.filter(x => !/unsplash/i.test(x.creditText || ''));   // ảnh minh hoạ không khai là ảnh của quán
  const biz = { '@context': 'https://schema.org', '@type': 'BarOrPub', '@id': url(b.path) + '#place', name: b.name, url: url(b.path), image: bizReal.length ? bizReal : bizImages.length ? bizImages : UNS(barImgs(b)[0], 1200),
    address: placeAddr(b.ward, b.area, c.name),
    potentialAction: { '@type': 'ReserveAction', target: { '@type': 'EntryPoint', urlTemplate: SITE + bookHref(b), inLanguage: 'vi-VN' }, provider: { '@id': SITE + '/#org' } } };
  // Giờ mở cửa chỉ khi đã xác minh (hoursKnown === true), không đưa giờ ước tính vào schema.
  if (b.hoursKnown === true) biz.openingHours = b.guide?.ld || b.facts?.ld || `Mo-Su ${b.hours.replace(/\s/g, '').replace('–', '-')}`;
  if (pk && !(b.priceEst && b.guide)) biz.priceRange = `${fmt(b.price[0] * 1000)}đ–${fmt(b.price[1] * 1000)}đ`;
  { const f = b.facts || {};
    if (f.capacity) biz.maximumAttendeeCapacity = f.capacity;
    const am = [f.vip && 'Khu VIP', f.privateRoom === true && 'Phòng riêng'].filter(Boolean);
    if (am.length) biz.amenityFeature = am.map(n => ({ '@type': 'LocationFeatureSpecification', name: n, value: true }));  }
  const ld = [breadcrumbLd(crumbs), main ? mainPageLd(b.path, `${b.name} ${c.name}`, main, capB, url(b.path) + '#place') : null, biz, faqLd(faq), ...EVENTS.filter(e => e.bar === b).map(eventLd), ORG_MIN];
  { const ev = EVENTS.filter(e => e.bar === b).map(({ bar, ...e }) => e);
    // Trang có title/meta viết tay: đưa phần ghi đè vào mã băm để lastmod đổi khi sửa; trang khác giữ mã băm như cũ.
    LM_SIG.set(b.path, lmSig('bar', b, ov ? [ev, ov] : ev)); }
  LM_VKEY.set(b.path, 'bar:' + b.id);
  write(b.path + 'index.html', page({ title, desc, pathRel: b.path, image: barCrops.length ? barCrops[0].src : main ? main.src : barImgs(b)[0], ld, active: c.path }, body, { mcta: mctaBar('Đặt Bàn Ngay', bookHref(b)) }));
}

/* ---------- 8. Blog ---------- */
/* Ảnh của bài cho JSON-LD BlogPosting: ảnh bìa (caption = coverAlt) rồi ảnh trong thân bài theo thứ tự (caption = alt), bỏ trùng theo URL.
   Dùng lại ldImage như trang quán; ảnh trong content/ có width/height thật, ảnh ngoài (Unsplash) không đọc được kích thước nên không có hai trường này. */
const postLdImages = p => { const seen = new Set();
  return [{ src: p.cover, alt: p.coverAlt }, ...(p.imgs || [])].filter(m => { const u = absImg(m.src); if (seen.has(u)) return false; seen.add(u); return true; })
    .map(m => { const s = SRC_META.get(relImg(m.src)) || {}; const o = ldImage(m.src, { caption: m.alt || undefined, credit: s.credit, source: s.source, illus: isIllus(s) }, p.title); return { '@type': 'ImageObject', url: o.contentUrl, ...o }; }); };
/* og:image bài không có bản cắt: ảnh sạch đầu tiên trong bài (ảnh bìa trước), không có thì ảnh bìa như cũ. */
const postMainImg = p => ([{ src: p.cover }, ...(p.imgs || [])].find(m => { const s = SRC_META.get(relImg(m.src)) || {}; return cleanImg(m.src, { credit: s.credit, illus: isIllus(s) }) && imgDim(m.src); }) || {}).src;
/* Bài trong src/seo/anh-lon.txt: 3 bản cắt 16:9, 4:3, 1:1 của ảnh bìa (ảnh tự host) đứng đầu JSON-LD image, og:image dùng bản 16:9. */
/* Ảnh bìa nằm trong sitemap-anh-bo.txt (ảnh nguồn 9Life) hoặc hẹp hơn 1200px thì không cắt: lấy ảnh đầu tiên đạt chuẩn trong bài, chưa bài nào khác dùng. */
const POST_CROPS = new Map(), POST_CROP_USED = new Set();
const cropOk = src => !!src && /^\/?img\/(bars|ktv)\//.test(String(src).replace(BASE, '')) && !SITEMAP_IMG_SKIP.has('/' + String(src).replace(BASE, '').replace(/^\/+/, '')) && (d => !!d && d[0] >= 1200)(imgDim(src));
const postCrops = p => {
  if (!ANH_LON.has(p.path)) return [];
  if (!POST_CROPS.has(p.path)) {
    // Chỉ cắt ảnh thật sự hiện trong bài (ảnh bìa, ảnh thân bài); không có ảnh sạch thì không cắt.
    const m = [{ src: p.cover, alt: p.coverAlt }, ...(p.imgs || [])].find(x => cropOk(x.src) && !POST_CROP_USED.has(x.src));
    if (m) POST_CROP_USED.add(m.src);
    POST_CROPS.set(p.path, m ? ratioCrops(m.src).map(c => ({ ...c, alt: m.alt, meta: SRC_META.get(relImg(m.src)) || {} })) : []);
  }
  return POST_CROPS.get(p.path);
};
/* Mỗi từ khoá một trang trụ: từ khoá "[Loại] [Thành phố]" thuộc về trang danh mục, bài blog chỉ hỗ trợ.
   Mọi bài có một dòng ngay đầu thân bài dẫn về trang trụ: trang loại hình cùng tên (nếu đang index), rồi trang thành phố.
   Bài chung, không gắn thành phố: dẫn về ba thành phố lớn nhất. POST_HUB: bài có slug khác trang trụ của nó. */
const POST_HUB = { 'top-bar-ha-noi': 'bar-ha-noi/', 'rooftop-bar-sai-gon-view-dep': 'rooftop-bar-sai-gon/', 'jazz-bar': 'jazz-bar-sai-gon/' };
const HUBS = new Map([
  ...CITIES.map(c => [c.path, { name: 'Bar ' + c.name, n: BARS.filter(b => b.city === c.id).length }]),
  ...Object.values(LAND).map(L => [L.path, { name: L.name, n: L.bars.length }]),
  ...AREAS.map(A => [A.path, { name: A.name, n: A.bars.length }]),
  ...(KTV.length ? [['karaoke-ha-noi/', { name: 'Karaoke Hà Nội', n: KTV.length }]] : []),
].filter(([k, h]) => h.n && !NOINDEX_FOLLOW.has(k)));
const postHubs = p => {
  const ktv = /^karaoke-/.test(p.slug), c = p.city && cityOf(p.city);
  const own = [POST_HUB[p.slug] || p.slug + '/', ktv ? 'karaoke-ha-noi/' : c ? c.path : ''];
  const hit = [...new Set(own)].filter(k => HUBS.has(k));
  return hit.length ? hit : ['hn', 'sg', 'dn'].map(id => cityOf(id).path).filter(k => HUBS.has(k));
};
const postHubLine = p => { const hs = postHubs(p); return hs.length ? `<p class="hubline">Danh sách đầy đủ: ${hs.map(k => `<a href="${href(k)}">${esc(HUBS.get(k).name)}</a> (${HUBS.get(k).n} quán)`).join(' · ')}</p>` : ''; };
function postPage(p, idx) {
  const crumbs = [['Trang chủ', ''], ['Cẩm nang', 'blog/'], [p.title, p.path]];
  const barsIn = p.bars.map(s => BARS.find(b => b.slug === s)).filter(Boolean);
  // Bài gắn một thành phố (trừ karaoke) mà thân bài chưa dẫn về bài countdown của thành phố đó: thêm một hộp riêng, đứng trước mục Hỏi đáp.
  const cdCity = p.city && !/^karaoke-/.test(p.slug) ? cityOf(p.city) : null, cd0 = countdownOf(cdCity);
  const cdPost = cd0 && cd0 !== p && !p.html.includes('/blog/' + cd0.slug) ? cd0 : null;
  const cdBox = cdPost ? `<aside class="cdbox" style="margin:24px 0;padding:14px 16px;border-radius:14px;background:var(--surface);border:1px solid var(--line2)"><b>Đi chơi đêm 31/12 ở ${esc(cdCity.name)}?</b> Xem <a href="${href(cdPost.path)}">${esc(cdPost.title)}</a>.</aside>` : '';
  /* Nút "Đặt Bàn Ngay" trong bài: mở bảng đặt bàn tại chỗ (booksheet.js), bước sau tới đúng quán nếu tiêu đề hộp nêu tên quán hoặc bài chỉ nói một quán, còn lại tới danh sách quán của thành phố. */
  const bookOne = barsIn.length === 1 ? barsIn[0] : null;
  const bookTo = b => b ? `data-booklink="${esc(b.name)}" href="${bookHref(b)}"` : `data-booklink="" href="${/^karaoke-/.test(p.slug) ? href('karaoke-ha-noi/') : href('kham-pha/') + (p.city && cityOf(p.city) ? '?tp=' + cityOf(p.city).id : '')}"`;
  const postBody = p.html.replace(/<aside class="ctabox"><b>([\s\S]*?)<\/b>[\s\S]*?<\/aside>/g, (m, t) => { const b = barsIn.find(x => t.includes(esc(x.name))) || bookOne; return m.replace(`<a class="btn btn-gold" href="${href('')}">`, `<a class="btn btn-gold" ${bookTo(b)}>`); });
  const faqAt = cdBox ? postBody.search(/<h2[^>]*>\s*Câu hỏi thường gặp/) : -1;
  const postHtml = faqAt >= 0 ? postBody.slice(0, faqAt) + cdBox + postBody.slice(faqAt) : postBody + cdBox;
  const related = POSTS.filter(x => x !== p && x !== cdPost).sort((a, b) => (b.tags.filter(t => p.tags.includes(t)).length - a.tags.filter(t => p.tags.includes(t)).length)).slice(0, 3);
  const shareUrl = encodeURIComponent(url(p.path));
  const body = `
<article>
<div class="wrap">${crumbsHtml(crumbs)}
  <header class="post-head narrow">
    <span class="eyebrow">${esc(p.tags[0] || 'Cẩm nang')}</span>
    <h1>${esc(p.title)}</h1>
    <p class="lead">${esc(p.description)}</p>
    <div class="byline"><span>${esc(p.author)}</span><span>Cập nhật <time datetime="${p.updated}">${fmtDate(p.updated)}</time></span><span>${p.minutes} phút đọc</span></div>
  </header>
  <div class="cover">${img([p.cover, POOL.cocktail[0]], 1400, p.coverAlt, { eager: true, ratio: [16, 8], set: 'hero' })}</div>
  <div class="post-grid">
    <div class="prose">${postHubLine(p)}${postHtml}
      <aside class="ctabox"><b>Đặt bàn qua TopChill</b><p>Giảm thẳng vào bill, giờ vàng giảm thêm đến 20%, đặt bàn không cần cọc, hạng thành viên giảm đến 10% bill.</p><a class="btn btn-gold" ${bookTo(bookOne)}>Đặt Bàn Ngay</a></aside>
      ${p.tags.length ? `<div class="tags">${p.tags.map(t => `<a href="${href('blog/')}#${slugify(t)}">#${esc(t)}</a>`).join('')}</div>` : ''}
      <div class="share">Chia sẻ:
        <a class="btn btn-ghost" href="https://www.facebook.com/sharer/sharer.php?u=${shareUrl}" target="_blank" rel="noopener">Facebook</a>
        <a class="btn btn-ghost" href="https://twitter.com/intent/tweet?url=${shareUrl}&text=${encodeURIComponent(p.title)}" target="_blank" rel="noopener">X</a>
      </div>
    </div>
    <aside>${p.toc.length > 2 ? `<nav class="toc" aria-label="Mục lục"><b>Mục lục</b><ol>${p.toc.map(t => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ol></nav>` : ''}</aside>
  </div>
</div>
</article>
${barsIn.length ? `<section class="sec"><div class="wrap"><h2>${esc(p.barsTitle || 'Bar được nhắc trong bài')}</h2><div class="cards">${barsIn.slice(0, 6).map(barCardSmall).join('')}</div></div></section>` : ''}
${related.length ? `<section class="sec"><div class="wrap"><h2>Bài viết liên quan</h2><div class="cards">${related.map(postCard).join('')}</div></div></section>` : ''}`;
  const ld = [
    breadcrumbLd(crumbs),
    { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.description, image: [...postCrops(p).map(x => cropLd(x, { caption: x.alt, credit: x.meta.credit, source: x.meta.source, illus: isIllus(x.meta) }, p.title)), ...postLdImages(p)],
      datePublished: ldDate(p.date), dateModified: ldDate(p.updated), author: { '@type': 'Organization', name: p.author, url: SITE + '/' }, publisher: ORG,
      mainEntityOfPage: url(p.path), keywords: [p.keyword, ...p.tags].filter(Boolean).join(', '), wordCount: p.words, inLanguage: 'vi-VN' },
    faqLd(p.faq.filter(f => f.a)),
  ];
  write(p.path + 'index.html', page({ title: p.seoTitle || p.title, desc: p.description, pathRel: p.path, image: (postCrops(p)[0] || {}).src || postMainImg(p) || p.cover, type: 'article', ld, active: 'blog/', book: bookTo(bookOne) }, body, { mcta: mctaBar('Đặt Bàn Ngay', href('')) }));
}
function blogIndex() {
  const crumbs = [['Trang chủ', ''], ['Cẩm nang', 'blog/']];
  const tags = [...new Set(POSTS.flatMap(p => p.tags))];
  const body = `
<div class="wrap">${crumbsHtml(crumbs)}
  <header class="post-head narrow">
    <span class="eyebrow">Cẩm nang đi bar</span>
    <h1>Cẩm nang đi bar: kinh nghiệm, bảng giá, review bar</h1>
    <p class="lead">Kinh nghiệm đi bar lần đầu, bảng giá đặt bàn, gợi ý bar Hà Nội, Sài Gòn, Đà Nẵng và cách đặt bàn không cần cọc.</p>
  </header>
  ${tags.length ? `<div class="tags" style="margin-bottom:20px">${tags.map(t => `<a id="${slugify(t)}" href="#${slugify(t)}">#${esc(t)}</a>`).join('')}</div>` : ''}
  <div class="cards">${POSTS.length ? POSTS.map(postCard).join('') : '<p class="muted">Bài viết đang được cập nhật với thông tin bar thật. Quay lại sau nhé.</p>'}</div>
</div>
<section class="sec"><div class="wrap"><h2>Tìm bar theo thành phố</h2><div class="citylinks">${CITIES.filter(x => BARS.some(b => b.city === x.id)).map(x => `<a href="${href(x.path)}">Bar ${esc(x.name)}</a>`).join('')}</div></div></section>`;
  const ld = [breadcrumbLd(crumbs), { '@context': 'https://schema.org', '@type': 'Blog', name: 'Cẩm nang đi bar TopChill', url: url('blog/'), publisher: ORG,
    blogPost: POSTS.map(p => ({ '@type': 'BlogPosting', headline: p.title, url: url(p.path), datePublished: ldDate(p.date) })) }];
  write('blog/index.html', page({ title: 'Cẩm nang đi bar: kinh nghiệm, bảng giá, review bar | TopChill', desc: 'Kinh nghiệm đi bar lần đầu, giá đặt bàn bar, top bar Hà Nội, Sài Gòn, Đà Nẵng, kinh nghiệm chọn bar và cách đặt bàn không cần cọc.', pathRel: 'blog/', ...withPageImg('blog/', 'Cẩm nang đi bar TopChill', ld, { type: 'CollectionPage' }), active: 'blog/' }, body));
}

/* ---------- 9b. Giới thiệu ---------- */
function tcBlock(b) {
  if (!b.tc) return '';
  return `<h2 id="diem-topchill" style="margin-top:28px">Điểm TopChill: ${b.tc.s.toFixed(1)}/10</h2>
    <div class="tcb">${TC_CRITERIA.map(k => `<div class="tcb-r"><span>${k.name}</span><i><u style="width:${b.tc[k.k] * 10}%"></u></i><b>${b.tc[k.k].toFixed(1)}</b></div>`).join('')}</div>
    <p class="muted" style="font-size:12px">Điểm biên tập do TopChill chấm theo dữ liệu công khai về quán, không phải đánh giá của khách. <a href="${href('diem-topchill/')}">Cách chấm điểm</a>.</p>`;
}
function tcPage() {
  const crumbs = [['Trang chủ', ''], ['Điểm TopChill', 'diem-topchill/']];
  const scored = BARS.filter(b => b.tc);
  const H = tienIchImages('diem-topchill/');
  const body = `
<div class="wrap narrow">${crumbsHtml(crumbs)}
  <header class="post-head"><span class="eyebrow">Phương pháp</span><h1>Điểm TopChill là gì?</h1>
  <p class="lead">Điểm TopChill là <b>điểm biên tập</b> thang 10 do TopChill chấm cho từng bar, club, lounge, dựa trên dữ liệu công khai về quán. Đây <b>không phải điểm đánh giá của khách</b> và không có "số lượt đánh giá".</p></header>
  <div class="prose">
    <h2>4 tiêu chí chấm điểm</h2>
    <p>Mỗi tiêu chí chấm trên thang 10. Điểm TopChill là trung bình cộng của 4 tiêu chí, làm tròn 1 chữ số thập phân.</p>
    <ul>${TC_CRITERIA.map(k => `<li><b>${k.name}:</b> ${k.how}</li>`).join('')}</ul>
    <h2>Nguồn dữ liệu</h2>
    <p>Dữ liệu lấy từ thông tin quán tự công bố (website, fanpage), các trang review công khai và ảnh thực tế TopChill thu thập. Quán đang chờ xác minh địa chỉ hoặc nghi đã đóng cửa sẽ <b>không được chấm điểm</b>.</p>
    <h2>Điểm có thay đổi không?</h2>
    <p>Có. Điểm được tính lại mỗi khi thông tin quán cập nhật. Chủ quán thấy thông tin chưa đúng có thể gọi ${esc(CFG.hotline)} để TopChill kiểm tra lại. Quán trả phí hay không <b>không ảnh hưởng</b> đến điểm.</p>
    <p>Hiện có ${scored.length} quán được chấm điểm. Xem danh sách tại <a href="${href('kham-pha/')}">Khám phá bar</a>.</p>
  </div>
</div>
${hubGallery(H, 'Ảnh không gian một số quán đã được chấm điểm')}`;
  const title = 'Điểm TopChill: cách chấm điểm bar, club theo 4 tiêu chí', desc = 'Điểm TopChill là điểm biên tập thang 10 chấm theo không gian, âm nhạc, giá và vị trí của từng bar, club. Không phải đánh giá của khách.';
  const ld = [{ '@context': 'https://schema.org', '@type': 'WebPage', '@id': url('diem-topchill/') + '#webpage', name: title, description: desc, url: url('diem-topchill/'), inLanguage: 'vi-VN', isPartOf: { '@id': SITE + '/#website' }, publisher: { '@id': SITE + '/#org' } }, breadcrumbLd(crumbs), ORG_MIN];
  write('diem-topchill/index.html', page({ title, desc, pathRel: 'diem-topchill/', ...withPageImg('diem-topchill/', title, ld, { into: ld[0], H }) }, body));
}
function aboutPage() {
  const crumbs = [['Trang chủ', ''], ['Giới thiệu', 'gioi-thieu/']];
  const tel = CFG.hotline.replace(/\s/g, '');
  const nCity = CITIES.filter(c => BARS.some(b => b.city === c.id)).length;
  const nImg = BARS.reduce((a, b) => a + ((b.images || []).length), 0);
  const body = `
<div class="wrap narrow">${crumbsHtml(crumbs)}
  <header class="post-head">
    <span class="eyebrow">Về chúng tôi</span>
    <h1>TopChill – đặt bàn bar, club, lounge khắp Việt Nam</h1>
    <p class="lead">TopChill giúp bạn tìm đúng chỗ đi chơi tối nay và giữ bàn chỉ bằng một cuộc gọi. Không cần cọc, không mất phí, có người thật hỗ trợ 24/7.</p>
  </header>
  <div class="prose">
    <p><img src="${href('logo-topchill.jpg')}" alt="Logo TopChill" width="220" height="220" style="position:static;border-radius:24px"></p>
    <h2 id="topchill-la-gi">TopChill là gì?</h2>
    <p>TopChill (topchill.vn) là nền tảng tìm và đặt bàn bar, lounge, club, rooftop, beach club tại Việt Nam. Hiện có <b>${BARS.length} địa điểm</b> ở <b>${nCity} thành phố</b>: Hà Nội, Sài Gòn, Đà Nẵng, Nha Trang, Phú Quốc, Đà Lạt, Hải Phòng, Vũng Tàu, Hạ Long, Cần Thơ, Huế và Bình Dương, kèm hơn ${Math.floor(nImg / 100) * 100} ảnh thực tế.</p>
    <h2 id="dat-ban-the-nao">Đặt bàn qua TopChill thế nào?</h2>
    <ol>
      <li><b>Chọn bar:</b> lọc theo thành phố, loại hình, xem ảnh, khu vực, mức chi tham khảo; gọi hoặc nhắn Zalo để nhận địa chỉ chính xác.</li>
      <li><b>Liên hệ theo cách bạn thích:</b> gọi <a href="tel:${tel}">${esc(CFG.hotline)}</a>, nhắn Zalo hoặc Telegram có sẵn nội dung, hoặc để lại số điện thoại.</li>
      <li><b>Tổng đài gọi lại xác nhận</b> trong vài phút và giữ bàn cho bạn. Đến bar, báo tên hoặc mã đặt bàn là xong.</li>
    </ol>
    <h2 id="cam-ket">Cam kết của TopChill</h2>
    <ul>
      <li><b>Miễn phí cho khách:</b> không thu phí đặt bàn, không yêu cầu đặt cọc.</li>
      <li><b>Thông tin minh bạch:</b> mỗi bar ghi rõ nguồn thông tin; giá là giá tham khảo và được tổng đài xác nhận khi đặt.</li>
      <li><b>Không bịa đánh giá:</b> chúng tôi không đăng điểm đánh giá hay review giả cho các bar.</li>
      <li><b>Bảo mật số điện thoại:</b> số bạn để lại chỉ dùng để gọi xác nhận đặt bàn.</li>
      <li><b>Uống có trách nhiệm:</b> khuyến khích khách không lái xe sau khi uống rượu bia; TopChill không phục vụ người dưới 18 tuổi.</li>
    </ul>
    <h2 id="hang-thanh-vien">Ưu đãi thành viên</h2>
    <p>Đăng ký miễn phí là hạng <b>Newbie</b>: hỗ trợ 24/7, đặt bàn không cần cọc. Chi tiêu qua TopChill từ 20 triệu lên <b>Silver</b> giảm 5% bill, từ 80 triệu lên <b>Vàng</b> giảm 8% kèm rượu quà sinh nhật, từ 150 triệu lên <b>Platinum</b> giảm 10%, tích điểm hàng tháng và các chương trình tặng rượu tại bar đối tác.</p>
    <h2 id="chu-bar">Dành cho chủ bar</h2>
    <p>Chủ bar muốn cập nhật thông tin, ảnh, khuyến mãi hoặc trở thành đối tác, vui lòng liên hệ hotline hoặc xem trang <a href="${href('chu-bar/')}">Dành cho chủ bar</a>. Nếu bạn là chủ ảnh hoặc chủ quán và muốn sửa, gỡ nội dung, chúng tôi xử lý trong 24 giờ.</p>
    <h2 id="lien-he">Liên hệ</h2>
    <ul>
      <li>Hotline đặt bàn 24/7: <a href="tel:${tel}">${esc(CFG.hotline)}</a></li>
      <li>Zalo: <a href="https://zalo.me/${CFG.zalo}" target="_blank" rel="noopener">${esc(CFG.hotline)}</a></li>
      ${CFG.telegram ? `<li>Telegram: <a href="https://t.me/${CFG.telegram}" target="_blank" rel="noopener">${esc(CFG.telegram)}</a></li>` : ''}
      <li>Website: <a href="${SITE}/">topchill.vn</a></li>
    </ul>
    <aside class="ctabox"><b>Tối nay đi đâu?</b><p>Xem ${BARS.length} bar, club, lounge và giữ bàn miễn phí, không cần cọc.</p><a class="btn btn-gold" href="${href('kham-pha/')}">Khám phá bar</a></aside>
  </div>
</div>`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'AboutPage', name: 'Giới thiệu TopChill', url: url('gioi-thieu/'), mainEntity: { '@id': SITE + '/#org' }, inLanguage: 'vi-VN' },
    { '@context': 'https://schema.org', ...ORG }, breadcrumbLd(crumbs)];
  write('gioi-thieu/index.html', page({ title: 'Giới thiệu TopChill – nền tảng đặt bàn bar, club không cần cọc', desc: `TopChill giúp bạn tìm và đặt bàn ${BARS.length} bar, club, lounge tại ${nCity} thành phố. Miễn phí, không cần cọc, tổng đài ${CFG.hotline} hỗ trợ 24/7.`, pathRel: 'gioi-thieu/', ...withPageImg('gioi-thieu/', 'Giới thiệu TopChill', ld, { into: ld[0], fallback: '/logo-topchill.jpg' }) }, body));
}

/* ---------- 9. Huy hiệu đối tác ---------- */
function badgePage() {
  const crumbs = [['Trang chủ', ''], ['Huy hiệu đối tác', 'huy-hieu/']];
  const opts = ranked(BARS).map(b => `<option value="${b.slug}" data-name="${esc(b.name)}" data-city="${esc(cityOf(b.city).name)}">${esc(b.name)} – ${esc(cityOf(b.city).name)}</option>`).join('');
  const body = `
<div class="wrap narrow">${crumbsHtml(crumbs)}
  <header class="post-head">
    <span class="eyebrow">Dành cho chủ bar</span>
    <h1>Huy hiệu “Top bar trên TopChill”</h1>
    <p class="lead">Gắn huy hiệu lên website, fanpage hoặc menu QR của bar để khách biết bar đang có ưu đãi khi đặt qua TopChill. Gắn hay không gắn đều không làm thay đổi điểm và thứ hạng của bar trên TopChill.</p>
  </header>
  <div class="prose">
    <p><img src="${href('assets/badge.svg')}" alt="Huy hiệu Top bar trên TopChill" width="220" height="72" style="position:static"></p>
    <h2 id="lay-ma">Lấy mã nhúng</h2>
    <p><label for="bsel"><b>Chọn bar của bạn</b></label></p>
    <p><select id="bsel" style="width:100%;min-height:48px;padding:8px 12px;border-radius:12px;background:var(--surface);color:var(--fg);border:1px solid var(--line2);font:inherit">${opts}</select></p>
    <p><textarea id="bcode" readonly rows="5" style="width:100%;padding:12px;border-radius:12px;background:var(--surface);color:var(--fg);border:1px solid var(--line2);font:13px ui-monospace,monospace"></textarea></p>
    <p><button class="btn btn-gold" id="bcopy" type="button">Sao chép mã</button> <span id="bmsg" class="muted"></span></p>
    <h2 id="cach-gan">Cách gắn</h2>
    <ol><li>Website: dán mã vào chân trang hoặc trang giới thiệu.</li><li>Fanpage, Instagram: dán đường dẫn trang bar trên TopChill vào phần giới thiệu.</li><li>Menu QR, standee tại quầy: in huy hiệu kèm mã QR dẫn tới trang bar.</li></ol>
  </div>
</div>
<script>
(function(){var s=document.getElementById('bsel'),c=document.getElementById('bcode');
function upd(){var o=s.options[s.selectedIndex];c.value='<a href="${SITE}/bar/'+o.value+'/" rel="nofollow" title="Đặt bàn '+o.dataset.name+' trên TopChill"><img src="${SITE}/assets/badge.svg" alt="'+o.dataset.name+' – Top bar '+o.dataset.city+' trên TopChill" width="220" height="72"></a>'}
s.onchange=upd;upd();
document.getElementById('bcopy').onclick=function(){var m=document.getElementById('bmsg');(navigator.clipboard?navigator.clipboard.writeText(c.value):Promise.reject()).then(function(){m.textContent='Đã sao chép.'}).catch(function(){c.select();m.textContent='Đã chọn mã, nhấn Ctrl+C để sao chép.'})};})();
</script>`;
  write('huy-hieu/index.html', page({ title: 'Huy hiệu đối tác Top bar trên TopChill – mã nhúng cho chủ bar', desc: 'Lấy mã nhúng huy hiệu Top bar trên TopChill cho website, fanpage và menu QR của bar. Huy hiệu không ảnh hưởng đến điểm hay thứ hạng của bar.', pathRel: 'huy-hieu/', ...withPageImg('huy-hieu/', 'Huy hiệu đối tác Top bar trên TopChill', [breadcrumbLd(crumbs)]) }, body));
  write('assets/badge.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="72" viewBox="0 0 220 72"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd98a"/><stop offset=".6" stop-color="#f0b545"/><stop offset="1" stop-color="#c47d12"/></linearGradient></defs><rect width="220" height="72" rx="14" fill="#0a0912"/><rect x="1" y="1" width="218" height="70" rx="13" fill="none" stroke="url(#g)" stroke-width="2"/><rect x="12" y="14" width="44" height="44" rx="10" fill="url(#g)"/><text x="34" y="47" text-anchor="middle" font-family="Impact,Arial Narrow,sans-serif" font-size="32" font-weight="700" fill="#1a1206">T</text><text x="68" y="33" font-family="Arial,sans-serif" font-size="11" font-weight="700" letter-spacing="1.5" fill="#ffd98a">TOP BAR TRÊN</text><text x="68" y="55" font-family="Impact,Arial Narrow,sans-serif" font-size="22" letter-spacing="1" fill="#ffffff">TOPCHILL.VN</text></svg>`);
}

/* ---------- 10. Khu viết bài ---------- */
function editorPage() {
  const tpl = fs.readFileSync(path.join(ROOT, 'src/editor.html'), 'utf8');
  const data = { repo: CFG.repo, branch: CFG.branch, site: SITE, base: BASE,
    posts: POSTS.map(p => ({ slug: p.slug, title: p.title, file: p.file, keyword: p.keyword, updated: p.updated })),
    bars: BARS.map(b => ({ slug: b.slug, name: b.name, city: cityOf(b.city).name, path: b.path })),
    cities: CITIES.filter(c => BARS.some(b => b.city === c.id)).map(c => ({ id: c.id, name: c.name, path: c.path })) };
  const body = tpl.replace('/*__EDITOR_DATA__*/null', JSON.stringify(data));
  write('viet-bai/index.html', `<!doctype html>
<html lang="vi">
<head>
${headTags({ title: 'Khu viết bài – TopChill', desc: 'Soạn bài viết chuẩn SEO cho TopChill.', pathRel: 'viet-bai/', noindex: true })}
</head>
<body>
${header('')}
${body}
</body>
</html>
`);
}

/* ---------- 10b. Trang quản lý bar ---------- */
function adminPage() {
  const tpl = fs.readFileSync(path.join(ROOT, 'src/admin.html'), 'utf8');
  const data = { repo: CFG.repo, branch: CFG.branch, cities: CITIES.map(c => ({ id: c.id, name: c.name })), types: Object.keys(MENU) };
  write('quan-ly/index.html', `<!doctype html>
<html lang="vi">
<head>
${headTags({ title: 'Quản lý bar – TopChill', desc: 'Trang quản lý nội bộ.', pathRel: 'quan-ly/', noindex: true })}
</head>
<body>
${header('')}
${tpl.replace('/*__ADMIN_DATA__*/null', JSON.stringify(data))}
<script>window.TC_STATS=${JSON.stringify(CFG.gaStats || {}).replace(/</g, '\\u003c')};</script><script src="${href('assets/stats.js')}?v=${STAMP}" defer></script>
<script>window.GB_CFG=${JSON.stringify(ghepCfg({ admin: true })).replace(/</g, '\\u003c')};</script><script src="${href('assets/ghep.js')}?v=${STAMP}" defer></script>
</body>
</html>
`);
}

/* ---------- 11. Trang chủ (app) ---------- */
function homePage() {
  let body = APP.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '');
  body = body.replace(/<title>[^<]*<\/title>\n?/, '');
  const citiesWithBars = CITIES.filter(c => BARS.some(b => b.city === c.id));
  // Bài trụ cột theo thành phố (bảng PILLAR): chỉ bài đang lên web và đang index.
  /* Bài Countdown theo thành phố: thẻ ảnh nhỏ có chú thích, tải sau. Tự ẩn từ 02/01/2027. */
  const countdownLinks = CITIES.map(c => ({ c, p: countdownOf(c) })).filter(x => x.p);
  const cdSet = new Set(countdownLinks.map(x => x.p));
  // Link bài Noel, tự ẩn từ 26/12/2026.
  const noel0 = TODAY_VN <= '2026-12-25' ? postBySlug('bar-noel-sai-gon-ha-noi') : null, noelPost = postIndexed(noel0) ? noel0 : null;
  const cdFig = x => { const ss = imgSet(x.p.cover, 'list'), th = ss ? ss.srcset.split(', ')[0].split(' ')[0] : UNS(x.p.cover, 400), d = imgDim(x.p.cover), h = d ? Math.round(400 * d[1] / d[0]) : 225; return `<a href="${href(x.p.path)}" style="text-decoration:none;color:inherit"><figure style="margin:0"><img src="${esc(th)}"${ss ? ` srcset="${ss.srcset}" sizes="(max-width:720px) 46vw, 275px"` : ''} alt="${esc(x.p.coverAlt)}" width="400" height="${h}" loading="lazy" decoding="async" style="width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:12px;display:block"><figcaption style="padding:8px 2px 0;font-weight:700;font-size:14px">Countdown 2027 ${esc(x.c.name)}</figcaption></figure></a>`; };
  const pillarLinks = Object.entries(PILLAR).map(([id, slug]) => ({ c: cityOf(id), p: postBySlug(slug) })).filter(x => x.c && postIndexed(x.p));
  /* Hỏi đáp trang chủ (21/12/2026): chỉ dùng sự thật đã in trên trang chủ (số quán, số thành phố, khu vực, loại hình, cách đặt bàn,
     tổng đài 24/7). Không có chữ nào về cọc, giảm giá. FAQPage chỉ ở trang chủ: các trang app (APP_ROUTES) chép HTML trang chủ nên bỏ JSON-LD này. */
  const topAreas = AREAS.slice().sort((x, y) => y.bars.length - x.bars.length).slice(0, 3).map(x => x.name);
  const topLands = Object.values(LAND).sort((x, y) => y.bars.length - x.bars.length).slice(0, 3).map(x => x.name);
  const homeFaq = [
    { q: 'TopChill là gì?', a: 'TopChill là nền tảng đặt bàn bar, lounge, club tại Việt Nam. Bạn xem danh sách bar theo thành phố, ảnh thật, giá tham khảo, giờ mở cửa, rồi đặt bàn qua tổng đài.' },
    { q: 'TopChill có bao nhiêu quán, ở những thành phố nào?', a: `${BARS.length} bar, club, lounge tại ${citiesWithBars.length} thành phố: ${citiesWithBars.map(c => c.name).join(', ')}.` },
    { q: 'Đặt bàn bar qua TopChill thế nào?', a: `Chọn quán, rồi gọi ${CFG.hotline}, nhắn Zalo hoặc để lại số điện thoại. Tổng đài TopChill giữ bàn giúp bạn.` },
    { q: 'Tổng đài TopChill làm việc giờ nào?', a: `Tổng đài giữ bàn 24/7. Gọi ${CFG.hotline} hoặc nhắn Zalo.` },
    { q: 'Tìm bar theo khu vực hoặc loại hình được không?', a: `Được. Ngoài danh sách theo thành phố, TopChill có trang bar theo khu vực như ${topAreas.join(', ')} và theo loại hình như ${topLands.join(', ')}.` },
  ];
  const seoBlock = (POSTS.length ? `<section class="block"><div class="wrap">
    <div class="sec-head"><div><div class="eyebrow">Cẩm nang đi bar</div><h2>Kinh nghiệm &amp; review bar</h2></div><a class="lnk" href="${href('blog/')}">Xem tất cả bài viết →</a></div>
    <div class="grid">${POSTS.filter(p => postIndexed(p) && !cdSet.has(p)).slice(0, 3).map(p => `<a class="card" href="${href(p.path)}" style="text-decoration:none"><div class="art"><img class="ph" src="${esc(UNS(p.cover, 700))}" data-c="${esc(POOL.cocktail[0])}" data-w="700" data-seed="${p.title.length}" data-hue="${p.title.length * 13 % 360}" alt="${esc(p.coverAlt)}" width="700" height="438" loading="lazy" decoding="async"></div><div class="card-body"><h3 style="font-size:21px">${esc(p.title)}</h3><p class="bonus">${esc(p.description)}</p></div></a>`).join('')}</div>${pillarLinks.length ? `
    <h3 style="margin:22px 0 10px;font-size:17px">Cẩm nang bar theo thành phố</h3>
    <div class="rail" style="flex-wrap:wrap">${pillarLinks.map(x => `<a class="chip" href="${href(x.p.path)}">Cẩm nang bar ${esc(x.c.name)}</a>`).join('')}</div>` : ''}${noelPost ? `
    <p style="margin:18px 0 0"><a class="lnk" href="${href(noelPost.path)}">Noel 24/12 đi bar ở đâu: giờ và giá đã công bố →</a></p>` : ''}${countdownLinks.length ? `
    <h3 style="margin:22px 0 10px;font-size:17px">Countdown 2027: đêm 31/12 đi đâu</h3>
    <div class="cd-grid">${countdownLinks.map(cdFig).join('')}</div>
    <div class="rail" style="flex-wrap:wrap;margin-top:14px">${dem3112Html('', 'chip')}</div>` : ''}
  </div></section>` : '') + `
  <section class="block"><div class="wrap">
    <div class="sec-head"><div><div class="eyebrow">Đặt bàn bar toàn quốc</div><h2>Bar Hà Nội, Sài Gòn và 12 thành phố</h2></div></div>
    <p class="muted" style="max-width:75ch;margin-bottom:16px">TopChill là nền tảng đặt bàn bar, lounge, club tại Việt Nam. Bạn xem danh sách bar theo thành phố, địa chỉ, giá tham khảo, giờ mở cửa, rồi gọi, nhắn Zalo hoặc để lại số để tổng đài giữ bàn, không cần cọc. Thành viên được giảm đến 10% bill tại bar đối tác theo hạng.</p>
    <div class="rail" style="flex-wrap:wrap">${citiesWithBars.map(c => `<a class="chip" href="${href(c.path)}">Bar ${esc(c.name)} <small>${c.n}</small></a>`).join('')}</div>
    <h3 style="margin:22px 0 10px;font-size:17px">Theo khu vực</h3>
    <div class="rail" style="flex-wrap:wrap">${AREAS.slice().sort((x, y) => y.bars.length - x.bars.length).map(x => `<a class="chip" href="${href(x.path)}">Bar ${esc(x.name)} <small>${x.bars.length}</small></a>`).join('')}</div>
    <h3 style="margin:22px 0 10px;font-size:17px">Tìm theo loại hình</h3>
    <div class="rail" style="flex-wrap:wrap">${Object.values(LAND).sort((x, y) => y.bars.length - x.bars.length).slice(0, 24).map(x => `<a class="chip" href="${href(x.path)}">${esc(x.name)} <small>${x.bars.length}</small></a>`).join('')}</div>
  </div></section>
  <section class="block"><div class="wrap">
    <div class="sec-head"><div><div class="eyebrow">Hỏi đáp</div><h2>Câu hỏi thường gặp</h2></div></div>
    ${faqHtml(homeFaq)}
  </div></section>`;
  body = body.replace('<!--SEO_HOME-->', seoBlock);
  // CSS khối hỏi đáp (trang chủ không tải site.css): chép đúng các dòng .faq của src/site.css vào thẻ <style> đầu tiên của app.html.
  body = body.replace('</style>', '.cd-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}@media(max-width:720px){.cd-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}.faq{display:flex;flex-direction:column;gap:10px;max-width:860px}.faq details{border-radius:14px;background:var(--surface);border:1px solid var(--line);padding:0 18px}.faq summary{cursor:pointer;padding:15px 0;font-weight:700;font-size:16px;list-style:none;display:flex;justify-content:space-between;gap:12px}.faq summary::-webkit-details-marker{display:none}.faq summary::after{content:"+";color:var(--gold);font-size:22px;line-height:1}.faq details[open] summary::after{content:"−"}.faq details>div{padding-bottom:16px;color:var(--muted)}</style>');
  const i = body.indexOf('</style>') + 8;
  const title = 'TopChill – Đặt bàn bar, club, lounge toàn quốc, không cần cọc';
  const desc = `${BARS.length} bar, club, lounge tại 12 thành phố, ảnh thật, giá tham khảo. Gọi ${CFG.hotline} hoặc để lại số, tổng đài giữ bàn 24/7, không cần cọc.`;
  // Ảnh chính trang chủ (19/12/2026): ảnh tổng thể sạch của quán nổi bật, og:image bản 16:9; nút WebPage có primaryImageOfPage + 3 bản cắt.
  const HH = pageImages('', null, { crop: true }); // trang chủ luôn có 3 bản cắt
  // Ảnh các thẻ Countdown trên trang chủ và trang app: khai ImageObject trong nút WebPage.
  const cdImgLd = countdownLinks.filter(x => x.p.cover && /^\/?img\//.test(relImg(x.p.cover).replace(/^\//, ''))).map(x => { const m = SRC_META.get(relImg(x.p.cover)) || {}; return ldImage(x.p.cover, { caption: x.p.coverAlt, credit: m.credit, source: m.source }, `Countdown 2027 ${x.c.name}`); });
  const themCd = o => { if (o && cdImgLd.length) o.image = [...(o.image || []), ...cdImgLd]; return o; };
  const ld = [
    { '@context': 'https://schema.org', '@type': 'WebSite', '@id': SITE + '/#website', name: CFG.siteName, alternateName: 'TopChill.vn', url: SITE + '/', inLanguage: 'vi-VN', publisher: { '@id': SITE + '/#org' } },
    { '@context': 'https://schema.org', ...ORG },
    themCd(hubPageLd('', CFG.siteName, HH, 'WebPage')), // tên không lấy title để không thêm chữ khuyến mãi
    faqLd(homeFaq),
  ];
  const head = headTags({ title, desc, pathRel: '', image: HH.og || '/logo-topchill.jpg', ld })
    .replace(/<link rel="stylesheet" href="[^"]*site\.css[^"]*">\n/, '');
  write('index.html', `<!doctype html>
<html lang="vi">
<head>
${head}
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="TopChill">
<style>:root{color-scheme:dark}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>
${body.slice(0, i)}
</head>
<body>
${body.slice(i)}
${CHAT_TAGS()}
</body>
</html>
`);
  const home = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  const HOME_H1 = /<h1><span class="h-a">[^<]*<\/span><span class="h-sr">[^<]*<\/span><\/h1>/;
  // H1 riêng không còn chữ "không cần cọc" của H1 trang chủ: giữ câu đó thành dòng phụ ngay dưới H1, không bỏ chữ nào về cọc.
  const routeTag = (m, h1) => { const sr = (m.match(/<span class="h-sr">([^<]*)<\/span>/) || [])[1] || ''; return /không cần cọc/i.test(sr) && !/không cần cọc/i.test(h1) ? `<p class="h1-tag">${sr}</p>` : ''; };
  const HOME_PAGE_LD = /<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@type":"WebPage","@id":"[^"]*#webpage"[^<]*<\/script>/;
  const HOME_FAQ_LD = /\n?<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@type":"FAQPage"[^<]*<\/script>/;
  if (!HOME_FAQ_LD.test(home)) throw new Error('Không tìm thấy JSON-LD FAQPage trang chủ để bỏ khỏi các trang app');
  /* 23/12/2026: khối mã + dữ liệu quán (~500 KB) của 4 trang app tách ra assets/app.js dùng chung, trình duyệt tải một lần. Trang chủ giữ nhúng tại chỗ.
     HTML mở sẵn đúng màn của trang đó, không hiện thoáng màn trang chủ trong lúc chờ mã. */
  const APP_VIEW = { 'kham-pha/': 'bars', 'thanh-vien/': 'member', 'hoi-nhom/': 'community', 'chu-bar/': 'partner' };
  const jsC = home.indexOf('const THEMES='), jsA = home.lastIndexOf('<script>', jsC), jsZ = home.indexOf('</script>', jsC);
  if (jsC < 0 || jsA < 0 || jsZ < 0) throw new Error('Không tìm thấy khối mã chính trong index.html để tách app.js');
  write('assets/app.js', home.slice(jsA + 8, jsZ));
  const shell = home.slice(0, jsA) + `<script src="${href('assets/app.js')}?v=${STAMP}">` + home.slice(jsZ);
  const openView = (h, v) => { const x = '<main id="v-home" class="view home">', y = `<main id="v-${v}" class="view" hidden>`; if (!h.includes(x) || !h.includes(y)) throw new Error('Không tìm thấy màn ' + v); 
    h = h.replace(x, '<main id="v-home" class="view home" hidden>').replace(y, `<main id="v-${v}" class="view">`);
    const k = h.indexOf(`<main id="v-${v}"`), tail = h.slice(k), out = tail.replace(/<h2((?:\s[^>]*)?)>([\s\S]*?)<\/h2>/, '<h1$1>$2</h1>'); // H1 nằm trong màn đang mở
    if (out === tail) throw new Error('Không có tiêu đề để làm H1 ở màn ' + v);
    return h.slice(0, k) + out; };
  for (const [dir, t, d, h1] of APP_ROUTES) {
    if (h1 && !HOME_H1.test(home)) throw new Error('Không tìm thấy H1 trang chủ để thay cho ' + dir);
    // Mỗi trang app có ảnh chính riêng (og:image, WebPage của chính trang đó), không dùng chung ảnh trang chủ.
    const HR = pageImages(dir), rld = themCd(hubPageLd(dir, t.split(' – ')[0], HR, 'WebPage'));
    if (HH.hero && !HOME_PAGE_LD.test(home)) throw new Error('Không tìm thấy JSON-LD WebPage trang chủ để thay cho ' + dir);
    write(dir + 'index.html', openView(shell, APP_VIEW[dir])
      .replace(HOME_FAQ_LD, '')
      .replace(HOME_PAGE_LD, () => rld ? `<script type="application/ld+json">${JSON.stringify(rld)}</script>` : '')
      .replace(/(<meta property="og:image" content=")[^"]*/, (m, a) => HR.og ? a + esc(url(HR.og)) : m)
      .replace(HOME_H1, m => h1 ? `<h2 class="h1-route">${esc(h1)}</h2>${routeTag(m, h1)}` : m)
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(t)}</title>`)
      .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(d)}`)
      .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(t)}`)
      .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(d)}`)
      .replace(/(<link rel="canonical" href=")[^"]*/, `$1${url(dir)}`)
      .replace(/(<meta property="og:url" content=")[^"]*/, `$1${url(dir)}`));
  }
}
const APP_ROUTES = [
  ['kham-pha/', 'Khám phá bar, club, lounge 12 thành phố – TopChill', 'Lọc bar theo thành phố, loại hình, xem ảnh thật, giá tham khảo và đặt bàn không cần cọc qua tổng đài TopChill 24/7.', 'Khám phá bar, club, lounge theo thành phố – đặt bàn bar không cần cọc'],
  ['thanh-vien/', 'Hạng thành viên TopChill – ưu đãi đến 15% bill', 'Newbie hỗ trợ 24/7, không cần cọc. Silver giảm 5%, Vàng giảm 8% + rượu sinh nhật, Platinum giảm 10% bill tại bar đối tác.', 'Thành viên TopChill – đặt bàn bar không cần cọc'],
  ['hoi-nhom/', 'Hội nhóm đi bar – TopChill', 'Rủ bạn đi bar, chia sẻ kinh nghiệm và hỏi đáp về bar, club, lounge cùng cộng đồng TopChill.', 'Hội nhóm đi bar cùng TopChill'],
  ['chu-bar/', 'Dành cho chủ bar – đưa bar lên TopChill', 'Đăng bar lên TopChill, cập nhật ảnh, khuyến mãi và nhận khách đặt bàn qua tổng đài 24/7.', 'Dành cho chủ bar: đưa quán lên TopChill, khách đặt bàn không cần cọc'],
];

/* ---------- 12. 404, sitemap, robots ---------- */
/* Ngày lastmod của từng trang (trừ bài blog đã có `updated`): giữ ngày cũ khi mã băm nội dung không đổi, ghi lại src/seo/lastmod.json. */
function lastmodMap(pages) {
  let old = {};
  try { old = JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')); } catch { old = {}; }
  const next = {};
  let kept = 0, fresh = 0;
  for (const p of pages) {
    if (p.lastmod || !LM_HASH.has(p.path)) continue;
    const h = LM_HASH.get(p.path), o = old[p.path];
    const d = Array.isArray(o) && o[1] === h && /^\d{4}-\d{2}-\d{2}$/.test(o[0]) && o[0] <= TODAY_VN ? o[0] : TODAY_VN;
    if (d === TODAY_VN) fresh++; else kept++;
    next[p.path] = [d, h];
  }
  const txt = '{\n' + Object.keys(next).sort().map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(next[k])}`).join(',\n') + '\n}\n';
  if (!fs.existsSync(LASTMOD_FILE) || fs.readFileSync(LASTMOD_FILE, 'utf8') !== txt) { fs.mkdirSync(path.dirname(LASTMOD_FILE), { recursive: true }); fs.writeFileSync(LASTMOD_FILE, txt); }
  console.log(`lastmod (src/seo/lastmod.json): ${kept} trang giữ ngày đổi nội dung cũ, ${fresh} trang ngày ${TODAY_VN}.`);
  if (LM_INFO) fs.writeFileSync(process.env.LASTMOD_INFO, JSON.stringify({ today: TODAY_VN, pages: LM_INFO, lastmod: Object.fromEntries(pages.map(p => [p.path, p.lastmod || null])) }));
  return Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v[0]]));
}
function misc(pages) {
  write('404.html', page({ title: 'Không tìm thấy trang – TopChill', desc: 'Trang bạn tìm không tồn tại.', pathRel: '404.html', noindex: true }, `<div class="wrap narrow" style="padding-block:60px"><h1 style="font-size:44px;text-transform:uppercase">Không tìm thấy trang</h1><p class="muted" style="margin-top:12px">Đường dẫn có thể đã đổi. Chọn thành phố để tìm bar tối nay:</p><div class="citylinks" style="margin-top:16px">${CITIES.filter(x => BARS.some(b => b.city === x.id)).map(x => `<a href="${href(x.path)}">Bar ${esc(x.name)}</a>`).join('')}</div><p style="margin-top:20px"><a class="btn btn-gold" href="${href('')}">Về trang chủ</a></p></div>`));
  { const known = new Set(pages.map(p => p.path)), miss = [...NOINDEX_FOLLOW].filter(x => !known.has(x));
    console.log(`Noindex,follow (src/seo/noindex-s3.txt): ${NOINDEX_FOLLOW.size - miss.length}/${NOINDEX_FOLLOW.size} trang khớp${miss.length ? '. Không có trang: ' + miss.join(', ') : ''}.`); }
  { const keys = Object.keys(BAR_SEO), warn = [];
    for (const k of keys) {
      const o = BAR_SEO[k], b = ALL_BARS.find(x => x.slug === k);
      if (!b) { warn.push(`${k}: không có quán`); continue; }
      if (o.title && o.title.length > 65) warn.push(`${k}: title ${o.title.length} ký tự`);
      if (o.desc && o.desc.length > 160) warn.push(`${k}: meta ${o.desc.length} ký tự`);
      if (o.descReplace && !b.desc.includes(o.descReplace[0])) warn.push(`${k}: mô tả không còn chữ "${o.descReplace[0]}"`);
      warn.push(...moLech(o.h1, o.mo).map(x => `${k}: ${x}`));
      if (!hoursOk(b) && [o.title, o.desc, o.afterDesc, o.h1, o.mo].some(t => t && t.includes(b.hours))) warn.push(`${k}: có giờ mở cửa nhưng quán chưa xác minh giờ (hoursKnown)`);
    }
    if (keys.length) console.log(`Title/meta viết tay (src/seo/bar-title-meta.json): ${keys.length - new Set(warn.map(w => w.split(':')[0])).size}/${keys.length} trang ổn${warn.length ? '. Cần xem: ' + warn.join('; ') : ''}.`); }
  { const land = new Set(Object.values(LAND).map(L => L.path)), warn = [];
    for (const [k, o] of Object.entries(NHANH)) { if (k.startsWith('_') || !(o.h1 || o.mo)) continue;
      if (!land.has(k)) warn.push(`${k}: h1, mo chỉ dùng cho trang loại hình × thành phố`);
      warn.push(...moLech(o.h1, o.mo).map(x => `${k}: ${x}`)); }
    if (warn.length) console.log(`H1, đoạn mở viết tay (src/seo/tra-loi-nhanh.json). Cần xem: ${warn.join('; ')}.`); }
  let imgSkipped = 0;
  const LM = lastmodMap(pages);
  const isNoindex = p => p.noindex || NOINDEX_FOLLOW.has(p.path);
  const lmOf = p => p.lastmod || LM[p.path] || TODAY_VN;
  const urlTag = p => {
    const imgs = (p.images || []).filter(m => { const u = absImg(m.src); if (SITEMAP_IMG_SKIP.has(u.startsWith(SITE) ? u.slice(SITE.length) : u)) { imgSkipped++; return false; } return true; });
    const imageTags = imgs.map(m => `<image:image><image:loc>${esc(absImg(m.src))}</image:loc><image:title>${esc(m.title || m.alt || '')}</image:title>${m.caption ? `<image:caption>${esc(m.caption)}</image:caption>` : ''}</image:image>`).join('');
    return `  <url><loc>${url(p.path)}</loc><lastmod>${lmOf(p)}</lastmod>${p.priority ? `<priority>${p.priority}</priority>` : ''}${imageTags}</url>`;
  };
  // sitemap.xml là tệp mục lục, mỗi cụm một tệp con để xem riêng tình trạng index từng cụm trong Search Console.
  const hubPaths = new Set([...CITIES.map(c => c.path), 'karaoke-ha-noi/']);
  const cum = p => /^bar\/./.test(p.path) ? 'quan' : /^karaoke\/./.test(p.path) ? 'karaoke' : /^blog\//.test(p.path) ? 'cam-nang'
    : hubPaths.has(p.path) ? 'thanh-pho' : AREA_ALL.some(A => A.path === p.path) ? 'khu-vuc' : HUBS.has(p.path) || /^bar-(vip|nhom-dong|sinh-nhat|tiep-khach)-/.test(p.path) ? 'loai-hinh' : 'trang-chung';
  const SM = new Map(['thanh-pho', 'khu-vuc', 'loai-hinh', 'quan', 'karaoke', 'cam-nang', 'trang-chung'].map(k => [k, []]));
  for (const p of pages) if (!isNoindex(p)) SM.get(cum(p)).push(p);
  if (SITEMAP_IMG_SKIP.size) console.log(`Sitemap ảnh: bỏ ${imgSkipped} thẻ ảnh theo src/seo/sitemap-anh-bo.txt.`);
  { const ni = pages.filter(p => isNoindex(p) && (p.images || []).length);
    console.log(`Sitemap ảnh: không đưa ${ni.reduce((s, p) => s + p.images.length, 0)} ảnh của ${ni.length} trang noindex.`); }
  const smFiles = [...SM].filter(([, ps]) => ps.length).map(([k, ps]) => {
    write(`sitemap-${k}.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${ps.map(urlTag).join('\n')}\n</urlset>\n`);
    return { k, last: ps.map(lmOf).sort().pop() }; });
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${smFiles.map(f => `  <sitemap><loc>${url(`sitemap-${f.k}.xml`)}</loc><lastmod>${f.last}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`);
  console.log(`Sitemap: ${[...SM].map(([k, ps]) => `${k} ${ps.length}`).join(', ')}.`);
  // llms.txt: bản tóm tắt cho ChatGPT, Gemini, Perplexity, Claude đọc và trích dẫn
  if (INDEX) {
    const L = [`# ${CFG.siteName}`, '', `> ${CFG.siteName} (topchill.vn) là nền tảng đặt bàn bar, club, lounge, rooftop và phòng karaoke tại Việt Nam. Đặt bàn qua tổng đài ${CFG.hotline}, không cần đặt cọc. Mỗi trang quán có khu vực, giờ mở cửa, mức chi tham khảo, thể loại nhạc, dress code và câu hỏi thường gặp. Địa chỉ chính xác: gọi hoặc nhắn Zalo ${CFG.hotline} để nhận.`, '',
      `- Hotline đặt bàn: ${CFG.hotline} (gọi, Zalo)`, '- Đặt bàn không cọc, tổng đài gọi lại xác nhận', `- Ưu đãi: giảm đến ${PROMO.max}% bill khi đặt ${PROMO.advance} hoặc giờ vàng ${PROMO.golden} (tuỳ bar)`, ''];
    // Chỉ link trang đang index: cùng nguồn quyết định với sitemap (isNoindex = cờ noindex của trang + src/seo/noindex-s3.txt).
    const NOIDX = new Set([...pages.filter(isNoindex).map(p => p.path), ...NOINDEX_FOLLOW]);
    let llmsCut = 0;
    const okL = path => NOIDX.has(path) ? (llmsCut++, false) : true;
    const section = (title, items) => { const it = items.filter(Boolean); if (it.length) L.push(title, '', ...it, ''); };
    for (const c of CITIES) {
      const list = ranked(BARS.filter(b => b.city === c.id)).slice(0, 25);
      section(`## Bar ${c.name}`, [
        okL(c.path) && `- [Tất cả bar ${c.name}](${url(c.path)})`,
        ...NEEDS.filter(x => x.city === c.id).map(N => okL(N.path) && `- [${N.name}](${url(N.path)}): ${N.bars.filter(b => !NOIDX.has(b.path)).slice(0, 5).map(b => b.name).join(', ')}`),
        ...list.map(b => okL(b.path) && `- [${b.name}](${url(b.path)})${b.tc ? ` (Điểm TopChill ${b.tc.s.toFixed(1)}/10, điểm biên tập)` : ''}${b.facts?.capacity ? ` (sức chứa ~${b.facts.capacity} khách${b.facts.vip ? ', có khu VIP' : ''})` : b.facts?.vip ? ' (có khu VIP)' : ''}: ${b.type}, ${b.area}. Giờ: ${hoursTxt(b)}. ${priceTxtS(b)}${b.music ? '. Nhạc: ' + b.music : ''}`)]);
    }
    if (KTV.length) section('## Karaoke Hà Nội', [okL('karaoke-ha-noi/') && `- [Danh sách karaoke Hà Nội](${url('karaoke-ha-noi/')})`, ...KTV.slice(0, 25).map(k => okL(k.path) && `- [${k.name}](${url(k.path)}): ${ktvAddr(k)}, Hà Nội. ${ktvPrice(k)}`)]);
    section('## Cẩm nang', POSTS.map(p => okL(p.path) && `- [${p.title}](${url(p.path)}): ${p.description}`));
    section('## Khác', ['ghep-ban/', 'so-do-web/', 'gioi-thieu/'].map(x => okL(x) && `- [${{ 'ghep-ban/': 'Ghép bàn đi bar', 'so-do-web/': 'Sơ đồ web', 'gioi-thieu/': 'Giới thiệu' }[x]}](${url(x)})`));
    console.log(`llms.txt: bỏ ${llmsCut} link trang noindex.`);
    write('llms.txt', L.join('\n'));
  }
  const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'Google-Extended', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Applebot-Extended', 'Bingbot'];
  const DIS = `Disallow: ${BASE}viet-bai/\nDisallow: ${BASE}quan-ly/\nDisallow: ${BASE}src/\nDisallow: ${BASE}content/\nDisallow: ${BASE}*?dat=\nDisallow: ${BASE}*?tp=\n`;
  write('robots.txt', INDEX
    ? `${AI_BOTS.map(b => `User-agent: ${b}`).join('\n')}\nAllow: /\n${DIS}\nUser-agent: *\nAllow: /\nDisallow: ${BASE}viet-bai/\nDisallow: ${BASE}quan-ly/\nDisallow: ${BASE}src/\nDisallow: ${BASE}content/\nDisallow: ${BASE}*?dat=\nDisallow: ${BASE}*?tp=\n\nSitemap: ${url('sitemap.xml')}\n`
    : `# Đang ở chế độ demo: chặn Google lập chỉ mục.\n# Bật "allowIndexing": true trong src/config.json khi đã có dữ liệu bar thật và tên miền chính thức.\nUser-agent: *\nDisallow: /\n`);
}

/* ---------- Nén & làm rối code đầu ra ---------- */
async function minifyAll() {
  let terser, htmlMin;
  try { terser = await import('terser'); htmlMin = (await import('html-minifier-terser')).minify; }
  catch (e) { console.log('Bỏ qua nén code (chưa cài terser, html-minifier-terser). Chạy: npm install'); return; }
  const banner = '/*! (c) TopChill.vn – Bảo lưu mọi quyền. Nghiêm cấm sao chép. */';
  const jsOpt = { compress: { passes: 2, drop_debugger: true }, mangle: true, format: { comments: false } };
  let saved = 0;
  for (const rel of GENERATED) {
    const f = path.join(OUT, rel); if (!fs.existsSync(f)) continue;
    const src = fs.readFileSync(f, 'utf8'); let out = src;
    try {
      if (rel.endsWith('.html')) {
        out = await htmlMin(src, { collapseWhitespace: true, conservativeCollapse: true, removeComments: true, minifyCSS: true,
          minifyJS: jsOpt, removeRedundantAttributes: true, useShortDoctype: true, keepClosingSlash: false, decodeEntities: false,
          ignoreCustomFragments: [/<script type="application\/ld\+json">[\s\S]*?<\/script>/] });
        out = out.replace('<head>', '<head><!-- (c) TopChill.vn – Bảo lưu mọi quyền. Nghiêm cấm sao chép giao diện và mã nguồn. -->');
      } else if (rel.endsWith('.js') && !rel.endsWith('sw.js')) {
        const r = await terser.minify(src, jsOpt); out = banner + '\n' + r.code;
      } else if (rel.endsWith('.css')) {
        out = banner + '\n' + src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
      } else continue;
    } catch (e) { console.log('Không nén được ' + rel + ': ' + e.message); continue; }
    saved += src.length - out.length; fs.writeFileSync(f, out);
  }
  console.log('Đã nén code, giảm ' + Math.round(saved / 1024) + ' KB.');
}

/* ---------- 13. Chạy ---------- */
// dọn đầu ra cũ (chỉ các thư mục do build quản lý)
if (OUT !== ROOT) fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const d of [...Object.values(LAND).map(x => x.path.replace(/\/$/, '')), ...AREA_ALL.map(x => x.path.replace(/\/$/, '')), 'su-kien', 'bar', 'blog', 'viet-bai', 'huy-hieu', 'gioi-thieu', 'diem-topchill', 'kham-pha', 'thanh-vien', 'hoi-nhom', 'chu-bar', 'assets', 'mau-bia', 'img', 'quan-ly', ...CITIES.map(c => c.slug)]) fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
for (const f of fs.readdirSync(path.join(ROOT, 'public'))) { fs.copyFileSync(path.join(ROOT, 'public', f), path.join(OUT, f)); GENERATED.push(f); }
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
// assets/site.css = @font-face (src/fonts.css, đường dẫn tương đối fonts/…) + src/site.css; file font chép sang assets/fonts/
fs.writeFileSync(path.join(OUT, 'assets/site.css'), fs.readFileSync(path.join(ROOT, 'src/fonts.css'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'src/site.css'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'src/look.css'), 'utf8'));
fs.mkdirSync(path.join(OUT, 'assets/fonts'), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'src/fonts'))) { fs.copyFileSync(path.join(ROOT, 'src/fonts', f), path.join(OUT, 'assets/fonts', f)); GENERATED.push('assets/fonts/' + f); }
fs.copyFileSync(path.join(ROOT, 'src/chat.css'), path.join(OUT, 'assets/chat.css'));
fs.copyFileSync(path.join(ROOT, 'src/chat.js'), path.join(OUT, 'assets/chat.js'));
fs.copyFileSync(path.join(ROOT, 'src/ghep.js'), path.join(OUT, 'assets/ghep.js'));
fs.copyFileSync(path.join(ROOT, 'src/hscroll.js'), path.join(OUT, 'assets/hscroll.js'));
fs.copyFileSync(path.join(ROOT, 'src/music.js'), path.join(OUT, 'assets/music.js'));
fs.copyFileSync(path.join(ROOT, 'src/install.js'), path.join(OUT, 'assets/install.js'));
fs.copyFileSync(path.join(ROOT, 'src/stats.js'), path.join(OUT, 'assets/stats.js'));
fs.writeFileSync(path.join(OUT, 'assets/booksheet.js'), fs.readFileSync(path.join(ROOT, 'src/booksheet.js'), 'utf8').replace('__HOTLINE__', CFG.hotline).replace('__ZALO__', CFG.zalo || CFG.hotline.replace(/\s/g, '')).replace('__W3F__', CFG.web3formsKey || ''));
// ảnh bar đã up
{ const src = path.join(ROOT, 'content/img/bars'), dst = path.join(OUT, 'img/bars');
  const cp = (a, b) => { fs.mkdirSync(b, { recursive: true }); for (const f of fs.readdirSync(a, { withFileTypes: true })) { if (f.isDirectory()) cp(path.join(a, f.name), path.join(b, f.name)); else if (/\.(webp|jpe?g|png)$/i.test(f.name)) fs.copyFileSync(path.join(a, f.name), path.join(b, f.name)); } };
  if (fs.existsSync(dst)) fs.rmSync(dst, { recursive: true, force: true });
  if (fs.existsSync(src)) cp(src, dst);
  const ks = path.join(ROOT, 'content/img/ktv'), kd = path.join(OUT, 'img/ktv');
  if (fs.existsSync(kd)) fs.rmSync(kd, { recursive: true, force: true });
  if (fs.existsSync(ks)) cp(ks, kd); }
GENERATED.push('assets/site.css', 'assets/chat.css', 'assets/chat.js', 'assets/ghep.js', 'assets/hscroll.js', 'assets/music.js', 'assets/install.js', 'assets/booksheet.js', 'assets/stats.js');
{
  const order = ranked(BARS);
  const data = { base: BASE, nt: CFG.ntfyTopic || '', ap: DATA.ghepAdmin || null, promoMax: PROMO.max, w3f: CFG.web3formsKey || '', hotline: CFG.hotline, demo: !!CFG.chatDemo && !(CFG.tawkPropertyId && CFG.tawkWidgetId), zalo: CFG.zalo || '', messenger: CFG.messenger || '', telegram: CFG.telegram || '',
    tawkPropertyId: CFG.tawkPropertyId || '', tawkWidgetId: CFG.tawkWidgetId || '',
    cities: CITIES.map(c => ({ id: c.id, name: c.name })),
    bars: BARS.map(b => ({ id: b.id, name: b.name, slug: b.slug, city: b.city, cityName: cityOf(b.city).name, type: b.type, rating: b.rating, partner: P(b), price: b.price, priceKnown: b.priceKnown !== false, hoursKnown: hoursOk(b), deal: b.deal, gpct: b.gpct, gLabel: b.gLabel, hours: b.hours, bonus: b.bonus, rank: order.indexOf(b) })) };
  fs.writeFileSync(path.join(OUT, 'assets/chat-data.js'), 'window.TC_CHAT=' + JSON.stringify(data) + ';\n');
}

const pages = [{ path: '', priority: '1.0' }, { path: 'kham-pha/', priority: '0.9' }, { path: 'thanh-vien/', priority: '0.4' }, { path: 'hoi-nhom/', priority: '0.4' }, { path: 'chu-bar/', priority: '0.3' }];
for (const c of CITIES) { const r = cityPage(c); pages.push({ path: r.path, noindex: r.noindex, priority: '0.9', images: HUB_IMGS.get(r.path) }); }
for (const L of Object.values(LAND)) { landingPage(L); pages.push({ path: L.path, priority: '0.8', images: HUB_IMGS.get(L.path) }); }
for (const N of NEEDS) { needPage(N); pages.push({ path: N.path, priority: '0.8', images: HUB_IMGS.get(N.path) }); }
for (const A of AREAS) { areaPage(A); pages.push({ path: A.path, priority: '0.8', images: HUB_IMGS.get(A.path) }); }
{ const none = [...HUB_POSTS].filter(([, n]) => !n).map(([p]) => p); console.log(`Cẩm nang liên quan: ${HUB_POSTS.size - none.length}/${HUB_POSTS.size} trang hub có bài${none.length ? '. Không có bài phù hợp: ' + none.join(', ') : ''}.`); }
for (const A of AREA_ALL) if (A.to && !AREAS.includes(A)) areaRedirect(A);
{ const ni = eventsPage(); pages.push({ path: 'su-kien/', priority: '0.7', noindex: ni }); }
ghepPage(); pages.push({ path: 'ghep-ban/', priority: '0.7' });
sitemapPage(); pages.push({ path: 'so-do-web/', priority: '0.5' });
if (KTV.length) { ktvListPage(); pages.push({ path: 'karaoke-ha-noi/', priority: '0.8' }); for (const k of KTV) { ktvPage(k); pages.push({ path: k.path, priority: '0.6', images: HUB_IMGS.get(k.path) || k.imageSeo || [] }); } }
for (const b of BARS) { barPage(b); pages.push({ path: b.path, priority: '0.7', images: HUB_IMGS.get(b.path) || b.imageSeo || [] }); }
for (const b of OFF_BARS) { offBarPage(b); pages.push({ path: b.path, priority: '0.3', images: HUB_IMGS.get(b.path) || b.imageSeo || [] }); }
if (OFF_BARS.length) console.log(`Quán ngừng nhận đặt bàn (status trong content/data.json): ${OFF_BARS.map(b => `${b.name} [${b.status}]`).join(', ')}.`);
blogIndex(); pages.push({ path: 'blog/', priority: '0.8' });
const postImgs = p => { const seen = new Set(); const out = [];
  const add = (src, alt) => { src = (src || '').replace(/^https?:\/\/[^/]+/, '').replace(new RegExp('^' + BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), '/'); if (!/^\/img\/(bars|ktv)\//.test(src) || seen.has(src)) return; seen.add(src); out.push({ src, alt, title: alt, caption: alt }); };
  add(p.cover, p.coverAlt);
  for (const m of (p.html || '').matchAll(/<img[^>]*?src="([^"]+)"[^>]*?alt="([^"]*)"/g)) add(m[1], m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
  return out; };
POSTS.forEach((p, i) => { postPage(p, i); pages.push({ path: p.path, lastmod: p.updated, priority: '0.8', images: [...postCrops(p).map(c => ({ src: c.src, alt: c.alt, title: c.alt, caption: c.alt })), ...postImgs(p)] }); });
homePage(); // sau trang tổng hợp và trang quán: ảnh chính trang chủ/trang app không lấy mất ảnh của trang tổng hợp
badgePage(); pages.push({ path: 'huy-hieu/', priority: '0.3' });
aboutPage(); pages.push({ path: 'gioi-thieu/', priority: '0.5' });
tcPage(); pages.push({ path: 'diem-topchill/', priority: '0.4' });
editorPage();
adminPage();
{ // trang so sánh mẫu bìa (nội bộ, noindex)
  const src = fs.readFileSync(path.join(ROOT, 'src/mau-bia.html'), 'utf8').replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '');
  const i = src.indexOf('</style>') + 8;
  write('mau-bia/index.html', '<!doctype html>\n<html lang="vi">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<link rel="icon" href="' + href('icon.svg') + '" type="image/svg+xml">\n' + src.slice(0, i) + '\n</head>\n<body>\n' + src.slice(i) + '\n</body>\n</html>\n');
}
for (const p of pages) if (!p.images && HUB_IMGS.has(p.path)) p.images = HUB_IMGS.get(p.path); // sitemap ảnh: trang chủ, trang app, trang tiện ích
misc(pages);
write('_headers', `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'none'
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin

/assets/*
  Cache-Control: public, max-age=86400

/*.png
  Cache-Control: public, max-age=604800

/viet-bai/*
  X-Robots-Tag: noindex, nofollow

/quan-ly/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
`);
await makeThumbs();
await minifyAll();
console.log(`Đã build: ${CITIES.length} trang thành phố, ${BARS.length} trang bar, ${POSTS.length} bài viết. Lập chỉ mục: ${INDEX ? 'BẬT' : 'TẮT (demo)'}.`);
if (AN_LOG) { fs.writeFileSync(process.env.AN_SO_NHA_LOG, JSON.stringify(AN_LOG, null, 1)); console.log(`Ẩn số nhà (lưới an toàn): bỏ ${AN_LOG.length} cụm, ghi ở ${process.env.AN_SO_NHA_LOG}.`); }
