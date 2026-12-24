<template>
  <div class="evidence-root">
    <small>按检查结果计数，点击卡片筛选。废标风险需结合原文复核，标记整改不会改变判定。</small
    ><RiskCards v-model="risk" :items="items" />

    <div class="panel bar filters">
      <button :class="{ primary: !risk }" @click="resetFilters">全部 {{ items.length }}</button>
      <select v-model="status" aria-label="核验状态">
        <option value="全部">全部判定</option>
        <option v-for="s in new Set(items.map((x) => x.status))">{{ s }}</option>
      </select>
      <select v-model="filterCat" class="level-select" aria-label="问题分类">
        <option value="">全部分类</option>
        <option v-for="c in categories" :key="c.key" :value="c.key">
          {{ c.label }} · {{ countByCat(c.key) }}
        </option>
      </select>
      <input v-model="search" class="search-input" placeholder="搜索标题/原因/建议/原文..." />
      <select v-model="filterLevel" class="level-select">
        <option value="">全部级别</option>
        <option v-for="l in ['高', '中', '低']" :key="l" :value="l">{{ l }}</option>
      </select>
      <span v-if="readonly" class="muted" style="margin-left: auto">只读模式</span>
    </div>

    <div class="tri-column">
      <div class="col left">
        <select
          v-if="filtered.length"
          class="compact-choice"
          aria-label="切换检查结果"
          :value="current?.key"
          @change="currentKey = $event.target.value"
        >
          <option v-for="(item, i) in filtered" :value="item.key">
            {{ i + 1 }} / {{ filtered.length }} · {{ item.title }} · {{ item.status }}
          </option>
        </select>
        <div class="col-title">审查结果 ({{ filtered.length }})</div>
        <div class="list-scroll">
          <div
            v-for="item in filtered"
            role="button"
            tabindex="0"
            @keydown.enter="currentKey = item.key"
            :key="item.key"
            class="result-item"
            :class="{ active: current?.key === item.key }"
            @click="currentKey = item.key"
          >
            <div class="badge" :class="item.category">{{ item.category }}</div>
            <span class="badge" :class="item.level">{{ item.level }}风险</span>
            <div class="item-title">{{ item.title }}</div>
            <div class="badge" :class="item.status">
              {{ item.status }} {{ item.rectified ? '· 待复查' : '' }}
            </div>
          </div>
          <div v-if="!filtered.length" class="muted" style="padding: 24px; text-align: center">
            无匹配结果
          </div>
        </div>
      </div>

      <section v-if="current" class="detail panel">
        <div class="bar">
          <b class="badge" :class="current.level">{{ current.level }}风险</b>
          <h3>{{ current.title }}</h3>
          <b>{{ current.status }}</b><span>{{ current.review }}</span>
        </div>
        <p class="cause"><b>判定依据</b>　{{ current.reason }}</p>
        <div class="sidepair">
          <section v-for="tender in [true, false]" :key="String(tender)">
            <h4>{{ tender ? '招标要求' : '投标应答' }}</h4>
            <template v-if="sources.some((e) => (e.kind === '招标文件') === tender)">
              <div
                class="quote"
                v-for="ev in sources.filter((e) => (e.kind === '招标文件') === tender)"
              >
                <button @click="emit('preview', ev)">
                  查看{{ tender ? '招标' : '投标' }}原文 · {{ ev.file }} {{ ev.loc }}
                </button>
                <small v-if="ev.hint">相关位置，尚未核实为证明</small>
                <small v-if="ev.chapter && ev.chapter !== ev.text">{{ ev.chapter }}</small>
                <p v-if="ev.quote && ev.text.includes(ev.quote)">
                  {{ ev.text.slice(0, ev.text.indexOf(ev.quote)) }}<mark>{{ ev.quote }}</mark
                  >{{ ev.text.slice(ev.text.indexOf(ev.quote) + ev.quote.length) }}
                </p>
                <p v-else>{{ ev.text }}</p>
              </div></template
            >
            <p v-else>{{ tender ? current.rule.standard : '未定位到投标证据，请核实原文。' }}</p>
          </section>
        </div>
        <p class="advice"><b>整改建议</b>　{{ current.advice || '请核对原文' }}</p>
        <details>
          <summary>检查标准与影响</summary>
          {{ current.rule.name }} · {{ current.rule.standard }} · {{ current.rule.reference }} ·
          {{ current.impact }}
        </details>
        <div class="bar" v-if="!readonly">
          <button
            v-if="current.status !== '符合要求' && current.status !== '不适用'"
            @click="toggleRectified(current)"
          >
            {{ current.rectified ? '撤销整改标记' : '标记已整改' }}
          </button>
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
        <p v-if="current.rectified">已标记整改，待重新核验。原判定保留。</p>
        <p v-if="readonly && current.comment">{{ current.comment }}</p>
      </section>
      <div v-else class="panel">暂无匹配结果，请切换筛选条件。</div>
    </div>
  </div>
</template>
<script setup>
import { ref, computed, watch } from 'vue'
import RiskCards from './RiskCards.vue'
import { bucket, prioritize } from './risk.js'
const props = defineProps({
  items: Array,
  library: { type: Array, default: () => [] },
  readonly: Boolean,
})
const emit = defineEmits(['edit', 'preview'])
const categories = [
  { key: '废标项', label: '废标项' },
  { key: '负偏离', label: '负偏离' },
  { key: '评分点可见性', label: '评分点' },
  { key: '最高分档', label: '最高分档' },
  { key: '跨册一致性', label: '跨册一致' },
  { key: '文字质量', label: '文字质量' },
]

const risk = ref('')
const search = ref('')
const status = ref('全部')
const filterCat = ref('')
const filterLevel = ref('')
const currentKey = ref(null)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  let list = props.items.filter((item) => {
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
    return (
      (status.value === '全部' || status.value === item.status) && matchCat && matchLevel && matchQ
    )
  })

  return list.filter((i) => !risk.value || bucket(i) === risk.value).sort(prioritize)
})
watch(risk, () => {
  onRiskFilterChange()
  filterCat.value = ''
  currentKey.value = null
})
const current = computed(() => {
  return filtered.value.find((i) => i.key === currentKey.value) || filtered.value[0] || null
})

const sources = computed(() => [
  ...new Map(
    (current.value?.evidence || []).map((e) => [
      JSON.stringify([e.kind, e.file, e.loc, e.page, e.text.trim()]),
      e,
    ])
  ).values(),
])
function countByCat(catKey) {
  return props.items.filter((i) => i.category === catKey).length
}

function resetFilters() {
  risk.value = ''
  filterCat.value = ''
  currentKey.value = null
  onRiskFilterChange()
}
function onRiskFilterChange() {
  // 切换风险分类时清空其他筛选
  search.value = ''
  status.value = '全部'
  filterLevel.value = ''
}

function setReview(text) {
  if (!current.value || props.readonly) return
  current.value.review = text === '撤销' ? '' : text
}

function toggleRectified(item) {
  if (!item || props.readonly) return
  item.rectified = !item.rectified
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
  display: grid;
  gap: 12px;
  min-width: 0;
}
.tri-column {
  display: grid;
  grid-template-columns: minmax(240px, 28%) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.left {
  background: white;
  border: 1px solid #dce5f2;
  border-radius: 12px;
  overflow: hidden;
}
.col-title {
  padding: 15px;
  font-weight: bold;
}
.list-scroll {
  max-height: 580px;
  overflow: auto;
}
.result-item {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  border-top: 1px solid #e4ebf4;
  cursor: pointer;
  padding: 12px 16px;
  text-align: left;
  width: 100%;
  border-radius: 0;
  white-space: normal;
  align-items: center;
}
.result-item.active {
  background: #edf5ff;
  box-shadow: inset 4px 0 #1865d3;
}
.item-title {
  width: 100%;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.detail {
  overflow-wrap: anywhere;
  min-width: 0;
}
.detail h3,
.detail h4,
.detail p {
  margin: 0;
}
.detail {
  display: grid;
  gap: 14px;
  line-height: 1.65;
}
.sidepair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.sidepair section {
  background: #f5f8fd;
  border-radius: 10px;
  padding: 14px;
  max-height: 340px;
  overflow: auto;
}
.sidepair section + section {
  background: #f1f8f7;
}
.quote button {
  font-size: 13px;
  color: #165db0;
  padding: 0;
  white-space: normal;
  text-align: left;
  border: 0;
  background: none;
  margin: 8px 0;
  overflow-wrap: anywhere;
}
.quote p {
  white-space: pre-wrap;
}
.advice {
  background: #edf5ff;
  padding: 12px;
  border-radius: 8px;
}
.search-input,
.review-input {
  flex: 1;
  min-width: 130px;
}
.badge.高 {
  background: #fff0ec;
  color: #b52416;
}
.badge.中 {
  background: #fff6df;
  color: #904b00;
}
.compact-choice {
  display: none;
}
@media (max-width: 850px) {
  .compact-choice {
    display: block;
    width: 100%;
    min-width: 0;
  }
  .left:has(.compact-choice) .list-scroll,
  .left:has(.compact-choice) .col-title {
    display: none;
  }
  .detail {
    padding: 12px;
  }

  .tri-column,
  .sidepair {
    grid-template-columns: minmax(0, 1fr);
  }
  .list-scroll {
    max-height: 230px;
  }
}
</style>
