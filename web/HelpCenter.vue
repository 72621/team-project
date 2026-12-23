<script setup>
import { ref, computed, nextTick } from 'vue'
import { X, Search, BookOpen, Compass, ArrowRight } from 'lucide-vue-next'
import { pages, terms, steps, quick, searchHelp } from './help.js'
const props = defineProps({ current: String })
const emit = defineEmits(['tour'])
function beginTour() {
  drawer.value.close()
  emit('tour')
}
const visible = ref(false),
  drawer = ref(),
  query = ref(''),
  list = ref()
const matches = computed(() => searchHelp(query.value))
async function open() {
  visible.value = true
  await nextTick()
  query.value = ''
  drawer.value.showModal()
  list.value.scrollTop = 0
}
defineExpose({ open })
</script>
<template>
  <dialog
    v-if="visible"
    @close="visible = false"
    @keydown.esc.prevent="drawer.close()"
    ref="drawer"
    class="support"
    aria-label="帮助中心"
    @click.self="(e) => e.clientX < drawer.getBoundingClientRect().left && drawer.close()"
  >
    <div class="support-head">
      <div class="support-title">
        <BookOpen />帮助中心<button aria-label="关闭帮助" autofocus @click="drawer.close()">
          <X />
        </button>
      </div>
      <label class="row"
        ><Search /><input
          type="search"
          v-model="query"
          @input="list.scrollTop = 0"
          aria-label="搜索帮助"
          placeholder="搜索功能或术语，如负偏离、OCR"
      /></label>
    </div>
    <div class="support-list" ref="list">
      <template v-if="!query.trim()">
        <article>
          <small>当前页面</small>
          <h2>{{ current }}</h2>
          <p>{{ pages[current][0] }}</p>
          <p>{{ pages[current][1] }}</p>
          <button
            v-if="current === '工作台' || current === '文件上传'"
            @click="beginTour"
          >
            <Compass />开始操作引导<ArrowRight />
          </button>
        </article>
        <h3>快速入门</h3>
        <p>新建质检项目后，按以下顺序操作。也可上传文件后直接一键全量质检。</p>
        <details v-for="(s, i) in steps" :key="s">
          <summary>
            <span>{{ i + 1 }}</span
            >{{ s }}
          </summary>
          <p>{{ pages[s].join('') }}</p>
        </details>
        <h3>检查按钮怎么选？</h3>
        <details v-for="s in quick" :key="s">
          <summary>{{ s }}</summary>
          <p>{{ terms[s] }}</p>
        </details>
        <h3>常见问题</h3>
        <details>
          <summary>为什么看到的还是上次报告？</summary>
          <p>换文件或修改规则不会改写历史报告。请确认版本和文件，再运行质检。</p>
        </details>
        <details>
          <summary>整本投标书需要拆开吗？</summary>
          <p>{{ terms.分册及证明材料 }}</p>
        </details>
        <details>
          <summary>分享链接会带上标书吗？</summary>
          <p>链接只打开平台入口。项目保存在当前浏览器，请在清除网站数据前导出需要的报告。</p>
        </details>
        <h3>页面说明</h3>
        <template v-for="(v, k) in pages" :key="k"
          ><details v-if="!steps.includes(k)">
            <summary>{{ k }}</summary>
            <p>{{ v.join('') }}</p>
          </details></template
        >
        <h3>招投标与质检词典</h3>
        <template v-for="(v, k) in terms" :key="k"
          ><details v-if="!quick.includes(k)">
            <summary>{{ k }}</summary>
            <p>{{ v }}</p>
          </details></template
        >
      </template>
      <template v-else>
        <h3>找到 {{ matches.length }} 项说明</h3>
        <p v-if="!matches.length">试试更短的关键词，或搜索“报价”“人员”“复核”。</p>
        <section v-for="[k, v] in matches" :key="k">
          <b>{{ k }}</b>
          <p>{{ Array.isArray(v) ? v.join('') : v }}</p>
        </section>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
.support {
  position: fixed;
  inset: 0 0 0 auto;
  padding: 0;
  margin: 0;
  border: 0;
  width: min(440px, 100%);
  max-width: 100%;
  height: 100dvh;
  max-height: 100%;
  color: #162e50;
  box-shadow: -12px 0 60px #09244820;
}
.support[open] {
  display: flex;
  flex-direction: column;
}
.support::backdrop {
  background: #12294850;
}
.support-head {
  padding: 22px 24px 16px;
  border-bottom: 1px solid #e2ebf6;
}
.support-title,
label {
  display: flex;
  align-items: center;
  gap: 10px;
}
.support-title {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 16px;
}
.support-title svg {
  color: #155dc9;
  width: 21px;
  height: 21px;
}
.support-title button {
  margin-left: auto;
  padding: 6px;
  border: 0;
}
label {
  flex-direction: row;
  background: #f5f8fc;
  padding: 0 12px;
  border-radius: 9px;
  color: #617998;
  border: 1px solid #dce6f4;
}
label:focus-within {
  border-color: #155dc9;
}
label input {
  width: 100%;
  border: none;
  outline: none;
  flex: 1;
  min-width: 0;
  padding: 11px 0;
  background: transparent;
  color: #172d4d;
}
.support-list {
  overflow: auto;
  padding: 20px 24px 36px;
  overscroll-behavior: contain;
}
article {
  padding: 18px;
  background: #eef5ff;
  border-radius: 12px;
}
article small,
article button {
  color: #155dc9;
  font-weight: 600;
}
article button {
  margin-top: 10px;
  font-size: 13px;
}
h2 {
  font-size: 19px;
  margin: 5px 0;
}
h3 {
  font-size: 16px;
  margin: 24px 0 8px;
}
p {
  margin: 6px 0;
  color: #465c7a;
  font-size: 14px;
  line-height: 1.8;
}
details,
section {
  border-bottom: 1px solid #e6edf7;
  padding: 5px 0;
}
section {
  padding: 12px 0;
}
summary {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  list-style: none;
}
summary::after {
  content: '+';
  margin-left: auto;
  color: #506e97;
  font-size: 18px;
}
details[open] summary::after {
  content: '−';
}
details[open] summary,
summary:hover {
  color: #155dc9;
}
span {
  border-radius: 6px;
  background: #eef5ff;
  color: #155dc9;
  font-size: 12px;
  padding: 2px 7px;
}
</style>
