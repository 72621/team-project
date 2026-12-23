import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createClock,
  manualEvent,
  timeSummary,
  editableIntervals,
  savings,
  bindClock,
} from '../audit/phase3/time.js'

const scope = { projectId: 'p', version: 1, actorId: 'a' }
const trial = {
  type: '实测',
  source: '虚拟测试记录',
  scope: '相同标书',
  method: '有效人分钟',
  difficulty: '同一难度',
  checklist: '同一清单',
  quality: '测试复核',
  comparable: true,
  participants: 1,
  sampleSize: 1,
  baselineMinutes: 1200,
  missed: 0,
  falseAlarms: 0,
  baselineMissed: 1,
  baselineFalseAlarms: 1,
}
const minute = 60000
function harness(extra = {}) {
  let now = 0
  const events = []
  const clock = createClock(
    { ...scope, ...extra },
    (e) => events.push(e),
    () => now
  )
  return { clock, events, tick: (ms) => (now += ms) }
}
test('工时节省率保留负值，缺基准、估算和演示不产生实测收益', () => {
  assert.equal(savings(1200, 145), 87.92)
  assert.equal(savings(960, 180), 81.25)
  assert.equal(savings(100, 120), -20)
  for (const n of [null, undefined, 0, -1]) assert.equal(savings(n, 1), null)
  const event = manualEvent(scope, {
    at: 200 * minute,
    activeMs: 145 * minute,
    stage: '报告',
    reason: '补录',
  })
  assert.equal(timeSummary([event], scope, trial).savingPercent, 87.92)
  for (const t of [
    null,
    { ...trial, type: '估算' },
    { ...trial, quality: '' },
    { ...trial, comparable: false },
  ])
    assert.equal(timeSummary([event], scope, t).savingPercent, null)
  assert.equal(
    timeSummary([{ ...event, demo: true }], { ...scope, demo: true }, trial).verified,
    false
  )
  assert.equal(timeSummary([], scope, trial).humanMs, null)
})
test('暂停续跑、闲置截断、崩溃尾段不补时，版本与会话隔离', () => {
  const { clock, tick, events } = harness({ idleMs: 100 })
  clock.start('报告')
  tick(70)
  clock.checkpoint()
  tick(50)
  clock.check()
  assert.equal(clock.state, 'paused')
  tick(300)
  clock.resume()
  tick(50)
  clock.pause()
  clock.pause()
  clock.resume()
  tick(99)
  assert.equal(timeSummary(events, scope).humanMs, 150)
  clock.stop()
  assert.equal(timeSummary(events, scope).humanMs, 249)
  assert.equal(timeSummary(events, { ...scope, version: 2 }).humanMs, null)
  assert.equal(timeSummary(events, { ...scope, projectId: 'other' }).humanMs, null)
})
test('同一人多标签去重，多人并行累加，后台与机器独立', () => {
  const events = []
  for (const [actorId, start, channel] of [
    ['a', 0],
    ['a', 50],
    ['b', 0],
    ['a', 0, 'machine'],
    ['a', 0, 'wait'],
  ]) {
    const h = harness({ actorId, channel })
    h.tick(start)
    h.clock.start('材料整理')
    h.tick(100)
    h.clock.stop()
    events.push(...h.events)
  }
  const s = timeSummary([...events, ...events], scope)
  assert.deepEqual(
    [s.humanMs, s.byStage.材料整理, s.waitMs, s.machineMs, s.elapsedMs],
    [250, 250, 100, 100, 150]
  )
})
test('人工修正保留原因与历史事件，不允许跨人覆盖', () => {
  const { clock, events, tick } = harness()
  clock.start('规则确认')
  tick(80)
  clock.stop()
  const adjustment = {
    at: 80,
    activeMs: 50,
    stage: '规则确认',
    reason: '扣除休息',
    replaces: events[1].id,
  }
  assert.throws(() => manualEvent(scope, { ...adjustment, reason: ' ' }))
  events.push(manualEvent({ ...scope, actorId: 'b' }, adjustment))
  assert.equal(timeSummary(events, scope).humanMs, 80)
  events.push(manualEvent(scope, adjustment))
  assert.equal(timeSummary(events, scope).humanMs, 50)
  assert.equal(editableIntervals(events, scope)[0].reason, '扣除休息')
})
test('隐藏和页面离开暂停，回到页面不自动累计', () => {
  const { clock, events, tick } = harness()
  const doc = new EventTarget(),
    win = Object.assign(new EventTarget(), { setInterval, clearInterval })
  const unbind = bindClock(clock, doc, win)
  try {
    clock.start('人工核验')
    tick(70)
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    tick(300)
    clock.resume()
    tick(20)
    win.dispatchEvent(new Event('pagehide'))
    assert.equal(timeSummary(events, scope).humanMs, 90)
  } finally {
    unbind()
  }
})
