#!/usr/bin/env python3
"""Build compressed WebP page assets and JSON metadata/answer keys for READING ETS 2026.pdf."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PDF_PATH = ROOT_DIR / "READING ETS 2026.pdf"
MEDIA_BASE = ROOT_DIR / "media" / "ets-2026-rc"
DATA_BASE = ROOT_DIR / "data" / "ets-2026-rc"

DPI = 140
WEBP_QUALITY = 78
PAGES_PER_TEST_BLOCK = 30
QUESTION_PAGES_COUNT = 28

# Transcribed from RC ANSWERS (PDF pages 302-304), 100 answers (Q101-Q200) per test.
ANSWER_STRINGS: dict[int, str] = {
    1: (
        "BAABB CCDAA CCACC DADCB DCBCA ADDDB DCABD CBAAC BDCCB ACDBC DCBCD "
        "CBDBC CDBBB ABCBB ADABC ADCDC DDACB BABAD DBBAA BADCA"
    ),
    2: (
        "CADBA DDCAA CDCDB CACDC ABACB DDCBA DBADA ADDBC DABDB BDCBC ABCCA "
        "BBCBB DBDDB ABCBD BCACB ACADB DBCDA CCADD ACBCB BACCD"
    ),
    3: (
        "BABCD BABAC BCBBD ADDAA BCDAB ACCCA ADABB BACBD CABCD CDCBD CDACA "
        "DCCDA BDBAC CACDC DADBD CBADB BCBAD ABCDC BDABB ABCDD"
    ),
    4: (
        "DBBCB ABABC BABAC DAABA CDDAC DCCAD CDDAC ADBAC DBBAC DADBD ADBDB "
        "BCBDC ABCCD CBABB DABDA CDDCA BADCB BABDC CBBAD ADCBA"
    ),
    5: (
        "CABBD ACAAC BCCBB DCCCA CDCDB BBBCD AACCD CBCCA ADACA BCCAD BDDAC "
        "DDCAB CDBDD BDACD BDACB CBCDB ACDBC ADCAB ADCCD BBDDC"
    ),
    6: (
        "CABBD ADABD CACDA DBCBD BBAAD DBCCD CADBD ACAAC BAACB ABDBD ABDDA "
        "ACABB CDDCB DADCC BBCDD BACDA DDCBC BCACB BDACB BDCAC"
    ),
    7: (
        "ABBAD DABAB ADCDB ACDCC DBAAB CDDAB CADBB ACBDB BCBDA CABAB BABAC "
        "DBBCA CCBBD CBCCC DABDD BDCCA CDCBA BCCDD CABDB ADCAD"
    ),
    8: (
        "BABAC BBCDA CBDBD BACCD ADCAC CDABB BADAC BDADB CBBAD ACBAD CBBCC "
        "ACCAB ABDDB CACDA DAADC DBACA BACCD DBCCB ABCBD DABCD"
    ),
    9: (
        "ABBCA ACABD CACBD ACBDD DBCCA BBBDA BDACD BABCD ADDCA ADADB CDBDA "
        "BBDCB ACDCB CDCAB CABCD DDABC CACDB BACDB CDCAB ACACB"
    ),
    10: (
        "ADBAD BABDB BABDC BCABA CDBDA ADDCB DCBAD BCBCA BDCDB DDBBD ADBCA "
        "CDBBD BDACD ABADB CCBAC BABCC BACDC ACDDB BBCDA BABCB"
    ),
}


def parse_answers(raw: str) -> dict[str, str]:
    """Validate and map 100 answer letters to questions 101..200."""
    letters = "".join(raw.split())
    if len(letters) != 100 or any(ch not in "ABCD" for ch in letters):
        raise ValueError(f"Expected 100 A/B/C/D chars, got len={len(letters)}")
    return {str(101 + idx): ch for idx, ch in enumerate(letters)}


def convert_png_to_webp(png_path: Path, webp_path: Path) -> None:
    """Convert a rendered PNG page to stripped WebP using ImageMagick."""
    webp_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["magick", str(png_path), "-strip", "-quality", str(WEBP_QUALITY), str(webp_path)],
        check=True,
    )


def build_test(test_num: int, tmp_root: Path) -> Path:
    """Render 28 question pages for one test and emit its JSON metadata file."""
    start_pdf_page = (test_num - 1) * PAGES_PER_TEST_BLOCK + 2
    end_pdf_page = start_pdf_page + QUESTION_PAGES_COUNT - 1
    slug = f"test-{test_num:02d}"

    test_tmp = tmp_root / slug
    test_tmp.mkdir(parents=True, exist_ok=True)
    prefix = test_tmp / "raw"

    subprocess.run(
        [
            "pdftoppm",
            "-png",
            "-r",
            str(DPI),
            "-f",
            str(start_pdf_page),
            "-l",
            str(end_pdf_page),
            str(PDF_PATH),
            str(prefix),
        ],
        check=True,
    )

    pngs = sorted(test_tmp.glob("raw-*.png"))
    if len(pngs) != QUESTION_PAGES_COUNT:
        raise RuntimeError(f"Test {test_num}: expected {QUESTION_PAGES_COUNT} PNGs, got {len(pngs)}")

    media_dir = MEDIA_BASE / slug
    media_dir.mkdir(parents=True, exist_ok=True)

    page_rel_paths: list[str] = []
    tasks: list[tuple[Path, Path]] = []
    for idx, png in enumerate(pngs, start=1):
        webp_name = f"p{idx:02d}.webp"
        webp_path = media_dir / webp_name
        page_rel_paths.append(f"media/ets-2026-rc/{slug}/{webp_name}")
        tasks.append((png, webp_path))

    workers = min(8, os.cpu_count() or 4)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(convert_png_to_webp, src, dst) for src, dst in tasks]
        for fut in as_completed(futures):
            fut.result()

    shutil.rmtree(test_tmp, ignore_errors=True)

    answers = parse_answers(ANSWER_STRINGS[test_num])
    payload = {
        "id": f"ets-2026-rc-{test_num:02d}",
        "title": f"ETS 2026 Reading — Test {test_num:02d}",
        "type": "hybrid-rc",
        "durationMinutes": 75,
        "questionRange": [101, 200],
        "parts": {
            "5": {"label": "Part 5 • Hoàn thành câu", "range": [101, 130], "startPage": 1, "endPage": 3},
            "6": {"label": "Part 6 • Hoàn thành đoạn văn", "range": [131, 146], "startPage": 4, "endPage": 7},
            "7": {"label": "Part 7 • Đọc hiểu", "range": [147, 200], "startPage": 8, "endPage": 28},
        },
        "pages": page_rel_paths,
        "answers": answers,
    }

    DATA_BASE.mkdir(parents=True, exist_ok=True)
    json_path = DATA_BASE / f"{slug}.json"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return json_path


def main() -> None:
    if not PDF_PATH.exists():
        raise FileNotFoundError(f"Missing PDF: {PDF_PATH}")

    # Validate all 10 answer keys before spending time rendering pages.
    for test_num, raw in ANSWER_STRINGS.items():
        parse_answers(raw)

    with tempfile.TemporaryDirectory(prefix="ets_rc_build_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        for test_num in range(1, 11):
            out = build_test(test_num, tmp_root)
            print(f"[OK] Built {out.relative_to(ROOT_DIR)}")


if __name__ == "__main__":
    main()
