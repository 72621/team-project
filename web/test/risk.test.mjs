import test from 'node:test'
import assert from 'node:assert/strict'
import { bucket, prioritize } from '../audit/risk.js'
test('已符合的否决项不报风险，待核实不等于缺失或通过', () => {
  assert.equal(bucket({ category: '废标项', status: '符合要求', reason: '涉及废标' }), '符合要求')
  assert.equal(bucket({ category: '废标项', status: '不符合要求' }), '废标风险')
  assert.equal(
    bucket({ category: '负偏离', status: '证据不足', reason: '未找到响应' }),
    '待人工复核'
  )
  assert.equal(bucket({ status: '证据不足', reason: '未提交营业执照' }), '缺失材料')
  assert.equal(bucket({ status: '不符合要求', rectified: true }), '不符合要求')
})
test('优先展示废标风险并保持同类高风险在前', () => {
  const items = [
    { status: '符合要求' },
    { status: '不符合要求', level: '中' },
    { status: '不符合要求', level: '高' },
    { status: '证据不足', category: '废标项' },
  ]
  assert.deepEqual(items.slice().sort(prioritize), [items[3], items[2], items[1], items[0]])
})
