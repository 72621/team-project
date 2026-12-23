<script setup>
import Hint from '../Hint.vue'
import { computed, ref, watch } from 'vue'
import { conditionStats, coverageSnapshot, disposition, unitNames } from './phase3/coverageStats.js'
import { supplement } from './coverage.js'
const props = defineProps({
  entries: Array,
  docs: Array,
  snapshot: Object,
  config: Object,
  rules: Array,
  readonly: Boolean,
  incomplete: Boolean,
})
defineEmits(['preview', 'reparse'])
const filter = ref('全部'),
  query = ref(''),
  page = ref(1),
  editor = ref(null),
  selected = ref(null),
  reason = ref(''),
  field = ref('')
const report = computed(() =>
  props.readonly
    ? props.snapshot
    : props.docs
      ? coverageSnapshot(props.docs, props.entries, props.config, true)
      : null
)
const stats = computed(
  () => report.value?.conditions ?? conditionStats(props.entries, !props.readonly)
)
const file = ref(''),
  chapter = ref(''),
  focus = ref(''),
  label = ref('')
const files = computed(() => [...new Set(props.entries.map((e) => e.row.file))])
const chapters = computed(() => [...new Set(props.entries.map((e) => e.row.chapter || '未分章'))])
const blocks = computed(() => report.value?.original.blocks || [])
const labels = computed(() => [...new Set(blocks.value.flatMap((b) => b.labels))])
const filteredBlocks = computed(() =>
  blocks.value.filter((b) => !label.value || b.labels.includes(label.value))
)
const limit = ref(30)
watch(label, () => (limit.value = 30))
const gapNames = { failed: '失败', partial: '部分识别', pending: '待确认', blank: '空白' }
const ratio = (g) => (!g.total ? '—' : Math.round((1000 * g.done) / g.total) / 10 + '%')
const history = computed(() => report.value?.history || props.config?.dispositionHistory || [])

const counts = computed(() => {
  const totals = { 全部: props.entries.length }
  for (const x of props.entries) totals[x.status] = (totals[x.status] || 0) + 1
  return totals
})
const visible = computed(() =>
  props.entries.filter(
    (x) =>
      (!file.value || x.row.file === file.value) &&
      (!chapter.value || (x.row.chapter || '未分章') === chapter.value) &&
      (!focus.value || x[focus.value]) &&
      (filter.value === '全部' || x.status === filter.value) &&
      [x.row.file, x.part, ...x.names].join(' ').includes(query.value.trim())
  )
)
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / 50)))
watch([filter, query, file, chapter, focus], () => (page.value = 1))
watch(pages, (n) => (page.value = Math.min(n, page.value)))
watch(counts, (c) => {
  if (!c[filter.value]) filter.value = '全部'
})
function open(x) {
  selected.value = x
  reason.value = ''
  field.value = ''
  editor.value.showModal()
}
function resolve(exclude) {
  const { key } = selected.value
  if (exclude) disposition(props.config, key, { reason: reason.value })
  else {
    const rule = supplement(selected.value, field.value)
    props.rules.push(rule)
    disposition(props.config, key, { ruleId: rule.id })
  }
  editor.value.close()
}
const labelFor = (k) =>
  ({ 未识别: '待确认要求', 已配置: '已纳入检查', 人工排除: '无需检查', 未全部启用: '部分未检查' })[
    k
  ] || k
</script>
<template>
  <section class="panel coverage">
    <div class="bar">
      <h3>{{ readonly ? '招标要求核验清单' : '招标要求识别清单' }}</h3>
      <button v-if="!readonly" @click="$emit('reparse')">重新提取</button>
    </div>
    <template v-if="report">
      <div class="levels">
        <div>
          <span>01　文件解析</span><b>{{ report.files.length }} 份文件</b
          ><small>各类单元分别统计</small>
        </div>
        <div>
          <span>02　招标原文处理</span
          ><b
            >{{ report.original.done }} / {{ report.original.total }}　{{
              ratio(report.original)
            }}</b
          ><small>待分类 {{ report.original.pending }} 段</small>
        </div>
        <div>
          <span>03　{{ readonly ? '全量条件核验' : '条件配置' }}</span
          ><b>{{ stats.done }} / {{ stats.total }}　{{ stats.percent }}</b
          ><small>已排除 {{ stats.excluded }} 条</small>
        </div>
      </div>
      <details open>
        <summary>解析明细与缺口</summary>
        <div v-for="d in report.files" :key="d.id" class="file-row">
          <div class="bar">
            <strong>{{ d.name }}</strong
            ><span class="tag">{{ d.parser }}</span>
            <span v-if="!d.groups.length">单元总数未知</span>
          </div>
          <div class="bar counters" v-for="g in d.groups" :key="g.kind">
            <b>{{ unitNames[g.kind] }}　{{ g.done }} / {{ g.total ?? '未知' }}　{{ ratio(g) }}</b>
            <span>失败 {{ g.failed }}</span
            ><span>部分识别 {{ g.partial }}</span
            ><span>待确认 {{ g.pending }}</span
            ><span>空白 {{ g.blank }}</span>
          </div>
          <div v-if="d.gaps.length" class="issues">
            <button
              v-for="gap in d.gaps"
              :key="gap.id"
              class="warn"
              @click="$emit('preview', gap.row)"
            >
              {{ gap.row.loc }} · {{ gapNames[gap.status] }} · {{ gap.reason }}
              {{
                gap.row.confidence != null
                  ? ' · 置信度 ' + Math.round(gap.row.confidence * 100) + '%'
                  : ''
              }}
            </button>
          </div>
          <small
            v-for="(w, i) in d.warnings.filter((w) => !d.gaps.some((g) => g.reason.includes(w)))"
            :key="i + ':' + w"
            class="warn"
            >{{ w }}</small
          >
        </div>
      </details>
      <details>
        <summary>原文去向 · 待分类 {{ report.original.pending }} 段</summary>
        <select v-model="label" aria-label="原文分类">
          <option value="">全部分类</option>
          <option v-for="l in labels" :key="l">{{ l }}</option>
        </select>
        <div
          v-for="(b, i) in filteredBlocks.slice(0, limit)"
          :key="b.row.rowId || b.row.file + '|' + b.row.loc + '|' + i"
          class="block"
        >
          <button @click="$emit('preview', b.row)">{{ b.row.file }} · {{ b.row.loc }}</button>
          <b>{{ b.labels.join('、') }}</b> {{ b.row.text }}
        </div>
        <button v-if="filteredBlocks.length > limit" @click="limit += 30">查看更多</button>
      </details>
      <p v-if="report.special">
        专项 · {{ report.special.category }}　{{ report.special.done }} /
        {{ report.special.total }}　{{ report.special.percent }}
      </p>
    </template>
    <small v-else>文件单元与原文处理统计未采集</small>
    <details v-if="history.length">
      <summary>人工处理记录 · {{ history.length }}</summary>
      <div v-for="(entry, i) in history" :key="entry.at + '|' + i" class="block">
        {{ new Date(entry.at).toLocaleString() }} · {{ entry.action }} ·
        {{ entry.reason || entry.ruleId }}
        <span>{{ entries.find((e) => e.key === entry.key)?.part || '来源已更换' }}</span>
      </div>
    </details>
    <div class="meter">
      <b
        >{{ readonly ? '已核验的要求占比' : '已纳入检查的要求占比' }}　{{ stats.percent
        }}<Hint :term="readonly ? '已核验的要求占比' : '已纳入检查的要求占比'"
      /></b>
      <progress :value="stats.done" :max="stats.total || 1" aria-label="覆盖进度" />
      <span
        >{{ stats.done }} / {{ stats.total }} 条件　待确认 {{ stats.open }}　无需检查
        {{ stats.excluded }}</span
      >
    </div>
    <p v-if="incomplete" class="warn">
      有文件解析不完整，以下比例仅统计可读取的条件，不能代表整份标书。
    </p>
    <small
      >按已解析的原文条件计数，无需检查不计入分母。{{
        readonly
          ? '符合与不符合均计作已核验，待确认不计入。'
          : '已纳入检查表示当前检查模式已覆盖，尚未核验。'
      }}</small
    >
    <div class="stats-cards">
      <div class="stat-card">
        <span>要求数</span>
        <strong>{{ props.entries.length }}</strong>
      </div>
      <div class="stat-card">
        <span>明确否决条件</span>
        <strong>{{
          props.entries.filter(
            (x) => /否决|废标|无效投标|投标无效/.test(x.part) && !/不否决|不作为废标/.test(x.part)
          ).length
        }}</strong>
      </div>
      <div class="stat-card">
        <span>评分相关</span>
        <strong>{{
          props.entries.filter((x) => /得分|评分|满分|\d+分(?!钟)/.test(x.part)).length
        }}</strong>
      </div>
      <div class="stat-card">
        <span>必备材料</span>
        <strong>{{
          props.entries.filter((x) => /(必须|须|应|需).{0,8}(提供|提交|出具|附)/.test(x.part))
            .length
        }}</strong>
      </div>
      <div class="stat-card">
        <span>待确认</span>
        <strong>{{ props.entries.filter((x) => x.status === '未识别').length }}</strong>
      </div>
    </div>
    <div class="bar">
      <button
        v-for="(count, label) in counts"
        :key="label"
        :class="{ primary: filter === label }"
        @click="filter = label"
      >
        {{ labelFor(label) }} {{ count }}
      </button>
      <select v-model="file" aria-label="筛选文件">
        <option value="">全部文件</option>
        <option v-for="f in files" :key="f">{{ f }}</option>
      </select>
      <select v-model="chapter" aria-label="筛选章节">
        <option value="">全部章节</option>
        <option v-for="c in chapters" :key="c">{{ c }}</option>
      </select>
      <select v-model="focus" aria-label="筛选要求">
        <option value="">全部要求</option>
        <option value="required">必查项</option>
        <option value="scoring">评分项</option>
      </select>
      <input
        type="search"
        v-model="query"
        placeholder="搜索文件、条件或规则"
        aria-label="检索条款"
      />
    </div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>来源</th>
            <th>原文条件</th>
            <th>审查规则</th>
            <th>覆盖状态</th>
            <th>{{ readonly ? '投标证据' : '处理' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="x in visible.slice((page - 1) * 50, page * 50)" :key="x.key">
            <td>
              <button @click="$emit('preview', x.row)">{{ x.row.file }} · {{ x.row.loc }}</button>
            </td>
            <td>
              <small>{{ x.row.chapter || '未分章' }}</small
              >{{ x.part }}
            </td>
            <td>{{ x.names.join('、') || '—' }}</td>
            <td>
              <strong :class="{ warn: !['已配置', '符合要求', '人工排除'].includes(x.status) }">{{
                labelFor(x.status)
              }}</strong
              ><small>{{ x.reason }}</small>
            </td>
            <td v-if="readonly">
              <button v-for="(ev, i) in x.evidenceRows" :key="i" @click="$emit('preview', ev)">
                {{ ev.file }} · {{ ev.loc }}</button
              ><span v-if="!x.evidenceRows?.length">{{ x.evidence.join('；') || '—' }}</span>
            </td>
            <td v-else>
              <button v-if="x.status === '未识别'" @click="open(x)">人工处理</button>
              <button v-else-if="x.status === '人工排除'" @click="disposition(config, x.key, null)">
                撤销排除
              </button>
              <span v-else>在质检范围设置中编辑</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="!visible.length">{{ entries.length ? '没有匹配的条件' : '请先上传招标文件' }}</p>
    <div class="bar" v-if="pages > 1">
      <button :disabled="page === 1" @click="page--">上一页</button>{{ page }} / {{ pages
      }}<button :disabled="page === pages" @click="page++">下一页</button>
    </div>
    <dialog ref="editor">
      <h3>核对待确认要求</h3>
      <p>{{ selected?.part }}</p>
      <label>补充检查字段<input v-model="field" placeholder="例如，驻场人数" /></label>
      <button :disabled="!field.trim()" @click="resolve(false)">确认为自定义规则</button>
      <label>或填写排除原因<input v-model="reason" placeholder="例如，仅为封面说明" /></label>
      <button :disabled="!reason.trim()" @click="resolve(true)">确认排除</button>
      <button @click="editor.close()">取消</button>
    </dialog>
  </section>
</template>
<style scoped>
.meter {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  background: #eef5ff;
  padding: 14px;
  border-radius: 10px;
  color: #174779;
}
.meter progress {
  flex: 1;
  min-width: 120px;
  accent-color: #1766cb;
  height: 14px;
}

.coverage {
  min-width: 0;
}
.coverage table {
  width: 100%;
  min-width: 740px;
  table-layout: fixed;
}
.coverage th:nth-child(2) {
  width: 32%;
}
.coverage td,
.coverage button {
  white-space: normal;
  overflow-wrap: anywhere;
}
.coverage small,
.coverage label {
  display: block;
  margin: 8px 0;
}
.coverage .warn {
  color: #a13d08;
}
.coverage dialog {
  max-width: min(460px, 90vw);
  border: 1px solid #cedbec;
  border-radius: 15px;
  padding: 24px;
}
.coverage dialog::backdrop {
  background: #11284266;
}
.stats-cards {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 12px 0;
}
.stat-card {
  flex: 1;
  min-width: 90px;
  background: #f5f8fd;
  border: 1px solid #dbe5f1;
  border-radius: 8px;
  padding: 8px 10px;
  text-align: center;
  color: #174779;
}
.stat-card span {
  display: block;
  font-size: 12px;
  margin-bottom: 4px;
}
.stat-card strong {
  font-size: 18px;
}
.levels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 10px;
  margin: 16px 0;
}
.levels > div {
  background: #f1f6fc;
  border-radius: 10px;
  padding: 12px 16px;
  color: #365375;
}
.levels b {
  display: block;
  color: #124d9e;
  font-size: 20px;
  margin-top: 4px;
}
.levels small {
  margin: 2px 0;
}
details {
  border: 1px solid #dee7f1;
  border-radius: 9px;
  margin: 12px 0;
  padding: 10px 14px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.file-row,
.block {
  border-top: 1px solid #e8edf4;
  margin-top: 10px;
  padding-top: 10px;
}
.counters {
  font-size: 13px;
  color: #475c77;
}
.tag {
  font-size: 12px;
  color: #215390;
  background: #e9f2ff;
  border-radius: 5px;
  padding: 2px 6px;
}
.issues {
  display: flex;
  flex-wrap: wrap;
  max-height: 190px;
  overflow: auto;
  gap: 6px;
  margin-top: 7px;
}
.issues button {
  background: #fff7e8;
  border-color: #f4dec0;
  font-size: 13px;
  text-align: left;
}
.coverage select {
  max-width: 100%;
  margin: 6px 0;
}
.coverage .scroll {
  overflow: auto;
}
.block b {
  margin: 0 8px;
}
</style>
