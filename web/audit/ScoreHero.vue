<template>
  <div class="score-hero">
    <div class="score-card">
      <div>
        <strong>{{ summary.label }}</strong>
        <div class="score-left">
          <div v-if="isPending" class="score-pending">待核定</div>
          <template v-else>
            <div class="score-value">{{ displayValue }}</div>
            <div class="score-max">/ {{ displayMax }}</div>
          </template>
        </div>
      </div>
      <div class="score-right">
        <div class="stat-row">
          <span class="stat-label">已计入</span>
          <span class="stat-value">{{ summary.count }}</span>
        </div>
        <div class="stat-row">
          <span class="stat-label">待核定</span>
          <span class="stat-value pending">{{ summary.pending }}</span>
        </div>
        <button
          class="export-btn"
          :disabled="!summary.count && !summary.pending"
          @click="$emit('export')"
        >
          导出得分 Excel
        </button>
      </div>
    </div>
    <div v-if="summary.note" class="score-note">{{ summary.note }}</div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  summary: {
    type: Object,
    required: true,
  },
})

defineEmits(['export'])

const isPending = computed(() => {
  return (
    props.summary.value === null ||
    props.summary.value === undefined ||
    props.summary.max === null ||
    props.summary.max === undefined
  )
})

const displayValue = computed(() => {
  return props.summary.value ?? '—'
})

const displayMax = computed(() => {
  return props.summary.max ?? '—'
})
</script>

<style scoped>
.score-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.score-card {
  display: flex;
  align-items: stretch;
  background: #ffffff;
  border: 1px solid #dbe4f0;
  border-radius: 14px;
  box-shadow: 0 4px 14px rgba(30, 90, 160, 0.08);
  overflow: hidden;
  padding: 20px 24px;
  gap: 24px;
  flex-wrap: wrap;
}

.score-left {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 130px;
}

.score-pending {
  font-size: 28px;
  font-weight: 700;
  color: #4a6fa5;
  letter-spacing: 2px;
  padding: 8px 0;
}

.score-value {
  font-size: 52px;
  font-weight: 800;
  color: #1e5aa8;
  line-height: 1;
}

.score-max {
  font-size: 22px;
  font-weight: 600;
  color: #7a95b8;
  line-height: 1;
}

.score-right {
  display: flex;
  flex-direction: column;
  gap: 8px;
  justify-content: center;
  flex: 1;
  min-width: 160px;
}

.stat-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}

.stat-label {
  font-size: 14px;
  color: #5a6f8c;
  font-weight: 500;
}

.stat-value {
  font-size: 18px;
  font-weight: 700;
  color: #1e5aa8;
  min-width: 28px;
  text-align: right;
}

.stat-value.pending {
  color: #c07c1f;
}

.export-btn {
  margin-top: 6px;
  padding: 10px 18px;
  background: #1e5aa8;
  color: #ffffff;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s;
  white-space: nowrap;
  align-self: flex-start;
}

.export-btn:hover:not(:disabled) {
  background: #164a8c;
}

.export-btn:disabled {
  background: #c5d2e2;
  cursor: not-allowed;
}

.score-note {
  font-size: 13px;
  color: #6a7f9b;
  padding: 4px 8px;
  line-height: 1.5;
}

@media (max-width: 420px) {
  .score-card {
    padding: 16px;
    gap: 16px;
  }
  .score-value {
    font-size: 40px;
  }
  .score-max {
    font-size: 18px;
  }
  .score-pending {
    font-size: 22px;
  }
  .export-btn {
    width: 100%;
    align-self: stretch;
  }
  .score-left {
    min-width: 100px;
  }
}
</style>
