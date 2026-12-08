import { forward } from '../src/server/vercel-relay.js'

export function GET(request) {
  return forward(request, '/api/model')
}
