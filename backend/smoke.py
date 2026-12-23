"""Opt-in, offline model check. Run with python -m backend.smoke."""

import time
from pathlib import Path
from tempfile import TemporaryDirectory

from .jobs import Queue, Request


def run(queue, **args):
    request = Request(
        **args,
        config={"mode": "builtin", "retries": 0},
        tender=[
            dict(id="T1", text="故障响应时间不超过30分钟。", loc="段落 1", file="招标")
        ],
    )
    job = queue.create(request)
    deadline = time.monotonic() + 300
    while queue.get(job)["active"]:
        if time.monotonic() > deadline:
            raise TimeoutError(job)
        time.sleep(0.2)
    result = queue.get(job, True)
    if result["state"] != "done":
        raise RuntimeError(result["error"])
    item = result["items"][0]
    if item.get("error") or item.get("warning") or item["cached"]:
        raise RuntimeError(item)
    return item


def main():
    with TemporaryDirectory() as folder:
        queue = Queue(Path(folder) / "test.sqlite")
        try:
            draft = run(queue, stage="extract")["draft"]
            print("提取结果", draft, flush=True)
            draft["confirmed"] = True
            for text, expected in [
                ("故障响应时间为2小时。", "不符合要求"),
                ("接到报障后将在20分钟内响应。", "符合要求"),
            ]:
                item = run(
                    queue,
                    stage="verify",
                    requirements=[draft],
                    bid=[
                        dict(id="B1", text=text, loc="段落 1", file="投标"),
                        dict(id="B2", text="质保期3年。", loc="段落 2", file="投标"),
                    ],
                )
                decision = item["decision"]
                print(
                    text,
                    "模型原判",
                    item["modelDecision"]["status"],
                    "复算",
                    decision,
                    flush=True,
                )
                if decision["status"] != expected or decision["evidenceIds"] != ["B1"]:
                    raise AssertionError(item)
        finally:
            queue.executor.shutdown()


if __name__ == "__main__":
    main()
