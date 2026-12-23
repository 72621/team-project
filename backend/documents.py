"""Local structure extraction. Never send binary documents to the model."""

import re
from collections import Counter
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from threading import Lock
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


def parse(blob, name, kind):
    rows, warnings = [], []
    chapter = []

    def add(text, loc, page=None, **extra):
        if not text.strip():
            return
        rows.append(
            dict(
                text=text.strip(),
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
            for i, (box, text, score) in enumerate(lines, 1):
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
                    bbox=bbox,
                )
        except Exception:
            warnings.append(loc + " 图片识别失败，请补录原文")

    def table(grid, label, page=None, box=None, headers=None):
        clean = [[str(x or "").strip() for x in cells] for cells in grid]
        if not clean:
            return []
        heads = headers or clean[0]
        for n, cells in enumerate(clean, 1):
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
                    bbox=box,
                )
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
                m = re.match(r"(?:Heading|标题)\s*(\d+)", style, re.I)
                if m:
                    chapter[:] = chapter[: int(m[1]) - 1] + [node.text.strip()]
                add(node.text, loc)
            for n, el in enumerate(node._element.iter(qn("a:blip")), 1):
                part = doc.part.related_parts.get(el.get(qn("r:embed")))
                if part:
                    scan(part.blob, loc + f" · 图片 {n}")
                else:
                    warnings.append(loc + " 外链图片未读取")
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
                for page in pdf:
                    margin.update(
                        {
                            signature(b[4])
                            for b in page.get_text("blocks")
                            if b[6] == 0 and edge(page, b)
                        }
                    )
            last = None
            for page in pdf:
                number = page.number + 1
                label = f"第 {number} 页"
                start = len(rows)
                try:
                    boxes = []
                    try:
                        tables = page.find_tables().tables
                    except Exception:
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
                        )
                        last = (
                            number,
                            bounds[3] > page.rect.height * 0.78,
                            heads,
                            title,
                        )
                        boxes.append(pymupdf.Rect(bounds))
                    for j, b in enumerate(page.get_text("blocks", sort=True), 1):
                        if b[6] != 0 or any(
                            rect.contains(pymupdf.Rect(b[:4])) for rect in boxes
                        ):
                            continue
                        if edge(page, b) and margin[signature(b[4])] >= max(
                            3, len(pdf) * 0.6
                        ):
                            continue
                        for k, line in enumerate(b[4].splitlines(), 1):
                            if re.match(
                                r"^第[一二三四五六七八九十\d]+章.{1,60}$", line
                            ):
                                chapter[:] = [line]
                            add(
                                line,
                                f"{label} · 块 {j} 行 {k}",
                                number,
                                bbox=list(b[:4]),
                            )
                    images = page.get_image_info()
                    if len(rows) == start:
                        scan(
                            page.get_pixmap(matrix=pymupdf.Matrix(2, 2)).tobytes(),
                            label,
                            number,
                            list(page.rect),
                        )
                    else:
                        for k, img in enumerate(images, 1):
                            rect = pymupdf.Rect(img["bbox"]) & page.rect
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
                except Exception:
                    warnings.append(label + " 解析不完整，请核实原页")
    elif ext in {".png", ".jpeg", ".jpg"}:
        scan(blob, name)
    else:
        raise ValueError("增强解析支持 DOCX、PDF 和图片")
    if not rows and not warnings:
        warnings.append("未取得有效正文")
    return dict(name=name, kind=kind, rows=rows, warnings=warnings)
