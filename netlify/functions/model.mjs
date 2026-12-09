import { GET } from '../../api/model.js'
import { netlifyModel } from '../../src/server/netlify-model.js'

export default function model(request, context) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
  return netlifyModel(request, context, '/api/model', GET)
}
