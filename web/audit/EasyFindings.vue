<script setup>
import { ref, computed, watch } from 'vue'
import { bucket, prioritize } from './risk.js'

const props = defineProps({
  run: { type: Object, required: true },
})

function choose(b) {
  showAll.value = false
  activeBucket.value = b
}

const items = computed(() => props.run?.items || [])
const allBuckets = ['废标风险', '不符合要求', '缺失材料', '待人工复核', '符合要求']
const activeBucket = ref(allBuckets.find((b) => items.value.some((i) => bucket(i) === b)) || '全部')
const showAll = ref(activeBucket.value === '全部')
const expandedKeys = ref(new Set())

const filtered = computed(() => {
  const list = items.value.filter((i) => {
    if (showAll.value) return true
    if (activeBucket.value === '全部') return true
    return bucket(i) === activeBucket.value
  })
  return list.sort(prioritize)
})

const page = ref(1)
const pageSize = ref(6)
const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)))
const paged = computed(() => {
  const start = (page.value - 1) * pageSize.value
  return filtered.value.slice(start, start + pageSize.value)
})

watch([activeBucket, showAll], () => (page.value = 1))
watch(
  paged,
  (list) => {
    expandedKeys.value = new Set(list.length ? [list[0].key] : [])
  },
  { immediate: true }
)
function isExpanded(k) {
  return expandedKeys.value.has(k)
}
function toggleExpand(k) {
  if (isExpanded(k)) expandedKeys.value.delete(k)
  else expandedKeys.value.add(k)
}
function sources(item, tender) {
  return [
    ...new Map(
      (item.evidence || [])
        .filter((e) => (e.kind === '招标文件') === tender)
        .map((e) => [JSON.stringify([e.file, e.loc, e.text]), e])
    ).values(),
  ]
}
function countFor(b) {
  return items.value.filter((i) => bucket(i) === b).length
}

function goPage(p) {
  page.value = Math.min(Math.max(1, p), totalPages.value)
}
</script>

<template>
  <div class="qe-wrap">
    <div class="summary-row">
      <button
        v-for="b in allBuckets"
        :key="b"
        class="sum-card"
        :class="{ active: !showAll && activeBucket === b }"
        @click="choose(b)"
      >
        <span>{{ b }}</span>
        <strong>{{ countFor(b) }}</strong>
      </button>
      <button class="sum-card all" :class="{ active: showAll }" @click="showAll = true">
        <span>全部</span>
        <strong>{{ items.length }}</strong>
      </button>
    </div>

    <div class="risk-list">
      <div v-if="!paged.length" class="empty">无匹配问题</div>
      <div v-for="item in paged" :key="item.key" class="risk-card">
        <div
          class="card-head"
          tabindex="0"
          role="button"
          :aria-expanded="isExpanded(item.key)"
          @keydown.enter="toggleExpand(item.key)"
          @click="toggleExpand(item.key)"
        >
          <div class="head-left">
            <span class="risk-pill" :class="item.level">{{ item.status }}</span>
            <span class="risk-title">{{ item.title }}</span>
          </div>
          <span class="chevron" :class="{ open: isExpanded(item.key) }">▾</span>
        </div>
        <div v-if="isExpanded(item.key)" class="card-body">
          <p class="reason"><b>原因：</b>{{ item.reason }}</p>
          <p class="advice"><b>建议：</b>{{ item.advice || '请人工复核' }}</p>
          <div class="evidence-pair">
            <div v-for="t in [true, false]" class="evidence-col" :class="t ? 'tender' : 'bid'">
              <b>{{ t ? '招标要求' : '投标应答' }}</b>
              <p v-for="ev in sources(item, t)">
                {{ ev.text }}<br /><small>{{ ev.file }} · {{ ev.loc }}</small>
              </p>
              <p v-if="!sources(item, t).length">
                {{ t ? item.rule?.standard : '未找到对应原文，请人工核对' }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="pager" v-if="totalPages > 1">
      <button @click="goPage(page - 1)" :disabled="page <= 1">上一页</button>
      <span>{{ page }} / {{ totalPages }}</span>
      <button @click="goPage(page + 1)" :disabled="page >= totalPages">下一页</button>
    </div>
  </div>
</template>

<style scoped>
.qe-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
  background: #fff;
  border-radius: 16px;
  padding: 20px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.04);
  max-width: 100%;
  color: #1e2a3a;
}

.summary-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.sum-card {
  background: #f8fbfd;
  border: 1px solid #dce8f0;
  border-radius: 12px;
  padding: 12px 18px;
  cursor: pointer;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 110px;
  transition: 0.2s;
  font-size: 14px;
  color: #1e2a3a;
}
.sum-card strong {
  font-size: 22px;
  color: #0d6e6e;
}
.sum-card.all strong {
  color: #1e3a5f;
}
.sum-card.active {
  border-color: #0d6e6e;
  background: #e6f5f4;
  box-shadow: 0 0 0 2px rgba(13, 110, 110, 0.1);
}

.risk-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.risk-card {
  border: 1px solid #e2eaf1;
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
}

.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px;
  cursor: pointer;
  gap: 12px;
}
.head-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.risk-pill {
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  background: #fde8e8;
  color: #b02a2a;
}
.risk-pill.中 {
  background: #fff1d6;
  color: #9a6700;
}
.risk-pill.低 {
  background: #e4f0e4;
  color: #236b23;
}

.risk-title {
  font-weight: 600;
  font-size: 15px;
}

.chevron {
  transition: 0.2s;
  color: #4a5c6e;
  font-size: 18px;
}
.chevron.open {
  transform: rotate(180deg);
}

.card-body {
  padding: 0 16px 16px;
  border-top: 1px dashed #dfe8f0;
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.reason,
.advice {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
}
.reason b,
.advice b {
  color: #0d6e6e;
}

.evidence-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 4px;
}
.evidence-pair {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.evidence-col {
  background: #f8fbfd;
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 13px;
}
.evidence-col.tender {
  border-left: 3px solid #1e3a5f;
}
.evidence-col.bid {
  border-left: 3px solid #0d6e6e;
}
.label {
  display: block;
  font-weight: 600;
  margin-bottom: 6px;
  color: #1e3a5f;
}
.evidence-col p {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
}
small {
  color: #6b7a8c;
  display: block;
  margin-top: 6px;
}

.pager {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16px;
  font-size: 14px;
}
.pager button {
  background: #eef3f8;
  border: 1px solid #cbd8e4;
  border-radius: 6px;
  padding: 4px 12px;
  cursor: pointer;
  color: #1e2a3a;
}
.pager button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.empty {
  text-align: center;
  color: #6b7a8c;
  padding: 28px;
}

@media (max-width: 700px) {
  .evidence-pair,
  .evidence-grid {
    grid-template-columns: 1fr;
  }
  .summary-row {
    gap: 8px;
  }
  .sum-card {
    min-width: 100px;
    padding: 10px 12px;
  }
}
.qe-wrap {
  overflow-wrap: anywhere;
}
.summary-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.summary-row .sum-card {
  min-width: 0;
  white-space: normal;
  padding: 9px 4px;
}
.evidence-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.evidence-col {
  min-width: 0;
}
@media (max-width: 740px) {
  .summary-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .evidence-pair {
    grid-template-columns: 1fr;
  }
  .qe-wrap {
    padding: 12px;
  }
}
</style>
