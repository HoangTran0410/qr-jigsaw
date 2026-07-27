# Thiết kế: xoá mảnh trong khay + góc nhìn "Không gian lời giải"

Ngày: 2026-07-27 · Trạng thái: đã được duyệt qua thảo luận, chờ duyệt spec

## Bối cảnh

- Khay mảnh (`#thumbs`, dựng bởi `renderThumbs()` trong `src/ui/intake.js`) hiện chỉ có
  nút "Xoá hết" — không xoá được từng mảnh, dù mảnh đến từ upload hay từ xưởng tạo đề.
- Đã có hệ phát lại quá trình tìm kiếm trên **không gian bàn ghép** (`src/ui/viz.js`,
  bản ghi tối đa 6.000 sự kiện qua `opts.trace`). Chưa có góc nhìn **không gian lời
  giải** — cây các nhánh DFS mà `search()` duyệt qua.

Quyết định đã chốt với người dùng: nguồn dữ liệu **cả hai** (stream khi đang giải +
phát lại sau), bố cục **cây radial**, đặt **chung panel viz** hiện có. Mục tiêu là
thẩm mỹ ("thuần visualize cho đẹp"), không cần tốc độ tối đa, được phép làm chậm.

## Phần 1 — Xoá mảnh trong khay

- Mỗi thumbnail trong `renderThumbs()` có thêm nút `×` (class `thx`) ở góc trên phải,
  hiện khi hover (luôn hiện trên màn cảm ứng). Bấm → `state.tiles.splice(i, 1)`,
  vẽ lại khay, cập nhật `#count`, `#run` (disable khi < 2 mảnh).
- Xoá mảnh làm **index mảnh đổi**, mà kết quả/bản đồ/phát lại đang giữ index cũ →
  khi xoá phải ẩn `#mappanel`, `#vizpanel`, xoá `#badge`, trả `#stage` về placeholder,
  `state.res = null`. Log: `Đã xoá <tên> — còn N mảnh.`
- Đang giải (nút `#cancel` đang hiện) thì `×` bị vô hiệu.
- Không hộp thoại xác nhận.

## Phần 2 — Góc nhìn "Không gian lời giải"

### Một đường dữ liệu duy nhất

1. **Core** — `search()` nhận `opts.onTrace(ev)`, gọi cho *mọi* sự kiện
   (`put`/`back`/`clash`/`skip`/`dead`/`sol`), **độc lập** với trần 6.000 của
   `opts.trace` (bản ghi bàn ghép giữ nguyên hành vi cũ). `solve()` phát thêm sự kiện
   `{k:"geo", version, quiet, W}` mỗi khi bắt đầu một phương án cỡ ảnh (cả đường chặt
   lẫn chịu lỗi), trước các sự kiện search của phương án đó.
2. **Worker** — khi UI bật viz, worker gom sự kiện vào lô và
   `postMessage({type:"viztrace", evs:[...]})` mỗi ~100 ms hoặc khi lô đạt 2.000 sự
   kiện. Sửa **cả** `src/worker.js` **và** `WORKER_GLUE` trong `src/ui/solve.js`
   (bản sao đôi, CLAUDE.md đã cảnh báo).
3. **UI** — một log duy nhất trong module mới, trần **100.000 sự kiện**; quá trần thì
   ngừng ghi (graph ngừng mọc, chỉ số vẫn chạy qua `stage`), có ghi chú trên panel.
   - **Đang giải**: mỗi lô đến được ăn dần theo frame → graph mọc "realtime".
   - **Giải xong**: cùng log đó tua bằng thanh trượt — không có trạng thái thứ hai.
   - **Đường main-thread** (không mở được worker): không realtime (JS đồng bộ),
     nhưng `onTrace` vẫn thu log → phát lại được sau khi xong.

### Layout radial tăng dần

- Gốc tại tâm = 0 mảnh đã đặt; bán kính = độ sâu × khoảng vòng; góc của nút con =
  góc cha + lệch theo thứ tự anh em, tán hẹp dần theo độ sâu. Mỗi sự kiện O(1),
  **nút đã đặt không bao giờ di chuyển** — không physics, không rung.
- Vẽ canvas 2D. Màu: đường DFS đang đứng sáng xanh (`#1D6A4F` đậm/sáng hơn nền);
  nhánh đã quay lui xám mờ dần; `clash` loé đỏ một nhịp; `sol` chấm vàng bền + loé;
  `geo` → cây hiện tại tan ra (fade), mọc cây mới, nhãn `v2 + viền 4 (99×99 px)`.
- Tua = dựng lại model từ đầu log tới con trỏ (O(n), phép toán rẻ; chấp nhận ở 100k).

### Điều khiển — chung panel viz

- `#vizpanel` thêm cặp nút chuyển góc nhìn `[Bàn ghép] [Không gian lời giải]`
  (id `vizmode-board`, `vizmode-graph`), dùng chung `#vizplay`, `#vizrange`,
  `#vizspeed`, `#vizinfo`. Mỗi góc nhìn giữ con trỏ + độ dài log riêng; khi chuyển,
  slider nhận max/value của góc nhìn đó. Đang giải: slider khoá, graph bám đuôi log.
- Góc nhìn bàn ghép và bản ghi `res.trace` giữ **nguyên** hành vi hôm nay.

### File đụng tới

| File | Việc |
|---|---|
| `src/core/solver.js` | `opts.onTrace`, sự kiện `geo` trong `solve()` |
| `src/worker.js` + `WORKER_GLUE` (`src/ui/solve.js`) | gom lô, `viztrace` message |
| `src/ui/vizgraph.js` (MỚI) | model cây + layout (thuần, test được) + phần vẽ canvas tách hàm |
| `src/ui/solve.js`, `src/ui/viz.js` | nhận `viztrace`, nút chuyển góc nhìn, điều phối con trỏ |
| `src/ui/intake.js` + CSS trong `index.html` | nút `×` xoá mảnh |
| `tools/build.mjs` | thêm `vizgraph.js` vào mảng `UI`; id mới vào `REQUIRED` |
| `index.html` | nút chuyển góc nhìn, CSS |

### Kiểm thử

- `tools/test-vizgraph.cjs` (MỚI, VM-load kiểu `test-viz.cjs`): bơm trace tổng hợp →
  số nút/độ sâu đúng; không NaN toạ độ; **bất biến tua**: dựng-từ-đầu-tới-N ≡
  ăn-dần-tới-N; sự kiện `geo` tạo cây mới.
- `tools/test-search.cjs`: `onTrace` nhận đủ sự kiện kể cả sau trần 6.000 của `trace`.
- `tools/test-worker.cjs`: worker bật viz → có message `viztrace`, tắt viz → không có
  (không tốn công gom lô khi không ai xem).
- `tools/test-viz.cjs` (bàn ghép) phải **không đổi** kết quả.
- `tools/test-intake.cjs` (MỚI, DOM giả lập kiểu `test-forge.cjs`): xoá một mảnh →
  count giảm, panel kết quả ẩn, đúng mảnh đó bị loại khỏi `state.tiles`; đang giải
  thì nút xoá vô hiệu.
- Hai file test mới phải vào chuỗi `npm test` (`package.json`) và danh sách test
  trong `CLAUDE.md`.

## Ngoài phạm vi

- Không đổi thuật toán search/ranking; `onTrace` chỉ quan sát.
- Không stream ở đường main-thread; không force-directed; không WebGL.
- Trần 100k không cấu hình được qua UI.
