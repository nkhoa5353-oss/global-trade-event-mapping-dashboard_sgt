# Giao diện SaigonTrade

Các trang nằm trong `html/`, stylesheet trong `css/`, JavaScript trong `js/`, ảnh và dữ liệu bản đồ trong `assets/`.

## Các tệp

| Tệp | Vai trò |
| --- | --- |
| `html/login.html` | Trang `/login` với biểu mẫu tài khoản Odoo. |
| `css/login.css` | Bố cục, kích thước và màu của trang đăng nhập. |
| `js/login.js` | Nạp cấu hình database, gửi biểu mẫu và xử lý lỗi đăng nhập. |
| `css/base.css` | Màu nền, font, thanh thương hiệu và kiểu ô nhập dùng chung. |
| `js/api.js` | Hàm gửi và đọc phản hồi API cùng origin. |
| `html/index.html` | Trang dashboard với thanh tab, địa cầu, bộ lọc và hồ sơ. Nạp `js/globe.js` trước `js/app.js`. |
| `css/style.css` | Màu đỏ, trắng và than, bố cục thích ứng, hình ghim và vùng cuộn cho nội dung dài. |
| `js/event-cache.js` | Dùng IndexedDB để tái sử dụng dữ liệu đã giải nén theo tab, phiên và phiên bản trong 5 phút. |
| `js/event-data.js` | Lập chỉ mục bản JSON gọn và giải mã sự kiện được chọn. |
| `js/app.js` | Kiểm tra phiên dashboard và quản lý lựa chọn theo tab, cập nhật ghim và bộ lọc và điều khiển camera. |
| `js/globe.js` | Đọc TopoJSON, chiếu tọa độ lên mặt cầu, vẽ bề mặt và đường biên bằng WebGL hoặc Canvas. |
| `assets/earth.jpg` | Ảnh bề mặt Trái Đất trích từ file địa cầu tham chiếu. |
| `assets/world.json` | Đường biên Natural Earth ở dạng TopoJSON qua World Atlas. Các chỉ số trong từng quốc gia trỏ vào những đoạn ở mảng `arcs` cấp ngoài. |

## Luồng giao diện

Mỗi tab giữ địa điểm, loại, sự kiện, doanh nghiệp, và góc nhìn riêng. Đổi một bộ lọc sẽ xóa những lựa chọn phụ thuộc bên dưới nó. Chọn địa điểm từ bộ lọc hoặc ghim sẽ xoay quả cầu đến tọa độ tương ứng.

Hồ sơ doanh nghiệp cuộn bên trong khung khi nội dung dài.

Xem [README chính](../README.md) để chạy dự án, [README dữ liệu](../docs/data.md) để chỉnh dữ liệu và [README máy chủ](../docs/server.md) để cấu hình Odoo.
