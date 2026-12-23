"""Build an offline ZIP from the Windows/CPython 3.12 development environment."""

from pathlib import Path
import sys, zipfile

base = Path(__file__).resolve().parent
out = base.parent / "output" / "标智通-Windows离线参赛版.zip"
out.parent.mkdir(exist_ok=True)
if __name__ == "__main__":
    assert sys.version_info[:2] == (3, 12) and sys.prefix != sys.base_prefix
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=2) as z:

        def put(p, rel):
            if "__pycache__" in p.parts or p.suffix in (".pyc", ".log", ".db"):
                return
            file = "BiaoZhiTong/" + Path(rel).as_posix()
            if p.suffix in (".gguf", ".onnx"):
                z.write(p, file, compress_type=zipfile.ZIP_STORED)
            else:
                z.write(p, file)

        for file in [
            "启动标智通.bat",
            "README.md",
            "App.vue",
            "index.html",
            "main.js",
            "style.css",
            "vite.config.mjs",
            "package.json",
            "package-lock.json",
            "requirements.txt",
            "launch.py",
            "server.py",
            "engine.py",
            "models.py",
            "test_flow.py",
            "examples.py",
            "models/qwen.gguf",
            "models/tokenizer.json",
            "models/bge.onnx",
        ]:
            put(base / file, file)
        for folder in ["dist", "public", "notices", "现场演示"]:
            for p in (base / folder).rglob("*"):
                if p.is_file():
                    put(p, p.relative_to(base))
        rt = Path(sys.base_prefix)
        for p in rt.rglob("*"):
            if not p.is_file():
                continue
            rel = p.relative_to(rt)
            if (
                rel.parts[0] in ("include", "libs", "Scripts", "tcl")
                or "site-packages" in rel.parts
            ):
                continue
            put(p, Path("runtime") / rel)
        pkg = base / ".venv/Lib/site-packages"
        for p in pkg.rglob("*"):
            if p.is_file() and not p.name.startswith("_virtualenv"):
                put(p, Path("runtime/Lib/site-packages") / p.relative_to(pkg))
    print(out, out.stat().st_size)
    with zipfile.ZipFile(out) as z:
        assert z.testzip() is None
        assert not any("/data/" in f and f.endswith(".db") for f in z.namelist())
        print(len(z.namelist()), "files validated")
