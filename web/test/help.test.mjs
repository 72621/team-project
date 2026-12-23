import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pages, terms, steps, quick, searchHelp } from '../help.js'

test('七个步骤与主导航均有简短说明和操作建议', () => {
  assert.equal(steps.length, 7)
  for (const title of [
    ...steps,
    '工作台',
    '项目管理',
    '企业知识库',
    '质检记录',
    '项目资料',
    '辅助方案',
    '原版报告',
    '原版复核',
  ]) {
    assert.ok(pages[title]?.length === 2 && pages[title].every(Boolean), title)
  }
  for (const title of quick) assert.ok(terms[title], title)
})
test('帮助搜索支持忽略大小写、正文匹配与空结果', () => {
  assert.ok(searchHelp(' oCr ').some(([name]) => name === '本机增强解析'))
  assert.ok(searchHelp('30分钟').some(([name]) => name === '负偏离'))
  assert.ok(searchHelp('采购要求').some(([name]) => name === '正偏离'))
  assert.deepEqual(searchHelp('不存在的测试词abcdef'), [])
})
