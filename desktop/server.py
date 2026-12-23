import os, sys, sqlite3, json, io, uuid, zipfile, datetime, time, threading, webbrowser, re
from pathlib import Path
from fastapi import FastAPI, HTTPException, UploadFile, Request
from fastapi.responses import Response, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.oxml.ns import qn
from docx.table import Table
import pymupdf
import uvicorn
import engine, examples as ex

ROOT = Path(__file__).resolve().parent
DB = ROOT / "data" / "local.db"
DB.parent.mkdir(exist_ok=True)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])


@app.middleware("http")
async def local(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and origin != "http://" + request.headers["host"]:
        return JSONResponse({"detail": "仅允许本机同源操作"}, 403)
    if int(request.headers.get("content-length", 0)) > 32 * 1024 * 1024:
        return JSONResponse({"detail": "单次数据请控制在 32 MB 以内"}, 413)
    res = await call_next(request)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Cache-Control"] = "no-store"
    return res


@app.exception_handler(ValueError)
async def bad(request, exc):
    return JSONResponse({"detail": str(exc)}, 400)


def now():
    return int(time.time() * 1000)


def snapshot(p):
    a = engine.audit(p)
    return dict(**a, bid=p["bid"], tender=p["tender"], date=p["updated"], duration=0)


def sample(
    name="云川市智慧校园网络升级项目", industry="教育", tender=ex.campus, bid=ex.flawed, index=0
):
    p = dict(
        id=uuid.uuid4().hex,
        name=name,
        industry=industry,
        tender=tender,
        bid=bid,
        demo=True,
        context="",
        updated=now() - index * 49000000,
        versions=[],
        draft=None,
    )
    if bid:
        p["versions"].append(snapshot(p))
    return p


def initial():
    kb = [
        dict(id=uuid.uuid4().hex, title=t, category=c, text=s, demo=True)
        for t, c, _, s in ex.library
    ]
    ps = [sample()] + [sample(*r, index=i + 1) for i, r in enumerate(ex.other)]
    ps[1]["draft"] = engine.draft(ps[1], kb, False)
    return dict(projects=ps, kb=kb, rev=0)


@app.get("/api/ready")
def ready():
    return {"name": "BiaoZhiTong"}


@app.get("/api/state")
def state():
    with sqlite3.connect(DB) as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY,rev INTEGER,data TEXT)"
        )
        row = db.execute("SELECT data FROM workspace WHERE id=1").fetchone()
        if not row:
            db.execute(
                "INSERT OR IGNORE INTO workspace VALUES (1,0,?)",
                (json.dumps(initial(), ensure_ascii=False),),
            )
            row = db.execute("SELECT data FROM workspace WHERE id=1").fetchone()
        return {**json.loads(row[0]), "qwen": (engine.ROOT / "qwen.gguf").exists()}


@app.put("/api/state")
def save(body: dict):
    body.pop("qwen", None)
    rev = int(body["rev"])
    body["rev"] = rev + 1
    with sqlite3.connect(DB) as db:
        n = db.execute(
            "UPDATE workspace SET rev=?,data=? WHERE id=1 AND rev=?",
            (rev + 1, json.dumps(body, ensure_ascii=False), rev),
        )
        if not n.rowcount:
            raise HTTPException(409, "其他窗口已更新数据，请复制修改内容后刷新页面。")
    return {"rev": rev + 1}


@app.get("/api/example")
def demo():
    return sample()


@app.post("/api/audit")
def audit(body: dict):
    t = time.perf_counter()
    return {**snapshot(body), "duration": round(time.perf_counter() - t, 2), "date": now()}


@app.post("/api/draft")
def draft(body: dict):
    return engine.draft(body["project"], body["kb"], body["ai"])


@app.post("/api/reference")
def reference(body: dict):
    r = body["requirement"]
    if not r.get("line"):
        return []
    return engine.align([r], engine.materials(body, body["kb"]))[0][:3]


@app.post("/api/import")
def read(file: UploadFile):
    buf = file.file.read()
    suffix = Path(file.filename).suffix.lower()
    rows = []
    try:
        if suffix == ".pdf":
            with pymupdf.open(stream=buf, filetype="pdf") as pdf:
                for i, page in enumerate(pdf):
                    rows.append(f"【{file.filename[:55]} 第{i + 1}页】")
                    rows.extend(
                        "".join(b[4].strip().splitlines())
                        for b in page.get_text("blocks", sort=True)
                        if b[6] == 0
                    )
        elif suffix == ".docx":
            with zipfile.ZipFile(io.BytesIO(buf)) as z:
                if sum(x.file_size for x in z.infolist()) > 120000000:
                    raise Exception()
            for x in Document(io.BytesIO(buf)).iter_inner_content():
                if isinstance(x, Table):
                    for r in x.rows:
                        rows.append(" ".join(dict.fromkeys(c.text for c in r.cells)))
                else:
                    rows.append(x.text)
        elif suffix in (".txt", ".md"):
            try:
                rows = buf.decode("utf-8-sig").splitlines()
            except UnicodeDecodeError:
                rows = buf.decode("gb18030").splitlines()
        else:
            raise HTTPException(400, "仅支持 DOCX、文本 PDF、TXT 和 MD")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "文件读取失败，请检查是否加密、损坏或过大。")
    s = "\n".join(v.strip() for v in rows if v.strip())
    if len(s) > 400000:
        raise ValueError("提取文本超过 40 万字，请按章节拆分。")
    if not re.sub(r"【.+?】", "", s).strip():
        raise ValueError("未提取到文字，请先对扫描件进行 OCR 识别。")
    return {"text": s}


def word(p, kind):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Cm(2.25)
    for sty, size, color in [
        ("Normal", 11, "273449"),
        ("Title", 21, "15223B"),
        ("Heading 1", 15, "AC2030"),
        ("Heading 2", 12, "142542"),
    ]:
        st = doc.styles[sty]
        st.font.name = "Arial"
        st.font.size = Pt(size)
        st.font.color.rgb = RGBColor.from_string(color)
        fonts = st.element.get_or_add_rPr().rFonts
        for a in list(fonts.attrib):
            if "theme" in a.lower():
                del fonts.attrib[a]
        fonts.set(qn("w:eastAsia"), "微软雅黑")
        st.paragraph_format.line_spacing = 1.12 if kind == "audit" else 1.23
        st.paragraph_format.space_after = Pt(4 if kind == "audit" else 6)
        if sty == "Title":
            for border in st.element.xpath("./w:pPr/w:pBdr/w:bottom"):
                border.set(qn("w:val"), "nil")
        if sty.startswith("Heading"):
            st.paragraph_format.space_before = Pt(10)
    title = {
        "draft": "政企解决方案",
        "audit": "投标文件质检报告",
        "bid": "投标应答稿",
        "tender": "招标要求清单",
    }[kind]
    doc.add_heading(p["name"], 0)
    doc.add_paragraph(
        title
        + "　"
        + ("模拟项目　" if p.get("demo") else "")
        + "初稿待审　"
        + datetime.date.today().isoformat()
    )
    para = doc.add_paragraph

    def head(s):
        doc.add_heading(s, 1)

    def sub(s):
        doc.add_heading(s, 2)

    if kind == "draft":
        d = p["draft"]
        head("需求理解与总体实施思路")
        if p.get("context"):
            para(p["context"])
        para(d["intro"])
        head("逐项应答与依据")
        for i, r in enumerate(d["rows"], 1):
            sub(f"{i}　{r['title']}　{r['kind']}")
            para(r["loc"] + "　" + r["text"]).paragraph_format.keep_with_next = True
            para("拟应答　" + r["answer"]).paragraph_format.keep_with_next = True
            para("依据　" + (r["source"] or "暂无匹配材料，需人工补证"))
        head("报价与送审")
        para(
            "按产品规格、数量、服务周期及税率逐项核价。由商务确认报价，交付负责人核实服务指标，法务复核偏离条款。未经审核不得对外提交。"
        )
    elif kind == "audit":
        a = p["versions"][-1]
        issues = a["issues"]
        head(f"第 {len(p['versions'])} 版　检出 {len(issues)} 项疑点")
        para(
            f"已定位应答 {a['covered']} / {a['total']} 条，其中高风险 {sum(x['level'] == '高' for x in issues)} 项。覆盖仅指定位到相关文本，仍需人工审查。"
        )
        if len(p["versions"]) > 1:
            prev = {x["key"] for x in p["versions"][-2]["issues"]}
            new = {x["key"] for x in issues}
            para(
                f"较上一版未再检出 {len(prev - new)} 项，仍存在 {len(prev & new)} 项，新增 {len(new - prev)} 项。"
            )
        for i, x in enumerate(issues, 1):
            sub(f"{i}　{x['level']}风险　{x['category']}　{x['title']}")
            para(x["why"]).paragraph_format.keep_with_next = True
            para("招标　" + x["req"]["loc"] + "　" + x["req"]["text"])
            if x["doc"]:
                para("应答　" + x["doc"]["loc"] + "　" + x["doc"]["text"])
            if x["extra"]:
                para(x["extra"])
            para("建议　" + x["fix"])
        head("需求与应答索引")
        for m in a["mapping"]:
            row = para(
                m["req"]["loc"]
                + "　"
                + m["req"]["title"]
                + "　对应　"
                + (m["doc"]["loc"] if m["doc"] else "未定位")
            )
            row.paragraph_format.space_after = Pt(2)
    else:
        head(title)
        for s in p[kind].splitlines():
            para(s)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


@app.post("/api/word/{kind}")
def export(kind: str, p: dict):
    if kind not in ("draft", "audit", "bid", "tender"):
        raise ValueError("未知导出类型")
    return Response(
        word(p, kind),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=str(ROOT / "dist"), html=True), name="site")
if __name__ == "__main__":
    if "--open" in sys.argv:
        threading.Timer(2, lambda: webbrowser.open("http://127.0.0.1:8765/")).start()
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="warning")
