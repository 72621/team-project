<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { CircleHelp } from 'lucide-vue-next'
import { terms } from './help.js'
defineProps({ term: String })
const anchor = ref(),
  tip = ref()
let pinned = false,
  timer
function place() {
  if (!tip.value?.matches(':popover-open')) return
  const r = anchor.value.getBoundingClientRect(),
    el = tip.value
  el.style.left =
    Math.max(
      10,
      Math.min(innerWidth - el.offsetWidth - 10, r.left + r.width / 2 - el.offsetWidth / 2)
    ) + 'px'
  el.style.top =
    (r.bottom + el.offsetHeight + 12 < innerHeight
      ? r.bottom + 6
      : Math.max(8, r.top - el.offsetHeight - 6)) + 'px'
}
function release() {
  clearTimeout(timer)
  pinned = false
  document.removeEventListener('scroll', place, true)
  window.removeEventListener('resize', place)
}
function hide() {
  release()
  tip.value?.hidePopover()
}
function show(pin = false) {
  clearTimeout(timer)
  if (pin && pinned) return hide()
  pinned = pin || pinned
  tip.value.showPopover()
  place()
  document.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
}
function keep() {
  clearTimeout(timer)
}
function leave() {
  clearTimeout(timer)
  if (!pinned) timer = setTimeout(hide, 160)
}
onBeforeUnmount(release)
</script>
<template>
  <button
    type="button"
    ref="anchor"
    class="term-help"
    :aria-label="'解释' + term"
    :aria-description="terms[term]"
    @pointerenter="(e) => e.pointerType === 'mouse' && show()"
    @pointerleave="leave"
    @focus="(e) => e.target.matches(':focus-visible') && show()"
    @blur="leave"
    @click.stop="show(true)"
  >
    <CircleHelp />
  </button>
  <Teleport to="body">
    <div
      ref="tip"
      popover="auto"
      role="tooltip"
      class="term-tip"
      @toggle="(e) => e.newState === 'closed' && release()"
      @pointerenter="keep"
      @pointerleave="leave"
    >
      <strong>{{ term }}</strong
      >{{ terms[term] }}
    </div>
  </Teleport>
</template>
<style>
body button.term-help {
  width: 21px;
  height: 21px;
  min-height: 0;
  padding: 0;
  margin: 0 0 0 2px;
  border: 0;
  background: transparent;
  vertical-align: middle;
  color: #7084a1;
  border-radius: 50%;
  box-shadow: none;
}
body button.term-help svg {
  width: 15px;
  height: 15px;
  display: inline;
}
body button.term-help:is(:hover, :focus-visible):not(:disabled) {
  background: #e1edff;
  color: #155dc9;
}
.term-tip {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(286px, calc(100vw - 20px));
  background: #132f54;
  color: #f4f8ff;
  font-size: 13px;
  line-height: 1.75;
  border: 0;
  border-radius: 10px;
  padding: 13px 16px;
  box-shadow: 0 8px 24px #142d5330;
}
.term-tip strong {
  display: block;
  margin-bottom: 4px;
  color: white;
  font-size: 14px;
}
@media print {
  .term-help,
  .term-tip,
  .help-only {
    display: none !important;
  }
}
</style>
