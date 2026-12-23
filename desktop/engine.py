import re, threading, functools, unicodedata
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parent / "models"
lock = threading.Lock()
options = ort.SessionOptions()
options.intra_op_num_threads = 4
encoder = ort.InferenceSession(str(ROOT / "bge.onnx"), options, providers=["CPUExecutionProvider"])
tok = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
tok.enable_truncation(max_length=168)
tok.enable_padding()
llm = None


def encode(lines):
    result = []
    for i in range(0, len(lines), 24):
        batch = tok.encode_batch([t[:300] for t in lines[i : i + 24]])
        feeds = {
            key: np.asarray([getattr(t, attr) for t in batch], dtype=np.int64)
            for key, attr in [
                ("input_ids", "ids"),
                ("attention_mask", "attention_mask"),
                ("token_type_ids", "type_ids"),
            ]
        }
        x = encoder.run(None, feeds)[0][:, 0, :]
        result.append(x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1.0e-8))
    return np.vstack(result)


def write_intro(name, context, rows):
    global llm
    facts = "\n".join(r["text"][:100] + " 参考：" + r["evidence"][:140] for r in rows[:8])
    prompt = (
        "<|im_start|>system\n你是政企售前工程师。根据下列资料写一段中文项目实施思路，100到160字。写明部署顺序、测试和验收方法。只输出正文。不要复述指令，不写标题，不虚构数据、案例、资质或承诺，不报价格。<|im_end|>\n"
        "<|im_start|>user\n"
        + (name[:80] + "\n" + context[:240] + "\n" + facts).replace("<|", "")
        + "<|im_end|>\n<|im_start|>assistant\n"
    )
    with lock:
        if llm is None:
            from llama_cpp import Llama

            llm = Llama(
                model_path=str(ROOT / "qwen.gguf"),
                n_ctx=4096,
                n_threads=6,
                n_batch=512,
                verbose=False,
            )
            import atexit

            atexit.register(llm.close)
        raw = llm(prompt, max_tokens=350, temperature=0, stop=["<|im_end|>", "<|im_start|>"])[
            "choices"
        ][0]["text"].strip()
        raw = re.sub(r"^项目实施思路[：:]?\s*", "", raw.replace("**", "").replace("#", ""))
        raw = re.sub(r"\n+", "\n", raw)
        return raw[: raw.rfind("。") + 1] if "。" in raw else raw


topics = [
    ("故障响应", "故障响应|响应时间|响应时限|响应时长|报障|接报|分钟内响应|小时内响应"),
    ("交付工期", "交付工期|工期|交付期|交货期|完工|天内交付|天内完成"),
    ("出口带宽", "带宽|[GM]bps|兆宽带"),
    ("同类案例", "案例|业绩|同类合同"),
    ("培训场次", "培训"),
    ("日志留存", "日志"),
    ("质保期限", "质保|维保期|保修"),
    ("无线覆盖", "无线覆盖|无线接入|接入点|Wi-?Fi"),
    ("报价明细", "报价|费用明细"),
    ("数据备份", "数据备份|异地备份|容灾|备份"),
    ("到场时间", "到场|抵达现场"),
    ("可用率", "可用率|可用性"),
    ("项目团队", "项目团队|项目经理|工程师人数"),
    ("投标有效期", "投标有效期"),
    ("注册资本", "注册资本|注册资金"),
    ("资质证明", "资质|许可证|认证证书"),
]


def topic(s):
    for label, pat in topics:
        if re.search(pat, s, re.I):
            return label
    return ""


def clean(s):
    return re.sub(
        r"^(?:第[一二三四五六七八九十\d]+条|[（(]?\d+(?:\.\d+)*[.、）)\s]+|[一二三四五六七八九十]+、)\s*",
        "",
        s.strip(),
    ).strip()


def parse(text, bid=False):
    volume = "技术册" if bid else "招标文件"
    rows = []
    for i, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        if re.fullmatch(r"【.{1,90}】", line):
            volume = line[1:-1]
            continue
        if re.match(r"^(目录|第.{1,5}章.{0,25}|第\s*\d+\s*页|招标文件|投标文件)$", line):
            continue
        for frag in re.split(r"[；;]|(?<=。)(?=[★◆\d])", line):
            body = clean(frag)
            if len(body) < 3:
                continue
            if len(body) > 1800:
                raise ValueError("单条文字过长，请按条款换行分段后再分析。")
            t = topic(body)
            key = t or re.split("[：:，。]", body.lstrip("★* "))[0][:16] or "其他条款"
            fatal = bool(re.search("★|废标|投标无效|否决投标|无效投标|实质性|一票否决", body))
            score = bool(re.search("满分|最高档|得分|评分|加分|\\d+分(?!钟)", body))
            rows.append(
                dict(
                    text=body,
                    loc=f"{volume} · 行 {i}",
                    line=i,
                    title=key,
                    tag=t,
                    kind="实质条款" if fatal else "评分项" if score else "一般条款",
                )
            )
    return rows


def grams(s):
    s = re.sub(r"[^\u4e00-\u9fffA-Za-z]", "", s)
    return set(zip(s, s[1:]))


def align(req, docs):
    if not docs:
        return [[] for _ in req]
    sim = encode([r["text"] for r in req]) @ encode([d["text"] for d in docs]).T
    result = []
    sets = [grams(d["text"]) for d in docs]
    for i, r in enumerate(req):
        a = grams(r["text"])
        options = []
        for j in np.argsort(-sim[i])[:10].tolist() + [
            k for k, d in enumerate(docs) if r["tag"] and d["tag"] == r["tag"]
        ]:
            d = docs[j]
            same = r["tag"] and r["tag"] == d["tag"]
            if r["tag"] and d["tag"] and not same:
                continue
            share = len(a & sets[j]) / max(1, min(len(a), len(sets[j])))
            if same or share >= 0.28 or (sim[i, j] > 0.71 and share > 0.045) or sim[i, j] > 0.86:
                options.append((float(sim[i, j]) + share * 0.24 + (0.5 if same else 0), j))
        result.append([docs[j] for _, j in sorted(set(options), reverse=True)])
    return result


# Normalize comparable quantities; use only quantities in the same dimension.
units = {
    "分钟": ("时间", 1),
    "分种": ("时间", 1),
    "小时": ("时间", 60),
    "工作日": ("工作日", 1),
    "天": ("时间", 1440),
    "日": ("时间", 1440),
    "年": ("月", 12),
    "个月": ("月", 1),
    "月": ("月", 1),
    "gbps": ("带宽", 1000),
    "mbps": ("带宽", 1),
    "gbit/s": ("带宽", 1000),
    "mbit/s": ("带宽", 1),
    "gb/s": ("带宽", 1000),
    "mb/s": ("带宽", 1),
    "kb/s": ("带宽", 0.001),
    "kbps": ("带宽", 0.001),
    "g": ("带宽", 1000),
    "m": ("带宽", 1),
    "万元": ("金额", 10000),
    "元": ("金额", 1),
}
for u in ["场", "个", "人", "家", "项", "台", "次", "%", "份", "套", "条", "名", "秒"]:
    units[u] = (u, 1)


def bound_before(prefix):
    if re.search(r"(?:并非|不是)(?:不低于|不超过|低于|高于)$", prefix):
        return "?"
    if re.search(r"(?:不(?:得|能)?(?:低于|少于|小于)|至少|≥|>=)$", prefix):
        return ">="
    if re.search(r"(?:不(?:得|能)?(?:超过|高于|大于)|最多|至多|≤|<=)$", prefix):
        return "<="
    if re.search(r"(?:(?:未能?|无法|不能|没有)达到?|不足|低于|少于|小于|<)$", prefix):
        return "<"
    if re.search(r"(?:高于|超过|大于|>)$", prefix):
        return ">"
    return "="


def amounts(s):
    for m in re.finditer(
        r"(\d+(?:\.\d+)?)\s*(" + "|".join(sorted(units, key=len, reverse=True)) + r")",
        unicodedata.normalize("NFKC", s),
        re.I,
    ):
        dim, factor = units[m[2].lower()]
        if m[2].endswith(("B/s", "Bps")):
            factor *= 8
        prefix = re.sub(r"\s+", "", m.string[max(0, m.start() - 16):m.start()])
        yield dim, float(m[1]) * factor, m[0], bound_before(prefix)


def compare(r, d):
    s = r["text"]
    for dim, n, a, _ in amounts(s):
        for unit, v, b, op in amounts(d):
            if unit != dim:
                continue
            high = r["tag"] in ("故障响应", "交付工期", "到场时间") or bool(
                re.search("不得超过|不超过|不高于|最多|至多|以内|≤|上限", s)
            )
            if re.search("不少于|不低于|不得低于|至少|≥|下限", s):
                high = False
            # True means a clear violation. Overlapping ranges require review.
            if op == "?":
                bad = None
            elif high and op in (">", ">="):
                bad = True if v > n or (v == n and op == ">") else None
            elif not high and op in ("<", "<="):
                bad = True if v < n or (v == n and op == "<") else None
            elif op == "=":
                bad = v > n if high else v < n
            else:
                bad = None if (v > n if high else v < n) else False
            return a, ("" if op == "=" else op) + b, bad, v, unit
    return None


def materials(p, kb):
    chunks = []
    for entry in kb:
        if entry.get("demo") and not p.get("demo"):
            continue
        body = entry["text"].strip()
        label = entry["title"]
        for j, para in enumerate(body.splitlines(), 1):
            if len(para.strip()) < 3 or re.fullmatch(r"【.*】", para.strip()):
                continue
            for k in range(0, len(para), 350):
                part = para[k : k + 350]
                ref = (
                    label
                    + (f" · 行 {j}" if "\n" in body else "")
                    + (f" · 段 {k // 350 + 1}" if len(para) > 350 else "")
                )
                chunks.append(dict(text=part, tag=topic(part) or topic(label), source=ref))
                if len(chunks) > 2500:
                    raise ValueError("知识库超过 2500 个段落，请精简资料。")
    return chunks


def draft(p, kb, ai):
    rows = parse(p["tender"])
    if not rows or len(rows) > 500:
        raise ValueError("请保留 1 至 500 条招标要求，可分章节处理。")
    material = materials(p, kb)
    for r, ds in zip(rows, align(rows, material)):
        d = ds[0] if ds else None
        evidence = d["text"] if d else ""
        c = compare(r, evidence)
        answer = evidence if d else "待补充对应材料并核验。"
        if c and c[2] is not False:
            answer = "待确认履约差距。现有资料记载：" + answer
        if r["tag"] == "报价明细":
            answer = "报价明细待商务核定。请列明产品规格、数量、单价、税率及服务期。"
        r.update(source=d["source"] if d else "", evidence=evidence, answer=answer)
    title = "、".join(dict.fromkeys(r["title"] for r in rows[:5]))
    intro = (
        "本项目重点核对"
        + title
        + "。实施前确认现场条件及分工，按条款逐项完成测试，并将测试记录、交付清单交由双方验收。"
    )
    if ai:
        if not (ROOT / "qwen.gguf").exists():
            raise ValueError("本机未安装生成模型，可使用快速起草。")
        intro = write_intro(p["name"], p.get("context", ""), rows) or intro
    return dict(rows=rows, intro=intro, method="Qwen2.5 + BGE" if ai else "BGE + 模板")


def audit(p):
    req = parse(p["tender"])
    docs = parse(p["bid"], True)
    if not req or not docs:
        raise ValueError("请先填写招标要求和投标应答。")
    if len(req) > 500 or len(docs) > 1500:
        raise ValueError("单次支持 500 条招标要求和 1500 条应答，请分章节质检。")
    issues = []
    mapping = []

    def flag(r, d, category, level, why, fix, extra=""):
        issues.append(
            dict(
                key=f"{r['line']}/{r['title']}/{category}/{r['text'][:32]}",
                category=category,
                level=level,
                title=r["title"],
                why=why,
                fix=fix,
                req=r,
                doc=d,
                extra=extra,
            )
        )

    for r, ds in zip(req, align(req, docs)):
        d = ds[0] if ds else None
        fatal = r["kind"] == "实质条款"
        score = r["kind"] == "评分项"
        mapping.append(dict(req=r, doc=d))
        if not d:
            flag(
                r,
                None,
                "废标风险" if fatal else "评分点可见性" if score else "负偏离",
                "高" if fatal else "中",
                "未定位到对应应答",
                "核实是否漏答，补充独立小节及佐证材料，或人工核对对应段落。",
            )
            continue
        vals = [(x, compare(r, x["text"])) for x in ds]
        comp = [(x, c) for x, c in vals if c]
        fails = [(x, c) for x, c in comp if c[2]]
        uncertain = next((x for x, c in comp if c[2] is None), None)
        if fails:
            x, c = fails[0]
            flag(
                r,
                x,
                "废标风险" if fatal else "最高分档" if score else "负偏离",
                "中" if score else "高",
                f"要求 {c[0]}，应答 {c[1]}",
                "核对证明材料及最高档门槛，按实际具备的条件申报。"
                if score
                else "请业务负责人核验履约能力。确认可满足后修订承诺，否则按偏离处理。",
            )
        elif uncertain or (list(amounts(r["text"])) and not comp) or re.search(
            "不满足|无法提供|不支持|不响应|不承诺|待确认|待核定|待补充对应|待商务", d["text"]
        ):
            flag(
                r,
                uncertain or d,
                "废标风险" if fatal else "评分点可见性" if score else "负偏离",
                "高" if fatal else "中",
                "应答待确认或缺少可比指标",
                "核对单位和原文，补充可验证的参数或依据。",
            )
        if comp:
            x, c = comp[0]
            for y, z in comp[1:]:
                if c[4] == z[4] and c[3] != z[3]:
                    flag(
                        r,
                        y,
                        "跨册一致性",
                        "高",
                        f"{c[1]} 与 {z[1]} 口径冲突",
                        "核定统一口径后，同步修改各处应答。",
                        x["loc"] + "　" + x["text"],
                    )
                    break
    for d in docs:
        m = re.search(
            r"待补充|待填写|待完善|待定|XXX+|此处填写|_{3,}|[，。！？]{2,}|的的|进行进行|[【\[]占位",
            d["text"],
            re.I,
        )
        if m:
            r = next(
                (r for r in req if r["tag"] == d["tag"]),
                dict(title=d["title"], line=0, text="文字与版式检查", loc="全文"),
            )
            flag(r, d, "文字质量", "低", "发现“" + m[0] + "”", "补齐占位内容，检查错字和标点。")
    issues.sort(key=lambda x: "高中低".index(x["level"]))
    seen = {}
    for x in issues:
        k = x["key"]
        seen[k] = seen.get(k, 0) + 1
        x["key"] = k + "/" + str(seen[k])
    return dict(
        issues=issues, mapping=mapping, covered=sum(bool(x["doc"]) for x in mapping), total=len(req)
    )
