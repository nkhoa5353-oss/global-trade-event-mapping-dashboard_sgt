# Hiệu năng tải một triệu sự kiện

Dashboard hiện nhận **1.000.000 sự kiện trong một lần gọi API** dưới dạng JSON gọn. Lượt tải đầu dùng file nén đã tạo sẵn trên máy chủ. Khi tải lại trong cùng tab trong vòng 5 phút, trình duyệt có thể dùng dữ liệu đã giải nén trong IndexedDB nếu phiên đăng nhập và phiên bản dữ liệu còn khớp.

## Luồng dữ liệu hiện tại

1. **Xác thực.** Odoo kiểm tra tài khoản. SaigonTrade cấp JWT trong cookie HttpOnly. Khi mở dashboard, `GET /api/session` kiểm tra phiên và trả phiên bản dữ liệu đang hoạt động.
2. **Tạo bộ cache.** MongoDB lưu địa điểm, doanh nghiệp và sự kiện. Khi đủ ngưỡng 10 sự kiện thêm, sửa hoặc xóa so với bản đang dùng, máy chủ tạo cache cho bản mới. Bản cũ được lưu dưới dạng JSON đầy đủ nén gzip trong MongoDB GridFS và kiểm tra trước khi dọn khỏi các collection đang phục vụ.
3. **Tải lần đầu.** Dashboard gọi `GET /api/events?format=compact`. Máy chủ chọn file Zstandard, Brotli hoặc gzip dựa trên khả năng phía nhận. Nếu có nhiều lựa chọn được ưu tiên như nhau, máy chủ chọn file nhỏ nhất. Máy chủ gửi file sẵn có qua HTTP. Trình duyệt tự giải nén theo `Content-Encoding`.
4. **Hiển thị.** Dashboard đọc JSON, lập chỉ mục theo địa điểm và loại sự kiện, rồi hiển thị ghim. Khi người dùng lọc, giao diện chỉ sắp xếp nhóm được chọn và giải mã hồ sơ chi tiết khi cần.
5. **Tải lại.** Dashboard kiểm tra phiên và phiên bản dữ liệu trước. Nếu mục trong IndexedDB còn hạn 5 phút và khớp, dashboard nạp lại dữ liệu đã giải nén mà không gọi API sự kiện. Khi phiên bản đổi, cache hết hạn hoặc trình duyệt không cho lưu, dashboard tải dữ liệu từ máy chủ. Đăng xuất xóa cache của tab.

Tệp cache phía máy chủ nằm trong `private/data/runtime/v1/<phiên-bản>/`. Metadata của bản đang hoạt động nằm ở `private/data/runtime/metadata.json`. Nhật ký thay đổi nằm ở `private/data/runtime/changes.jsonl`.

## Kích thước của bộ hiện tại

| Bản dữ liệu | Kích thước |
| --- | ---: |
| JSON đầy đủ, sau giải nén | 505,7 MB |
| JSON gọn cho dashboard, sau giải nén | 177,5 MB |
| JSON gọn, gzip | 25,7 MB |
| JSON gọn, Brotli | 21,2 MB |
| JSON gọn, Zstandard mức 19 | 16,4 MB |

Các số trên dùng MB thập phân. Zstandard nhỏ hơn Brotli khoảng **22,5%** trên bộ này. Trong phép đo tạo cache, Brotli mất khoảng **4,2 giây** và Zstandard mức 19 mất khoảng **90 giây**. Đây là thời gian chuẩn bị file khi công bố dữ liệu, còn các lượt tải đọc lại file đã có.

## Số đo khi đăng nhập thật

Đo bằng **Microsoft Edge ở chế độ headless**, với SaigonTrade thật tại [localhost:8080](http://127.0.0.1:8080/) và đăng nhập qua Odoo. Edge nhận đúng bản Zstandard 16,4 MB và dashboard nhận đủ 1 triệu bản ghi.

| Phép đo | Kết quả | Phạm vi đo |
| --- | ---: | --- |
| Từ khi bấm đăng nhập đến khi dashboard hiện dữ liệu | 2,0 giây | Gồm đăng nhập Odoo, tải trang, nhận dữ liệu, đọc JSON và dựng bản đồ |
| Đọc thân phản hồi trong lượt mở dashboard | 0,40 giây | Gồm truyền dữ liệu và giải nén HTTP |
| Đọc dữ liệu đã giải nén vào bộ đệm trong một lượt chẩn đoán riêng | 0,48 giây | Gồm nhận phản hồi, giải nén và tạo bộ đệm phía trình duyệt |
| Chuyển bộ đệm UTF-8 thành chuỗi trong lượt chẩn đoán | 0,51 giây | Đo bằng `TextDecoder` |
| Đọc chuỗi JSON thành dữ liệu trong lượt chẩn đoán | 0,52 giây | Đo bằng `JSON.parse` |

Các hàng thuộc hai phép đo khác nhau. Thời gian của lượt mở dashboard không được tính bằng cách cộng tất cả các hàng. Phép đo qua HTTP chưa tách riêng thời gian CPU dùng để giải nén. Bản Edge dùng trong lần thử chưa hỗ trợ đo trực tiếp bằng `DecompressionStream('zstd')`.

Trong các lượt thử cache riêng, IndexedDB tránh gửi lại file qua mạng nhưng vẫn mất thời gian đọc dữ liệu cục bộ. Kết quả quan sát khoảng **0,8–1,7 giây** trên máy thử. Các số đo trên dùng localhost. Đường truyền qua Cloudflare hoặc thiết bị khác sẽ có thời gian khác.

## Vì sao có thể tối ưu thêm

Lượt chẩn đoán cho thấy chuyển UTF-8 và đọc JSON mất tổng cộng khoảng **1 giây**. Phương án tiếp theo là **đóng dữ liệu theo cột dạng nhị phân**. Mỗi cột như địa điểm, loại hoặc ngày có thể đọc bằng mảng số. Trình duyệt vẫn nhận đủ một triệu sự kiện trong một phản hồi, lọc theo các cột và chỉ đọc tên, doanh nghiệp hoặc hồ sơ của các dòng cần hiển thị.

**Định dạng nhị phân mới là phương án đề xuất.** Bản đang chạy vẫn dùng JSON gọn. Nếu triển khai nhị phân, cần so sánh trên cùng bộ dữ liệu và cùng trình duyệt theo ba số đo: dung lượng tải, thời gian đọc dữ liệu trong trình duyệt, và thời gian đến lúc người dùng lọc được.

## Tệp mã liên quan

| Tệp | Vai trò |
| --- | --- |
| `private/data/cache.js` | Tạo JSON gọn, nén và ghi thông tin các bản cache |
| `private/data/events-store.js` | Chọn bản nén, gửi phản hồi HTTP và xử lý ETag |
| `private/data/revisions.js` | Tính chênh lệch, kích hoạt bản mới và lưu bản cũ |
| `public/js/event-cache.js` | Lưu và đọc dữ liệu đã giải nén trong IndexedDB |
| `public/js/event-data.js` | Lập chỉ mục, sắp xếp nhóm đã chọn và giải mã hồ sơ sự kiện |
| `public/js/app.js` | Chọn cache hoặc tải từ API, rồi cập nhật địa cầu và bộ lọc |
