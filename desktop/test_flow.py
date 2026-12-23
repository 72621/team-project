import unittest, io
import examples, server, engine
from docx import Document


class Demo(unittest.TestCase):
    def test_six_dimensions(self):
        r = engine.audit({"tender": examples.campus, "bid": examples.flawed})
        self.assertEqual((r["covered"], r["total"], len(r["issues"])), (8, 9, 7))
        self.assertEqual(
            {x["category"] for x in r["issues"]},
            {"废标风险", "负偏离", "最高分档", "评分点可见性", "跨册一致性", "文字质量"},
        )

    def test_fix(self):
        r = server.audit(
            dict(tender=examples.campus, bid=examples.flawed.replace("2小时", "30分钟"), updated=1)
        )
        self.assertEqual(len(r["issues"]), 6)
        self.assertFalse(any(x["category"] == "废标风险" for x in r["issues"]))

    def test_units(self):
        for a, b, n in [
            ("出口带宽至少1Gbps", "出口带宽1000Mbps", 0),
            ("出口带宽至少1Gbps", "出口带宽500Mbps", 1),
            ("★ 故障响应不超过60分钟", "故障响应1小时", 0),
            ("★ 故障响应不超过30分钟", "故障响应1小时", 1),
        ]:
            self.assertEqual(len(engine.audit(dict(tender=a, bid=b))["issues"]), n)

    def test_bandwidth_commitments(self):
        for limit, offer, risk in [
            ("1Gbps", "未达到1Gbps", True),
            ("1Gbps", "无法达到1Gbps", True),
            ("1Gbps", "低于1Gbps", True),
            ("1Gbps", "不超过1Gbps", True),
            ("1Gbps", "不低于1Gbps", False),
            ("1Gbps", "200Mb/s", True),
            ("1Gbps", "200MB/s", False),
            ("1Gbps", "125MB/s", False),
            ("1Gbps", "124MB/s", True),
            ("200MB/s", "1Gbps", True),
        ]:
            with self.subTest(limit=limit, offer=offer):
                result = engine.audit(dict(
                    tender=f"★ 互联网出口带宽不低于{limit}，否则否决投标。",
                    bid=f"互联网出口带宽{offer}。",
                ))
                self.assertEqual(any(x["category"] == "废标风险" for x in result["issues"]), risk)

    def test_isolation(self):
        kb = server.initial()["kb"]
        p = {"tender": "出口带宽至少1Gbps"}
        self.assertEqual(engine.draft(p, kb, False)["rows"][0]["source"], "")
        self.assertTrue(engine.draft(dict(**p, demo=True), kb, False)["rows"][0]["source"])

    def test_docx(self):
        p = server.sample()
        p["draft"] = engine.draft(p, server.initial()["kb"], False)
        for mode in ("draft", "audit", "bid", "tender"):
            d = Document(io.BytesIO(server.word(p, mode)))
            self.assertEqual(d.paragraphs[0].text, p["name"])

    def test_shift(self):
        good = examples.flawed.replace("1Gbps", "2Gbps").replace("45天", "30天")
        r = engine.audit(dict(tender=examples.campus, bid=good))
        self.assertEqual(len(r["issues"]), 4)

    def test_manual_price(self):
        p = server.sample()
        d = engine.draft(p, server.initial()["kb"], False)
        self.assertIn("待商务核定", d["rows"][-1]["answer"])


if __name__ == "__main__":
    unittest.main()
