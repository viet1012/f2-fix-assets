"""Build the layout images and the machine outlines from the December 2026 drawings.

Input (--src DIR, default ~/Downloads):
  LT2-1st Floor_FAC A|B|C_*.pdf            CAD plots, December 2026: inside of the buildings, machine strokes
  LT2-2nd Floor_FAC A-B-C_*.pdf            CAD plot of the whole 2nd floor
  factoryA|B|C-f1-machines_20261228.json   which machine is roughly where, traced on the OCTOBER plots
  KVH-Fixed Asset Controlling-Layout Assign bb.pptx   surroundings (parking, fences, ...) and the warehouse drawing
  scripts/factoryCSurroundings.json        yard of Factory C as strokes and fills in frame px, taken from the CAD file
                                           "LT2-1st Floor fac C..dxf" (October 2026): the slide picture of it is only 622 px wide
  scripts/factoryMapFixes.json             manual corrections after checking every machine by eye (December page px)
Output:
  src/assets/maps/floor1-{press,guide,mold,warehouse}.png   same frame as before, 2-4x the pixels, so every % coordinate
                                                             (zones, areas, geometry3d) stays valid
  src/assets/maps/floor2-all.png                             the same for Floor 2
  src/data/machinePositions.json                             {layoutId: [{code, uncertain?, centers, outlines}]} in image %

Coordinates: "page px" = PDF page scaled to 3570 px width. OCT_TO_DEC and TO_FRAME / SLIDE_TO_FRAME were measured by image
registration (ECC 0.90+ on A and C, 0.68+ on B); new drawings with another page layout need new values.

Outlines: the JSON polygon picks the connected CAD strokes that belong to the machine; their filled silhouette is the
outline. Text, walls, people, columns and dimension layers are left out.

Usage: python scripts/buildFactoryMaps.py [--src DIR] [--only images|positions]      then: python scripts/make3dMaps.py
"""
from __future__ import annotations

import argparse
import json
import re
import struct
import zipfile
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
import pymupdf

ROOT = Path(__file__).resolve().parent.parent
MAPS = ROOT / 'src' / 'assets' / 'maps'
POSITIONS = ROOT / 'src' / 'data' / 'machinePositions.json'
FIXES = Path(__file__).with_name('factoryMapFixes.json')
SURROUNDINGS_C = Path(__file__).with_name('factoryCSurroundings.json')
PPTX = 'KVH-Fixed Asset Controlling-Layout Assign bb.pptx'

PAGE_W = 3570
OCT_PX = 3572 / 1190.55  # JSON pt -> October page px
FACTORIES = {
    'A': {
        'layout': 'floor1', 'image': 'floor1-press', 'pdf': 'LT2-1st Floor_FAC A_M.HIEN_20261205.pdf', 'frame': (1226, 718), 'scale': 3,
        'json_to_frame': (0.902816, 0.901947, 151.84502, 23.05607),  # sx, sy, tx, ty
        'oct_to_dec': [[1.0533125, -4.31e-05, -131.7786102], [-6.6e-06, 1.0532229, -117.9491577]],
        'slide': 'image3.png', 'slide_to_frame': [[0.847401, -4e-05, -79.030452], [-2e-05, 0.846593, -37.973874]],
        # Frame rectangles taken from the PDF; everything else comes from the slide.
        'pdf_rects': [(205, 131.5, 1193, 702)], 'blank': [(630, 0, 865, 5)], 'gamma': 1.5, 'min_line': 4, 'column_min': 19,
    },
    'B': {
        'layout': 'floor2', 'image': 'floor1-guide', 'pdf': 'LT2-1st Floor_FAC B_D.BINH_20261203.pdf', 'frame': (1178, 509), 'scale': 3,
        'json_to_frame': (0.860427, 0.860744, 189.543302, -112.941695),
        'oct_to_dec': [[1.0685117, 2.96e-05, -86.228241], [-1.56e-05, 1.0685433, -92.5698853]],
        'slide': 'image4.png', 'slide_to_frame': [[0.718196, 0.000107, -104.495202], [0.000403, 0.71852, -22.183242]],
        'pdf_rects': [(272, 42, 1118, 478), (288, 466, 1118, 503), (1117, 50, 1137, 112), (1117, 112, 1134, 478), (600, 5.5, 772, 36)],
        'blank': [], 'gamma': 1.6, 'min_line': 3, 'column_min': None,  # solid squares are machine parts on this drawing
    },
    'C': {
        'layout': 'floor4', 'image': 'floor1-mold', 'pdf': 'LT2-1st Floor_FAC C_M.HIEN_20261205.pdf', 'frame': (467, 737), 'scale': 4,
        'json_to_frame': (0.56219, 0.562398, -100.1492, 2.068571),
        'oct_to_dec': [[1.0322007, -9.7e-06, -41.8079643], [-3.78e-05, 1.0324072, -128.6997223]],
        'surroundings': SURROUNDINGS_C,
        'pdf_rects': [(45.3, 56, 414.5, 426), (45.3, 425, 383, 460)], 'blank': [], 'gamma': 1.5, 'min_line': 4, 'column_min': 22,
    },
}
WAREHOUSE = {'image': 'floor1-warehouse', 'frame': (890, 754), 'scale': 2, 'slide': 'image5.png',
             'slide_to_frame': [[0.854264, -0.000229, 15.514215], [0.00012, 0.853903, 1.780209]]}
# Whole drawing from the PDF; page_to_frame registered on the former image (ECC 0.98).
FLOOR2 = {'image': 'floor2-all', 'pdf': 'LT2-2nd Floor_FAC A-B-C_M.HIEN_20261205.pdf', 'frame': (1228, 717), 'scale': 3,
          'page_to_frame': [[0.3612845, -1.87e-05, -30.6413999], [7.8e-06, 0.361341, -86.9109943]],
          'pdf_rects': [(0, 0, 1228, 717)], 'blank': [], 'gamma': 1.5, 'min_line': 4,
          'desks': (778, 158, 889, 224)}  # office desks (frame px), labelled with employee names on the plot
# Labels kept on the desks; every other text there is taken for a name and left out of the image.
DESK_LABELS = {'TE', 'MA', 'HR', 'QA', 'PC', 'GA', 'NEW', 'BLANK', 'VISITOR', '3D', 'Printer',
               'TE/MA', 'PRO/PRO IT', 'QA/QC', 'PC/PU', 'INFRA/IT/GA'}

# ---------------------------------------------------------------- images


def gray_of(data: bytes) -> np.ndarray:
    im = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
    if im.ndim == 2:
        return im
    if im.shape[2] == 4:
        a = im[:, :, 3:] / 255
        im = (im[:, :, :3] * a + 255 * (1 - a)).astype(np.uint8)
    return cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)


def page_to_frame(f: dict) -> np.ndarray:
    if 'page_to_frame' in f:
        return np.vstack([f['page_to_frame'], [0, 0, 1]])
    sx, sy, tx, ty = f['json_to_frame']
    return np.array([[sx / OCT_PX, 0, tx], [0, sy / OCT_PX, ty], [0, 0, 1]]) @ np.linalg.inv(np.vstack([f['oct_to_dec'], [0, 0, 1]]))


def slide_layer(f: dict, slide: np.ndarray) -> np.ndarray:
    k, (w, h) = f['scale'], f['frame']
    b = cv2.warpAffine(slide, np.array(f['slide_to_frame']) * k, (w * k, h * k), flags=cv2.INTER_CUBIC, borderValue=255).astype(np.float32)
    b += b - cv2.GaussianBlur(b, (0, 0), k * 0.8)  # the slides hold about 1 px per frame px: sharpen
    return 255 * np.clip((b - 40) / (225 - 40), 0, 1)


def vector_layer(f: dict) -> np.ndarray:
    k, (w, h) = f['scale'], f['frame']
    doc, z = json.loads(f['surroundings'].read_text(encoding='utf-8')), 2 * k  # draw at 2x, then average down
    px = lambda flat: np.int32(np.reshape(flat, (-1, 2)) * z * 16)
    im = np.full((h * z, w * z), 255, np.uint8)
    for width, *flat in doc['lines']:
        cv2.polylines(im, [px(flat)], False, 0, max(1, round(width * z)), cv2.LINE_AA, 4)
    for rings in doc['fills']:
        cv2.fillPoly(im, [px(r) for r in rings], 0, cv2.LINE_AA, 4)
    return cv2.resize(im, (w * k, h * k), interpolation=cv2.INTER_AREA).astype(np.float32)


def remove_names(f: dict, page: pymupdf.Page) -> None:
    """Takes the employee names off the desks (text only, the drawing stays)."""
    m, pt = page_to_frame(f), PAGE_W / page.rect.width
    x0, y0, x1, y1 = f['desks']
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            box = pymupdf.Rect(line['bbox'])
            cx, cy = (m @ [(box.x0 + box.x1) / 2 * pt, (box.y0 + box.y1) / 2 * pt, 1])[:2]
            if x0 < cx < x1 and y0 < cy < y1 and ' '.join(''.join(s['text'] for s in line['spans']).split()) not in DESK_LABELS:  # split: also NBSP
                page.add_redact_annot(box, fill=False, cross_out=False)
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)


def pdf_layer(f: dict, page: pymupdf.Page) -> np.ndarray:
    k, (w, h) = f['scale'], f['frame']
    to_frame, pt = page_to_frame(f), PAGE_W / page.rect.width
    s = 2 * k * np.sqrt(abs(np.linalg.det(to_frame[:2, :2]))) * pt  # render at 2x, then average down
    # The app shows the image at about 40% of its size: thinner lines would fade to pale gray there.
    pymupdf.TOOLS.set_graphics_min_line_width(f['min_line'])
    pm = page.get_pixmap(matrix=pymupdf.Matrix(s, s), colorspace=pymupdf.csGRAY, alpha=False)
    pymupdf.TOOLS.set_graphics_min_line_width(0)
    raw = np.frombuffer(pm.samples, np.uint8).reshape(pm.h, pm.stride)[:, :pm.w]
    m = np.diag([2 * k, 2 * k, 1]) @ to_frame @ np.diag([pt / s, pt / s, 1])
    im = cv2.warpAffine(raw, m[:2], (w * k * 2, h * k * 2), flags=cv2.INTER_LINEAR, borderValue=255)
    im = cv2.resize(im, (w * k, h * k), interpolation=cv2.INTER_AREA)
    return 255 * (im / 255.0) ** f['gamma']  # keeps anti-aliased edges dark


def png4(gray: np.ndarray) -> bytes:
    """16-level gray PNG (4 bits per pixel): a line drawing needs no more."""
    v = np.round(np.clip(gray, 0, 255) / 17).astype(np.uint8)
    h, w = v.shape
    v = np.pad(v, ((0, 0), (0, w % 2)))
    raw = np.hstack([np.zeros((h, 1), np.uint8), v[:, ::2] << 4 | v[:, 1::2]]).tobytes()
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 4, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def write_image(src: Path, f: dict) -> str:
    k = f['scale']
    if 'surroundings' in f:
        out = vector_layer(f)
    elif 'slide' not in f:
        out = np.full((f['frame'][1] * k, f['frame'][0] * k), 255, np.float32)
    else:
        with zipfile.ZipFile(src / PPTX) as z:
            out = slide_layer(f, gray_of(z.read(f"ppt/media/{f['slide']}")))
    if 'pdf' in f:
        doc = pymupdf.open(src / f['pdf'])
        page = doc[0]
        if 'desks' in f:
            remove_names(f, page)
        pdf = pdf_layer(f, page)
        for x0, y0, x1, y1 in f['pdf_rects']:
            box = np.s_[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)]
            out[box] = pdf[box]
        for x0, y0, x1, y1 in f['blank']:
            out[y0 * k:y1 * k, x0 * k:x1 * k] = 255
    data = png4(out)
    (MAPS / f"{f['image']}.png").write_bytes(data)
    return f"{f['image']}.png: {out.shape[1]}x{out.shape[0]}, {len(data) // 1024} KB"


# ---------------------------------------------------------------- outlines

Z = 2  # working raster: Z px per page px
PAD = 140 * Z
MAX_STROKE = 620  # page px; longer strokes are walls, zone borders, axes
MAX_PART = 330  # page px; larger connected drawings are structure, not one machine
SKIP_LAYERS = {'Cong nhan', 'WALL', 'TUONG', 'TUONGDAM', 'CUA', 'COL', 'COT', 'COLUMN', 'dau cat', 'VIA HE', 'DIM', '0DIM', 'DIM2', 'HATCH',
               'HACTH', 'GRID', 'CHỮ', '0TEXT', 'T TÊN MÁY', 'STAIR', 'AM_5', 'cay-tret'}


def ones(n: int) -> np.ndarray:
    return np.ones((n, n), np.uint8)


def filled(m: np.ndarray) -> np.ndarray:
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return cv2.drawContours(np.zeros_like(m), cs, -1, 1, -1)


def poly_mask(rings, roi, grow: int = 0) -> np.ndarray:
    x0, y0, x1, y1 = roi
    m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    for r in rings:
        cv2.fillPoly(m, [np.int32(np.round(np.array(r) * Z - [x0, y0]))], 1)
    return cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1,) * 2)) if grow else m


def draw_strokes(page: pymupdf.Page) -> np.ndarray:
    """Machine strokes of the drawing, without text, walls, people, dimensions."""
    k = PAGE_W / page.rect.width
    ink = np.zeros((int(page.rect.height * k * Z) + 4, PAGE_W * Z + 4), np.uint8)
    sc = k * Z * 16
    p = lambda q: [int(q[0] * sc), int(q[1] * sc)]
    for d in page.get_cdrawings():
        if d.get('layer') in SKIP_LAYERS:
            continue
        for it in d['items']:
            if it[0] == 'l':
                seg = [p(it[1]), p(it[2])]
            elif it[0] == 'c':
                a, b, c, e = (np.array(q) for q in it[1:5])
                t = np.linspace(0, 1, 9)[:, None]
                seg = (((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e) * sc).astype(int).tolist()
            elif it[0] == 're':
                x0, y0, x1, y1 = it[1][:4]
                seg = [p(q) for q in ((x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0))]
            else:
                q = it[1]
                seg = [p(q[0]), p(q[1]), p(q[3]), p(q[2]), p(q[0])]
            a = np.array(seg, np.int32)
            if ((a.max(0) - a.min(0)) / 16).max() <= MAX_STROKE * Z / 2:
                cv2.polylines(ink, [a], False, 255, 1, cv2.LINE_8, 4)
    return ink


def columns_of(page: pymupdf.Page, smallest: int | None) -> np.ndarray:
    """Solid black squares = concrete columns, never part of a machine."""
    k = PAGE_W / page.rect.width
    pm = page.get_pixmap(matrix=pymupdf.Matrix(k, k), colorspace=pymupdf.csGRAY, alpha=False)
    black = (np.frombuffer(pm.samples, np.uint8).reshape(pm.h, pm.stride)[:, :pm.w] < 60).astype(np.uint8)
    out = np.zeros_like(black)
    if smallest:
        n, _, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(black, cv2.MORPH_OPEN, ones(13)))
        for x, y, w, h, a in st[1:n]:
            if a > 0.9 * w * h and max(w, h) < 46 and min(w, h) >= smallest:
                out[max(y - 1, 0):y + h + 1, max(x - 1, 0):x + w + 1] = 1
    return cv2.resize(out, None, fx=Z, fy=Z, interpolation=cv2.INTER_NEAREST)


def seeds_of(f: dict, machines: list[dict], fix: dict) -> dict[str, list]:
    """code -> [location -> rings] in December page px, with the October -> December changes applied."""
    m = np.array(f['oct_to_dec'])
    seed = {}
    for x in machines:
        seed[x['code']] = [[(np.array(r) * OCT_PX @ m[:, :2].T + m[:, 2]).tolist() for r in loc.get('p') or [[
            [loc['x'], loc['y']], [loc['x'] + loc['w'], loc['y']], [loc['x'] + loc['w'], loc['y'] + loc['h']], [loc['x'], loc['y'] + loc['h']]]]]
            for loc in x['locations']]
    october = dict(seed)
    for code, i in fix.get('dropLocation', {}).items():
        seed[code] = [r for j, r in enumerate(seed[code]) if j != i]
    for code in fix.get('drop', []):
        seed.pop(code)
    for code, old in fix.get('sameAs', {}).items():  # now stands where `old` stood in October
        seed[code] = october[old]
    for code, others in fix.get('merge', {}).items():
        for o in others:
            seed[code][0] += seed.pop(o)[0]
    for wrong, right in fix.get('rename', {}).items():  # code misread in the JSON; the drawing is right
        assert right not in seed, right
        seed[right] = seed.pop(wrong)
    for code, boxes in fix.get('box', {}).items():
        seed[code] = [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] for x0, y0, x1, y1 in boxes]
    return seed


def outlines_of(page: pymupdf.Page, seed: dict[str, list], fix: dict, column_min: int | None) -> dict[str, list]:
    only, add, cut = (fix.get(k, {}) for k in ('only', 'add', 'cut'))
    for table in (only, add, cut):
        assert not set(table) - set(seed), set(table) - set(seed)
    ink, columns = draw_strokes(page), columns_of(page, column_min)
    height, width = ink.shape
    _, lab, st, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    cache: dict[int, tuple] = {}

    def silhouette(k: int):
        if k not in cache:
            x, y, w, h, _ = st[k]
            cache[k] = (x, y, filled((lab[y:y + h, x:x + w] == k).astype(np.uint8)))
        return cache[k]

    items = [(c, i, r) for c, locs in seed.items() for i, r in enumerate(locs)]
    claims: dict[int, list] = {}  # drawing part -> [(share of it inside the machine's polygon, machine)]
    info = {}
    for c, i, r in items:
        p = np.concatenate([np.array(q) for q in r]) * Z
        x0, y0 = np.maximum(np.floor(p.min(0)).astype(int) - 2, 0)
        x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int) + 2, [width, height])
        pm = poly_mask(r, (x0, y0, x1, y1))
        info[c, i] = ((x0, y0, x1, y1), pm)
        for k in np.unique(lab[y0:y1, x0:x1][pm > 0]):
            if k == 0 or max(st[k][2], st[k][3]) > MAX_PART * Z or st[k][2] * st[k][3] < 30 * Z * Z:
                continue
            sx, sy, sm = silhouette(k)
            a0, b0, a1, b1 = max(sx, x0), max(sy, y0), min(sx + sm.shape[1], x1), min(sy + sm.shape[0], y1)
            ov = int((sm[b0 - sy:b1 - sy, a0 - sx:a1 - sx] & pm[b0 - y0:b1 - y0, a0 - x0:a1 - x0]).sum())
            if ov:
                claims.setdefault(int(k), []).append((ov / max(1, sm.sum()), (c, i)))

    out: dict[str, list] = {}
    for c, i, r in items:
        roi, pm = info[c, i]
        x0, y0, x1, y1 = max(roi[0] - PAD, 0), max(roi[1] - PAD, 0), min(roi[2] + PAD, width), min(roi[3] + PAD, height)
        big, near, area = np.zeros((y1 - y0, x1 - x0), np.uint8), poly_mask(r, (x0, y0, x1, y1), 3), int(pm.sum())
        for k, cl in claims.items():
            mine = [v for v, w in cl if w == (c, i)]
            if not mine:
                continue
            me, other = mine[0], max((v for v, w in cl if w != (c, i)), default=0)
            sx, sy, sm = silhouette(k)
            size = sm.sum()
            whole = me >= 0.9 if c in fix.get('box', {}) else (me >= 0.55 and other < 0.2) or (me >= 0.3 and other < 0.05 and size < 2.6 * area)
            if (me < 0.12 and size > 400) or (not whole and other > me and me < 0.3):
                continue
            a0, b0, a1, b1 = max(sx, x0), max(sy, y0), min(sx + sm.shape[1], x1), min(sy + sm.shape[0], y1)
            s = sm[b0 - sy:b1 - sy, a0 - sx:a1 - sx]
            dst = np.s_[b0 - y0:b1 - y0, a0 - x0:a1 - x0]
            big[dst] |= s if whole else s & near[dst]
        inside = poly_mask(r, (x0, y0, x1, y1))
        cover = lambda: (big & inside).sum() / max(1, area)
        if cover() < 0.66:  # strokes merged with structure: clip the ink to the polygon instead
            big |= filled(cv2.morphologyEx((ink[y0:y1, x0:x1] > 0).astype(np.uint8) & near, cv2.MORPH_CLOSE, ones(5)))
        cov = cover()
        frame = (x0 - 6, y0 - 6, x1 + 6, y1 + 6)
        big = filled(cv2.morphologyEx(cv2.copyMakeBorder(big, 6, 6, 6, 6, cv2.BORDER_CONSTANT), cv2.MORPH_CLOSE, ones(7)))
        if c in add:
            big = filled(cv2.morphologyEx(big | poly_mask(add[c], frame), cv2.MORPH_CLOSE, ones(5)))
        big = cv2.morphologyEx(big, cv2.MORPH_OPEN, ones(9))  # drops the bumps left by text
        if c in only:
            big = poly_mask(only[c], frame)
        if c in cut:
            big[poly_mask(cut[c], frame) > 0] = 0
        if c not in only:
            col = np.zeros_like(big)
            v = columns[y0:y1, x0:x1]
            col[6:6 + v.shape[0], 6:6 + v.shape[1]] = v
            if (big & col).sum() > 200:
                big[col > 0] = 0
                big = cv2.morphologyEx(big, cv2.MORPH_OPEN, ones(9))
        cs, _ = cv2.findContours(big, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        areas = [cv2.contourArea(q) for q in cs]
        rings = [(cv2.approxPolyDP(q, 1.1, True)[:, 0, :] + [x0 - 6, y0 - 6]) / Z for q, a in zip(cs, areas) if a >= max(0.05 * sum(areas), 60)]
        if (cov < 0.25 and c not in only) or not rings:
            print('  no strokes found, JSON polygon kept:', c)
            rings = [np.array(q) for q in r]
        out.setdefault(c, []).append(sorted(rings, key=lambda q: -cv2.contourArea(np.float32(q))))
    return out


def positions_of(src: Path, name: str) -> tuple[str, list[dict]]:
    f, fix = FACTORIES[name], json.loads(FIXES.read_text(encoding='utf-8'))[name]
    machines = json.loads((src / f'factory{name}-f1-machines_20261228.json').read_text(encoding='utf-8'))['machines']
    page, to_frame = pymupdf.open(src / f['pdf'])[0], page_to_frame(f)
    found = outlines_of(page, seeds_of(f, machines, fix), fix, f['column_min'])
    pct = lambda r: np.round((np.c_[r, np.ones(len(r))] @ to_frame.T)[:, :2] / f['frame'] * 100, 2)
    rows = []
    for code in sorted(found, key=lambda c: (c[0], int(re.sub(r'\D', '', c)), c)):
        locs = [[pct(r) for r in loc] for loc in found[code]]
        rows.append({
            'code': code,
            **({'uncertain': True} if code in fix['uncertain'] else {}),
            'centers': [np.round((loc[0].min(0) + loc[0].max(0)) / 2, 2).tolist() for loc in locs],  # centre of the main body
            'outlines': [r.tolist() for loc in locs for r in loc],
        })
    return f['layout'], rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--src', type=Path, default=Path.home() / 'Downloads', help='folder with the source files (default ~/Downloads)')
    ap.add_argument('--only', choices=('images', 'positions'))
    args = ap.parse_args()
    with ProcessPoolExecutor(3) as pool:
        images = [pool.submit(write_image, args.src, f) for f in (*FACTORIES.values(), WAREHOUSE, FLOOR2)] if args.only != 'positions' else []
        layouts = [pool.submit(positions_of, args.src, name) for name in FACTORIES] if args.only != 'images' else []
        for job in images:
            print(job.result())
        if layouts:
            result = dict(job.result() for job in layouts)
            # One machine per line keeps diffs readable.
            body = ',\n'.join(f'  "{k}": [\n' + ',\n'.join('    ' + json.dumps(r, separators=(',', ':')) for r in rows) + '\n  ]' for k, rows in result.items())
            POSITIONS.write_text('{\n' + body + '\n}\n', encoding='utf-8')
            print(f"{POSITIONS.name}: {({k: len(v) for k, v in result.items()})}, {POSITIONS.stat().st_size // 1024} KB")


if __name__ == '__main__':
    main()
