<script setup>
import { ref, computed } from 'vue'
import { categories, priorities, custom, builtins, presets } from './parse.js'
const props = defineProps({
  rules: Array,
  library: Array,
  templates: Array,
  config: Object,
  center: Boolean,
})
const request = defineModel('request', { type: String, default: '' })
const query = ref(''),
  filter = ref(''),
  draft = ref(null),
  editing = ref(null),
  target = ref('个人'),
  templateName = ref(''),
  message = ref(''),
  confirmed = ref(false)
const system = builtins()
const merging = ref(null)
const clone = (value) => JSON.parse(JSON.stringify(value))
const list = computed(() => (props.center ? [...system, ...props.library] : props.rules))
const groups = computed(() =>
  categories
    .map((category) => ({
      category,
      items: list.value.filter((r) => {
        if (category !== r.category) return false
        if (
          filter.value === '已停用'
            ? r.enabled && r.priority !== '不适用'
            : filter.value && filter.value !== (r.owner || r.origin)
        )
          return false
        return [r.name, r.standard, r.fields, r.note].join(' ').includes(query.value.trim())
      }),
    }))
    .filter((g) => g.items.length)
)
const conflicts = computed(() => {
  const d = draft.value
  if (!d) return []
  return props.rules.filter(
    (r) =>
      r !== editing.value &&
      r.category === d.category &&
      (r.name === d.name || r.fields.split(/[,，]/).some((f) => f && d.fields.includes(f))) &&
      r.standard !== d.standard
  )
})
function edit(rule, copy = false) {
  message.value = ''
  confirmed.value = false
  editing.value = copy ? null : rule
  draft.value = clone(rule)
  target.value = rule.owner || '个人'
  if (copy) {
    draft.value.id = crypto.randomUUID()
    draft.value.version = 1
    delete draft.value.history
    if (!rule.source) draft.value.origin = '自定义'
  }
}
function generate() {
  if (request.value.trim()) edit(custom(request.value), true)
}
function save(destination) {
  const r = clone(draft.value)
  const index = destination.indexOf(editing.value)
  const original = destination[index]
  if (original) {
    const { history = [], ...snapshot } = clone(original)
    r.history = [...history, snapshot]
    r.version = (original.version || 1) + 1
  } else {
    r.id = crypto.randomUUID()
    delete r.history
    r.version = 1
  }
  if (destination === props.library) r.owner = target.value
  r.enabled = r.priority !== '不适用'
  if (r.conflict) r.confirmed = true
  if (original) destination.splice(index, 1, r)
  else destination.push(r)
  message.value = destination === props.library ? '已保存至本地规则库' : '已确认并加入本次质检'
  draft.value = null
  request.value = ''
}
function toggle(r) {
  if (!r.enabled && r.conflict && !r.confirmed) {
    edit(r)
    return
  }
  r.enabled = !r.enabled
  if (r.origin !== '自定义') r.manual = true
}
function merge(r, other) {
  if (!window.confirm('合并两条审查要求并保留全部来源？合并后须重新确认。')) return
  const { history = [], ...snapshot } = clone(r)
  r.history = [...history, snapshot]
  r.version = (r.version || 1) + 1
  r.sources = [...(r.sources || [r.source]), ...(other.sources || [other.source])]
  r.reference += '；' + other.reference
  r.standard += '\n' + other.standard
  r.conflict = '已合并条款，请确认适用标准和依据'
  r.confirmed = false
  r.enabled = false
  props.rules.splice(props.rules.indexOf(other), 1)
  edit(r)
}
function remove(r) {
  const array = props.center ? props.library : props.rules
  if (array.includes(r) && window.confirm('删除此规则及版本记录？'))
    array.splice(array.indexOf(r), 1)
}
function apply(template) {
  let count = 0
  for (const item of template.rules) {
    if (
      props.rules.some(
        (r) => r.id === item.id || (r.name === item.name && r.standard === item.standard)
      )
    )
      continue
    props.rules.push(clone(item))
    count++
  }
  if (template.config)
    for (const k of ['mode', 'category'])
      if (template.config[k]) props.config[k] = template.config[k]
  message.value = '已添加 ' + count + ' 条规则，保留已有项目规则'
}
function storeTemplate() {
  props.templates.push({
    name: templateName.value.trim(),
    rules: clone(props.rules),
    config: { mode: props.config.mode, category: props.config.category },
  })
  templateName.value = ''
  message.value = '已保存当前项目配置'
}
function mergeSelected(r, id) {
  merge(
    r,
    props.rules.find((item) => item.id === id)
  )
  merging.value = null
}
function restore(r, item) {
  edit(r)
  draft.value = clone(item)
}
</script>
<template>
  <section class="rules">
    <h2>{{ center ? '规则中心' : '质检范围设置' }}</h2>
    <small>个人、企业和历史经验均保存在本机浏览器，未接入企业共享。</small>
    <div v-if="!center" class="bar">
      <button
        v-for="m in ['全量', '专项', '自定义']"
        :key="m"
        :aria-pressed="config.mode === m"
        @click="config.mode = m"
      >
        {{ m }}质检
      </button>
      <select v-if="config.mode === '专项'" v-model="config.category" aria-label="专项类别">
        <option v-for="c in categories" :key="c">{{ c }}</option>
      </select>
    </div>
    <details>
      <summary>质检模板 · 追加至本项目</summary>
      <div class="bar">
        <button v-for="(t, i) in [...presets, ...templates]" :key="i" @click="apply(t)">
          {{ t.name }}
        </button>
      </div>
      <div class="bar">
        <input v-model="templateName" placeholder="模板名称" /><button
          :disabled="!rules.length || !templateName.trim()"
          @click="storeTemplate"
        >
          保存本次配置
        </button>
      </div>
    </details>
    <div class="panel">
      <b>还有哪些内容需要AI重点检查？</b>
      <textarea
        v-model="request"
        placeholder="例如，请检查商务册、技术册中的质保期是否一致。也可输入历史漏检问题。"
      ></textarea>
      <div class="bar">
        <small>本地关键词解析，确认前不执行</small
        ><button class="action" :disabled="!request.trim()" @click="generate">生成草稿</button>
      </div>
    </div>
    <p role="status" v-if="message">{{ message }}</p>
    <div class="bar">
      <input v-model="query" type="search" placeholder="搜索规则或标准" />
      <select v-model="filter" aria-label="筛选规则">
        <option value="">全部来源</option>
        <option
          v-for="f in ['招标', '内置', '自定义', '个人', '企业', '历史经验', '已停用']"
          :key="f"
        >
          {{ f }}
        </option>
      </select>
    </div>
    <details v-for="g in groups" :key="g.category" open>
      <summary>{{ g.category }} · {{ g.items.length }}</summary>
      <article v-for="r in g.items" :key="r.id">
        <div class="bar">
          <input
            v-if="!center || library.includes(r)"
            type="checkbox"
            :checked="r.enabled"
            :disabled="r.priority === '不适用'"
            :aria-label="r.name"
            @change="toggle(r)"
          />
          <b>{{ r.name }}</b><small v-if="r.applicability">{{
            r.manual || r.version > 1 ? '人工配置' : r.applicability
          }}</small
          ><span>{{ r.priority }}</span
          ><small>{{ r.owner || r.origin }} · v{{ r.version || 1 }}</small>
          <button v-if="!center || library.includes(r)" @click="edit(r)">编辑</button>
          <button @click="edit(r, true)">复制</button>
          <button v-if="center && r.enabled" @click="apply({ rules: [r] })">加入项目</button>
          <button v-if="!center || library.includes(r)" @click="remove(r)">删除</button>
        </div>
        <p>{{ r.standard }}</p>
        <small v-for="s in r.sources || (r.source ? [r.source] : [])" :key="s.file + s.loc"
          >{{ s.file }} · {{ s.loc }}　{{ s.text }}</small
        >
        <p v-if="r.conflict && !r.confirmed" role="alert">{{ r.conflict }}</p>
        <button v-if="!center && r.source" @click="merging = merging === r.id ? null : r.id">
          合并
        </button>
        <select
          v-if="merging === r.id"
          aria-label="合并同类条款"
          @change="mergeSelected(r, $event.target.value)"
        >
          <option value="" disabled selected>合并同类条款</option>
          <option
            v-for="other in g.items.filter(
              (item) => item !== r && item.source && item.name === r.name
            )"
            :key="other.id"
            :value="other.id"
          >
            {{ other.reference }} · {{ other.standard }}
          </option>
        </select>
        <details v-if="r.history?.length">
          <summary>历史版本</summary>
          <button v-for="item in r.history" :key="item.version" @click="restore(r, item)">
            恢复 v{{ item.version }} · {{ item.standard }}
          </button>
        </details>
      </article>
    </details>
    <form v-if="draft" class="editor" @submit.prevent="save(center ? library : rules)">
      <div class="panel">
        <h3>确认审查规则</h3>
        <label>审查项<input required v-model.trim="draft.name" /></label>
        <div class="bar">
          <label
            >类型<select v-model="draft.category">
              <option v-for="c in categories" :key="c">{{ c }}</option>
            </select></label
          >
          <label
            >优先级<select v-model="draft.priority">
              <option v-for="p in priorities" :key="p">{{ p }}</option>
            </select></label
          >
        </div>
        <label>范围（逗号分隔）<input required v-model.trim="draft.scope" /></label>
        <label>提取字段<input required v-model.trim="draft.fields" /></label>
        <label>判断标准<textarea required v-model.trim="draft.standard"></textarea></label>
        <label>审查依据<input required v-model.trim="draft.reference" /></label>
        <label>备注<input v-model="draft.note" /></label>
        <small
          v-for="s in draft.sources || (draft.source ? [draft.source] : [])"
          :key="s.file + s.loc"
          >招标原文 · {{ s.file }} {{ s.loc }} {{ s.text }}</small
        >
        <p v-if="draft.conflict" role="alert">{{ draft.conflict }}</p>
        <p v-for="c in conflicts" :key="c.id" role="alert">
          可能冲突 · {{ c.reference }}　{{ c.standard }}
        </p>
        <label
          ><input type="checkbox" required v-model="confirmed" />
          已核对依据，补充检查不改变原评分、资格及否决条件</label
        >
        <div class="bar">
          <select v-model="target" aria-label="保存范围">
            <option>个人</option>
            <option>企业</option>
            <option>历史经验</option>
          </select>
          <button
            v-if="!center"
            type="button"
            :disabled="!confirmed"
            @click="$event.target.form.reportValidity() && save(library)"
          >
            保存至规则库
          </button>
          <button type="button" @click="draft = null">取消</button>
          <button class="action" :disabled="!confirmed">
            {{ center ? '确认保存' : '确认加入质检' }}
          </button>
        </div>
      </div>
    </form>
  </section>
</template>
<style scoped>
.rules,
.panel,
details,
label {
  display: grid;
  gap: 10px;
  min-width: 0;
  color: #163755;
}
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.panel,
details {
  background: white;
  border: 1px solid #d4e1ee;
  border-radius: 12px;
  padding: 16px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
article {
  padding: 12px 0;
  border-top: 1px solid #e8eef5;
}
h2,
h3,
p {
  margin: 0;
}
small {
  display: block;
  color: #526b80;
}
small,
p {
  overflow-wrap: anywhere;
  line-height: 1.6;
}
button,
input,
textarea,
select {
  background: white;
  color: #164674;
  border: 1px solid #b8ccdf;
  border-radius: 7px;
  padding: 8px;
  font: inherit;
  min-width: 0;
}
button {
  cursor: pointer;
}
button:hover,
span {
  background: #e9f4ff;
}
span {
  font-size: 13px;
  padding: 4px 8px;
  border-radius: 6px;
}
button[aria-pressed='true'],
.action {
  color: white;
  background: #195ebe;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
[role='alert'] {
  color: #963b00;
  background: #fff0d6;
  padding: 8px;
}
.editor {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: #142b4866;
  z-index: 200;
  padding: 12px;
}
.editor .panel {
  width: min(600px, 92vw);
  box-sizing: border-box;
  max-height: 90vh;
  overflow: auto;
}
label:has(input[type='checkbox']) {
  display: block;
}
input[type='checkbox'] {
  width: auto;
}
</style>
