<script setup>
import { ref } from 'vue'
import TimePanel from '../audit/phase3/TimePanel.vue'
import { createClock } from '../audit/phase3/time.js'
const events = ref([]),
  trials = ref({}),
  person = ref('甲'),
  version = ref(1)
const timing = ref(false)
function capture(channel) {
  timing.value = true
  const clock = createClock(
    { projectId: 'example', version: version.value, actorId: person.value, channel, demo: true },
    (e) => events.value.push(e)
  )
  clock.start('人工核验')
  setTimeout(() => {
    clock.stop()
    timing.value = false
  }, 2500)
}
</script>
<template>
  <div class="v2 lab">
    <h2>工时记录 · 独立验证</h2>
    <p>仅用于模拟操作。记录留在当前页面，刷新清空。测试按钮按实际经过时间记录 2.5 秒的模拟区间。</p>
    <div class="bar">
      <select v-model="person" aria-label="人员">
        <option>甲</option>
        <option>乙</option>
      </select>
      <select v-model="version" aria-label="版本">
        <option :value="1">V1</option>
        <option :value="2">V2</option>
      </select>
      <button :disabled="timing" @click="capture('machine')">模拟机器运行</button>
      <button :disabled="timing" @click="capture('wait')">模拟后台等待</button>
    </div>
    <TimePanel
      :key="person + version"
      project-id="example"
      :actor-id="person"
      :version="version"
      demo
      :events="events"
      :trial="trials[version]"
      @event="events.push($event)"
      @trial="trials[version] = $event"
    />
    <details>
      <summary>事件记录 · {{ events.length }}</summary>
      <div v-for="e in events" :key="e.id">
        {{ new Date(e.at).toLocaleString() }} · V{{ e.version }} · {{ e.actorId }} · {{ e.stage }} ·
        {{ e.action }} · {{ e.reason }}
      </div>
    </details>
  </div>
</template>
<style scoped>
.lab {
  padding: 26px;
  max-width: 1180px;
  margin: auto;
}
</style>
