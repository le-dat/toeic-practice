# TOEIC Master 2026

Ứng dụng web tĩnh (PWA-ready) hỗ trợ luyện thi TOEIC Parts 1–7, làm đề **ETS 2026 Listening (10 đề)**, **ETS 2026 Reading (10 đề)**, **Full Test 200 câu**, và **Mini Test 15 phút** — chạy trực tiếp trên trình duyệt hoặc GitHub Pages mà không cần backend hay bước build Node.js.

---

## ✨ Tính năng chính

- **Luyện**: chọn một Part (1–7), làm từ kho nền tảng hoặc từ 10 đề ETS 2026 chấm từng câu. Part 5 lọc được theo bộ đề và chuyên đề. Đáp án được xáo trộn, trừ Part 1–2 để khớp audio.
- **Thi thử**: 10 đề ETS 2026, mỗi đề làm riêng **Nghe** (100 câu / 45 phút), **Đọc** (100 câu / 75 phút) hoặc **Full** (200 câu / 120 phút), cùng **Mini Test 15 phút**. Đồng hồ chỉ chạy sau khi bấm Bắt đầu, thoát ra là tạm dừng và làm tiếp được.
- **Ôn lại**: câu làm sai theo Part, câu đã đánh dấu, và đề ETS đã nộp kèm transcript, bản dịch, giải thích.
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
├── index.html                      # Entry point chính (Tailwind CDN, FontAwesome, ESM app.js)
├── manifest.webmanifest            # Cấu hình PWA
├── .nojekyll                       # Tắt Jekyll khi deploy GitHub Pages
├── assets/
│   └── icon.svg                    # Icon ứng dụng / PWA
├── css/
│   └── app.css                     # CSS bổ sung (scrollbar, safe-area, utility nhỏ)
├── js/
│   ├── app.js                      # Khởi động, router theo URL, các sheet chọn bài và cài đặt
│   ├── routes.js                   # Đọc/ghi URL của từng màn hình, tên màn hình, thông tin "Làm tiếp"
│   ├── hubs.js                     # HTML của 3 mục Luyện / Thi thử / Ôn lại và các sheet
│   ├── ui.js                       # Sheet, hộp xác nhận, thanh trên cùng, nhóm nút chọn
│   ├── storage.js                  # Đọc/ghi localStorage (v4 + migrate), export/import JSON, theme
│   ├── question-bank.js            # Kho nền tảng: lọc câu, xáo đáp án, khôi phục đáp án đã lưu
│   ├── practice-session.js         # Phiên làm thẻ câu hỏi: luyện tập, ôn câu sai, mini test
│   ├── renderer-practice.js        # Render thẻ câu hỏi, đoạn văn Part 6–7, kết quả mini test
│   ├── audio-player.js             # Trình phát audio cho Listening (theo câu/đoạn)
│   ├── ets-session.js              # Màn làm bài ETS dùng chung cho Nghe, Đọc và Full
│   ├── ets-attempts.js             # Lần làm bài ETS: lưu, trạng thái, chấm điểm
│   ├── ets-shared.js               # Wake lock, cử chỉ vuốt/zoom, dòng phiếu trả lời
│   ├── lc-transcript.js            # Hiển thị transcript cho ETS Listening
│   ├── rc-translation.js           # Hiển thị bản dịch / giải thích cho ETS Reading
│   └── parallel-text.js            # Hỗ trợ hiển thị song ngữ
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
│   └── build_ets_rc.py
└── toeic_master_2026_parts_1_5.html # Bản prototype/monolith cũ (3.993 dòng, không dùng bởi index.html)
```

---

## 🛠️ Data & Media Build Pipeline (Dành cho Developer)

Hai script trong `scripts/` dùng để trích xuất trang đề từ PDF gốc sang ảnh WebP nén, chuyển đổi audio sang MP3 48kbps mono và sinh file JSON metadata/đáp án.

> **Lưu ý quan trọng:** Các file nguồn gốc bản quyền (`*.pdf` gồm `LISTENING ETS 2026.pdf`, `READING ETS 2026.pdf`, `TRANSCRIPT.pdf` và thư mục `Audio/`) đã được thêm vào `.gitignore` và **không có sẵn khi clone repo**. Nếu chỉ chạy web app, bạn chỉ cần `data/` và `media/` đã có sẵn trong repo.

### Yêu cầu công cụ hệ thống (khi chạy lại pipeline)

- **Python 3.10+** (chỉ dùng thư viện chuẩn)
- **Poppler** (`pdftoppm`) — render PDF sang PNG
- **ImageMagick** (`magick`) — nén PNG sang WebP
- **FFmpeg** (`ffmpeg`) — chuyển audio sang MP3 48kbps mono (cho LC)

### Lệnh chạy

```bash
# Tạo lại media & JSON cho ETS 2026 Reading (cần READING ETS 2026.pdf ở thư mục gốc)
python3 scripts/build_ets_rc.py

# Tạo lại media, audio & JSON cho ETS 2026 Listening (cần LISTENING ETS 2026.pdf, TRANSCRIPT.pdf, Audio/Audio/)
python3 scripts/build_ets_lc.py
```

---

## 📝 Ghi chú phát triển

- Khi cập nhật file JS/CSS, kiểm tra query cache-busting `?v=...` trong `index.html` và các câu lệnh `import ... from './...?v=...'` trong `js/` để đảm bảo trình duyệt tải bản mới.
- Toàn bộ dữ liệu người dùng được lưu trên trình duyệt (`localStorage`), hãy khuyến khích người dùng chọn **Cài đặt → Sao lưu tiến độ ra file** trước khi xóa dữ liệu trình duyệt.
