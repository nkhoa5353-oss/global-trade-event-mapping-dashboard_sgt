# SaigonTrade · Bản đồ sự kiện thương mại

Dashboard tiếng Việt dùng HTML, CSS và JavaScript thuần. Node.js xác thực qua Odoo, cấp phiên JWT và đọc sự kiện từ MongoDB. Bản đồ được đóng gói sẵn.

## Chạy trên máy

Cần Node.js 22 trở lên, npm và Docker Compose. Để chạy trên một máy mới, chép tệp mẫu cục bộ `events.json.gz` vào `private/data/source/`, hoặc đặt trực tiếp tệp `events.json` ở đó. Mở Terminal tại thư mục dự án, sau đó chạy:

```sh
npm ci
npm run setup:local
npm run db:up
npm run data:restore
npm run data:import
npm start
```

Mở [SaigonTrade](http://127.0.0.1:8080) và đăng nhập bằng tài khoản [Odoo](http://127.0.0.1:8070/odoo). Cấu hình mẫu dùng Odoo database `sgt_odoo_01`. Chỉnh `ODOO_DB` và `ODOO_URL` trong `private/config/.env.local` nếu cài đặt khác. MongoDB dùng cổng loopback 27018 và lưu vào Docker volume `saigontrade_event_data`.

## Xác thực và tải dữ liệu

Odoo xác thực mật khẩu. SaigonTrade cấp JWT trong cookie HttpOnly và kiểm tra chữ ký, hạn dùng, phiên nội bộ và phiên Odoo trước khi trả dữ liệu. Đăng xuất thu hồi phiên. Khởi động lại Node yêu cầu đăng nhập lại. Xem [README máy chủ](docs/server.md) để biết chi tiết và cấu hình HTTPS.

Dashboard tải toàn bộ sự kiện từ `GET /api/events?format=compact` bằng một phản hồi JSON. Máy chủ tái sử dụng bản Zstandard, Brotli hoặc gzip được tạo sẵn, tùy khả năng trình duyệt và dung lượng bản nén. Trình duyệt giữ dữ liệu dạng gọn và dựng chi tiết khi lọc. Trong cùng tab, dữ liệu đã giải nén có thể dùng lại trong 5 phút nếu phiên đăng nhập và phiên bản sự kiện còn khớp. Bản JSON nguồn có dung lượng gần 500 MiB.

## Sử dụng dashboard

Trên cửa sổ rộng và đủ cao, địa cầu lấp phần chiều cao còn lại và cột bộ lọc cuộn riêng khi cần. Trên cửa sổ hẹp, bộ lọc chuyển xuống dưới bản đồ và trang cuộn dọc.

- Bấm điểm đỏ để điền địa điểm, đưa bản đồ tới vùng tương ứng và mở dải loại sự kiện. Mũi ghim chỉ tọa độ và số trên ghim là tổng số sự kiện tại địa điểm. Màu nền giúp phân biệt các quốc gia chung đường biên.
- Chọn địa điểm trong danh sách sẽ xoay địa cầu từ từ tới vị trí đã chọn. Dashboard tôn trọng thiết lập giảm chuyển động của hệ điều hành. Cuộn chuột để thu phóng. Kéo để xoay địa cầu hoặc dùng phím mũi tên khi địa cầu có tiêu điểm. Ghim đi theo tọa độ và ẩn ở mặt khuất. Cũng có thể dùng nút +/− hoặc bấm **Toàn cầu** để trở về khung nhìn ban đầu.
- Chọn loại sự kiện, sau đó chọn kỳ sự kiện theo tên và ngày. Danh sách doanh nghiệp lấy từ đúng kỳ đó. Hồ sơ hiển thị vai trò, sản phẩm, gian/phòng và ngày tham gia của doanh nghiệp.
- Khi đổi một trường, các trường phụ thuộc bên dưới được xóa. Khi chuyển tab, vị trí bản đồ, bộ lọc và hồ sơ của từng tab được khôi phục trong phiên trang. Tải lại trang sẽ tạo lại tab đầu tiên.

## Nhập và cập nhật dữ liệu

Chỉnh `private/data/source/events.json`. Mỗi nơi tổ chức có tọa độ và ID riêng, kể cả khi nhiều nơi ở cùng một thành phố. Một sự kiện kéo dài nhiều ngày có một bản ghi. Dùng bản ghi riêng cho từng kỳ tổ chức. Giữ `npm run data:watch` chạy để theo dõi và tự nhập sau khi lưu tệp, hoặc chạy `npm run data:import` thủ công. Bản mới được phục vụ khi có ít nhất 10 sự kiện thêm, sửa hoặc xóa so với bản đang hoạt động.

| Mảng | Trường bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `places` | `id, country, city, venue, lat, lon` | Địa điểm thực tế. Tọa độ WGS84 dạng số thập phân, vĩ độ từ −90 đến 90 và kinh độ từ −180 đến 180. |
| `companies` | `id, name, country, sector, products` | Hồ sơ cơ bản của doanh nghiệp. |
| `events` | `id, placeId, type, name, start, end, participants` | Kỳ sự kiện. `placeId` phải tồn tại trong `places`. Thêm `source` dạng URL HTTPS nếu có nguồn lịch. |
| `events[].participants` | `companyId, role, location, from, to` | Doanh nghiệp trong kỳ sự kiện. `location` là tên phòng hoặc mã gian. `companyId` phải tồn tại trong `companies`. |

ID phải là chuỗi duy nhất trong mỗi mảng. Một doanh nghiệp xuất hiện tối đa một lần trong danh sách của mỗi kỳ. Các ngày dùng định dạng `YYYY-MM-DD` theo lịch địa phương. Phải thỏa `start ≤ from ≤ to ≤ end`. Dùng cùng một chuỗi `type` cho những sự kiện thuộc cùng loại. Bộ mẫu có tám loại sự kiện, gồm triển lãm, kết nối, hội thảo, hội nghị, hội chợ, đào tạo, trình diễn và xúc tiến thương mại.

Dữ liệu mẫu gồm 1.000.000 kỳ tại 33 địa điểm thực, có nhiều loại sự kiện và nhiều kỳ cùng loại tại một địa điểm. FHA 2025, FHA 2027 và Ambiente 2025 có nguồn của ban tổ chức trong dữ liệu. Các lịch còn lại là kịch bản mô phỏng theo ngành, địa điểm và mùa tổ chức, trải từ năm 2014 đến 2035. Tất cả hồ sơ doanh nghiệp, gian hàng và lịch tham gia đều là dữ liệu mô phỏng. Các tọa độ mẫu chỉ vị trí gần đúng của nơi tổ chức.

## Hướng dẫn theo phần

- [Hiệu năng tải một triệu sự kiện, cache và số đo trên Edge](docs/performance.md)
- [Giao diện, địa cầu và vai trò các tệp frontend](public/README.md)
- [Dữ liệu sự kiện và quan hệ giữa các bản ghi](docs/data.md)
- [Máy chủ, cấu hình Odoo và các API](docs/server.md)

## Cấu trúc dự án

```text
saigontrade/
├── docs/                    Hướng dẫn dữ liệu, máy chủ và hiệu năng
├── infra/docker/            Compose và script khởi tạo MongoDB
├── private/
│   ├── auth/                Xác thực Odoo và JWT
│   ├── config/              Cấu hình cục bộ, gồm .env.local
│   ├── data/
│   │   ├── source/          events.json để nhập dữ liệu
│   │   └── runtime/         Metadata, nhật ký và các tệp nén được tạo khi chạy
│   ├── database/            Kết nối và nhập dữ liệu vào MongoDB
│   └── http/                Định tuyến HTTP và API
├── public/                  HTML, CSS, JavaScript và tài nguyên địa cầu
├── server.js                Điểm khởi động Node.js
├── package.json             Lệnh chạy và khai báo thư viện
├── package-lock.json        Phiên bản thư viện đã khóa
└── README.md
```

`events.json.gz` là bản nén của bộ mẫu cục bộ. `npm run data:restore` giải nén thành tệp đầu vào `events.json` và giữ nguyên tệp đang có. Dữ liệu mà ứng dụng truy vấn nằm trong Docker volume `saigontrade_event_data`. Tệp bản đồ `public/assets/world.json` chứa đường biên Natural Earth, qua [World Atlas](https://github.com/topojson/world-atlas).

## Khi gặp lỗi

- **Không kết nối được Odoo.** Kiểm tra Docker hoặc dịch vụ Odoo đang chạy và đường dẫn `http://127.0.0.1:8070/odoo` mở được từ cùng máy chạy Node.
- **Odoo chưa xác thực tài khoản.** Kiểm tra tên database, mật khẩu, quyền tài khoản và yêu cầu MFA/SSO của Odoo.
- **Không tải được dữ liệu.** Kiểm tra MongoDB đang chạy và đã chạy `npm run data:import`.
- **EADDRINUSE.** Cổng đang dùng bởi ứng dụng khác. Chạy `PORT=8081 node server.js` và mở cổng mới.
