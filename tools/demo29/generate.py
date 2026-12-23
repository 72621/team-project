"""Render the offline JS inputs without importing the test oracle."""
import json
import re
import os
import subprocess
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from docx import Document
from openpyxl import Workbook
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.lib.utils import ImageReader

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'output/demo29'
FONT = os.getenv('DEMO29_FONT', 'C:/Windows/Fonts/msyh.ttc')
LABEL = '合成演示材料 / 云海市智慧校园项目 / '
STAMP = datetime(2026, 6, 30)
pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))


def pdf(d, path, label):
    c = canvas.Canvas(str(path), pagesize=(600, 800), invariant=True)
    for page, unit in enumerate(d['units'], 1):
        rows = [r for r in d['rows'] if r['page'] == page]
        scan = d['scan'] == page or unit['status'] == 'blank'
        if scan:
            image = Image.new('RGB', (1200, 1600), 'white')
            draw = ImageDraw.Draw(image)
            font = ImageFont.truetype(FONT, 24)
            draw.text((96, 64), label, font=font, fill='black')
        else:
            c.setFont('STSong-Light', 12)
            c.drawString(48, 754, label)
        for i, row in enumerate(rows):
            y = 110 + 38*i
            if d['id'] == 'tech':
                c.rect(40, 800-y-28, 520, 38)
            text = row['text']
            if scan:
                for j, ch in enumerate(text):
                    draw.text((96 + j*24, 2*y), ch, font=font, fill='black')
            else:
                # Keep digits contiguous for extractors while matching the shared Anchor box.
                width = pdfmetrics.stringWidth(text, 'STSong-Light', 12)
                if width > 0:
                    line = c.beginText(48, 800-y-13)
                    line.setFont('STSong-Light', 12)
                    line.setHorizScale(100 * len(text) * 12 / width)
                    line.textOut(text)
                    c.drawText(line)
        if scan:
            c.drawImage(ImageReader(image), 0, 0, 600, 800)
        c.showPage()
    c.save()


def office(d, path, label):
    if path.suffix == '.docx':
        doc = Document()
        doc.sections[0].header.paragraphs[0].text = label
        for row in d['rows']:
            doc.add_paragraph(row['text'])
        doc.core_properties.created = doc.core_properties.modified = STAMP
    else:
        doc = Workbook()
        ws = doc.active
        ws.title = '明细'
        ws.oddHeader.center.text = label
        ws.merge_cells('A1:B1')
        ws['A1'] = label
        ws.column_dimensions['A'].width = 98
        for row in d['rows']:
            ws.append([row['text']])
        doc.properties.created = STAMP
    doc.save(path)
    # Normalize Office timestamps, including openpyxl's automatic modified field.
    with ZipFile(path) as z:
        entries = [(k, z.read(k)) for k in z.namelist()]
    with ZipFile(path, 'w', ZIP_DEFLATED) as z:
        for key, data in entries:
            if key == 'docProps/core.xml':
                data = re.sub(rb'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', b'2026-06-30T00:00:00Z', data)
            z.writestr(ZipInfo(key, STAMP.timetuple()[:6]), data, ZIP_DEFLATED)


def main():
    script = """import {demoBundle} from './web/audit/phase3/demo.js'
    console.log(JSON.stringify([1,2,3].map(demoBundle)))"""
    bundles = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT))
    for bundle in bundles:
        folder = OUT / ('V' + str(bundle['version']))
        (folder / 'assets').mkdir(exist_ok=True, parents=True)
        for d in bundle['docs'] + [a['document'] for a in bundle['assets']]:
            path = (folder / 'assets' if d['id'].startswith('asset-') else folder) / d['name']
            label = LABEL + d['revision']
            (pdf if path.suffix == '.pdf' else office)(d, path, label)
        (folder / 'manifest.json').write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding='utf8')
        print(folder)


if __name__ == '__main__':
    main()
