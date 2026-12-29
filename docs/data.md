# Dữ liệu của SaigonTrade

## Tệp và quan hệ

Bản nén mẫu `private/data/source/events.json.gz` được giữ tại máy nguồn. Sau khi clone, chép bản nén vào vị trí tương ứng rồi chạy `npm run data:restore` để tạo `events.json` trước khi nhập MongoDB. Lệnh giữ nguyên tệp JSON nếu đã có.

- `private/data/source/events.json` chứa ba mảng `places`, `companies` và `events`.
- `places` lưu ID, nước hoặc khu vực, thành phố, tên địa điểm và tọa độ WGS84. Vĩ độ `lat` nằm trong [−90, 90]. Kinh độ `lon` nằm trong [−180, 180].
- `companies` chứa ID, tên, quốc gia, ngành và sản phẩm của doanh nghiệp.
- `events` lưu tên kỳ, loại, khoảng ngày, `placeId`, danh sách `participants` và đường dẫn HTTPS `source` nếu có.
- Mỗi mục trong `participants` nối đến doanh nghiệp bằng `companyId` và có vai trò, vị trí gian/phòng cùng ngày tham gia. Giữ thứ tự trong mảng này để quyết định thứ tự hiển thị.

Dùng ID duy nhất trong từng mảng và đối chiếu mọi `placeId` hoặc `companyId` với bản ghi tương ứng. Ngày viết theo `YYYY-MM-DD`. Khoảng ngày tham gia phải nằm trong khoảng ngày của kỳ sự kiện. Chạy `npm run data:watch` để tự nhập sau khi tệp được lưu hoặc `npm run data:import` để nhập thủ công.

Bộ mẫu có 1.000.000 kỳ, 8 loại sự kiện, 18 nhóm ngành, 225 doanh nghiệp mẫu và 33 địa điểm thực. Ba kỳ có liên kết tới ban tổ chức. Các lịch còn lại và toàn bộ hồ sơ tham gia là dữ liệu mô phỏng.

Hai tệp bản đồ `public/assets/world.json` và `public/assets/earth.jpg` được mô tả trong [README giao diện](../public/README.md).

## MongoDB và bộ tạo mẫu

`npm run data:generate` chạy `private/data/generate-events.js` để tạo lại phần 900.000 sự kiện mô phỏng có tiền tố `scale-`. Công cụ giữ lại các sự kiện có sẵn, gồm cả bộ mẫu 100.000 kỳ trước đó.

`npm run data:import` đọc theo luồng, kiểm tra ID, tọa độ, quan hệ và khoảng thời gian rồi ghi vào `places`, `companies` và `events` theo lô tối đa 2.000 bản ghi.

## Ngưỡng 10 thay đổi và lưu bản cũ

Một sự kiện được tính một lần nếu ID xuất hiện mới, biến mất hoặc nội dung thay đổi so với bản đang phục vụ. Nhiều lần nhập dưới ngưỡng được so với cùng bản đang phục vụ, nên chúng tích lũy theo chênh lệch thực. Ví dụ, lần đầu đổi 6 sự kiện và lần sau tệp chứa tổng 10 thay đổi thì lần sau được kích hoạt. Đổi lại một sự kiện về nội dung cũ sẽ loại thay đổi đó khỏi số đếm. Thay đổi riêng trên địa điểm hoặc doanh nghiệp được ghi vào nhật ký và chờ cùng bộ sự kiện.

Khi đủ 10 thay đổi, máy chủ tạo cache mới, lưu bản đang phục vụ dưới dạng JSON gzip vào MongoDB GridFS, sau đó đọc lại để đối chiếu dung lượng và SHA-256. GridFS dùng hai collection `event_archives.files` và `event_archives.chunks`. Sau khi archive hợp lệ, MongoDB kích hoạt bộ mới và xóa bản cũ khỏi `events`, `places` và `companies`. Những yêu cầu đã mở cache cũ vẫn đọc tiếp được.

## Metadata, nhật ký và cache

- `private/data/runtime/metadata.json` ghi phiên bản đang phục vụ, khoảng ngày, số lượng theo loại/địa điểm, kích thước JSON và các bản nén.
- `private/data/runtime/changes.jsonl` ghi một dòng cho mỗi bản chờ hoặc lần kích hoạt, gồm phiên bản nguồn/đích, thời điểm, số thêm/sửa/xóa theo collection và mã bản lưu khi có.
- `private/data/runtime/v1/<phiên-bản>/` lưu cache đã hoàn tất. API tương thích giữ định dạng JSON đầy đủ. Dashboard dùng hàng dạng mảng và từ điển cho ngày, loại, vai trò và gian/phòng, rồi giải mã hồ sơ được chọn.
- Máy chủ chọn theo `Accept-Encoding` và kích thước file khi các lựa chọn có cùng độ ưu tiên. Zstandard mức 19 được lưu cho cache gọn nếu dữ liệu thực tế cho tệp nhỏ hơn Brotli và gzip. Cửa sổ Zstandard giới hạn 8 MiB để tương thích HTTP. Việc nén chạy lúc tạo cache, còn mỗi yêu cầu mở lại tệp đã nén. API gửi ETag và kiểm tra phiên trước khi trả `304`.

Dashboard có thêm cache IndexedDB cho dữ liệu đã giải nén, chia theo lô 10.000 hàng và lưu tối đa 5 phút để dùng lại. Khi tải lại, trình duyệt hỏi `/api/session` để xác minh tài khoản và phiên bản dữ liệu. Nếu cả hai khớp, dashboard dùng bộ cũ trong tab mà không gọi API sự kiện. Khi phiên bản thay đổi hoặc bộ nhớ tạm không khả dụng, dashboard dùng API như bình thường. Đăng xuất xóa cache của tab; các bản đã hết hạn được dọn khi tab chạy hoặc khi mở lại dashboard.

Các tác vụ nhập đi theo tệp nguồn. Nếu dùng chương trình khác sửa trực tiếp các collection, hãy đi qua lệnh nhập để kích hoạt quy trình ghi log và lưu bản cũ.
