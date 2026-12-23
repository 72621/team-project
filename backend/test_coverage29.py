import unittest
from io import BytesIO
from unittest.mock import patch

import pymupdf
from docx import Document
from PIL import Image

from .documents import parse, scan_bounds


class Coverage(unittest.TestCase):
    def test_rotated_lines_and_empty_page(self):
        with pymupdf.open() as pdf:
            page = pdf.new_page(width=300, height=400)
            page.insert_text((30, 80), "First line\nSecond line")
            page.set_rotation(90)
            pdf.new_page()
            d = parse(pdf.tobytes(), "test.pdf", "招标文件")
            self.assertEqual([u["status"] for u in d["units"]], ["ok", "blank"])
            self.assertEqual(len(d["rows"]), 2)
            a, b = [r["boxes"][0] for r in d["rows"]]
            self.assertGreater(a["x"], b["x"])
            self.assertAlmostEqual(a["y"], 0.1, places=3)

    def test_ocr(self):
        img = BytesIO()
        Image.new("RGB", (120, 80), "white").save(img, format="PNG")
        pts = [[10, 20], [50, 20], [50, 40], [10, 40]]
        rect = scan_bounds(pts, 90, 120, 80, pymupdf.Rect(100, 30, 220, 110))
        self.assertEqual(list(rect), [180, 40, 200, 80])
        with patch(
            "backend.documents.ocr", return_value=(0.63, 90, [(pts, "复查", 0.63)])
        ):
            data = parse(img.getvalue(), "test.png", "投标文件")
            self.assertEqual(data["units"][0]["status"], "partial")
            self.assertAlmostEqual(data["rows"][0]["boxes"][0]["x"], 80 / 120)
        with patch("backend.documents.ocr", side_effect=ValueError):
            data = parse(img.getvalue(), "test.png", "投标文件")
            self.assertFalse(data["units"][0]["rowIds"])
            self.assertEqual(data["units"][0]["status"], "failed")

    def test_office_units(self):
        doc = Document()
        doc.add_paragraph("标题😀")
        doc.add_paragraph("")
        doc.add_table(2, 2).cell(1, 1).text = "合同"
        data = BytesIO()
        doc.save(data)
        result = parse(data.getvalue(), "test.docx", "商务文件")
        self.assertEqual(result["rows"][0]["end"], 4)
        self.assertEqual(
            [u["kind"] for u in result["units"]],
            ["paragraph", "paragraph", "tableRow", "tableRow"],
        )
        self.assertEqual(
            [u["status"] for u in result["units"]], ["ok", "blank", "blank", "ok"]
        )

    def test_header_only_and_truncated_date(self):
        with pymupdf.open() as pdf:
            page = pdf.new_page(width=300, height=400)
            page.insert_text((25, 23), "Repeated header")
            result = parse(pdf.tobytes(), "header.pdf", "招标文件")
            self.assertEqual(result["units"][0]["status"], "partial")
            self.assertIn("页眉", result["warnings"][0])
        img = BytesIO()
        Image.new("RGB", (120, 80), "white").save(img, format="PNG")
        box = [[10, 20], [50, 20], [50, 40], [10, 40]]
        with patch(
            "backend.documents.ocr", return_value=(0.9, 0, [(box, "有效期至2", 0.9)])
        ):
            result = parse(img.getvalue(), "scan.png", "资格文件")
            self.assertEqual(result["units"][0]["status"], "partial")
            self.assertIn("日期疑似截断", result["warnings"][0])
