#!/usr/bin/env python3
"""Build compressed WebP pages, transcript WebPs, 48kbps mono MP3s, and JSON datasets for ETS 2026 Listening."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LC_PDF = ROOT_DIR / "LISTENING ETS 2026.pdf"
TR_PDF = ROOT_DIR / "TRANSCRIPT.pdf"
RAW_AUDIO_DIR = ROOT_DIR / "Audio" / "Audio"

MEDIA_BASE = ROOT_DIR / "media" / "ets-2026-lc"
DATA_BASE = ROOT_DIR / "data" / "ets-2026-lc"

LC_DPI = 140
LC_WEBP_QUALITY = 78
TR_DPI = 125
TR_WEBP_QUALITY = 72
MP3_BITRATE = "48k"

LC_PAGES_PER_BLOCK = 14
LC_QUESTION_PAGES = 12

# Exact page spans inside TRANSCRIPT.pdf for Tests 1..10
TR_RANGES: dict[int, tuple[int, int]] = {
    1: (6, 34),
    2: (35, 64),
    3: (65, 93),
    4: (94, 122),
    5: (123, 151),
    6: (152, 180),
    7: (181, 209),
    8: (210, 238),
    9: (239, 267),
    10: (268, 296),
}

# Transcribed from LC ANSWERS (LISTENING ETS 2026.pdf pages 142-144), 100 answers (Q1-Q100) per test.
LC_ANSWER_STRINGS: dict[int, str] = {
    1: (
        "BDCAA CBCBA BBCCA BBABC ACAAA BBACC CDBBC ADADA CDBCC AADCC BACAB "
        "BACAC BCCDD ACBAC BCABD ABDAD ABDAD ABCDB CBADA CDDCA"
    ),
    2: (
        "BDBAC AABCA CCAAB CABCC BCAAB BBABC CDDAB BDCDB ACAAD ABDCC BBCAC "
        "DCDAD CBCAA BADAD BDCAD BCCDA CCBDA ADBBC ABDDA BCCAD"
    ),
    3: (
        "DADBC AABBB AACCC BCBCC CBCAB BAACC CBCBC ADBDC BBDCA DDBBC DCBCD "
        "DACBC DACDC ACAAC BCDAC BCDAB DABDD BABBC ACCAC BCABC"
    ),
    4: (
        "CDABA BCCCB CAABC AABAC BABCB AAABC BCACD CABDA CACBA ABCAB DCDCA "
        "CDDBD CBABC BDCAB BDAAD BDABC CBDAA CBBDC CACDD ADCBD"
    ),
    5: (
        "CBADB BBBBC BCCBB CCABB CCCCB BACCB ADBBB ACCAD BDCCA BDCBD ACCDB "
        "DCCAB CBADA DBBAD ABADA BADBA BACAB DCCCD ADCAA CBDAA"
    ),
    6: (
        "CADBD CAACC BCBBA BACCC BACCB BACCB BCDCA BCDAB CBBBA CBACA DCABB "
        "CBCAD CBDBA CDDCA BBCAA CDABB ACCDB CACBD CBABB DBACB"
    ),
    7: (
        "BAACA DBBAB CBBCA BABCB CCBBB CBCBA BBAAB CDAAC ABDCC DCBAD BCCDB "
        "CDBAC DABDA DBABC BCABA DCDDA BACBA AACBD ACBDD BBABC"
    ),
    8: (
        "DBADC ACBCA CBCAA BAACB AAACB ABBCC CABAA DABDA CABBD CBADD BAAAC "
        "ADCAC DBBCD CDBDC DBCDA BBBDB BDADD CABBA CABCD CACCA"
    ),
    9: (
        "DACBC CCBBB BCABB AABCA CCBBC BBACA ACABD CBADA CCBAC DBACC BDCBC "
        "DCAAB BADCC ADBBD DBAAC BCABB CDBAD CDBAB CCCBD CBBAD"
    ),
    10: (
        "DCCDB BAABB BBBCA CBAAA BCCCB ABAAC CACBC BBBDC DBACA BDACD CDCBD "
        "ADDAC BBAAD CBACB CBACA DBCAB DCADB DABAD BABCD BAABB"
    ),
}


def parse_lc_answers(raw: str) -> dict[str, str]:
    letters = "".join(raw.split())
    if len(letters) != 100 or any(ch not in "ABCD" for ch in letters):
        raise ValueError(f"Expected 100 A/B/C/D chars, got len={len(letters)}")
    return {str(1 + idx): ch for idx, ch in enumerate(letters)}


def build_track_specs(test_num: int) -> list[dict]:
    """Return the 54 standard TOEIC LC track mappings for a test."""
    tracks: list[dict] = []
    # Part 1: Q1-6 (pages 2, 3, 4 -> 2 photos/page)
    for q in range(1, 7):
        page = 2 + (q - 1) // 2
        tracks.append({
            "id": f"{q:02d}",
            "label": f"Câu {q}",
            "part": 1,
            "questions": [q],
            "page": page,
            "audio": f"media/ets-2026-lc/audio/test-{test_num:02d}/{q:02d}.mp3",
        })
    # Part 2: Q7-31 (page 5)
    for q in range(7, 32):
        tracks.append({
            "id": f"{q:02d}",
            "label": f"Câu {q}",
            "part": 2,
            "questions": [q],
            "page": 5,
            "audio": f"media/ets-2026-lc/audio/test-{test_num:02d}/{q:02d}.mp3",
        })
    # Part 3: Q32-70 (13 groups of 3: p6=0..3, p7=4..7, p8=8..10, p9=11..12)
    p3_groups = list(range(32, 70, 3))
    for idx, start_q in enumerate(p3_groups):
        end_q = start_q + 2
        if idx <= 3:
            page = 6
        elif idx <= 7:
            page = 7
        elif idx <= 10:
            page = 8
        else:
            page = 9
        tid = f"{start_q:02d}-{end_q:02d}"
        tracks.append({
            "id": tid,
            "label": f"Câu {start_q}–{end_q}",
            "part": 3,
            "questions": [start_q, start_q + 1, end_q],
            "page": page,
            "audio": f"media/ets-2026-lc/audio/test-{test_num:02d}/{tid}.mp3",
        })
    # Part 4: Q71-100 (10 groups of 3 across pages 10..12)
    p4_groups = list(range(71, 100, 3))
    for idx, start_q in enumerate(p4_groups):
        end_q = start_q + 2
        page = min(12, 10 + idx // 4)
        tid = f"{start_q:02d}-{end_q:02d}"
        tracks.append({
            "id": tid,
            "label": f"Câu {start_q}–{end_q}",
            "part": 4,
            "questions": [start_q, start_q + 1, end_q],
            "page": page,
            "audio": f"media/ets-2026-lc/audio/test-{test_num:02d}/{tid}.mp3",
        })
    return tracks


def convert_png_to_webp(png_path: Path, webp_path: Path, quality: int) -> None:
    webp_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["magick", str(png_path), "-strip", "-quality", str(quality), str(webp_path)],
        check=True,
    )


def transcode_mp3(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-i", str(src),
            "-ac", "1", "-b:a", MP3_BITRATE,
            "-map_metadata", "-1",
            str(dst),
        ],
        check=True,
    )


def render_pdf_range_to_webp(
    pdf_path: Path,
    start_page: int,
    end_page: int,
    dpi: int,
    quality: int,
    out_dir: Path,
    file_prefix: str,
    rel_prefix: str,
    tmp_dir: Path,
) -> list[str]:
    tmp_dir.mkdir(parents=True, exist_ok=True)
    raw_prefix = tmp_dir / "raw"
    subprocess.run(
        ["pdftoppm", "-png", "-r", str(dpi), "-f", str(start_page), "-l", str(end_page), str(pdf_path), str(raw_prefix)],
        check=True,
    )
    pngs = sorted(tmp_dir.glob("raw-*.png"))
    expected = end_page - start_page + 1
    if len(pngs) != expected:
        raise RuntimeError(f"{pdf_path.name} [{start_page}..{end_page}]: expected {expected}, got {len(pngs)}")

    out_dir.mkdir(parents=True, exist_ok=True)
    rel_paths: list[str] = []
    tasks: list[tuple[Path, Path]] = []
    for idx, png in enumerate(pngs, start=1):
        name = f"{file_prefix}{idx:02d}.webp"
        dst = out_dir / name
        rel_paths.append(f"{rel_prefix}/{name}")
        tasks.append((png, dst))

    workers = min(8, os.cpu_count() or 4)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [pool.submit(convert_png_to_webp, src, dst, quality) for src, dst in tasks]
        for f in as_completed(futs):
            f.result()

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return rel_paths


def build_test(test_num: int, tmp_root: Path) -> Path:
    slug = f"test-{test_num:02d}"

    # 1. Question pages (12 pages)
    lc_start = (test_num - 1) * LC_PAGES_PER_BLOCK + 2
    lc_end = lc_start + LC_QUESTION_PAGES - 1
    lc_pages = render_pdf_range_to_webp(
        LC_PDF, lc_start, lc_end, LC_DPI, LC_WEBP_QUALITY,
        MEDIA_BASE / "pages" / slug, "p", f"media/ets-2026-lc/pages/{slug}",
        tmp_root / f"lc_{slug}",
    )

    # 2. Transcript pages (29-30 pages)
    tr_start, tr_end = TR_RANGES[test_num]
    tr_pages = render_pdf_range_to_webp(
        TR_PDF, tr_start, tr_end, TR_DPI, TR_WEBP_QUALITY,
        MEDIA_BASE / "transcript" / slug, "t", f"media/ets-2026-lc/transcript/{slug}",
        tmp_root / f"tr_{slug}",
    )

    # 3. 54 MP3 tracks
    tracks = build_track_specs(test_num)
    audio_tasks: list[tuple[Path, Path]] = []
    for tr in tracks:
        src = RAW_AUDIO_DIR / f"E26-T{test_num:02d}-{tr['id']}.mp3"
        if not src.exists():
            raise FileNotFoundError(f"Missing MP3: {src}")
        dst = ROOT_DIR / tr["audio"]
        audio_tasks.append((src, dst))

    workers = min(8, os.cpu_count() or 4)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [pool.submit(transcode_mp3, src, dst) for src, dst in audio_tasks]
        for f in as_completed(futs):
            f.result()

    # 4. Emit JSON
    answers = parse_lc_answers(LC_ANSWER_STRINGS[test_num])
    payload = {
        "id": f"ets-2026-lc-{test_num:02d}",
        "title": f"ETS 2026 Listening — Test {test_num:02d}",
        "type": "hybrid-lc",
        "durationMinutes": 45,
        "questionRange": [1, 100],
        "parts": {
            "1": {"label": "Part 1 • Tranh", "range": [1, 6], "startPage": 1, "endPage": 4},
            "2": {"label": "Part 2 • Hỏi-Đáp", "range": [7, 31], "startPage": 5, "endPage": 5},
            "3": {"label": "Part 3 • Hội thoại", "range": [32, 70], "startPage": 6, "endPage": 9},
            "4": {"label": "Part 4 • Bài nói", "range": [71, 100], "startPage": 10, "endPage": 12},
        },
        "pages": lc_pages,
        "transcriptPages": tr_pages,
        "tracks": tracks,
        "answers": answers,
    }

    DATA_BASE.mkdir(parents=True, exist_ok=True)
    json_path = DATA_BASE / f"{slug}.json"
    json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return json_path


def main() -> None:
    if not LC_PDF.exists() or not TR_PDF.exists() or not RAW_AUDIO_DIR.exists():
        raise FileNotFoundError("Missing LC PDF, TRANSCRIPT PDF, or Audio/Audio directory.")

    for t, raw in LC_ANSWER_STRINGS.items():
        parse_lc_answers(raw)

    with tempfile.TemporaryDirectory(prefix="ets_lc_build_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        for test_num in range(1, 11):
            out = build_test(test_num, tmp_root)
            print(f"[OK] Built {out.relative_to(ROOT_DIR)}", flush=True)


if __name__ == "__main__":
    main()
