const appOrigin = 'https://event-evidence-tracker.sunsetpiece64.chatgpt.site'
const maxBytes = 24_000
const headers = { 'Cache-Control': 'no-store' }

export async function forward(request, path, fetcher = (...args) => globalThis.fetch(...args)) {
  const reply = (status, error) => Response.json({ error }, { status, headers })
  const expectedOrigin = new URL(request.url).origin
  const requestOrigin = request.headers.get('origin')
  if (requestOrigin && requestOrigin !== expectedOrigin) return reply(403, '请求来源无效。')

  let body
  const requestHeaders = { Accept: 'application/json' }
  if (request.method === 'POST') {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, '此接口需要 JSON。')
    if (!request.body || Number(request.headers.get('content-length')) > maxBytes) return reply(413, '材料过长。')
    const reader = request.body.getReader()
    const buffer = new Uint8Array(maxBytes)
    let offset = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.length > maxBytes) {
        await reader.cancel()
        return reply(413, '材料过长。')
      }
      buffer.set(value, offset)
      offset += value.length
    }
    body = buffer.subarray(0, offset)
    requestHeaders['Content-Type'] = 'application/json'
  }
  try {
    const upstream = await fetcher(appOrigin + path, {
      method: request.method,
      headers: requestHeaders,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(28_000),
    })
    if (!upstream.headers.get('content-type')?.includes('application/json')) {
      return reply(502, '完整演示的实时分析暂不可用，请稍后重试。')
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    })
  } catch {
    return reply(502, '完整演示的实时分析暂不可用，请稍后重试。')
  }
}
