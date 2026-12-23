<script setup>
import { computed, ref, watch } from 'vue'
import {
  Upload,
  Users,
  FileDown,
  Check,
  ArrowRight,
  Library,
  BookOpen,
  Sparkles,
  History,
  FileCheck2,
} from 'lucide-vue-next'
import { accept, decode, replaceDocs } from '../audit/input.js'
import { api } from '../audit/ai.js'
import { clone } from '../audit/run.js'
const read = async (file) => (await import('../files.js')).read(file)
import { fillTemplate } from './template.js'
import {
  prepare,
  changeDocs,
  locked,
  tenderDocs,
  extractPlan,
  businessInput,
  compose,
  edition,
  sendBid,
  outdated,
  headings,
} from './flow.js'
import { team, roomSource, merge } from './team.js'
import TeamRoom from './TeamRoom.vue'
import { downloadPlan } from './export.js'

const props = defineProps({ project: Object, db: Object, semantic: Boolean })
const emit = defineEmits(['save', 'changed', 'audit', 'notify'])
const p = props.project,
  a = prepare(p),
  b = p.brief
const stage = ref(p.proposal ? 2 : p.review ? 1 : 0),
  busy = ref(''),
  error = ref(''),
  paste = ref(''),
  index = ref(0),
  keyword = ref(''),
  page = ref(1)
const useBge = ref(false),
  mode = ref('local'),
  model = ref('qwen3.5:4b'),
  suggestion = ref(''),
  author = ref('方案经理')
const tabNames = ['客户与资料', '核对需求', '方案与应答', '协作审稿', '历史版本']
const input = computed(() => tenderDocs(a.docs))
const checked = computed(() => p.review?.needs.filter((r) => r.enabled).length || 0)
const lines = computed(
  () => p.review?.needs.filter((r) => (r.text + r.kind + r.loc).includes(keyword.value)) || []
)
const selection = computed(() => p.proposal?.parts[index.value])
const stale = computed(() => p.review?.basis !== businessInput(p))
const knowledge = computed(() => props.db.kb.filter((k) => !!k.demo === !!p.demo))
watch(keyword, () => (page.value = 1))
watch(
  [b, () => p.context, () => p.review, () => p.proposal, () => p.industry],
  () => emit('changed'),
  { deep: true }
)
function go(i) {
  stage.value = i
  error.value = suggestion.value = ''
  window.scrollTo(0, 0)
}
async function act(label, fn) {
  if (busy.value) return
  busy.value = label
  error.value = ''
  try {
    await fn()
    emit('save')
  } catch (e) {
    error.value = e.message
    emit('notify', e.message)
  } finally {
    busy.value = ''
  }
}
const previewId = ref(null)
function updateTender(doc, replacement) {
  const action = replacement ? '用“' + replacement.name + '”替换' : '移除'
  const impact = a.config.extraScores?.length || Object.keys(a.config.dispositions || {}).length
    ? '此文件的补录评分和原文处理记录将重置，其他文件的记录保留。'
    : ''
  if (!confirm('确认' + action + '“' + doc.name + '”？智能质检会同步更新。' + impact +
    '如已生成方案，请重新核对需求。历史报告保留。')) return
  changeDocs(p, replaceDocs(a.docs, replacement ? [replacement] : [], doc.id))
  if (previewId.value === doc.id) previewId.value = null
  emit('save')
  emit('notify', replacement ? '已替换，智能质检已同步' : '已移除，智能质检已同步')
}
function upload(e, kind, original) {
  const files = Array.from(e.target.files)
  e.target.value = ''
  if (!files.length) return
  act('正在读取文件', async () => {
    if (kind === '招标') {
      const docs = []
      for (const f of files) docs.push(await decode(f, '招标文件'))
        if (original) {
          if (!docs[0].rows.length) throw Error('新文件未读取到正文，已保留原文件')
          return updateTender(original, docs[0])
        }
      changeDocs(p, [...a.docs, ...docs])
    } else if (kind === '资料') {
      for (const f of files)
        b.materials.push({ id: crypto.randomUUID(), title: f.name, text: (await read(f)).text })
    } else {
      const text = (await read(files[0])).text
      if (text.length > 4000) throw Error('请仅导入公司模板的章节目录，不要上传完整正文')
      b.template = files[0].name
      b.outline = text
    }
  })
}
function add() {
  act('读取条款', async () => {
    const doc = await decode(
      new File([paste.value], '手录招标要求-' + (input.value.length + 1) + '.txt'),
      '招标文件'
    )
    changeDocs(p, [...a.docs, doc])
    paste.value = ''
  })
}
function extract() {
  if (paste.value.trim()) return emit('notify', '请点击“加入招标文件”或清空未提交的文本')
  if (p.review && !confirm('重新拆解将重置勾选和修改过的需求。保留已有方案。')) return
  act('正在拆解', () => {
    p.review = extractPlan(p)
    keyword.value = ''
    page.value = 1
    go(1)
  })
}
function generate() {
  if (p.proposal && !confirm('已编辑的方案将存为历史版本。确认重新生成？')) return
  act('检索资料并编排章节', async () => {
    const next = await compose(p, props.db.kb, useBge.value)
    edition(p, '重新生成前', author.value)
    p.proposal = next
    index.value = 0
    edition(p, '核对需求并生成', author.value)
    go(2)
  })
}
function assist() {
  act('正在请求本机模型', async () => {
    const draft = p.proposal
    const r = await api('outline', {
      model: model.value,
      mode: mode.value,
      brief: draft.parts[0].text.slice(0, 1000),
      evidence: draft.parts
        .slice(draft.start)
        .filter((r) => !r.context.includes('待补证'))
        .map((r) => r.context)
        .join('\n')
        .slice(0, 1800),
    })
    suggestion.value = r.text
  })
}
const placeholders = '{{项目名称}}、{{方案正文}}、{{逐条应答}}'
function exportTemplate(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  act('正在填充公司模板', async () => {
    if (file.size > 20 * 1024 * 1024) throw Error('请使用 20 MB 以下的公司模板')
    const name = (p.demo ? '模拟 · ' : '') + p.name + ' · 初稿待审'
    const data = fillTemplate(new Uint8Array(await file.arrayBuffer()), name, p.proposal)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([data], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
    )
    link.download = name + '-套用模板.docx'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  })
}
function start() {
  if (
    !confirm(
      '将当前方案正文、需求原文和引用摘录发送到本机协作服务，持邀请链接者均可编辑。请确认资料已获授权。'
    )
  )
    return
  act('正在创建协作室', async () => {
    p.room = await team('rooms', '', roomSource(p))
    go(3)
  })
}
function take(doc) {
  if (!confirm('将当前本地方案存档，再取回协作稿 V' + doc.version + '？此操作不会关闭协作室。'))
    return
  act('正在取回', async () => {
    const records = []
    let before = doc.version + 1
    while (before > 1) {
      const rows = await team('history?before=' + before, p.room.token)
      if (!rows.length) break
      records.push(...rows)
      before = rows.at(-1).version
    }
    const result = merge(p.proposal, doc)
    edition(p, '取回协作稿前', author.value)
    p.proposal = result
    p.roomLog = records.map((r) => ({ ...r, title: result.parts[r.index].title }))
    edition(p, '取回协作稿 V' + doc.version, author.value)
    go(2)
    emit('notify', '请核实修改内容，再次送检')
  })
}
function close() {
  if (
    !confirm(
      '关闭后邀请失效，服务器上的协作稿和记录将删除。本地已取回版本保留。确认已取回需要的版本？'
    )
  )
    return
  act('关闭协作室', async () => {
    await team('rooms', p.room.token, null, 'DELETE')
    delete p.room
    go(2)
  })
}
function deliver() {
  if (
    !confirm(
      '请核实每项承诺和待补证内容。本次只送检逐条应答，替换整本投标文件，保留其他分册和证明。原稿可在质检页恢复。'
    )
  )
    return
  act('正在送检', () => {
    sendBid(p)
    emit('audit')
  })
}
function collect() {
  const r = selection.value
  if (!r.text.trim() || !author.value.trim() || /待补|待确认|待核定|请商务|待编写/.test(r.text))
    return emit('notify', '请补齐内容和审核人后再入库')
  if (
    !confirm('确认已核对原件、授权及履约能力，将本段加入' + (p.demo ? '模拟' : '企业') + '知识库？')
  )
    return
  const title = p.name + ' · ' + r.title
  if (knowledge.value.some((k) => k.title === title && k.text === r.text))
    return emit('notify', '该版本已在知识库')
  props.db.kb.unshift({
    title,
    text: r.text,
    id: crypto.randomUUID(),
    demo: !!p.demo,
    category: '产品方案',
    reviewedBy: author.value,
    source: r.context,
  })
  edition(p, '审核入库 · ' + r.title, author.value)
  emit('save')
  emit('notify', '已加入知识库')
}
function restore(v) {
  if (!confirm('保留当前版本后恢复该稿？')) return
  edition(p, '恢复前', author.value)
  p.proposal = clone(v.doc)
  index.value = 0
  go(2)
  emit('save')
}
</script>
<template>
  <div class="studio">
    <div class="stepset">
      <button
        v-for="(t, i) in tabNames"
        :class="{ on: i === stage }"
        :disabled="
          !!busy || (i === 1 && !p.review) || (i === 2 && !p.proposal) || (i === 3 && !p.room)
        "
        @click="go(i)"
      >
        <span>0{{ i + 1 }}</span
        >{{ t }}
      </button>
    </div>
    <div v-if="error" class="warning" role="alert">{{ error }}</div>
    <p v-if="busy" role="status">{{ busy }}…</p>
    <fieldset :disabled="!!busy">
      <template v-if="stage === 0">
        <div class="pair">
          <section class="sheet">
            <h2>客户需求</h2>
            <div class="duo">
              <label
                >所属行业<select v-model="p.industry">
                  <option v-for="s in ['教育', '政务', '医疗', '园区', '金融', '其他']">
                    {{ s }}
                  </option>
                </select></label
              >
              <label>客户规模<input v-model="b.scale" placeholder="如 3 个校区、5000 人" /></label>
              <label>必选产品<input v-model="b.products" placeholder="产品名称与规格" /></label>
              <label>预算范围<input v-model="b.budget" placeholder="含税或未税，注明单位" /></label>
            </div>
            <label
              >需求要点或拜访纪要<textarea
                v-model="p.context"
                rows="5"
                placeholder="每行一项。可先凭纪要起草，正式质检需另加招标文件。"
              />
            </label>
            <h3>本项目参考资料</h3>
            <p>
              可用知识 {{ knowledge.length }} 条 ·
              {{ p.demo ? '仅使用模拟库' : '已隔离模拟资料' }}。下方补充资料只用于本项目。
            </p>
            <label class="upload"
              ><Library />添加案例、产品或资费资料<input
                hidden
                type="file"
                multiple
                accept=".txt,.md,.pdf,.docx"
                @change="upload($event, '资料')"
            /></label>
            <div v-for="(m, i) in b.materials" class="rail">
              {{ m.title }}<button @click="b.materials.splice(i, 1)">移除</button>
            </div>
          </section>
          <section class="sheet">
            <div class="rail">
              <h2>招标文件</h2>
              <span class="tag">与质检共用</span
              ><label class="upload"
                ><Upload />上传文件<input
                  type="file"
                  hidden
                  multiple
                  :accept="accept"
                  :disabled="locked(a)"
                  @change="upload($event, '招标')"
              /></label>
            </div>
            <p>支持 PDF、DOCX、TXT、XLSX 和图片。替换或移除会同步到智能质检。</p>
            <p v-if="locked(a)">请先结束当前核验任务再变更文件。</p>
            <div v-for="d in input" :key="d.id" class="tender-item">
              <div class="rail">
                <strong>{{ d.name }} <small>{{ d.rows.length }} 行</small></strong>
                <button :aria-expanded="previewId === d.id" @click="previewId = previewId === d.id ? null : d.id">
                  {{ previewId === d.id ? '收起' : '预览' }}
                </button>
                <button :disabled="locked(a)" @click="$event.currentTarget.nextElementSibling.click()">替换</button>
                <input hidden type="file" :accept="accept" :disabled="locked(a)" @change="upload($event, '招标', d)" />
                <button class="danger" :disabled="locked(a)" @click="updateTender(d)">移除</button>
              </div>
              <div v-if="previewId === d.id" class="quote">
                <div v-for="r in d.rows">{{ r.loc }} · {{ r.text }}</div>
                <span v-if="!d.rows.length">暂无可预览的正文</span>
              </div>
            </div>
            <p class="danger" v-for="d in input.filter((x) => x.warnings.length || !x.rows.length)">
              {{ d.name }} · {{ d.warnings.join('；') || '未读取到正文' }}
            </p>
            <textarea rows="3" placeholder="或粘贴招标条款，每行一项" v-model="paste" />
            <button :disabled="!paste.trim() || locked(a)" @click="add">加入招标文件</button>
            <details>
              <summary>公司模板 · {{ b.template }}</summary>
              <p>
                导入 DOCX 或 TXT
                目录，一行一个章节标题。按下列标准名称匹配内容，自定义章节留待撰写，不复制原排版。
              </p>
              <div class="rail">
                <label class="upload"
                  ><BookOpen />导入目录<input
                    type="file"
                    hidden
                    accept=".docx,.txt"
                    @change="upload($event, '目录')"
                /></label>
                <button
                  @click="
                    () => {
                      b.outline = headings.join('\n')
                      b.template = '标准方案'
                    }
                  "
                >
                  恢复标准目录
                </button>
              </div>
              <textarea rows="8" v-model="b.outline" aria-label="方案目录" />
            </details>
          </section>
        </div>
        <div class="rail end">
          <button @click="emit('audit')">已有投标文件，去质检</button
          ><button class="primary" @click="extract">拆解需求 <ArrowRight /></button>
        </div>
      </template>

      <section v-if="stage === 1" class="sheet">
        <div class="rail">
          <h2>逐条确认</h2>
          <strong>已选 {{ checked }} / {{ p.review.needs.length }}</strong>
          <input placeholder="搜索原文或类别" v-model="keyword" />
          <button @click="lines.forEach((r) => (r.enabled = true))">全选筛选结果</button>
          <button @click="lines.forEach((r) => (r.enabled = false))">取消筛选结果</button>
        </div>
        <p>保留原文，可修订理解和分类。此处取消仅影响方案编制，质检仍依据正式招标文件。</p>
        <div v-if="stale" class="warning">输入已变化，请返回重新拆解。</div>
        <div v-for="r in lines.slice((page - 1) * 20, page * 20)" class="need">
          <div>
            <input type="checkbox" v-model="r.enabled" aria-label="纳入方案" />
            <select v-model="r.kind" aria-label="需求类别">
              <option v-for="t in ['解决方案', '需求应答', '报价', '资费配置']">{{ t }}</option>
            </select>
            <small>{{ r.loc }}</small>
            <p>{{ r.original }}</p>
          </div>
          <div>
            <input v-model="r.title" maxlength="90" aria-label="条款标题" /><textarea
              v-model="r.text"
              rows="2"
              aria-label="核对要求"
            />
          </div>
        </div>
        <div class="rail end">
          <button :disabled="page === 1" @click="page--">上一页</button>{{ page }} /
          {{ Math.ceil(lines.length / 20) || 1
          }}<button :disabled="page * 20 >= lines.length" @click="page++">下一页</button>
          <label v-if="semantic"><input type="checkbox" v-model="useBge" />语义检索</label>
          <button class="primary" :disabled="!checked || stale || !!p.room" @click="generate">
            <Sparkles />确认并生成方案
          </button>
        </div>
        <p v-if="p.room">请先取回并关闭协作室再重新生成。</p>
      </section>

      <template v-if="stage === 2">
        <div class="warning" v-if="outdated(p)">
          输入资料或需求已变化，此稿为旧版，请重新核对、生成后再送检。
        </div>
        <div class="sheet rail">
          <b>{{ p.proposal.method }}</b><span class="tag"
            >{{ p.proposal.parts.length - p.proposal.start }} 条应答</span
          >
          <button
            @click="
              downloadPlan((p.demo ? '模拟 · ' : '') + p.name, p.proposal.parts, p.proposal.method)
            "
          >
            <FileDown />导出 Word
          </button>
          <button @click="p.room ? go(3) : start()">
            <Users />{{ p.room ? '回到协作室' : '发起多人协作' }}
          </button>
          <button
            class="primary"
            :disabled="outdated(p) || locked(a) || !input.length"
            @click="deliver"
          >
            <FileCheck2 />送检逐条应答
          </button>
        </div>
        <details class="sheet" style="padding: 4px 18px">
          <summary>使用公司 Word 模板导出</summary>
          <p>
            请使用可信的 DOCX 模板，正文内的
            {{ placeholders }}
            各占独立一段。也可用全部章节标题分别代替方案正文占位符。页眉、页脚与原样式保留，请核对分页和表格。
          </p>
          <label class="upload"
            >选择模板并生成 Word<input type="file" hidden accept=".docx" @change="exportTemplate"
          /></label>
        </details>
        <div class="desk">
          <div class="sheet toc">
            <button
              v-for="(r, i) in p.proposal.parts"
              :key="i"
              :class="{ on: index === i }"
              @click="
                () => {
                  index = i
                  suggestion = ''
                }
              "
            >
              <small>{{ i + 1 }}</small>{{ r.title }}
            </button>
          </div>
          <div class="sheet" v-if="selection">
            <div class="rail">
              <h2>{{ selection.title }}</h2>
              <span class="tag">{{ index >= p.proposal.start ? '需求映射' : '方案章节' }}</span>
            </div>
            <p class="quote">{{ selection.context }}</p>
            <textarea
              :key="index"
              rows="10"
              aria-label="本地方案正文"
              v-model="selection.text"
              @change="
                () => {
                  edition(p, '修订 · ' + selection.title, author)
                  emit('save')
                }
              "
            />
            <div class="rail">
              <input v-model="author" aria-label="本地编辑人" maxlength="40" placeholder="编辑人" />
              <button
                @click="
                  () => {
                    edition(p, '手动留存', author)
                    emit('save')
                    emit('notify', '版本已保存')
                  }
                "
              >
                <History />留存版本
              </button>
              <button :disabled="outdated(p)" @click="collect"><Check />本段审核入库</button>
            </div>
            <p v-if="p.room" class="warning">
              本页是本地副本。请在协作室提交多人修改，取回后再送检。
            </p>
            <p>
              本地编辑自动保存。请逐项核对引用和承诺，章节摘要与逐条应答分别编辑。送检仅写入逐条应答。
            </p>
            <details v-if="selection.title.includes('总体架构')">
              <summary>本机 AI 辅助起草</summary>
              <p>
                向本机模型提供首章前 1000 字及匹配引用前 1800 字。确认后替换本章，其他章节不变。
              </p>
              <div class="rail">
                <select v-model="mode">
                  <option value="local">本机接口</option>
                  <option value="builtin">内置千问</option></select
                ><input v-if="mode === 'local'" v-model="model" /><button @click="assist">
                  生成架构建议
                </button>
              </div>
              <template v-if="suggestion"
                ><p>{{ suggestion }}</p>
                <button
                  @click="
                    () => {
                      edition(p, '采纳 AI 前', author)
                      selection.text = suggestion
                      p.proposal.method += ' · AI 辅助'
                      suggestion = ''
                      emit('save')
                    }
                  "
                >
                  已核对，采纳建议
                </button></template
              >
            </details>
          </div>
        </div>
      </template>
      <TeamRoom v-if="stage === 3 && p.room" host :room="p.room" @merge="take" @close="close" />
      <div v-if="stage === 4" class="sheet">
        <h2>版本记录 · {{ p.editions.length }}</h2>
        <details v-if="p.roomLog?.length">
          <summary>最近取回的协作记录 · {{ p.roomLog.length }} 条</summary>
          <div v-for="r in p.roomLog">
            <b>V{{ r.version }}　{{ r.title }}　{{ r.author }} · {{ r.role }}</b>
            <p>意见　{{ r.note || '—' }}</p>
            <p class="quote">{{ r.previous }} → {{ r.text }}</p>
          </div>
        </details>
        <p>本地版本保存在此浏览器。取回协作稿时一并保存该室截至本版的修订。</p>
        <details v-for="(v, i) in [...p.editions].reverse()" :key="i">
          <summary>
            V{{ p.editions.length - i }}　{{ v.action }}　{{ v.author }}　{{
              new Date(v.at).toLocaleString()
            }}
          </summary>
          <div class="rail">
            <button @click="downloadPlan(p.name, v.doc.parts, v.doc.method)">导出此版</button
            ><button :disabled="!!p.room" @click="restore(v)">恢复此版</button>
          </div>
          <p class="quote" v-for="r in v.doc.parts">
            <b>{{ r.title }}</b>　{{ r.text }}
          </p>
        </details>
      </div>
    </fieldset>
  </div>
</template>
