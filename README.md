# Bàn ghép QR

Tạo một mã QR, cắt nhỏ, xoay và lật ngẫu nhiên — rồi ghép ngược lại và giải mã.
Không phụ thuộc thư viện ngoài: bộ mã hoá, bộ giải mã Reed–Solomon và thuật toán
ghép mảnh đều viết trong repo này.

## Chạy

```bash
python3 -m http.server 8000     # hoặc bất kỳ static server nào
# mở http://localhost:8000
```

Cần phục vụ qua HTTP để trình duyệt cho phép mở Web Worker kiểu module.
Muốn một file mở thẳng bằng `file://` thì dùng bản gộp:

```bash
npm run build        # tạo dist/ban-ghep-qr.html
```

## Cấu trúc

```
index.html            khung trang; ở màn hình hẹp hai khu vực xếp thành tab
css/style.css
src/core/             không đụng tới DOM, chạy được cả trong Worker lẫn Node
  tables.js           bảng ô căn chỉnh, tham số khối ECC, số học GF(256)
  geometry.js         suy ra cỡ module, cạnh ảnh, tập đường cắt, pha lưới
  template.js         khuôn hoa văn cố định của QR + BCH của format info
  encoder.js          sinh mã QR
  decoder.js          giải mã QR, sửa lỗi Reed–Solomon
  solver.js           lọc ứng viên và tìm kiếm quay lui
  index.js            điểm vào duy nhất của lõi
src/worker.js         chạy việc ghép ngoài luồng giao diện
src/ui/               state, tabs, intake, render, forge, zip, solve, viz, main
tools/build.mjs       lint import + gộp thành dist/
tools/test-*.cjs      bộ test chạy trên bản đã gộp
```

## Thuật toán ghép

Bốn ràng buộc, theo thứ tự mạnh dần:

1. **Hình học** — tổng diện tích các mảnh cho cạnh ảnh; độ dài các đoạn đen/trắng cho
   cỡ module; tập đường cắt hợp lệ suy ra bằng quy hoạch động, có ràng buộc số cột
   phải là ước của số mảnh.
2. **Khuôn QR** — ô định vị, ô căn chỉnh, timing, version info, viền trắng.
3. **Pha lưới module** — các đường đổi màu trong một mảnh phải rơi đúng dư số ứng với
   vị trí đặt nó.
4. **Module đồng nhất** — khi đường cắt đi xuyên một module, hai mảnh kề buộc phải
   cùng màu ở đó. Cài dưới dạng cắt tỉa tăng dần trong tìm kiếm quay lui.

Cuối cùng bản ghép được **giải mã**; chỉ bản giải mã được với **0 ô phải sửa lỗi**
mới được coi là chắc chắn đúng. Đây là điểm quan trọng: một bản ghép sai vẫn có thể
quét ra chữ nhờ khả năng sửa lỗi của QR.

## Giới hạn đã biết

Nếu mọi đường cắt rơi đúng vào biên module thì ràng buộc số 4 biến mất và bài có thể
có hàng nghìn cách ghép hợp lệ như nhau. Trang sẽ cảnh báo. Kiểu cắt mặc định của
xưởng tạo đề được thiết kế để không bao giờ tạo ra tình huống đó.

## Test

```bash
node tools/build.mjs
node tools/test-reassembly.cjs   # ghép lại ảnh đã cắt, nhiều lưới và tỉ lệ
node tools/test-versions.cjs     # QR do bộ mã hoá khác sinh, nhiều version
node tools/test-e2e.cjs          # tạo → cắt lệch → xoay/lật → ghép → giải mã
node tools/test-viz.cjs          # khung cuối của phần phát lại khớp ảnh gốc
node tools/test-worker.cjs       # đúng đoạn mã chạy trong Worker
node tools/solve-folder.cjs DIR  # giải một thư mục ảnh mảnh từ dòng lệnh
```
