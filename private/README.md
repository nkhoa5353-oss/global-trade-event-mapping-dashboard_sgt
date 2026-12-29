# Tệp nội bộ của máy chủ

| Thư mục | Vai trò |
| --- | --- |
| `http/` | Máy chủ HTTP và định tuyến API. |
| `auth/` | Đăng nhập Odoo, ký và kiểm tra JWT, quản lý phiên. |
| `config/` | Nạp cấu hình và tạo thông tin kết nối cục bộ. |
| `database/` | Kết nối, khởi tạo MongoDB và nhập các bản sự kiện. |
| `data/` | Tệp sự kiện, bộ sinh dữ liệu, đọc JSON theo luồng, watcher, metadata, nhật ký và cache. |

`data/cache.js` tạo bản nén từ MongoDB. `data/revisions.js` tính chênh lệch giữa phiên bản, ghi nhật ký và lưu bản cũ bằng GridFS khi đủ ngưỡng. `data/events-store.js` trả bản cache qua API đã xác thực. Các tệp sinh khi chạy nằm trong `data/runtime/`.

Xem [cấu hình máy chủ](../docs/server.md) và [quy trình dữ liệu](../docs/data.md).
