<script setup>
import Easy from './Easy.vue'
const staticDemo = import.meta.env.VITE_STATIC_DEMO === 'true'
const easy = ref(window.location.hash !== '#workbench')
function recordEasy(project) {
  db.value.projects.push(project)
  return save(false)
}
function returnEasy() {
  go(0)
  easy.value = true
}
function professional(id) {
  easy.value = false
  const project = db.value.projects.find((x) => x.id === id)
  if (project) open(project, 4)
  else go(0)
}

import Studio from './proposal/Studio.vue'
import { prepare, changeDocs, locked } from './proposal/flow.js'
import { cloudProject, nextDemo } from './audit/phase3/demo.js'
import Guide from './Guide.vue'
import HelpCenter from './HelpCenter.vue'
import { pages, steps } from './help.js'

import { init, documentOf } from './audit/run.js'
import Workspace from './audit/Workspace.vue'
import Dashboard from './audit/Dashboard.vue'
import { pending } from './audit/metrics.js'
import './audit/platform.css'
const semanticReady = __SEMANTIC_READY__
import { ref, computed, onMounted, nextTick } from 'vue'
import {
  Share2,
  LayoutDashboard,
  FolderKanban,
  BookOpen,
  History,
  CircleHelp,
  Plus,
  CirclePlay,
  Files,
  FileCheck2,
  ChevronRight,
  GraduationCap,
  Hospital,
  Building2,
  Landmark,
  Network,
  ArrowLeft,
  ArrowRight,
  Search,
  Upload,
  Download,
  Sparkles,
  ScanLine,
  Check,
  ChevronDown,
  Pencil,
  Trash2,
  X,
  ShieldCheck,
  BookMarked,
  TriangleAlert,
  FileText,
  RefreshCw,
  ClipboardCheck,
  Layers,
  LoaderCircle,
  LockKeyhole,
  RotateCcw,
  Clock3,
  FileSearch,
  Save,
  Cloud,
  FolderOpen,
} from 'lucide-vue-next'
const db = ref({ projects: [], kb: [] }),
  page = ref(0),
  p = ref(),
  tab = ref(0),
  modal = ref(''),
  busy = ref(''),
  toast = ref(''),
  error = ref(''),
  saved = ref(''),
  query = ref(''),
  filter = ref('全部'),
  form = ref({}),
  selected = ref(0),
  idx = ref(0),
  editing = ref(''),
  mode = ref(0),
  files = ref(),
  ai = ref(true)
const nav = [
  ['工作台', LayoutDashboard],
  ['项目管理', FolderKanban],
  ['企业知识库', BookOpen],
  ['质检记录', History],
]
const tabs = [
  ['项目资料', Files],
  ['辅助方案', Sparkles],
  ['原版报告', ScanLine],
  ['原版复核', History],
  ['智能质检', ShieldCheck],
  ['方案编制', Sparkles],
]
const menu = ref()
function openLegacy(i) {
  menu.value.hidePopover()
  switchTab(i)
}
function placeMenu(e) {
  const r = e.currentTarget.getBoundingClientRect()
  menu.value.style.left = Math.max(8, Math.min(innerWidth - 170, r.left)) + 'px'
  menu.value.style.top = r.bottom + 4 + 'px'
}
const help = ref(),
  guide = ref()
const current = computed(() =>
  !p.value
    ? nav[page.value][0]
    : tab.value === 4
      ? (steps[p.value.audit2?.step ?? 0] ?? '智能质检')
      : tabs[tab.value][0]
)
async function guideDemo() {
  await demo()
  if (p.value?.demo && p.value.audit2) p.value.audit2.step = 0
  await nextTick()
}
const icons = {
  教育: GraduationCap,
  医疗: Hospital,
  园区: Building2,
  政务: Landmark,
  金融: Landmark,
  其他: Network,
}
const industries = Object.keys(icons)
const cats = ['产品方案', '商务资费', '服务保障', '实施交付', '行业案例', '资质合规']
const colors = ['blue', 'green', 'purple', 'orange', 'blue', 'purple']
const levels = ['高', '中', '低']
const types = ['全部', '废标风险', '负偏离', '评分点可见性', '最高分档', '跨册一致性', '文字质量']
const last = (x) => x?.versions.at(-1)
const stamp = (t) =>
  new Date(t)
    .toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    .replace('/', '-')
const list = computed(() => [...db.value.projects].sort((a, b) => b.updated - a.updated))
const history = computed(() =>
  list.value
    .flatMap((x) => x.versions.map((v, i) => ({ x, v, i })))
    .sort((a, b) => b.v.date - a.v.date)
)
const risks = computed(() =>
  list.value.flatMap((x) => (last(x)?.issues || []).map((y) => ({ x, y })))
)
const match = (s) => s.toLowerCase().includes(query.value.trim().toLowerCase())
const projects = computed(() =>
  list.value.filter(
    (x) => match(x.name + x.industry) && ['全部', x.industry].includes(filter.value)
  )
)
const knowledge = computed(() =>
  db.value.kb.filter((x) => match(x.title + x.text) && ['全部', x.category].includes(filter.value))
)
const result = computed(() => p.value?.versions[idx.value])
const flagged = computed(
  () =>
    result.value?.issues.filter((x) =>
      ['全部', x.category, x.level + '风险'].includes(filter.value)
    ) || []
)
const focus = computed(() => flagged.value[selected.value])
const stale = computed(
  () => result.value && (result.value.tender !== p.value.tender || result.value.bid !== p.value.bid)
)
const changes = computed(() => {
  let now = result.value?.issues || [],
    old = p.value?.versions[idx.value - 1]?.issues || []
  let has = (a, x) => a.some((y) => x.key === y.key)
  return [
    old.filter((x) => !has(now, x)),
    now.filter((x) => has(old, x)),
    now.filter((x) => !has(old, x)),
  ]
})
const status = (x) =>
  x.audit2?.dirty
    ? '待复核'
    : x.audit2?.runs.length
      ? x.audit2.runs.at(-1).items.some(pending)
        ? '待整改'
        : '已质检'
      : !last(x)
        ? x.draft
          ? '待质检'
          : '待起草'
        : last(x).bid !== x.bid || last(x).tender !== x.tender
          ? '待复核'
          : last(x).issues.length
            ? '待整改'
            : '已质检'
let timer,
  notifier,
  chain = Promise.resolve()
function notify(s) {
  toast.value = s
  clearTimeout(notifier)
  notifier = setTimeout(() => (toast.value = ''), 3200)
}
import { api } from './browser.js'
async function share() {
  const url = new URL(import.meta.env.BASE_URL, location.href).href
  try {
    await navigator.clipboard.writeText(url)
    notify('已复制体验链接，不含本地项目数据')
  } catch {
    prompt('复制下方链接分享体验版', url)
  }
}
async function job(name, fn) {
  if (busy.value) return
  busy.value = name
  try {
    await fn()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = ''
  }
}
onMounted(() =>
  job('正在载入工作台', async () => {
    db.value = await api('state')
    db.value.library ??= []
    db.value.templates ??= []
    db.value.demoLibrary ??= []
    db.value.demoTemplates ??= []
    ai.value = false
  })
)
function save(touch = true) {
  if (touch && p.value) p.value.updated = Date.now()
  clearTimeout(timer)
  saved.value = '保存中'
  chain = chain.then(async () => {
    try {
      db.value.rev = (await api('state', db.value, 'PUT')).rev
      saved.value = '已保存'
    } catch (e) {
      saved.value = '保存失败'
      error.value = e.message
    }
  })
  return chain
}
function changed() {
  saved.value = '未保存'
  clearTimeout(timer)
  timer = setTimeout(() => save(), 550)
}
window.addEventListener('beforeunload', (e) => {
  if (['保存中', '未保存', '保存失败'].includes(saved.value)) {
    e.preventDefault()
    e.returnValue = true
  }
})
function go(n) {
  if (saved.value === '未保存') save()
  page.value = n
  p.value = null
  query.value = ''
  filter.value = '全部'
  window.scrollTo(0, 0)
}
function switchTab(n, i = p.value.versions.length - 1) {
  tab.value = n
  idx.value = i
  mode.value = 0
  pick('全部')
  window.scrollTo(0, 0)
}
function open(x, n = 4, i = x.versions.length - 1) {
  go(1)
  p.value = x
  switchTab(n, i)
  modal.value = ''
}
function openLatestReport(project) {
  project.audit2.step = 5
  project.audit2.selected = project.audit2.runs.length - 1
  open(project, 4)
}
function pick(f) {
  filter.value = f
  selected.value = 0
  editing.value = ''
}
const hasTemplates = Object.keys(import.meta.glob('./audit/Rules.vue')).length > 0
function templateProject() {
  quick()
  p.value.audit2 = init(p.value)
  p.value.audit2.step = 2
}
function quick(fast = false) {
  create()
  form.value.quickAudit = fast
  form.value.name = (fast ? '快速质检 ' : '标书质检 ') + new Date().toLocaleString()
  submitProject()
}
const entryTab = ref(4)
function create(n = 4) {
  entryTab.value = n === 5 ? 5 : 4
  form.value = {
    name: '',
    industry: '教育',
    context: '',
    tender: '',
    bid: '',
    versions: [],
    demo: false,
    id: crypto.randomUUID(),
  }
  modal.value = '新建项目'
}
function submitProject() {
  if (!form.value.name.trim()) return notify('请填写项目名称')
  db.value.projects.push(form.value)
  open(form.value, entryTab.value)
  save()
}
function cloud() {
  db.value.projects.push(cloudProject())
  open(db.value.projects.at(-1), 4)
  save()
}
function advanceDemo() {
  try {
    const x = p.value
    const next = nextDemo(x)
    next.audit2.dirty = true
    Object.assign(x, { audit2: next.audit2, tender: next.tender, bid: next.bid })
    save()
  } catch (e) {
    notify(e.message)
  }
}
function syncLegacy() {
  const x = p.value
  if (!x.tender.trim() || !x.bid.trim()) return notify('请补齐招标要求和投标应答')
  const a = prepare(x)
  if (locked(a)) return notify('请先结束核验任务')
  if (a.docs.length && !confirm('用原版正文替换本次质检的全部文件？将留存替换前的文本快照。'))
    return
  changeDocs(x, [documentOf('招标文件', x.tender), documentOf('投标文件', x.bid)], '导入原版正文前')
  save()
  switchTab(4)
}
async function demo() {
  await job('载入模拟标书', async () => {
    let x = await api('example')
    let cur = list.value.find(
      (y) =>
        y.demo &&
        y.name === x.name &&
        y.versions.length === 1 &&
        y.bid === x.bid &&
        y.tender === x.tender
    )
    if (!cur) {
      db.value.projects.push(x)
      cur = db.value.projects.at(-1)
    }
    open(cur, 4)
    save()
    notify('已载入模拟招标文件与投标初稿')
  })
}
function kbEdit(x) {
  form.value = x ? { ...x } : { title: '', text: '', category: '产品方案', id: crypto.randomUUID() }
  modal.value = x ? '编辑知识' : '新增知识'
}
function kbSave() {
  let x = form.value
  if (!x.title.trim() || !x.text.trim()) return notify('请填写标题和正文')
  let i = db.value.kb.findIndex((k) => k.id === x.id)
  if (i >= 0) db.value.kb[i] = { ...x }
  else db.value.kb.unshift({ ...x })
  save(false)
  modal.value = ''
  notify('知识已保存')
}
function remove(x, key) {
  if (x.room) return notify('请先到方案编制页取回需要的版本并关闭协作室')
  if (!confirm('确认删除“' + (x.name || x.title) + '”？此操作不可撤销。')) return
  db.value[key] = db.value[key].filter((a) => a.id !== x.id)
  save(false)
  modal.value = ''
}
let field
function upload(k) {
  field = k
  files.value.value = ''
  files.value.click()
}
function read(e) {
  const all = Array.from(e.target.files)
  if (!all.length) return
  job('提取文件正文', async () => {
    let parts = []
    for (let f of all) {
      let fd = new FormData()
      fd.append('file', f)
      let { text } = await api('import', fd)
      parts.push((field === 'text' ? '' : '【' + f.name.slice(0, 80) + '】\n') + text)
    }
    let obj = field === 'text' ? form.value : p.value
    if (obj[field] && !confirm('用导入内容替换当前输入框？点取消可保留原文。')) return
    obj[field] = parts.join('\n')
    if (field !== 'text') save()
    else if (!obj.title) obj.title = all[0].name
    notify('提取完成，请核对分段和表格内容')
  })
}
function generate() {
  if (!p.value.tender.trim()) return notify('请先录入招标要求')
  if (p.value.draft && !confirm('重新生成将覆盖当前方案草稿，已质检的版本会保留。')) return
  job(ai.value ? '首次加载语义模型约 35 MB，请稍候' : '正在检索知识库并编排应答', async () => {
    let x = p.value
    x.draft = await api('draft', {
      project: { ...x, versions: [], draft: null },
      kb: db.value.kb,
      ai: ai.value,
    })
    x.draft.raw = x.tender
    switchTab(1)
    await save()
  })
}
function transfer() {
  if (p.value.bid && !confirm('确认将方案中的逐条应答写入投标正文？已质检版本仍可查看。')) return
  p.value.bid = p.value.draft.rows
    .map((r, i) => i + 1 + '. ' + (r.answer.startsWith(r.title) ? '' : r.title + '：') + r.answer)
    .join('\n')
  save()
  switchTab(0)
  notify('逐条应答已写入投标正文，请核对后质检')
}
function run(next) {
  let x = p.value
  if (!x.tender.trim() || !(next || x.bid).trim()) {
    switchTab(0)
    return notify('请准备招标文件和投标正文')
  }
  job('比对条款、指标和跨册口径', async () => {
    let a = await api('audit', { tender: x.tender, bid: next || x.bid, updated: Date.now() })
    modal.value = ''
    x.bid = a.bid
    x.versions.push(a)
    switchTab(2)
    await save()
    notify('已生成 V' + x.versions.length + ' 质检报告')
  })
}
function fix() {
  let x = focus.value,
    lines = result.value.bid.split('\n')
  if (!editing.value.trim()) return notify('请填写核实后的应答')
  if (x.doc) lines[x.doc.line - 1] = editing.value.trim()
  else lines.push(editing.value.trim())
  run(lines.join('\n'))
}
function download(k) {
  let x = p.value
  let names = {
    audit: '质检报告-V' + (idx.value + 1),
    draft: '方案初稿',
    bid: '投标应答',
    tender: '招标要求',
  }
  job('正在排版 Word 文档', async () => {
    let data = await api('word/' + k, {
      ...x,
      versions: k === 'audit' ? x.versions.slice(0, idx.value + 1) : [],
    })
    let a = document.createElement('a')
    a.href = URL.createObjectURL(data)
    a.download = x.name + '-' + names[k] + '.docx'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  })
}
const refs = ref([])
function editIssue() {
  job('正在匹配整改依据', async () => {
    refs.value = await api('reference', {
      requirement: focus.value.req,
      kb: db.value.kb,
      demo: p.value.demo,
    })
    editing.value = focus.value.doc
      ? result.value.bid.split('\n')[focus.value.doc.line - 1]
      : focus.value.title + '：'
    modal.value = '整改应答'
  })
}
function collect(r) {
  const text = r.answer.trim()
  if (!text) return notify('应答为空，无法存入知识库')
  form.value = {
    title: p.value.name + ' · ' + r.title,
    text,
    category: '产品方案',
    demo: !!p.value.demo,
    id: crypto.randomUUID(),
  }
  modal.value = '审核后存入知识库'
}
function restore() {
  if (confirm('将此版招投标正文复制为当前工作稿？所有质检记录会保留。')) {
    p.value.tender = result.value.tender
    p.value.bid = result.value.bid
    save()
    switchTab(0)
  }
}
function showRisks(level) {
  modal.value = '待核风险'
  filter.value = level
}

function showIssue(project, issue) {
  open(project)
  selected.value = last(project).issues.indexOf(issue)
}
</script>
<template>
  <input type="file" hidden multiple ref="files" accept=".pdf,.docx,.txt,.md" @change="read" />
  <Easy v-show="easy" :record="recordEasy" :saved="saved" @professional="professional" />
  <header v-if="!easy">
    <div class="wrap top">
      <button class="brand plain" @click="go(0)"><img src="/mark.svg" alt="" />标智通</button>
      <nav>
        <button v-for="([label, ic], i) in nav" :class="{ active: page === i }" @click="go(i)">
          <component :is="ic" />{{ label }}
        </button>
      </nav>
      <div class="tools">
        <button @click="returnEasy()">简易版</button
        ><button class="share" @click="share"><Share2 />分享</button
        ><button class="plain online" @click="modal = '网页体验版'"><i></i>网页体验版</button
        ><span class="separator"></span
        ><button class="plain" aria-label="帮助中心" title="帮助中心" @click="help.open()">
          <CircleHelp />
        </button>
        <div class="avatar">联</div>
      </div>
    </div>
  </header>
  <HelpCenter ref="help" :current="current" @tour="guide.show(p ? 1 : 0)" />
  <main v-if="!easy" class="wrap">
    <Guide ref="guide" :home="page === 0" :load-demo="guideDemo" />
    <div v-if="page !== 0 && !p" class="page-intro help-only">
      {{ pages[current][0] }}<button @click="help.open()"><CircleHelp />使用说明</button>
    </div>
    <template v-if="page === 0">
      <section class="hero workbench-hero">
        <div class="kicker"><span></span>中国联通　/　政企 AI 黑客松</div>
        <h1>今天想从哪一步开始？</h1>
        <p>已有标书，直接上传质检。只有客户需求，也可以先编制方案。</p>
        <div class="row" style="flex-wrap: wrap">
          <button class="primary" @click="quick(true)"><Upload />快速质检</button>
          <button data-guide="create" @click="create(4)"><ShieldCheck />新建质检项目</button>
          <button @click="create(5)"><Sparkles />编制解决方案</button>
        </div>
        <div class="rail shortcuts">
          <button @click="demo"><CirclePlay />体验示例</button>
          <button @click="cloud"><Layers />云海三版整改演示</button>
          <button v-if="hasTemplates" @click="templateProject"><BookMarked />使用质检模板</button>
        </div>
      </section>
      <Dashboard
        class="v2"
        :projects="list"
        :library="db.library || []"
        @open="open($event, 4)"
        @all="go(1)"
        @report="openLatestReport"
        @create="create(4)"
        @demo="demo"
      />
    </template>
    <template v-if="page === 1 && !p">
      <div :class="{ home: page === 0 }">
        <section class="card tableCard">
          <div class="heading">
            <h2>{{ page === 0 ? '最近项目' : '项目管理' }}</h2>
            <button v-if="page === 0" class="plain subtle" @click="go(1)">全部项目</button
            ><button v-else class="primary" @click="create"><Plus />新建质检项目</button>
          </div>
          <div class="row toolbar" v-if="page === 1">
            <label class="search"
              ><Search /><input placeholder="搜索项目名称" v-model="query" /></label
            ><select v-model="filter">
              <option value="全部">全部行业</option>
              <option v-for="x in industries">{{ x }}</option></select
            ><button @click="demo"><CirclePlay />载入示例</button>
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>项目名称</th>
                  <th>项目状态</th>
                  <th>待核风险</th>
                  <th>最近更新</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="x in projects"
                  @click="open(x, x.brief && !x.audit2?.runs.length ? 5 : 4)"
                  :key="x.id"
                >
                  <td>
                    <div class="row">
                      <div class="icon mini" :class="colors[industries.indexOf(x.industry)]">
                        <component :is="icons[x.industry] || Network" />
                      </div>
                      <b>{{ x.name }}</b><small v-if="x.demo" class="tag">示例</small>
                    </div>
                  </td>
                  <td>
                    <span
                      class="pill"
                      :class="
                        {
                          待起草: 'purple',
                          待质检: 'blue',
                          待整改: 'orange',
                          已质检: 'green',
                          待复核: 'red',
                        }[status(x)]
                      "
                      >{{ status(x) }}</span
                    >
                  </td>
                  <td :class="{ danger: last(x)?.issues.length }">
                    {{
                      x.audit2?.runs.length
                        ? x.audit2.runs.at(-1).items.filter(pending).length + ' 项'
                        : last(x)
                          ? last(x).issues.length + ' 项'
                          : '—'
                    }}
                  </td>
                  <td class="subtle">{{ stamp(x.updated) }}</td>
                  <td>
                    <button
                      v-if="page === 1"
                      class="plain subtle"
                      title="删除项目"
                      @click.stop="remove(x, 'projects')"
                    >
                      <Trash2 /></button
                    ><ChevronRight v-else class="faint" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="empty" v-if="!projects.length">暂无匹配项目</div>
        </section>
      </div></template
    >
    <template v-if="page === 2">
      <div class="heading title">
        <div>
          <h1>企业知识库</h1>
          <p>本地语义检索 · 新建项目仅使用自行添加的资料</p>
        </div>
        <button class="primary" @click="kbEdit()"><Plus />新增知识</button>
      </div>
      <div class="row toolbar">
        <label class="search"
          ><Search /><input placeholder="搜索标题或正文" v-model="query" /></label
        ><select v-model="filter">
          <option value="全部">全部分类</option>
          <option v-for="x in cats">{{ x }}</option>
        </select>
      </div>
      <div class="grid">
        <section v-for="k in knowledge" class="card kb" @click="kbEdit(k)">
          <div class="row">
            <BookMarked class="danger" /><span class="subtle">{{ k.category }}</span
            ><small class="tag" v-if="k.demo">示例</small><Pencil class="right faint" />
          </div>
          <h3>{{ k.title }}</h3>
          <p>{{ k.text }}</p>
        </section>
      </div>
      <div class="empty" v-if="!knowledge.length">暂无匹配条目</div>
    </template>
    <section v-if="page === 3" class="v2">
      <div class="panel">
        <h2>智能质检记录</h2>
        <div v-for="x in list.filter((x) => x.audit2?.runs.length)" class="bar">
          <b>{{ x.name }}{{ x.demo ? ' · 示例' : '' }}</b>
          <button
            v-for="(v, i) in x.audit2.runs"
            @click="
              () => {
                x.audit2.step = 5
                x.audit2.selected = i
                open(x, 4)
              }
            "
          >
            V{{ i + 1 }} · {{ stamp(v.date) }}
          </button>
        </div>
        <p v-if="!list.some((x) => x.audit2?.runs.length)">暂无 V2 记录</p>
      </div>
    </section>
    <section v-if="page === 3" class="card tableCard">
      <div class="heading">
        <h2>原版质检记录</h2>
        <label class="search"><Search /><input placeholder="搜索项目" v-model="query" /></label>
      </div>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>项目名称</th>
              <th>版本</th>
              <th>应答定位</th>
              <th>风险数</th>
              <th>质检时间</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="{ x, v, i } in history.filter((y) => match(y.x.name))"
              @click="open(x, 2, i)"
            >
              <td>
                <b>{{ x.name }}</b> <small v-if="x.demo" class="tag">示例</small>
              </td>
              <td>V{{ i + 1 }}</td>
              <td>{{ v.covered }} / {{ v.total }}</td>
              <td>{{ v.issues.length }}</td>
              <td>{{ stamp(v.date) }}</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="empty" v-if="!history.some((y) => match(y.x.name))">暂无记录</div>
    </section>
    <template v-if="p">
      <div class="heading title">
        <div class="row">
          <button style="padding: 0 10px" @click="go(1)">返回</button>
          <h1>{{ p.name }}</h1>
          <span v-if="p.demo" class="pill orange">模拟项目</span>
        </div>
        <small class="subtle">{{ saved }}</small>
      </div>
      <div class="steps card project-tabs">
        <button v-for="i in [5, 4]" :key="i" :class="{ active: tab === i }" @click="switchTab(i)">
          <component :is="tabs[i][1]" />{{ tabs[i][0] }}
        </button>
        <button popovertarget="legacy-tools" :class="{ active: tab < 4 }" @click="placeMenu">
          {{ tab < 4 ? tabs[tab][0] : '其他工具' }} <ChevronDown />
        </button>
        <div popover="auto" id="legacy-tools" ref="menu">
          <button v-for="i in [0, 1, 2, 3]" :key="i" @click="openLegacy(i)">
            <component :is="tabs[i][1]" />{{ tabs[i][0] }}
          </button>
        </div>
      </div>
      <div class="page-intro help-only">
        {{ pages[current][0] }}<button @click="help.open()"><CircleHelp />使用说明</button>
      </div>
      <Studio
        v-if="tab === 5"
        :key="p.id"
        :project="p"
        :db="db"
        :semantic="semanticReady"
        @changed="changed"
        @save="save"
        @notify="notify"
        @audit="switchTab(4)"
      />
      <Workspace
        v-if="tab === 4"
        @advance="advanceDemo"
        @compose="switchTab(5)"
        :key="p.id + '-' + (p.audit2?.demo29?.version || 0)"
        :project="p"
        :db="db"
        :save="save"
        @changed="changed"
      />
      <template v-if="tab === 0">
        <section class="card block">
          <div class="row">
            <label class="flex"
              >项目名称<input v-model="p.name" @input="changed" maxlength="80" /></label
            ><label
              >所属行业<select v-model="p.industry" @change="changed">
                <option v-for="x in industries">{{ x }}</option>
              </select></label
            >
            <label class="flex"
              >客户需求与预算范围<input
                v-model="p.context"
                @input="changed"
                placeholder="选填，可录入客户规模、拜访纪要、必选产品等"
            /></label>
          </div>
        </section>
        <div class="cols">
          <section class="card block" v-for="(k, i) in ['tender', 'bid']">
            <div class="heading">
              <h2>{{ i ? '投标应答' : '招标要求' }}</h2>
              <div class="row">
                <button
                  class="plain subtle"
                  :disabled="!p[k]"
                  @click="download(k)"
                  title="导出 Word"
                >
                  <Download /></button
                ><button @click="upload(k)"><Upload />导入文件</button>
              </div>
            </div>
            <p>
              {{
                i
                  ? '可同时导入技术册和商务册，也可从生成的方案写入应答。'
                  : '建议每条要求独占一行。支持 DOCX、文本 PDF、TXT 或 MD。'
              }}
            </p>
            <textarea
              class="editor"
              v-model="p[k]"
              @input="changed"
              :placeholder="
                i
                  ? '在此粘贴投标正文。已有标书可直接质检。'
                  : '例如：★ 故障响应时间不得超过30分钟。'
              "
            ></textarea>
            <small class="subtle">{{ p[k].length }} 字符</small>
          </section>
        </div>
        <div class="row bottom">
          <button @click="save()"><Save />保存</button
          ><button @click="syncLegacy">同步至智能质检</button
          ><label v-if="semanticReady" class="row"
            ><input type="checkbox" v-model="ai" />语义增强（首次约 35 MB）</label
          ><button class="right" @click="generate"><Sparkles />生成方案</button
          ><button class="primary" @click="run()"><ScanLine />原版质检</button>
        </div>
      </template>
      <template v-if="tab === 1">
        <div class="heading title">
          <h2>方案初稿 <span class="pill orange">待人工审核</span></h2>
          <div class="row">
            <label v-if="semanticReady" class="row"
              ><input type="checkbox" v-model="ai" />语义增强</label
            ><button @click="generate"><Sparkles />{{ p.draft ? '重新生成' : '生成方案' }}</button
            ><button v-if="p.draft" @click="download('draft')"><Download />导出 Word</button
            ><button v-if="p.draft" class="primary" @click="transfer">写入投标应答</button>
          </div>
        </div>
        <div v-if="!p.draft" class="empty card">
          <Sparkles />
          <h3>从招标要求开始起草</h3>
          <p>根据条款匹配知识库，生成可编辑的应答和引用清单。</p>
          <button @click="switchTab(0)">录入资料</button>
        </div>
        <template v-else>
          <p class="alert" v-if="p.draft.raw && p.tender !== p.draft.raw">
            招标要求已改变，当前方案基于旧版资料。
          </p>
          <section class="card block">
            <div class="heading">
              <h2>总体实施思路</h2>
              <small class="subtle"
                >{{ p.draft.method }}　·　请核实生成内容、履约能力与商务条款</small
              >
            </div>
            <textarea rows="5" v-model="p.draft.intro" @input="changed"></textarea>
          </section>
          <div class="heading title">
            <h2>
              逐条应答 <span class="subtle">{{ p.draft.rows.length }} 条</span>
            </h2>
            <span class="subtle">右侧可直接编辑，修改后自动保存</span>
          </div>
          <section class="card block mapping" v-for="(r, i) in p.draft.rows">
            <div>
              <span class="pill" :class="r.kind === '实质条款' ? 'red' : 'blue'">{{
                r.kind
              }}</span>　<b>{{ i + 1 }}. {{ r.title }}</b>
              <p>{{ r.text }}</p>
              <details v-if="r.source">
                <summary><BookOpen /> {{ r.source }}</summary>
                <p>{{ r.evidence }}</p>
              </details>
              <small v-else class="danger">未匹配到知识，请补充依据</small>
            </div>
            <div>
              <textarea rows="4" v-model="r.answer" @input="changed"></textarea
              ><button class="plain subtle" style="margin-top: 9px" @click="collect(r)">
                <BookMarked />审核后存入知识库
              </button>
            </div>
          </section></template
        >
      </template>
      <template v-if="(tab === 2 || tab === 3) && !result"
        ><section class="card empty">
          <FileSearch />
          <h3>还没有质检记录</h3>
          <p>准备好招投标正文后，即可开始六类检查。</p>
          <button class="primary" @click="run()">开始质检</button>
        </section></template
      >
      <template v-else-if="tab === 2 || tab === 3">
        <div class="heading title">
          <div class="row">
            <h2>{{ tab === 2 ? '质检报告' : '复核对比' }}</h2>
            <select v-model="idx" @change="pick('全部')">
              <option v-for="(v, i) in p.versions" :value="i">
                V{{ i + 1 }}　{{ stamp(v.date) }}
              </option>
            </select>
          </div>
          <div class="row">
            <button v-if="stale" @click="restore"><RotateCcw />恢复此版</button
            ><button @click="download('audit')"><Download />导出报告</button
            ><button class="primary" @click="run()"><RefreshCw />复核工作稿</button>
          </div>
        </div>
        <p v-if="stale" class="alert">本报告与当前工作稿不同。请在项目资料中查看修改并复核。</p>
        <section class="card summary">
          <div>
            <span>应答定位率</span
            ><strong
              >{{ Math.round((result.covered / result.total) * 100) }}<small>%</small></strong
            >
          </div>
          <div>
            <span>已定位 / 总条款</span
            ><strong
              >{{ result.covered }} <small>/ {{ result.total }}</small></strong
            >
          </div>
          <div>
            <span>待核风险</span><strong>{{ result.issues.length }}</strong>
          </div>
          <div>
            <span>其中高风险</span
            ><strong class="danger">{{
              result.issues.filter((x) => x.level === '高').length
            }}</strong>
          </div>
          <div>
            <span>本次质检</span
            ><strong>{{ result.duration ? result.duration + ' s' : '示例' }}</strong>
          </div>
        </section>
        <template v-if="tab === 2">
          <div v-if="idx > 0" class="alert good row" @click="tab = 3">
            <Check />较 V{{ idx }} 未再检出 {{ changes[0].length }} 项，仍存在
            {{ changes[1].length }} 项，新增 {{ changes[2].length }} 项。<b>查看对比</b>
          </div>
          <div class="row controls">
            <button
              v-for="(s, i) in ['风险清单', '应答映射', '本版原文']"
              :class="{ on: mode === i }"
              @click="mode = i"
            >
              {{ s }}</button><small class="subtle right"
              >定位到应答不代表达标，结果须人工复核</small
            >
          </div>
          <template v-if="mode === 0">
            <div class="audit">
              <section class="card issueList">
                <div class="heading">
                  <h3>风险清单</h3>
                  <select v-model="filter" @change="pick(filter)">
                    <option v-for="t in types">{{ t }}</option>
                  </select>
                </div>
                <button
                  v-for="(x, i) in flagged"
                  :class="{ chosen: i === selected }"
                  @click="selected = i"
                >
                  <div class="row">
                    <span class="pill" :class="['red', 'orange', 'blue'][levels.indexOf(x.level)]"
                      >{{ x.level }}风险</span
                    ><b>{{ x.title }}</b
                    ><small class="right subtle">{{ x.category }}</small>
                  </div>
                  <p>{{ x.why }}</p>
                </button>
                <div v-if="!flagged.length" class="empty">此分类未检出问题</div>
              </section>
              <section class="card block proof" v-if="focus">
                <div class="heading">
                  <h2>{{ focus.title }}</h2>
                  <span class="pill red">{{ focus.category }}</span>
                </div>
                <div class="source">
                  <b>招标要求</b><small>{{ focus.req.loc }}</small>
                  <p>{{ focus.req.text }}</p>
                </div>
                <div class="source red">
                  <b>投标应答</b><small>{{ focus.doc?.loc }}</small>
                  <p>{{ focus.doc?.text || '未定位到对应内容' }}</p>
                  <p v-if="focus.extra">{{ focus.extra }}</p>
                </div>
                <h3><TriangleAlert /> {{ focus.why }}</h3>
                <p>{{ focus.fix }}</p>
                <div class="row">
                  <button @click="switchTab(0)">查看工作稿</button
                  ><button
                    class="primary"
                    v-if="idx === p.versions.length - 1 && !stale"
                    @click="editIssue"
                  >
                    <Pencil />整改应答
                  </button>
                </div>
              </section>
              <div class="card empty" v-else>
                <ShieldCheck />
                <h3>未检出相关风险</h3>
                <p>仍需核对原件、签章及证明附件。</p>
              </div>
            </div></template
          >
          <section v-if="mode === 1" class="card block mapping" v-for="m in result.mapping">
            <div>
              <b>{{ m.req.loc }}</b>
              <p>{{ m.req.text }}</p>
            </div>
            <div>
              <b>{{ m.doc?.loc || '未定位' }}</b>
              <p>{{ m.doc?.text }}</p>
            </div>
          </section>
          <div v-if="mode === 2" class="cols">
            <section class="card block" v-for="k in ['tender', 'bid']">
              <h3>{{ k === 'tender' ? '招标要求' : '投标应答' }}</h3>
              <pre>{{ result[k] }}</pre>
            </section>
          </div>
        </template>
        <template v-else>
          <section class="card block">
            <h3>选择质检版本</h3>
            <div class="row toolbar">
              <button v-for="(v, i) in p.versions" :class="{ on: i === idx }" @click="idx = i">
                V{{ i + 1 }}　{{ v.issues.length }} 项风险
              </button>
            </div>
            <p>
              每次质检保存一份快照，按条款位置、标题与风险类别对比相邻版本。调整条款顺序后请人工核验。
            </p>
            <button @click="switchTab(2, idx)">查看该版报告</button>
          </section>
          <div v-if="idx > 0" class="grid">
            <section v-for="(g, i) in changes" class="card block">
              <h3>{{ ['未再检出', '仍然存在', '本次新增'][i] }}　{{ g.length }}</h3>
              <div class="diff" v-for="x in g">
                <b>{{ x.title }} · {{ x.category }}</b>
                <p>{{ x.why }}</p>
              </div>
            </section>
          </div>
          <p v-else class="empty card">V1 是首版。修改工作稿并复核后，可在此查看变化。</p>
        </template>
      </template>
    </template>
    <footer>
      <LockKeyhole /> {{ staticDemo ? '静态演示 · 项目保存在本浏览器，请使用模拟资料' : '项目保存在浏览器，协作稿与增强任务保存在服务端' }}　·　中国联通 AI
      黑客松参赛原型　·　初稿须人工审核
    </footer>
  </main>
  <div class="shade" v-if="modal" @click.self="modal = ''">
    <section class="dialog card">
      <div class="heading">
        <h2>{{ modal }}</h2>
        <button class="plain" @click="modal = ''"><X /></button>
      </div>
      <template v-if="modal === '新建项目'"
        ><label
          >项目名称<input
            v-model="form.name"
            maxlength="80"
            placeholder="请输入项目名称"
            @keyup.enter="submitProject"
        /></label>
        <label
          >所属行业<select v-model="form.industry">
            <option v-for="x in industries">{{ x }}</option>
          </select></label
        >
        <label
          >客户需求或拜访纪要（选填）<textarea
            v-model="form.context"
            placeholder="每行一项，预算和规模可在方案编制页单独填写"
            rows="3"
          ></textarea></label
        ><button class="primary" @click="submitProject">创建项目</button></template
      >
      <template v-if="modal.includes('知识')"
        ><div class="row">
          <button @click="upload('text')"><Upload />导入资料</button
          ><small class="subtle">请按单一主题拆分知识条目</small>
        </div>
        <label>资料标题<input v-model="form.title" maxlength="90" /></label
        ><label
          >分类<select v-model="form.category">
            <option v-for="c in cats">{{ c }}</option>
          </select></label
        ><label>可引用正文<textarea v-model="form.text" rows="7"></textarea></label>
        <div class="row">
          <button class="primary" @click="kbSave">保存知识</button
          ><button v-if="modal === '编辑知识'" @click="remove(form, 'kb')">删除</button>
        </div></template
      >
      <template v-if="modal === '整改应答'"
        ><p>{{ focus.req.text }}</p>
        <div class="source" v-for="item in refs">
          <b><BookOpen /> {{ item.source }}</b>
          <p>{{ item.text }}</p>
          <button
            v-if="focus.category !== '文字质量' && focus.req.tag !== '报价明细'"
            @click="editing = item.text"
          >
            引用到编辑框
          </button>
        </div>
        <p v-if="!refs.length" class="subtle">未匹配到知识依据，请人工核实。</p>
        <p class="alert">请先核实实际履约能力和材料，修改将生成新版本。</p>
        <label>投标正文<textarea v-model="editing" rows="5"></textarea></label>
        <button class="primary" @click="fix">保存并复核</button></template
      >
      <template v-if="modal === '待核风险'"
        ><select v-model="filter">
          <option>全部</option>
          <option v-for="l in levels">{{ l }}风险</option>
        </select>
        <div
          v-for="{ x, y } in risks.filter((r) => ['全部', r.y.level + '风险'].includes(filter))"
          class="diff clickable"
          @click="showIssue(x, y)"
        >
          <b>{{ y.level }}风险　{{ y.title }} · {{ y.why }}</b>
          <p>{{ x.name }}</p>
        </div>
        <p v-if="!risks.length">暂无风险</p></template
      >
      <template v-if="modal === '网页体验版' && staticDemo">
        <p>本演示支持浏览器规则质检与报告导出。AI 服务与多人协作需启动配套后端。请使用模拟资料，分享链接不包含浏览器中的项目。</p>
        <button @click="share">复制分享链接</button>
      </template>
      <template v-else-if="modal === '网页体验版'"
        ><h3>方案起草</h3>
        <p>
          使用知识库摘录和模板起草。可选 BGE 中文语义检索，首次约下载 35
          MB，在浏览器中运行。启用配套后端后，可在总体架构章节使用本机模型辅助起草。
        </p>
        <h3>数据与分享</h3>
        <p>
          这是中国联通 AI
          黑客松参赛演示。项目保存在本浏览器。分享链接只打开体验版。协作室保存主动分享的文稿与修订，增强后端保存任务材料。请使用模拟资料。
        </p>
        <button @click="share">复制分享链接</button></template
      >
    </section>
  </div>
  <div class="shade" v-if="busy">
    <section class="loading"><LoaderCircle />{{ busy }}…</section>
  </div>
  <div class="shade" v-if="error">
    <section class="card dialog">
      <h3>操作未完成</h3>
      <p>{{ error }}</p>
      <button @click="error = ''">知道了</button>
    </section>
  </div>
  <div class="toast" v-if="toast">{{ toast }}</div>
</template>

<style>
.page-intro {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: #4b6280;
  margin: 0 2px 12px;
  line-height: 1.7;
}
.page-intro button {
  min-height: 28px;
  font-size: 13px;
  border: none;
  color: #155dc9;
  background: transparent;
  padding: 0 4px;
}
.page-intro button svg {
  width: 15px;
}
#legacy-tools {
  position: fixed;
  inset: auto;
  margin: 0;
  border: 1px solid #dfe8f5;
  border-radius: 10px;
  box-shadow: 0 8px 28px #142f551f;
  padding: 6px;
  background: white;
  color: #173354;
}
#legacy-tools button {
  display: flex;
  width: 144px;
  height: 40px;
  font-size: 14px;
  padding: 0 14px;
  border-radius: 6px;
  justify-content: flex-start;
}
#legacy-tools button:hover {
  background: #eef5ff;
  color: #155dc9;
}
@media (max-width: 600px) {
  body .project-tabs.steps {
    gap: 8px;
    padding: 0 10px;
    flex-wrap: wrap;
  }
  body .project-tabs.steps button {
    font-size: 12px;
  }
}
</style>

<style scoped>
.workbench-hero {
  background: url(/hero.svg) no-repeat right center / auto 94%, linear-gradient(105deg,#fff,#ffe8e5);
  padding: 26px 3%;
}
.workbench-hero h1 { font-size: clamp(24px, 2.6vw, 32px); }
@media(max-width:1100px) {
  .workbench-hero { background-size: 44% auto, cover; background-position:right top,center; }
  .workbench-hero p { max-width:58%; }
}
@media(max-width:760px) {
  .workbench-hero { background:linear-gradient(110deg,#fff,#ffefec); padding:20px; }
  .workbench-hero p { max-width:none; }
  .workbench-hero .row button { width:100%; justify-content:center; }
  .workbench-hero .shortcuts { flex-wrap:wrap; }
}
</style>
