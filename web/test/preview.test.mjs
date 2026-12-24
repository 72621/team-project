import test from 'node:test'
import assert from 'node:assert/strict'
import { isPreviewStep, loadPreview } from '../audit/preview.js'
import { reviewRows } from '../audit/review.js'
import { steps } from '../help.js'

test('七步可浏览，预览只补充缺失的招标依据和质检结果', () => {
  const previews = (tender, run) => steps.filter((_, index) => isPreviewStep(index, tender, run))
  const results = ['质检结果', '模拟评分', '导出报告', '整改复查']
  assert.deepEqual(previews(false, false), ['招标要求提取', ...results])
  assert.deepEqual(previews(true, false), results)
  assert.deepEqual(previews(true, true), [])
  assert.deepEqual(previews(false, true), ['招标要求提取'])
})

test('连续切换预览复用本地示例，提供原文、评分、报告和整改对照', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('预览不得请求外部接口'))
  const [sample, next] = await Promise.all([loadPreview(), loadPreview()])
  assert.equal(sample, next)
  assert.ok(sample.tender.length)
  assert.equal(sample.runs.length, 2)
  for (const run of sample.runs) {
    assert.equal(run.ai, null)
    assert.ok(run.items.length)
    assert.ok(run.scores.length)
    assert.ok(run.coverage.length)
    assert.ok(run.phase3.coverage.files.length)
  }
  const statuses = reviewRows(...sample.runs).map((row) => row.status)
  assert.ok(statuses.includes('已整改'))
  assert.ok(statuses.includes('仍存在'))
})
