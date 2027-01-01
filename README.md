# Tata’s Planner

Digital planner kiêm nhật ký của Tata, chạy trên iPad, Mac và điện thoại. Web app tĩnh, không cần build, ghi được khi mất mạng, đồng bộ qua Supabase.

Repo này công khai: chỉ chứa code, không để dữ liệu, email hay khóa bí mật ở đây.

| File | Vai trò |
|---|---|
| `store.js` | Dữ liệu trên máy (IndexedDB), đồng bộ, trộn khi hai máy cùng sửa, đăng nhập |
| `app.js` | Các mục: Trang chủ, Nhật ký (Ngày, Tuần, Tháng, Năm), Học tập, Thói quen, Sức khỏe, Tài chính, Mục tiêu, Chuyến đi, Thư viện, Ghi chú |
| `editor.js` | Trình soạn note (TipTap), lưu bằng Markdown |
| `vendor.js` | TipTap và supabase-js đóng gói sẵn. Tạo lại: `cd tools && npm i && npm run vendor` |
| `sw.js` | Mở được khi mất mạng. Đổi số `CACHE` khi sửa danh sách file |
| `supabase/migrations` | Bảng, luật kiểm tra và luật khóa |

## Dữ liệu

- `items`: mỗi thói quen, lần đánh dấu, nhật ký, note, sách, khóa học, mục tiêu là một dòng. Xóa là đặt `deleted_at`, không ai có quyền xóa hẳn.
- `metrics`: mỗi ngày mỗi loại một số (cân nặng, năng lượng, phút học, và số từ Apple Health).
- Phím tắt iPhone gửi bước chân, tập luyện, giấc ngủ, cân nặng qua hàm `log_health` (mã riêng, chỉ ghi, không đọc). Số nhập tay luôn thắng.
- App chỉ gọi hàm `sync`. Dòng đã đổi trên máy chủ không bị ghi đè, app nhận về và tự trộn.
- Chỉ email trong `private.owner` vào được. Token của ứng dụng ngoài (Claude, đợt 2) hiện bị chặn hoàn toàn.

## Cài lần đầu trên Supabase

1. Chạy các file trong `supabase/migrations` theo thứ tự.
2. `insert into private.owner (email) values ('email-cua-tata');`
3. Authentication → Users → Add user: tạo tài khoản với email đó và một mật khẩu.
4. Authentication → Sign In / Providers: tắt đăng ký mới và đăng nhập ẩn danh.

## Kiểm thử

Cần Postgres ở `postgres://postgres@localhost:5499/` (hoặc đặt biến `PG`) và Playwright.

```
cd tools && npm i && npm i --no-save playwright && npm test
```

Icon: [Streamline](https://www.streamlinehq.com) Freehand và Plump, CC BY 4.0, đã đổi màu. Phông: Playfair Display, Quicksand, Playwrite VN, giấy phép OFL.
