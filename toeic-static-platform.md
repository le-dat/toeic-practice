# TOEIC Static Platform (Parts 1–7 + ETS 2026 Reading Hybrid)

## Goal
Chuyển đổi [toeic_master_2026_parts_1_5.html](file:///home/verno/Desktop/learn/toeic-practice/toeic_master_2026_parts_1_5.html) thành nền tảng web tĩnh **Static (HTML/CSS/ES Modules + JSON + WebP)** hỗ trợ **Full 7 Parts**, tích hợp toàn bộ **10 đề Reading (câu 101–200) từ `READING ETS 2026.pdf`** theo cơ chế **Hybrid WebP Split-view + chấm điểm tự động**, đồng thời bảo toàn bộ Listening/Part 5 cũ và sẵn sàng nạp bộ Listening MP3 sau này.

## Project Type
**WEB (Static Frontend, No Backend / No Build Step)**

## Tech Stack
- **Frontend:** HTML5, Tailwind CSS (CDN/config giữ phong cách hiện tại), Vanilla JS ES Modules (`type="module"`).
- **Data & Media:** `data/manifest.json`, `data/tests/*.json`, ảnh trang đề nén `.webp` trong `media/ets-2026-rc/test-XX/`.
- **Offline Build Script:** `scripts/build_ets_rc.py` (dùng `pdftoppm` + `magick` chuyển trang PDF thành `.webp`, crop/kiểm tra biên trang, ánh xạ Answer Key 1000 câu).
- **Storage:** `localStorage` (migrate từ `toeic_master_2026_v3`) + Export/Import JSON backup.

## File Structure
```text
toeic-practice/
├── .gitignore                        # Bỏ qua *.pdf nặng (337MB) và file tạm
├── index.html                        # Entry UI chính (Parts 1–7, Luyện tập / Thi thử)
├── css/app.css                       # Styles bổ sung (Split-view Part 5–7, mobile OMR)
├── js/
│   ├── app.js                        # Quản lý state, bộ đếm giờ (15p/75p/120p), điều hướng
│   ├── storage.js                    # localStorage v4 (migrate v3) + Export/Import JSON
│   ├── audio-player.js               # Hybrid Audio: MP3 URL nếu có + fallback speechSynthesis
│   ├── renderer-practice.js          # Render bài tập JSON chuẩn (Parts 1–5 cũ + Part 6–7 mẫu)
│   └── renderer-ets-rc.js            # Render Hybrid WebP Split-view + OMR 101–200 + chấm điểm
├── data/
│   ├── manifest.json                 # Danh mục bộ đề (Practice Base + ETS 2026 RC Tests 1–10)
│   ├── practice-base.json            # Migrate 145 câu cũ + bổ sung mẫu Part 6 & Part 7 JSON
│   └── ets-2026-rc/
│       └── test-01.json .. test-10.json  # Mapping trang WebP (p.1–299) + Answer Key (p.302–304)
├── media/ets-2026-rc/test-01..10/    # Ảnh WebP nén từng trang của 10 đề Reading
└── scripts/
    └── build_ets_rc.py               # Script render & nén WebP + phát hiện ranh giới 10 Test
```

## Success Criteria
1. Chạy mượt qua static server (`python3 -m http.server`), không lỗi CORS/console.
2. Toàn bộ 145 câu cũ (`LISTENING_BANK` + `PART5_BANK`) và lịch sử `toeic_master_2026_v3` hoạt động bình thường.
3. Cả 10 đề Reading (`Test 01`–`Test 10`, câu 101–200) từ `READING ETS 2026.pdf` hiển thị sắc nét dạng Split-view (ảnh WebP bên trái, phiếu OMR + timer 75p bên phải), chấm điểm chính xác theo Answer Key trang 302–304.
4. Hỗ trợ Export/Import tiến độ JSON để đồng bộ thủ công giữa máy tính và điện thoại.
5. `*.pdf` được đưa vào `.gitignore` để an toàn khi đẩy Git.

## Task Breakdown
- [x] **Task 1 (`devops-engineer` / `@clean-code`):** Tạo `.gitignore` (chặn `*.pdf`, cache) và phân tích chính xác ranh giới trang của Test 01–Test 10 trong `READING ETS 2026.pdf` (trang 1–299). → *Verify:* Liệt kê đủ 10 Test với start/end page khớp 100%, không sót trang.
- [x] **Task 2 (`backend-specialist` / `@python-patterns`):** Viết `scripts/build_ets_rc.py` dùng `pdftoppm` + `magick` nén trang 1–299 sang `.webp` (chất lượng đọc rõ chữ, ~120–180KB/trang) vào `media/ets-2026-rc/test-XX/` và sinh `data/ets-2026-rc/test-01..10.json` kèm Answer Key đầy đủ 1.000 câu (từ trang 302–304). → *Verify:* Đủ 10 file JSON, mỗi file có đúng 100 đáp án 101–200 (`A/B/C/D`) và toàn bộ file `.webp` tồn tại.
- [x] **Task 3 (`frontend-specialist` / `@clean-code`):** Trích xuất 137 câu (47 Listening + 90 Part 5) từ `toeic_master_2026_parts_1_5.html` sang `data/practice-base.json`, bổ sung dữ liệu mẫu cho Part 6 & Part 7 JSON, và tạo `data/manifest.json`. → *Verify:* Validate cú pháp JSON hợp lệ, đủ 47 câu Listening + 90 câu Part 5 + mẫu Part 6–7.
- [x] **Task 4 (`frontend-specialist` / `@frontend-design`):** Xây dựng core modules (`js/storage.js`, `js/audio-player.js`, `js/app.js`) hỗ trợ migrate `toeic_master_2026_v3`, Export/Import JSON, Hybrid Audio (MP3 + TTS fallback), và timer theo chế độ. → *Verify:* Import/Export dữ liệu không lỗi, phát audio TTS/MP3 hoạt động trên trình duyệt.
- [x] **Task 5 (`frontend-specialist` / `@frontend-design`):** Xây dựng `index.html`, `css/app.css`, `js/renderer-practice.js`, và `js/renderer-ets-rc.js` (Split-view Desktop + tab chuyển nhanh Đề/Phiếu OMR trên Mobile, zoom ảnh đề, bảng điều hướng câu 101–200, chấm điểm & xem lại đáp án). → *Verify:* Kiểm tra giao diện trên Desktop & Mobile, làm thử Test 01 câu 101–200 và đối chiếu kết quả chấm điểm.
- [x] **Task 6 (`test-engineer` / `@verify-changes`):** Chạy kiểm tra tổng thể (static server, console errors, kiểm tra link ảnh/JSON, `ux_audit.py` / `security_scan.py`). → *Verify:* Tất cả script kiểm tra và luồng làm bài thực tế đều pass 100%.

## ✅ PHASE X COMPLETE
- Data & Assets: ✅ 280 WebP pages (26MB) + 10 ETS JSON (1,000 keys) + practice-base.json (144 questions)
- JS Syntax: ✅ `node --check` passed on all 5 JS modules
- Browser Render: ✅ Headless Chrome verified Desktop & Mobile (0 errors)
