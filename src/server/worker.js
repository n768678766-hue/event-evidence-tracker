export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/')) return handleModel(request, env)
    const asset = assets[path]
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('页面不存在', { status: 404 })
    const [mime, content] = asset
    const headers = {
      'Content-Type': mime + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    }
    return new Response(request.method === 'HEAD' ? null : content, { headers })
  },
}
