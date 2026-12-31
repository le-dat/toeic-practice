#!/usr/bin/env python3
"""Add picture crops to data/ets-2026-lc/test-XX.json.

The player shows Part 1 photos and Part 3-4 graphics next to their questions instead of the
whole scanned page. This finds both on the page images and stores, per track,
`crop: [x, y, width, height]` in page pixels, plus `pageSize` for the test.

Run it after build_ets_lc.py. Needs Pillow and NumPy.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "ets-2026-lc"

# Every ETS 2026 test prints its five graphics at the top of these columns.
GRAPHIC_COLUMNS = {"62-64": "right", "65-67": "left", "68-70": "right", "95-97": "left", "98-100": "right"}
PADDING = 4


def runs(mask, gap=0):
    """Index ranges where `mask` is true, joining holes of up to `gap`."""
    found, start, last = [], None, None
    for i, value in enumerate(mask):
        if value:
            start = i if start is None else start
            last = i
        elif start is not None and i - last > gap:
            found.append((start, last))
            start = None
    if start is not None:
        found.append((start, last))
    return found


def longest(ranges):
    return max(ranges, key=lambda r: r[1] - r[0])


def photo_crops(gray):
    """The two Part 1 photos of a page, top to bottom."""
    h, w = gray.shape
    left = int(w * 0.08)
    dark = gray[:, left:int(w * 0.90)] < 215
    crops = []
    for top, bottom in runs(dark.mean(1) > 0.15, int(h * 0.01)):
        if bottom - top < h * 0.15:
            continue
        x0, x1 = longest(runs(dark[top:bottom].mean(0) > 0.25, int(w * 0.02)))
        crops.append([left + x0, top, x1 - x0, bottom - top])
    assert len(crops) == 2, f"expected 2 photos, found {len(crops)}"
    return crops


def graphic_crop(gray, column):
    """Everything above the first of the three questions in a column."""
    h, w = gray.shape
    ink = gray < 150
    mid = np.convolve(ink[int(h * 0.05):int(h * 0.6), int(w * 0.40):int(w * 0.60)].mean(0), np.ones(9) / 9, "same")
    gutter = int(w * 0.40) + sum(longest(runs(mid < 0.002))) // 2
    x0, x1 = (int(w * 0.06), gutter) if column == "left" else (gutter, int(w * 0.905))
    y0 = int(h * 0.035)
    col = ink[y0:int(h * 0.75), x0:x1]

    rows = [r for r in runs(col.any(1)) if r[1] > r[0]]
    rule = next((i for i, (a, b) in enumerate(rows)
                 if b - a <= 6 and a > h * 0.25 and col[a:b + 1].any(0).mean() > 0.75), len(rows))
    rows = rows[:rule]
    starts = [int(np.argmax(col[a:b + 1].any(0))) for a, b in rows]
    # Question numbers hang to the left of their text and options, which share one indent.
    indent = int(np.median(starts[-12:]))
    questions = [i for i, (a, b) in enumerate(rows) if starts[i] < indent - 12 and 7 <= b - a <= 24]
    assert len(questions) >= 3, f"expected 3 questions, found {len(questions)}"

    bottom = y0 + rows[questions[-3]][0] - PADDING
    marks = gray[y0:bottom, x0:x1] < 200
    ys, xs = np.where(marks.any(1))[0], np.where(marks.any(0))[0]
    left, top = x0 + int(xs[0]) - PADDING, y0 + int(ys[0]) - PADDING
    right, low = x0 + int(xs[-1]) + PADDING, min(bottom, y0 + int(ys[-1]) + PADDING)
    return [left, top, right - left, low - top]


def main():
    for path in sorted(DATA.glob("test-*.json")):
        test = json.loads(path.read_text(encoding="utf-8"))
        pages = {}

        def page(number):
            if number not in pages:
                pages[number] = np.asarray(Image.open(ROOT / test["pages"][number - 1]).convert("L"))
            return pages[number]

        photos = {}
        for track in test["tracks"]:
            if track["part"] == 1:
                photos.setdefault(track["page"], photo_crops(page(track["page"])))
                track["crop"] = photos[track["page"]].pop(0)
            elif track["id"] in GRAPHIC_COLUMNS:
                track["crop"] = graphic_crop(page(track["page"]), GRAPHIC_COLUMNS[track["id"]])
        sizes = {p.shape for p in pages.values()}
        assert len(sizes) == 1, f"{path.name}: page sizes differ"
        height, width = sizes.pop()
        test["pageSize"] = [width, height]
        path.write_text(json.dumps(test, ensure_ascii=False, indent=2), encoding="utf-8")
        print(path.name, sum("crop" in t for t in test["tracks"]), "crops")


if __name__ == "__main__":
    main()
