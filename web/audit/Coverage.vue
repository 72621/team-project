<script setup>
import { computed, ref, watch } from 'vue'
import { supplement } from './coverage.js'
const props = defineProps({ entries: Array, config: Object, rules: Array, readonly: Boolean })
defineEmits(['preview', 'reparse'])
const filter = ref('全部'),
  query = ref(''),
  page = ref(1),
  editor = ref(null),
  selected = ref(null),
  reason = ref(''),
  field = ref('')
const counts = computed(() => {
  const totals = { 全部: props.entries.length }
  for (const x of props.entries) totals[x.status] = (totals[x.status] || 0) + 1
  return totals
})
const visible = computed(() =>
  props.entries.filter(
    (x) =>
      (filter.value === '全部' || x.status === filter.value) &&
      [x.row.file, x.part, ...x.names].join(' ').includes(query.value.trim())
  )
)
const pages = computed(() => Math.max(1, Math.ceil(visible.value.length / 50)))
watch([filter, query], () => (page.value = 1))
watch(pages, (n) => (page.value = Math.min(n, page.value)))
watch(counts, (c) => {
  if (!c[filter.value]) filter.value = '全部'
})
function open(x) {
  selected.value = x
  reason.value = ''
  field.value = ''
  editor.value.showModal()
}
function resolve(exclude) {
  const { key } = selected.value
  const decisions = (props.config.dispositions ??= {})
  if (exclude) decisions[key] = { reason: reason.value.trim() }
  else {
    const rule = supplement(selected.value, field.value)
    props.rules.push(rule)
    decisions[key] = { ruleId: rule.id }
  }
  editor.value.close()
}
</script>
<template>
  <section class="panel coverage">
    <div class="bar">
      <h3>招标条款覆盖矩阵</h3>
      <button v-if="!readonly" @click="$emit('reparse')">重新提取</button>
    </div>
    <p>
      按已解析的原文条件统计，重复来源分别列出。{{
        readonly ? '结果来自本次质检快照。' : '已配置表示已纳入当前模式，执行后才能确认结果。'
      }}
    </p>
    <div class="bar">
      <button
        v-for="(count, label) in counts"
        :key="label"
        :class="{ primary: filter === label }"
        @click="filter = label"
      >
        {{ label }} {{ count }}
      </button>
      <input
        type="search"
        v-model="query"
        placeholder="搜索文件、条件或规则"
        aria-label="检索条款"
      />
    </div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>来源</th>
            <th>原文条件</th>
            <th>审查规则</th>
            <th>覆盖状态</th>
            <th>{{ readonly ? '投标证据' : '处理' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="x in visible.slice((page - 1) * 50, page * 50)" :key="x.key">
            <td>
              <button @click="$emit('preview', x.row)">{{ x.row.file }} · {{ x.row.loc }}</button>
            </td>
            <td>{{ x.part }}</td>
            <td>{{ x.names.join('、') || '—' }}</td>
            <td>
              <strong :class="{ warn: !['已配置', '符合要求', '人工排除'].includes(x.status) }">{{
                x.status
              }}</strong
              ><small>{{ x.reason }}</small>
            </td>
            <td v-if="readonly">{{ x.evidence.join('；') || '—' }}</td>
            <td v-else>
              <button v-if="x.status === '未识别'" @click="open(x)">人工处理</button>
              <button v-else-if="x.reason" @click="delete config.dispositions[x.key]">
                撤销排除
              </button>
              <span v-else>重点审查中编辑</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="!visible.length">{{ entries.length ? '没有匹配的条件' : '请先上传招标文件' }}</p>
    <div class="bar" v-if="pages > 1">
      <button :disabled="page === 1" @click="page--">上一页</button>{{ page }} / {{ pages
      }}<button :disabled="page === pages" @click="page++">下一页</button>
    </div>
    <dialog ref="editor">
      <h3>核对未识别条件</h3>
      <p>{{ selected?.part }}</p>
      <label>补充检查字段<input v-model="field" placeholder="例如，驻场人数" /></label>
      <button :disabled="!field.trim()" @click="resolve(false)">确认为自定义规则</button>
      <label>或填写排除原因<input v-model="reason" placeholder="例如，仅为封面说明" /></label>
      <button :disabled="!reason.trim()" @click="resolve(true)">确认排除</button>
      <button @click="editor.close()">取消</button>
    </dialog>
  </section>
</template>
<style scoped>
.coverage {
  min-width: 0;
}
.coverage table {
  width: 100%;
  min-width: 740px;
  table-layout: fixed;
}
.coverage th:nth-child(2) {
  width: 32%;
}
.coverage td,
.coverage button {
  white-space: normal;
  overflow-wrap: anywhere;
}
.coverage small,
.coverage label {
  display: block;
  margin: 8px 0;
}
.coverage .warn {
  color: #a13d08;
}
.coverage dialog {
  max-width: min(460px, 90vw);
  border: 1px solid #cedbec;
  border-radius: 15px;
  padding: 24px;
}
.coverage dialog::backdrop {
  background: #11284266;
}
</style>
