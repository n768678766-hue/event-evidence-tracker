import { POST } from '../../api/analyze.js'

export default function analyze(request) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  return POST(request)
}
