# UI/UX Cleanup & Randomize Practice Options

## Goal
Đảo ngẫu nhiên vị trí đáp án ở phần Luyện tập (khắc phục lỗi 90/90 câu Part 5 đều có đáp án đúng là `A`), đồng thời tinh giản toàn bộ text mô tả thừa gây sao nhãng để giao diện tập trung, sạch và trực quan hơn.

## Project Type
**WEB (Static Frontend)**

## Affected Files
- [js/app.js](file:///home/verno/Desktop/learn/toeic-practice/js/app.js) — Thêm helper `shuffleQuestionOptions()` khi tải bộ câu hỏi luyện tập/thi 15p.
- [js/renderer-practice.js](file:///home/verno/Desktop/learn/toeic-practice/js/renderer-practice.js) — Tối giản hiển thị đáp án Part 1–2 (chỉ giữ `A / B / C / D`), bỏ prompt dài thừa, thu gọn Cẩm nang ngữ pháp thành nút bấm mở khi cần, hỗ trợ Part 6–7 sau shuffle.
- [index.html](file:///home/verno/Desktop/learn/toeic-practice/index.html) — Tinh gọn tiêu đề, ẩn/rút gọn các dòng mô tả thừa trên header, card và footer.
- [js/renderer-ets-lc.js](file:///home/verno/Desktop/learn/toeic-practice/js/renderer-ets-lc.js), [js/renderer-ets-rc.js](file:///home/verno/Desktop/learn/toeic-practice/js/renderer-ets-rc.js), [js/renderer-ets-full.js](file:///home/verno/Desktop/learn/toeic-practice/js/renderer-ets-full.js) — Lược bỏ text chú thích rườm rà ở bảng OMR (`(Bấm số câu để nghe)`, `Đã tô...`) giữ giao diện gọn tối đa.

## Task Breakdown
- [x] **Task 1 (`frontend-specialist` / `@clean-code`):** Thêm hàm Fisher-Yates `shuffleQuestionOptions(q)` trong `js/app.js` (áp dụng cho Part 3, 4, 5, 6, 7 — đảo đồng bộ `options`, `optionNotes` và cập nhật lại `correct`; giữ nguyên thứ tự A/B/C/D cho Part 1–2 để khớp thứ tự đọc trong audio). Áp dụng cả trong Luyện tập lẫn Thi 15p. → *Verify:* Kiểm tra phân bố `correct` qua 90 câu Part 5 sau khi load phải phân tán đều cả 4 vị trí `0..3` (không còn toàn `0`).
- [x] **Task 2 (`frontend-specialist` / `@frontend-design`):** Tối giản UI thẻ câu hỏi trong `js/renderer-practice.js`:
  - Part 1 & Part 2: Ẩn text `"Phương án (A)"` / `"Phương án (B)"`... và ẩn dòng prompt mô tả dài `"Nghe 4 câu mô tả bức tranh..."`, thay bằng hàng nút tròn/pill gọn **`A` `B` `C` (`D`)** nằm ngang cân đối.
  - Part 5: Đưa khối **Cẩm nang ngữ pháp (`GRAMMAR_GUIDES`)** vào nút toggle thu gọn (`Xem cẩm nang` — mặc định đóng) để không dội tường chữ sau mỗi câu trả lời.
  - Part 6 & Part 7 mẫu: Áp dụng cùng logic shuffle options và bỏ các badge chữ thừa.
  → *Verify:* Mở Part 1, Part 2, Part 5 trên Desktop & Mobile kiểm tra chỉ còn đúng nội dung cốt lõi, không còn text `"Phương án (A)"`.
- [x] **Task 3 (`frontend-specialist` / `@frontend-design`):** Dọn dẹp text thừa trong `index.html`, `js/renderer-ets-lc.js`, `js/renderer-ets-rc.js`, `js/renderer-ets-full.js`:
  - Rút gọn subtitle audio, bỏ dòng phím tắt dài dưới footer desktop (hoặc chuyển thành tooltip/icon `?` nhỏ), bỏ chữ `"Đã tô"`, `"Bấm số câu để nghe"`, `"(Điểm quy đổi tham khảo)"` dài dòng — giữ số liệu súc tích (`0/100`, `120:00`, `P1–P7`).
  → *Verify:* Chụp screenshot Desktop + Mobile cho Luyện tập & ETS LC/RC/Full kiểm tra bố cục sạch, không tràn chữ.
- [x] **Task 4 (`test-engineer` / `@verify-changes`):** Chạy `node --check`, kiểm tra Headless Chrome không lỗi console trên cả 4 mode, sau đó commit & push lên `origin main` (đảm bảo `.agents/` và `*.pdf` không bị track). → *Verify:* `node --check` pass 100%, Chrome 0 lỗi, `git push` thành công.
