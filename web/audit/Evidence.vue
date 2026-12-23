<template>
  <div class="evidence-root">
    <div class="panel bar" style="margin-bottom: 12px">
      <b>按核验结果</b>
      <button
        v-for="s in ['全部', ...new Set(items.map((x) => x.status))]"
        :key="s"
        :class="{ primary: s === status }"
        @click="status = s"
      >
        {{ s }} · {{ s === '全部' ? items.length : items.filter((x) => x.status === s).length }}
      </button>
      <small>同一要求可能触发多个检查项。待核实与证据不足均需复核。</small>
    </div>
    <div class="panel bar" style="margin-bottom: 12px">
      <div
        v-for="c in categories"
        :key="c.key"
        class="stat-chip"
        :class="c.key"
        @click="filterCat = filterCat === c.key ? '' : c.key"
      >
        <span>{{ c.label }}</span>
        <b>{{ countByCat(c.key) }}</b>
      </div>
      <input v-model="search" class="search-input" placeholder="搜索标题/原因/建议/原文..." />
      <select v-model="filterLevel" class="level-select">
        <option value="">全部级别</option>
        <option v-for="l in ['高', '中', '低']" :key="l" :value="l">{{ l }}</option>
      </select>
      <span v-if="readonly" class="muted" style="margin-left: auto">只读模式</span>
    </div>

    <div class="tri-column">
      <div class="col left">
        <div class="col-title">审查结果 ({{ filtered.length }})</div>
        <div class="list-scroll">
          <div
            v-for="(item, idx) in filtered"
            :key="item.key"
            class="result-item"
            :class="{ active: current?.key === item.key }"
            @click="currentKey = item.key"
          >
            <div class="badge" :class="item.category">{{ item.category }}</div>
            <span class="badge" :class="item.level">{{ item.level }}风险</span>
            <div class="item-title">{{ item.title }}</div>
            <div class="badge" :class="item.status">状态: {{ item.status }}</div>
          </div>
          <div v-if="!filtered.length" class="muted" style="padding: 24px; text-align: center">
            无匹配结果
          </div>
        </div>
      </div>

      <div class="col middle">
        <div class="col-title">招标原文 / 规则</div>
        <div class="doc-scroll" :key="current.key" v-if="current">
          <div class="rule-box">
            <div class="bar" style="gap: 6px">
              <span class="badge">{{ current.rule.category }}</span>
              <span class="muted">优先级 {{ current.rule.priority }}</span>
            </div>
            <div class="rule-name">{{ current.rule.name }}</div>
            <div v-if="current.rule.scope" class="muted small">范围: {{ current.rule.scope }}</div>
            <div class="standard-text">{{ current.rule.standard }}</div>
            <div v-if="current.rule.reference" class="muted small">
              参考: {{ current.rule.reference }}
            </div>
          </div>
          <div
            v-for="ev in current.evidence.filter((e) => e.kind === '招标文件')"
            :key="ev.file + ev.loc"
            class="origin-line"
            @click="$emit('preview', ev)"
            :title="ev.loc"
          >
            <span class="file-tag">{{ ev.kind }}</span> {{ ev.file }} · {{ ev.loc }}
            {{ ev.chapter }}
            <span class="muted small">{{ ev.page ? '第' + ev.page + '页' : '' }}</span>
            <div class="quote">{{ ev.text }}</div>
          </div>
          <div v-if="!current.evidence.some((e) => e.kind === '招标文件')" class="muted">
            无招标侧原文
          </div>
        </div>
        <div v-else class="muted" style="padding: 20px">请选择左侧结果</div>
      </div>

      <div class="col bid-source">
        <div class="col-title">投标证据 / 高亮同步</div>
        <div class="doc-scroll" :key="current.key" v-if="current">
          <div
            v-for="ev in current.evidence.filter((e) => e.kind !== '招标文件')"
            :key="ev.file + ev.loc"
            class="evidence-line"
            @click="$emit('preview', ev)"
            :title="ev.loc"
          >
            <span class="file-tag">{{ ev.kind }}</span> {{ ev.file }}
            <span class="muted small"
              >{{ ev.page ? '第' + ev.page + '页' : '' }} · {{ ev.loc }}</span
            >
            <div class="quote">{{ ev.text }}</div>
          </div>
          <div
            v-if="current.evidence.filter((e) => e.kind !== '招标文件').length === 0"
            class="muted"
          >
            无投标侧证据
          </div>
        </div>
        <div v-else class="muted" style="padding: 20px">请选择左侧结果</div>
      </div>
    </div>

    <div class="panel lower-panel" v-if="current">
      <div class="bar" style="margin-bottom: 8px">
        <span class="badge" :class="current.level">{{ current.level }}风险</span>
        <span class="badge" :class="current.status">{{ current.status }}</span><b>{{
          current.review
        }}</b>
        <input
          v-model="current.comment"
          :disabled="readonly"
          class="review-input"
          placeholder="复核备注"
        />
        <button
          v-if="!readonly"
          class="primary"
          @click="saveAsLibrary(current)"
          :disabled="!current.rule.id || library.some((r) => r.id === 'hist_' + current.key)"
        >
          存为经验
        </button>
        <button v-if="!readonly" class="ghost" @click="setReview('确认问题')">确认问题</button>
        <button v-if="!readonly" class="ghost" @click="setReview('标记误报')">标记误报</button>
        <button v-if="!readonly" class="ghost" @click="setReview('加入整改')">加入整改</button>
        <button v-if="!readonly" @click="emit('edit', current)">修订投标正文</button>
        <button v-if="!readonly" class="ghost" @click="setReview('撤销')">撤销</button>
      </div>
      <div class="grid-3">
        <div>
          <div class="muted small">原因</div>
          <div>{{ current.reason }}</div>
        </div>
        <div>
          <div class="muted small">影响</div>
          <div>{{ current.impact }}</div>
        </div>
        <div>
          <div class="muted small">建议</div>
          <div>{{ current.advice }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

const props = defineProps({
  items: { type: Array, required: true },
  library: { type: Array, default: () => [] },
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['preview', 'edit'])

const categories = [
  { key: '废标项', label: '废标项' },
  { key: '负偏离', label: '负偏离' },
  { key: '评分点可见性', label: '评分点' },
  { key: '最高分档', label: '最高分档' },
  { key: '跨册一致性', label: '跨册一致' },
  { key: '文字质量', label: '文字质量' },
]

const search = ref('')
const status = ref('全部')
const filterCat = ref('')
const filterLevel = ref('')
const currentKey = ref(null)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return props.items.filter((item) => {
    const matchCat = !filterCat.value || item.category === filterCat.value
    const matchLevel = !filterLevel.value || item.level === filterLevel.value
    const haystack = (
      item.title +
      item.reason +
      item.advice +
      item.rule.standard +
      item.evidence.map((e) => e.text).join(' ')
    ).toLowerCase()
    const matchQ = !q || haystack.includes(q)
    return (status === '全部' || status === item.status) && matchCat && matchLevel && matchQ
  })
})

const current = computed(() => {
  return filtered.value.find((i) => i.key === currentKey.value) || filtered.value[0] || null
})

function countByCat(catKey) {
  return props.items.filter((i) => i.category === catKey).length
}

function setReview(text) {
  if (!current.value || props.readonly) return
  current.value.review = text === '撤销' ? '' : text
}

function saveAsLibrary(item) {
  if (!item || props.readonly) return
  const existing = props.library.find((r) => r.id === `hist_${item.key}`)
  if (!existing) {
    const newRule = {
      ...item.rule,
      id: `hist_${item.key}`,
      origin: '自定义',
      enabled: false,
      source: null,
      sources: [],
      fields: item.rule.fields || item.title,
      owner: '历史经验',
      version: 1,
      note: (item.rule.note || '') + ' [经验沉淀]',
    }
    props.library.push(newRule)
  }
}
</script>

<style scoped>
.evidence-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.stat-chip {
  padding: 6px 12px;
  border-radius: 20px;
  background: #f0f5ff;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.stat-chip b {
  color: #1e3a8a;
}
.search-input,
.level-select {
  padding: 7px 12px;
  border: 1px solid #d1d9e6;
  border-radius: 8px;
  font-size: 13px;
  outline: none;
}
.tri-column {
  display: grid;
  grid-template-columns: 280px 1fr 1fr;
  gap: 12px;
  height: min(55vh, 600px);
  min-height: 360px;
}
.col {
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.col-title {
  padding: 12px 16px;
  font-weight: 600;
  border-bottom: 1px solid #edf2f7;
  background: #fafcff;
  color: #1e293b;
}
.list-scroll,
.doc-scroll {
  overflow-y: auto;
  flex: 1;
  padding: 8px;
}
.result-item {
  padding: 10px 12px;
  margin-bottom: 6px;
  border-radius: 8px;
  cursor: pointer;
  border-left: 4px solid transparent;
  background: #fff;
  transition: 0.2s;
}
.result-item.active {
  background: #eaf2ff;
  border-left-color: #2563eb;
}
.item-title {
  font-weight: 600;
  font-size: 14px;
  margin: 4px 0;
}
.rule-box {
  background: #f8fafc;
  padding: 12px;
  border-radius: 10px;
  margin-bottom: 12px;
}
.rule-name {
  font-weight: 700;
  font-size: 15px;
  margin: 6px 0;
}
.standard-text {
  background: #fff;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  margin: 6px 0;
  white-space: pre-wrap;
}
.origin-line,
.evidence-line {
  padding: 8px 10px;
  margin-bottom: 6px;
  background: #fff;
  border-radius: 8px;
  border: 1px solid #edf2f7;
  cursor: pointer;
}
.file-tag {
  background: #eef2ff;
  padding: 2px 8px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
  color: #1e40af;
  margin-right: 4px;
}
.quote {
  margin-top: 4px;
  font-size: 13px;
  color: #334155;
  background: #fff4cc;
  padding: 6px;
  border-radius: 4px;
}
.lower-panel {
  padding: 14px;
}
.review-input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-size: 13px;
}
.grid-3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 16px;
  margin-top: 8px;
}
.small {
  font-size: 12px;
}
.level-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 6px;
}
.level-dot.高 {
  background: #dc2626;
}
.level-dot.中 {
  background: #d97706;
}
.level-dot.低 {
  background: #16a34a;
}
.ghost {
  background: transparent;
  border: 1px solid #cbd5e1;
  color: #334155;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
}
.ghost:hover {
  background: #f1f5f9;
}
</style>
