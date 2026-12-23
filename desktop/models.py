"""Download public weights once. No project data is read here."""

from pathlib import Path
import urllib.request as req
import hashlib, concurrent.futures, time, argparse, json, shutil

root = Path(__file__).parent / "models"
root.mkdir(exist_ok=True)
base = "https://huggingface.co/"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch(name, uri, sha, size):
    dest = root / name
    if dest.exists() and digest(dest) == sha:
        return
    url = base + uri

    def chunk(i):
        p = root / (name + ".chunk" + str(i))
        end = min(size, i + 8388608)
        if p.exists() and p.stat().st_size == end - i:
            return p
        for j in range(6):
            try:
                request = req.Request(url, headers={"Range": f"bytes={i}-{end - 1}"})
                with req.urlopen(request, timeout=35) as r:
                    data = r.read(end - i + 1)
                    assert len(data) == end - i
                    if size > 8388608:
                        assert r.headers["Content-Range"] == f"bytes {i}-{end - 1}/{size}"
                p.write_bytes(data)
                return p
            except Exception as e:
                if j == 5:
                    raise
                time.sleep(2)

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        parts = list(pool.map(chunk, range(0, size, 8388608)))
    tmp = root / (name + ".tmp")
    with tmp.open("wb") as f:
        for p in parts:
            f.write(p.read_bytes())
    if digest(tmp) != sha:
        raise ValueError(name + " checksum failed")
    tmp.replace(dest)
    for p in parts:
        p.unlink()
    print(name, "OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Download and verify the model files")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--bge-only", action="store_true", help="Skip the 1.1 GB Qwen model")
    modes.add_argument(
        "--web", action="store_true", help="Prepare BGE assets for the browser version"
    )
    opts = parser.parse_args()
    fetch(
        "tokenizer.json",
        "Xenova/bge-small-zh-v1.5/resolve/main/tokenizer.json",
        "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26",
        439125,
    )
    fetch(
        "bge.onnx",
        "Xenova/bge-small-zh-v1.5/resolve/main/onnx/model_quantized.onnx",
        "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc",
        24010842,
    )
    if opts.web:
        public = root.parent.parent / "web" / "public"
        if not (public / "mark.svg").is_file():
            parser.error("Cannot find the web/public directory of the team repository")
        vocab = json.loads((root / "tokenizer.json").read_text(encoding="utf8"))["model"]["vocab"]
        (public / "vocab.json").write_text(json.dumps(vocab, ensure_ascii=False), encoding="utf8")
        shutil.copyfile(root / "bge.onnx", public / "bge.onnx")
        print("Web model ready")
    elif not opts.bge_only:
        fetch(
            "qwen.gguf",
            "Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
            "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
            1117320736,
        )
