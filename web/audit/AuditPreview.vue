<script setup>
import { scoreSheets } from './scoreSummary.js'
import { excel } from './excel.js'
function downloadSample() {
  const name = '云海市智慧校园项目（只读示例）'
  const version = 'V' + (index.value + 1)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(excel(scoreSheets(run.value, name, version)))
  link.download = name + '-' + version + '-得分明细.xlsx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

import { computed, ref, shallowRef } from 'vue'
import { ArrowRight, Eye } from 'lucide-vue-next'
import { loadPreview } from './preview.js'
import { steps } from '../help.js'
import Compare from './Compare.vue'
import Coverage from './Coverage.vue'
import Evidence from './Evidence.vue'
import Grading from './Grading.vue'
import Recheck from './Recheck.vue'
import Standards from './Standards.vue'

const props = defineProps({ step: Number, hasTender: Boolean, hasBid: Boolean })
const emit = defineEmits(['navigate', 'preview'])
const sample = shallowRef(null)
const failed = ref(false)
const index = ref(0)
const run = computed(() => sample.value?.runs[index.value])
const ready = computed(() => props.hasTender && props.hasBid)
const action = computed(() => {
  if (ready.value) return '去确认质检范围'
  if (props.hasTender) return '补传投标材料'
  return props.hasBid || props.step === 1 ? '上传招标文件' : '去上传文件'
})
async function load() {
  failed.value = false
  try {
    sample.value = await loadPreview()
  } catch {
    failed.value = true
  }
}
function select(i) {
  index.value = i
  emit('navigate', 5)
}
load()
</script>

<template>
  <section class="browse" :aria-label="steps[step] + '功能预览'">
    <div class="bar panel browse-intro">
      <Eye :size="21" aria-hidden="true" />
      <div class="intro-copy">
        <strong>功能预览 · 云海市智慧校园项目</strong>
        <div>
          以下为只读示例，不计入当前项目。{{
            ready
              ? '确认范围并运行质检后，即可查看本项目结果。'
              : '可随时切换上方步骤，稍后再补充材料。'
          }}
        </div>
      </div>
      <select v-if="run && step >= 3 && step <= 5" v-model="index" aria-label="示例版本">
        <option :value="0">示例 V1 · 初稿</option>
        <option :value="1">示例 V2 · 修订稿</option>
      </select>
      <button class="primary" @click="emit('navigate', ready ? 2 : 0)">
        {{ action }} <ArrowRight :size="15" aria-hidden="true" />
      </button>
    </div>
    <div v-if="failed" class="panel" role="alert">
      示例加载失败。<button @click="load">重试</button>
    </div>
    <p v-else-if="!run" role="status">正在准备示例…</p>
    <template v-else>
      <Standards
        v-if="step === 1"
        :rows="sample.tender"
        readonly
        @preview="emit('preview', $event)"
      />
      <Grading
        v-if="step === 4"
        :key="index"
        :run="run"
        readonly
        sample
        @export="downloadSample"
        @preview="emit('preview', $event)"
      />
      <Coverage
        v-if="step === 5"
        :key="index"
        :entries="run.coverage"
        :snapshot="run.phase3.coverage"
        readonly
        @preview="emit('preview', $event)"
      />
      <Evidence
        v-if="step === 3 || step === 5"
        :key="index"
        :items="run.items"
        readonly
        @preview="emit('preview', $event)"
      />
      <details v-if="step === 3" class="panel">
        <summary>全部招投标逐条对照</summary>
        <Compare v-if="step === 3" :key="index" :run="run" @preview="emit('preview', $event)" />
      </details>
      <Recheck
        v-if="step === 6"
        :runs="sample.runs"
        :index="index"
        readonly
        @select="select"
        @preview="emit('preview', $event)"
      />
    </template>
  </section>
</template>

<style scoped>
.v2 .browse-intro {
  background: #f0f6ff;
  border-color: #c8daf7;
  color: #194d9c;
  gap: 14px;
}
.intro-copy {
  flex: 1 1 320px;
}
.intro-copy div {
  color: #486287;
  font-size: 13px;
  margin-top: 3px;
}
.browse-intro button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
</style>
