<script setup>
import { ref, computed, watch } from 'vue'

const props = defineProps({
  edit: Boolean,
  drafts: {
    type: Array,
    default: () => [],
  },
  disabled: {
    type: Boolean,
    default: false,
  },
})

const search = ref('')
const page = ref(1)
const pageSize = 10

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return props.drafts
  return props.drafts.filter(
    (d) => d.name?.toLowerCase().includes(keyword) || d.quote?.toLowerCase().includes(keyword)
  )
})

const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))

const paged = computed(() => {
  const start = (page.value - 1) * pageSize
  return filtered.value.slice(start, start + pageSize)
})

const selectedCount = computed(() => props.drafts.filter((d) => d.enabled).length)

const allSelected = computed(() => props.drafts.length > 0 && props.drafts.every((d) => d.enabled))

function selectAll() {
  if (props.disabled) return
  props.drafts.forEach((d) => (d.enabled = true))
}

function selectNone() {
  if (props.disabled) return
  props.drafts.forEach((d) => (d.enabled = false))
}

function previousPage() {
  if (page.value > 1) page.value--
}

function nextPage() {
  if (page.value < totalPages.value) page.value++
}
watch([search, totalPages], () => (page.value = 1))
</script>

<template>
  <section class="scope">
    <div class="bar">
      <input
        v-model="search"
        type="search"
        placeholder="搜索检查项名称或引用"
        aria-label="搜索检查项"
      />
      <span>已选 {{ selectedCount }} / {{ drafts.length }}</span>
    </div>

    <div v-if="!edit" class="bar actions">
      <button type="button" :disabled="disabled || allSelected" @click="selectAll">全选</button>
      <button type="button" :disabled="disabled || selectedCount === 0" @click="selectNone">
        全不选
      </button>
    </div>

    <div v-if="paged.length" class="list">
      <div v-for="d in paged" :key="d.id" class="item">
        <input
          v-if="!edit"
          v-model="d.enabled"
          type="checkbox"
          :disabled="disabled"
          :aria-label="d.name"
        />
        <span class="info">
          <template v-if="edit"
            ><input v-model.trim="d.name" maxlength="150" aria-label="检查项名称" /><textarea
              aria-label="检查条件"
              :value="d.conditions.join('\n')"
              @input="d.conditions = $event.target.value.split('\n')"
            ></textarea></template
          ><b v-else>{{ d.name }}</b>
          <small v-if="d.quote">招标原文：{{ d.quote }}</small>
          <small v-if="!edit && d.conditions">条件：{{ d.conditions.join('、') }}</small>
        </span>
      </div>
    </div>
    <p v-else class="empty">暂无可选检查项</p>

    <div class="bar pagination">
      <button type="button" :disabled="disabled || page <= 1" @click="previousPage">上一页</button>
      <span>{{ page }} / {{ totalPages }}</span>
      <button type="button" :disabled="disabled || page >= totalPages" @click="nextPage">
        下一页
      </button>
    </div>
  </section>
</template>

<style scoped>
.scope {
  display: grid;
  gap: 12px;
  color: #163755;
}
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.actions {
  justify-content: flex-start;
}
.list {
  display: grid;
  gap: 4px;
  border: 1px solid #d4e1ee;
  border-radius: 10px;
  padding: 8px;
  background: white;
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px;
  border-radius: 6px;
}
.item:hover {
  background: #f2f7fc;
}
.info {
  flex: 1;
  display: grid;
  gap: 2px;
  min-width: 0;
}
.info b {
  overflow-wrap: anywhere;
}
.info small {
  color: #526b80;
  overflow-wrap: anywhere;
}
.empty {
  margin: 0;
  color: #526b80;
  padding: 12px;
  border: 1px dashed #b8ccdf;
  border-radius: 10px;
  text-align: center;
}
.pagination {
  justify-content: center;
}
input[type='search'],
button {
  background: white;
  color: #164674;
  border: 1px solid #b8ccdf;
  border-radius: 7px;
  padding: 8px 10px;
  font: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
input[type='checkbox'] {
  width: auto;
  margin-top: 2px;
}
</style>
