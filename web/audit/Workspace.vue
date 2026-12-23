<script setup>
import Hint from '../Hint.vue'
import Compare from './Compare.vue'
import { clean } from './clean.js'
import DraftScope from './DraftScope.vue'
import { blocks } from './ai.js'
import { automate, extractDrafts, verifyDrafts } from './automatic.js'
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue'
import Assistant from './Assistant.vue'
import { initialAI, invalidate } from './ai.js'
import Coverage from './Coverage.vue'
import { matrix, projectRules, applicableRules } from './coverage.js'
import BasicInput from './BasicInput.vue'
import Evidence from './Evidence.vue'
import Grading from './Grading.vue'
import Recheck from './Recheck.vue'
import PrintReport from './PrintReport.vue'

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
const emit = defineEmits(['changed'])
const p = props.project
p.audit2 ??= init(p)
const a = p.audit2
a.ai ??= initialAI()
const library = p.demo ? props.db.demoLibrary : props.db.library,
  templates = p.demo ? props.db.demoTemplates : props.db.templates
import { steps } from '../help.js'
const index = ref(a.selected ?? a.runs.length - 1),
  run = computed(() => a.runs[index.value]),
  past = computed(() => index.value !== a.runs.length - 1)
const revising = ref(false)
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
  [() => a.rules, () => a.config, () => a.interpretation],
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
  const previous = a.docs.filter((d) => d.kind === '招标文件').map((d) => d.id)
  a.task = null
  a.dirty = true
  invalidate(a.ai, a.docs, docs)
  a.docs = docs
  const now = docs.filter((d) => d.kind === '招标文件').map((d) => d.id)
  if (JSON.stringify(previous) !== JSON.stringify(now)) a.interpretation = null
  if (JSON.stringify(previous) !== JSON.stringify(now) || !a.rules.length) parse()
  else {
    const { tender, bid } = split(docs)
    a.rules = applicableRules(tender, a.rules, bid)
  }
  if (replacement && revising.value) {
    revising.value = false
    step(a.interpretation ? 2 : 1)
  }
}
function parse() {
  const { tender, bid } = split(a.docs)
  a.rules = projectRules(tender, a.rules, bid)
  a.coverageVersion = 2
}
if ((!a.rules.length || a.coverageVersion !== 2) && parser) parse()
const entries = computed(() => matrix(split(a.docs).tender, a.rules, a.config))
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
const ready = computed(() => {
  const { tender, bid } = split(a.docs)
  return !!(tender.length && bid.length)
})
const locked = computed(() => ['running', 'queued', 'paused'].includes(a.ai.job?.state))
const selected = computed(() => engine?.select(a.rules, a.config) || [])
const localState = () => ({ ...a, config: { ...a.config, mode: '全量' }, ai: initialAI() })
const reportProgress = (t) => (progress.value = t)
const stopped = () => paused || disposed
const available = computed(() => {
  if (a.config.mode !== '全量') return []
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
  if (running.value || !ready.value) return
  running.value = true
  paused = false
  error.value = ''
  progress.value = '正在解读招标要求'
  try {
    const result = await extractDrafts(localState(), reportProgress, stopped)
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
  if (n > 0 && n <= 2 && !ready.value) {
    error.value = '请先上传可读取的招标文件和投标文件'
    a.step = 0
    return
  }
  if (n === 2 && !a.interpretation) n = 1
  if (n >= 3 && !run.value) return
  if (n === 1) p.quickAudit = false
  a.step = n
  error.value = ''
  window.scrollTo(0, 0)
  if (n === 1 && !a.interpretation) interpret()
}
if (!a.interpretation && ready.value && [1, 2].includes(a.step) && !locked.value) {
  a.step = 1
  nextTick(() => {
    if (!disposed) interpret()
  })
}
async function start(auto = false, manual = false) {
  if (
    running.value ||
    locked.value ||
    (!auto && a.step !== 2) ||
    (auto && (!p.quickAudit || a.step !== 0))
  )
    return
  if (!auto && !manual && chosen.value.some(invalid)) {
    error.value = '请返回招标要求解读，补全检查项名称和条件'
    return
  }
  revising.value = false
  running.value = true
  paused = false
  progress.value = '正在核对原文'
  error.value = ''
  try {
    await nextTick()
    let autoAI = manual ? undefined : { results: [] },
      summary
    if (!auto && !manual && chosen.value.length) {
      progress.value = '正在核验已选要求'
      try {
        autoAI = await verifyDrafts(localState(), chosen.value, reportProgress, stopped)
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
    if (auto) {
      const { tender, bid } = split(a.docs)
      if (!tender.length || !bid.length) throw Error('请上传可读取的招标文件和投标文件')
      a.config.mode = '全量'
      a.task = null
      progress.value = '正在启动本机 AI'
      try {
        autoAI = await automate(
          { ...a, ai: initialAI() },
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
      { engine, scorer, autoAI },
      async (n, t) => {
        progress.value = '已检查 ' + n + ' / ' + t
        await props.save()
      },
      () => paused || disposed
    )
    if (!result || disposed) return
    if (summary) result.aiSummary = summary
    a.runs.push(result)
    index.value = a.runs.length - 1
    a.dirty = false
    p.quickAudit = false
    step(3)
    await props.save()
  } catch (e) {
    error.value = e.message
  } finally {
    running.value = false
    progress.value = ''
  }
}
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
    const rows = type === 'score' ? report.value.filter((t) => t.name === '模拟评标') : report.value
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
      (type === 'score' ? '-模拟评标' : '-质检报告') +
      (type === 'word' ? '.docx' : '.xlsx')
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } catch (e) {
    error.value = e.message
  } finally {
    printing.value = false
  }
}
const inputPanel = ref()
function preview(row, historical = false) {
  if (!row) return
  const d = a.docs.find(
    (d) =>
      d.name === row.file &&
      d.kind === row.kind &&
      d.rows.some((l) => l.text === row.text && l.loc === row.loc)
  )
  const pos = d?.rows.findIndex((l) => l.loc === row.loc && l.text === row.text)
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
    <div class="panel bar stepper">
      <button
        v-for="(name, i) in steps"
        :data-guide="i === 5 ? 'report' : null"
        :disabled="
          running ||
          !!inputPanel?.busy ||
          (i >= 3 && !run) ||
          (i === 2 && !a.interpretation) ||
          (i === 1 && !ready)
        "
        :class="{ primary: a.step === i }"
        @click="step(i)"
      >
        {{ i + 1 }}　{{ name }}
      </button>
    </div>
    <div class="bar notice">
      <span
        >{{ p.demo ? '示例项目' : '本地项目' }} ·
        {{ engine ? '规则引擎' : '原版六类检查 · V2 引擎待接入，暂不执行重点配置' }} ·
        {{ scorer ? '原文评分' : '模拟评分待接入' }}</span
      ><span v-if="a.dirty && run">配置已更改，当前展示上次报告</span>
    </div>
    <div v-if="error" role="alert" class="panel danger">{{ error }}</div>
    <fieldset :disabled="running || !!inputPanel?.busy">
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
      <section v-if="a.step === 1" class="panel">
        <h3>本机 AI 提取的招标要求</h3>

        <p v-if="a.interpretation?.warning" class="danger">{{ a.interpretation.warning }}</p>
        <p v-if="a.interpretation?.failed">
          另有 {{ a.interpretation.failed }} 段未提取成功，请核对下方原文。
        </p>
        <template v-if="a.interpretation?.drafts.length"
          ><p>可修正名称和检查条件，每行填写一项条件。下一步选择检查范围。</p>
          <DraftScope edit :drafts="a.interpretation.drafts"
        /></template>
        <button v-else-if="!running" :disabled="!ready || locked" @click="interpret">
          重试本机 AI 提取
        </button>
      </section>
      <details v-if="a.step === 1 && ignored.length" class="panel">
        <summary>已跳过 {{ ignored.length }} 行页码或分隔符 · 查看原文</summary>
        <button v-for="r in ignored" @click="preview(r)">
          {{ r.file }} {{ r.loc }} {{ r.text }}
        </button>
      </details>
      <Coverage
        v-if="a.step === 1"
        :entries="entries"
        :incomplete="a.docs.some((d) => d.warnings.length || !d.rows.length)"
        :config="a.config"
        :rules="a.rules"
        @reparse="parse"
        @preview="preview"
      />
      <p v-if="a.step === 2 && entries.some((x) => x.status === '未识别')" class="danger">
        还有待确认的要求，请在“招标要求解读”中处理。
      </p>
      <template v-if="a.step === 2">
        <button v-if="Rules" @click="center = !center">
          {{ center ? '返回设置' : '规则中心' }}
        </button>
        <Rules
          v-if="Rules"
          :rules="a.rules"
          :library="library"
          :templates="templates"
          :config="a.config"
          :center="center"
        />
        <section v-else class="panel">
          规则中心待接入。原版检查使用既有规则，不执行自定义条款。
        </section>
      </template>
      <section v-if="a.step === 2 && !center" class="panel">
        <h3>本机 AI 补充检查</h3>
        <p v-if="a.config.mode !== '全量'">专项和自定义模式仅执行相应的规则，不附加 AI 检查。</p>
        <template v-else
          ><p>取消原文对应的基础检查或排除该要求时，同一来源的 AI 检查也会跳过。</p>
          <DraftScope v-if="available.length" :drafts="available" />
          <p v-else>当前无可选 AI 检查项。</p></template
        >
      </section>
      <div v-if="a.step <= 2" data-guide="run" class="bar panel">
        <button v-if="a.step > 0" @click="step(a.step - 1)">上一步</button>
        <template v-if="a.step === 0 && p.quickAudit"
          ><button class="primary" :disabled="!ready || locked" @click="start(true)">
            一键全量质检</button
          ><small>自动解读并检查全部适用项</small
          ><button @click="p.quickAudit = false">切换到常规流程</button></template
        >
        <button
          v-else-if="a.step < 2"
          class="primary"
          :disabled="!ready || locked || (a.step === 1 && !a.interpretation)"
          @click="step(a.step + 1)"
        >
          下一步 · {{ steps[a.step + 1] }}
        </button>
        <template v-else-if="!center"
          ><strong>已选 {{ selected.length }} 项规则 · {{ chosen.length }} 项 AI 检查</strong>
          <button
            class="primary"
            :disabled="locked || !ready || (!selected.length && !chosen.length)"
            @click="start()"
          >
            {{ a.task ? '确认范围并继续质检' : '确认范围并开始质检' }}
          </button></template
        >
        <Hint :term="a.step === 0 && p.quickAudit ? '一键全量质检' : a.step < 2 ? '下一步' : '确认范围并开始质检'" />
        <span role="status">{{ progress }}</span>
      </div>
    </fieldset>
    <button v-if="running && engine" @click="paused = true">
      {{ a.step === 1 ? '停止提取' : '暂停' }}
    </button>
    <template v-if="a.step >= 3 && a.step < 6 && run">
      <div class="bar panel">
        <select v-model="index">
          <option v-for="(v, i) in a.runs" :value="i">
            V{{ i + 1 }} · {{ new Date(v.date).toLocaleString() }}
          </option>
        </select>
        <b>{{ run.engine }} · 待处理 {{ run.items.filter(pending).length }} 项</b>
        <span v-if="past">历史快照 · 只读</span>
        <button @click="download('word')">Word</button
        ><button @click="download('excel')">Excel</button
        ><button @click="download('pdf')">打印 / PDF</button>
      </div>
      <Coverage
        v-if="a.step === 5 && run.coverage"
        :entries="run.coverage"
        :incomplete="run.files.some((f) => f.warnings.length)"
        readonly
        @preview="preview"
      />
      <Grading
        v-if="a.step === 4"
        :key="index"
        :run="run"
        :readonly="past"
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
        <Compare
          v-if="a.step === 3 && run.coverage?.length"
          :key="index"
          :run="run"
          @preview="preview"
        /><Evidence
          v-if="run.items.length"
          :key="index"
          :items="run.items"
          :library="library"
          :readonly="past"
          @preview="preview"
        />
        <section v-else class="panel">未返回问题，不能据此认定全部符合。</section>
      </template>
      <PrintReport
        v-if="printing"
        ref="printer"
        :tables="report"
        :title="p.name + ' · V' + (index + 1) + (p.demo ? ' · 示例' : '')"
      />
    </template>
    <section v-if="a.step >= 3 && a.step < 6 && !run" class="panel">
      尚无质检记录。<button @click="step(0)">返回文件上传</button>
    </section>
    <Recheck
      v-if="a.step === 6"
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
