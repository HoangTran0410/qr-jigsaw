# Tự bật chế độ chịu lỗi rồi giải lại — thiết kế

Ngày: 2026-07-27

## Vấn đề

Khi các mảnh nạp tay không ghép được ảnh vuông (thiếu, thừa hoặc sai kích thước), đường chặt ném lỗi "Tổng diện tích … không tạo được ảnh vuông…" và UI dừng ở đó. User phải tự biết bật "Đề có thể thiếu/thừa mảnh" rồi bấm Ghép lại. Xưởng tạo đề đã auto-bật khi nạp sang bàn ghép (`src/ui/forge.js`) vì nó biết chính xác số mảnh giấu/nhiễu; đường nạp tay thì không có ai bật hộ.

## Hành vi mới

- Bấm Ghép khi checkbox `#lossy` chưa bật → nếu bộ giải ném **lỗi bất kỳ**:
  1. UI tự tick `#lossy`.
  2. Log lỗi gốc của đường chặt + dòng "Tự bật 'Đề có thể thiếu/thừa mảnh' và thử lại…".
  3. Chạy lại toàn bộ `runSolve`; lượt hai đọc checkbox nên `opts.lossy = true`.
- Lượt lossy vẫn fail → hiện lỗi như hành vi cũ; nếu `#skip` = 0 thì nối thêm gợi ý tăng "Tối đa mảnh bỏ qua" (đề *thừa* mảnh bắt buộc cần skip ≥ số mảnh lạ, app không đoán hộ được con số này).
- `maxSkip` giữ nguyên giá trị user đặt — không tự đoán, không tự leo thang.
- Lỗi không-mở-được-worker (`w.onerror` → "Không chạy được luồng nền…") **không** kích hoạt retry: đó không phải lỗi của bộ giải.

## Bất biến (không đổi)

- Hợp đồng core nguyên văn: `solve()` chạy đường chặt trước, chỉ fallback sang lossy khi `opts.lossy` bật. Core, `src/worker.js`, `WORKER_GLUE`, `tools/build.mjs` không đổi.
- Không so khớp chuỗi thông điệp lỗi ở bất cứ đâu — trigger là "bộ giải fail mà lượt vừa chạy có `lossy: false`", nhờ đó cover luôn ca thiếu mảnh nhưng diện tích còn lại tình cờ vẫn vuông (đường chặt fail muộn hơn, ở bước search).
- Checkbox đã bật sẵn từ đầu → hành vi y hệt trước đây.
- Chống lặp: lượt retry luôn chạy với `lossy: true`, nên retry nổ tối đa một lần.

## Điểm chạm

Chỉ `src/ui/solve.js`:

- Tách đường lỗi của bộ giải (`d.type === "error"` từ worker, và `catch` khi giải trên luồng chính) thành `failSolve` riêng, giữ `fail` cho lỗi spawn worker.
- `runSolve(retryNote?)` — ghi chú vì-sao-chạy-lại được log lại ngay sau `resetLog()` của lượt hai, không thì bị xoá mất.
- Listener nút Ghép đổi thành `() => runSolve()` để click Event không lọt vào `retryNote`.

## Kiểm thử

`tools/test-autolossy.cjs` — fake DOM theo mẫu `tools/test-intake.cjs` / `tools/test-forge.cjs`, ép đường giải trên luồng chính (không worker trong Node):

1. Đề giấu 1 mảnh, checkbox tắt → checkbox tự bật, có lời giải, log chứa dòng tự bật.
2. Đề đủ mảnh → giải bằng đường chặt, không retry, checkbox vẫn tắt.
3. Đề thừa mảnh, skip = 0 → fail, thông điệp cuối chứa gợi ý tăng "Tối đa mảnh bỏ qua".

Nối vào chuỗi `npm test` (rebuild trước khi chạy như mọi test khác).

## Tài liệu

CLAUDE.md, mục lossy: thêm một câu ghi nhận hành vi UI mới — tự bật rồi chạy lại khi đường chặt fail mà checkbox chưa bật.
