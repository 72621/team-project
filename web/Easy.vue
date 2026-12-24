<script setup>
import { computed, ref } from 'vue'
import {
  ShieldCheck,
  ArrowRight,
  ArrowLeft,
  Check,
  LockKeyhole,
  Upload,
  FileText,
  X,
  ChevronRight,
  Files,
  Download,
  LayoutGrid,
  LoaderCircle,
  BookOpenCheck,
  ClipboardCheck,
} from 'lucide-vue-next'
import { decode, accept, replaceDocs } from './audit/input.js'
import { changeDocs } from './proposal/flow.js'
import { api } from './browser.js'
import { init, execute, clone, split } from './audit/run.js'
import * as engine from './audit/engine.js'
import * as scorer from './audit/score.js'
import { tables } from './audit/tables.js'
import { excel } from './audit/excel.js'
import { scoreSummary, scoreSheets } from './audit/scoreSummary.js'
import { pending } from './audit/metrics.js'
import ScopeCards from './audit/ScopeCards.vue'
import EasyFindings from './audit/EasyFindings.vue'
const props = defineProps({ record: Function, saved: String })
defineEmits(['professional'])
const stage = ref(0),
  docs = ref([]),
  sample = ref(false),
  progress = ref(''),
  error = ref(''),
  project = ref(null),
  hover = ref('')
const labels = ['上传标书', '确认范围', '查看结果']
const sides = [
  ['招标文件', '招标方发来的要求和补充说明'],
  ['投标文件', '你准备提交的标书和证明材料'],
]
const byKind = (k) => docs.value.filter((d) => d.kind === k)
const need = computed(() => sides.find(([k]) => !byKind(k).some((d) => d.rows.length))?.[0])
const audit = computed(() => project.value?.audit2)
const selected = computed(() =>
  audit.value ? engine.select(audit.value.rules, audit.value.config) : []
)
const run = computed(() => audit.value?.runs.at(-1))
const summary = computed(() => run.value && scoreSummary(run.value))
const unresolved = computed(() => run.value?.items.filter(pending).length)
const move = (n) => {
  stage.value = n
  error.value = ''
  window.scrollTo(0, 0)
}
function reset() {
  docs.value = []
  sample.value = false
  project.value = null
  move(0)
}
async function upload(files, kind) {
  hover.value = ''
  if (!files.length || progress.value) return
  error.value = ''
  const failures = []
  for (const f of Array.from(files)) {
    try {
      if (byKind(kind).some((d) => d.name === f.name))
        throw Error('已添加同名文件。如需替换，请先移除旧文件。')
      progress.value = '正在读取 ' + f.name
      const d = await decode(
        f,
        kind,
        (n) => (progress.value = '正在读取 ' + f.name + ' · ' + Math.round(n * 100) + '%')
      )
      if (!d.rows.length) throw Error('未读到正文，请换用文字版文件，或在专业版开启扫描件识别。')
      docs.value = replaceDocs(docs.value, [d])
    } catch (e) {
      failures.push(f.name + ' · ' + e.message)
    }
  }
  error.value = failures.join(' / ')
  progress.value = ''
}
function removeDoc(id){docs.value=docs.value.filter(x=>x.id!==id);error.value=''}
function pick(e, k) {
  const files = Array.from(e.target.files)
  e.target.value = ''
  upload(files, k)
}
async function demo() {
  if (progress.value || docs.value.length) return
  try {
    progress.value = '正在准备示例'
    const p = await api('example')
    docs.value = init(p).docs
    sample.value = true
    prepareScope()
  } catch (e) {
    error.value = e.message
  } finally {
    progress.value = ''
  }
}
function prepareScope() {
  if (need.value) return
  try {
    const p = {
      id: crypto.randomUUID(),
      name: sample.value
        ? '智慧校园 · 简易版示例'
        : byKind('招标文件')[0].name.replace(/\.[^.]+$/, ''),
      updated: Date.now(),
      industry: sample.value ? '教育' : '其他',
      context: '',
      tender: '',
      bid: '',
      versions: [],
      demo: sample.value,
    }
    changeDocs(p, docs.value)
    const rows = split(docs.value)
    p.tender = rows.tender.map((r) => r.text).join('\n')
    p.bid = rows.bid.map((r) => r.text).join('\n')
    project.value = p
    move(1)
  } catch (e) {
    error.value = e.message
  }
}
async function check() {
  if (progress.value || !selected.value.length) return
  progress.value = '正在对照两份标书'
  try {
    const a = audit.value
    const result = await execute(a, { engine, scorer }, async (n, t) => {
      progress.value = '已检查 ' + n + ' / ' + t + ' 项'
    })
    a.runs.push(result)
    a.dirty = false
    a.step = 3
    a.selected = 0
    move(2)
    if (!sample.value) await props.record(clone(project.value))
  } catch (e) {
    error.value = e.message
  } finally {
    progress.value = ''
  }
}
function download(score) {
  try {
    const name = project.value.name
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      excel(score ? scoreSheets(run.value, name, 'V1') : tables(project.value, run.value))
    )
    link.download = name + (score ? '-得分' : '-检查报告') + '.xlsx'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } catch (e) {
    error.value = e.message
  }
}
</script>
<template>
  <div class="easy">
    <div class="easy-top">
      <div class="easy-wide">
        <div class="easy-brand"><ShieldCheck />标智通 <span>简易版</span></div>
        <button
          :disabled="!!progress"
          @click="$emit('professional', stage === 2 ? project.id : null)"
        >
          <LayoutGrid />专业版<ChevronRight />
        </button>
      </div>
    </div>
    <div class="easy-body">
      <div class="trail" aria-label="当前进度">
        <div
          v-for="(l, i) in labels"
          :class="{ now: i === stage, done: i < stage }"
          :aria-current="stage === i ? 'step' : undefined"
        >
          <i
            ><Check v-if="i < stage" /><template v-else>{{ i + 1 }}</template></i
          >{{ l }}
        </div>
      </div>
      <template v-if="stage === 0">
        <h1>帮你检查投标文件</h1>
        <p class="intro">放入招标要求和你的标书，看看哪里没写全、哪里不符合要求。</p>
        <div class="pair">
          <section
            v-for="([kind, desc], i) in sides"
            :class="['slot', { green: i, over: hover === kind }]"
            @dragover.prevent="hover = kind"
            @dragleave.self="hover = ''"
            @drop.prevent="upload($event.dataTransfer.files, kind)"
          >
            <div class="doc-art" aria-hidden="true">
              <span />
              <div><i /><i /><i /></div>
              <component :is="i ? ClipboardCheck : BookOpenCheck" />
            </div>
            <h2>{{ kind }}</h2>
            <p>{{ desc }}</p>
            <label class="drop"
              ><input
                :aria-label="'上传' + kind"
                :accept="accept"
                type="file"
                multiple
                :disabled="!!progress || sample"
                @change="pick($event, kind)"
              />
              <span><Upload />{{ byKind(kind).length ? '继续添加' : '选择' + kind }}</span
              >或拖动文件到这里</label
            >
            <div v-for="d in byKind(kind)" :key="d.id" class="loaded">
              <FileText /><span
                >{{ d.name }}<small v-for="w in d.warnings">{{ w }}</small></span
              ><button
                :aria-label="'移除' + d.name"
                :disabled="!!progress"
                @click="removeDoc(d.id)"
              >
                <X />
              </button>
            </div>
          </section>
        </div>
        <p class="support">支持 PDF、DOCX、XLSX、TXT、PNG、JPG，可一次添加多个文件</p>
        <p class="alert" v-if="need && docs.length">还差一份{{ need }}</p>
        <button class="action" :disabled="!!need || !!progress" @click="prepareScope">
          下一步，确认检查范围 <ArrowRight />
        </button>
        <button v-if="!docs.length" class="demo-link" :disabled="!!progress" @click="demo">
          <Files />没有文件？用示例体验<ChevronRight />
        </button>
      </template>
      <template v-else-if="stage === 1">
        <h1>这次要检查什么？</h1>
        <p class="intro">
          {{ project.name }} · 已选 {{ selected.length }} 项。保留推荐选择即可，也可以展开调整。
        </p>
        <div class="box">
          <div v-for="[k] in sides" class="fileline">
            <Check />{{ k
            }}<strong>{{
              byKind(k)
                .map((d) => d.name)
                .join('、')
            }}</strong>
          </div>
        </div>
        <fieldset :disabled="!!progress">
          <ScopeCards :rules="audit.rules" :config="audit.config" />
        </fieldset>
        <p class="support">简易版使用本机规则检查。需补充检查条件或使用 AI 时，请切换到专业版。</p>
        <div class="buttons">
          <button :disabled="!!progress" @click="sample ? reset() : move(0)">
            <ArrowLeft />重新选文件</button
          ><button class="action" :disabled="!!progress || !selected.length" @click="check">
            开始检查 <ArrowRight />
          </button>
        </div>
      </template>
      <template v-else>
        <h1>{{ unresolved ? '有 ' + unresolved + ' 条结果需要核对' : '检查完成，请核对结果' }}</h1>
        <p class="intro">
          {{ project.name }} · {{ sample ? '模拟数据，仅供体验' : saved }} · {{ summary.label }}
          {{ summary.value ?? '待核定' }}{{ summary.value != null ? ' / ' + summary.max : '' }}
        </p>
        <p class="support">{{ summary.note }}</p>
        <div class="buttons">
          <button @click="reset">再查一份</button><button @click="download(true)">导出得分</button
          ><button class="action" @click="download(false)"><Download />下载检查报告</button>
        </div>
        <p class="alert" v-if="run.coverage?.some((x) => x.status === '未识别')">
          有要求未匹配到规则，请人工核对招标原文。
        </p>
        <EasyFindings :run="run" />
      </template>
      <p v-if="progress" role="status" class="support">{{ progress }}</p>
      <p v-if="error" role="alert" class="alert">{{ error }}</p>
      <div class="privacy"><LockKeyhole />文件在本机处理，检查结果仅供参考</div>
    </div>
  </div>
</template>
<style scoped src="./easy.css"></style>
