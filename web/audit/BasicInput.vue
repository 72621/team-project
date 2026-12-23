<script setup>
import { ref } from 'vue'

import { documentOf } from './run.js'
const props = defineProps({ docs: Array })
const emit = defineEmits(['update:docs', 'preview'])
const kind = ref('招标文件'),
  busy = ref(''),
  draft = ref(''),
  index = ref(-1)
function update(doc, i) {
  const next = props.docs.slice()
  if (i >= 0) next.splice(i, 1, ...(doc ? [doc] : []))
  else next.push(doc)
  emit('update:docs', next)
  index.value = -1
  draft.value = ''
}
async function upload(event) {
  const next = props.docs.slice()
  for (const file of event.target.files) {
    busy.value = file.name
    let doc
    try {
      doc = documentOf(kind.value, (await (await import('../files.js')).read(file)).text, file.name)
    } catch (e) {
      doc = documentOf(kind.value, '', file.name)
      doc.warnings.push(e.message)
    }
    const i = next.findIndex((d) => d.kind === doc.kind && d.name === doc.name)
    if (i < 0) next.push(doc)
    else if (confirm('替换同类文件 ' + file.name + '？')) next.splice(i, 1, doc)
  }
  busy.value = ''
  event.target.value = ''
  emit('update:docs', next)
}
function paste() {
  const old = props.docs[index.value]
  update(
    documentOf(
      kind.value,
      draft.value,
      old?.name || kind.value + '-' + (props.docs.length + 1) + '.txt'
    ),
    index.value
  )
  if (kind.value === '招标文件') kind.value = '投标文件'
}
</script>
<template>
  <section class="panel">
    <div class="bar">
      <b>本地导入</b
      ><select v-model="kind">
        <option
          v-for="x in [
            '招标文件',
            '投标文件',
            '资格文件',
            '商务文件',
            '技术文件',
            '人员证明',
            '设备证明',
          ]"
        >
          {{ x }}
        </option>
      </select>
      <input
        type="file"
        :disabled="!!busy || index >= 0"
        multiple
        accept=".txt,.md,.pdf,.docx"
        @change="upload"
      />{{ busy }}
    </div>
    <p class="muted">
      当前使用原版解析 · TXT、MD、DOCX 和文本 PDF。位置为提取文本行号，扫描件请等待 OCR 模块。
    </p>
    <textarea rows="5" placeholder="粘贴正文，选择类别后加入项目" v-model="draft"></textarea>
    <div class="bar">
      <button class="primary" :disabled="!draft.trim()" @click="paste">
        {{ index >= 0 ? '保存修改' : '添加正文' }}</button><button
        v-if="index >= 0"
        @click="
          () => {
            index = -1
            draft = ''
          }
        "
      >
        取消
      </button>
    </div>
    <table>
      <tbody>
        <tr v-for="(d, i) in docs" :key="d.id">
          <td>{{ d.kind }}</td>
          <td>{{ d.name }}</td>
          <td>
            {{ d.rows.length }} 行 <span class="danger">{{ d.warnings.join('；') }}</span>
          </td>
          <td>
            <button :disabled="!d.rows.length" @click="emit('preview', d.rows[0])">原文</button
            ><button
              @click="
                () => {
                  draft = d.rows.map((r) => r.text).join('\n')
                  kind = d.kind
                  index = i
                }
              "
            >
              修改</button
            ><button @click="update(null, i)">移除</button>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
