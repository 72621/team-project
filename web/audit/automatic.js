// automatic.js
import { api, blocks, signature } from './ai.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function poll(jobId, label, progress, stop, request) {
  for (;;) {
    if (stop?.()) {
      await request('tasks/' + jobId + '/cancel', {})
      throw Error('用户已取消自动流程')
    }
    const job = await request('tasks/' + jobId)
    progress(
      `${label}：${job.state === 'queued' ? '排队中' : job.state === 'done' ? '完成' : '处理中'} ${job.done ?? 0}/${job.total ?? 0}`
    )
    if (job.state === 'done') {
      return job.items
    }
    if (job.state === 'failed' || ['paused', 'cancelled'].includes(job.state)) {
      throw Error(`${label}${job.error ? '：' + job.error : '失败'}`)
    }
    await sleep(1000)
  }
}

function validateLocalConfig(state) {
  const config = state.ai?.config
  if (!config || config.mode !== 'local') {
    throw Error('自动流程仅支持本机接口模式（mode=local）')
  }
  if (state.config?.mode !== '全量') {
    throw Error('自动流程仅支持全量质检模式')
  }
  return config
}

function getDocs(state, extractOnly = false) {
  const docs = blocks(state.docs)
  if (!docs.tender.length || (!extractOnly && !docs.bid.length)) throw Error('请先上传招标文件')
  return docs
}

function sumTokens(items) {
  return items.reduce((sum, x) => sum + (x.usage?.[0] || 0) + (x.usage?.[1] || 0), 0)
}

function buildJobResult(verifyItems, drafts, docs, config) {
  const results = verifyItems
    .filter((x) => x.decision && !x.error)
    .map((x) => ({ ...x, history: [] }))
  if (!results.length) {
    throw Error(verifyItems.find((x) => x.error)?.error || '没有得到有效核验结果')
  }
  const failed = drafts.length - results.length
  return {
    automatic: true,
    failed,
    drafts,
    results,
    job: {
      state: 'done',
      mode: '本机千问自动核验',
      stats: {
        tokens: sumTokens(verifyItems),
      },
      stage: 'verify',
      signature: signature(docs),
    },
    config,
  }
}

export async function extractDrafts(state, progress, stop, request = api) {
  const config = validateLocalConfig(state)
  const docs = getDocs(state, true)

  if (stop?.()) throw Error('已停止')
  const extractJob = await request('tasks', {
    config,
    stage: 'extract',
    tender: docs.tender,
    bid: [],
    requirements: [],
    automatic: true,
  })
  progress('条款提取任务已提交，排队中…')

  const extractItems = await poll(extractJob.id, '条款提取', progress, stop, request)
  const drafts = []
  for (const item of extractItems) {
    if (item.error || !item.draft) continue
    drafts.push({ ...item.draft, confirmed: false, error: item.error })
  }
  if (!drafts.length) throw Error('条款提取未产生有效草稿，请检查文档内容')

  return {
    drafts,
    failed: extractItems.filter((x) => x.error || !x.draft).length,
    tokens: sumTokens(extractItems),
  }
}

export async function verifyDrafts(state, drafts, progress, stop, request = api) {
  const config = validateLocalConfig(state)
  const docs = getDocs(state)
  if (stop?.()) throw Error('已停止')
  drafts = drafts.filter((d) => d.enabled !== false)
  if (!drafts.length) throw Error('没有可核验的草稿')

  const requirements = drafts.map((d) => ({
    ...d,
    confirmed: d.confirmed ?? false,
  }))

  const verifyJob = await request('tasks', {
    config,
    stage: 'verify',
    tender: docs.tender,
    bid: docs.bid,
    requirements,
    automatic: true,
  })
  progress('证据核验任务已提交')

  const verifyItems = await poll(verifyJob.id, '证据核验', progress, stop, request)

  return buildJobResult(verifyItems, drafts, state.docs, config)
}

export async function automate(state, progress, stop, request = api) {
  const extracted = await extractDrafts(state, progress, stop, request)
  const result = await verifyDrafts(state, extracted.drafts, progress, stop, request)
  result.failed += extracted.failed
  result.job.stats.tokens += extracted.tokens
  return result
}
