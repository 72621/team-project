"""Local Windows demo launcher."""

from pathlib import Path
import sys, threading, webbrowser, urllib.request, time, os

os.environ["PYTHONUTF8"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"
ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
url = "http://127.0.0.1:8765/"


def available():
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(
            url + "api/ready", timeout=1
        ) as r:
            return b"BiaoZhiTong" in r.read(100)
    except OSError:
        return False


def show():
    for _ in range(60):
        if available():
            webbrowser.open(url)
            return
        time.sleep(0.3)


if available():
    webbrowser.open(url)
else:
    print("正在启动标智通，请保留此窗口。关闭窗口即可停止本地服务。", flush=True)
    print(url, flush=True)
    import server

    threading.Thread(target=show, daemon=True).start()
    server.uvicorn.run(server.app, host="127.0.0.1", port=8765, log_level="warning")
