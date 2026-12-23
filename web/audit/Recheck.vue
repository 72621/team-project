<template>
  <div class="v2 recheck">
    <div v-if="!runs || runs.length === 0" class="panel empty">
      <div class="muted">暂无历史检查记录，请先执行一次质检。</div>
    </div>
    <div v-else class="recheck-body">
      <div class="panel summary-card">
        <div class="bar summary-bar">
          <div>
            <div class="muted">检查版本</div>
            <div class="big">{{ formattedRuns.length }} 版</div>
          </div>
          <div>
            <div class="muted">最新得分</div>
            <div class="big">{{ latestScoreDisplay }}</div>
          </div>
          <div>
            <div class="muted">整改率</div>
            <div class="big">{{ latestRate }}</div>
          </div>
          <button class="primary" @click="$emit('revise')">上传修订版</button>
        </div>
      </div>

      <div class="panel">
        <div class="bar version-header">
          <span class="section-title">历史版本对照</span>
          <span class="muted">点击报告可查看详情</span>
        </div>
        <table v-if="formattedRuns.length">
          <thead>
            <tr>
              <th>版本</th>
              <th>检查时间</th>
              <th>耗时</th>
              <th>得分</th>
              <th>得分变化</th>
              <th>整改率</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in formattedRuns" :key="r.key" :class="{ current: i === index }">
              <td>
                <span class="badge">{{ r.label }}</span>
                <span v-if="i === index" class="badge primary">当前</span>
              </td>
              <td>{{ r.timeText }}</td>
              <td>{{ r.durationText }}</td>
              <td>{{ r.scoreText }}</td>
              <td>{{ r.scoreChange }}</td>
              <td>{{ r.rateText }}</td>
              <td>
                <button class="link-btn" @click="$emit('select', r.originalIndex)">
                  查看历史报告
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else class="muted empty-inner">暂无版本数据</div>
      </div>

      <div class="panel">
        <div class="bar">
          <span class="section-title">整改追踪</span>
        </div>
        <div v-if="latestDiff" class="diff-grid">
          <div class="diff-col">
            <div class="diff-title">已整改</div>
            <ul>
              <li v-for="item in latestDiff.fixed" :key="item">{{ item }}</li>
              <li v-if="!latestDiff.fixed.length" class="muted">无</li>
            </ul>
          </div>
          <div class="diff-col">
            <div class="diff-title">未整改</div>
            <ul>
              <li v-for="item in latestDiff.remain" :key="item">{{ item }}</li>
              <li v-if="!latestDiff.remain.length" class="muted">无</li>
            </ul>
          </div>
          <div class="diff-col">
            <div class="diff-title">新增</div>
            <ul>
              <li v-for="item in latestDiff.added" :key="item">{{ item }}</li>
              <li v-if="!latestDiff.added.length" class="muted">无</li>
            </ul>
          </div>
          <div class="diff-col">
            <div class="diff-title">无法确认</div>
            <ul>
              <li v-for="item in latestDiff.unknown" :key="item">{{ item }}</li>
              <li v-if="!latestDiff.unknown.length" class="muted">无</li>
            </ul>
          </div>
        </div>
        <div v-else class="muted empty-inner">暂无整改追踪信息</div>
      </div>

      <div class="panel">
        <div class="bar">
          <span class="section-title">最近一次检查明细</span>
          <span class="muted">标题 / 类别 / 状态</span>
        </div>
        <div v-if="latestItems.length" class="item-list">
          <div v-for="(it, idx) in latestItems" :key="it.key + idx" class="item-row">
            <span class="badge">{{ it.level }}</span>
            <span class="item-title">{{ it.title }}</span>
            <span class="muted">{{ it.category }}</span>
            <span class="badge" :class="statusClass(it.status)">{{ it.status }}</span>
          </div>
        </div>
        <div v-else class="muted empty-inner">暂无明细数据</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { actual, total, rate, pending } from './metrics.js'

const props = defineProps({
  runs: { type: Array, default: () => [] },
  index: { type: Number, default: -1 },
})
const emit = defineEmits(['select', 'revise'])

const formattedRuns = computed(() => {
  if (!props.runs || !props.runs.length) return []
  return props.runs.map((run, idx) => {
    const date = run.date ? new Date(run.date) : null
    const timeText = date
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      : '—'
    const durationText = run.duration != null ? `${run.duration}秒` : '—'
    const scoreText = total(run.scores || [])
    const latestScore = run.scores && run.scores.length ? actual(run.scores[0]) : null
    const scoreChange = idx > 0 ? compareScore(run.scores, props.runs[idx - 1].scores) : '—'
    const rateText = run.diff ? rate(run.diff) : '—'
    return {
      key: `run-${idx}`,
      label: `V${idx + 1}`,
      timeText,
      durationText,
      scoreText,
      latestScore,
      scoreChange,
      rateText,
      originalIndex: idx,
    }
  })
})

const latestRun = computed(() => {
  if (!props.runs || !props.runs.length) return null
  return props.runs[props.runs.length - 1]
})

const latestScoreDisplay = computed(() => {
  if (!latestRun.value || !latestRun.value.scores) return '—'
  return total(latestRun.value.scores || [])
})

const latestRate = computed(() => {
  if (!latestRun.value || !latestRun.value.diff) return '—'
  return rate(latestRun.value.diff)
})

const latestDiff = computed(() => {
  return latestRun.value ? latestRun.value.diff : null
})

const latestItems = computed(() => {
  if (!latestRun.value || !latestRun.value.items) return []
  return latestRun.value.items.slice()
})

function compareScore(currentScores, prevScores) {
  const curVal = total(currentScores),
    prevVal = total(prevScores)
  if (
    typeof curVal !== 'number' ||
    typeof prevVal !== 'number' ||
    currentScores.length !== prevScores.length ||
    currentScores.some(
      (s, i) => s.max !== prevScores[i].max || s.source?.text !== prevScores[i].source?.text
    )
  )
    return '—'
  const diff = curVal - prevVal
  if (diff > 0) return `+${diff}`
  if (diff < 0) return `${diff}`
  return '0'
}

function statusClass(status) {
  switch (status) {
    case '符合要求':
      return 'ok'
    case '不符合要求':
      return 'bad'
    case '证据不足':
    case '待人工确认':
    case '检查失败':
      return 'warn'
    case '不适用':
      return 'na'
    default:
      return ''
  }
}
</script>

<style scoped>
.recheck {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.panel {
  background: #ffffff;
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: 0 4px 14px rgba(0, 35, 78, 0.08);
  border: 1px solid #e6edf5;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}
.summary-bar {
  justify-content: space-between;
}
.big {
  font-size: 26px;
  font-weight: 700;
  color: #0b3b6f;
  line-height: 1.2;
}
.primary {
  background: #1565c0;
  color: white;
  border: none;
  padding: 10px 22px;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
}
.primary:hover {
  background: #0d47a1;
}
.muted {
  color: #5a6b7b;
  font-size: 13px;
}
.badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: #eef3f9;
  color: #2c3e50;
  font-size: 12px;
  font-weight: 600;
  margin-right: 6px;
}
.badge.primary {
  background: #1565c0;
  color: white;
}
.badge.ok {
  background: #e6f4ea;
  color: #1e7b34;
}
.badge.bad {
  background: #fdecea;
  color: #b3142c;
}
.badge.warn {
  background: #fff4e5;
  color: #b85e00;
}
.badge.na {
  background: #f0f2f5;
  color: #6b7787;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 12px;
}
th,
td {
  text-align: left;
  padding: 10px 8px;
  border-bottom: 1px solid #e6edf5;
  font-size: 14px;
}
th {
  background: #f8fafd;
  color: #2c3e50;
  font-weight: 600;
}
tr.current td {
  background: #eef5ff;
}
.link-btn {
  background: none;
  border: none;
  color: #1565c0;
  cursor: pointer;
  text-decoration: underline;
  font-size: 13px;
  padding: 0;
}
.version-header {
  justify-content: space-between;
  margin-bottom: 6px;
}
.section-title {
  font-weight: 700;
  color: #0b3b6f;
  font-size: 16px;
}
.diff-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 18px;
  margin-top: 14px;
}
.diff-col {
  background: #f8fafd;
  border-radius: 10px;
  padding: 14px;
  border: 1px solid #e6edf5;
}
.diff-title {
  font-weight: 700;
  color: #0b3b6f;
  margin-bottom: 8px;
  font-size: 14px;
}
.diff-col ul {
  list-style: none;
  padding-left: 0;
  margin: 0;
}
.diff-col li {
  padding: 4px 0;
  border-bottom: 1px dashed #dfe7f0;
  font-size: 13px;
}
.item-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}
.item-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: #fafcff;
  border-radius: 8px;
  border: 1px solid #eef2f7;
}
.item-title {
  font-weight: 600;
  color: #1f2d3d;
  flex: 1 1 180px;
}
.empty {
  text-align: center;
  padding: 40px 20px;
}
.empty-inner {
  padding: 20px 0;
  text-align: center;
}
.current {
  font-weight: 500;
}
</style>
