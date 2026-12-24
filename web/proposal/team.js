export async function team(path, token, body, method = body ? 'POST' : 'GET') {
  if (import.meta.env?.VITE_STATIC_DEMO === 'true')
    throw Error('静态演示仅支持浏览器本地功能。使用 AI 或多人协作需启动配套后端。')
  const response = await fetch('/team/' + path, {
    method,
    headers: { 'X-BZT': 'workspace', 'X-Room': token || '', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('未连接协作服务，请通过 start-phase2.ps1 启动工作台')
  const data = await response.json()
  if (!response.ok)
    throw Object.assign(
      Error(typeof data.detail === 'string' ? data.detail : '协作请求失败，请检查内容长度或连接'),
      { status: response.status }
    )
  return data
}
export function roomSource(p) {
  return {
    title: (p.demo ? '模拟 · ' : '') + p.name,
    parts: p.proposal.parts.map(({ title, context, text }) => ({ title, context, text })),
  }
}
export function merge(doc, remote) {
  if (
    remote.parts.length !== doc.parts.length ||
    remote.parts.some(
      (r, i) => r.title !== doc.parts[i].title || r.context !== doc.parts[i].context
    )
  )
    throw Error('章节或依据不一致，不能覆盖当前方案')
  return { ...doc, parts: remote.parts.map((r) => ({ ...r })), teamVersion: remote.version }
}
