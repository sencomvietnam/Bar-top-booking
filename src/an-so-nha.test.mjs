/* Phép thử lưới ẩn số nhà. Chạy: npm test (vài giây, không cần dựng web).
   Địa chỉ thật phải bị ẩn; ngày tháng và tên quán có số phải còn nguyên. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeAnSoNha } from './an-so-nha.mjs';

const DATA = JSON.parse(fs.readFileSync(new URL('../content/data.json', import.meta.url), 'utf8'));
const TEN = [...DATA.bars, ...DATA.ktv].map(b => b.name);
const NOI = ['Hà Nội', 'TP. Hồ Chí Minh', 'Sài Gòn', 'Đà Nẵng', 'Nha Trang', 'Phú Quốc', 'Hạ Long', 'Huế', 'Đà Lạt', 'Vũng Tàu', 'Hải Phòng', 'Cần Thơ', 'Bình Dương'];
const loc = t => { const log = []; return { ra: makeAnSoNha(TEN, log, null, NOI)(t), cat: log.map(x => x.cut) }; };
const giu = t => assert.deepEqual(loc(t), { ra: t, cat: [] });
const an = (t, cum, ra) => { const k = loc(t); assert.deepEqual(k.cat, [cum]); if (ra !== undefined) assert.equal(k.ra, ra); };

test('ba mẫu từng bị cắt nhầm: giữ nguyên', () => {
  giu('<p>Tính đến sáng 25/12/2026 Hà Nội chưa công bố điểm bắn pháo hoa.</p>');
  giu('<p>INK 360 Phú Quốc mở từ 17:00.</p>');
  giu('<p>Sky 21 Đà Nẵng nhìn ra biển Mỹ Khê.</p>');
});

test('ngày đủ dd/mm/yyyy: giữ, đứng trước chữ gì cũng vậy', () => {
  for (const t of ['Cập nhật 1/1/2027 Đà Lạt', 'Lịch 30/04/2027 Vũng Tàu', 'Lịch 24–25/12/2026 Hà Nội', 'Lịch 31/12/2026 – 1/1/2027 Huế', 'Sáng 25/12/2026 Vincom đông khách']) giu(t);
});

test('ngày dd/mm: giữ khi có từ chỉ thời gian đứng trước và địa danh đứng sau', () => {
  for (const t of ['Sáng 1/1 Đà Nẵng vắng', 'Dịp 30/4 Vũng Tàu đông', 'Lễ 2/9 Nha Trang kín bàn', 'Countdown 31/12 Sài Gòn', 'Đêm 24/12 Hà Nội']) giu(t);
});

test('7 địa chỉ thật đang bị ẩn trên web: vẫn ẩn', () => {
  an('nằm trong hẻm 175 Phạm Ngũ Lão, Quận 1, với thiết kế', 'hẻm 175 Phạm Ngũ Lão', 'nằm trong Quận 1, với thiết kế');
  an('speakeasy tại 14 Tôn Thất Đạm, Quận 1, hoạt động', '14 Tôn Thất Đạm', 'speakeasy tại Quận 1, hoạt động');
  an('nằm trong hẻm 42 Lê Lợi, khu phố Tây Huế', 'hẻm 42 Lê Lợi');
  an('nằm trong hẻm 21 Ngô Gia Tự, trung tâm Huế', 'hẻm 21 Ngô Gia Tự');
  an('nằm trong hẻm 21 Ngô Gia…', 'hẻm 21 Ngô Gia');
  an('bình dân tại số 25 đường Vĩnh Phú 41, phường Lái Thiêu', 'số 25 đường Vĩnh Phú 41', 'bình dân tại phường Lái Thiêu');
  an('quán ở số 78 đường Hạ Long, Bãi Cháy', 'số 78 đường Hạ Long', 'quán ở Bãi Cháy');
});

test('số nhà giống ngày tháng hoặc đứng cạnh ngày, tên quán: vẫn ẩn', () => {
  an('Quán ở 21/4 Ngô Gia Tự, trung tâm Huế', '21/4 Ngô Gia Tự');
  an('Mở cửa sáng 21/4 Ngô Gia Tự', '21/4 Ngô Gia Tự');
  an('Quán ở 21/4 Hạ Long, Bãi Cháy', '21/4 Hạ Long');           // đường Hạ Long, không phải ngày 21/4
  an('Quán ở số 12/5 Đà Nẵng, Hải Phòng', 'số 12/5 Đà Nẵng');
  an('Quán ở 64 Hạ Long.', '64 Hạ Long', 'Quán.');
  an('Sáng 25/12/2026 hẻm 42 Lê Lợi đông khách', 'hẻm 42 Lê Lợi');
  an('Ngày 25/12/2026, 14 Tôn Thất Đạm đóng cửa', '14 Tôn Thất Đạm');
  an('Sky 21 Đà Nẵng, 216 Võ Nguyên Giáp', '216 Võ Nguyên Giáp', 'Sky 21 Đà Nẵng');
  an('Sky 21/4 Trần Phú', '21/4 Trần Phú');
  an('Sky 215 Trần Phú', '215 Trần Phú');
});

test('tên tắt ghi tay không trùng số nhà của quán', () => {
  for (const [tat, so] of [['INK 360', 360], ['Sky 21', 21]]) {
    const q = DATA.bars.filter(b => b.name.startsWith(tat + ' '));
    assert.ok(q.length, `không còn quán ${tat} trong data.json`);
    for (const b of q) assert.doesNotMatch(b.addr || '', new RegExp(`(?:^|,\\s*|số\\s+)${so}\\s+\\p{Lu}`, 'u'));
  }
});
