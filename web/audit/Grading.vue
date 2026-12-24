<template>
  <div class="v2 grading-root">
    <ScoreHero :summary="summary" @export="$emit('export')" />
    <div v-if="riskSummary" class="risk-banner">
      <div class="risk-left">
        <span class="risk-label">资格与废标风险</span>
        <span class="risk-value" :class="riskSummary.level">
          {{ riskSummary.text }}
        </span>
      </div>
    </div>

    <Opportunities
      v-if="run?.scores?.length"
      :key="run.date"
      :run="run"
      :readonly="readonly"
      :stale="stale"
      @preview="$emit('preview', $event)"
    />
    <!-- 空态 -->
    <div v-if="!run || !run.scores || run.scores.length === 0" class="panel empty-state">
      <template v-if="summary.rows.length"
        ><h3>参考分明细</h3>
        <table class="score-table">
          <thead>
            <tr>
              <th>检查项</th>
              <th>检查结果</th>
              <th>计分（每项 1 分）</th>
              <th>原因</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in summary.rows" :key="i">
              <td v-for="(cell, j) in row.slice(0, 4)" :key="j">{{ cell }}</td>
            </tr>
          </tbody>
        </table></template
      >
      <p v-else>请补充评分依据或重新质检。</p>
    </div>

    <!-- 评分表格 -->
    <div v-else class="panel">
      <div class="panel-header">
        <h3>评分明细</h3>
        <span v-if="!readonly" class="muted">人工分须在满分范围内，确认后计入</span>
      </div>

      <table class="score-table">
        <thead>
          <tr>
            <th class="col-name">评分项</th>
            <th class="col-max">满分</th>
            <th>有效得分</th>
            <th class="col-auto">自动估分</th>
            <th class="col-range">原始区间</th>
            <th class="col-manual">人工调整</th>
            <th class="col-improve">理论差值</th>
            <th class="col-reason">原因与建议</th>
            <th class="col-evidence">证据</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(score, idx) in run.scores" :key="idx">
            <td class="col-name">
              <div class="score-name">{{ score.name }}</div>
              <div v-if="score.source" class="muted small">
                <button @click="$emit('preview', score.source)">
                  {{ score.source.file }} {{ score.source.loc }}
                </button>
                {{ score.source.text }} · {{ score.source.chapter || '未分章' }}
              </div>
            </td>

            <td class="col-max">
              <span v-if="score.max === null || score.max === undefined" class="badge warn"
                >未知</span
              >
              <span v-else>{{ score.max }}</span>
            </td>

            <td>
              <b>{{ actual(score) ?? '待核定' }}</b>
            </td>
            <td class="col-auto">
              <span v-if="score.value === null || score.value === undefined" class="muted">—</span>
              <span v-else :class="{ 'text-warn': score.manual === undefined && score.reason }">
                {{ score.value }}
              </span>
            </td>

            <td class="col-range">
              <span v-if="score.range">{{ score.range }}</span>
              <span v-else class="muted">—</span>
            </td>

            <td class="col-manual">
              <div v-if="score.max !== null && score.max !== undefined" class="manual-input-row">
                <input
                  v-model.number="manualInputs[idx]"
                  type="number"
                  :min="0"
                  :max="score.max"
                  :disabled="readonly"
                  class="manual-input"
                  :class="{ 'input-invalid': isManualInvalid(idx, score.max) }"
                  :placeholder="score.manual !== undefined ? String(score.manual) : '未调整'"
                />
                <input
                  v-if="!readonly"
                  v-model.trim="reasons[idx]"
                  class="manual-input"
                  placeholder="调整原因"
                  aria-label="调整原因"
                /><small v-if="score.manual != null">{{
                  score.manualReason || '未记录原因'
                }}</small>
                <div v-if="!readonly" class="manual-actions">
                  <button
                    class="mini-btn"
                    :disabled="
                      !reasons[idx] || manualInputs[idx] === '' || isManualInvalid(idx, score.max)
                    "
                    @click="confirmManual(idx, score)"
                  >
                    确认
                  </button>
                  <button
                    v-if="score.manual !== undefined"
                    class="mini-btn ghost"
                    @click="clearManual(idx)"
                  >
                    清除
                  </button>
                </div>
              </div>
              <div v-else class="muted small">满分缺失，无法人工调整</div>
            </td>

            <td class="col-improve">
              <span
                v-if="
                  score.max !== null && score.max !== undefined && improveAmount(score) !== null
                "
                class="improve-positive"
              >
                +{{ improveAmount(score) }}
              </span>
              <span v-else class="muted">—</span>
            </td>

            <td class="col-reason">
              <div v-if="score.reason" class="reason-text">{{ score.reason }}</div>
              <div v-if="score.advice" class="advice-text">{{ score.advice }}</div>
              <div v-if="!score.reason && !score.advice" class="muted small">无说明</div>
            </td>

            <td class="col-evidence">
              <button
                v-for="(ev, j) in score.evidence"
                :key="j"
                class="link-btn"
                @click="$emit('preview', ev)"
              >
                {{ ev.file }} {{ ev.loc }}
              </button>
              <span v-if="!score.evidence?.length" class="muted">无证据</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 缺条件提示 -->
    <div v-if="missingConditions.length" class="panel warning-panel">
      <div class="bar">
        <span class="badge warn">缺条件</span>
        <span class="muted">以下评分项因缺少关键信息无法自动估算：</span>
      </div>
      <ul class="missing-list">
        <li v-for="(cond, idx) in missingConditions" :key="idx">{{ cond }}</li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import Opportunities from './phase3/Opportunities.vue'
import { allocate, difference as improveAmount } from './phase3/opportunities.js'
import ScoreHero from './ScoreHero.vue'
import { scoreSummary } from './scoreSummary.js'
const summary = computed(() => scoreSummary(props.run))
import { actual, pending } from './metrics.js'

const props = defineProps({
  run: { type: Object, required: true },
  stale: Boolean,
  sample: Boolean,
  readonly: { type: Boolean, default: false },
})

const emit = defineEmits(['preview', 'export'])

const manualInputs = ref({})
const reasons = ref({})

// 初始化/更新输入框占位（当 run 变化时）
watch(
  () => props.run?.scores,
  (scores) => {
    const obj = {}
    if (scores) {
      scores.forEach((s, idx) => {
        obj[idx] = s.manual !== undefined ? s.manual : ''
      })
    }
    manualInputs.value = obj
    reasons.value = Object.fromEntries((scores || []).map((s, i) => [i, s.manualReason || '']))
  },
  { immediate: true, deep: false }
)

// 资格与废标风险汇总
const riskSummary = computed(() => {
  const run = props.run
  if (!run?.items?.length) return { level: 'medium', text: '无可核对结果' }
  const failItems = run.items.filter(
    (it) =>
      (it.category === '废标项' || it.rule.category === '资格') &&
      pending(it) &&
      it.status !== '待人工确认'
  )
  const pendingItems = run.items.filter(
    (it) =>
      (it.category === '废标项' || it.rule.category === '资格') &&
      pending(it) &&
      it.status === '待人工确认'
  )
  if (failItems.length > 0) {
    return { level: 'high', text: `发现 ${failItems.length} 项资格或否决风险，请立即复核` }
  }
  if (pendingItems.length > 0) {
    return { level: 'medium', text: `存在 ${pendingItems.length} 项待确认风险` }
  }
  return { level: 'low', text: '请结合核验覆盖范围审阅' }
})

// 缺条件评分项
const missingConditions = computed(() => {
  const list = []
  if (!props.run || !props.run.scores) return list
  props.run.scores.forEach((score) => {
    if (score.max === null || score.max === undefined) {
      list.push(`${score.name}：满分缺失，无法计算理论差值与人工调整`)
    }
    if (score.range && score.range.includes('无法计算')) {
      list.push(`${score.name}：${score.range}`)
    }
  })
  return list
})

// 判断人工输入是否无效
function isManualInvalid(idx, max) {
  const val = manualInputs.value[idx]
  if (val === '' || val === undefined || val === null) return false
  if (typeof val !== 'number' || isNaN(val)) return true
  if (max !== null && max !== undefined && (val < 0 || val > max)) return true
  return false
}

// 确认人工分
function confirmManual(idx, score) {
  if (props.readonly) return
  const val = manualInputs.value[idx]
  if (val === '' || val === undefined || val === null) return
  if (typeof val !== 'number' || isNaN(val)) return
  if (score.max !== null && score.max !== undefined && (val < 0 || val > score.max)) return
  if (!reasons.value[idx]) return
  score.manualReason = reasons.value[idx]
  score.manual = val
  refresh()
  // 重新初始化输入框保持显示
  manualInputs.value[idx] = val
}

// 清除人工分
function clearManual(idx) {
  if (props.readonly) return
  const score = props.run.scores[idx]
  if (score) {
    delete score.manualReason
    reasons.value[idx] = ''
    delete score.manual
    refresh()
    manualInputs.value[idx] = ''
  }
}

function refresh() {
  const phase = props.run.phase3
  if (phase?.opportunities) phase.opportunities = allocate(props.run.scores, phase.opportunities)
}
</script>

<style scoped>
.grading-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.risk-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #f0f5ff;
  border: 1px solid #d0e0ff;
  border-radius: 12px;
  padding: 14px 20px;
  flex-wrap: wrap;
  gap: 12px;
}

.risk-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.risk-label {
  font-weight: 600;
  color: #1e3a5f;
}

.risk-value {
  font-weight: 700;
  font-size: 15px;
}

.risk-value.high {
  color: #d93026;
}

.risk-value.medium {
  color: #e6a700;
}

.risk-value.low {
  color: #1e7e34;
}

.panel {
  overflow-x: auto;
  min-width: 0;
  background: #ffffff;
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04);
  border: 1px solid #e8edf5;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  flex-wrap: wrap;
  gap: 8px;
}

.panel-header h3 {
  margin: 0;
  font-size: 17px;
  color: #1e3a5f;
  font-weight: 600;
}

.empty-state {
  text-align: center;
  padding: 40px 20px;
}

.score-table {
  white-space: normal;
  overflow-wrap: anywhere;
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  table-layout: auto;
}

.score-table th {
  text-align: left;
  padding: 10px 8px;
  background: #f7f9fc;
  color: #3a4a5f;
  font-weight: 600;
  border-bottom: 2px solid #e0e7ef;
  white-space: nowrap;
}

.score-table td {
  padding: 12px 8px;
  border-bottom: 1px solid #eef2f7;
  vertical-align: top;
}

.col-name {
  width: 24%;
  min-width: 140px;
}

.col-max,
.col-auto,
.col-range,
.col-improve {
  text-align: center;
  white-space: nowrap;
}

.col-manual {
  min-width: 130px;
}

.col-reason {
  min-width: 200px;
}

.col-evidence {
  white-space: nowrap;
}

.score-name {
  font-weight: 600;
  color: #1e3a5f;
}

.small {
  font-size: 12px;
}

.muted {
  color: #7a8aa0;
}

.text-warn {
  color: #d97706;
}

.improve-positive {
  color: #1e7e34;
  font-weight: 600;
}

.manual-input-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.manual-input {
  width: 80px;
  padding: 6px 8px;
  border: 1px solid #cfd9e6;
  border-radius: 6px;
  font-size: 14px;
  text-align: center;
}

.manual-input:focus {
  outline: none;
  border-color: #4a90e2;
  box-shadow: 0 0 0 2px rgba(74, 144, 226, 0.15);
}

.input-invalid {
  border-color: #d93026;
  background: #fff5f5;
}

.manual-actions {
  display: flex;
  gap: 4px;
}

.mini-btn {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid #4a90e2;
  background: #4a90e2;
  color: #fff;
  cursor: pointer;
  font-size: 12px;
  transition: background 0.15s;
}

.mini-btn:disabled {
  background: #b8c8dd;
  border-color: #b8c8dd;
  cursor: not-allowed;
}

.mini-btn.ghost {
  background: #fff;
  color: #4a5a6a;
  border-color: #c0ccda;
}

.mini-btn.ghost:hover:not(:disabled) {
  background: #f2f5f9;
}

.reason-text {
  color: #3a4a5f;
  margin-bottom: 2px;
}

.advice-text {
  color: #6a7a8e;
  font-size: 13px;
}

.link-btn {
  background: none;
  border: none;
  color: #4a90e2;
  cursor: pointer;
  font-size: 13px;
  padding: 2px 4px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.link-btn:hover {
  text-decoration: underline;
}

.count-badge {
  background: #e8f0fe;
  color: #1e5ca8;
  padding: 1px 6px;
  border-radius: 10px;
  font-size: 11px;
}

.warning-panel {
  background: #fffcf0;
  border-color: #f5e6c4;
}

.warning-panel .bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
  background: #eef2f7;
  color: #3a4a5f;
}

.badge.warn {
  background: #fff3cd;
  color: #8a6d1a;
}

.missing-list {
  margin: 10px 0 0 20px;
  color: #6a5a2a;
  font-size: 13px;
  line-height: 1.6;
}

.col-max,
.col-auto,
.col-range,
.col-improve {
  text-align: center;
}

@media (max-width: 900px) {
  .score-table {
    font-size: 12px;
  }
  .score-table th,
  .score-table td {
    padding: 6px 4px;
  }
  .col-reason {
    min-width: 140px;
  }
  .manual-input {
    width: 65px;
  }
}
</style>
