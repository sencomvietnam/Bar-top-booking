# TopChill.vn – ghi chú cho phiên Claude Code

## TẠM DỪNG đăng bài Cẩm nang mới (từ 07/12/2026)

Theo chiến lược SEO TopChill 07/12/2026 → 20/01/2027 (mã việc K29), web **tạm dừng đăng bài blog mới**.
Phòng SEO sẽ gộp, sửa các bài đã có theo bảng của Biên tập trước khi viết tiếp.

Nếu phiên này là **phiên viết bài tự động hằng ngày** (theo `content/HUONG_DAN_VIET_BAI.md`):

- Không tạo file mới trong `content/blog/`, không sửa bài đã có, không commit, không push.
- Kết thúc phiên và ghi một dòng: "Lịch viết bài TopChill đang tạm dừng theo CLAUDE.md (K29)".

Cập nhật 23/12/2026: theo yêu cầu viết bài mới liên tục, **phòng SEO TopChill** đăng lại bài mới (ít nhất 3 bài/ngày,
qua chấm chéo, thêm slug vào `blogFreeze.allow`). Phiên viết tự động hằng ngày kiểu cũ vẫn tạm dừng như trên.

Bản build cũng đang chặn: bài có `date` sau `blogFreeze.after` trong `src/config.json` không được đăng,
trừ slug có trong `blogFreeze.allow`. Chỉ phòng SEO TopChill thêm slug vào danh sách này.
Bài có `date` sau hôm nay (giờ Việt Nam) chờ đến đúng ngày, bản build 0h05 hằng ngày sẽ đăng.
