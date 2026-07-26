# Lõi chịu lỗi — ghép và giải mã khi thiếu, thừa hoặc mất mảnh

Ngày: 2026-07-26
Trạng thái: đã chốt thiết kế, chưa lập kế hoạch thi công

## 1. Bối cảnh

Hôm nay công cụ chỉ giải được **đề hoàn hảo**: đủ mảnh, không mảnh thừa, các mảnh
lát kín đúng một hình vuông. Thiếu đúng một mảnh là trang dừng lại ngay ở bước
hình học, chưa kịp thử ghép gì cả.

Điều đó khoá công cụ ở vai trò đồ chơi. Hai kịch bản có giá trị thật đều nằm ngoài
khả năng hiện tại:

- **Phục hồi mã bị hỏng** — giấy bị xé hoặc bị huỷ, chụp lại từng mảnh, có thể sót
  mảnh hoặc lẫn mảnh của tờ khác.
- **Đề khó hơn cho người chơi** — giấu bớt mảnh, trộn thêm mảnh nhiễu.

Hai kịch bản này dùng chung một lõi kỹ thuật, nên gộp vào một hạng mục.

## 2. Phạm vi

**Trong phạm vi**

- Giải được khi thiếu mảnh (ảnh ghép có lỗ trống).
- Giải được khi thừa mảnh (mảnh nhiễu không thuộc đề).
- Reed–Solomon dùng vùng chưa biết như **erasure** thay vì coi là màu trắng.
- Một con số tin cậy đi kèm mỗi kết quả giải mã.
- Phần tối thiểu của xưởng tạo đề để sinh dữ liệu test: giấu bớt mảnh, thêm mảnh nhiễu.

**Ngoài phạm vi** (để hạng mục sau)

- Nạp ảnh chụp thật: nhị phân hoá cục bộ, tách nền, khử nghiêng. `intake.js:35`
  hiện dùng ngưỡng toàn cục `(lo+hi)/2`, chỉ hợp với ảnh tổng hợp sạch.
- Mảnh rách không phải hình chữ nhật.
- Chia sẻ đề bằng link, bảng xếp hạng.

## 3. Bốn giả định đang chặn

| # | Chỗ | Giả định | Vỡ khi |
|---|-----|----------|--------|
| 1 | `src/core/geometry.js:57` | tổng diện tích các mảnh phải là số chính phương | thiếu 1 mảnh → throw ngay |
| 2 | `src/core/geometry.js:90` | `N % C !== 0` — số cột phải là ước của số mảnh | thiếu/thừa mảnh → lưới không còn là tích số |
| 3 | `src/core/solver.js:95` | `depth === cands.length` — phải đặt hết mảnh | có mảnh thừa → vĩnh viễn không có lời giải |
| 4 | `src/core/decoder.js:200` | không có khái niệm erasure | vùng thiếu bị `assemble` tô trắng (`solver.js:144`) → *chưa biết* thành *sai* |

Giả định 4 đắt nhất. Reed–Solomon với `nsym` ký hiệu chẵn lẻ sửa được `nsym/2`
**lỗi** nhưng tới `nsym` **xoá**, vì với xoá thì đã biết sẵn vị trí. Tô trắng vùng
thiếu là tự nguyện vứt đi một nửa khả năng phục hồi.

## 4. Nguyên tắc xuyên suốt: giữ nguyên đường nhanh

`solve()` thử **đường chặt** trước — chính xác hành vi hôm nay. Chỉ khi đường chặt
thất bại *và* người dùng đã bật chế độ chịu lỗi mới chạy đường nới lỏng.

Cờ đi vào qua `opts` của `solve()` và lan xuống cả ba lớp:

```
solve(tiles, { lossy = false, maxSkip = 0, minCoverage = 0.5, version = 0, … })
  ├─ detectGeometry(…, { lossy, minCoverage })     ← lớp 2
  ├─ candidateOffsets(…, { lossy })                ← lớp 2
  └─ search(…, { maxSkip, minCoverage })           ← lớp 3
```

`version > 0` ghim phương án hình học về đúng version đó, bỏ qua phần còn lại.
Lớp 1 (erasure) **không** phụ thuộc cờ này — nó luôn bật, vì khi không có vùng chưa
biết thì nó tự động thoái về đúng đường hiện tại.

Hệ quả bắt buộc: **toàn bộ test hiện có phải chạy qua mà không sửa một dòng nào.**
Đó là bằng chứng đường nhanh không bị đụng vào.

## 5. Lớp 1 — Erasure trong decoder

Độc lập hoàn toàn với solver, test riêng được, làm trước.

### 5.1 Mang "chưa biết" đi xuyên pipeline

`assemble()` (`solver.js:135`) khởi tạo `px` toàn 0 rồi tô mảnh lên, nên vùng trống
thành màu trắng, không phân biệt được với mảnh trắng thật. Thêm mảng song song:

```
assemble(solution, cands, W, moduleSize) → { px, pxKnown, mods, known, M }
```

`pxKnown` khởi tạo 0; mỗi mảnh đặt xuống tô 1 lên đúng hình chữ nhật của nó.
`known[r*M+c]` lấy mẫu ở **tâm module**, cùng công thức với `mods` ở `solver.js:151`.
Giữ nguyên quy ước lấy mẫu hiện có, không phát minh quy tắc mới: một module chỉ
được phủ một phần mà tâm không nằm trong mảnh nào thì coi là chưa biết.

Chảy tiếp trong `decodeQR`:

| Bước | Xử lý |
|------|-------|
| cắt vùng dữ liệu (`decoder.js:152`) | cắt `gKnown` song song với `g` |
| bỏ mặt nạ (`decoder.js:170`) | XOR không đổi trạng thái biết/chưa biết |
| quét zigzag (`decoder.js:173`) | dựng `bitKnown[]` song song với `bits[]` |
| gộp byte (`decoder.js:182`) | `streamKnown[i] = AND của 8 bit` — một bit chưa biết là cả codeword bị xoá |
| tách khối (`decoder.js:191`) | cùng phép hoán vị áp lên `streamKnown` → mỗi khối có danh sách vị trí xoá |

Bỏ `throw new Error("thiếu dữ liệu")` ở `decoder.js:200` cho trường hợp xoá; giữ
lại cho trường hợp `stream` thực sự ngắn hơn số codeword cần.

### 5.2 Format info

`readFormat` hiện đọc hai bản sao và so khớp. Nếu ô format rơi vào vùng chưa biết
thì hỏng cả hai.

Đổi sang cách vừa gọn vừa mạnh hơn: format info là 15 bit BCH(15,5), **chỉ có đúng
32 giá trị hợp lệ**. Sinh sẵn cả 32 (dùng `formatCodeword` đã có trong
`template.js`), so khớp **chỉ trên các bit đã biết** của cả hai bản sao, chọn
khoảng cách Hamming nhỏ nhất.

```
readFormat(mods, M, quiet, size, known = null)
  → { ec, mask, score, knownBits, strict, valid }
```

`knownBits` = số ô format đã biết. `strict`/`valid` giữ nguyên ngữ nghĩa cũ để
`render.js:48` không phải đổi.

### 5.3 Reed–Solomon

`rsCorrect(msgIn, synd, errPos)` (`decoder.js:53`) **đã** nhận danh sách vị trí bất
kỳ rồi dựng đa thức định vị từ đó — bộ máy erasure có sẵn, chỉ chưa ai gọi.

```
rsDecodeBlock(block, nsym, erasePos = []) → { data, errors, erasures } | null
```

- `erasePos` rỗng → đúng đường hiện tại, không đổi hành vi.
- **Đường thuần xoá**: gán 0 vào vị trí xoá → tính syndrome → gọi `rsCorrect` với
  `erasePos` → kiểm tra syndrome của kết quả bằng 0. `errors = 0`.
- **Đường hỗn hợp** (vừa xoá vừa sai): dựng đa thức định vị xoá `Λₑ` → syndrome
  Forney `S·Λₑ mod x^nsym` → Berlekamp–Massey (`rsErrorLocator`) trên syndrome
  Forney, giới hạn `⌊(nsym−f)/2⌋` → `Λ = Λₑ·Λₑᵣᵣ` → Chien (`rsErrorPositions`) →
  Forney qua `rsCorrect` với danh sách vị trí gộp → kiểm tra syndrome bằng 0.

Quyết định: **làm cả đường hỗn hợp.** Riêng cho hạng mục này thì đường thuần xoá là
đủ vì mảnh đầu vào là ảnh nhị phân sạch. Nhưng hạng mục "nạp ảnh chụp thật" chắc
chắn có cả nhiễu lẫn vùng mất; bỏ qua bây giờ thì lúc đó phải mở lại decoder lần
nữa. Thêm khoảng 40 dòng, dùng lại toàn bộ hàm sẵn có.

Mọi đường đều kết thúc bằng **kiểm tra syndrome bằng 0**. Không qua được thì trả
`null`. Đây là điều bảo đảm decoder không bao giờ trả về text sai một cách im lặng.

### 5.4 Con số tin cậy

```
decodeQR(mods, M, quiet, known = null)
  → { text, errors, erasures, margin, blocks, version, ec, mask, formatKnownBits }
```

`blocks[b] = { nsym, errors, erasures }`

```
margin = min trên mọi khối của (nsym − 2·errors − erasures)
```

`margin` là **lượng dư còn lại sau khi đã sửa xong** — còn bao nhiêu ký hiệu để
kiểm chứng kết quả. `margin` cao thì chuỗi đọc ra gần như chắc chắn đúng;
`margin == 0` nghĩa là RS đã dùng cạn khả năng, không còn gì kiểm chứng, rác cũng
lọt.

Đây là số thay thế tiêu chí `errors === 0` cũ, vốn chỉ đúng khi không có vùng chưa
biết.

**Tương thích ngược**: `known` là đối số thứ tư tuỳ chọn. Không truyền thì coi như
biết hết — `erasures = 0` và `margin = min(nsym − 2·errors)` trên mọi khối. Mọi lời
gọi hiện tại chạy y nguyên, chỉ nhận thêm trường mới trong kết quả.

## 6. Lớp 2 — Hình học không cần diện tích chính phương

```
detectGeometry(tiles, moduleSize, preferQuiet, { lossy = false,
                                                 maxCandidates = 24,
                                                 minCoverage = 0.5 })
```

- **`lossy = false`**: đúng hành vi hôm nay, kể cả thông báo lỗi.
- **`lossy = true`**: duyệt `version` 1..40 và `quiet` 0..8, tính
  `total = 17 + 4·version + 2·quiet` và `W = total · moduleSize`. Giữ lại phương án
  thoả cả ba điều kiện: `W ≥ cạnh mảnh lớn nhất`, `area ≤ W²`,
  `area ≥ minCoverage · W²`. Xếp theo `W² − area` tăng dần (khít nhất trước), rồi
  theo `|quiet − preferQuiet|`. Cắt còn `maxCandidates` phương án.

**Thay đổi kiểu dữ liệu**: ở chế độ nới lỏng, mỗi phương án có `W` riêng, không còn
một `W` chung. Nên `options[i]` mang thêm `W` và `coverage`, và `solve()` đọc
`opt.W` thay vì `geo.W` ở **mọi** chỗ đang dùng — `solver.js:161`, `162`, `169`,
`175`, `183`, `193`, `205`. Ở chế độ chặt mọi phương án có cùng `W`, hành vi không
đổi.

```
candidateOffsets(tiles, W, { lossy = false })
```

- **`lossy = false`**: đúng hành vi hôm nay.
- **`lossy = true`**: bỏ ràng buộc `N % C === 0` và bỏ yêu cầu hai phía đường cắt
  đều chia đủ đoạn. Giữ lại: `o` phải tới được bằng cách cộng dồn các cạnh mảnh từ
  0. Luôn có 0 trong danh sách.

Nới lỏng làm số vị trí cắt khả dĩ tăng lên, tức tìm kiếm rộng hơn. Đây là cái giá
không tránh được.

## 7. Lớp 3 — Tìm kiếm cho phép bỏ mảnh và chừa chỗ trống

```
search(cands, W, moduleSize, { …, maxSkip = 0, minCoverage = 0.5 })
```

`placed[i]` nhận thêm giá trị canh `SKIP` bên cạnh `null` (chưa xét) và đối tượng
ứng viên.

Trong `recurse` (`solver.js:88`):

- Sau khi duyệt hết ứng viên của mảnh `pick`, nếu còn hạn mức bỏ qua thì thử thêm
  nhánh `placed[pick] = SKIP`, đệ quy, rồi hoàn tác.
- Chỗ `best === 0` hiện đang dead-end (`solver.js:116`): nếu còn hạn mức bỏ qua thì
  bỏ mảnh đó thay vì chết nhánh.
- Điều kiện dừng `depth === cands.length` giữ nguyên, nhưng lời giải chỉ gom các
  mảnh không phải `SKIP`.
- **Cắt tỉa theo độ phủ**: nếu `(diện tích đã đặt) + (diện tích các mảnh còn chưa
  xét)` nhỏ hơn `minCoverage · W²` thì cắt nhánh — dù có đặt hết cũng không đủ dữ
  liệu để giải mã.

`maxSkip = 0` cho lại đúng hành vi hôm nay, kể cả số nhánh duyệt.

**Đánh đổi cần nói rõ**: cho phép chừa chỗ trống làm yếu đi ràng buộc mạnh nhất của
công cụ. Ràng buộc "hai mảnh kề phải cùng màu ở module bị cắt đôi" chỉ hoạt động khi
hai mảnh thật sự kề nhau; nhiều lỗ trống thì ít cặp kề, tìm kiếm chậm hơn và có thể
ra nhiều lời giải hơn. Đây là bản chất bài toán, không phải lỗi cài đặt.

### 7.1 Xếp hạng và dừng sớm

`solve()` (`solver.js:198`) đổi thứ tự xếp hạng:

```
errors tăng dần → margin giảm dần → format.score giảm dần
```

`onSolution` (`solver.js:191`) hiện dừng sớm khi `errors === 0`. Đổi thành dừng sớm
khi `errors === 0 && erasures === 0` — tức chỉ dừng khi kết quả *chắc chắn tuyệt
đối*, đúng ngữ nghĩa hôm nay. Có vùng chưa biết thì tiếp tục gom để so sánh.

## 8. Giao diện

### 8.1 Bàn ghép — ô nhập mới trong `index.html`

| id | Nhãn | Mặc định |
|----|------|----------|
| `ver` | Version | tự động (`0`) |
| `lossy` | Đề có thể thiếu/thừa mảnh | tắt |
| `skip` | Tối đa mảnh bỏ qua | `0` |

`lossy` tắt → hành vi y hệt hôm nay. `ver` khi được điền sẽ cắt phần lớn phương án
hình học, tìm kiếm nhanh hơn hẳn.

### 8.2 Bảng thông số — hai dòng mới

| id | Nhãn |
|----|------|
| `r-unknown` | Ô chưa biết |
| `r-conf` | Độ chắc chắn |

`r-conf` hiển thị nhãn chữ, không phải số thô:

- **chắc chắn** — `errors === 0 && erasures === 0`
- **khá chắc** — `margin ≥ 4`
- **mong manh** — `margin < 4`

Ngưỡng 4 là heuristic, đặt thành hằng số có tên để chỉnh sau. Giải thích đầy đủ đặt
trong `title` để rê chuột đọc được.

### 8.3 Vẽ vùng chưa biết

`modsToCanvas(mods, M, scale)` (`render.js:6`) nhận thêm `known` tuỳ chọn. Ô có
`known === 0` vẽ bằng **ô caro xám** thay vì tô trắng.

Đây là phần đáng giá nhất về mặt nhìn: nhìn phát biết ngay chỗ nào là mảnh thật, chỗ
nào là Reed–Solomon đoán ra. Hiện tại hai thứ đó trông giống hệt nhau — đúng cái bẫy
mà `README.md` đang phải cảnh báo bằng chữ.

Áp dụng cho cả khung kết quả và nút tải PNG. Bản SVG xuất ra **không** vẽ ô caro —
file đó để đem đi quét, phải là QR sạch.

Khi độ chắc chắn ở mức `mong manh`, `decnote` (`render.js:71`) hiện cảnh báo rõ rằng
chuỗi này có thể sai.

### 8.4 Truyền `known` qua Worker

`src/worker.js:` xoá `result.px` trước khi gửi vì quá nặng. Phải xoá `pxKnown` tương
tự nhưng **giữ** `known` — nó ở độ phân giải module, `M×M`, rất nhẹ.

**`WORKER_GLUE` trong `src/ui/solve.js` là bản sao của `src/worker.js`. Sửa một chỗ
phải sửa cả hai.** `tools/test-worker.cjs` kiểm đúng bản `WORKER_GLUE`.

### 8.5 Xưởng tạo đề — hai ô mới

| id | Nhãn | Mặc định |
|----|------|----------|
| `ghide` | Giấu bớt N mảnh | `0` |
| `gnoise` | Thêm N mảnh nhiễu | `0` |

`ghide` loại ngẫu nhiên N mảnh khỏi ZIP và khỏi "đưa vào bàn ghép" (mảnh gốc vẫn
giữ trong `forge.puzzle` để đối chiếu). `gnoise` sinh một QR phụ với **cùng
`moduleSize`**, cắt lấy N mảnh có kích thước trùng với các mảnh thật, trộn vào.

Cùng `moduleSize` là điều kiện bắt buộc: khác cỡ module thì `detectModuleSize` loại
được ngay, mảnh nhiễu không gây khó khăn gì và test trở nên vô nghĩa.

Nhãn `ghint` bổ sung cảnh báo khi `ghide > 0` hoặc `gnoise > 0` rằng bàn ghép phải
bật `lossy` mới giải được.

## 9. Kiểm chứng

### 9.1 `tools/test-erasure.cjs` — chạy được ngay sau Lớp 1

Không cần solver. Với vài cặp (version, mức sửa lỗi):

1. `makeQR` → ma trận module.
2. Đánh dấu ngẫu nhiên `k` module là chưa biết, `k` quét từ 0 lên quá ngưỡng.
3. `decodeQR(mods, M, quiet, known)`.

Hai khẳng định:

- Khi mọi khối có `erasures ≤ nsym`: phải trả về **đúng** text gốc.
- Ở mọi mức `k`: nếu trả về text thì text đó phải đúng. **Không bao giờ được trả về
  chuỗi sai một cách im lặng** — quá khả năng sửa thì phải báo hỏng.

Khẳng định thứ hai quan trọng hơn khẳng định thứ nhất.

### 9.2 `tools/test-lossy.cjs`

Theo đúng khuôn của `tools/test-e2e.cjs` (tự cắt bằng `cutSizes` cục bộ, không phụ
thuộc DOM):

sinh QR → cắt lệch biên module → xoay/lật → **giấu `k` mảnh** → **thêm `j` mảnh
nhiễu cùng cỡ module** → `solve(tiles, { lossy: true, maxSkip: j })` → so text với
bản gốc.

Quét `k` và `j` từ 0 tới mức đề không còn giải được, ghi lại ngưỡng gãy. Ngưỡng này
là số liệu thật để viết vào README, không phải phỏng đoán.

### 9.3 Không hồi quy

`test-e2e.cjs`, `test-worker.cjs`, `test-viz.cjs`, `test-reassembly.cjs`,
`test-versions.cjs` **phải chạy qua mà không sửa một dòng nào**.

`pngjs` chưa khai trong `package.json` và không có `node_modules/` — cài
(`npm i -D pngjs`) trước khi chạy ba file cần nó. Nhân tiện khai luôn vào
`devDependencies`.

### 9.4 Bẫy của bộ gộp

Theo `CLAUDE.md`:

- File core/ui mới **phải thêm tay** vào mảng `CORE` hoặc `UI` trong
  `tools/build.mjs:11-14`, nếu không sẽ thiếu trong `dist/` mà không báo lỗi.
- Id phần tử mới (`ver`, `lossy`, `skip`, `r-unknown`, `r-conf`, `ghide`, `gnoise`)
  nên thêm vào mảng `REQUIRED` (`build.mjs:76`) để bản gộp thiếu thì build gãy.
- `rsDecodeBlock` đang nằm trong `REQUIRED` nhưng **không** nằm trong danh sách
  `module.exports` của `dist/qr-core.cjs` (`build.mjs:87`). Thêm vào để
  `test-erasure.cjs` gọi trực tiếp được ở mức đơn vị.
- Import phải là một dòng, bắt đầu ở cột 0, kết thúc bằng `;`.
- Mọi thứ nằm chung một phạm vi script — tên ở cấp cao nhất không được trùng giữa
  bất kỳ hai file nào.

## 10. Tiêu chí hoàn thành

1. `test-erasure.cjs` xanh, đặc biệt là khẳng định "không bao giờ trả chuỗi sai".
2. `test-lossy.cjs` xanh, và ghi ra được ngưỡng gãy theo `k`/`j`.
3. Năm file test cũ chạy qua **không sửa dòng nào**.
4. `node tools/build.mjs` chạy sạch, không lỗi lint import, không thiếu `REQUIRED`.
5. Mở `dist/ban-ghep-qr.html` bằng `file://`: tạo đề có giấu mảnh → đưa vào bàn ghép
   → bật chế độ chịu lỗi → ghép ra đúng nội dung, và vùng thiếu hiện ô caro xám.
6. Tắt chế độ chịu lỗi, chạy một đề đủ mảnh: tốc độ và kết quả không khác trước.

## 11. Việc để lại

- **B · Nạp ảnh chụp thật** — nhị phân hoá cục bộ, tách nền, khử nghiêng. Đây là
  hạng mục tiếp theo có giá trị nhất; lõi chịu lỗi là điều kiện cần của nó.
- **C · Xưởng tạo đề đầy đủ** — mảnh không đều, chia sẻ đề bằng link, bảng xếp hạng.
- Mảnh rách không phải hình chữ nhật. Nếu làm, khả năng cao phải đổi backtracking
  sang beam search, và khi đó **mất tính vét cạn** — tức mất khả năng chứng minh lời
  giải là duy nhất, vốn là điểm mạnh nhất của công cụ hiện tại. Cân nhắc kỹ.
