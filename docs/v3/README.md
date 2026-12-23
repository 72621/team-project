# 第 29 题 · 第二阶段本机质检

Windows 上用 Python 3.13 和 Node.js 24 验证。打开仓库根目录的 PowerShell。

```powershell
# 首次安装并启动。需要内置千问和 BGE 时加 -Models
.\start-phase2.ps1 -Setup -Models
# 之后启动
.\start-phase2.ps1
```

访问 [本机工作台](http://127.0.0.1:8765/)，Ctrl+C 停止。可用 -Port 更换端口。前端改动后用 -Build 重新构建。仅使用规则或已有模型接口时可省略 -Models。内置模式会安装 llama-cpp-python CPU 轮子并通过 desktop/models.py 下载校验模型，预留至少 2 GB。网页自身的模型下载与本机后端的权重目录相互独立。

## 从上传到复核

1. 新建质检项目，在智能质检 V2 分别上传招标文件、投标文件。按需勾选「本机增强解析」。支持 DOCX、PDF 表格和图片文字识别，每个增强解析请求上限 100 MiB。核对跨页表头、合并单元格、低置信 OCR 和扫描页。
2. 第 8 步「AI 核验」选择模式。默认基础规则提供原文和候选。内置千问在本机串行推理。接口模式可设置并发、超时、重试及估算单价。
3. 点「提取条款」，逐条对照原文修订条件、与或非逻辑、例外、证明材料和评分公式。确认后点「核验已确认条款」。重新编辑会撤销确认。每个文本块生成一份草稿，可含多个子条件。长文分块可能割裂上下文。
4. 核对候选证据位置和原文，选择证据、填写人工复核依据，保存人工结论。点「合入全量质检」，查看报告。模型建议通过仍须人工复核。经验规则保存后默认停用。
5. 可用“故障响应时间不超过30分钟。”作招标文件，分别用“故障响应时间为2小时。”和“接到报障后将在20分钟内响应。”作投标文件。查看对应的 120 分钟超限和 20 分钟达标，并刷新重开项目检查记录。

## 部署边界

- 仅供单用户在回环地址使用，运行一个服务进程。浏览器保存项目，runtime/audit.sqlite 明文保存任务材料、进度和推理缓存。请使用模拟或已获授权的资料。清空浏览器数据不会清空服务端数据库。
- 可在启动前设置 BZT_LOCAL_URL（默认 http://127.0.0.1:11434/v1，仅限回环地址）、BZT_LOCAL_KEY，或 BZT_ONLINE_URL（HTTPS）、BZT_ONLINE_KEY。使用兼容 OpenAI 的基础地址，服务追加 /chat/completions，模型需支持 JSON 输出。密钥仅在服务端配置。在线模式每次发起、恢复或手动重试须授权，自动重试沿用该次授权。暂停或取消无法撤回已发送请求。解除关联不会停止后台任务。
- 证据检索采用 BM25 与本地 BGE 向量融合，向量不可用时回退关键词。默认按排名和词项重合度重排，可另配 desktop/models/reranker 下的 bge.onnx 和 tokenizer.json。仅将前五个候选用于核验。检索缺失、上下文超限和模型错误均可能影响结果。
- 评分支持累加、阶梯、条件、扣分，主观项显示区间。模型判断和规则复算分开保留。仅在时限、单位和承诺明确时进行响应时间换算。分值和缺项数量仍需核对。

## 验证与接口

```powershell
.\start-phase2.ps1 -Check
# 已安装内置模型时，使用临时数据库验证无缓存推理
.\.venv\Scripts\python -X utf8 -m backend.smoke
```

查看 /openapi.json 获取请求结构。写请求需同源并携带 X-BZT: workspace。GET /ai/config 查看能力，POST /ai/test 测试连接，POST /ai/documents 接受 file 和 kind 表单。POST /ai/tasks 创建 extract 或 verify 任务。GET /ai/tasks/{job}/events 订阅 SSE，GET /ai/tasks/{job} 获取详情，POST /ai/tasks/{job}/{action} 支持 pause、resume、retry、cancel。
