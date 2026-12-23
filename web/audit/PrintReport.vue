<template>
  <Teleport to="body">
    <div v-show="false" class="print-root v2">
      <div class="print-content panel" ref="printRef">
        <div class="print-header">
          <h1 class="print-title">{{ title }}</h1>
          <div class="print-meta muted">{{ printDate }}</div>
        </div>
        <div v-for="(table, idx) in tables" :key="idx" class="print-table-wrap">
          <h3>{{ table.name }}</h3>
          <table class="print-table">
            <thead>
              <tr>
                <th v-for="(c, i) in table.rows[0]" :key="i">{{ c }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rIdx) in table.rows.slice(1)" :key="rIdx">
                <td v-for="(cell, cIdx) in row" :key="cIdx">{{ cell }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'

const props = defineProps({
  tables: { type: Array, required: true },
  title: { type: String, required: true },
})

const printRef = ref(null)
const printDate = new Date().toLocaleString('zh-CN')

function print() {
  const html = document.documentElement
  html.classList.add('print-mode-v2')
  window.print()
  html.classList.remove('print-mode-v2')
}

onBeforeUnmount(() => {
  const html = document.documentElement
  html.classList.remove('print-mode-v2')
})

defineExpose({ print })
</script>

<style scoped>
.print-root {
  display: none;
}
</style>

<style>
@media print {
  html.print-mode-v2 body > :not(.print-root) {
    display: none !important;
  }
  html.print-mode-v2 .print-root {
    display: block !important;
    position: static;
    left: 0;
    top: 0;
    width: 100%;
  }
  html.print-mode-v2 .print-root * {
    visibility: visible;
  }
  html.print-mode-v2 .print-content {
    overflow: visible;
    border: 0;
    box-shadow: none;
    width: 100%;
    padding: 0;
    margin: 0;
    background: #ffffff;
    color: #1e293b;
    font-family: 'Microsoft YaHei', 'PingFang SC', 'Helvetica Neue', Arial, sans-serif;
  }
  html.print-mode-v2 .print-header {
    margin-bottom: 12px;
  }
  html.print-mode-v2 .print-title {
    font-size: 22px;
    font-weight: 700;
    color: #0f4a7a;
    margin: 0 0 4px 0;
  }
  html.print-mode-v2 .print-meta {
    font-size: 12px;
    color: #64748b;
  }
  html.print-mode-v2 .print-table-wrap {
    margin-bottom: 18px;
    page-break-inside: auto;
  }
  html.print-mode-v2 .print-table {
    min-width: 0 !important;
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    word-break: break-all;
    overflow-wrap: anywhere;
    font-size: 11px;
    line-height: 1.4;
  }
  html.print-mode-v2 .print-table td {
    border: 1px solid #cbd5e1;
    padding: 6px 8px;
    vertical-align: top;
    white-space: normal;
    word-break: break-all;
  }
  html.print-mode-v2 .print-table thead {
    page-break-after: auto;
  }
  html.print-mode-v2 .print-table tr {
    page-break-inside: avoid;
  }
  html.print-mode-v2 .print-table th {
    background: #eef2f6 !important;
    font-weight: 700;
    color: #0f4a7a;
    text-align: center;
  }
  @page {
    size: A4 landscape;
    margin: 14mm 12mm;
  }
}
</style>
