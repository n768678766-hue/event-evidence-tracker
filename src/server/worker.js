export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/')) return handleModel(request, env)
    const asset = assets[path === '/' ? '/index.html' : path]
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('页面不存在', { status: 404 })
    const [mime, content, binary] = asset
    const headers = {
      'Content-Type': binary ? mime : mime + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    }
    const body = binary ? Uint8Array.from(atob(content), (character) => character.charCodeAt(0)) : content
    return new Response(request.method === 'HEAD' ? null : body, { headers })
  },
}
