import { test } from 'node:test'
import assert from 'node:assert/strict'
import { init, documentOf, execute } from '../audit/run.js'
import { builtins, extract } from '../audit/parse.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
import { tables } from '../audit/tables.js'

test('招标解析、引擎、平台联调：修改质保期后保留原文，复核页显示问题标题', async () => {
  const state = init({ tender: '质保期不少于3年', bid: '质保期2年' })
  state.rules = [...extract(state.docs[0].rows), ...builtins()]
  const before = await execute(state, { engine, scorer })
  state.runs.push(before)
  const risk = before.items.find((x) => x.status === '不符合要求' && x.rule.origin === '招标')
  assert.ok(risk)
  const bound = before.items.find(
    (x) => x.rule.origin === '内置' && x.rule.name === '商务要求符合性'
  )
  assert.equal(bound.rule.source.text, '质保期不少于3年')
  assert.ok(bound.evidence.some((row) => row.kind === '招标文件'))
  state.docs[1] = documentOf('投标文件', '质保期3年')
  const after = await execute(state, { engine, scorer })
  state.runs.push(after)
  assert.equal(after.items.find((x) => x.key === risk.key).status, '符合要求')
  assert.ok(after.diff.fixed.includes(risk.title))
  assert.ok(risk.evidence.some((row) => row.text === '质保期2年'))
  const report = tables({ name: '联调', audit2: state }, after)
  assert.ok(
    report
      .find((t) => t.name === '整改任务')
      .rows.some((r) => r[0] === '已整改' && r[1] === risk.title)
  )
})
