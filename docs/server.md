# Máy chủ, MongoDB và JWT

`server.js` ở thư mục gốc nạp `private/config/.env.local` rồi khởi động máy chủ tại `127.0.0.1:8080`. Chạy `npm run setup:local` để tạo cấu hình cục bộ và các khóa ngẫu nhiên. Giữ tệp cấu hình riêng tư.

| Biến | Vai trò |
| --- | --- |
| `SAIGONTRADE_ENV_FILE` | Đường dẫn đến tệp cấu hình nếu lưu ngoài thư mục dự án. |
| `EVENTS_SOURCE_PATH` | Tệp nguồn nếu cần dùng một JSON khác; mặc định `private/data/source/events.json`. |
| `DATA_CACHE_DIR` | Thư mục cho cache, metadata và nhật ký. Mặc định `private/data/runtime`. |
| `PORT` | Cổng dashboard, mặc định 8080. |
| `ODOO_URL` | Địa chỉ gốc Odoo, mặc định `http://127.0.0.1:8070`. |
| `ODOO_DB` | Database Odoo cố định. Bỏ trống để hiện trường nhập tại trang đăng nhập. |
| `MONGO_DB` | Tên database sự kiện, mặc định `saigontrade`. |
| `MONGO_URL` | Kết nối MongoDB bằng tài khoản đọc của ứng dụng. |
| `MONGO_IMPORT_URL` | Kết nối MongoDB bằng tài khoản đọc/ghi khi nhập dữ liệu. |
| `MONGO_PORT` | Cổng MongoDB trên máy cục bộ, mặc định 27018. |
| `JWT_SECRET` | Khóa ngẫu nhiên để ký JWT, ít nhất 32 byte. |
| `COOKIE_SECURE` | Đặt `1` khi dashboard được truy cập qua HTTPS, kể cả khi dùng Cloudflare Tunnel. |

Docker Compose giới hạn cổng MongoDB ở loopback và lưu dữ liệu trong volume. Lệnh khởi tạo Mongo tạo tài khoản chỉ đọc cho dashboard và tài khoản ghi cho công cụ nhập. Các tài khoản được tạo lần đầu khi volume còn trống. Giữ lại cấu hình tương ứng với volume đó để lần chạy sau dùng đúng thông tin kết nối.

## Điều khiển MongoDB

Từ thư mục gốc, chạy `npm run db:up` để khởi động MongoDB hoặc `npm run db:status` để xem trạng thái. Các lệnh đọc `infra/docker/compose.yaml` và `private/config/.env.local`. Script `infra/docker/mongo/init.js` tạo tài khoản lần đầu khi volume trống. Các lần khởi động lại sử dụng volume đã có.

## Phiên đăng nhập và API

Odoo xác thực tài khoản và cấp phiên upstream. Node ký JWT bằng HS256 và xác minh chữ ký, issuer, audience, hạn dùng, ID phiên và người dùng. JWT không chứa mật khẩu hay cookie Odoo. JWT được gửi trong cookie HttpOnly, SameSite=Strict. Phiên tồn tại tối đa 8 giờ và bị thu hồi khi đăng xuất hoặc khi khởi động lại Node. API kiểm tra lại phiên Odoo trước khi trả dữ liệu.

| Đường dẫn | Vai trò |
| --- | --- |
| `GET /` | Mở dashboard khi có phiên hoặc chuyển đến `/login`. |
| `GET /login` | Phục vụ trang đăng nhập. |
| `GET /api/config` | Báo giao diện có cần hiện ô database. |
| `POST /api/login` | Xác thực với Odoo và đặt cookie JWT. |
| `GET /api/session` | Kiểm tra JWT và phiên Odoo, trả tên tài khoản, khóa phân vùng cache theo phiên và phiên bản dữ liệu đang phục vụ. |
| `GET /api/events` | Kiểm tra phiên rồi trả toàn bộ JSON tương thích từ cache. |
| `GET /api/events?format=compact` | Trả bản gọn dùng cho dashboard, hỗ trợ Zstandard/Brotli/gzip và ETag. |
| `GET /api/events/metadata` | Trả metadata của bản đang hoạt động sau khi kiểm tra phiên. |
| `POST /api/logout` | Thu hồi phiên dashboard và yêu cầu Odoo hủy phiên. |

Xem [README khởi động](../README.md) và [README nhập dữ liệu](data.md).
