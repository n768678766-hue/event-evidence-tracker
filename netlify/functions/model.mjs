import { GET } from '../../api/model.js'

export default function model(request) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
  return GET(request)
}
