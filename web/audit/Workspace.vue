<script setup>
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue'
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
const library = p.demo ? props.db.demoLibrary : props.db.library,
  templates = p.demo ? props.db.demoTemplates : props.db.templates
const steps = ['文件上传', '招标解析', '重点审查', '智能质检', '模拟评标', '质检报告', '整改复核']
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
  [() => a.rules, () => a.config],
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
  a.docs = docs
  const now = docs.filter((d) => d.kind === '招标文件').map((d) => d.id)
  if (JSON.stringify(previous) !== JSON.stringify(now) || !a.rules.length) parse()
  if (replacement && revising.value) {
    revising.value = false
    nextTick(start)
  }
}
function parse() {
  const { tender } = split(a.docs)
  const keep = a.rules.filter((r) => r.origin !== '招标')
  const extracted = (parser?.extract(tender) || []).map((r) => {
    const old = a.rules.find(
      (x) =>
        x.origin === '招标' &&
        x.source?.file === r.source?.file &&
        x.source?.loc === r.source?.loc &&
        x.source?.text === r.source?.text
    )
    return old && r.conflict === old.conflict ? { ...old, source: r.source, sources: r.sources } : r
  })
  a.rules = [...extracted, ...(keep.length ? keep : parser?.builtins() || [])]
}
if (!a.rules.length && parser) parse()
function step(n) {
  a.step = n
  error.value = ''
  window.scrollTo(0, 0)
}
async function start() {
  if (running.value) return
  revising.value = false
  running.value = true
  paused = false
  progress.value = '正在核对原文'
  error.value = ''
  try {
    await nextTick()
    const result = await execute(
      a,
      { engine, scorer },
      async (n, t) => {
        progress.value = '已检查 ' + n + ' / ' + t
        await props.save()
      },
      () => paused || disposed
    )
    if (!result || disposed) return
    a.runs.push(result)
    index.value = a.runs.length - 1
    a.dirty = false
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
function preview(row) {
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
    lines:
      !d || (a.step >= 3 && (past.value || a.dirty))
        ? [row]
        : d.rows.slice(Math.max(0, pos - 4), pos + 5),
  }
  dialog.value.showModal()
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
        :disabled="running"
        :class="{ primary: a.step === i }"
        @click="step(i)"
      >
        {{ i + 1 }}　{{ name }}
      </button>
    </div>
    <div class="bar notice">
      <span
        >{{ p.demo ? '示例项目' : '本地项目' }} ·
        {{ engine ? 'V2 规则引擎' : '原版六类检查 · V2 引擎待接入，暂不执行重点配置' }} ·
        {{ scorer ? '原文评分' : '模拟评分待接入' }}</span
      ><span v-if="a.dirty && run">配置已更改，当前展示上次报告</span>
    </div>
    <div v-if="error" role="alert" class="panel danger">{{ error }}</div>
    <fieldset :disabled="running">
      <div v-if="a.step === 0 && revising" class="panel">
        选中原投标文件并替换，保存后将自动复核。<button @click="revising = false">
          改为手动复核
        </button>
      </div>
      <Input v-show="a.step === 0" :docs="a.docs" @update:docs="update" @preview="preview" />
      <section v-if="a.step === 1" class="panel">
        <div class="bar">
          <h3>招标原文与审查依据</h3>
          <button v-if="parser" @click="parse">重新提取</button>
        </div>
        <p v-if="parser">
          {{ a.rules.filter((r) => r.origin === '招标').length }} 条招标规则 ·
          请在重点审查中核对、编辑并确认澄清差异。
        </p>
        <p v-if="!parser" class="muted">当前为提取正文。项目规则编辑将在解析模块合入后开放。</p>
        <div class="scroll">
          <table>
            <tbody>
              <tr v-for="r in split(a.docs).tender">
                <td>{{ r.file }} · {{ r.loc }}</td>
                <td>{{ r.text }}</td>
                <td><button @click="preview(r)">定位</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!split(a.docs).tender.length">请先上传招标文件</p>
      </section>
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
      <div v-if="a.step <= 3" class="bar panel">
        <button v-if="a.step > 0" @click="step(a.step - 1)">上一步</button>
        <button v-if="a.step < 2" @click="step(a.step + 1)">
          下一步 · {{ steps[a.step + 1] }}
        </button>
        <button class="primary" @click="start">
          {{ a.task ? '继续检查' : run ? '重新质检并复核' : engine ? '开始质检' : '运行原版质检' }}
        </button>
        <span>{{ progress }}</span>
      </div>
    </fieldset>
    <button v-if="running && engine" @click="paused = true">暂停</button>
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
        <Evidence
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
      尚无质检记录，请先导入材料并运行质检。
    </section>
    <Recheck
      v-if="a.step === 6"
      :runs="a.runs"
      :index="index"
      @select="select"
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
        <p v-for="l in excerpt.lines" :class="{ hit: l.loc === excerpt.row.loc }">
          {{ l.text }}
        </p></template
      >
    </dialog>
  </div>
</template>
