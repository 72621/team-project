<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  stages,
  createClock,
  bindClock,
  manualEvent,
  editableIntervals,
  timeSummary,
  idleDefault,
} from './time.js'

const props = defineProps({
  projectId: String,
  version: [Number, String],
  actorId: { type: String, default: 'local' },
  demo: Boolean,
  events: { type: Array, default: () => [] },
  trial: Object,
  snapshot: Object,
  readonly: Boolean,
  stage: { type: String, default: stages[0] },
})
const emit = defineEmits(['event', 'trial'])
const idle = ref(idleDefault / 60000),
  stage = ref(props.stage),
  state = ref('new'),
  elapsed = ref(0)
const reason = ref(''),
  minutes = ref(''),
  end = ref(''),
  replacement = ref(''),
  error = ref('')
const trial = ref({})
const scope = computed(() => ({
  projectId: props.projectId,
  version: props.version,
  demo: props.demo,
  actorId: props.actorId,
}))
const summary = computed(() =>
  props.readonly ? props.snapshot : timeSummary(props.events, scope.value, props.trial)
)
const records = computed(() => editableIntervals(props.events, scope.value).reverse())
const metrics = [
  ['humanMs', '人工有效工时', '人分钟'],
  ['machineMs', '机器运行', '分钟'],
  ['waitMs', '后台等待', '分钟'],
  ['elapsedMs', '项目历时', '分钟'],
]
const fields = [
  ['source', '基准来源'],
  ['scope', '任务范围'],
  ['method', '计时口径'],
  ['difficulty', '难度依据'],
  ['checklist', '审查清单'],
  ['quality', '复核质量对比'],
  ['baselineMinutes', '基准人分钟', 0.01],
  ['sampleSize', '样本量', 1],
  ['participants', '参与人数', 1],
  ['baselineMissed', '人工漏检', 0],
  ['baselineFalseAlarms', '人工误报', 0],
  ['missed', '辅助漏检', 0],
  ['falseAlarms', '辅助误报', 0],
]
const template =
  'data:text/csv;charset=utf-8,' +
  encodeURIComponent(
    '\uFEFF' +
      [
        '项目代号',
        '版本',
        '试验日期',
        '记录类型',
        ...fields.map((f) => f[1]),
        '同难度同清单',
        '辅助人分钟',
        '复核人代号',
      ].join(',') +
      '\r\n'
  )
const duration = (ms) => (ms == null ? '未采集' : (ms / 60000).toFixed(2))
const active = computed(() => state.value === 'active')
let clock, unbind, timer
function refresh() {
  elapsed.value = clock?.elapsed() || 0
  state.value = clock?.state || 'new'
}
function stop() {
  clock?.stop()
  unbind?.()
  clearInterval(timer)
  refresh()
  clock = unbind = null
}
function start() {
  if (
    props.readonly ||
    !props.projectId ||
    !props.version ||
    !Number.isInteger(idle.value) ||
    idle.value < 1 ||
    idle.value > 60
  )
    return
  stop()
  clock = createClock({ ...scope.value, idleMs: idle.value * 60000 }, (event) => {
    emit('event', event)
    state.value = clock.state
  })
  clock.start(stage.value)
  unbind = bindClock(clock)
  timer = setInterval(refresh, 1000)
  refresh()
}
function pause() {
  clock?.pause()
  refresh()
}
function resume() {
  clock?.resume()
  refresh()
}
function saveManual() {
  try {
    const at = new Date(end.value).getTime()
    const e = manualEvent(scope.value, {
      at,
      activeMs: minutes.value === '' ? NaN : Math.round(minutes.value * 60000),
      stage: stage.value,
      reason: reason.value,
      replaces: replacement.value || undefined,
    })
    emit('event', e)
    resetManual()
  } catch (e) {
    error.value = e.message
  }
}
function resetManual() {
  reason.value = minutes.value = end.value = replacement.value = error.value = ''
}
function selectRecord() {
  const event = records.value.find((r) => r.id === replacement.value)
  if (!event) return resetManual()
  const d = new Date(event.at)
  end.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 23)
  minutes.value = event.activeMs / 60000
  stage.value = event.stage
  reason.value = ''
}
watch(
  () => [props.projectId, props.version, props.actorId, props.demo, props.readonly],
  () => {
    stop()
    resetManual()
  }
)
watch(
  () => props.stage,
  (value) => {
    stop()
    stage.value = value
  }
)
watch(
  () => props.trial,
  (v) => (trial.value = { type: '实测', ...v }),
  { immediate: true }
)
onBeforeUnmount(stop)
defineExpose({ start, stop, pause, resume, checkpoint: () => clock?.checkpoint() })
</script>
<template>
  <section class="panel time-panel" aria-label="业务工时">
    <div class="bar">
      <h3>业务工时</h3>
      <span v-if="demo" class="badge">模拟项目 · 不计业务收益</span>
      <strong v-if="summary?.verified && !demo && summary.savingPercent != null" class="verified"
        >实测节省率 {{ summary.savingPercent }}%</strong
      >
      <strong v-else class="pending">业务效果未验证</strong>
      <a :href="template" download="工时对照试验空表.csv">下载空白记录表</a>
    </div>
    <div class="durations">
      <div v-for="[key, label, unit] in metrics" :key="key">
        <span>{{ label }}</span><b
          >{{ duration(summary?.[key]) }} <small v-if="summary?.[key] != null">{{ unit }}</small></b
        >
      </div>
    </div>
    <p class="muted">
      人工按人员累计，重叠时段只计一次。机器和等待可与人工并行，项目历时按首末已记录区间计算。
    </p>
    <div class="bar" v-if="summary?.humanMs != null">
      <span v-for="name in stages" :key="name" class="stage"
        >{{ name }}　{{ duration(summary.byStage?.[name]) }}</span
      >
    </div>
    <details v-if="summary?.trial">
      <summary>查看对照记录 · {{ summary.trial.type }}</summary>
      <div class="fields">
        <span v-for="[key, label] of fields" :key="key"
          >{{ label }}　{{ summary.trial[key] ?? '未填写' }}</span
        >
      </div>
    </details>
    <template v-if="!readonly">
      <div class="controls bar">
        <select v-model="stage" aria-label="工时阶段" :disabled="active || state === 'paused'">
          <option v-for="s in stages" :key="s">{{ s }}</option>
        </select>
        <label
          >闲置
          <input
            type="number"
            aria-label="闲置分钟"
            min="1"
            max="60"
            v-model.number="idle"
            :disabled="active || state === 'paused'"
          />
          分钟后暂停</label
        >
        <button
          class="primary"
          v-if="!active && state !== 'paused'"
          @click="start"
          :disabled="!Number.isInteger(idle) || idle < 1 || idle > 60"
        >
          开始计时
        </button>
        <button v-if="active" @click="pause">暂停</button>
        <button v-if="state === 'paused'" @click="resume">继续计时</button>
        <button v-if="active || state === 'paused'" @click="stop">结束计时</button>
        <b role="status">{{ active ? '计时中' : state === 'paused' ? '已暂停' : '未计时' }}</b>
        <span v-if="active">本段 {{ Math.floor(elapsed / 1000) }} 秒</span>
      </div>
      <small>每 30 秒记录一段，汇总仅包含已记录区间。隐藏页面自动暂停，返回后需手动继续。</small>
      <details>
        <summary>补录与修正 · {{ records.length }} 段</summary>
        <fieldset :disabled="active || state === 'paused'">
          <label
            >选择记录<select v-model="replacement" @change="selectRecord">
              <option value="">新补录</option>
              <option v-for="r in records" :value="r.id" :key="r.id">
                {{ new Date(r.at).toLocaleString() }} · {{ r.stage }} ·
                {{ duration(r.activeMs) }} 分钟 · {{ r.reason }}
              </option>
            </select></label
          >
          <div class="fields">
            <label>结束时间<input type="datetime-local" step="0.001" v-model="end" /></label>
            <label
              >有效分钟<input type="number" step="any" min="0" v-model.number="minutes"
            /></label>
            <label
              >补录或修正原因<input
                v-model.trim="reason"
                placeholder="不含正文或个人信息"
                maxlength="160"
            /></label>
          </div>
          <button @click="saveManual">保存{{ replacement ? '修正' : '补录' }}</button>
          <span v-if="error" role="alert">{{ error }}</span>
        </fieldset>
      </details>
      <details>
        <summary>登记人工基准与复核质量</summary>
        <form @submit.prevent="emit('trial', { ...trial })">
          <select v-model="trial.type" aria-label="记录类型">
            <option>实测</option>
            <option>估算</option>
          </select>
          <div class="fields">
            <label v-for="[key, label, min] in fields" :key="key"
              >{{ label }}
              <input
                v-if="min != null"
                type="number"
                :min="min"
                :step="key === 'baselineMinutes' ? 0.01 : 1"
                v-model.number="trial[key]"
              />
              <input v-else v-model.trim="trial[key]" maxlength="160" />
            </label>
          </div>
          <label
            ><input type="checkbox" v-model="trial.comparable" />
            已核实同等难度、相同范围与清单，双方工时均为该任务的实际人分钟</label
          >
          <button>保存对照记录</button>
        </form>
      </details>
    </template>
  </section>
</template>
<style scoped>
.time-panel {
  color: #203855;
  min-width: 0;
}
.time-panel h3 {
  margin: 0;
  font-size: 17px;
}
.time-panel a {
  margin-left: auto;
  color: #165bb8;
}
.verified {
  color: #097358;
}
.pending,
[role='alert'] {
  color: #97500a;
}
.durations,
.fields {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
  margin: 14px 0;
}
.durations > div,
.stage {
  background: #f2f6fc;
  padding: 10px 14px;
  border-radius: 8px;
  color: #455e7b;
}
.durations b {
  display: block;
  font-size: 20px;
  color: #16467c;
  margin-top: 4px;
}
.durations small {
  font-size: 12px;
}
.controls {
  margin: 14px 0 6px;
}
.controls label,
form > label {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.controls input {
  width: 68px;
  flex: none;
}
.time-panel details {
  border-top: 1px solid #e0e8f2;
  margin-top: 12px;
  padding-top: 10px;
}
summary {
  font-weight: 600;
}
form,
fieldset {
  padding: 10px 0;
  border: 0;
  min-width: 0;
}
.fields input {
  display: block;
  width: 100%;
}
.time-panel select {
  max-width: 100%;
}
.time-panel input[type='checkbox'] {
  width: auto;
}
</style>
