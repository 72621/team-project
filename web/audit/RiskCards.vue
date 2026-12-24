<script setup>
import { ref, computed } from 'vue'

const props = defineProps({
  items: { type: Array, default: () => [] },
  modelValue: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue'])

import { bucket, labels } from './risk.js'
const categories = labels.map((key) => ({ key, label: key }))
const counts = computed(() => {
  const map = {}
  categories.forEach((c) => {
    map[c.key] = 0
  })
  props.items.forEach((item) => {
    const cat = bucket(item)
    if (map[cat] !== undefined) map[cat]++
  })
  return map
})

function selectCat(key) {
  emit('update:modelValue', props.modelValue === key ? '' : key)
}
</script>

<template>
  <div class="risk-cards">
    <button
      type="button"
      :aria-pressed="modelValue === c.key"
      v-for="c in categories"
      :key="c.key"
      class="risk-card"
      :class="[c.key, { active: modelValue === c.key }]"
      @click="selectCat(c.key)"
    >
      <div class="risk-label">{{ c.label }}</div>
      <div class="risk-count">{{ counts[c.key] }}</div>
    </button>
  </div>
</template>

<style scoped>
.risk-cards {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}
.risk-cards .risk-card {
  --ink: #b42332;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 14px 18px;
  border: 1px solid #dbe4f1;
  border-radius: 12px;
  background: white;
  color: var(--ink);
  gap: 6px;
  white-space: normal;
}
.risk-card:nth-child(2) {
  --ink: #bf510b;
}
.risk-card:nth-child(3) {
  --ink: #906400;
}
.risk-card:nth-child(4) {
  --ink: #195fc4;
}
.risk-card:nth-child(5) {
  --ink: #087754;
}
.risk-card.active,
.risk-card:hover {
  border-color: var(--ink);
  background: color-mix(in srgb, var(--ink) 6%, white);
  box-shadow: inset 0 0 0 1px var(--ink);
}
.risk-count {
  font-size: 28px;
  line-height: 1.1;
  font-weight: 750;
}
.risk-label {
  font-weight: 600;
}
@media (max-width: 740px) {
  .risk-cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 740px) {
  .risk-cards {
    gap: 6px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .risk-cards .risk-card {
    padding: 9px;
    align-items: center;
  }
  .risk-count {
    font-size: 22px;
  }
  .risk-label {
    font-size: 13px;
  }
}
</style>
