from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from . import team, providers


class Team(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        db = patch.object(team, "DB", Path(folder.name) / "test.sqlite")
        db.start()
        self.addCleanup(db.stop)
        app = FastAPI()
        app.middleware("http")(team.protect_team)
        app.include_router(team.host)
        app.include_router(team.router)
        self.client = TestClient(app)
        self.headers = {"X-BZT": "workspace"}
        self.doc = dict(title="测试", parts=[dict(title=n, text="原稿") for n in ["需求", "交付"]])
        self.headers["X-Room"] = self.client.post(
            "/team/rooms", json=self.doc, headers=self.headers
        ).json()["token"]

    def edit(self, index, base=0, value="更新"):
        return self.client.post("/team/edit", headers=self.headers, json=dict(
            index=index, base=base, author="测试", role="网络", text=value, note="意见"
        ))

    def test_concurrent(self):
        with ThreadPoolExecutor(2) as pool:
            responses = [x.status_code for x in pool.map(self.edit, [0, 0])]
        self.assertEqual(sorted(responses), [200, 409])
        self.assertEqual(self.edit(1).json()["version"], 2)
        self.assertEqual(self.edit(0, 1, "合并").json()["version"], 3)
        history = self.client.get("/team/history", headers=self.headers).json()
        self.assertEqual([x["version"] for x in history], [3, 2, 1])
        self.assertEqual(history[0]["previous"], "更新")
        self.assertEqual(history[0]["note"], "意见")
        self.assertEqual(self.client.get("/team/document?since=3", headers=self.headers).json(),
                         {"version": 3})

    def test_access(self):
        self.assertEqual(self.client.get("/team/document").status_code, 403)
        for headers, expected in [
            ({"origin": "http://other.test"}, 403),
            ({"X-Room": "wrong"}, 404),
        ]:
            self.assertEqual(self.client.get("/team/document",
                             headers={**self.headers, **headers}).status_code, expected)
        self.assertEqual(self.edit(2).status_code, 422)
        self.assertEqual(self.client.delete("/team/rooms", headers=self.headers).status_code, 200)
        self.assertEqual(self.edit(1).status_code, 404)

    def test_expiry(self):
        with patch.object(team.time, "time", return_value=5000000000):
            self.assertEqual(self.client.get("/team/document", headers=self.headers).status_code, 404)

    def test_guest(self):
        with self.assertRaises(ValueError):
            team.guest_app("0.0.0.0")
        with patch.object(team, "StaticFiles", return_value=FastAPI()):
            app = team.guest_app("192.168.1.2")
        client = TestClient(app, base_url="http://192.168.1.2")
        self.assertEqual(client.get("/team/document",headers=self.headers).status_code,200)
        self.assertEqual(client.get("/ai/config").status_code,404)
        self.assertEqual(client.delete("/team/rooms",headers=self.headers).status_code,404)

    def test_outline(self):
        with patch.object(providers, "infer", return_value=({"text":"建议"},[1,1])):
            self.assertEqual(providers.outline(providers.Outline(brief="a", evidence="b"))["text"], "建议")
        with self.assertRaises(ValueError):
            providers.Outline(mode="online",brief="a",evidence="b")
