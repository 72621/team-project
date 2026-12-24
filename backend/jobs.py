"""Local durable queue. One supervisor process; completed units survive restart."""

import hashlib
import json
import sqlite3
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing
from typing import Literal

from pydantic import BaseModel, Field

from . import providers
from .logic import (
    Block,
    Decision,
    Requirement,
    evaluate,
    extract_prompt,
    fallback,
    score,
    validate_source,
    verify_prompt,
)


class Request(BaseModel):
    stage: Literal["extract", "verify"]
    config: providers.Settings
    tender: list[Block] = Field(min_length=1)
    bid: list[Block] = []
    requirements: list[Requirement] = []
    automatic: bool = False

    def check(self):
        providers.allowed(self.config)
        source = {b.id: b for b in self.tender}
        if len(source) != len(self.tender) or len({b.id for b in self.bid}) != len(
            self.bid
        ):
            raise ValueError("重复文档标识")
        if self.stage == "verify":
            if not self.bid or not self.requirements:
                raise ValueError("请提供投标材料并确认条款")
            if len({r.id for r in self.requirements}) != len(self.requirements):
                raise ValueError("重复规则标识")
            for r in self.requirements:
                automatic = self.automatic and (
                    self.config.mode == "local"
                    or (self.config.mode == "online" and self.config.authorize)
                )
                if (
                    (not r.confirmed and not automatic)
                    or not r.id
                    or r.sourceId not in source
                ):
                    raise ValueError("须先确认原文")
                validate_source(r, source[r.sourceId])


def dump(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False)


class Queue:
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        self.executor = ThreadPoolExecutor(max_workers=2)
        self.active = set()
        self.sql(
            "CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,request TEXT,state TEXT,n INTEGER,started REAL,error TEXT)"
        )
        self.sql(
            "CREATE TABLE IF NOT EXISTS units(job TEXT,i INTEGER,result TEXT,PRIMARY KEY(job,i))"
        )
        self.sql("CREATE TABLE IF NOT EXISTS cache(k TEXT PRIMARY KEY,v TEXT)")
        self.sql("UPDATE jobs SET state='paused' WHERE state IN ('running','queued')")

    def sql(self, s, args=()):
        with self.lock, closing(sqlite3.connect(self.path)) as db, db:
            return db.execute(s, args).fetchall()

    def create(self, r):
        r.check()
        job = uuid.uuid4().hex
        n = len(r.tender if r.stage == "extract" else r.requirements)
        self.sql(
            "INSERT INTO jobs VALUES(?,?,'queued',?,?,'')",
            (job, r.model_dump_json(), n, time.time()),
        )
        self.launch(job)
        return job

    def launch(self, job):
        with self.lock:
            if job not in self.active:
                self.active.add(job)
                self.executor.submit(self.run, job)

    def state(self, job):
        rows = self.sql("SELECT state FROM jobs WHERE id=?", (job,))
        if not rows:
            raise KeyError()
        return rows[0][0]

    def control(self, job, action, authorize=False):
        with self.lock:
            state = self.state(job)
            if action == "cancel" and state != "done":
                self.sql(
                    "UPDATE jobs SET state='cancelled',request='' WHERE id=?", (job,)
                )
                return
            if action == "pause" and state in ("queued", "running"):
                self.sql("UPDATE jobs SET state='paused' WHERE id=?", (job,))
                return
            if action in ("resume", "retry") and state in ("paused", "failed", "done"):
                if job in self.active:
                    raise ValueError("等待当前批次停止后再操作")
                body = self.sql("SELECT request FROM jobs WHERE id=?", (job,))[0][0]
                request = Request.model_validate_json(body)
                if request.config.mode == "online" and not authorize:
                    raise ValueError("继续或重试在线任务需要重新授权")
                if action == "retry":
                    self.sql(
                        "DELETE FROM units WHERE job=? AND json_extract(result,'$.error') IS NOT NULL",
                        (job,),
                    )
                self.sql("UPDATE jobs SET state='queued',error='' WHERE id=?", (job,))
                self.launch(job)
                return
            raise ValueError("当前状态不支持此操作")

    def get(self, job, full=False):
        result = self.sql("SELECT state,n,error,started FROM jobs WHERE id=?", (job,))
        if not result:
            raise KeyError()
        state, total, error, started = result[0]
        response = dict(
            state=state,
            total=total,
            error=error,
            started=started,
            active=job in self.active,
        )
        if full:
            response["items"] = [
                json.loads(x[0])
                for x in self.sql(
                    "SELECT result FROM units WHERE job=? ORDER BY i", (job,)
                )
            ]
        response["done"] = self.sql("SELECT count(*) FROM units WHERE job=?", (job,))[
            0
        ][0]
        return response

    def unit(self, job, r, index, i):
        if self.state(job) != "running":
            return
        config = r.config
        extracting = r.stage == "extract"
        item = r.tender[i] if extracting else r.requirements[i]
        online = config.mode == "online"
        blocks = [] if extracting else index.search(item, limit=10 if online else 5)
        prompt = (
            extract_prompt(item)
            if extracting
            else verify_prompt(item, blocks, strict=online)
        )
        data = dict(
            inputId=item.id,
            candidates=[b.id for b in blocks],
            usage=[0, 0],
            cached=False,
            attempts=0,
        )
        if index and index.warning:
            data["warning"] = index.warning
        key = hashlib.sha256(
            dump(
                [
                    providers.SYSTEM,
                    config.mode,
                    config.model,
                    providers.endpoint(config.mode),
                    prompt,
                ]
            ).encode()
        ).hexdigest()
        if config.mode != "rules":
            cached = self.sql("SELECT v FROM cache WHERE k=?", (key,))
            for attempt in range(config.retries + 1):
                if self.state(job) != "running":
                    return
                try:
                    if cached:
                        raw = json.loads(cached[0][0])
                        data["cached"] = True
                    else:
                        data["attempts"] += 1
                        raw, usage = providers.infer(config, prompt)
                        data["usage"] = [a + b for a, b in zip(data["usage"], usage)]
                    if extracting:
                        req = Requirement.model_validate(
                            {
                                **raw,
                                "id": item.id,
                                "sourceId": item.id,
                                "confirmed": False,
                            }
                        )
                        data["draft"] = validate_source(req, item).model_dump()
                    else:
                        proposal = Decision.model_validate(raw)
                        data["modelDecision"] = proposal.model_dump()
                        decision = evaluate(item, proposal, blocks, strict=online)
                        data.update(
                            decision=decision.model_dump(),
                            score=score(item.formula, decision.status, decision.count),
                        )
                    if not cached:
                        self.sql(
                            "INSERT OR REPLACE INTO cache VALUES(?,?)", (key, dump(raw))
                        )
                    break
                except providers.ProviderError:
                    raise
                except Exception as exc:
                    cached = []
                    if attempt == config.retries:
                        data["error"] = "推理或引用校验失败 · " + type(exc).__name__
                    else:
                        time.sleep(0.25 * (attempt + 1))
        if extracting and "draft" not in data:
            data["draft"] = (
                fallback(item).model_copy(update={"id": item.id}).model_dump()
            )
        if not extracting and "decision" not in data:
            data["decision"] = Decision(
                status="待人工确认",
                reason="仅提供检索候选，沿用基础规则检查",
                evidenceIds=[],
            ).model_dump()
        data["cost"] = round(
            (
                data["usage"][0] * config.inputPrice
                + data["usage"][1] * config.outputPrice
            )
            / 1e6,
            8,
        )
        with self.lock:
            if self.state(job) in ("running", "paused"):
                self.sql(
                    "INSERT OR REPLACE INTO units VALUES(?,?,?)", (job, i, dump(data))
                )

    def run(self, job):
        try:
            with self.lock:
                if self.state(job) != "queued":
                    return
                body, n = self.sql("SELECT request,n FROM jobs WHERE id=?", (job,))[0]
                r = Request.model_validate_json(body)
                self.sql("UPDATE jobs SET state='running' WHERE id=?", (job,))
            index = (
                providers.Index(r.bid, r.config.vectors)
                if r.stage == "verify"
                else None
            )
            done = {x[0] for x in self.sql("SELECT i FROM units WHERE job=?", (job,))}
            workers = 1 if r.config.mode == "builtin" else r.config.concurrency
            with ThreadPoolExecutor(max_workers=workers) as pool:
                pending = [i for i in range(n) if i not in done]
                for start in range(0, len(pending), workers):
                    if self.state(job) != "running":
                        return
                    futures = [
                        pool.submit(self.unit, job, r, index, i)
                        for i in pending[start : start + workers]
                    ]
                    for f in as_completed(futures):
                        f.result()
            self.sql(
                "UPDATE jobs SET state='done' WHERE id=? AND state='running'", (job,)
            )
        except Exception as exc:
            self.sql(
                "UPDATE jobs SET state='failed',error=? WHERE id=? AND state='running'",
                (
                    str(exc)
                    if isinstance(exc, providers.ProviderError)
                    else type(exc).__name__,
                    job,
                ),
            )
        finally:
            with self.lock:
                self.active.discard(job)
