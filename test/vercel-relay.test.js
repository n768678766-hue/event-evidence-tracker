import assert from 'node:assert/strict'
import test from 'node:test'
import { forward } from '../src/server/vercel-relay.js'

const origin = 'https://event-evidence-tracker.example'
const request = (overrides = {}, body = '{"text":"虚构并购样本"}') => new Request(origin + '/api/analyze', {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json', ...overrides },
  body,
})

test('完整备用入口仅向固定上游转发分析材料', async () => {
  const response = await forward(request({ Cookie: 'TEST_COOKIE', Authorization: 'TEST_AUTH' }), '/api/analyze',
    async (url, init) => {
      assert.equal(url, 'https://event-evidence-tracker.sunsetpiece64.chatgpt.site/api/analyze')
      assert.deepEqual(init.headers, { Accept: 'application/json', 'Content-Type': 'application/json' })
      assert.equal(new TextDecoder().decode(init.body), '{"text":"虚构并购样本"}')
      return Response.json({ source: 'fixture' })
    })
  assert.deepEqual(await response.json(), { source: 'fixture' })
  assert.equal(response.headers.get('cache-control'), 'no-store')
})

test('备用入口拒绝跨站、过大请求及上游非 JSON 内容', async () => {
  const never = () => assert.fail('未通过校验的请求不能转发')
  assert.equal((await forward(request({ Origin: 'https://other.example' }), '/api/analyze', never)).status, 403)
  assert.equal((await forward(request({}, '甲'.repeat(8001)), '/api/analyze', never)).status, 413)
  const fail = await forward(request(), '/api/analyze', async () => new Response('<html>upstream failure</html>'))
  assert.equal(fail.status, 502)
})
