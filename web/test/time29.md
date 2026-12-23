# F · 工时采集与对照

基于 origin/main 2997d3e。工作台 Dashboard 仅显示正式项目的版本快照，原 duration 趋势明确标记为引擎运行耗时。无记录时显示未采集及业务效果未验证。可下载空白 CSV。没有业务对照样本，测试数字不得用于对外宣称节省率。

## 集成人 I 的调用点

1. 在工作稿 audit2 中保留 timeEvents 数组、按版本索引的 trials 和当前采集版本。新项目创建和旧项目首次进入时按需初始化。版本使用从 1 开始的数字。材料上传到本次核验使用同一个版本，报告和复核沿用本版，换稿后显式切换。旧快照保持只读。使用稳定的本地人员代号，同一人员跨标签一致。不要保留输入内容或正文。
2. 在 Workspace.vue 的可编辑区域挂载组件。把模板中的 version、actorId、stage 绑定到集成人维护的状态，阶段值取 time.js 导出的 stages。切换项目、人员、版本时重新挂载，切换阶段时结束前一段。计时须明确开始，不能以页面打开代替实际操作。

```vue
<TimePanel ref="timer" :key="JSON.stringify([p.id, version, actorId])"
  :project-id="p.id" :version="version" :actor-id="actorId"
  :demo="!!p.demo" :stage="stage" :events="a.timeEvents" :trial="a.trials[version]"
  @event="record" @trial="a.trials[version] = $event" />
```

```js
import TimePanel from './phase3/TimePanel.vue'
import { createClock, timeSummary } from './phase3/time.js'

a.timeEvents ??= []
a.trials ??= {}
function record(e) {
  a.timeEvents.push(e)
}
// 在每次实际任务开始时捕获上下文，不能在回调时取最新版本。
function beginTask(version, actorId, channel, stage) {
  const clock = createClock({projectId:p.id, version, actorId, demo:!!p.demo, channel}, record)
  clock.start(stage)
  return clock
}
// 实际计算用 machine，排队或等待用 wait。结束、错误和取消都在 finally 调用 clock.stop()。
// 确认版次并结算当前区间后，与其他 phase3 字段一起写入快照。
function captureTime(run, version) {
  timer.value?.checkpoint()
  run.phase3 ??= {}
  run.phase3.time = timeSummary(a.timeEvents, {projectId:p.id, version, demo:!!p.demo}, a.trials[version])
}
```

3. Workspace 已有深度监听，沿用 store.js 的修订冲突保护。重要节点主动保存，失败提示后重试，不静默覆盖其他标签。手动暂停、页面隐藏和离开会关闭区间。每 30 秒在内存提交一次计时段，跨刷新只能回放已持久化的事件，崩溃可能丢失最后未保存片段。未闭合区间不续算。刷新后需手动重新开始。默认闲置 5 分钟，可设 1–60 分钟。组件可调用 start、pause、resume、stop、checkpoint。I 应在进入纯等待时暂停人工，在实际继续工作时再开始。
4. 运行完成、生成报告、完成复核时可更新当前可编辑版本的计时摘要，发布历史前冻结。Dashboard 仅接受 time.projectId 与所属项目一致且 time.version 等于版本序号的正式快照。E 直接消费该快照，禁止使用当前时间或 duration 补齐旧版。timeSummary 省略 version 可取跨版项目历时，此时不计算对照节省率。

## 字段及口径

- 每个事件保留交接字段，额外记录 version、actorId、demo、channel、idleMs 和可选 replaces。manual 用结束时间和 activeMs 决定区间，修正引用原结束事件 ID 并保留原始记录。修正只能作用于同一版本、同一人员的人工记录。
- 汇总保留 humanMs、machineMs、waitMs、elapsedMs、byStage、trial、verified、savingPercent。按时间区间取并集，同一人跨标签去重，不同人相加，机器和等待独立统计。历时是首末已记录区间间隔，含中途暂停。未采集为 null。可比任务要求人工基准总人分钟、来源、样本量、人数、任务范围、难度、计时口径、审查清单、两组漏检与误报及复核质量，且经人工勾选确认。估算与演示永不计收益。verified 代表登记字段齐备且已人工确认，系统不会自行验证外部样本真实性。
- UI 只记录明确的计时操作和人工填写的试验资料。监听操作事件仅刷新活动时间，不采集键值。仅填脱敏代号，不把敏感信息写进原因或基准说明。

## 验证

npm.cmd --prefix web test 和 npm.cmd --prefix web run build。运行 npm.cmd --prefix web run dev -- --host 127.0.0.1 后访问 /test/TimePreview.html。验证暂停继续、补录修正、版本隔离、空表下载和模拟数据不计收益。独立验证页刷新清空。web/test/time29.test.mjs 使用虚拟时钟覆盖 87.92%、81.25%、负值、跨标签重叠、闲置、退出、修正和崩溃尾段。
