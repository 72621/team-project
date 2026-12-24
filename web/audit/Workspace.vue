<script setup>
import ScopeCards from './ScopeCards.vue'
import { categories } from './parse.js'
import Standards from './Standards.vue'
import AuditPreview from './AuditPreview.vue'
import { isPreviewStep } from './preview.js'
import BidEditor from './BidEditor.vue'
import { changeDocs } from '../proposal/flow.js'
import TimePanel from './phase3/TimePanel.vue'
import { timeSummary } from './phase3/time.js'
import Hint from '../Hint.vue'
import Compare from './Compare.vue'
import { clean } from './clean.js'
import { sameRow } from './evidence.js'
import DraftScope from './DraftScope.vue'
import { api, blocks, defaultModels } from './ai.js'
import {
  automate,
  extractDrafts,
  onlinePlan,
  onlineRules,
  verifyDrafts,
  verifyOnline,
} from './automatic.js'
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue'
import Assistant from './Assistant.vue'
import { initialAI } from './ai.js'
import Coverage from './Coverage.vue'
import { coverageVersion, matrix, projectRules } from './coverage.js'
import BasicInput from './BasicInput.vue'
import Evidence from './Evidence.vue'
import Grading from './Grading.vue'
import Recheck from './Recheck.vue'
import PrintReport from './PrintReport.vue'

import { scoreSheets } from './scoreSummary.js'
import { excel } from './excel.js'
import { tables } from './tables.js'
import { focusRows, pending } from './metrics.js'
import { init, execute, split } from './run.js'
const modules = import.meta.glob(
  ['./Input.vue', './Rules.vue', './engine.js', './parse.js', './score.js'],
  { eager: true }
)
const Input = modules['./Input.vue']?.default || BasicInput,
  Rules = modules['./Rules.vue']?.default
const parser = modules['./parse.js'],
  engine = modules['./engine.js'],
  scorer = modules['./score.js']
const props = defineProps({ project: Object, db: Object, save: Function })
const emit = defineEmits(['changed', 'advance', 'compose'])
const p = props.project
p.audit2 ??= init(p)
const a = p.audit2
a.ai ??= initialAI()
const staticDemo = import.meta.env.VITE_STATIC_DEMO === 'true'
if (staticDemo) a.checkMode = 'rules'
else a.checkMode ??= 'online'
a.checkModels ??= { ...defaultModels }
const library = p.demo ? props.db.demoLibrary : props.db.library,
  templates = p.demo ? props.db.demoTemplates : props.db.templates
import { steps } from '../help.js'
const index = ref(a.runs[a.selected] ? a.selected : a.runs.length - 1),
  run = computed(() => a.runs[index.value]),
  past = computed(() => index.value !== a.runs.length - 1)
const revising = ref(false)
const ruleRequest = ref('')
const inputPanel = ref()
const error = ref(''),
  progress = ref(''),
  running = ref(false),
  center = ref(false),
  dialog = ref(),
  excerpt = ref(),
  printer = ref(),
  printing = ref(false)
watch(index, (i) => (a.selected = i))
let paused = false,
  disposed = false
onBeforeUnmount(() => {
  disposed = true
})
watch([a, library, templates], () => emit('changed'), { deep: true })
watch(
  [() => a.rules, () => a.config, () => a.interpretation, () => a.checkMode, () => a.checkModels],
  () => {
    a.task = null
    a.dirty = true
  },
  { deep: true, flush: 'sync' }
)
function update(docs) {
  const replacement = docs.some(
    (d) =>
      d.kind !== '招标文件' &&
      d.rows.length &&
      !a.docs.some((x) => x.id === d.id) &&
      a.docs.some((old) => old.kind === d.kind && !docs.some((next) => next.id === old.id))
  )
  const currentStep = a.step
  changeDocs(p, docs, replacement ? '替换投标文件前' : null)
  // File parsing may finish after the user has switched to another step.
  a.step = currentStep
  if (replacement && revising.value) {
    revising.value = false
    if (a.step === 0 && sourceRows.value.length) step(2)
  }
}
function parse() {
  const { tender, bid } = split(a.docs)
  a.rules = projectRules(tender, a.rules, bid)
  a.coverageVersion = coverageVersion
}
if ((!a.rules.length || a.coverageVersion !== coverageVersion) && parser) parse()
const entries = computed(() => matrix(sourceRows.value, a.rules, a.config))
function startAI() {
  if (a.config.mode !== '全量') {
    error.value = '请先选择全量模式并确认范围，再合入手动核验结果'
    return
  }
  start(false, true)
}
const ignored = computed(() =>
  a.docs.filter((d) => d.kind === '招标文件').flatMap((d) => clean(d.rows).ignored)
)
const aiOpen = ref(a.step === 7)
if (aiOpen.value) a.step = 2
const materials = computed(() => split(a.docs))
const tenderRevision = computed(() =>
  JSON.stringify(a.docs.filter((d) => d.kind === '招标文件').map((d) => [d.id, d.revision]))
)
const sourceRows = computed(() => materials.value.tender)
const ready = computed(() => !!(sourceRows.value.length && materials.value.bid.length))
const browsing = computed(() => isPreviewStep(a.step, !!sourceRows.value.length, !!run.value))
const busy = computed(() => running.value || !!inputPanel.value?.busy)
const reading = ref(false)
const locked = computed(() => ['running', 'queued', 'paused'].includes(a.ai.job?.state))
const online = computed(() => a.checkMode === 'online')
const checkRules = computed(() => (online.value ? onlineRules(a.rules) : a.rules))
const selected = computed(() => engine?.select(checkRules.value, a.config) || [])
const plan = computed(() => (online.value ? onlinePlan(a.docs, selected.value) : []))
function modelState(mode) {
  return {
    ...a,
    config: { ...a.config, mode: '全量' },
    ai: { config: { ...a.ai.config, mode, model: a.checkModels[mode], authorize: false } },
  }
}
const reportProgress = (t) => (progress.value = t)
const stopped = () => paused || disposed
const available = computed(() => {
  if (a.checkMode !== 'local' || a.config.mode !== '全量') return []
  const rows = new Map(blocks(a.docs).tender.map((r) => [r.id, r]))
  const active = new Set(selected.value.map((r) => r.id))
  const blocked = entries.value.filter((x) => x.status === '人工排除')
  return (a.interpretation?.drafts || []).filter((d) => {
    const row = rows.get(d.sourceId)
    if (!row) return false
    const matches = (r) => r?.file === row.file && r.loc === row.loc
    return (
      !blocked.some(
        (x) => matches(x.row) && (d.quote.includes(x.part) || x.part.includes(d.quote))
      ) && !a.rules.some((r) => matches(r.source) && !active.has(r.id))
    )
  })
})
const chosen = computed(() => available.value.filter((d) => d.enabled))
const invalid = (d) =>
  !d.name.trim() ||
  !d.conditions.length ||
  d.conditions.length > 24 ||
  d.conditions.some((c) => !c.trim())
async function interpret() {
  if (busy.value || locked.value || !sourceRows.value.length) return
  reading.value = true
  running.value = true
  paused = false
  error.value = ''
  progress.value = '正在解读招标要求'
  try {
    const result = await extractDrafts(modelState('local'), reportProgress, stopped)
    if (!stopped())
      a.interpretation = { ...result, drafts: result.drafts.map((d) => ({ ...d, enabled: true })) }
  } catch (e) {
    if (!stopped()) {
      if (!a.interpretation)
        a.interpretation = {
          drafts: [],
          warning: '本机 AI 提取未完成，可继续使用基础检查项。' + e.message,
        }
      else error.value = e.message
    }
  } finally {
    reading.value = false
    running.value = false
    progress.value = ''
    if (!disposed) await props.save()
  }
}
function step(n) {
  if (n === 7) {
    aiOpen.value = true
    n = 2
  }
  a.step = n
  error.value = ''
  window.scrollTo(0, 0)
}
async function start(auto = false, manual = false) {
  if (
    busy.value ||
    locked.value ||
    !ready.value ||
    (!auto && a.step !== 2) ||
    (auto && (!p.quickAudit || a.step !== 0))
  )
    return
  if (!auto && !manual && chosen.value.some(invalid)) {
    error.value = '请返回招标要求提取，补全检查项名称和条件'
    return
  }
  revising.value = false
  const origin = a.step
  running.value = true
  paused = false
  progress.value = '正在核对原文'
  error.value = ''
  try {
    await nextTick()
    let autoAI = manual ? undefined : { results: [] },
      summary
    if (auto) {
      a.config.mode = '全量'
      a.task = null
    }
    if (!manual && online.value && plan.value.length) {
      const state = modelState('online')
      const config = state.ai.config
      const service = await api('config')
      if (!service.online) throw Error('未配置在线服务，请切换本机模型或基础规则')
      if (!service.configured && service.online === 'https://api.deepseek.com')
        throw Error('未配置 DEEPSEEK_API_KEY，请配置后重启服务，或切换本机模型或基础规则')
      if (stopped()) return
      if (
        !confirm(
          '本次将向 ' +
            service.online +
            '（' +
            config.model +
            '）发送 ' +
            plan.value.length +
            ' 条招标原文和每条最多 10 个投标候选片段，可能包含敏感信息。' +
            '每条最多请求 ' +
            (1 + Number(config.retries)) +
            ' 次，可能产生费用。是否授权本次核验？'
        )
      )
        return
      config.authorize = true
      progress.value = '正在检索投标证据'
      autoAI = await verifyOnline(state, plan.value, reportProgress, stopped)
      if (stopped()) return
      summary =
        autoAI.job.mode +
        ' 已核验 ' +
        autoAI.results.length +
        ' 条，引用已对照原文。' +
        (autoAI.failed ? autoAI.failed + ' 条在线核验失败，请人工核实。' : '')
    } else if (!manual && online.value) {
      summary = '没有可直接引用的在线条款，本次仅执行本地规则。'
    }
    if (!auto && !manual && chosen.value.length) {
      progress.value = '正在核验已选要求'
      try {
        autoAI = await verifyDrafts(modelState('local'), chosen.value, reportProgress, stopped)
        summary =
          '本机 AI 已核验 ' +
          autoAI.results.length +
          ' 项，需人工复核' +
          (autoAI.failed ? '，另有 ' + autoAI.failed + ' 项未完成' : '')
      } catch (e) {
        summary = '本机 AI 未完成，仅展示基础质检结果。' + e.message
      }
      if (stopped()) return
      if (!selected.value.length && !autoAI.results.length)
        throw Error('所选 AI 要求未能核验，请重试或勾选基础检查项')
    }
    if (auto && a.checkMode === 'local') {
      const { tender, bid } = split(a.docs)
      if (!tender.length || !bid.length) throw Error('请上传可读取的招标文件和投标文件')
      progress.value = '正在启动本机 AI'
      try {
        autoAI = await automate(
          modelState('local'),
          (t) => (progress.value = t),
          () => paused || disposed
        )
        summary =
          '本机 AI 已核验 ' +
          autoAI.results.length +
          ' 项，需人工复核' +
          (autoAI.failed ? '，另有 ' + autoAI.failed + ' 项未完成' : '')
      } catch (e) {
        autoAI = { results: [] }
        summary = '本机 AI 未完成，仅展示基础质检结果。' + e.message
      }
      if (paused || disposed) return
    }
    const result = await execute(
      a,
      { engine, scorer, autoAI, rules: !manual ? checkRules.value : a.rules },
      async (n, t) => {
        progress.value = '已检查 ' + n + ' / ' + t
        await props.save()
      },
      () => paused || disposed
    )
    if (!result || disposed) return
    if (summary) result.aiSummary = summary
    timer.value?.stop()
    result.phase3.time = measure(a.runs.length + 1)
    a.runs.push(result)
    index.value = a.runs.length - 1
    a.dirty = false
    p.quickAudit = false
    if (a.step === origin) step(3)
    await props.save()
  } catch (e) {
    error.value = e.message
  } finally {
    running.value = false
    progress.value = ''
  }
}
const breakdown = computed(() => {
  const groups = {}
  for (const x of run.value?.items || [])
    if (pending(x)) groups[x.status] = (groups[x.status] || 0) + 1
  return groups
})
const focus = computed(() => (run.value ? focusRows(run.value) : []))
const report = computed(() => tables(p, run.value))
async function download(type) {
  try {
    if (type === 'pdf') {
      printing.value = true
      await nextTick()
      printer.value.print()
      return
    }
    const rows =
      type === 'score' ? scoreSheets(run.value, p.name, 'V' + (index.value + 1)) : report.value
    const blob =
      type === 'word'
        ? (await import('../files.js')).word({ ...p, tables: rows }, 'v2')
        : excel(rows)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download =
      p.name +
      '-V' +
      (index.value + 1) +
      (type === 'score' ? '-得分明细' : '-质检报告') +
      (type === 'word' ? '.docx' : '.xlsx')
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } catch (e) {
    error.value = e.message
  } finally {
    printing.value = false
  }
}
const editor = ref(),
  timer = ref()
a.timeEvents ??= []
a.trials ??= {}
const version = computed(() =>
  a.step >= 3 && run.value && !a.dirty && !running.value ? a.runs.length : a.runs.length + 1
)
const measure = (v) =>
  timeSummary(a.timeEvents, { projectId: p.id, version: v, demo: p.demo }, a.trials[v])
function refreshTiming(v) {
  const previous = a.runs[v - 1]
  if (previous?.phase3) previous.phase3.time = measure(v)
}
function record(event) {
  a.timeEvents.push(event)
  refreshTiming(event.version)
}
function restoreDoc(item) {
  if (!confirm('用此快照恢复招投标材料？将保留当前稿和已有报告。')) return
  changeDocs(p, JSON.parse(JSON.stringify(item.docs)), '恢复材料前')
  props.save()
}
function recheck() {
  step(sourceRows.value.length ? 2 : 0)
  props.save()
}
function preview(row, historical = false) {
  if (!row) return
  const d = a.docs.find(
    (d) => d.name === row.file && d.kind === row.kind && d.rows.some((l) => sameRow(l, row))
  )
  const pos = d?.rows.findIndex((l) => sameRow(l, row))
  excerpt.value = {
    row,
    original:
      !historical && d && !past.value && !a.dirty && row.page && inputPanel.value?.canShow(d)
        ? d
        : null,
    lines:
      historical || !d || (a.step >= 3 && (past.value || a.dirty))
        ? row.originals || [row]
        : d.rows.slice(Math.max(0, pos - 4), pos + 5),
  }
  dialog.value.showModal()
}
function showOriginal() {
  dialog.value.close()
  inputPanel.value.show(excerpt.value.original, excerpt.value.row.page)
}
function select(i) {
  index.value = i
  step(5)
}
</script>
<template>
  <div class="v2">
    <div class="panel bar stepper" role="navigation" aria-label="质检步骤">
      <button
        v-for="(name, i) in steps"
        :key="name"
        :data-guide="i === 5 ? 'report' : null"
        :aria-current="a.step === i ? 'step' : undefined"
        :class="{ primary: a.step === i }"
        @click="step(i)"
      >
        {{ i + 1 }}　{{ name }}
      </button>
    </div>
    <div v-if="!browsing" class="bar notice">
      <span
        >{{ p.demo ? '示例项目' : '本地项目' }} ·
        {{ engine ? '规则引擎' : '原版六类检查 · V2 引擎待接入，暂不执行重点配置' }} ·
        {{ scorer ? '原文评分' : '模拟评分待接入' }}</span
      ><span v-if="a.dirty && run">材料或范围已变更，上版报告仅供参考</span>
    </div>
    <div v-if="p.demo && a.demo29 && !browsing" class="bar panel">
      <b>云海合成标书 · 第 {{ a.demo29.version }} 稿</b>
      <span>用同一套招标要求对照三稿。切换稿件将重置当前示例配置。</span>
      <button
        :disabled="
          busy ||
          locked ||
          (a.dirty && !!a.runs.length) ||
          !!a.task ||
          a.runs.length <= (a.demo29.previousRuns || 0) ||
          a.demo29.version === 3
        "
        @click="emit('advance')"
      >
        载入下一稿
      </button>
    </div>
    <details v-if="!past && !browsing" class="panel">
      <summary>业务工时 · V{{ version }}　手动开始，各环节独立计时</summary>
      <TimePanel
        ref="timer"
        :key="version"
        :project-id="p.id"
        :version="version"
        :demo="p.demo"
        :events="a.timeEvents"
        :stage="
          ['材料整理', '规则确认', '规则确认', '人工核验', '人工核验', '报告', '整改复核'][a.step]
        "
        :trial="a.trials[version]"
        @event="record"
        @trial="
          ($event) => {
            a.trials[version] = $event
            refreshTiming(version)
          }
        "
      />
    </details>
    <BidEditor ref="editor" :project="p" @recheck="recheck" />
    <div v-if="error" role="alert" class="panel danger">{{ error }}</div>
    <div v-if="running || inputPanel?.busy" class="bar panel">
      <span role="status">{{ progress || '正在读取文件 · ' + inputPanel.busy }}</span>
      <button v-if="running && engine" @click="paused = true">
        {{ reading ? '停止提取' : '暂停' }}
      </button>
    </div>
    <AuditPreview
      v-if="browsing"
      :step="a.step"
      :has-tender="!!sourceRows.length"
      :has-bid="!!materials.bid.length"
      @navigate="step"
      @preview="preview($event, true)"
    />
    <div v-if="a.step === 2 && !ready" class="bar panel">
      <span>可以先设置质检范围，补齐招标文件和投标材料后再开始质检。</span>
      <button @click="step(0)">去上传文件</button>
    </div>
    <fieldset :disabled="busy">
      <div v-if="a.step === 0 && revising" class="panel">
        选中原投标文件并替换，替换后请确认范围再复核。<button @click="revising = false">
          改为手动复核
        </button>
      </div>
      <Input
        ref="inputPanel"
        v-show="a.step === 0"
        :disabled="['running', 'queued', 'paused'].includes(a.ai.job?.state)"
        :docs="a.docs"
        @update:docs="update"
        @preview="preview"
      />
      <div v-if="a.step <= 2" class="bar panel">
        <label
          >质检方式
          <select v-model="a.checkMode" :disabled="locked || staticDemo">
            <option value="online">在线 API</option>
            <option value="local">本机模型</option>
            <option value="rules">仅基础规则</option>
          </select>
        </label>
        <label v-if="a.checkMode !== 'rules'"
          >模型
          <input v-model.trim="a.checkModels[a.checkMode]" :disabled="locked" />
        </label>
        <small v-if="online"
          >已选
          {{
            plan.length
          }}
          条原文可在线核验，发送前将列明服务地址并请求本次授权。自定义和手动追加的内置规则在本机执行。</small
        >
        <small v-else-if="a.checkMode === 'local'"
          >使用本机兼容接口，常规流程可在提取步骤补充 AI 检查项。</small
        >
        <small v-else-if="staticDemo">静态演示在浏览器中执行规则检查。使用 AI 需启动配套后端。</small>
        <small v-else>仅在浏览器执行规则检查。</small>
      </div>
      <div v-if="a.step === 0" class="bar panel">
        <button @click="emit('compose')">从需求编制方案</button>
        <button v-if="p.quickAudit && sourceRows.length" :disabled="locked" @click="step(1)">
          先查看招标依据
        </button>
        <button v-if="ready" :disabled="locked" @click="editor.open()">修订投标正文</button>
        <details v-if="a.archive?.length">
          <summary>材料快照 · {{ a.archive.length }} 版</summary>
          <div v-for="item in [...a.archive].reverse()" class="bar">
            {{ new Date(item.at).toLocaleString() }} · {{ item.reason }} · {{ item.docs.length }} 份
            <button :disabled="locked" @click="restoreDoc(item)">恢复材料</button>
          </div>
        </details>
      </div>
      <KeepAlive :key="tenderRevision">
        <Standards
          v-if="a.step === 1 && sourceRows.length"
          :rows="sourceRows"
          :config="a.config"
          @preview="preview"
        />
      </KeepAlive>
      <section v-if="a.step === 1 && sourceRows.length && a.checkMode === 'local'" class="panel">
        <h3>本机 AI 补充提取</h3>
        <p>基础规则已解析，可直接继续。使用本机接口前请启动千问服务，提取时只提交招标侧材料。</p>

        <p v-if="a.interpretation?.warning" class="danger">{{ a.interpretation.warning }}</p>
        <p v-if="a.interpretation?.failed">
          另有 {{ a.interpretation.failed }} 段未提取成功，请核对下方原文。
        </p>
        <template v-if="a.interpretation?.drafts.length"
          ><p>可修正名称和检查条件，每行填写一项条件。下一步选择检查范围。</p>
          <DraftScope edit :drafts="a.interpretation.drafts"
        /></template>
        <button v-else-if="!running" :disabled="!sourceRows.length || locked" @click="interpret">
          启动本机 AI 提取
        </button>
      </section>
      <details v-if="a.step === 1 && ignored.length" class="panel">
        <summary>已跳过 {{ ignored.length }} 行页码或分隔符 · 查看原文</summary>
        <button v-for="r in ignored" @click="preview(r)">
          {{ r.file }} {{ r.loc }} {{ r.text }}
        </button>
      </details>
      <Coverage
        v-if="a.step === 1 && sourceRows.length"
        :entries="entries"
        :docs="a.docs"
        :incomplete="a.docs.some((d) => d.warnings.length || !d.rows.length)"
        :config="a.config"
        :rules="a.rules"
        @reparse="parse"
        @preview="preview"
      />
      <p v-if="a.step === 2 && entries.some((x) => x.status === '未识别')" class="danger">
        还有待确认的要求，请在“招标要求提取”中处理。
      </p>
      <section v-if="a.step === 2" class="panel">
        <div class="bar">
          <button
            v-for="(label, key) in { 全量: '全面检查', 专项: '按类别检查', 自定义: '自定义检查' }"
            :class="{ primary: a.config.mode === key }"
            :aria-pressed="a.config.mode === key"
            @click="a.config.mode = key"
          >
            {{ label }}
          </button>
          <select v-if="a.config.mode === '专项'" v-model="a.config.category" aria-label="专项类别">
            <option v-for="c in categories">{{ c }}</option>
          </select>
        </div>
        <p>
          {{
            a.config.mode === '全量'
              ? '检查各类已勾选的规则和 AI 补充项。'
              : a.config.mode === '专项'
                ? '只检查当前类别中勾选的规则。'
                : '只检查已启用的自定义规则，可在高级设置中添加。'
          }}
          数字表示已选项数 / 可选项数。
        </p>
        <ScopeCards :rules="checkRules" :config="a.config" />
      </section>
      <details
        v-show="a.step === 2"
        class="panel"
        :open="aiOpen"
        @toggle="!$event.target.open && (center = false)"
      >
        <summary>高级设置 · 规则中心、模板、自定义规则与 AI 配置</summary>
        <details v-show="a.step === 2" class="panel" :open="aiOpen">
          <summary>高级选项 · 手动提取与核验</summary>
          <Assistant
            v-if="a.step === 2 || a.ai.job"
            :state="a"
            :library="library"
            @run="startAI"
            @preview="preview"
          />
        </details>
        <button v-if="a.step === 2 && Rules" @click="center = !center">
          {{ center ? '返回设置' : '规则中心' }}
        </button>
        <KeepAlive :key="'rules-' + tenderRevision">
          <Rules
            v-if="a.step === 2 && Rules"
            v-model:request="ruleRequest"
            :rules="a.rules"
            :library="library"
            :templates="templates"
            :config="a.config"
            :center="center"
          />
        </KeepAlive>
      </details>
      <section v-if="a.step === 2 && !Rules" class="panel">
        规则中心待接入。原版检查使用既有规则，不执行自定义条款。
      </section>
      <details v-if="a.step === 2 && !center && available.length" class="panel">
        <summary>本机 AI 补充检查 · 已选 {{ chosen.length }} / {{ available.length }}</summary>
        <p v-if="a.config.mode !== '全量'">专项和自定义模式仅执行相应的规则，不附加 AI 检查。</p>
        <template v-else
          ><p>取消原文对应的基础检查或排除该要求时，同一来源的 AI 检查也会跳过。</p>
          <DraftScope v-if="available.length" :drafts="available" />
          <p v-else>当前无可选 AI 检查项。</p></template
        >
      </details>
      <div v-if="a.step <= 2" data-guide="run" class="bar panel">
        <button v-if="a.step > 0" @click="step(a.step - 1)">上一步</button>
        <template v-if="a.step === 0 && p.quickAudit"
          ><button class="primary" :disabled="!ready || locked" @click="start(true)">
            一键全量质检</button
          ><small>按所选质检方式检查全部适用项</small
          ><button @click="p.quickAudit = false">切换到常规流程</button></template
        >
        <button v-else-if="a.step < 2" class="primary" @click="step(a.step + 1)">
          下一步 · {{ steps[a.step + 1] }}
        </button>
        <template v-else-if="!center"
          ><strong
            >已选 {{ selected.length }} 项规则 · {{ online ? plan.length : chosen.length }} 项 AI
            检查</strong
          >
          <button
            class="primary"
            :disabled="locked || !ready || (!selected.length && !chosen.length)"
            @click="start()"
          >
            {{ a.task ? '确认范围并继续质检' : '开始智能质检' }}
          </button></template
        >
        <template v-if="sourceRows.length && !ready && a.step > 0">
          <button @click="emit('compose')">用招标要求编制方案</button>
          <button @click="step(0)">补传投标文件后核验</button>
        </template>
        <Hint
          :term="
            a.step === 0 && p.quickAudit ? '一键全量质检' : a.step < 2 ? '下一步' : '开始智能质检'
          "
        />
      </div>
    </fieldset>
    <template v-if="a.step >= 3 && a.step < 6 && run">
      <div class="bar panel">
        <button v-if="!past && !a.dirty && !locked && !busy" @click="editor.open()">
          修订投标正文
        </button>
        <select v-model="index">
          <option v-for="(v, i) in a.runs" :value="i">
            V{{ i + 1 }} · {{ new Date(v.date).toLocaleString() }}
          </option>
        </select>
        <b>待处理 {{ run.items.filter(pending).length }} 条检查结果</b>
        <span v-if="past">历史快照 · 只读</span>
        <span v-else-if="a.dirty">依据已变动 · 请重新检查</span>
        <template v-if="a.step === 5"
          ><button @click="download('word')">Word</button
          ><button @click="download('excel')">Excel</button
          ><button @click="download('pdf')">打印 / PDF</button></template
        >
      </div>
      <div class="bar panel" v-if="a.step === 5">
        <b>待处理构成</b>
        <span v-for="(n, s) in breakdown" class="badge" :class="s">{{ s }} {{ n }}</span>
        <small>按检查结果统计，可能多条指向同一处原文。</small>
      </div>
      <Coverage
        v-if="a.step === 5 && run.coverage"
        :entries="run.coverage"
        :snapshot="run.phase3?.coverage"
        :incomplete="run.files.some((f) => f.warnings.length)"
        readonly
        @preview="preview"
      />
      <Grading
        v-if="a.step === 4"
        :key="index"
        :run="run"
        :stale="a.dirty"
        :readonly="past || a.dirty || busy"
        @export="download('score')"
        @preview="preview"
      />
      <template v-else>
        <section v-if="a.step === 5" class="panel">
          <h3>覆盖范围 · {{ run.files.length }} 份文件</h3>
          <div v-for="f in run.files">
            {{ f.kind }} · {{ f.name }} · {{ f.count }} 行
            <span class="danger">{{ f.warnings.join('；') }}</span>
          </div>
          <h3>重点审查 · {{ focus.length }} 条</h3>
          <div class="bar">
            <span v-for="s in ['通过', '异常', '待确认', '未完成']" class="badge"
              >{{ s }} {{ focus.filter((x) => x.status === s).length }}</span
            >
          </div>
          <details v-for="g in focus">
            <summary>{{ g.status }} · {{ g.rule.name }}</summary>
            <div v-for="i in g.items">
              {{ i.status }} · {{ i.reason }}
              <button v-for="r in i.evidence" @click="preview(r)">{{ r.file }} {{ r.loc }}</button>
            </div>
          </details>
        </section>
        <p class="panel" v-if="run.aiSummary">{{ run.aiSummary }}</p>
        <Evidence
          v-if="run.items.length"
          :key="index"
          :items="run.items"
          :library="library"
          :readonly="past || a.dirty || locked || busy"
          @edit="editor.open($event)"
          @preview="preview"
        />
        <section v-else class="panel">未返回问题，不能据此认定全部符合。</section>
        <details class="panel" v-if="a.step === 3 && run.coverage?.length">
          <summary>全部招投标逐条对照 · 含未检查要求</summary>
          <Compare
            v-if="a.step === 3 && run.coverage?.length"
            :key="index"
            :run="run"
            @preview="preview"
          />
        </details>
      </template>
      <PrintReport
        v-if="printing"
        ref="printer"
        :tables="report"
        :title="p.name + ' · V' + (index + 1) + (p.demo ? ' · 示例' : '')"
      />
    </template>
    <Recheck
      v-if="a.step === 6 && run"
      :readonly="busy || locked"
      :runs="a.runs"
      :index="index"
      @select="select"
      @preview="preview"
      @revise="
        () => {
          revising = true
          step(0)
        }
      "
    />
    <dialog ref="dialog">
      <button @click="dialog.close()">关闭</button
      ><template v-if="excerpt"
        ><h3>{{ excerpt.row.file }} · {{ excerpt.row.loc }}</h3>
        <p>
          {{ excerpt.row.chapter }} {{ excerpt.row.page ? '第 ' + excerpt.row.page + ' 页' : '' }}
          {{ excerpt.row.scan ? 'OCR 识别' : '' }}
        </p>
        <button v-if="excerpt.original" @click="showOriginal">查看 PDF 原页</button>
        <p v-for="l in excerpt.lines" :class="{ hit: l.loc === excerpt.row.loc }">
          <small>{{ l.loc }}　</small>{{ l.text }}
        </p></template
      >
    </dialog>
  </div>
</template>
