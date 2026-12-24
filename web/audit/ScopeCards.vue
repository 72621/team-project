<script setup>
import { ref, computed } from 'vue'
import { categories } from './parse.js'

const props = defineProps({
  rules: Array,
  config: Object,
})

const expanded = ref({})

const names = {
  资格: '资格审查',
  商务: '商务与报价',
  技术: '技术要求',
  评分: '评分标准',
  人员: '人员资质',
  文字: '文字与格式',
}
const selectable = (r) => r.priority !== '不适用' && !(r.conflict && !r.confirmed)
const groups = computed(() =>
  categories
    .map((category) => {
      const items = props.rules.filter(
        (r) =>
          r.category === category &&
          (props.config.mode === '专项'
            ? ['全部', category].includes(props.config.category)
            : props.config.mode === '自定义'
              ? r.origin === '自定义'
              : true)
      )
      const valid = items.filter(selectable)
      return {
        category,
        items,
        valid,
        total: valid.length,
        selectedCount: valid.filter((r) => r.enabled !== false).length,
      }
    })
    .filter((g) => g.items.length)
)
function toggleRule(rule, checked) {
  if (!selectable(rule)) return
  rule.enabled = checked
  if (rule.origin !== '自定义') rule.manual = true
}
function excerpt(text, len = 60) {
  if (!text) return ''
  const clean = String(text).replace(/\s+/g, ' ').trim()
  return clean.length > len ? clean.slice(0, len) + '…' : clean
}
</script>

<template>
  <div class="scope-cards">
    <p v-if="!groups.length">暂无此类检查项。可在高级设置中添加自定义规则。</p>
    <div v-for="g in groups" :key="g.category" class="card">
      <div class="card-header">
        <input
          type="checkbox"
          :checked="g.total > 0 && g.selectedCount === g.total"
          :indeterminate="g.selectedCount > 0 && g.selectedCount < g.total"
          :disabled="!g.total"
          :aria-label="'全选' + names[g.category]"
          @change="g.valid.forEach((r) => toggleRule(r, $event.target.checked))"
        />
        <span class="card-title">{{ names[g.category] }}</span>
        <span class="card-count">{{ g.selectedCount }}/{{ g.total }}</span>
        <button
          class="toggle-btn"
          :aria-expanded="!!expanded[g.category]"
          @click="expanded[g.category] = !expanded[g.category]"
        >
          {{ expanded[g.category] ? '折叠' : '展开' }}
        </button>
      </div>
      <div v-if="expanded[g.category]" class="card-body">
        <div v-for="r in g.items" :key="r.id" class="rule-item">
          <label class="rule-label">
            <input
              type="checkbox"
              :checked="r.enabled !== false && r.priority !== '不适用'"
              :disabled="!selectable(r)"
              @change="toggleRule(r, $event.target.checked)"
            />
            <span class="rule-name">{{ r.name }}</span>
            <span class="rule-status">{{
              r.conflict && !r.confirmed ? '待确认' : r.priority
            }}</span>
          </label>
          <div class="rule-excerpt">{{ excerpt(r.standard || r.source?.text) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.scope-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  align-items: start;

  column-gap: 16px;
}

.card-body {
  max-height: 320px;
  overflow: auto;
}
.card {
  display: inline-block;
  width: 100%;
  margin-bottom: 12px;
  background: white;
  border: 1px solid #d0dbe8;
  border-radius: 8px;
  break-inside: avoid;
  overflow: hidden;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: #eef4fa;
  border-bottom: 1px solid #d0dbe8;
}

.card-title {
  flex: 1;
  font-weight: 600;
  color: #0d2b4e;
}

.card-count {
  font-size: 13px;
  color: #416991;
}

.toggle-btn {
  padding: 4px 10px;
  font-size: 12px;
  color: #195ebe;
  background: white;
  border: 1px solid #b8ccdf;
  border-radius: 6px;
  cursor: pointer;
}

.toggle-btn:hover {
  background: #e9f4ff;
}

.card-body {
  padding: 6px 12px 10px;
}

.rule-item {
  padding: 8px 0;
  border-bottom: 1px solid #e8eef5;
}

.rule-item:last-child {
  border-bottom: none;
}

.rule-label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.rule-name {
  flex: 1;
  font-size: 14px;
  color: #163755;
}

.rule-status {
  font-size: 12px;
  color: #963b00;
  white-space: nowrap;
}

.rule-excerpt {
  font-size: 12px;
  color: #5b6f84;
  line-height: 1.5;
  margin-top: 4px;
  padding-left: 24px;
  overflow-wrap: anywhere;
}

input[type='checkbox'] {
  width: 16px;
  height: 16px;
  cursor: pointer;
  flex-shrink: 0;
}

input[type='checkbox']:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
