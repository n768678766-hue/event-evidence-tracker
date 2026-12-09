import { POST } from '../../api/analyze.js'
import { netlifyModel } from '../../src/server/netlify-model.js'

export default function analyze(request, context) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  return netlifyModel(request, context, '/api/analyze', POST)
}
