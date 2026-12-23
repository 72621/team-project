<script setup>
import { ref, nextTick, onBeforeUnmount } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
const props = defineProps({ loadDemo: Function, home: Boolean })
const tour = [
  [
    'create',
    '创建质检项目',
    '填写项目名称和行业。如果手头没有标书，可用系统示例继续，示例会保存在本机。',
  ],
  ['tender', '上传招标文件', '这里放甲方的招标正文、澄清文件和补遗。预览时留意数字、表格与缺页。'],
  ['bid', '上传投标文件', '这里放乙方的完整投标书。若材料分散，可按资格、商务、技术等类别补传。'],
  [
    'run',
    '选择检查方式',
    '点击下一步解读招标要求，再确认检查范围。首页的快速质检可直接检查全部适用项。引导期间不会启动检查。',
  ],
  [
    'report',
    '查看报告与复核',
    '七个步骤都可以直接打开。还没质检时，第 4 到 7 步可浏览只读示例。完成质检后，这里会显示当前项目的结果。',
  ],
]
const dialog = ref(),
  spot = ref(),
  i = ref(0),
  busy = ref(false)
const key = 'bzt:guide:1'
function first() {
  try {
    return !localStorage.getItem(key)
  } catch {
    return true
  }
}
const welcome = ref(first())
function dismiss() {
  welcome.value = false
  try {
    localStorage.setItem(key, 'done')
  } catch {}
}
function target() {
  return document.querySelector('[data-guide="' + tour[i.value][0] + '"]')
}
function place() {
  const el = target(),
    d = dialog.value
  if (!d?.open) return
  if (!el) return d.close()
  const r = el.getBoundingClientRect(),
    h = d.offsetHeight
  Object.assign(spot.value.style, {
    top: r.top - 4 + 'px',
    left: r.left - 4 + 'px',
    width: r.width + 8 + 'px',
    height: r.height + 8 + 'px',
  })
  d.style.left = Math.max(10, Math.min(innerWidth - d.offsetWidth - 10, r.left)) + 'px'
  d.style.top =
    Math.max(
      10,
      Math.min(
        innerHeight - h - 10,
        r.bottom + h + 22 < innerHeight ? r.bottom + 14 : r.top - h - 14
      )
    ) + 'px'
}
async function show(n) {
  dismiss()
  i.value = n
  await nextTick()
  if (!target()) return
  target().scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  if (!dialog.value.open) dialog.value.showModal()
  place()
  window.addEventListener('resize', place)
  document.addEventListener('scroll', place, true)
}
async function advance() {
  if (!i.value) {
    busy.value = true
    try {
      await props.loadDemo()
    } finally {
      busy.value = false
    }
    if (!dialog.value.open || !document.querySelector('[data-guide=tender]'))
      return dialog.value.close()
  }
  if (i.value === tour.length - 1) dialog.value.close()
  else show(i.value + 1)
}
function clear() {
  window.removeEventListener('resize', place)
  document.removeEventListener('scroll', place, true)
}
onBeforeUnmount(clear)

defineExpose({ show })
</script>
<template>
  <div v-if="home && welcome" class="intro help-only">
    <b>第一次使用？</b><span>用示例了解上传、质检和复核。</span>
    <button @click="show(0)">开始引导<ArrowRight /></button><button @click="dismiss">跳过</button>
  </div>
  <dialog ref="dialog" class="guide" aria-label="操作引导" @close="clear">
    <div ref="spot" class="spot"></div>
    <small>操作引导　{{ i + 1 }} / {{ tour.length }}</small>
    <div aria-live="polite">
      <h2>{{ tour[i][1] }}</h2>
      <p>{{ tour[i][2] }}</p>
    </div>
    <div class="actions">
      <button class="plain" @click="dialog.close()">跳过引导</button>
      <button v-if="i > 1" @click="show(i - 1)">上一步</button>
      <button class="primary" :disabled="busy" @click="advance">
        {{ i === 0 ? '用示例继续' : i === tour.length - 1 ? '完成' : '下一步' }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
:global(body:has(.guide[open])),
:global(body:has(.support[open])) {
  overflow: hidden;
}
.intro {
  margin: 12px 0;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 9px 16px;
  background: #eef5ff;
  border: 1px solid #d5e5ff;
  color: #31567f;
  border-radius: 10px;
  font-size: 13px;
}
.intro span {
  flex: 1 1 240px;
}
.intro button {
  min-height: 30px;
  color: #155dc9;
  padding: 0 10px;
  border-color: #d4e4ff;
}
.intro button:last-child {
  background: transparent;
  border: 0;
  color: #506688;
}
.guide {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(348px, calc(100vw - 20px));
  max-width: none;
  overflow: visible;
  border: 0;
  padding: 20px;
  border-radius: 14px;
  color: #193052;
  box-shadow: 0 10px 50px #132c5333;
}
.guide::backdrop {
  background: transparent;
}
.spot {
  position: fixed;
  z-index: -1;
  pointer-events: none;
  box-shadow:
    0 0 0 3px #79b7ff,
    0 0 0 200vmax #10264491;
  border-radius: 10px;
}
.guide[open] {
  isolation: isolate;
}
.guide[open]::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: white;
  z-index: -1;
  transform: translateZ(0);
}
.guide .spot {
  z-index: -2;
}
.guide small {
  color: #155dc9;
  font-weight: bold;
}
h2 {
  font-size: 18px;
  margin: 8px 0;
}
p {
  margin: 0 0 16px;
  line-height: 1.75;
  color: #47607f;
}
.actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.actions button.primary {
  background: #155dc9;
  box-shadow: none;
}
.actions button {
  padding: 0 10px;
  font-size: 13px;
}
.actions .plain {
  margin-right: auto;
  color: #526886;
  padding: 0;
}
</style>
