"""按段协作。主工作台负责建室，独立的访客服务只暴露持链接可访问的文稿。"""
import hashlib
import ipaddress
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, FastAPI, Header, HTTPException, Request
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from typing import Annotated

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "runtime" / "team.sqlite"
TTL = 7 * 86400
router = APIRouter(prefix="/team")
host = APIRouter(prefix="/team")
Role = Literal["产品", "网络", "交付", "法务", "方案经理"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class Part(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    context: str = Field(default="", max_length=10000)
    text: str = Field(max_length=80000)


class Document(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    parts: list[Part] = Field(min_length=1, max_length=600)


class Edit(BaseModel):
    author: Name
    role: Role
    index: int = Field(ge=0)
    base: int = Field(ge=0)
    text: str = Field(max_length=80000)
    note: str = Field(max_length=500, default="")


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


@contextmanager
def connect():
    DB.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(DB, timeout=8)
    try:
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS rooms(
                id TEXT PRIMARY KEY, expires INTEGER, version INTEGER, content TEXT)""")
            db.execute("""CREATE TABLE IF NOT EXISTS changes(
                room TEXT, version INTEGER, payload TEXT, PRIMARY KEY(room,version))""")
            yield db
    finally:
        db.close()


def encode(data):
    raw = json.dumps(data, ensure_ascii=False)
    if len(raw.encode()) > 4_000_000:
        raise HTTPException(413, "协作文稿超过 4 MB，请拆分章节")
    return raw


def local(req: Request):
    return req.client and req.client.host in ("127.0.0.1", "::1", "testclient")


@host.post("/rooms")
def create(req: Request, doc: Document):
    if not local(req):
        raise HTTPException(403, "请从主机创建协作室")
    token = secrets.token_urlsafe(32)
    data = doc.model_dump()
    for part in data["parts"]:
        part["rev"] = 0
    expires = int(time.time()) + TTL
    with connect() as db:
        db.execute("DELETE FROM rooms WHERE expires <= ?", (int(time.time()),))
        db.execute("DELETE FROM changes WHERE room NOT IN (SELECT id FROM rooms)")
        db.execute("INSERT INTO rooms VALUES(?,?,0,?)", (digest(token), expires, encode(data)))
    return dict(token=token, origin=os.getenv("BZT_TEAM_URL", ""), expires=expires)


def room(db, token):
    row = db.execute("SELECT version,content,expires FROM rooms WHERE id=? AND expires>?",
                     (digest(token), int(time.time()))).fetchone()
    if row is None:
        raise HTTPException(404, "协作室已关闭、已过期或链接无效")
    return row


@router.get("/document")
def document(x_room: str = Header(), since: int = -1):
    with connect() as db:
        v, raw, expires = room(db, x_room)
        if since == v:
            return dict(version=v)
        return dict(**json.loads(raw), version=v, expires=expires)


@router.get("/history")
def history(x_room: str = Header(), before: int = 2147483647):
    with connect() as db:
        room(db, x_room)
        return [json.loads(r[0]) for r in db.execute(
            "SELECT payload FROM changes WHERE room=? AND version<? ORDER BY version DESC LIMIT 40",
            (digest(x_room), before))]


@router.post("/edit")
def update(edit: Edit, x_room: str = Header()):
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        v, raw, _ = room(db, x_room)
        doc = json.loads(raw)
        if edit.index >= len(doc["parts"]):
            raise HTTPException(422, "无此章节")
        part = doc["parts"][edit.index]
        if part["rev"] != edit.base:
            raise HTTPException(409, "同一段已有新修订，请核对双方内容")
        if not edit.note.strip() and edit.text == part["text"]:
            raise HTTPException(422, "请填写修改内容或评审意见")
        event = dict(**edit.model_dump(), version=v + 1, at=int(time.time()), previous=part["text"])
        part.update(text=edit.text, rev=v + 1, author=edit.author, role=edit.role, note=edit.note)
        db.execute("UPDATE rooms SET version=?,content=? WHERE id=?",
                   (v + 1, encode(doc), digest(x_room)))
        db.execute("INSERT INTO changes VALUES(?,?,?)", (digest(x_room), v + 1, encode(event)))
        return dict(version=v + 1, **doc)


@host.delete("/rooms")
def close(req: Request, x_room: str = Header()):
    if not local(req):
        raise HTTPException(403, "请从主机关闭协作室")
    with connect() as db:
        db.execute("DELETE FROM rooms WHERE id=?", (digest(x_room),))
        db.execute("DELETE FROM changes WHERE room=?", (digest(x_room),))
    return {"closed": True}


async def protect_team(request, next_handler):
    if not request.url.path.startswith("/team/"):
        return await next_handler(request)
    origin = request.headers.get("origin")
    if request.headers.get("x-bzt") != "workspace" or (
        origin and origin != str(request.base_url).rstrip("/")
    ):
        return JSONResponse({"detail": "只支持同源协作"}, 403)
    response = await next_handler(request)
    response.headers["Cache-Control"] = "no-store"
    return response


def guest_app(address):
    ip = ipaddress.IPv4Address(address)
    if not any(ip in ipaddress.ip_network(net) for net in
               ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise ValueError("请指定本机局域网 IPv4 地址")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[str(ip)])
    app.middleware("http")(protect_team)
    app.include_router(router)
    app.mount("/", StaticFiles(directory=ROOT / "web" / "dist", html=True))
    return app


if __name__ == "__main__":
    import sys
    import uvicorn

    uvicorn.run(guest_app(sys.argv[1]), host=sys.argv[1], port=int(sys.argv[2]), proxy_headers=False)
