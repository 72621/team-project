<script setup>
import { computed, ref } from 'vue'
import { actual } from '../metrics.js'
import { adopt, difference, labels, summary } from './opportunities.js'

const props = defineProps({ run: Object, readonly: Boolean, stale: Boolean })
defineEmits(['preview'])
const selected = ref(0)
const phase = computed(() => props.run.phase3)
const rows = computed(() => phase.value?.opportunities)
const expired = computed(() => props.stale || phase.value?.opportunitiesStale)
const score = computed(() => props.run.scores[selected.value])
const options = computed(() => rows.value.filter((o) => o.index === selected.value))
const task = (o) => phase.value.opportunityTasks?.find((t) => t.id === o.id)
const points = (n) => (n == null ? '—' : n + ' 分')
const current = (s) => (actual(s) == null ? s.range || '待核定' : points(actual(s)))
</script>

<template>
  <section class="opps" aria-label="智能提分中心">
    <header>
      <h3>智能提分中心</h3>
      <span v-if="!rows">本次未采集提分机会</span>
      <span v-else-if="expired" role="alert">依据已变更，提分建议已过期。请重新审查。</span>
      <span v-else>{{
        readonly ? '历史快照 · 只读' : '采纳后生成本地整改任务，复核前不计分'
      }}</span>
    </header>
    <template v-if="rows && !expired && score">
      <div class="layout">
        <nav aria-label="选择评分项">
          <button
            v-for="(s, i) in run.scores"
            :key="i"
            :aria-pressed="selected === i"
            @click="selected = i"
          >
            {{ s.name }} <span>{{ current(s) }}</span>
          </button>
        </nav>
        <div class="detail">
          <div class="line">
            <strong>{{ score.name }}</strong>
            <button v-if="score.source" @click="$emit('preview', score.source)">
              {{ score.source.file }} · {{ score.source.loc }}
            </button>
          </div>
          <p>{{ score.source?.text || '未采集原始条款' }}</p>
          <div class="numbers">
            <div>
              最高档<b>{{ points(score.max) }}</b>
            </div>
            <div>
              当前<b>{{ current(score) }}</b>
            </div>
            <div>
              理论差值<b>{{ points(difference(score)) }}</b>
            </div>
            <div class="ready">
              当前可争取<b>{{ points(summary(options, 'ready')) }}</b>
            </div>
            <div class="missing">
              再补件可争取<b>{{ points(summary(options, 'missing')) }}</b>
            </div>
          </div>
          <p v-if="score.manual != null">
            原始估分 {{ score.value ?? (score.range || '—') }} · 人工调整 {{ score.manual }} 分 ·
            {{ score.manualReason || '未记录原因' }}
          </p>
          <div class="refs">
            <span>计分依据</span>
            <button v-for="(r, i) in score.evidence" :key="i" @click="$emit('preview', r)">
              {{ r.file }} · {{ r.loc }}
            </button>
            <span v-if="!score.evidence?.length">未定位</span>
          </div>
          <p v-if="difference(score) === 0">已达到评分上限，请核对原件。</p>
          <template v-else>
            <article v-for="o in options" :key="o.id">
              <div class="line">
                <strong :class="o.kind"
                  >{{ labels[o.kind] }} {{ o.contractId }}
                  {{
                    o.maxGain == null
                      ? ''
                      : o.maxGain === 0
                        ? '· 互斥或已封顶'
                        : '+' + o.maxGain + ' 分'
                  }}</strong
                >
                <span v-if="task(o)" class="ready">已采纳 · {{ task(o).status }}</span>
                <button
                  v-else-if="!readonly && o.maxGain !== 0"
                  class="accept"
                  @click="adopt(run, o.id)"
                >
                  采纳并创建任务
                </button>
              </div>
              <p>{{ o.reason }}</p>
              <strong>{{ o.action }}</strong>
              <div v-if="o.contractId" class="refs">
                <button v-for="r in o.evidence" :key="r.rowId" @click="$emit('preview', r)">
                  {{ r.file }} · {{ r.loc }}
                </button>
              </div>
            </article>
          </template>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.opps {
  background: white;
  border: 1px solid #dbe4f1;
  border-radius: 14px;
  color: #203651;
  overflow: hidden;
  min-width: 0;
}
header,
.line,
.refs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
header {
  padding: 16px 20px;
  border-bottom: 1px solid #e3eaf5;
}
header span,
.refs,
p {
  color: #52677f;
  font-size: 13px;
}
h3,
p {
  margin: 0;
}
h3,
.line strong {
  font-size: 16px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(175px, 22%) 1fr;
}
nav {
  height: auto;
  order: 0;
  align-items: stretch;
  justify-content: flex-start;
  padding: 12px;
  background: #f6f8fc;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
nav button {
  height: auto;
  justify-content: space-between;
  background: transparent;
  border: 0;
  padding: 9px 10px;
  text-align: left;
}
nav span {
  font-size: 12px;
}
nav button[aria-pressed='true'] {
  background: #dce9ff;
  color: #174899;
  font-weight: 700;
}
.detail {
  min-width: 0;
  padding: 18px 22px;
  overflow-wrap: anywhere;
}
p {
  margin: 7px 0 10px;
  line-height: 1.65;
}
.numbers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
  gap: 8px;
  margin: 14px 0;
}
.numbers div {
  background: #f4f7fb;
  border-radius: 8px;
  font-size: 12px;
  padding: 10px;
}
b {
  display: block;
  font-size: 19px;
  margin-top: 3px;
}
.ready {
  color: #096858;
}
.missing,
[role='alert'] {
  color: #975109;
}
.numbers .ready {
  background: #e6f6f0;
}
.numbers .missing {
  background: #fff4df;
}
article {
  border-top: 1px solid #e3eaf5;
  margin-top: 14px;
  padding-top: 14px;
}
.refs {
  justify-content: flex-start;
  margin-top: 6px;
}
.detail button {
  color: #2357aa;
  border: 0;
  background: transparent;
  padding: 3px;
  min-height: 28px;
  font-size: 13px;
}
.detail button:hover {
  text-decoration: underline;
}
.detail .accept {
  border: 1px solid #bed3ef;
  padding: 5px 10px;
  background: #f4f8ff;
}
@media (max-width: 760px) {
  .layout {
    display: block;
  }
  nav {
    flex-direction: row;
    overflow: auto;
  }
  nav button {
    white-space: nowrap;
  }
  .detail {
    padding: 14px;
  }
  .line strong {
    font-size: 14px;
  }
}
</style>
