import { forward } from '../src/server/vercel-relay.js'

export function POST(request) {
  return forward(request, '/api/analyze')
}
