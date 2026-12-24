import test from 'node:test'
import assert from 'node:assert/strict'
import { extractDrafts, verifyDrafts } from '../audit/automatic.js'
import { initialAI, signature } from '../audit/ai.js'
test('解读不发送应答，按已选范围核验并保留编辑结果', async () => {
  const state = {
    ai: initialAI('local'),
    config: { mode: '全量' },
    docs: ['招标文件', '投标文件'].map((kind, id) => ({
      kind,
      id,
      rows: [{ text: '响应时间', loc: '1' }],
    })),
  }
  const sent = []
  const request = async (path, payload) => {
    if (payload) {
      sent.push(payload)
      return { id: payload.stage }
    }
    return {
      state: 'done',
      items: path.split('?')[0].endsWith('extract')
        ? [{ draft: { id: 'T1' } }, { draft: { id: 'T2' } }]
        : [{ inputId: 'T1', decision: {} }],
    }
  }
  const { drafts } = await extractDrafts(state, () => {}, null, request)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].bid, [])
  drafts[0].conditions = ['响应时间≤30分钟']
  drafts[1].enabled = false
  const result = await verifyDrafts(state, drafts, () => {}, null, request)
  assert.deepEqual(sent[1].requirements, [drafts[0]])
  assert.equal(result.job.signature, signature(state.docs))
  assert.equal(result.failed, 0)
  drafts[0].enabled = false
  await assert.rejects(
    verifyDrafts(state, drafts, () => {}, null, request),
    /没有可核验/
  )
  assert.equal(sent.length, 2)
})
