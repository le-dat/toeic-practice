# TOEIC Master 2026

Ứng dụng web tĩnh (PWA-ready) hỗ trợ luyện thi TOEIC Parts 1–7, làm đề **ETS 2026 Listening (10 đề)**, **ETS 2026 Reading (10 đề)**, **Full Test 200 câu**, và **Mini Test 15 phút** — chạy trực tiếp trên trình duyệt hoặc GitHub Pages mà không cần backend hay bước build Node.js.

---

## ✨ Tính năng chính

- **Một màn làm bài cho mọi kiểu bài**: đề hiện dạng chữ (không cần phóng to), cùng một thanh điều khiển gồm đánh dấu, câu trước, danh sách câu, câu sau. Ảnh Part 1 và biểu đồ Part 3–4 nằm cạnh câu hỏi; trang đề gốc mở từ nút ⋮.
- **Luyện**: chọn một Part (1–7), làm từ kho nền tảng hoặc từ 10 đề ETS 2026, có đáp án và giải thích ngay sau mỗi câu. Tiến độ từng Part tính riêng cho kho nền tảng và đề ETS. Phần nghe ở kho nền tảng do trình duyệt đọc; đề ETS dùng file MP3 thật.
- **Thi thử**: 10 đề ETS 2026, mỗi đề làm riêng **Nghe** (100 câu / 45 phút), **Đọc** (100 câu / 75 phút) hoặc **Full** (200 câu / 120 phút), cùng **Mini Test 15 phút**. Đồng hồ chỉ chạy sau khi bấm Bắt đầu và tính theo giờ thực, kể cả khi khóa máy; thoát khỏi bài thì tạm dừng và làm tiếp được.
- **Ôn lại**: câu làm sai và câu đánh dấu từ mọi nguồn, lọc theo Part, chia lượt khoảng 10 câu bắt đầu từ câu lâu chưa gặp nhất và làm tiếp được; đề ETS đã nộp kèm lời thoại, bản dịch, giải thích.
- **Dùng khi mất mạng**: app, kho nền tảng và mini test tự lưu về máy sau lần mở đầu tiên. Đề ETS tải riêng trong **Cài đặt → Tải đề để học khi mất mạng** (khoảng 20 MB mỗi đề, gồm cả phần nghe).
- **Lưu tiến độ cục bộ & Sao lưu**: Lưu tự động vào `localStorage` (`toeic_master_2026_v4`), hỗ trợ **sao lưu / khôi phục bằng file JSON** (trong Cài đặt) để giữ bản dự phòng hoặc chuyển thiết bị, cùng chế độ **Sáng / Tối** (`toeic_theme`).

---

## 🚀 Chạy ứng dụng (Local & Deploy)

Vì ứng dụng dùng **Native ES Modules** (`<script type="module">`) và `fetch()` đọc JSON từ `data/`, bạn cần phục vụ qua HTTP server (không mở trực tiếp bằng `file://`):

```bash
# Cách 1: Python 3
python3 -m http.server 8080

# Cách 2: Node.js (npx)
npx serve . -l 8080
```

Sau đó mở trình duyệt tại `http://localhost:8080`.

### Deploy lên GitHub Pages

Repo đã có sẵn `.nojekyll` và đường dẫn tương đối (`./`) trong `manifest.webmanifest`, chỉ cần bật **GitHub Pages** trỏ vào branch/root của repo.

---

## 📁 Cấu trúc mã nguồn

```text
toeic-practice/
├── index.html                      # Entry point chính
├── manifest.webmanifest            # Cấu hình PWA
├── sw.js                           # Service worker: lưu app và phục vụ đề đã tải khi mất mạng
├── vendor/                         # Tailwind (bản chạy trong trình duyệt), FontAwesome, font Inter
├── .nojekyll                       # Tắt Jekyll khi deploy GitHub Pages
├── assets/
│   └── icon.svg                    # Icon ứng dụng / PWA
├── css/
│   └── app.css                     # CSS bổ sung (scrollbar, safe-area, utility nhỏ)
├── js/
│   ├── app.js                      # Khởi động, router theo URL, các sheet chọn bài và cài đặt
│   ├── routes.js                   # Đọc/ghi URL của từng màn hình, tên màn hình, thông tin "Làm tiếp"
│   ├── hubs.js                     # HTML của 3 mục Luyện / Thi thử / Ôn lại và các sheet
│   ├── player.js                   # Màn làm bài duy nhất: hiển thị, điều hướng, trả lời, danh sách câu
│   ├── sessions.js                 # Các kiểu phiên: kho nền tảng, mini test, đề ETS, ôn lại
│   ├── units.js                    # Đổi dữ liệu câu hỏi của mọi nguồn về một dạng chung và dựng HTML
│   ├── audio-player.js             # Trình phát chung cho file MP3 và giọng máy
│   ├── ets-library.js              # Tải và giữ dữ liệu các đề ETS
│   ├── offline.js                  # Tải, xóa và theo dõi các đề ETS lưu trên máy
│   ├── ets-attempts.js             # Lần làm bài ETS: lưu, trạng thái, chấm điểm
│   ├── question-bank.js            # Kho nền tảng: lọc câu, xáo đáp án, khôi phục đáp án đã lưu
│   ├── storage.js                  # Đọc/ghi localStorage (v4 + migrate), export/import JSON, theme
│   ├── ui.js                       # Sheet, hộp xác nhận, thanh trên cùng, nhóm nút chọn
│   └── html.js                     # Escape HTML và tải JSON
├── data/
│   ├── manifest.json               # Danh mục tổng hợp practiceBase, 10 đề RC, 10 đề LC
│   ├── practice-base.json          # Dữ liệu kho luyện tập nền tảng (Parts 1–7)
│   ├── ets-2026-lc/                # test-01..10.json & transcript-01..10.json
│   └── ets-2026-rc/                # test-01..10.json, translation-01..10.json, explanation-01..10.json
├── media/                          # Tài nguyên đã tối ưu (~218MB) phục vụ web
│   ├── ets-2026-lc/                # audio (MP3 48kbps mono), pages (WebP), transcript (WebP)
│   └── ets-2026-rc/                # test-01..10 (ảnh đề WebP)
├── scripts/                        # Pipeline Python tạo data & media từ tài liệu gốc
│   ├── build_ets_lc.py
│   ├── add_lc_crops.py             # Tìm vùng ảnh Part 1 và biểu đồ Part 3–4 trên trang đề
│   └── build_ets_rc.py
└── toeic_master_2026_parts_1_5.html # Bản prototype/monolith cũ (3.993 dòng, không dùng bởi index.html)
```

---

## 🛠️ Data & Media Build Pipeline (Dành cho Developer)

Hai script trong `scripts/` dùng để trích xuất trang đề từ PDF gốc sang ảnh WebP nén, chuyển đổi audio sang MP3 48kbps mono và sinh file JSON metadata/đáp án.

> **Lưu ý quan trọng:** Các file nguồn gốc bản quyền (`*.pdf` gồm `LISTENING ETS 2026.pdf`, `READING ETS 2026.pdf`, `TRANSCRIPT.pdf` và thư mục `Audio/`) đã được thêm vào `.gitignore` và **không có sẵn khi clone repo**. Nếu chỉ chạy web app, bạn chỉ cần `data/` và `media/` đã có sẵn trong repo.

### Yêu cầu công cụ hệ thống (khi chạy lại pipeline)

- **Python 3.10+** (hai script `build_*` chỉ dùng thư viện chuẩn; `add_lc_crops.py` cần Pillow và NumPy)
- **Poppler** (`pdftoppm`) — render PDF sang PNG
- **ImageMagick** (`magick`) — nén PNG sang WebP
- **FFmpeg** (`ffmpeg`) — chuyển audio sang MP3 48kbps mono (cho LC)

### Lệnh chạy

```bash
# Tạo lại media & JSON cho ETS 2026 Reading (cần READING ETS 2026.pdf ở thư mục gốc)
python3 scripts/build_ets_rc.py

# Tạo lại media, audio & JSON cho ETS 2026 Listening (cần LISTENING ETS 2026.pdf, TRANSCRIPT.pdf, Audio/Audio/)
python3 scripts/build_ets_lc.py

# Chạy ngay sau lệnh trên: thêm vùng cắt ảnh vào data/ets-2026-lc/test-XX.json
python3 scripts/add_lc_crops.py
```

---

## 📝 Ghi chú phát triển

- Mỗi lần phát hành có sửa JS hoặc CSS, đổi mã phiên bản ở **mọi nơi**: `?v=...` trong `index.html`, trong các lệnh `import` ở `js/`, và `VERSION` trong `sw.js`. Ví dụ: `sed -i 's/20261231e/20270105a/g' index.html sw.js js/*.js`. Quên bước này thì người dùng cũ vẫn chạy bản cũ.
- Thêm module mới vào `js/` thì thêm tên vào `MODULES` trong `sw.js`, nếu không app sẽ không mở được khi mất mạng.
- Service worker không đăng ký trên `localhost` và `127.0.0.1`, để sửa code thấy ngay. Muốn thử chế độ mất mạng ở máy mình, mở qua `http://toeic.localhost:8080`.
- Toàn bộ dữ liệu người dùng được lưu trên trình duyệt (`localStorage`), hãy khuyến khích người dùng chọn **Cài đặt → Sao lưu tiến độ ra file** trước khi xóa dữ liệu trình duyệt.
