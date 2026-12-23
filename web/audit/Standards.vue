<script setup>
import { computed, ref } from 'vue'
import { addStandard } from './standards.js'
import { score } from './score.js'
const props = defineProps({ rows: Array, config: Object, readonly: Boolean })
defineEmits(['preview'])
const scores = computed(() => score(props.rows, []))
const chapters = computed(() => [...new Set(props.rows.map((r) => r.chapter).filter(Boolean))])
const name = ref(''),
  max = ref(''),
  reason = ref(''),
  query = ref(''),
  choice = ref(''),
  message = ref('')
const options = computed(() =>
  props.rows.filter((r) => (r.file + r.loc + r.text).includes(query.value)).slice(0, 80)
)
function add() {
  try {
    addStandard(props.config, choice.value, name.value, max.value, reason.value)
    message.value = '已补录，核验后请到模拟评标页人工复核'
    choice.value = name.value = reason.value = max.value = ''
  } catch (e) {
    message.value = e.message
  }
}
</script>
<template>
  <section class="panel">
    <div class="bar">
      <h3>招标依据</h3>
      <span class="badge">{{ rows.length }} 段原文</span
      ><span class="badge">{{ scores.length }} 项评分线索</span
      ><span v-if="!readonly" class="badge">补录 {{ config.extraScores?.length || 0 }} 项</span>
    </div>
    <details>
      <summary>文件大纲 · {{ chapters.length }} 个章节</summary>
      <div class="bar">
        <button
          v-for="t in chapters"
          @click="
            $emit(
              'preview',
              rows.find((r) => r.chapter === t)
            )
          "
        >
          {{ t }}
        </button>
      </div>
      <p v-if="!chapters.length">无显式章节，按原文位置列出。</p>
      <div v-for="r in rows.slice(0, 12)">
        <button @click="$emit('preview', r)">{{ r.loc }}</button> {{ r.text.slice(0, 140) }}
      </div>
    </details>
    <details open>
      <summary>{{ readonly ? '评分标准' : '评分标准与补录' }}</summary>
      <div v-if="scores.length" class="scroll">
        <table>
          <thead>
            <tr>
              <th>自动提取</th>
              <th>原始标准</th>
              <th>满分</th>
              <th>来源</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in scores">
              <td>{{ s.name }}</td>
              <td>{{ s.source.text }}</td>
              <td>{{ s.max ?? '待核定' }}</td>
              <td>
                <button @click="$emit('preview', s.source)">{{ s.source.loc }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <template v-if="!readonly">
        <p>漏识别的分值可按原文补录，提交后仅进入人工评审。额外审查要求可在范围设置中添加。</p>
        <div class="bar">
          <input v-model="query" placeholder="按关键词找原文" @input="choice = ''" />
          <select aria-label="评分来源" v-model="choice" style="max-width: min(100%, 480px)">
            <option value="">请选择原文 · 前 80 个匹配段落</option>
            <option v-for="r in options" :value="r">
              {{ r.file }} {{ r.loc }} {{ r.text.slice(0, 80) }}
            </option>
          </select>
          <button v-if="choice" @click="$emit('preview', choice)">查看原文</button>
        </div>
        <div class="bar">
          <input v-model="name" placeholder="评分项名称" />
          <input
            type="number"
            min="0"
            step="any"
            v-model.number="max"
            placeholder="满分"
            style="width: 105px"
          />
          <input v-model="reason" placeholder="补录依据或公式" />
          <button @click="add">添加评分标准</button>
          <span role="status">{{ message }}</span>
        </div>
        <div v-for="(s, i) in config.extraScores" class="bar">
          <b>{{ s.name }} · {{ s.max }} 分</b>{{ s.source.loc }} {{ s.reason }}
          <button @click="config.extraScores.splice(i, 1)">移除</button>
        </div>
      </template>
    </details>
  </section>
</template>
