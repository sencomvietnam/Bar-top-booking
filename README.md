# TopChill.vn – đặt bàn bar, club, lounge toàn quốc

Web đang chạy: https://topchill.vn/ (cho Google lập chỉ mục).

- **App đặt bàn** (trang chủ, `/kham-pha/`): lọc quán theo thành phố, loại hình; khách gọi, nhắn Zalo hoặc để lại số để tổng đài giữ bàn.
- **Trang tĩnh**: 12 thành phố, trang danh mục theo loại hình và khu vực, trang từng quán, karaoke Hà Nội, blog Cẩm nang. Số trang đổi theo dữ liệu, xem dòng "Đã build" khi chạy build.
- **Khu viết bài**: `/viet-bai/`.

## Dữ liệu quán

- Nguồn duy nhất: `content/data.json`. Thông tin tổng hợp từ nguồn công khai và có thể thay đổi; quán nào chưa xác minh giờ hoặc giá thì trang ghi rõ, khách gọi tổng đài để hỏi.
- Không đăng số sao hay số lượt đánh giá của khách khi không có nguồn. "Điểm TopChill" là điểm biên tập, cách chấm ghi ở `/diem-topchill/`.
- Trang web chỉ hiện khu vực. Địa chỉ chính xác do tổng đài gửi khi khách gọi hoặc nhắn Zalo.
- 18 quán có `demo: true` là dữ liệu mẫu từ bản dựng đầu, để `hidden: true` nên không lên web. Quán có `status` (đóng cửa, tạm nghỉ, đổi tên) không nằm trong danh sách đặt bàn.

## Cấu trúc

```
content/data.json               Dữ liệu quán (một nguồn duy nhất)
content/blog/*.md               Bài viết
content/img/                    Ảnh gốc
src/app.html                    App đặt bàn; build đưa dữ liệu quán vào
src/build.mjs                   Bộ build: node src/build.mjs
src/seo-data.mjs                Nội dung riêng từng thành phố
src/seo/tra-loi-nhanh.json      Title, mô tả, câu mở và hỏi đáp của trang danh mục
src/seo/bar-title-meta.json     Title, mô tả riêng từng trang quán
src/seo/hub-seo.json            Danh sách quán chỉ định cho trang danh mục
src/seo/noindex-s3.txt          Trang quán để noindex, bỏ khỏi sitemap và llms.txt
src/site.css, src/look.css      Giao diện
src/config.json                 Tên miền, tổng đài, bật/tắt lập chỉ mục
public/                         Icon, manifest
```

Các thư mục `bar-*/`, `bar/`, `blog/`, `assets/`, `index.html`, `sitemap.xml`, `llms.txt` do build sinh ra. Không sửa tay.

GitHub Actions tự chạy build khi có thay đổi trong `content/`, `src/`, `public/`, rồi đưa lên web. Mỗi lần chỉ gộp một PR, chờ lượt dựng trước xong rồi mới gộp tiếp.

`SEO.md` là tài liệu của giai đoạn đầu, số liệu trong đó đã cũ.
