export const stages = ['材料整理', '规则确认', '人工核验', '报告', '整改复核']
export const idleDefault = 5 * 60000
const valid = (n) => Number.isFinite(n) && n >= 0
const present = (s) => typeof s === 'string' && !!s.trim()
export function savings(baseline, assisted) {
  return valid(baseline) && baseline > 0 && valid(assisted)
    ? +(((baseline - assisted) * 100) / baseline).toFixed(2)
    : null
}
export function verifiedTrial(trial) {
  return (
    trial?.type === '实测' &&
    ['source', 'scope', 'method', 'difficulty', 'checklist', 'quality'].every((k) =>
      present(trial[k])
    ) &&
    ['sampleSize', 'participants'].every((k) => Number.isSafeInteger(trial[k]) && trial[k] > 0) &&
    ['missed', 'falseAlarms', 'baselineMissed', 'baselineFalseAlarms'].every(
      (k) => Number.isSafeInteger(trial[k]) && trial[k] >= 0
    ) &&
    valid(trial.baselineMinutes) &&
    trial.baselineMinutes > 0 &&
    trial.comparable === true
  )
}

// A clock has exactly one actor, version and session. Never infer activity from a page opening.
export function createClock(context, emit, now = Date.now) {
  const {
    projectId,
    version,
    actorId,
    sessionId = crypto.randomUUID(),
    demo = false,
    channel = 'human',
    idleMs = idleDefault,
  } = context
  if (
    !projectId ||
    !version ||
    !present(actorId) ||
    !valid(idleMs) ||
    !idleMs ||
    !['human', 'machine', 'wait'].includes(channel)
  )
    throw Error('计时范围或闲置阈值无效')
  let state = 'new',
    stage,
    start,
    last
  function record(action, at, reason, activeMs) {
    const event = {
      id: crypto.randomUUID(),
      projectId,
      version,
      actorId,
      sessionId,
      demo,
      channel,
      stage,
      action,
      at,
      reason,
      activeMs,
      idleMs,
    }
    emit(event)
    return event
  }
  function close(action, reason, at) {
    if (state !== 'active') return
    at = Math.max(start, at)
    if (channel === 'human' && at >= last + idleMs) {
      at = last + idleMs
      reason = '超过闲置阈值'
    }
    state = action === 'stop' ? 'stopped' : 'paused'
    return record(action, at, reason, at - start)
  }
  function check() {
    if (channel === 'human' && state === 'active' && now() >= last + idleMs)
      close('pause', '闲置', last + idleMs)
  }
  function begin(next, action) {
    if (state === 'stopped' || state === 'active' || !present(next)) return
    stage = next
    start = last = now()
    state = 'active'
    return record(action, start)
  }
  return {
    get state() {
      return state
    },
    get stage() {
      return stage
    },
    start: (next) => (state === 'new' ? begin(next, 'start') : undefined),
    resume: () => (state === 'paused' ? begin(stage, 'resume') : undefined),
    pause: (reason = '手动暂停') => close('pause', reason, now()),
    stop(reason = '结束') {
      if (state === 'paused') {
        state = 'stopped'
        return record('stop', now(), reason, 0)
      }
      return close('stop', reason, now())
    },
    check,
    touch() {
      check()
      if (state === 'active') last = now()
    },
    // Persist only closed intervals. A crash can lose the last unflushed interval,
    // but can never append hours between the crash and reopening the project.
    checkpoint() {
      check()
      if (state !== 'active' || now() <= start) return
      const previous = last
      close('pause', '保存进度', now())
      begin(stage, 'resume')
      last = previous
    },
    elapsed() {
      check()
      return state === 'active' ? Math.max(0, now() - start) : 0
    },
  }
}

export function manualEvent(context, { at, activeMs, stage, reason, replaces }, now = Date.now()) {
  if (
    !present(reason) ||
    !stages.includes(stage) ||
    !valid(at) ||
    at > now ||
    !valid(activeMs) ||
    activeMs > at ||
    (!replaces && !activeMs) ||
    !context.projectId ||
    !context.version ||
    !present(context.actorId)
  )
    throw Error('请核对补录时间、阶段、人员及原因')
  return {
    id: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    projectId: context.projectId,
    version: context.version,
    actorId: context.actorId,
    demo: !!context.demo,
    channel: 'human',
    action: 'manual',
    at,
    stage,
    reason: reason.trim(),
    activeMs,
    replaces,
  }
}

function intervals(events, scope) {
  const starts = new Map(),
    seen = new Set(),
    spans = new Map()
  const matching = events.filter(
    (e) =>
      e.projectId === scope.projectId &&
      !!e.demo === !!scope.demo &&
      (scope.version == null || scope.version === e.version) &&
      valid(e.at) &&
      e.id &&
      !seen.has(e.id) &&
      seen.add(e.id)
  )
  // Corrections are journal entries, applied in append order even for backdated work.
  for (const e of matching) {
    const key = JSON.stringify([e.version, e.actorId, e.sessionId, e.channel])
    if (e.action === 'manual') {
      if (!present(e.reason) || !valid(e.activeMs) || e.activeMs > e.at) continue
      if (e.replaces) {
        const old = spans.get(e.replaces)
        if (
          !old ||
          old.actorId !== e.actorId ||
          old.version !== e.version ||
          old.channel !== 'human'
        )
          continue
        spans.delete(e.replaces)
      }
      spans.set(e.id, { ...e, channel: 'human', from: e.at - e.activeMs })
    } else if (['start', 'resume'].includes(e.action)) starts.set(key, e)
    else if (['pause', 'stop'].includes(e.action)) {
      const open = starts.get(key)
      starts.delete(key)
      if (!open || e.at < open.at) continue
      const duration = valid(e.activeMs) ? Math.min(e.at - open.at, e.activeMs) : e.at - open.at
      spans.set(e.id, {
        ...e,
        stage: open.stage,
        channel: e.channel || 'human',
        from: e.at - duration,
      })
    }
  }
  return [...spans.values()]
}

export function timeSummary(events, scope, trial) {
  const spans = intervals(events, scope)
    .filter((s) => s.at > s.from)
    .sort((a, b) => a.from - b.from || a.at - b.at)
  const ends = new Map(),
    byStage = {},
    totals = { human: null, machine: null, wait: null }
  let first = Infinity,
    last = 0
  for (const span of spans) {
    const { channel, actorId, at, from, stage } = span
    if (!Object.hasOwn(totals, channel)) continue
    const key = channel === 'human' ? 'actor/' + (actorId || 'local') : channel
    const duration = Math.max(0, at - Math.max(ends.get(key) ?? 0, from))
    ends.set(key, Math.max(at, ends.get(key) ?? 0))
    totals[channel] = (totals[channel] ?? 0) + duration
    if (channel === 'human') byStage[stage] = (byStage[stage] ?? 0) + duration
    first = Math.min(first, from)
    last = Math.max(last, at)
  }
  const verified =
    !scope.demo && scope.version != null && verifiedTrial(trial) && totals.human !== null
  return {
    projectId: scope.projectId,
    version: scope.version,
    demo: !!scope.demo,
    humanMs: totals.human,
    machineMs: totals.machine,
    waitMs: totals.wait,
    elapsedMs: first === Infinity ? null : last - first,
    byStage,
    verified,
    savingPercent: verified ? savings(trial.baselineMinutes, totals.human / 60000) : null,
    trial: trial ? { ...trial } : null,
  }
}
export function editableIntervals(events, scope) {
  return intervals(events, scope).filter(
    (s) => s.channel === 'human' && s.actorId === scope.actorId
  )
}

export function bindClock(clock, doc = document, win = window) {
  const activity = () => {
    if (!doc.hidden) clock.touch()
  }
  const hide = () => clock.pause('页面隐藏或离开')
  const visibility = () => {
    if (doc.hidden) hide()
  }
  const types = ['pointerdown', 'keydown', 'wheel', 'touchstart']
  for (const type of types) doc.addEventListener(type, activity, true)
  doc.addEventListener('visibilitychange', visibility)
  win.addEventListener('pagehide', hide)
  const timer = win.setInterval(() => {
    if (doc.hidden) hide()
    else clock.checkpoint()
  }, 30000)
  return () => {
    win.clearInterval(timer)
    for (const type of types) doc.removeEventListener(type, activity, true)
    doc.removeEventListener('visibilitychange', visibility)
    win.removeEventListener('pagehide', hide)
    clock.pause('退出计时面板')
  }
}
