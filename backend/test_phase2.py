import os
import tempfile
import time
import unittest
from io import BytesIO
from pathlib import Path
from threading import Event
from unittest.mock import patch

import pymupdf
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from .app import app
from .documents import parse
from .jobs import Queue, Request
from .logic import Block, Decision, Formula, evaluate, fallback, score, validate_source
from .providers import Index, Settings, allowed


def block(text, id="T1"):
    return Block(id=id, text=text, file="demo", loc="行 1")


def run(q, request):
    job = q.create(request)
    return wait(q, job)


def wait(q, job):
    for _ in range(300):
        if not q.get(job)["active"]:
            return q.get(job, True)
        time.sleep(0.02)
    raise AssertionError("timeout")


class Documents(unittest.TestCase):
    def test_table(self):
        document = Document()
        document.add_heading("商务", 1)
        tab = document.add_table(rows=3, cols=3)
        tab.cell(0, 0).text = "项目"
        tab.cell(0, 1).merge(tab.cell(0, 2)).text = "评分"
        tab.cell(1, 1).text = "说明"
        tab.cell(1, 2).text = "分值"
        tab.cell(2, 2).text = "15"
        data = BytesIO()
        document.save(data)
        last = parse(data.getvalue(), "a.docx", "招标文件")["rows"][-1]
        self.assertEqual(last["headers"][-1], "评分 / 分值")
        self.assertEqual(last["chapter"], "商务")
        self.assertIsNone(last["page"])

    def test_pdf(self):
        doc = pymupdf.open()
        for i in range(3):
            page = doc.new_page()
            page.insert_text((50, 24), f"Header {i}")
            page.insert_text((50, 200), "CLAUSE " + str(i))
        rows = parse(doc.tobytes(), "a.pdf", "招标文件")["rows"]
        self.assertEqual([r["page"] for r in rows], [1, 2, 3])
        self.assertTrue(all(len(r["bbox"]) == 4 for r in rows))

    def test_scan(self):
        im = Image.new("RGB", (780, 240), "white")
        font = ImageFont.truetype(
            "arial.ttf" if os.name == "nt" else "DejaVuSans.ttf", 58
        )
        ImageDraw.Draw(im).text((42, 70), "TEST 12345", font=font, fill="black")
        data = BytesIO()
        im.rotate(90, expand=True).save(data, format="PNG")
        document = Document()
        document.add_picture(data)
        doc = BytesIO()
        document.save(doc)
        rows = parse(doc.getvalue(), "a.docx", "投标文件")["rows"]
        self.assertTrue(
            any(
                r["scan"] and "12345" in r["text"] and r["confidence"] > 0.5
                for r in rows
            ),
            rows,
        )


class Logic(unittest.TestCase):
    def test_five_formulas(self):
        for kind, n, expected in [
            ("累加", 6, 10),
            ("阶梯", 4, 5),
            ("扣分", 2, 6),
            ("条件", None, 10),
            ("主观", None, None),
        ]:
            f = Formula(kind=kind, maximum=10, unit=2, tiers=[(3, 5), (5, 10)])
            self.assertEqual(score(f, "符合要求", n)["value"], expected)
            self.assertIsNone(score(f, "证据不足", n)["value"])

    def test_source_and_ids(self):
        r = fallback(block("质保3年"))
        with self.assertRaises(ValueError):
            validate_source(r, block("质保5年"))
        bad = Decision(
            status="符合要求", reason="证据", checks=["满足"], evidenceIds=["B2"]
        )
        with self.assertRaises(ValueError):
            evaluate(r, bad, [block("质保5年", "B1")])

    def test_logic(self):
        r = fallback(block("a or b"))
        r.conditions = ["a", "b"]
        for logic, want in [
            ("OR", "符合要求"),
            ("AND", "待人工确认"),
            ("NOT", "待人工确认"),
        ]:
            r.logic = logic
            d = Decision(
                status="符合要求",
                reason="a",
                checks=["满足", "未知"],
                evidenceIds=["B1"],
            )
            self.assertEqual(evaluate(r, d, [block("a", "B1")]).status, want)

    def test_time(self):
        r = fallback(block("故障响应时间不超过30分钟"))
        for text, status in [
            ("故障响应时间2小时", "不符合要求"),
            ("接到报障后将在20分钟内响应", "符合要求"),
        ]:
            d = Decision(status="证据不足", reason="不明", evidenceIds=[])
            self.assertEqual(evaluate(r, d, [block(text, "B1")]).status, status)

    def test_retrieve(self):
        idx = Index(
            [block("其它事项", str(i)) for i in range(35)]
            + [block("带宽不低于1000Mbps", "ok")],
            False,
        )
        self.assertIn("ok", [b.id for b in idx.search(fallback(block("带宽1000Mbps")))])

    def test_short_bid_with_negative_idf(self):
        idx = Index(
            [
                block("网关乙：质保期48个月。", "B1"),
                block("网关甲：质保期24个月。", "B2"),
            ],
            False,
        )
        self.assertEqual(
            [b.id for b in idx.search(fallback(block("网关甲的质保期不少于36个月。")))],
            ["B2"],
        )

    def test_online(self):
        with self.assertRaises(ValueError):
            allowed(Settings(mode="online", model="a"))
        with patch.dict(os.environ, {"BZT_LOCAL_URL": "https://external.invalid/v1"}):
            with self.assertRaises(ValueError):
                allowed(Settings(mode="local", model="a"))
        self.assertEqual(
            TestClient(app).post("/ai/test", json={"mode": "rules"}).status_code, 403
        )

    def test_official_api_and_secret_boundary(self):
        from .providers import infer, token

        with (
            patch.dict(os.environ, {"DEEPSEEK_API_KEY": "sample"}, clear=True),
            patch("httpx.Client.post") as post,
        ):
            post.return_value.status_code = 200
            post.return_value.json.return_value = {
                "choices": [{"message": {"content": '{"ok":true}'}}]
            }
            config = Settings(mode="online", model="deepseek-flash", authorize=True)
            self.assertTrue(infer(config, "JSON")[0]["ok"])
            self.assertEqual(
                post.call_args.args[0], "https://api.deepseek.com/chat/completions"
            )
            self.assertEqual(
                post.call_args.kwargs["headers"]["Authorization"], "Bearer sample"
            )
            os.environ["BZT_ONLINE_URL"] = "https://other.invalid/v1"
            self.assertIsNone(token("online"))

    def test_citation_must_match_actual_block(self):
        req = fallback(block("交货期不超过30天"))
        bid = [block("本项目交货期60天", "B1")]
        decision = Decision(
            status="不符合要求", checks=["不满足"], evidenceIds=["B1"], reason="超期"
        )
        for quotes in ({}, {"B1": "交货期20天"}, {"B2": "交货期60天"}):
            decision.quotes = quotes
            with self.assertRaises(ValueError):
                evaluate(req, decision, bid, strict=True)
        decision.quotes = {"B1": "交货期60天"}
        self.assertEqual(evaluate(req, decision, bid, strict=True).status, "不符合要求")
        bid[0].headingLevel = 2
        self.assertEqual(evaluate(req, decision, bid, strict=True).status, "证据不足")

    def test_section_and_response_column_survive_keyword_noise(self):
        rows = [
            block(f"培训方案的审核步骤{i}，与交货期及安装期有关", str(i))
            for i in range(50)
        ]
        title = block("培训方案", "B1")
        title.headingLevel = 2
        title.chapter = "售后 / 培训方案"
        body = block("分组实操，课后考核", "B2")
        body.chapter = title.chapter
        offer = block("交货期及安装期：60日历天", "B3")
        offer.response = True
        offer.cells = ["交货期及安装期", "60日历天"]
        idx = Index(rows + [title, body, offer], False)
        self.assertEqual(
            [b.id for b in idx.search(fallback(block("培训方案应包含考核安排")))][:2],
            ["B1", "B2"],
        )
        self.assertEqual(
            idx.search(fallback(block("交货期及安装期不超过30日历天")))[0].id, "B3"
        )


class Jobs(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.q = Queue(Path(self.folder.name) / "db")
        self.r = Request(
            stage="extract",
            config=Settings(mode="builtin", retries=0),
            tender=[block("响应30分钟")],
        )

    def tearDown(self):
        self.q.executor.shutdown()
        self.folder.cleanup()

    def test_cache_retry(self):
        answer = (
            {"name": "响应", "quote": "响应30分钟", "conditions": ["30分钟"]},
            [10, 20],
        )
        with patch(
            "backend.providers.infer", side_effect=[RuntimeError(), answer]
        ) as call:
            job = self.q.create(self.r)
            self.assertIn("error", wait(self.q, job)["items"][0])
            self.q.control(job, "retry")
            self.assertFalse(wait(self.q, job)["items"][0]["draft"]["confirmed"])
            self.assertTrue(run(self.q, self.r)["items"][0]["cached"])
            self.assertEqual(call.call_count, 2)

    def test_remote_automatic_requires_permission_and_stops_on_auth_failure(self):
        r = self.r
        r.stage = "verify"
        r.bid = [block("应答内容", "B1")]
        r.config = Settings(mode="online", model="deepseek-flash", retries=2)
        r.requirements = [fallback(r.tender[0]).model_copy(update={"id": "r1"})]
        r.automatic = True
        with (
            patch.dict(os.environ, {"DEEPSEEK_API_KEY": "sample"}),
            patch("httpx.Client.post") as post,
        ):
            with self.assertRaises(ValueError):
                self.q.create(r)
            post.assert_not_called()
            r.config.authorize = True
            post.return_value.status_code = 401
            job = run(self.q, r)
            self.assertEqual(job["state"], "failed")
            self.assertIn("401", job["error"])
            self.assertNotIn("sample", job["error"])
            self.assertEqual(post.call_count, 1)

    def test_pause_resume_cancel(self):
        entered = Event()
        gate = Event()

        def infer(*_):
            entered.set()
            gate.wait(3)
            return {}, [0, 0]

        self.r.tender.append(block("付款", "T2"))
        with patch("backend.providers.infer", side_effect=infer) as fn:
            job = self.q.create(self.r)
            self.assertTrue(entered.wait(2))
            self.q.control(job, "pause")
            gate.set()
            self.assertEqual(wait(self.q, job)["done"], 1)
            self.q.control(job, "resume")
            self.assertEqual(wait(self.q, job)["done"], 2)
            self.assertEqual(fn.call_count, 2)
            gate.clear()
            entered.clear()
            job = self.q.create(self.r)
            self.assertTrue(entered.wait(2))
            self.q.control(job, "cancel")
            gate.set()
            self.assertEqual(wait(self.q, job)["state"], "cancelled")

    def test_confirmation(self):
        with self.assertRaises(ValueError):
            self.q.create(
                Request(
                    stage="verify",
                    config=Settings(),
                    tender=self.r.tender,
                    bid=[block("a", "B1")],
                    requirements=[fallback(self.r.tender[0])],
                )
            )

    def test_server_restart_and_incremental(self):
        self.r.tender.append(block("下一条", "T2"))
        self.q.sql(
            "INSERT INTO jobs VALUES(?,?,'running',2,0,'')",
            ("job", self.r.model_dump_json()),
        )
        self.q.sql("INSERT INTO units VALUES('job',0,'{}')")
        other = Queue(self.q.path)
        try:
            self.assertEqual(other.state("job"), "paused")
            with patch(
                "backend.providers.infer",
                return_value=(
                    {"quote": "下一条", "name": "测试", "conditions": ["检查"]},
                    [10, 2],
                ),
            ) as m:
                other.control("job", "resume")
                self.assertEqual(wait(other, "job")["done"], 2)
                self.assertEqual(m.call_count, 1)
        finally:
            other.executor.shutdown()

    def test_remote_reauthorization(self):
        self.r.config = Settings(mode="online", model="demo", authorize=True)
        self.q.sql(
            "INSERT INTO jobs VALUES(?,?,'paused',1,0,'')",
            ("job", self.r.model_dump_json()),
        )
        with self.assertRaises(ValueError):
            self.q.control("job", "resume")
        with (
            patch.dict(os.environ, {"BZT_ONLINE_URL": "https://approved.invalid/v1"}),
            patch(
                "backend.providers.infer",
                return_value=(
                    {"quote": "虚构", "name": "测试", "conditions": ["检查"]},
                    [10, 2],
                ),
            ),
        ):
            self.q.control("job", "resume", True)
            entry = wait(self.q, "job")["items"][0]
            self.assertIn("error", entry)
            self.assertEqual(entry["draft"]["quote"], "响应30分钟")

    def test_api_adapter(self):
        from .providers import infer

        with (
            patch.dict(
                os.environ,
                {"BZT_LOCAL_URL": "http://localhost:8000/v1", "BZT_LOCAL_KEY": "fake"},
            ),
            patch("httpx.Client.post") as post,
        ):
            post.return_value.json.return_value = {
                "choices": [{"message": {"content": '{"ok":true}'}}],
                "usage": {"prompt_tokens": 2, "completion_tokens": 3},
            }
            self.assertEqual(
                infer(Settings(mode="local", model="test"), "test"),
                ({"ok": True}, [2, 3]),
            )
            self.assertEqual(
                post.call_args.args[0], "http://localhost:8000/v1/chat/completions"
            )
            self.assertEqual(
                post.call_args.kwargs["headers"]["Authorization"], "Bearer fake"
            )

    def test_cross_page_table(self):
        pdf = pymupdf.open()
        for i in range(2):
            page = pdf.new_page(width=400, height=400)
            y = 10 if i else 300
            for x in [30, 170, 340]:
                page.draw_line((x, y), (x, y + 80))
            for dy in [0, 40, 80]:
                page.draw_line((30, y + dy), (340, y + dy))
            for dx, dy, s in [
                (40, 25, "Item" if i == 0 else "X2"),
                (200, 25, "Points" if i == 0 else "10"),
                (40, 65, "X3"),
                (200, 65, "3"),
            ]:
                page.insert_text((dx, y + dy), s)
        d = parse(pdf.tobytes(), "sample.pdf", "招标文件")
        cells = [r for r in d["rows"] if r.get("cells") and r["page"] == 2]
        self.assertEqual(cells[0]["headers"], ["Item", "Points"])
        self.assertIn("续", cells[0]["loc"])
