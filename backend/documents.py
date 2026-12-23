"""Local structure extraction. Never send binary documents to the model."""

import re
from collections import Counter
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from threading import Lock
from uuid import uuid4
from zipfile import ZipFile

import numpy as np
import pymupdf
from docx import Document
from docx.oxml.ns import qn
from PIL import Image, ImageOps

ocr_lock = Lock()


@lru_cache(maxsize=1)
def reader():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR()


def ocr(blob):
    with Image.open(BytesIO(blob)) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
        image.thumbnail((3000, 3000))
        with ocr_lock:
            options = []
            for angle in [0, 90, 270, 180]:
                rotated = image.rotate(angle, expand=True)
                lines, _ = reader()(np.asarray(rotated)[:, :, ::-1].copy())
                lines = lines or []
                confidence = sum(float(x[2]) * len(x[1]) for x in lines) / max(
                    1, sum(len(x[1]) for x in lines)
                )
                options.append((confidence, angle, lines))
                if confidence >= 0.88:
                    break
            return max(options, key=lambda x: x[0])


def normalized(rect, bounds):
    rect = pymupdf.Rect(rect) & bounds
    if rect.is_empty:
        return []
    return [
        {
            "x": (rect.x0 - bounds.x0) / bounds.width,
            "y": (rect.y0 - bounds.y0) / bounds.height,
            "w": rect.width / bounds.width,
            "h": rect.height / bounds.height,
        }
    ]


def scan_bounds(points, angle, width, height, clip):
    # Pillow rotates counterclockwise with expand=True. Undo before crop translation.
    def inverse(x, y):
        return {
            0: (x, y),
            90: (width - y, x),
            180: (width - x, height - y),
            270: (y, height - x),
        }[angle]

    coords = [inverse(float(x), float(y)) for x, y in points]
    xs = [clip.x0 + x * clip.width / width for x, _ in coords]
    ys = [clip.y0 + y * clip.height / height for _, y in coords]
    return pymupdf.Rect(min(xs), min(ys), max(xs), max(ys))


def parse(blob, name, kind):
    rows, warnings = [], []
    chapter = []
    doc_id, revision = str(uuid4()), str(uuid4())
    units, ignored = [], []
    viewport = None

    def finish(unit_kind, loc, start, warning_start, page=None):
        ids = [r["rowId"] for r in rows[start:]]
        reason = "；".join(warnings[warning_start:])
        status = (
            ("partial" if ids else "failed") if reason else ("ok" if ids else "blank")
        )
        units.append(
            {
                "id": f"{revision}/u{len(units)}",
                "docId": doc_id,
                "revision": revision,
                "kind": unit_kind,
                "loc": loc,
                "page": page,
                "status": status,
                "reason": reason,
                "rowIds": ids,
            }
        )

    def add(text, loc, page=None, **extra):
        if not text.strip():
            return
        target = ignored if extra.pop("ignored", False) else rows
        if viewport and extra.get("bbox") and "boxes" not in extra:
            extra["boxes"] = normalized(
                pymupdf.Rect(extra["bbox"]) * viewport.rotation_matrix, viewport.rect
            )
        target.append(
            dict(
                text=text.strip(),
                docId=doc_id,
                revision=revision,
                rowId=f"{revision}/r{len(rows) + len(ignored)}",
                start=0,
                end=len(text.strip().encode("utf-16-le")) // 2,
                method="OCR" if extra.get("scan") else "本机文本",
                loc=loc,
                file=name,
                kind=kind,
                chapter=" / ".join(chapter),
                page=page,
                **extra,
            )
        )

    def scan(data, loc, page=None, bbox=None):
        try:
            confidence, angle, lines = ocr(data)
            if not lines or confidence < 0.5:
                raise ValueError()
            with Image.open(BytesIO(data)) as raw:
                image = ImageOps.exif_transpose(raw)
                image.thumbnail((3000, 3000))
                width, height = image.size
            clip = pymupdf.Rect(bbox or [0, 0, width, height])
            for i, (box, text, score) in enumerate(lines, 1):
                if re.search(
                    r"(?:有效期至|截止日期|到期日)[：:\s]*\d{0,3}$", text.strip()
                ):
                    warnings.append(f"{loc} OCR 第{i}行日期疑似截断，请核实")
                if float(score) < 0.75:
                    warnings.append(f"{loc} OCR 第{i}行置信度低，请核实")
                add(
                    text,
                    f"{loc} · OCR {i}",
                    page,
                    scan=True,
                    confidence=round(float(score), 3),
                    rotation=angle,
                    ocrBox=np.asarray(box).tolist(),
                    boxes=normalized(
                        scan_bounds(box, angle, width, height, clip),
                        viewport.rect if viewport else clip,
                    ),
                    bbox=bbox,
                )
        except Exception:  # noqa: BLE001 - isolate third-party parser failures per unit
            warnings.append(loc + " 图片识别失败，请补录原文")

    def table(grid, label, page=None, box=None, headers=None, row_boxes=None):
        clean = [[str(x or "").strip() for x in cells] for cells in grid]
        if not clean:
            return []
        heads = headers or clean[0]
        for n, cells in enumerate(clean, 1):
            start, w = len(rows), len(warnings)
            line = " | ".join(cells)
            if any(cells):
                add(
                    line,
                    f"{label} · 第 {n} 行",
                    page,
                    blockType="table",
                    table=label,
                    headers=heads,
                    cells=cells,
                    bbox=row_boxes[n - 1] if row_boxes else box,
                )
            if page is None:
                finish("tableRow", f"{label} · 第 {n} 行", start, w)
        return heads

    ext = Path(name).suffix.lower()
    if ext == ".docx":
        with ZipFile(BytesIO(blob)) as z:
            if sum(i.file_size for i in z.infolist()) > 160 * 1024**2:
                raise ValueError("文档解压后过大")
        doc = Document(BytesIO(blob))
        p = t = 0
        for node in doc.iter_inner_content():
            if hasattr(node, "rows"):
                t += 1
                grid = []
                for row in node.rows:
                    grid.append(
                        [""] * row.grid_cols_before
                        + [c.text for c in row.cells]
                        + [""] * row.grid_cols_after
                    )
                depth = 0
                for row in node.rows:
                    if (
                        row._tr.find("./" + qn("w:trPr") + "/" + qn("w:tblHeader"))
                        is None
                    ):
                        break
                    depth += 1
                if len(grid) > 1 and len(set(grid[0])) < len(grid[0]):
                    depth = max(depth, 2)
                heads = [
                    " / ".join(dict.fromkeys(v for v in col if v))
                    for col in zip(*grid[: max(1, depth)])
                ]
                loc = f"表 {t}"
                table(grid, loc, headers=heads)
            else:
                p += 1
                loc = f"段落 {p}"
                style = node.style.name if node.style else ""
                m = re.match(r"(?:Heading|标题)\s*(\d+)", style, re.IGNORECASE)
                if m:
                    chapter[:] = chapter[: int(m[1]) - 1] + [node.text.strip()]
                start, w = len(rows), len(warnings)
                add(node.text, loc)
                finish("paragraph", loc, start, w)
            for n, el in enumerate(node._element.iter(qn("a:blip")), 1):
                start, w = len(rows), len(warnings)
                part = doc.part.related_parts.get(el.get(qn("r:embed")))
                if part:
                    scan(part.blob, loc + f" · 图片 {n}")
                else:
                    warnings.append(loc + " 外链图片未读取")
                finish("image", loc + f" · 图片 {n}", start, w)
    elif ext == ".pdf":
        with pymupdf.open(stream=blob, filetype="pdf") as pdf:
            if pdf.needs_pass:
                raise ValueError("PDF 加密，需先解密")
            margin = Counter()

            def edge(page, b):
                return b[3] < page.rect.height * 0.08 or b[1] > page.rect.height * 0.92

            def signature(s):
                return re.sub(r"\d+", "#", s.strip())

            if len(pdf) >= 3:
                for index in range(len(pdf)):
                    try:
                        page = pdf[index]
                        margin.update(
                            {
                                signature(b[4])
                                for b in page.get_text("blocks")
                                if b[6] == 0 and edge(page, b)
                            }
                        )
                    except (RuntimeError, ValueError, IndexError):
                        warnings.append(f"第 {index + 1} 页页眉识别失败，请核实")
            last = None
            for number in range(1, len(pdf) + 1):
                label = f"第 {number} 页"
                start, w = len(rows), len(warnings)
                try:
                    viewport = page = pdf[number - 1]
                    boxes = []
                    try:
                        tables = page.find_tables().tables
                    except Exception:  # noqa: BLE001 - isolate third-party parser failures per unit
                        tables = []
                        warnings.append(label + " 表格结构需人工核对")
                    for j, t in enumerate(tables, 1):
                        grid = t.extract()
                        if len(grid) < 1:
                            continue
                        # Some PDF grids expose the two edges of a thick line as a
                        # separate column. Remove only empty, line-width columns.
                        width = len(grid[0])
                        if len(t.cells) == len(grid) * width and all(
                            len(row) == width for row in grid
                        ):
                            keep = [
                                i
                                for i in range(width)
                                if any(row[i] for row in grid)
                                or any(
                                    not box or box[2] - box[0] > 3
                                    for box in t.cells[i::width]
                                )
                            ]
                            if keep:
                                grid = [[row[i] for i in keep] for row in grid]
                        bounds = list(t.bbox)
                        continuation = (
                            last
                            and last[0] == number - 1
                            and last[1]
                            and bounds[1] < page.rect.height * 0.22
                            and len(last[2]) == len(grid[0])
                        )
                        title = last[3] if continuation else label + f" 表 {j}"
                        heads = table(
                            grid,
                            title if not continuation else title + " · 续 " + label,
                            number,
                            bounds,
                            last[2] if continuation else None,
                            [list(r.bbox) for r in t.rows]
                            if len(t.rows) == len(grid)
                            else None,
                        )
                        last = (
                            number,
                            bounds[3] > page.rect.height * 0.78,
                            heads,
                            title,
                        )
                        boxes.append(pymupdf.Rect(bounds))
                    blocks = page.get_text(
                        "dict", flags=pymupdf.TEXTFLAGS_TEXT, sort=True
                    )["blocks"]
                    for j, b in enumerate(blocks, 1):
                        strings = [
                            "".join(span["text"] for span in line["spans"])
                            for line in b["lines"]
                        ]
                        header = edge(page, b["bbox"]) and margin[
                            signature("\n".join(strings))
                        ] >= max(3, len(pdf) * 0.6)
                        for k, (line, data) in enumerate(zip(strings, b["lines"]), 1):
                            if any(
                                rect.contains(pymupdf.Rect(data["bbox"]))
                                for rect in boxes
                            ):
                                continue
                            if not header and re.match(
                                r"^第[一二三四五六七八九十\d]+章.{1,60}$", line
                            ):
                                chapter[:] = [line]
                            add(
                                line,
                                f"{label} · 块 {j} 行 {k}",
                                number,
                                bbox=list(data["bbox"]),
                                ignored=header,
                            )
                    images = page.get_image_info()
                    if len(rows) == start:
                        if not images and not blocks and not page.get_drawings():
                            continue
                        scan(
                            page.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes(),
                            label,
                            number,
                            list(page.rect),
                        )
                    else:
                        for k, img in enumerate(images, 1):
                            rect = (
                                pymupdf.Rect(img["bbox"]) * page.rotation_matrix
                            ) & page.rect
                            if rect.width < 50 or rect.height < 32:
                                continue
                            if (
                                rect.get_area() > 0.85 * page.rect.get_area()
                                and len(rows) - start > 8
                            ):
                                continue
                            scan(
                                page.get_pixmap(
                                    matrix=pymupdf.Matrix(2, 2), clip=rect
                                ).tobytes(),
                                label + f" 图片 {k}",
                                number,
                                list(rect),
                            )
                except Exception:  # noqa: BLE001 - isolate third-party parser failures per unit
                    warnings.append(label + " 解析不完整，请核实原页")
                finally:
                    page_rows = rows[start:]
                    if page_rows and all(
                        r.get("boxes")
                        and all(
                            b["y"] + b["h"] < 0.09 or b["y"] > 0.91 for b in r["boxes"]
                        )
                        for r in page_rows
                    ):
                        warnings.append(label + " 仅识别到页眉或页脚，请核实正文")
                    finish("page", label, start, w, number)
    elif ext in {".png", ".jpeg", ".jpg"}:
        scan(blob, name)
        finish("image", name, 0, 0)
    else:
        raise ValueError("增强解析支持 DOCX、PDF 和图片")
    if not rows and not warnings:
        warnings.append("未取得有效正文")
    return {
        "id": doc_id,
        "revision": revision,
        "parser": "本机增强",
        "units": units,
        "ignoredRows": ignored,
        "name": name,
        "kind": kind,
        "rows": rows,
        "warnings": warnings,
    }
