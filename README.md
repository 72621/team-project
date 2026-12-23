# 标智通 · team-project

中国联通 AI 黑客松参赛原型。项目把第 12 题的政企方案辅助生成与第 29 题的投标文件质检串在一起。用户可以拆解招标要求、核对引用、生成应答、复查风险并对比整改前后的版本。所有内置数据均为模拟材料，输出需人工审核。

[第 29 题第二阶段 · 本机 AI 质检与验证](docs/v3/README.md) · [在线体验](https://biaozhitong-demo.attentivecoast65.chatgpt.site/) · [团队协作指南](CONTRIBUTING.md) · [提交合并请求](https://github.com/72621/team-project/compare) · [自动检查](https://github.com/72621/team-project/actions)

## 编制与联合审稿

使用 [编制、多人协作与整改演示指南](docs/workshop.md) 启动新版网页工作台。在本机运行 `.\start-phase2.ps1 -Setup`，通过项目中的「方案编制」与「智能质检」进入两条流程。协作仅共享主动选定的文稿，局域网访客需显式设置 `-TeamAddress`，请限用模拟材料。

## 先选开发版本

| 目录 | 用途 | 主要文件 |
| --- | --- | --- |
| [web](web) | 网页体验版。Vue 3 在浏览器内完成起草、质检、文件处理和本地保存，支持可选 BGE 语义检索 | `App.vue` 界面、`browser.js` 规则、`files.js` 导入导出、`semantic.js` 语义检索 |
| [desktop](desktop) | Windows 本地完整版。Vue 3、FastAPI、SQLite、BGE 和可选千问模型 | `App.vue` 界面、`engine.py` 算法、`server.py` 服务、`examples.py` 样例 |
| [desktop/现场演示](desktop/现场演示) | 两个版本都能导入的模拟招标要求、投标初稿和整改稿 | 三个 TXT 文件 |

两个版本各有一份前端和质检实现。若一项需求对两个版本都生效，请分别修改和测试。GitHub 用于共享源码，各自的项目库仍保存在本机或当前浏览器。

## 获取代码

首次使用请用有该私有仓库权限的个人 GitHub 账号登录 Git，然后克隆。

```bash
git clone https://github.com/72621/team-project.git
cd team-project
```

已有克隆的同学在工作区干净时运行 `git switch main` 和 `git pull --ff-only origin main`。每次新任务从最新主分支创建独立分支，例如 `git switch -c feat/risk-filter`。提交后发起 Pull Request，由同伴检查再合并。详细命令见 [协作指南](CONTRIBUTING.md)。

## 最快启动网页版

推荐使用 Node.js 24 和自带的 npm。在仓库根目录运行以下命令，打开终端打印的本地地址。在 Windows PowerShell 中若 npm 脚本无法运行，可将命令中的 npm 换成 npm.cmd。

```bash
cd web
npm ci
npm run dev
```

基础模式不需要 Python 或模型。要使用语义增强，请确保命令 `python` 指向 Python 3.11 或更高版本，在 `web` 目录运行 `npm run models`，然后重启开发服务或重新构建。该命令复用 [模型下载脚本](desktop/models.py)，下载并校验 BGE 权重及词表。首次在浏览器内启用时还需载入推理引擎。

```bash
npm test
npm run build
npm run preview
```

网页发布目录为 `web/dist`。在此仓库合并代码不会自动更新当前演示链接。正式演示前应带上语义资源构建，使用模拟数据验证后再单独发布。

## 启动 Windows 完整版

需要 Windows x64、Node.js 24 和 uv。在仓库根目录用 PowerShell 执行。首次安装依赖和下载模型需要联网。

```powershell
cd desktop
npm.cmd ci
npm.cmd run build
uv venv --python 3.12
uv pip install -r requirements.txt --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu --index-url https://pypi.org/simple
.\.venv\Scripts\python.exe models.py
.\.venv\Scripts\python.exe -m unittest -v
.\启动标智通.bat
```

默认下载 BGE 和约 1.1 GB 的千问权重。仅调试规则和模板时可将模型命令改为 `.\.venv\Scripts\python.exe models.py --bge-only`。启动地址为 http://127.0.0.1:8765/ 。如果本机旧版本已经占用该端口，先关闭旧服务再启动，否则浏览器可能打开原来的版本。桌面前端修改后需重新构建。

[比赛演示步骤、适用范围与离线包说明](desktop/README.md)

## 检查与数据边界

向 `main` 发起 Pull Request 或推送主分支会触发 GitHub Actions，运行网页版规则测试、两个前端构建、Python 语法检查和后端回归测试。桌面端涉及权重的功能测试需在本机运行。不要将模型、真实标书、客户资料、数据库、运行环境、密钥或打包文件提交到仓库。
