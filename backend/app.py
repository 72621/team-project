"""Single-user, loopback only. Serve the built Vue app on the same origin."""

import asyncio
from contextlib import asynccontextmanager
from importlib.util import find_spec

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import providers, team
from .documents import parse
from .jobs import Queue, Request, dump


@asynccontextmanager
async def lifespan(app):
    folder = providers.ROOT / "runtime"
    folder.mkdir(exist_ok=True)
    app.state.queue = Queue(folder / "audit.sqlite")
    yield
    app.state.queue.executor.shutdown(wait=False, cancel_futures=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver"],
)


app.include_router(team.host)
app.include_router(team.router)
app.middleware("http")(team.protect_team)


@app.middleware("http")
async def protect(request, next_handler):
    if request.url.path.startswith("/ai/"):
        origin = request.headers.get("origin")
        if (origin and origin != str(request.base_url).rstrip("/")) or (
            request.method != "GET" and request.headers.get("x-bzt") != "workspace"
        ):
            return JSONResponse({"detail": "仅允许本机同源工作台操作"}, 403)
    return await next_handler(request)


@app.exception_handler(KeyError)
async def missing(request, e):
    return JSONResponse({"detail": "未找到本地任务"}, 404)


@app.get("/ai/config")
def config():
    return dict(
        local=providers.endpoint("local"),
        online=providers.endpoint("online"),
        configured=bool(providers.token("online")),
        builtin=(providers.MODELS / "qwen.gguf").is_file()
        and find_spec("llama_cpp") is not None,
        vectors=all(
            (providers.MODELS / f).is_file() for f in ("bge.onnx", "tokenizer.json")
        ),
        rerank=all(
            (providers.MODELS / "reranker" / f).is_file()
            for f in ("bge.onnx", "tokenizer.json")
        ),
    )


@app.post("/ai/test")
def test(settings: providers.Settings):
    try:
        providers.allowed(settings)
        if settings.mode == "rules":
            return {"status": "基础规则可用"}
        data, usage = providers.infer(settings, '仅返回 JSON 对象 {"ok":true}')
        if data.get("ok") is not True:
            raise ValueError()
        return {"status": "连接及 JSON 推理正常", "usage": usage}
    except providers.ProviderError as e:
        raise HTTPException(422, str(e)) from e
    except Exception as e:
        raise HTTPException(422, "连接或推理失败：" + type(e).__name__)


@app.post("/ai/outline")
def outline(body: providers.Outline):
    try:
        return providers.outline(body)
    except Exception as e:
        raise HTTPException(
            422, "本机起草未完成，请检查模型或保留模板原稿 · " + type(e).__name__
        )


@app.post("/ai/documents")
def document(file: UploadFile = File(), kind: str = Form()):
    try:
        data = file.file.read(100 * 1024**2 + 1)
        if len(data) > 100 * 1024**2:
            raise HTTPException(413, "超过 100 MiB，请分册上传")
        return parse(data, file.filename, kind)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(422, "文件解析失败：" + type(e).__name__)


@app.post("/ai/tasks")
def create(body: Request):
    try:
        return {"id": app.state.queue.create(body)}
    except ValueError as e:
        raise HTTPException(422, str(e))


@app.get("/ai/tasks/{job}")
def get(job: str, progress: bool = False):
    queue = app.state.queue
    if progress:
        status = queue.get(job)
        if status["state"] != "done":
            return status
    return queue.get(job, True)


@app.post("/ai/tasks/{job}/{action}")
def control(job: str, action: str, authorize: bool = False):
    try:
        app.state.queue.control(job, action, authorize)
    except ValueError as e:
        raise HTTPException(409, str(e))
    return app.state.queue.get(job)


@app.get("/ai/tasks/{job}/events")
def events(job: str):
    app.state.queue.state(job)

    async def updates():
        while True:
            status = app.state.queue.get(job)
            yield "data: " + dump(status) + "\n\n"
            if status["state"] not in ("queued", "running") and not status["active"]:
                break
            await asyncio.sleep(0.4)

    return StreamingResponse(
        updates(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


dist = providers.ROOT / "web" / "dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True), name="web")
