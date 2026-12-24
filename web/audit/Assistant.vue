<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { api, blocks, defaultModels, review, signature } from './ai.js'
const props = defineProps({ state: Object, library: Array })
const emit = defineEmits(['preview', 'run'])
const ai = props.state.ai
const config = ai.config
const service = ref(null),
  note = ref(''),
  permission = ref(false),
  busy = ref(false),
  query = ref(''),
  filter = ref('全部'),
  page = ref(1)
const stage = computed(() => ai.job?.stage)
const locked = computed(() => busy.value || ['running', 'queued', 'paused'].includes(ai.job?.state))
const data = computed(() => blocks(props.state.docs))
const docs = computed(
  () => new Map([...data.value.tender, ...data.value.bid].map((r) => [r.id, r]))
)
const selected = computed(() => ai.drafts.filter((d) => d.confirmed))
const displayed = computed(() =>
  ai.drafts.filter(
    (d) =>
      [d.name, d.quote].join('').includes(query.value) &&
      (filter.value === '全部' ||
        (filter.value === '未确认' && !d.confirmed) ||
        (filter.value === '待复核' && find(d) && !find(d).review))
  )
)
const find = (d) => ai.results.find((x) => x.inputId === d.id)
const pages = computed(() => Math.max(1, Math.ceil(displayed.value.length / 12)))
const stats = computed(() => ai.job?.stats)
watch([query, filter], () => (page.value = 1))
watch(pages, (p) => (page.value = Math.min(page.value, p)))
const modes = { rules: '基础规则', builtin: '内置千问', local: '本机接口', online: '在线模型' }
const labels = {
  queued: '排队',
  running: '执行中',
  paused: '已暂停',
  cancelled: '已取消',
  failed: '失败',
  done: '完成',
}
let stream
function close() {
  stream?.close()
  stream = null
}
onBeforeUnmount(close)
watch(
  () => ai.job?.id,
  () => {
    if (!ai.job) close()
  }
)
async function act(fn) {
  busy.value = true
  note.value = ''
  try {
    await fn()
  } catch (e) {
    note.value = e.message
  } finally {
    busy.value = false
  }
}
async function connect() {
  service.value = await api('config')
}
async function reconnect() {
  await connect()
  if (
    ai.job &&
    (['queued', 'running', 'paused'].includes(ai.job.state) ||
      (ai.job.state === 'done' && !ai.job.stats))
  )
    listen(ai.job.id)
}
onMounted(() => act(reconnect))
function detach() {
  if (
    !confirm(
      '解除关联后将无法在此项目查看该任务进度。后台可能仍在运行，在线任务可能继续计费。确定解除关联？'
    )
  )
    return
  close()
  ai.job = null
  props.state.dirty = true
  note.value = '已解除关联，未取消后台任务'
}
function settings() {
  if (config.mode === 'online' && !permission.value) throw Error('在线模式需本次授权')
  const value = { ...config, authorize: config.mode === 'online' && permission.value }
  permission.value = false
  return value
}
function listen(id) {
  close()
  stream = new EventSource('/ai/tasks/' + id + '/events')
  stream.onerror = () => {
    close()
    note.value = '任务连接中断，可重新连接查看后台进度'
  }
  stream.onmessage = async (e) => {
    const job = ai.job
    if (!job || job.id !== id) return
    const info = JSON.parse(e.data)
    Object.assign(job, info)
    if (info.active || ['queued', 'running'].includes(info.state)) return
    close()
    if (info.state !== 'done') {
      note.value = info.error || ''
      return
    }
    await act(async () => {
      const { items } = await api('tasks/' + id)
      if (ai.job?.id !== id || job.signature !== signature(props.state.docs)) return
      const sum = (fn) => items.reduce((s, x) => s + fn(x), 0)
      job.stats = {
        errors: sum((x) => Number(!!x.error)),
        cached: sum((x) => Number(x.cached)),
        tokens: sum((x) => x.usage[0] + x.usage[1]),
        cost: sum((x) => x.cost).toFixed(6),
        warning: items.find((x) => x.warning)?.warning,
      }
      if (job.stage === 'extract') {
        const byId = new Map(ai.drafts.map((d) => [d.id, d]))
        ai.drafts = items.map((x) =>
          byId.get(x.inputId)?.confirmed ? byId.get(x.inputId) : { ...x.draft, error: x.error }
        )
      } else {
        ai.needsReview = false
        const prior = new Map(ai.results.map((x) => [x.inputId, x]))
        ai.results = items.map((x) =>
          prior.get(x.inputId)?.review
            ? prior.get(x.inputId)
            : {
                ...x,
                status: x.decision.status,
                reason: '',
                ids: [...x.decision.evidenceIds],
                history: [],
              }
        )
      }
      page.value = 1
    })
  }
}
async function launch(type) {
  const extracting = type === 'extract'
  if (!data.value.tender.length) throw Error('请先上传招标文件')
  if (!extracting && (!selected.value.length || !data.value.bid.length))
    throw Error('请确认条款并上传投标材料')
  if (
    !extracting &&
    ai.results.some((x) => x.review) &&
    !confirm('重新核验将替换当前建议，复核历史与已生成报告保留。')
  )
    return
  if (extracting && ai.drafts.length && !confirm('重新提取将替换本次草稿，已保存报告不受影响。'))
    return
  const sig = signature(props.state.docs)
  const { id } = await api('tasks', {
    config: settings(),
    stage: type,
    tender: data.value.tender,
    bid: extracting ? [] : data.value.bid,
    requirements: extracting ? [] : selected.value,
  })
  if (sig !== signature(props.state.docs)) {
    await api('tasks/' + id + '/cancel', {})
    return
  }
  props.state.dirty = true
  if (extracting) ai.drafts = []
  ai.results = []
  ai.job = {
    id,
    stage: type,
    signature: sig,
    state: 'queued',
    done: 0,
    total: 0,
    mode: config.mode,
  }
  listen(id)
}
async function control(action) {
  const job = ai.job
  if (['resume', 'retry'].includes(action) && job.mode === 'online' && !permission.value)
    throw Error('请重新授权在线任务')
  const auth = permission.value
  permission.value = false
  const info = await api('tasks/' + job.id + '/' + action + '?authorize=' + auth, {})
  if (job.id === ai.job?.id) {
    Object.assign(job, info)
    listen(job.id)
  }
}
function changed(d) {
  props.state.dirty = true
  d.confirmed = false
  ai.results = []
}
function confirmDraft(d) {
  if (!docs.value.get(d.sourceId)?.text.includes(d.quote) || !d.quote.trim())
    throw Error('引用须逐字来自本条原文')
  if (!d.name.trim() || !d.conditions.length || d.conditions.some((c) => !c.trim()))
    throw Error('请补齐条件名称与内容')
  if (d.veto && !/否决|投标无效|无效投标|废标|不予受理/.test(d.quote))
    throw Error('未在引用中找到明确否决依据')
  if (d.formula.kind === '阶梯')
    d.formula.tiers = JSON.parse(d.tierText ?? JSON.stringify(d.formula.tiers))
  if (d.formula.kind !== '不计分' && !(d.formula.maximum > 0)) throw Error('请核对原文满分')
  props.state.dirty = true
  d.confirmed = !d.confirmed
  ai.results = []
}
function record(x) {
  const decision = review(x, x.status, x.reason, x.ids)
  props.state.dirty = true
  x.review = decision
  x.history.push(decision)
  ai.history.push({ job: ai.job.id, inputId: x.inputId, ...decision })
  note.value = '人工复核已记录'
}
function saveRule(d) {
  props.library.push({
    id: crypto.randomUUID(),
    name: d.name,
    category: '技术',
    priority: '重点',
    scope: '全部',
    standard: d.quote,
    fields: d.conditions.join(','),
    enabled: false,
    origin: '自定义',
    source: null,
    owner: '历史经验',
    version: 1,
    reference: '人工复核 · ' + d.name,
    note: d.exception,
  })
  note.value = '已保存为本地经验规则，默认停用'
}
function test() {
  return act(async () => (note.value = (await api('test', settings())).status))
}
</script>
<template>
  <section class="assistant panel">
    <header>
      <div>
        <h3>AI 审查工作台</h3>
        <small>提取要求 → 人工确认 → 检索证据 → 复核并生成报告</small>
      </div>
      <button @click="act(reconnect)">重新连接</button>
    </header>
    <p v-if="note" role="status">{{ note }}</p>
    <button v-if="locked && !busy && (!service || note)" @click="detach">解除任务关联</button>
    <p v-if="!service">本机增强服务未连接。请使用项目的第二阶段启动脚本，或继续使用基础质检。</p>
    <template v-else>
      <p v-if="state.docs.some((d) => d.warnings.length)" role="status">
        存在解析警告。请先在文件上传步骤核对未识别内容，报告不会将缺证项判为通过。
      </p>
      <p v-if="ai.needsReview" role="status">
        投标材料已更新，已保留招标条件。重新核验会复用未变化的模型输入，原结论不会自动沿用。
      </p>
      <details open class="settings">
        <summary>
          模型与资源 · {{ modes[config.mode] }} ·
          {{ service.vectors && config.vectors ? 'BGE + BM25' : 'BM25' }} ·
          {{ service.rerank ? '本地重排模型' : '词项融合重排' }}
        </summary>
        <fieldset :disabled="locked" class="options">
          <label
            >运行方式<select
              v-model="config.mode"
              @change="config.model = defaultModels[$event.target.value] || ''"
            >
              <option value="rules">基础规则与检索</option>
              <option value="builtin" :disabled="!service.builtin">内置千问</option>
              <option value="local">本机兼容接口</option>
              <option value="online" :disabled="!service.online">在线模型</option>
            </select></label
          >
          <label v-if="['local', 'online'].includes(config.mode)"
            >模型名称<input v-model="config.model" placeholder="服务端模型 ID"
          /></label>
          <label
            >并发上限<input type="number" min="1" max="4" v-model.number="config.concurrency"
          /></label>
          <label
            >重试次数<input type="number" min="0" max="3" v-model.number="config.retries"
          /></label>
          <label
            >接口超时（秒）<input type="number" min="5" max="300" v-model.number="config.timeout"
          /></label>
          <label
            >输入单价 / 百万 Token<input type="number" min="0" v-model.number="config.inputPrice"
          /></label>
          <label
            >输出单价 / 百万 Token<input type="number" min="0" v-model.number="config.outputPrice"
          /></label>
          <label><input type="checkbox" v-model="config.vectors" />向量检索</label
          ><button @click="test">测试连接与推理</button>
        </fieldset>
        <p v-if="service[config.mode] && config.mode !== 'builtin'">
          接口地址 {{ service[config.mode] }} · 地址与密钥仅由后端环境配置
        </p>
        <p v-if="config.mode === 'builtin'">内置模型串行推理，暂停和取消在当前推理结束后生效。</p>
        <label v-if="config.mode === 'online' || ai.job?.mode === 'online'"
          ><input
            type="checkbox"
            v-model="permission"
          />我授权本次将相关招标条款和候选投标片段发送至配置的在线服务</label
        >
      </details>
      <header>
        <span
          >招标 {{ data.tender.length }} 段 · 投标 {{ data.bid.length }} 段 · 已确认
          {{ selected.length }} / {{ ai.drafts.length }}</span
        >
        <button :disabled="locked" @click="act(() => launch('extract'))">提取条款</button>
        <button
          :disabled="locked || !selected.length"
          class="primary"
          @click="act(() => launch('verify'))"
        >
          核验已确认条款
        </button>
        <button :disabled="locked || !ai.results.length" @click="emit('run')">
          确认范围并合入全量质检
        </button>
      </header>
      <div v-if="ai.job" class="task">
        <header>
          {{ stage === 'extract' ? '条款提取' : '证据核验' }} · {{ labels[ai.job.state] }}
          {{ ai.job.done }} / {{ ai.job.total }}
          <progress :value="ai.job.done" :max="ai.job.total || 1" />
          <button v-if="ai.job.state === 'running'" @click="act(() => control('pause'))">
            暂停
          </button>
          <button v-if="ai.job.state === 'paused'" @click="act(() => control('resume'))">
            继续
          </button>
          <button v-if="locked" @click="act(() => control('cancel'))">取消任务</button>
          <button
            v-if="ai.job.state === 'failed' || stats?.errors"
            @click="act(() => control('retry'))"
          >
            重试失败项
          </button>
          <button v-if="locked" @click="listen(ai.job.id)">刷新进度</button>
        </header>
        <small v-if="stats"
          >失败 {{ stats.errors }} · 缓存命中 {{ stats.cached }} · {{ stats.tokens }} Token ·
          按配置单价估算 {{ stats.cost }} {{ stats.warning }}</small
        >
      </div>
      <header>
        <input type="search" v-model="query" placeholder="搜索条件或原文" /><select
          v-model="filter"
        >
          <option>全部</option>
          <option>未确认</option>
          <option>待复核</option>
        </select>
        <button :disabled="page <= 1" @click="page--">上一页</button>{{ page }} / {{ pages
        }}<button :disabled="page >= pages" @click="page++">下一页</button>
      </header>
      <article v-for="d in displayed.slice((page - 1) * 12, page * 12)" :key="d.id">
        <header>
          <b>{{ d.name }}</b><span
            >{{ d.confirmed ? '已确认' : '待确认' }} {{ d.veto ? '· 涉及否决依据' : '' }}</span
          ><button @click="emit('preview', docs.get(d.sourceId))">
            {{ docs.get(d.sourceId)?.file }} · {{ docs.get(d.sourceId)?.loc }}
          </button>
        </header>
        <blockquote>{{ d.quote }}</blockquote>
        <p v-if="d.error" role="alert">{{ d.error }}，已保留原文供人工拆解。</p>
        <fieldset :disabled="locked">
          <details :open="!d.confirmed">
            <summary>编辑审查条件及评分公式</summary>
            <div class="options" @input="changed(d)">
              <label>名称<input v-model="d.name" /></label>
              <label
                >条件关系<select v-model="d.logic">
                  <option>AND</option>
                  <option>OR</option>
                  <option>NOT</option>
                </select></label
              >
              <label
                >检查条件（每行一项）<textarea
                  :value="d.conditions.join('\n')"
                  @input="d.conditions = $event.target.value.split('\n')"
                ></textarea>
              </label>
              <label
                >证明清单（每行一项）<textarea
                  :value="d.proof.join('\n')"
                  @input="d.proof = $event.target.value.split('\n').filter(Boolean)"
                ></textarea>
              </label>
              <label>例外<input v-model="d.exception" /></label>
              <label>引用原文<textarea v-model="d.quote"></textarea></label>
              <label><input type="checkbox" v-model="d.veto" /> 有明确否决依据</label>
              <label
                >评分方式<select v-model="d.formula.kind">
                  <option v-for="s in ['不计分', '累加', '条件', '阶梯', '主观', '扣分']" :key="s">
                    {{ s }}
                  </option>
                </select></label
              >
              <label v-if="d.formula.kind !== '不计分'"
                >最高分<input type="number" min="0" v-model.number="d.formula.maximum"
              /></label>
              <label v-if="['累加', '扣分'].includes(d.formula.kind)"
                >每项分值<input type="number" v-model.number="d.formula.unit"
              /></label>
              <label v-if="d.formula.kind === '主观'"
                >区间下限<input type="number" v-model.number="d.formula.lower"
              /></label>
              <label v-if="d.formula.kind === '阶梯'"
                >档位 [数量,分值]<input
                  :value="d.tierText ?? JSON.stringify(d.formula.tiers)"
                  @input="d.tierText = $event.target.value"
              /></label>
            </div>
          </details>
          <button @click="act(() => confirmDraft(d))">
            {{ d.confirmed ? '撤销确认' : '确认条件' }}
          </button>
          <button v-if="d.confirmed" @click="saveRule(d)">存为本地经验</button>
          <div
            v-for="x in ai.results.filter((x) => x.inputId === d.id)"
            :key="x.inputId"
            class="decision"
          >
            <b>{{ x.review ? '人工复核 · ' + x.review.status : '建议 · ' + x.decision.status }}</b>
            <details v-if="x.modelDecision && x.modelDecision.reason !== x.decision.reason">
              <summary>查看模型原始建议与规则校正</summary>
              {{ x.modelDecision.status }} · {{ x.modelDecision.reason }}
            </details>
            <p v-if="x.decision.count != null">
              模型提取数量 {{ x.decision.count }}，请逐项核实证明和数量后确认评分。
            </p>
            <p>{{ x.error }} {{ x.decision.reason }} {{ x.decision.advice }}</p>
            <p v-if="x.score">
              预估 {{ x.score.value ?? (x.score.range || '待核实') }} / {{ x.score.max }} · 可提升
              {{ x.score.gap ?? '待核实' }}
            </p>
            <p>候选证据 · 勾选实际依据后记录人工结论</p>
            <div v-for="id in x.candidates" :key="id" class="candidate">
              <input type="checkbox" v-model="x.ids" :value="id" :aria-label="id" /><button
                @click="emit('preview', docs.get(id))"
              >
                {{ id }} · {{ docs.get(id)?.file }} · {{ docs.get(id)?.loc }}</button
              ><span>{{ docs.get(id)?.text }}</span>
            </div>
            <header>
              <select v-model="x.status">
                <option v-for="s in ['符合要求', '不符合要求', '证据不足', '待人工确认']" :key="s">
                  {{ s }}
                </option></select
              ><input v-model="x.reason" placeholder="人工复核依据" /><button
                @click="act(() => record(x))"
              >
                保存人工结论
              </button>
            </header>
            <small v-for="h in x.history" :key="h.time"
              >{{ new Date(h.time).toLocaleString() }} · {{ h.status }} · {{ h.reason }} ·
              {{ h.evidenceIds.join('、') }}</small
            >
          </div>
        </fieldset>
      </article>
      <details v-if="ai.history.length">
        <summary>人工复核历史 · {{ ai.history.length }}</summary>
        <p v-for="(h, i) in ai.history" :key="i">
          {{ new Date(h.time).toLocaleString() }} · {{ h.inputId }} · {{ h.status }} ·
          {{ h.reason }} · {{ h.evidenceIds.join('、') }}
        </p>
      </details>
    </template>
  </section>
</template>
<style scoped>
.assistant {
  display: grid;
  gap: 16px;
  color: #193555;
}
header,
.candidate {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
header > :first-child {
  margin-right: auto;
}
article,
.settings,
.task {
  border: 1px solid #d2dfef;
  border-radius: 12px;
  padding: 16px;
}
fieldset {
  border: none;
  padding: 0;
  min-width: 0;
}
.options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
  gap: 14px;
  margin: 12px 0;
}
label,
small {
  display: block;
  font-size: 13px;
  line-height: 1.7;
}
label :is(select, textarea, input:not([type='checkbox'])) {
  display: block;
  width: 100%;
  box-sizing: border-box;
}
summary {
  cursor: pointer;
  font-weight: 600;
  margin-bottom: 10px;
}
blockquote,
.decision,
.task {
  margin: 10px 0;
  padding: 14px;
  background: #eef6ff;
  border-radius: 8px;
}
.candidate {
  border-top: 1px solid #d0dfed;
  padding: 10px 0;
}
.candidate span {
  flex: 1 1 320px;
  overflow-wrap: anywhere;
}
p[role] {
  background: #fff4df;
  color: #80430b;
  padding: 10px;
}
button {
  margin: 3px;
}
progress {
  flex: 1;
  accent-color: #1260ce;
}
</style>
