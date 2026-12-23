<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { Check, Users, Copy, GitPullRequest, History } from 'lucide-vue-next'
import { roles } from './flow.js'
import { team } from './team.js'
import { downloadPlan } from './export.js'
const props = defineProps({ room: Object, host: Boolean })
const emit = defineEmits(['merge', 'close'])
const token = props.room.token
const link = (props.room.origin || location.origin) + '/#team=' + token
const connected = ref(false),
  doc = ref(),
  error = ref(''),
  index = ref(0),
  entry = ref(''),
  note = ref(''),
  local = ref(''),
  base = ref(-1)
const role = ref('方案经理'),
  name = ref(''),
  busy = ref(false),
  history = ref([]),
  show = ref(false),
  msg = ref('')
const part = computed(() => doc.value?.parts[index.value])
const dirty = computed(() => entry.value !== local.value || !!note.value.trim())
const conflict = computed(() => part.value && part.value.rev !== base.value && dirty.value)
function reset() {
  if (!part.value) return
  local.value = entry.value = part.value.text
  base.value = part.value.rev
  note.value = ''
}
function select(i) {
  if (dirty.value && !confirm('当前段落尚未提交，放弃这次修改？')) return
  index.value = i
  msg.value = ''
  reset()
}
async function log(more = false) {
  try {
    const records = await team(
      'history' + (more ? '?before=' + history.value.at(-1).version : ''),
      token
    )
    history.value = more ? [...history.value, ...records] : records
    show.value = true
  } catch (e) {
    error.value = e.message
  }
}
let timer,
  stopped = false
async function poll() {
  if (busy.value) return
  try {
    const remote = await team('document?since=' + (doc.value?.version ?? -1), token)
    if (stopped || busy.value) return
    if (remote.parts && remote.version > (doc.value?.version ?? -1)) {
      doc.value = remote
      if (!dirty.value) reset()
      if (show.value) await log()
    }
    connected.value = true
  } catch (e) {
    connected.value = false
    error.value = e.message
  }
}
async function submit() {
  busy.value = true
  error.value = msg.value = ''
  try {
    doc.value = await team('edit', token, {
      author: name.value.trim(),
      role: role.value,
      index: index.value,
      base: base.value,
      text: entry.value,
      note: note.value.trim(),
    })
    reset()
    msg.value = '已提交 · V' + doc.value.version
    if (show.value) await log()
  } catch (e) {
    error.value = e.message
  } finally {
    hold()
    busy.value = false
    await poll()
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(link)
    msg.value = '邀请链接已复制'
  } catch {
    prompt('复制协作邀请', link)
  }
}
const key = 'bzt-room-draft:' + token
function hold() {
  try {
    if (dirty.value)
      sessionStorage.setItem(
        key,
        JSON.stringify({
          index: index.value,
          entry: entry.value,
          note: note.value,
          base: base.value,
          local: local.value,
        })
      )
    else sessionStorage.removeItem(key)
  } catch {}
}
function leave(e) {
  hold()
  if (dirty.value) {
    e.preventDefault()
    e.returnValue = true
  }
}
onMounted(() => {
  try {
    const d = JSON.parse(sessionStorage.getItem(key))
    if (d) {
      index.value = d.index
      entry.value = d.entry
      note.value = d.note
      base.value = d.base
      local.value = d.local
    }
  } catch {}
  poll()
  timer = setInterval(poll, 2000)
  window.addEventListener('beforeunload', leave)
})
onBeforeUnmount(() => {
  hold()
  stopped = true
  clearInterval(timer)
  window.removeEventListener('beforeunload', leave)
})
</script>
<template>
  <section :class="['studio', { wrap: !host }]" style="padding-top: 18px">
    <div class="sheet">
      <div class="rail">
        <Users />
        <h2>{{ doc?.title || '标智通 · 协作审稿' }}</h2>
        <span class="tag">{{ connected ? '已连接 · V' + doc.version : '等待连接' }}</span>
        <button v-if="host" @click="copy"><Copy />复制邀请链接</button>
        <button v-if="doc" @click="log()"><History />修订记录</button>
        <button v-if="doc" :disabled="dirty" @click="downloadPlan(doc.title, doc.parts)">
          导出 Word
        </button>
      </div>
      <p v-if="host">
        {{
          room.origin
            ? '同一可信局域网内可访问，请只使用模拟材料。'
            : '当前链接只适用于本机。跨设备请用 -TeamAddress 指定内网 IP 后重新建室。'
        }}
        持链接者可查看和修改共享内容，7 天有效。
      </p>
      <p v-else>
        受邀协作 · 仅可编辑共享文稿。请填写本人署名，按段提交。内容每 2 秒同步，身份由参与人自报。
      </p>
      <div class="rail">
        <input aria-label="协作署名" v-model="name" maxlength="50" placeholder="你的署名" />
        <select v-model="role" aria-label="负责部门">
          <option v-for="r in roles">{{ r }}</option>
        </select>
        <span role="status">{{ msg }}</span>
        <button
          v-if="host"
          class="primary"
          :disabled="dirty || busy || !doc || !connected"
          @click="emit('merge', doc)"
        >
          <GitPullRequest />取回这一版
        </button>
        <button v-if="host" :disabled="busy || dirty" @click="emit('close')">关闭协作室</button>
      </div>
      <p role="alert" class="danger" v-if="error">
        {{ error }} <button @click="error = ''">知道了</button>
      </p>
    </div>
    <div v-if="doc" class="desk">
      <div class="sheet toc">
        <button
          v-for="(r, i) in doc.parts"
          :key="i"
          :class="{ on: index === i }"
          :disabled="busy"
          @click="select(i)"
        >
          {{ i + 1 }}　{{ r.title }} <small v-if="r.rev">{{ r.role }} · {{ r.author }}</small>
        </button>
      </div>
      <div class="sheet">
        <h2>{{ part.title }}</h2>
        <p class="quote">{{ part.context }}</p>
        <div v-if="conflict" class="warning">
          <strong>同一段有新修改，已保留你在下方的草稿</strong>
          <p class="quote">{{ part.author }} · {{ part.role }} · 最新内容　{{ part.text }}</p>
          <button @click="reset">采用对方版本</button>
          <button
            @click="
              () => {
                base = part.rev
                local = part.text
              }
            "
          >
            以最新版本为基础，继续合并我的修改
          </button>
        </div>
        <textarea
          aria-label="协作正文"
          :disabled="busy"
          rows="9"
          v-model="entry"
          maxlength="80000"
        />
        <p v-if="part.author">最近修订　{{ part.role }} · {{ part.author }}　{{ part.note }}</p>
        <textarea
          aria-label="评审意见"
          :disabled="busy"
          rows="2"
          v-model="note"
          maxlength="500"
          placeholder="评审意见，正文未改也可以单独提交意见"
        />
        <div class="rail">
          <button
            class="primary"
            @click="submit"
            :disabled="!connected || busy || conflict || !dirty || !name.trim() || !entry.trim()"
          >
            <Check />提交本段
          </button>
          <button v-if="dirty && !conflict" :disabled="busy" @click="reset">放弃修改</button>
          <small
            >{{ dirty ? '草稿尚未提交，其他人不可见' : '已同步' }} · 段落版本 {{ part.rev }}</small
          >
        </div>
      </div>
    </div>
    <div class="sheet" v-if="doc && show">
      <div class="rail">
        <h3>修订记录</h3>
        <button @click="show = false">收起</button>
      </div>
      <p v-if="!history.length">尚无修订</p>
      <details v-for="item in history" :key="item.version">
        <summary>
          V{{ item.version }}　{{ doc.parts[item.index].title }}　{{ item.role }} ·
          {{ item.author }}　{{ new Date(item.at * 1000).toLocaleString() }}
        </summary>
        <p class="quote">原稿　{{ item.previous }}</p>
        <p class="quote">修改　{{ item.text }}</p>
        <b>意见　{{ item.note || '—' }}</b>
      </details>
      <button v-if="history.length >= 40" @click="log(true)">更早记录</button>
    </div>
  </section>
</template>
