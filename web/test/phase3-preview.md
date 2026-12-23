# A、D 接入与验证

基线 origin/main cb98b2b。先接 phase3/demo，再接 phase3/opportunities。后者从前者建立。仅取 D 时需先具备 A 的样例模块，D 的生产代码不依赖演示数据。

## 集成人接线

1. App.vue 新增独立示例按钮。保留原有 demo()，使用 cloudProject() 创建新对象，向 db.value.projects 追加后 open(project, 4) 并 save()。键用 project.id，始终保留 demo 标识。禁止覆盖正式项目。不同项目的资产、文件和工时均按项目 ID 分区。
2. 在 Workspace.vue 的 start() 中，execute 返回且通过空值检查后，a.runs.push(result) 之前附加以下数据。也可由 I 放到 run.js 最终返回前，在 addAI、解析缺口处理之后执行一次。

```js
import { opportunitySnapshot } from './phase3/opportunities.js'

const inputs = p.demo && a.demo29 ? a.demo29 : {}
result.phase3 = {
  ...result.phase3,
  ...opportunitySnapshot(result.scores, inputs),
}
```

3. Grading 继续使用 run、readonly 和 preview，另传 :stale="!past && a.dirty"。更新资产、材料或条件时设置 a.dirty，重新执行形成新快照。仅对本版有效的资产匹配条件应随修改重新核对。历史只读，禁止用当前工作稿回填旧报告。旧 run 无 phase3 时显示未采集。组件沿用现有深度 watch 持久化，采纳写 run.phase3.opportunityTasks，任务含 id、scoreId、action、contractId、status、at。每次新执行生成独立任务列表。人工调整写 score.manual、manualReason，原 value、range、reason 不变。E 从选定 run 读取 opportunities 和 opportunityTasks，通过 id 关联，禁止把 maxGain 计入得分。
4. 仅云海标准演示可用 nextDemo(project) 生成下一版，保留历史 runs，清空当前工作稿和 AI 状态。先确认未在执行、未处于未保存编辑态，替换原示例对象后按项目 ID 和 demo29.version 重新挂载 Workspace，再执行。不要直接调用旧组件的 start。C 按项目、docId、revision 读取原件，合成转录仅带行框。资产不在投标 docs 中，未挂载原件时 preview 回退到 row.text。

## 资产约定

- 仅按已核对的 score.scoreId、source.scoreId 或 score.id 连接 policies[].scoreId。无稳定业务标识时只给快照内索引，不做自动资格匹配。policy 含 clause 原文、company、type、minAmount（万元）、dateField（accepted 或 signed）、from、to（含首尾，YYYY-MM-DD）、points 及已引用的合同 ID 数组 cited。本期只支持每个合格项目线性计分，封顶来自原始 score.max。
- assets 含 contractId、company、type、amount（万元）、accepted 或 signed、contract 和 acceptance 两个带 Anchor 字段的证据行。可选 exclusiveGroup 用于同一评分项内互斥。合同编号归一去重，证据复用或元数据冲突待核。删除证明时同步清空相应证据字段。仅使用核实过的结构化记录，不能将模型猜测填入资产。
- opportunities 每条保留交接字段，并有 index（快照内评分行位置）、contractId、points（原始步长）。maxGain 已扣除互斥与上限，先分配完整材料。人工调整只按本次快照重分配。未知值保留 null。

## 复现

在仓库根目录执行 npm.cmd --prefix web ci --no-audit --no-fund，再运行 npm.cmd --prefix web test 和 npm.cmd --prefix web run build。使用 npm.cmd --prefix web run dev -- --host 127.0.0.1 后打开本机端口下 /test/phase3-preview.html。该验证页独立于正式入口，刷新重置。材料生成和比对见 ../../tools/demo29/README.md。

Edge 验证时观察 V1 业绩 6/10，差 4，现有 2、补件 2。采纳后分数不变，点击合同查看原文。人工改 9 分须填写原因，现有 1、补件 0。清除后移除第 4 份验收证明，补件变 4。重新导入 V1 后逐版审查，业绩 6、8、10，响应与恢复依次双异常、仅恢复异常、均符合。V3 实施方案保留 0–8 分。回看 V1 禁止采纳和调分。将上限改成 90 分钟再导入 V1，响应符合、恢复异常。
