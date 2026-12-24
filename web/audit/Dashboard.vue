<template>
  <div class="v2 dashboard">
    <section v-if="!nonDemo.length" class="panel empty-dashboard">
      <div class="empty-icon" aria-hidden="true">⌁</div>
      <div>
        <h2>从一个项目开始</h2>
        <p>上传招标文件和投标文件后，系统会按步骤提取要求、检查风险并生成报告。</p>
        <div class="bar empty-actions">
          <button class="primary" @click="$emit('create')">新建质检项目</button>
          <button @click="$emit('demo')">先看一个示例</button>
        </div>
      </div>
    </section>

    <template v-else>
      <details v-if="riskTotal" class="panel risk-alert">
        <summary>
          <strong
            ><ShieldAlert :size="19" />{{
              riskProjects.length === 1
                ? riskProjects[0].project.name
                : riskProjects.length + ' 个项目'
            }}
            有 {{ riskTotal }} 项废标风险待复核</strong
          >
          <span class="show-risk">查看废标风险</span><span class="hide-risk">收起风险</span>
        </summary>
        <div v-for="{ project, items } in riskProjects" :key="project.id" class="risk-project">
          <div class="split">
            <b>{{ project.name }} · {{ items.length }} 项</b>
            <button @click="$emit('report', project)">查看质检报告</button>
          </div>
          <ul>
            <li v-for="(item, i) in items" :key="i">
              {{ item.rule?.name || '废标项' }} · {{ item.status }}
            </li>
          </ul>
        </div>
      </details>
      <section class="panel overview">
        <div class="split">
          <h2>最近项目</h2>
          <button class="all-link" @click="$emit('all')">全部项目 ›</button>
        </div>
        <div class="split latest">
          <FileText :size="23" />
          <div>
            <strong>{{ latestProject.name }}</strong>
            <div class="muted">
              {{ stageText(latestProject.stage) }} · {{ formatTime(latestProject.updated) }}
            </div>
          </div>
          <button
            v-if="latestProject.raw.audit2?.runs?.length"
            @click="$emit('report', latestProject.raw)"
          >
            查看质检报告
          </button>
          <button v-else @click="$emit('open', latestProject.raw)">继续项目</button>
        </div>
        <h3>全部项目概览</h3>

        <div class="metrics-grid">
          <div class="metric-card" v-for="m in metrics" :key="m.label">
            <div class="metric-value" :class="m.tone">{{ m.value.toLocaleString('zh-CN') }}</div>
            <div class="metric-label muted">{{ m.label }}<Hint :term="m.label" /></div>
          </div>
        </div>
      </section>
      <details class="panel time-fold">
        <summary><Clock3 :size="18" /> 业务工时</summary>
        <section class="time-report">
          <div v-if="versions.length" class="bar">
            <label
              >工时版本
              <select v-model="selected" aria-label="工时版本">
                <option value="">最近正式版本</option>
                <option v-for="v in versions" :key="v.key" :value="v.key">
                  {{ v.name }} · V{{ v.number }}
                </option>
              </select>
            </label>
            <span class="muted">{{ current.name }} · V{{ current.number }} · 只读快照</span>
          </div>
          <TimePanel readonly :snapshot="current?.time" />
        </section>
      </details>
      <details class="panel more-fold">
        <summary>风险分布、重点问题与项目明细</summary>
        <!-- 风险分布 + 占比 + 趋势 -->
        <section class="panel risk-layout">
          <div class="risk-block">
            <div class="block-title">最新风险六类分布</div>
            <div class="risk-chips">
              <span v-for="r in riskDist" :key="r.label" class="chip">
                <span class="dot" :style="{ background: r.color }"></span>
                {{ r.label }} {{ r.count }}<Hint :term="r.label" />
              </span>
            </div>
          </div>
          <div class="risk-block">
            <div class="block-title">高/中/低占比</div>
            <div class="level-bars">
              <div class="level-row" v-for="lv in levelDist" :key="lv.label">
                <span class="level-label">{{ lv.label }}</span>
                <span class="bar-track"
                  ><span
                    class="bar-fill"
                    :style="{ width: lv.percent, background: lv.color }"
                  ></span
                ></span>
                <span class="muted">{{ lv.percent }}</span>
              </div>
            </div>
          </div>
          <div class="risk-block">
            <div class="block-title">引擎运行耗时（秒）</div>
            <div class="trend" v-if="durationTrend.length">
              <span
                v-for="(d, i) in durationTrend"
                :key="i"
                class="trend-bar"
                :style="{ height: d.height + '%', background: '#2f6fed' }"
                :title="d.seconds + '秒'"
              ></span>
            </div>
            <div v-else class="muted">暂无数据</div>
          </div>
        </section>

        <!-- 重点问题 + 最近项目表 -->
        <section class="panel focus-section">
          <div class="focus-list">
            <div class="block-title">重点问题（最新待处理）</div>
            <div v-if="topIssues.length" class="issue-list">
              <div v-for="issue in topIssues" :key="issue.key" class="issue-item">
                <span class="badge" :class="issue.level">{{ issue.level }}</span>
                <span class="issue-title">{{ issue.rule.name }}</span>
                <span class="muted">{{ issue.project }}</span>
              </div>
            </div>
            <div v-else class="muted">暂无待处理问题</div>
          </div>
        </section>

        <section class="panel table-section">
          <div class="block-title">最近项目</div>
          <table class="base-table">
            <thead>
              <tr>
                <th>项目名称</th>
                <th>类型</th>
                <th>阶段</th>
                <th>进度</th>
                <th>废标数</th>
                <th>扣分风险数</th>
                <th>得分</th>
                <th>更新时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in recentProjects" :key="p.id">
                <td>{{ p.name }}</td>
                <td>{{ p.industry || '—' }}</td>
                <td>
                  <span class="badge stage">{{ stageText(p.stage) }}</span>
                </td>
                <td>{{ p.progress }}</td>
                <td class="text-danger">{{ p.failCount || 0 }}</td>
                <td class="text-warning">{{ p.riskCount || 0 }}</td>
                <td>{{ p.scoreText }}</td>
                <td class="muted">{{ formatTime(p.updated) }}</td>
                <td><button class="primary" @click="$emit('open', p.raw)">打开</button></td>
              </tr>
              <tr v-if="!recentProjects.length">
                <td colspan="9" class="muted empty">暂无真实项目</td>
              </tr>
            </tbody>
          </table>
        </section>
      </details>
    </template>
  </div>
</template>

<script setup>
import { ShieldAlert, Clock3, FileText } from 'lucide-vue-next'
import Hint from '../Hint.vue'
import { computed, ref } from 'vue'
import TimePanel from './phase3/TimePanel.vue'
import { actual, total, rate, pending } from './metrics.js'

const props = defineProps({
  projects: { type: Array, required: true },
  library: { type: Array, required: true },
})
const emit = defineEmits(['open', 'create', 'demo', 'all', 'report'])

const nonDemo = computed(() => props.projects.filter((p) => !p.demo))

const selected = ref('')
const versions = computed(() =>
  nonDemo.value
    .flatMap((p) =>
      (p.audit2?.runs || []).map((r, i) => {
        const t = r.phase3?.time
        return {
          name: p.name,
          number: i + 1,
          key: JSON.stringify([p.id, i]),
          date: r.date,
          time: t && !t.demo && t.projectId === p.id && t.version === i + 1 ? t : undefined,
        }
      })
    )
    .sort((a, b) => (b.date || 0) - (a.date || 0))
)
const current = computed(
  () => versions.value.find((v) => v.key === selected.value) || versions.value[0]
)

const riskProjects = computed(() =>
  nonDemo.value
    .map((project) => ({
      project,
      items: (project.audit2?.runs?.at(-1)?.items || []).filter(
        (i) => i.category === '废标项' && pending(i)
      ),
    }))
    .filter((group) => group.items.length)
)
const riskTotal = computed(() => riskProjects.value.reduce((n, group) => n + group.items.length, 0))

const metrics = computed(() => {
  const prj = nonDemo.value
  const runCount = prj.reduce((s, p) => s + (p.audit2?.runs?.length || 0), 0)
  const issueCount = prj.reduce((s, p) => {
    const latest = p.audit2?.runs?.slice(-1)[0]
    return s + (latest?.items?.filter((i) => pending(i)).length || 0)
  }, 0)
  const completion = computed(() => {
    const diffs = prj.map((p) => p.audit2?.runs?.slice(-1)[0]?.diff).filter(Boolean)
    if (!diffs.length) return '—'
    const fixed = diffs.reduce((s, d) => s + (d.fixed?.length || 0), 0)
    const remain = diffs.reduce((s, d) => s + (d.remain?.length || 0), 0)
    const added = diffs.reduce((s, d) => s + (d.added?.length || 0), 0)
    const unknown = diffs.reduce((s, d) => s + (d.unknown?.length || 0), 0)
    const totalD = fixed + remain + unknown
    if (!totalD) return '—'
    return Math.round((fixed / totalD) * 100) + '%'
  })
  return [
    { label: '待处理问题', value: issueCount },
    { label: '废标风险', value: riskTotal.value, tone: riskTotal.value ? 'red' : '' },
    { label: '整改完成率', value: completion.value },
    { label: '质检次数', value: runCount },
    { label: '真实项目', value: prj.length },
    { label: '已沉淀规则', value: props.library.length },
  ]
})

const riskDist = computed(() => {
  const latestItems = nonDemo.value.flatMap((p) => p.audit2?.runs?.slice(-1)[0]?.items || [])
  const cats = ['废标项', '负偏离', '评分点可见性', '最高分档', '跨册一致性', '文字质量']
  const colors = ['#e74c3c', '#e67e22', '#f39c12', '#2f6fed', '#8e44ad', '#16a085']
  return cats.map((c, i) => ({
    label: c,
    count: latestItems.filter((it) => it.category === c && pending(it)).length,
    color: colors[i],
  }))
})

const levelDist = computed(() => {
  const latestItems = nonDemo.value
    .flatMap((p) => p.audit2?.runs?.slice(-1)[0]?.items || [])
    .filter((i) => pending(i))
  const totalCount = latestItems.length
  const lv = [
    { label: '高', key: '高', color: '#e74c3c' },
    { label: '中', key: '中', color: '#f39c12' },
    { label: '低', key: '低', color: '#2f6fed' },
  ]
  return lv.map((l) => {
    const cnt = latestItems.filter((i) => i.level === l.key).length
    return {
      label: l.label,
      count: cnt,
      percent: totalCount ? Math.round((cnt / totalCount) * 100) + '%' : '0%',
      color: l.color,
    }
  })
})

const durationTrend = computed(() => {
  const runs = nonDemo.value
    .flatMap((p) => p.audit2?.runs || [])
    .filter((r) => Number.isFinite(r.duration) && r.duration >= 0)
    .sort((a, b) => (a.date || 0) - (b.date || 0))
    .slice(-8)
  if (!runs.length) return []
  const max = Math.max(...runs.map((r) => r.duration || 0)) || 1
  return runs.map((r) => ({ seconds: r.duration, height: Math.max(2, (r.duration / max) * 100) }))
})

const topIssues = computed(() => {
  const all = []
  nonDemo.value.forEach((p) => {
    const latest = p.audit2?.runs?.slice(-1)[0]
    latest?.items?.forEach((it) => {
      if (pending(it)) all.push({ ...it, project: p.name })
    })
  })
  all.sort((a, b) => (a.level === '高' ? -1 : 1) - (b.level === '高' ? -1 : 1))
  return all.slice(0, 6)
})

const recentProjects = computed(() => {
  return nonDemo.value
    .slice()
    .sort((a, b) => (b.updated || 0) - (a.updated || 0))
    .slice(0, 5)
    .map((p) => {
      const latest = p.audit2?.runs?.slice(-1)[0]
      const failCount =
        latest?.items?.filter((i) => i.category === '废标项' && pending(i)).length || 0
      const riskCount =
        latest?.items.filter((i) => pending(i) && ['评分点可见性', '最高分档'].includes(i.category))
          .length || 0
      const scoreText = latest?.scores?.length
        ? total(latest.scores) === '无法计算'
          ? '—'
          : total(latest.scores)
        : '—'
      const stage = p.audit2?.step ?? 0
      return {
        id: p.id,
        name: p.name,
        industry: p.industry,
        stage,

        progress: stage + 1 + ' / 7',
        failCount,
        riskCount,
        scoreText,
        updated: p.updated,
        raw: p,
      }
    })
})

const latestProject = computed(() => recentProjects.value[0])

function stageText(stage) {
  const map = ['上传', '解析', '规则', '质检', '评标', '报告', '复核']
  return map[stage] || '—'
}

function formatTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
</script>

<style scoped>
.time-report {
  min-width: 0;
}
.time-report select {
  max-width: 100%;
}
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 0;
  margin-top: 18px;
  font-size: 13px;
  color: #1a2b4a;
}

.panel {
  background: #ffffff;
  border-radius: 12px;
  padding: 16px;
  box-shadow: 0 2px 8px rgba(0, 40, 100, 0.06);
  border: 1px solid #e3ecf7;
}

.empty-dashboard {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 28px 24px;
  background: linear-gradient(120deg, #ffffff, #f4f8ff);
}

.empty-icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: #e8f1ff;
  color: #2f6fed;
  font-size: 32px;
  line-height: 1;
}

.empty-dashboard h2 {
  margin: 0 0 4px;
  color: #193052;
}

.empty-dashboard p {
  margin: 0 0 14px;
}

.empty-actions {
  gap: 8px;
}

.dashboard > .panel {
  margin: 0;
}
.dashboard .panel {
  min-width: 0;
  padding: 18px 22px;
  border-radius: 15px;
}
.dashboard .risk-alert summary {
  color: #bc2436;
}
.dashboard summary {
  padding: 0;
  cursor: pointer;
  font-weight: 600;
  font-size: 15px;
}
.dashboard summary svg {
  vertical-align: middle;
  margin-right: 6px;
}
.dashboard .risk-alert {
  background: #fff6f3;
  border-color: #ffdad0;
  color: #bc2436;
}
.risk-alert summary,
.split {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.risk-alert summary span {
  border: 1px solid #f4c7c6;
  background: white;
  border-radius: 8px;
  padding: 8px 14px;
  font-size: 14px;
}
.risk-alert[open] .show-risk,
.risk-alert:not([open]) .hide-risk {
  display: none;
}
.risk-project,
.overview h3 {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid #e7edf5;
  color: #364560;
}
.risk-project ul {
  max-height: 260px;
  overflow: auto;
  line-height: 2;
}
.overview h2 {
  font-size: 18px;
  margin: 0;
}
.overview .all-link {
  border: none;
  color: #245fcb;
  padding: 4px;
}
.latest {
  margin: 14px 0;
  justify-content: flex-start;
}
.latest svg {
  color: #2766ca;
}
.latest div:first-of-type {
  flex: 1 1 180px;
}
.latest strong {
  font-size: 16px;
}
.latest .muted {
  margin-top: 5px;
}
.overview h3 {
  font-size: 14px;
  margin-bottom: 14px;
}
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}
.metric-card {
  display: flex;
  flex-direction: column-reverse;
  text-align: center;
}
.metric-value {
  font-size: 24px;
  font-weight: bold;
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.metric-value.red {
  color: #cc2539;
  background: transparent;
}
.metric-label {
  font-size: 13px;
}
.time-report,
.more-fold section {
  margin-top: 16px;
  overflow: auto;
}
.time-report label {
  min-width: 0;
  max-width: 100%;
}
.time-report span {
  overflow-wrap: anywhere;
}
@media (max-width: 700px) {
  .dashboard .panel {
    padding: 14px;
  }
  .latest svg {
    display: none;
  }
}
.risk-layout {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
}

.risk-block {
  flex: 1;
  min-width: 220px;
}

.block-title {
  font-weight: 600;
  margin-bottom: 10px;
  color: #2b4a77;
}

.risk-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #f0f6ff;
  padding: 4px 10px;
  border-radius: 16px;
  font-size: 12px;
  border: 1px solid #d4e3fc;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}

.level-bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.level-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.level-label {
  width: 26px;
  font-weight: 600;
}

.bar-track {
  flex: 1;
  height: 8px;
  background: #edf2f9;
  border-radius: 4px;
  overflow: hidden;
}

.bar-fill {
  display: block;
  height: 100%;
  border-radius: 4px;
}

.trend {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 60px;
}

.trend-bar {
  width: 18px;
  background: #2f6fed;
  border-radius: 3px 3px 0 0;
  transition: height 0.3s;
}

.focus-section {
  padding: 12px 16px;
}

.issue-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.issue-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: #fafcff;
  border-radius: 8px;
  border: 1px solid #e8f0fb;
}

.badge {
  padding: 3px 8px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
}

.badge.高 {
  background: #fee7e7;
  color: #c0392b;
}
.badge.中 {
  background: #fef3dd;
  color: #d68910;
}
.badge.低 {
  background: #e6f0ff;
  color: #2f6fed;
}
.badge.stage {
  background: #eef4ff;
  color: #2f6fed;
}

.issue-title {
  flex: 1;
  font-weight: 500;
}

.table-section {
  overflow-x: auto;
}

.base-table {
  width: 100%;
  border-collapse: collapse;
}

.base-table th,
.base-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid #eef3fa;
  white-space: nowrap;
}

.base-table th {
  background: #f7faff;
  color: #4a6382;
  font-weight: 600;
  font-size: 12px;
}

.base-table tr:hover td {
  background: #fafdff;
}

.text-danger {
  color: #e74c3c;
  font-weight: 600;
}
.text-warning {
  color: #e67e22;
  font-weight: 600;
}

.primary {
  background: #2f6fed;
  border: none;
  color: white;
  padding: 6px 16px;
  border-radius: 6px;
  cursor: pointer;
  font-weight: 500;
  transition: background 0.2s;
}

.primary:hover {
  background: #1e56c8;
}

.muted {
  color: #7f94b3;
}

.empty {
  text-align: center;
  padding: 24px 0;
}

@media (max-width: 1100px) {
  .metrics-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 700px) {
  .metrics-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .risk-layout {
    flex-direction: column;
  }
}
</style>
