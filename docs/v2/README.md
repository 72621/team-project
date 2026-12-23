# 标智通 V2 三人协作

[完整需求及 16 项验收场景](./requirements.md) · [现有开发指南](../../CONTRIBUTING.md)

三条开发分支均从 v2/integration 的同一提交起步。各自提交 PR 到 v2/integration，72621 汇总联调后再提 PR 到 main。只有分工和需求文档进入起始提交，功能待开发。

```bash
git fetch origin
git switch v2/intake-rules  # 换成自己的分支
npm --prefix web ci
npm --prefix web run dev
```

## liliqqtu · 文件解析、重点审查与规则中心

分支 `v2/intake-rules`

- [ ] P0 交付 web/audit/Input.vue、input.js、office.js。七类文件、批量拖拽及粘贴、替换重解析、分段提取、扫描 OCR、PDF 预览与页级失败提示。负责 OCR 依赖和资源打包。
- [ ] P0 交付 parse.js、Rules.vue。提取 18 类条款、保留原文、合并重复、提示澄清冲突，支持三模式、优先级与自然语言生成可编辑草稿，确认后执行。
- [ ] P1 完成个人、企业和历史经验规则、版本及停用管理、8 个模板。真实共享能力未接入时注明本地范围。
- [ ] web/test/intake.test.mjs 主验 14、16，与引擎联测自定义规则执行，与平台联测扫描失败展示。另测超过 200 行、DOCX 表格定位和批量替换。

## kang5246413 · 六类质检、专项核验与模拟评标

分支 `v2/audit-engine`

- [ ] P0 交付 web/audit/engine.js、score.js。先用合成行对象跑通规则筛选、证据检索和逐条检查，稳定标识同一规则和同一对象。
- [ ] P0 覆盖废标依据、负偏离和单位换算、评分可见性、最高分档、跨册一致性、文字质量及资格日期核对。区分适用范围、查询日、打印日和生成日。
- [ ] P0 还原招标评分表，计算有明确依据的客观得分、主观区间、提分空间，缺报价或条件时返回空值及原因。输出证据及整改建议。
- [ ] P1 完成人证对应、设备和报告四方比对、固定格式与模板核对。交付 diff 与中断后重复执行一致性测试。
- [ ] web/test/engine.test.mjs 主验 1–13，每类配正常和证据缺失对照，联验 14–16。

## 72621 · 平台集成、证据工作台、整改复核与报告

分支 `v2/platform`

- [ ] P0 负责 web/App.vue、browser.js、style.css、audit/Workspace.vue、store.js。先搭七步导航与自动保存，用合成数据独立联调；保留旧项目、知识库和辅助方案生成，验证升级及多标签冲突。
- [ ] P0 负责 Evidence.vue、评分页、重点结果专区。双栏原文定位、人工确认、误报、加入整改、评分调整，调度分批任务及重试恢复。
- [ ] P1 负责版本快照、整改率与得分对比、13 项报告及 PDF、Word、Excel 导出。P2 负责 Dashboard.vue 的真实统计、进度、趋势及视觉优化。
- [ ] web/test/platform.test.mjs 主验 15，联验全套 16 场景。维护测试入口和 CI、审查各 PR，验证构建、数据保留、离线运行、演示隔离并整理交付说明。

## 并行开发接口

先约定输入输出，各自在自己的测试文件构造合成样本，避免等待其他模块。前端组件在 web/audit 下，Vue 3 script setup，使用 scoped 样式。字段扩展保持兼容，破坏性变更先在对应 Issue 写明影响和迁移办法。

- Input.vue 接收 docs，发出 update:docs 和 preview(row)。input.js 的 decode(file,kind,progress) 返回 Promise<Document>，progress 回调只报告实际处理进度。parse.js 导出 extract(tenderRows)、builtins()、custom(text)，分别返回规则数组、内置规则数组和单条草稿。Rules.vue 接收 rules、library、templates、config、center，修改父级响应式数组，平台负责持久化。
- engine.js 导出 select(rules,config)、check(rule,bidRows,tenderRows)、diff(previousItems,currentItems)。依次返回启用规则、结果数组和版本差异。score.js 导出 score(tenderRows,bidRows) 和 total(scores)，分别返回评分行和可计算的合计。均为纯函数，无 DOM 依赖。每条启用规则都有执行状态，平台另汇总解析警告。
- 平台保存 project.audit2 = {step,docs,rules,config,runs}，runs 按时间正序，版本包含 date、duration（秒）、files、items、scores、diff、已确认规则快照。保存失败显式提示，保留原始数据。历史报告读取快照。

```ts
type Row = { file:string; kind:string; loc:string; page:number|null; chapter:string; text:string; scan?:boolean }
type Document = { id:string; name:string; kind:string; rows:Row[]; warnings:string[] }
type Config = { mode:'全量'|'专项'|'自定义'; category:string }
type Rule = { id:string; name:string; category:string; priority:'必查'|'重点'|'常规'|'不适用'; scope:string; standard:string; reference:string; note:string; fields:string; enabled:boolean; source:Row|null; origin:'招标'|'内置'|'自定义' }
type Item = { key:string; title:string; rule:Rule; category:'废标项'|'负偏离'|'评分点可见性'|'最高分档'|'跨册一致性'|'文字质量'; level:'高'|'中'|'低'; status:'符合要求'|'不符合要求'|'证据不足'|'待人工确认'|'不适用'|'检查失败'; reason:string; impact:string; advice:string; evidence:Row[]; review:string }
type Score = { name:string; source:Row; max:number|null; value:number|null; manual?:number; range:string; reason:string; advice:string; evidence:Row[] }
type Diff = { fixed:string[]; remain:string[]; added:string[]; unknown:string[] }
```

规则类别为资格、商务、评分、人员、技术、文字。fields 和 scope 使用逗号分隔，全部范围用“全部”。证据保留文件名、位置及原文，DOCX 无可靠页码时 page 为 null。无否决依据不判废标，证据缺失不通过，漏检和规则停用不计已整改。

## 合并验收

1. 首轮各自提交最小可运行模块和测试。平台负责 App.vue 接线与测试入口，解析负责人维护 web/package.json 的依赖及锁文件。测试脚本与依赖改动分开提交。不要提交客户文件、密钥或本地模型。
2. 先合并解析和引擎两个独立 PR，再联调平台。各分支提交前执行以下命令，上交测试结果、复现步骤、界面截图及限制。现有 CI 只针对 main，集成分支需手动跑检查。
3. 对照需求第十八节逐项记录结果。合并前保留原版 4 项回归测试，检查示例隔离、刷新恢复和未接入能力提示。正式项目数据未经授权不得发送到外部服务。

```bash
cd web
node --test
npm run build
git diff --check
git push -u origin HEAD
```

