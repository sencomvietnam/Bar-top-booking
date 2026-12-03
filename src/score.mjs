// Điểm TopChill: điểm biên tập (thang 10) tính tự động từ dữ liệu thật của từng bar
// trong content/data.json. KHÔNG phải đánh giá của khách, không kèm số lượt đánh giá.
// Cách chấm được công bố tại trang /diem-topchill/ (build.mjs dựng từ TC_CRITERIA bên dưới).

export const TC_CRITERIA = [
  { k: 'space', name: 'Không gian', how: 'Loại hình (rooftop, beach club có view được cộng nhiều hơn), số ảnh thực tế, sức chứa, có khu VIP hoặc phòng riêng, có view hồ, sông, biển hoặc trên cao.' },
  { k: 'sound', name: 'Âm nhạc & giải trí', how: 'Loại hình (club, jazz bar có nhạc là trọng tâm), có thông tin thể loại nhạc, có DJ, ban nhạc sống, hệ thống âm thanh, ánh sáng, show diễn, xếp hạng quốc tế như DJ Mag.' },
  { k: 'price', name: 'Giá', how: 'Mức chi tối thiểu mỗi người: càng dễ chịu điểm càng cao. Cộng thêm nếu có ưu đãi khi đặt qua TopChill. Quán chưa công bố giá nhận điểm trung bình.' },
  { k: 'loc', name: 'Vị trí', how: 'Nằm ở khu trung tâm, phố đi chơi đêm của thành phố được điểm cao hơn. Cộng thêm nếu có số nhà rõ ràng, dễ tìm.' },
];

const r1 = x => Math.round(x * 10) / 10;
const cap = (x, hi) => r1(Math.min(hi, x));
const has = (s, re) => re.test(s);

const SPACE_TYPE = { 'Rooftop': .8, 'Beach club': .8, 'Lounge': .5, 'Club': .5, 'Jazz bar': .5, 'Cocktail bar': .4, 'Whisky bar': .4, 'Garden bar': .4, 'Pub': .2 };
const SOUND_TYPE = { 'Club': .8, 'Jazz bar': .8, 'Beach club': .6, 'Lounge': .4, 'Rooftop': .4, 'Pub': .3, 'Cocktail bar': .2, 'Whisky bar': .2, 'Garden bar': .2 };
const CENTRAL = /Quận 1\b|Bến Nghé|Bến Thành|Phạm Ngũ Lão|Nguyễn Thái Bình|Quận 3|Hoàn Kiếm|Ba Đình|Tây Hồ|Hải Châu|Sơn Trà|Lộc Thọ|Nha Trang|Trung tâm|Xuân Hương|chợ Đà Lạt|Phường 1|Phường 2|Thuận Hóa|Ninh Kiều|Bãi Cháy|Dương Đông|Bãi Trường|Thắng Tam|Bãi Sau|Hồng Bàng|Lê Chân|Ngô Quyền|Thủ Dầu Một/i;
const NEAR = /Quận 4|Quận 5|Quận 7|Bình Thạnh|Thảo Điền|Đống Đa|Hai Bà Trưng|Cầu Giấy|Ngũ Hành Sơn|Hồng Gai|Vũng Tàu|Đà Lạt|Huế|An Thới|Hải An|Phú Nhuận|Thuận An|Dĩ An|Bình Thủy/i;

export function tcScore(b) {
  if (b.verify) return null; // quán chưa xác minh / nghi đóng cửa: không chấm
  const f = b.facts || {};
  const text = [b.desc, b.music, ...(f.highlights || []), f.vip].filter(Boolean).join(' · ');
  const nImg = (b.images || []).length;

  let space = 7 + (SPACE_TYPE[b.type] || .3) + Math.min(nImg, 5) * .1;
  if (f.capacity >= 600) space += .6; else if (f.capacity >= 300) space += .4; else if (f.capacity >= 100) space += .2;
  if (f.vip) space += .3;
  if (f.privateRoom === true) space += .2;
  if (has(text, /view|tầng \d|rooftop|hồ |sông|biển|toàn cảnh|skyline/i)) space += .3;

  let sound = 7 + (SOUND_TYPE[b.type] || .3) + (b.music ? .3 : 0);
  const kw = [/\bDJ\b/i, /live|ban nhạc|nhạc sống|ca sĩ|acoustic/i, /âm thanh|loa|L-Acoustics|Funktion|Void|McCauley/i, /laser|LED|ánh sáng|CO2/i, /show/i];
  sound += Math.min(.75, kw.filter(re => has(text, re)).length * .25);
  if (has(text, /DJ Mag/i)) sound += .5;

  let price;
  const p0 = b.price && b.price[0];
  if (b.priceKnown === false || !p0) price = 7.8;
  else price = p0 <= 150 ? 9.2 : p0 <= 250 ? 8.9 : p0 <= 350 ? 8.6 : p0 <= 500 ? 8.2 : p0 <= 700 ? 7.8 : 7.4;
  if (b.partner !== false && b.deal > 0) price += .2;

  const where = `${b.area} ${b.addr || ''}`;
  let loc = CENTRAL.test(where) ? 9 : NEAR.test(where) ? 8.4 : 7.8;
  if (/\d/.test(b.addr || '')) loc += .3;

  const k = { space: cap(space, 9.8), sound: cap(sound, 9.8), price: cap(price, 9.6), loc: cap(loc, 9.6) };
  const s = r1((k.space + k.sound + k.price + k.loc) / 4);
  return { s, ...k };
}
