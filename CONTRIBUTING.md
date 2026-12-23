# 三人协作指南

## 首次准备

使用已获得仓库写入权限的个人 GitHub 账号。不要共用密码或令牌。首次下载只需克隆一次。

```bash
git clone https://github.com/72621/team-project.git
cd team-project
```

已有克隆的成员直接进入自己的仓库目录。用 VS Code 打开整个仓库，按 [README](README.md) 启动需要修改的版本。

## 一次改动的完整流程

### 1. 从最新主分支开始

在工作区干净时执行。以下示例使用 `feat/risk-filter`，每个人按任务换成不同名称，例如 `fix/pdf-lines` 或 `docs/demo-guide`。

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/risk-filter
```

两个人需要同时改同一页时，先约好各自负责的组件或函数。建议将界面、质检逻辑、部署与测试拆成独立改动，先确认输入输出，再分别提交。

### 2. 测试并提交

在仓库根目录运行与改动相关的检查。下例假设改了网页版界面。

```bash
npm --prefix web test
npm --prefix web run build
git status --short
git diff
git add web/App.vue
git diff --cached
git commit -m "feat(web): 支持按风险级别筛选"
git push -u origin feat/risk-filter
```

暂存时替换为实际改动的文件名。首次推送设置了跟踪关系，同一分支后续提交只需执行 `git push`。桌面端检查命令见 [README](README.md)。

### 3. 发起合并请求

打开 [新建 Pull Request](https://github.com/72621/team-project/compare)，将 base 设为 `main`，compare 选自己的分支。填写改动说明和测试结果，邀请另一位成员复查。建议检查通过后由一人点击 **Squash and merge**，若仓库未启用该选项，可用普通合并。检查或审阅发现问题时，直接在原分支修改并推送，原 PR 会更新。

这些是组内建议，仓库没有设置强制审批。请不要强推主分支。

### 4. 其他成员同步升级

```bash
git switch main
git pull --ff-only origin main
```

如果已经在做下一项任务，先在自己的功能分支提交工作，再把远端主分支合进来。

```bash
git fetch origin
git merge origin/main
```

有冲突时，在 VS Code 源代码管理中打开冲突文件，核对双方内容，手动整理最终版本。逐个执行 `git add 文件名`，测试后用 `git commit` 和 `git push` 完成。若要取消这次未完成的合并，执行 `git merge --abort`。不要直接覆盖队友的提交。

需要提前试用队友尚未合并的功能时，可在工作区干净的情况下运行 `git fetch origin`，再运行 `git switch --detach origin/feat/risk-filter`。试完用 `git switch -` 返回。

## 合并后的验证与发布

- 修改了依赖锁文件时，在对应目录重新执行 `npm ci`。桌面版依赖变化时重新执行安装 Python 依赖的命令。
- 网页版的静态产物在 `web/dist`。需要语义增强时先运行 `npm run models` 再构建。当前演示站点独立发布，推送 GitHub 不会修改它。
- 桌面版更新前端后重新构建，停止旧服务后再启动。需要离线包时，从准备好完整模型和依赖的 Windows 环境运行 `desktop` 目录内的 `.venv\Scripts\python.exe pack.py`，产物在仓库根目录的 `output`，不要提交。
- 演示验收可以用智慧校园样例。原稿应定位 8/9 条、检出 7 项。将故障响应从 2 小时改为 30 分钟后复核，剩余 6 项。若改变规则或样例，请一并更新测试和说明。
- 仅使用脱敏样例。不要提交真实客户资料、私人账号配置、数据库、令牌、模型、运行时或构建目录。
