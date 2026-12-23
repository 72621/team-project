<script setup>
import { ref, nextTick } from 'vue'
import { api } from './ai.js'
import { kinds, accept, decode, replaceDocs, previewPdf } from './input.js'
const enhanced = ref(false)
const props = defineProps({ disabled: Boolean, docs: { type: Array, required: true } })
const emit = defineEmits(['update:docs', 'preview'])
const kind = ref(kinds[0]),
  paste = ref(''),
  busy = ref(''),
  percent = ref(0),
  errors = ref([])
const sources = new Map()
const viewer = ref(),
  canvas = ref(),
  current = ref(null),
  page = ref(1),
  previewError = ref('')
async function upload(files, old) {
  if (busy.value || props.disabled) return
  errors.value = []
  const items = []
  const category = old?.kind ?? kind.value
  try {
    for (const file of Array.from(files)) {
      busy.value = file.name
      percent.value = 0
      try {
        let doc
        if (enhanced.value && /\.(pdf|docx|png|jpe?g)$/i.test(file.name)) {
          const data = new FormData()
          data.append('file', file)
          data.append('kind', category)
          doc = await api('documents', data)
          doc.id = crypto.randomUUID()
          percent.value = 100
        } else
          doc = await decode(file, category, (value) => (percent.value = Math.round(value * 100)))
        items.push(doc)
        sources.set(doc.id, file)
      } catch (e) {
        errors.value.push(file.name + ' · ' + e.message)
      }
    }
    if (!items.length) return
    if (old && (errors.value.length || items.some((d) => !d.rows.length))) {
      errors.value.push('替换未完成，已保留原文件。')
      for (const item of items) sources.delete(item.id)
      return
    }
    emit('update:docs', replaceDocs(props.docs, items, old?.id))
    if (old) sources.delete(old.id)
  } finally {
    busy.value = ''
  }
}
function pick(event, old) {
  upload(event.target.files, old)
  event.target.value = ''
}
function addText() {
  upload([new File([paste.value], '粘贴-' + Date.now() + '.txt')])
  paste.value = ''
}
function change(doc, kind) {
  emit(
    'update:docs',
    props.docs.map((d) =>
      d === doc ? { ...d, kind, rows: d.rows.map((r) => ({ ...r, kind })) } : d
    )
  )
}
function remove(doc) {
  sources.delete(doc.id)
  emit('update:docs', replaceDocs(props.docs, [], doc.id))
}
async function show(doc, n = 1) {
  current.value = doc
  page.value = n
  previewError.value = ''
  await nextTick()
  if (!viewer.value.open) viewer.value.showModal()
  if (canvas.value) {
    try {
      await previewPdf(sources.get(doc.id), n, canvas.value)
    } catch {
      previewError.value = '无法预览此页，请核对页码或原始文件。'
    }
  }
}
defineExpose({ show, canShow: (doc) => sources.has(doc.id) && /\.pdf$/i.test(doc.name) })
function selectRow(r) {
  emit('preview', r)
  viewer.value.close()
}
</script>
<template>
  <section class="intake">
    <p v-if="disabled">请先在 AI 核验中完成或取消当前任务，再替换资料。</p>
    <div>
      <input id="enhanced" type="checkbox" v-model="enhanced" :disabled="!!busy || disabled" />
      <label for="enhanced">本机增强解析 · 表格结构、图片及扫描 OCR（需启动本地服务）</label>
    </div>
    <header>
      <h2>项目文件</h2>
      <select v-model="kind" aria-label="上传分类" :disabled="!!busy || disabled">
        <option v-for="k in kinds" :key="k">{{ k }}</option>
      </select>
    </header>
    <label class="dropzone" @dragover.prevent @drop.prevent="upload($event.dataTransfer.files)">
      <strong>拖入文件或点击批量选择 · {{ kind }}</strong>
      <span>PDF、DOCX、XLSX、PNG、JPG、TXT · 在本机解析</span>
      <input
        type="file"
        multiple
        :accept="accept"
        :disabled="!!busy || disabled"
        @change="pick($event)"
      />
    </label>
    <details>
      <summary>粘贴文本</summary>
      <textarea v-model="paste" rows="4" placeholder="粘贴原文，保留章节和换行"></textarea
      ><button :disabled="!!busy || disabled || !paste.trim()" @click="addText">
        添加到{{ kind }}
      </button>
    </details>
    <p v-if="busy" role="status">
      {{ busy }} <progress :value="percent" max="100" /> {{ percent }}%
    </p>
    <p v-for="error in errors" :key="error" role="alert">{{ error }}</p>
    <article v-for="doc in docs" :key="doc.id">
      <header>
        <b>{{ doc.name }}</b><span>{{ doc.rows.length }} 行</span>
        <select
          :value="doc.kind"
          aria-label="调整文件分类"
          :disabled="!!busy || disabled"
          @change="change(doc, $event.target.value)"
        >
          <option v-for="k in kinds" :key="k">{{ k }}</option>
        </select>
        <button @click="show(doc)">预览</button>
        <button
          v-if="sources.has(doc.id)"
          :disabled="!!busy || disabled"
          @click="upload([sources.get(doc.id)], doc)"
        >
          重新解析
        </button>
        <label class="replace"
          >替换<input
            type="file"
            multiple
            :accept="accept"
            :disabled="!!busy || disabled"
            @change="pick($event, doc)"
        /></label>
        <button :disabled="!!busy || disabled" @click="remove(doc)">移除</button>
      </header>
      <small v-if="!sources.has(doc.id)"
        >原文件未驻留，请重新选择文件替换以重新解析或预览 PDF 原页。</small
      >
      <p v-for="(message, i) in doc.warnings" :key="i" role="alert">待核实 · {{ message }}</p>
    </article>
    <Teleport to="body"
      ><dialog ref="viewer">
        <template v-if="current">
          <header>
            <b>{{ current.name }}</b><button @click="viewer.close()">关闭</button>
          </header>
          <template v-if="/\.pdf$/i.test(current.name) && sources.has(current.id)">
            <form @submit.prevent="show(current, page)">
              <input
                type="number"
                v-model.number="page"
                min="1"
                required
                aria-label="页码"
              /><button>查看原页</button>
            </form>
            <p v-if="previewError" role="alert">{{ previewError }}</p>
            <canvas :key="page" v-show="!previewError" ref="canvas" />
          </template>
          <button class="rowText" v-for="(r, i) in current.rows" :key="i" @click="selectRow(r)">
            {{ r.chapter }} · {{ r.loc }}　{{ r.text }}
          </button>
        </template>
      </dialog></Teleport
    >
  </section>
</template>
<style scoped>
.intake,
article,
.dropzone {
  display: grid;
  gap: 12px;
  min-width: 0;
  color: #173354;
}
header,
form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
header b,
h2 {
  margin: 0 auto 0 0;
  overflow-wrap: anywhere;
}
.dropzone,
article {
  border: 1px solid #cbd9e7;
  border-radius: 12px;
  padding: 16px;
  background: white;
}
.dropzone {
  border: 2px dashed #89abc9;
  text-align: center;
  padding: 30px;
  background: #f3f9ff;
}
label,
summary {
  cursor: pointer;
}
label {
  position: relative;
}
label input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
label:focus-within {
  outline: 2px solid #2563eb;
}
button,
select,
.replace,
textarea {
  font: inherit;
  background: white;
  border: 1px solid #bdcede;
  border-radius: 7px;
  padding: 7px 10px;
  color: #174977;
}
button:hover,
.replace:hover {
  background: #e6f3ff;
}
textarea,
canvas {
  width: 100%;
  box-sizing: border-box;
}
[role='alert'] {
  background: #fff2e0;
  color: #863800;
  padding: 10px;
  margin: 0;
}
dialog {
  width: min(860px, 90vw);
  max-height: 80vh;
  border: none;
  border-radius: 16px;
}
dialog::backdrop {
  background: #142b4866;
}
dialog header {
  position: sticky;
  top: 0;
  background: white;
  padding: 10px;
}
.rowText {
  display: block;
  text-align: left;
  width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
