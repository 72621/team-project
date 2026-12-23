<script setup>
import { ref, computed } from 'vue'
import { split, execute } from '../audit/run.js'
import { matrix, projectRules } from '../audit/coverage.js'
import Coverage from '../audit/Coverage.vue'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
import { decode } from '../audit/input.js'
import { coverageSnapshot } from '../audit/phase3/coverageStats.js'
const props = defineProps({ samples: { type: Array, default: () => [] } })
const state = ref(null),
  run = ref(null),
  dialog = ref(null),
  selected = ref(null),
  busy = ref(false)
const entries = computed(() =>
  matrix(split(state.value.docs).tender, state.value.rules, state.value.config)
)
function parse() {
  const a = state.value
  const { tender, bid } = split(a.docs)
  a.rules = projectRules(tender, a.rules, bid)
  run.value = null
}
async function setup() {
  const docs = props.samples.length
    ? [...props.samples]
    : [
        await decode(
          new File(
            ['故障响应时间不超过30分钟，恢复时间不超过4小时。\n服务方案：评委综合评价，满分5分。'],
            '要求.txt'
          ),
          '招标文件'
        ),
        await decode(new File(['响应时间60分钟，故障恢复时间8小时。'], '承诺.txt'), '投标文件'),
      ]
  docs.push(
    await decode(new File(['目录\n封面附记\n说明：均使用北京时间。'], '补充说明.txt'), '招标文件')
  )
  state.value = { docs, rules: [], config: { mode: '全量', category: '技术' }, runs: [] }
  parse()
}
async function check() {
  busy.value = true
  try {
    const a = state.value
    const r = await execute(a, { engine, scorer })
    r.phase3 = { coverage: coverageSnapshot(a.docs, r.coverage, a.config) }
    run.value = r
  } finally {
    busy.value = false
  }
}
function preview(row) {
  selected.value = row
  dialog.value.showModal()
}
setup()
</script>
<template>
  <div class="v2 lab" v-if="state">
    <div class="bar">
      <h2>覆盖矩阵 · 合成演示材料</h2>
      <button v-if="!run" class="primary" @click="check" :disabled="busy">执行核验</button>
      <button v-else @click="run = null">返回配置</button>
    </div>
    <Coverage
      :key="!!run"
      :entries="run?.coverage || entries"
      :docs="state.docs"
      :readonly="!!run"
      :snapshot="run?.phase3.coverage"
      :rules="state.rules"
      :config="state.config"
      :incomplete="state.docs.some((d) => d.warnings.length)"
      @preview="preview"
      @reparse="parse"
    />
    <dialog ref="dialog">
      <h3>{{ selected?.file }} · {{ selected?.loc }}</h3>
      <p>{{ selected?.text || '未取得有效正文，请核对原页' }}</p>
      <button @click="dialog.close()">关闭</button>
    </dialog>
  </div>
</template>
<style scoped>
.lab {
  padding: 22px;
  max-width: 1230px;
  margin: auto;
}
dialog {
  border: 0;
  border-radius: 10px;
  max-width: 550px;
}
</style>
