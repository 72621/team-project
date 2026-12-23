<template>
  <div class="panel compare-wrap">
    <h3>招投标逐条响应对照表</h3>
    <div class="toolbar">
      <input v-model="kw" placeholder="搜索检查项/要求/应答" class="search" />
      <select v-model="status" class="select">
        <option value="">全部状态</option>
        <option v-for="v in new Set(all.map((r) => r.status))" :value="v">{{ v }}</option>
      </select>
    </div>
    <table class="compare-table">
      <thead>
        <tr>
          <th style="width: 42px">序号</th>
          <th style="width: 200px">检查项目</th>
          <th style="width: 220px">招标要求</th>
          <th style="width: 180px">投标应答</th>
          <th style="width: 88px">检查结果</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(row, idx) in pageRows" :key="row.key"
          ><tr :class="statusCls(row.status)">
            <td>{{ (page - 1) * 25 + idx + 1 }}</td>
            <td class="cell">{{ row.title }}</td>
            <td class="cell">{{ row.standard || '—' }}</td>
            <td class="cell">
              {{ row.response || (row.checks?.length ? '未定位到应答' : '未检查') }}
            </td>
            <td class="cell center">{{ row.status }}</td>
            <td class="center">
              <button class="btn" @click="opened = opened === row.key ? null : row.key">
                {{ opened === row.key ? '收起' : '展开' }}
              </button>
            </td>
          </tr>
          <tr v-if="opened === row.key">
            <td colspan="6">
              <div class="bar">
                <button @click="$emit('preview', row.row)">
                  招标原文 · {{ row.row.file }} {{ row.row.loc }}
                </button>
                <button v-for="ev in row.evidenceRows" @click="$emit('preview', ev)">
                  投标证据 · {{ ev.file }} {{ ev.loc }}
                </button>
              </div>
              <p v-if="row.reason">{{ row.reason }}</p>
              <p v-for="c in row.checks">{{ c.status }} · {{ c.reason }}　{{ c.advice }}</p>
              <p v-if="!row.checks?.length">暂无逐项结论，请核对检查范围与材料。</p>
            </td>
          </tr></template
        >
        <tr v-if="!pageRows.length">
          <td colspan="6" class="empty">暂无数据</td>
        </tr>
      </tbody>
    </table>
    <div class="pager">
      <button class="btn" :disabled="page <= 1" @click="page--">上一页</button>
      <span class="page">{{ page }} / {{ totalPages }}</span>
      <button class="btn" :disabled="page >= totalPages" @click="page++">下一页</button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
const props = defineProps({ run: { type: Object, default: () => ({ items: [], coverage: [] }) } })
defineEmits(['preview'])
const kw = ref('')
const status = ref('')
const page = ref(1)
const opened = ref(null)
watch([kw, status], () => {
  page.value = 1
  opened.value = null
})
const all = computed(() =>
  (props.run.coverage || []).map((c) => ({
    ...c,
    title: c.names.join('、') || '待确认要求',
    standard: c.part,
    response: (c.evidenceRows || []).map((e) => e.text).join('；'),
    status:
      { 未识别: '待确认要求', 人工排除: '无需检查', 未全部启用: '部分未检查' }[c.status] ||
      c.status,
  }))
)
const filtered = computed(() =>
  all.value.filter(
    (r) =>
      (!status.value || r.status === status.value) &&
      [r.title, r.standard, r.response]
        .join(' ')
        .toLowerCase()
        .includes(kw.value.trim().toLowerCase())
  )
)
const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / 25)))
const pageRows = computed(() => filtered.value.slice((page.value - 1) * 25, page.value * 25))
const statusCls = (st) => ({
  ok: st === '符合要求',
  bad: st === '不符合要求',
  miss: st === '缺失' || st === '未检查',
  warn: st && st !== '符合要求' && st !== '不符合要求',
})
</script>

<style scoped>
.compare-wrap {
  font-family: 'Microsoft YaHei', sans-serif;
  background: #f5f9ff;
  border: 1px solid #b8d4f0;
  border-radius: 6px;
  padding: 10px;
}
.toolbar {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
}
.search {
  flex: 1;
  padding: 6px 8px;
  border: 1px solid #9bbde0;
  border-radius: 4px;
}
.select {
  padding: 6px 8px;
  border: 1px solid #9bbde0;
  border-radius: 4px;
  background: #fff;
}
.compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  background: #fff;
}
.compare-table th {
  background: #1a5c9e;
  color: #fff;
  padding: 6px 8px;
  text-align: left;
  position: sticky;
  top: 0;
}
.compare-table td {
  border: 1px solid #cfe0f2;
  padding: 5px 8px;
  vertical-align: top;
}
.cell {
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.4;
}
.center {
  text-align: center;
}
.ok {
  background: #e8f6e8;
}
.bad {
  background: #fde8e8;
}
.miss {
  background: #fff3cd;
}
.warn {
  background: #eef4fb;
}
.empty {
  text-align: center;
  padding: 24px;
  color: #888;
}
.btn {
  padding: 4px 10px;
  border: 1px solid #1a5c9e;
  border-radius: 4px;
  background: #eaf2fc;
  color: #1a5c9e;
  cursor: pointer;
  font-size: 12px;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pager {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
}
.page {
  color: #1a5c9e;
  font-size: 13px;
}
.compare-wrap .cell {
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
}
.compare-wrap table {
  min-width: 920px;
}
</style>
