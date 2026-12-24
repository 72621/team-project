import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreSummary, scoreSheets } from '../audit/scoreSummary.js'
import { excel } from '../audit/excel.js'
import { unzipSync, strFromU8 } from 'fflate'
test('参考分排除待核定、误报和不适用，零分区别于无数据', () => {
  const items = ['不符合要求', '待人工确认', '不适用'].map((status) => ({ status }))
  assert.equal(scoreSummary({ items }).value, 0)
  items.push({ status: '符合要求' }, { status: '不符合要求', review: '标记误报' })
  assert.equal(scoreSummary({ items }).value, 50)
  assert.equal(scoreSummary({ items: [] }).value, null)
})
test('Excel 与页面同源，人工调整优先，未评分项不拉低小计', async () => {
  const run = {
    scores: [
      { name: '案例', max: 10, value: 6, manual: 8 },
      { name: '方案', max: 20, value: null },
    ],
  }
  const s = scoreSummary(run)
  assert.deepEqual([s.value, s.max, s.pending], [8, 10, 1])
  const sheets = scoreSheets(run, '测试', 'V1')
  assert.equal(sheets[0].rows[1][3], s.value)
  const zip = unzipSync(new Uint8Array(await excel(sheets).arrayBuffer()))
  for (const n of [1, 2])
    assert.match(strFromU8(zip['xl/worksheets/sheet' + n + '.xml']), /<v>8<\/v>/)
  run.scores[1].manual = 15
  assert.equal(scoreSummary(run).value, 23)
})
