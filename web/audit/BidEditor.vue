<script setup>
import { ref, computed, nextTick } from 'vue'
import { asText, revise } from '../proposal/flow.js'

const props = defineProps({ project: Object })
const emit = defineEmits(['recheck'])
const docs = computed(() => props.project.audit2.docs.filter((d) => d.kind !== '招标文件'))
const chosen = ref(),
  draft = ref(''),
  author = ref(''),
  note = ref(''),
  box = ref(),
  area = ref(),
  alert = ref('')
function select(d, row) {
  chosen.value = d
  draft.value = d ? asText([d]) : ''
  const pos = d?.rows.findIndex((r) => r.loc === row?.loc && r.text === row?.text)
  if (pos >= 0)
    nextTick(() => {
      const start = d.rows.slice(0, pos).reduce((n, r) => n + r.text.length + 1, 0)
      area.value.focus()
      area.value.setSelectionRange(start, start + row.text.length)
      area.value.scrollTop = Math.max(0, (pos - 2) * 25)
    })
}
function open(item) {
  alert.value = ''
  note.value = item ? [item.title, item.reason, item.advice].join(' · ') : ''
  const row = item?.evidence.find((e) => e.kind !== '招标文件')
  const match =
    row &&
    docs.value.find(
      (d) =>
        d.name === row.file &&
        d.kind === row.kind &&
        d.rows.some((r) => r.text === row.text && r.loc === row.loc)
    )
  select(match || docs.value[0], row)
  box.value.showModal()
}
async function download() {
  const { word } = await import('../files.js')
  const url = URL.createObjectURL(
    word({ name: props.project.name, bid: draft.value, demo: props.project.demo }, 'bid')
  )
  const link = document.createElement('a')
  link.href = url
  link.download = chosen.value.name + '-整改稿.docx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
function commit() {
  try {
    revise(props.project, chosen.value, draft.value, author.value)
    box.value.close()
    emit('recheck')
  } catch (e) {
    alert.value = e.message
  }
}
defineExpose({ open })
</script>
<template>
  <dialog ref="box" class="rewrite">
    <div class="bar">
      <h2>修订投标正文</h2>
      <button @click="box.close()">取消</button>
    </div>
    <p v-if="note" class="quote">{{ note }}</p>
    <p>
      仅修订提取文本，原文件不会被改写。表格、签章及版式请回到源文件核验。保存后保留上版快照，其他分册不变。
    </p>
    <div class="bar">
      <select
        :value="chosen?.id"
        @change="select(docs.find((d) => d.id === $event.target.value))"
        aria-label="待改分册"
      >
        <option v-for="d in docs" :value="d.id">{{ d.kind }} · {{ d.name }}</option>
      </select>
      <input v-model="author" placeholder="修订人或部门" maxlength="50" />
    </div>
    <textarea ref="area" v-model="draft" aria-label="整改正文" rows="13" style="margin: 14px 0" />
    <div class="bar">
      <button :disabled="!chosen || !draft.trim()" @click="download">导出整改稿 Word</button>
      <button
        class="primary"
        :disabled="!author.trim() || !chosen || !draft.trim() || draft === asText([chosen])"
        @click="commit"
      >
        保存并进入复核
      </button>
      <span role="alert">{{ alert }}</span>
    </div>
  </dialog>
</template>
<style scoped>
dialog.rewrite {
  width: min(870px, 94vw);
  max-height: 92vh;
  overflow: auto;
}
</style>
