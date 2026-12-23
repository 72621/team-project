<script setup>
import Hint from '../Hint.vue'
import { ref, nextTick } from 'vue'
import { FileText, Files, UploadCloud, Plus, ClipboardPaste, FileCheck2 } from 'lucide-vue-next'
import { kinds, accept, decode, replaceDocs, previewPdf } from './input.js'
import { api } from './ai.js'
const enhanced = ref(false)
const props = defineProps({ disabled: Boolean, docs: { type: Array, required: true } })
const emit = defineEmits(['update:docs', 'preview'])
const panes = [
  {
    title: kinds[0],
    icon: FileText,
    hint: '比对依据 · 招标正文、澄清和补遗',
    groups: kinds.slice(0, 1),
  },
  {
    title: kinds[1],
    icon: Files,
    hint: '应答材料 · 整本上传或按下方分类添加',
    groups: kinds.slice(1),
  },
]
const descriptions = {
  资格文件: '营业执照、资质、财务报告',
  商务文件: '商务应答、承诺函、报价',
  技术文件: '技术方案、参数应答表',
  人员证明: '人员证书、社保证明',
  设备证明: '检测报告、产品授权书',
}
const documents = (kind) => props.docs.filter((d) => d.kind === kind)
const paste = ref({}),
  expanded = ref({}),
  active = ref(''),
  busy = ref(''),
  percent = ref(0),
  errors = ref([])
const sources = new Map()
const viewer = ref(),
  canvas = ref(),
  current = ref(null),
  page = ref(1),
  previewError = ref('')
async function upload(files, category, old) {
  if (busy.value || props.disabled) return
  errors.value = []
  const items = []
  active.value = category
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
function pick(event, category, old) {
  upload(event.target.files, category, old)
  event.target.value = ''
}
async function addText(category) {
  const text = paste.value[category]
  if (busy.value || props.disabled || !text?.trim()) return
  await upload([new File([text], category + '-粘贴-' + Date.now() + '.txt')], category)
  if (!errors.value.length) {
    paste.value[category] = ''
    expanded.value[category] = false
  }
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
defineExpose({ busy, show, canShow: (doc) => sources.has(doc.id) && /\.pdf$/i.test(doc.name) })
function selectRow(r) {
  emit('preview', r)
  viewer.value.close()
}
</script>
<template>
  <section class="intake">
    <div class="formats">
      <p v-if="disabled">请先在 AI 核验中完成或取消当前任务，再替换资料。</p>
      <div class="ocr-help">
        <label class="row"
          ><input
            type="checkbox"
            v-model="enhanced"
            :disabled="!!busy || disabled"
            style="position: static; opacity: 1; width: auto; height: auto"
          />本机增强解析 · 表格与扫描件 OCR</label
        ><Hint term="本机增强解析" />
      </div>
    </div>
    <section v-for="pane in panes" :key="pane.title" :aria-label="pane.title" class="pane">
      <div class="pane-title">
        <component :is="pane.icon" />
        <h2>{{ pane.title }}</h2>
        <span class="count">{{ docs.filter((d) => pane.groups.includes(d.kind)).length }} 份</span>
      </div>
      <p class="hint">{{ pane.hint }}</p>
      <div
        v-for="(category, i) in pane.groups"
        :key="category"
        class="group"
        :class="{ extra: i > 0 }"
        @dragover.prevent
        @drop.prevent="upload($event.dataTransfer.files, category)"
      >
        <h3 v-if="i === 1">分册及证明材料 <small>按需上传</small><Hint term="分册及证明材料" /></h3>
        <div class="actions">
          <label v-if="!i" class="dropzone" :data-guide="category === kinds[0] ? 'tender' : 'bid'">
            <UploadCloud />
            <strong>{{ category === kinds[0] ? '上传招标文件' : '上传完整投标书' }}</strong>
            <span>拖入或点击批量选择</span>
            <input
              type="file"
              multiple
              :accept="accept"
              :aria-label="'上传' + category"
              :disabled="!!busy || disabled"
              @change="pick($event, category)"
            />
          </label>
          <template v-else>
            <b>{{ category }}<Hint :term="category" /></b
            ><small class="desc">{{ descriptions[category] }}</small>
            <label class="replace row"
              ><Plus />上传<input
                type="file"
                multiple
                :accept="accept"
                :aria-label="'上传' + category"
                :disabled="!!busy || disabled"
                @change="pick($event, category)"
            /></label>
          </template>
          <button
            class="paste"
            :aria-label="'粘贴' + category"
            :aria-expanded="!!expanded[category]"
            @click="expanded[category] = !expanded[category]"
          >
            <ClipboardPaste />{{ expanded[category] ? '收起' : i ? '粘贴' : '粘贴文本' }}
          </button>
        </div>
        <div v-if="expanded[category]" class="editor">
          <textarea
            v-model="paste[category]"
            rows="4"
            :disabled="!!busy || disabled"
            :placeholder="'粘贴' + category + '原文，保留章节和换行'"
          ></textarea>
          <button
            :disabled="!!busy || disabled || !paste[category]?.trim()"
            @click="addText(category)"
          >
            添加到{{ category }}
          </button>
        </div>
        <template v-if="active === category">
          <p v-if="busy" role="status">
            {{ busy }} <progress :value="percent" max="100" /> {{ percent }}%
          </p>
          <p v-for="(error, index) in errors" :key="index" role="alert">{{ error }}</p>
        </template>
        <article v-for="doc in documents(category)" :key="doc.id">
          <div class="filename">
            <FileCheck2 /><b>{{ doc.name }}</b
            ><small>{{ doc.rows.length }} 行</small>
          </div>
          <div class="tools-row">
            <button @click="show(doc)">预览</button>
            <button
              v-if="sources.has(doc.id)"
              :disabled="!!busy || disabled"
              @click="upload([sources.get(doc.id)], doc.kind, doc)"
            >
              重新解析
            </button>
            <label class="replace"
              >替换<input
                type="file"
                multiple
                :accept="accept"
                :aria-label="'替换' + doc.name"
                :disabled="!!busy || disabled"
                @change="pick($event, doc.kind, doc)"
            /></label>
            <select
              :value="doc.kind"
              :aria-label="'调整文件分类 ' + doc.name"
              :disabled="!!busy || disabled"
              @change="change(doc, $event.target.value)"
            >
              <option v-for="k in kinds" :key="k" :value="k">
                {{ k === doc.kind ? '移至…' : k }}
              </option>
            </select>
            <button class="remove" :disabled="!!busy || disabled" @click="remove(doc)">移除</button>
          </div>
          <small v-if="!sources.has(doc.id) && /\.pdf$/i.test(doc.name)"
            >已保留提取文字，查看 PDF 原页需重新选择原件。</small
          >
          <p v-for="(message, j) in doc.warnings" :key="j" role="alert">待核实 · {{ message }}</p>
        </article>
      </div>
    </section>
    <small class="formats">支持 PDF、DOCX、XLSX、PNG、JPG、TXT · 文件在本机解析</small>
    <Teleport to="body"
      ><dialog ref="viewer">
        <template v-if="current">
          <header>
            <b>{{ current.name }}</b
            ><button @click="viewer.close()">关闭</button>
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
.ocr-help {
  display: flex;
  align-items: center;
  gap: 4px;
  text-align: left;
  font-size: 14px;
}
.ocr-help label {
  flex-wrap: nowrap;
  gap: 6px;
}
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
  padding: 18px;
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

.intake {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 12px;
}
.pane {
  min-width: 0;
  background: white;
  border: 1px solid #dce5f1;
  border-radius: 14px;
  padding: 20px;
}
.pane-title,
.actions,
.filename,
.tools-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.pane-title svg,
.filename svg,
.dropzone svg {
  color: #1761cd;
}
.pane-title h2 {
  font-size: 19px;
}
.count {
  border-radius: 20px;
  background: #eef5ff;
  color: #205ead;
  font-size: 13px;
  padding: 3px 10px;
}
.hint {
  margin: 5px 0 16px;
}
.hint,
small,
.dropzone span {
  color: #60748d;
  font-size: 13px;
}
.pane .dropzone {
  display: flex;
  flex: 1 0 100%;
  align-items: center;
  border: 1.5px dashed #81abe4;
  background: #f4f8ff;
  gap: 4px;
  color: #1759b8;
}
.dropzone:hover,
.group.extra:hover {
  background: #edf5ff;
}
.dropzone svg {
  width: 27px;
  height: 27px;
}
.actions .paste {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: #1b5cb6;
  padding: 4px;
  min-height: 28px;
  font-size: 13px;
}
.extra {
  padding: 10px 0;
  border-top: 1px solid #e6edf5;
}
.extra h3 {
  margin: 0 0 14px;
  font-size: 15px;
}
.extra h3 small {
  margin-left: 6px;
  font-weight: 400;
}
.extra .paste {
  margin-left: 0;
}
.extra .replace {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 3px;
  color: #1759b8;
}
.extra svg,
.paste svg {
  width: 15px;
  height: 15px;
}
article {
  padding: 12px;
  background: #fafcff;
  border-color: #e2eaf4;
  margin: 8px 0;
}
.filename b {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.tools-row button,
.tools-row select,
.replace {
  padding: 4px 9px;
  min-height: 29px;
  height: auto;
  width: auto;
  font-size: 13px;
  line-height: 20px;
  font-weight: 400;
}
.tools-row .remove {
  margin-left: auto;
  border: 0;
  color: #ba3746;
  background: transparent;
}
.formats {
  grid-column: 1/-1;
  text-align: center;
}
.editor {
  margin: 6px 0;
}
@media (max-width: 850px) {
  .intake {
    grid-template-columns: 1fr;
  }
  .pane {
    padding: 14px;
  }
}
@media (max-width: 1100px) {
  .desc {
    display: none;
  }
}
</style>
