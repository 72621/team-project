<script setup>
import { ref, computed } from 'vue'
import { cloudProject, nextDemo, demoProject } from '../audit/phase3/demo.js'
import { execute } from '../audit/run.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
import { opportunitySnapshot } from '../audit/phase3/opportunities.js'
import Grading from '../audit/Grading.vue'
import '../style.css'

let project
const runs = ref([])
const selected = ref(0)
const busy = ref(false)
const detail = ref(null),
  dialog = ref()
const run = computed(() => runs.value[selected.value])
const limit = ref(30)
async function load(reset) {
  if (busy.value) return
  busy.value = true
  try {
    if (reset) {
      project = cloudProject()
      const a = project.audit2
      const row = a.docs[0].rows.find((r) => r.text.includes('30分钟'))
      row.text = row.text.replace('30分钟', limit.value + '分钟')
      a.rules = demoProject(a.docs).audit2.rules
    } else project = nextDemo(project)
    const a = project.audit2
    const result = await execute(a, { engine, scorer })
    result.phase3 = opportunitySnapshot(result.scores, a.demo29)
    a.runs.push(result)
    runs.value = a.runs
    selected.value = a.runs.length - 1
  } finally {
    busy.value = false
  }
}
function show(row) {
  detail.value = row
  dialog.value.showModal()
}
function remove() {
  const input = project.audit2.demo29
  input.assets[3].acceptance = null
  run.value.phase3 = opportunitySnapshot(run.value.scores, input)
}
function status(key) {
  return run.value.items.some((i) => i.reason.includes(key + ' 负偏离'))
    ? '异常'
    : run.value.items.some((i) => i.reason.startsWith(key) && i.status === '符合要求')
      ? '符合'
      : '待核'
}
load(true)
</script>
<template>
  <div class="preview">
    <div class="heading">
      <h2>云海市智慧校园项目</h2>
      <span>合成演示材料 · 本页仅供离线验证，刷新重置</span>
    </div>
    <div class="actions">
      <button
        v-for="(_, i) in runs"
        :key="i"
        :class="{ primary: i === selected }"
        @click="selected = i"
      >
        V{{ i + 1 }}
      </button>
      <button v-if="runs.length < 3 && limit === 30" :disabled="busy" @click="load(false)">
        审查下一版
      </button>
      <select v-model.number="limit" aria-label="响应上限">
        <option :value="30">上限 30 分钟</option>
        <option :value="90">上限 90 分钟</option>
      </select>
      <button @click="load(true)" :disabled="busy">重新导入 V1</button>
      <button v-if="runs.length === 1" @click="remove">移除第 4 份验收证明</button>
      <strong v-if="run">响应{{ status('响应时间') }} · 恢复{{ status('恢复时间') }}</strong>
    </div>
    <Grading
      v-if="run"
      :key="run.date"
      :run="run"
      :readonly="selected !== runs.length - 1"
      @preview="show"
    />
    <dialog ref="dialog">
      <h3>{{ detail?.file }} · {{ detail?.loc }} · {{ detail?.revision }}</h3>
      <p>{{ detail?.text }}</p>
      <button @click="dialog.close()">关闭</button>
    </dialog>
  </div>
</template>
<style scoped>
.preview {
  max-width: 1280px;
  margin: auto;
  padding: 22px;
}
.actions,
.heading {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 14px;
}
.heading span {
  color: #576b87;
}
.actions strong {
  margin-left: auto;
}
dialog {
  border: none;
  border-radius: 12px;
  max-width: 540px;
}
dialog::backdrop {
  background: #14244766;
}
:deep(.risk-banner button) {
  display: none;
}
</style>
