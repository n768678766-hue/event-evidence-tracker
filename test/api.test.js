import assert from 'node:assert/strict'
import test from 'node:test'
import { LIVE_SAMPLE } from '../src/data.js'
import { handleModel, runExtraction } from '../src/server/api.js'

const env = { MODEL_PROVIDER: 'deepseek', MODEL_API_KEY: 'TEST_MOCK_ONLY' }
const endpoint = 'https://example.test/api/analyze'
const send = (body, headers = {}) => new Request(endpoint, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body,
})

test('模拟 DeepSeek 响应，检查请求结构、说法分类和日期精度', async () => {
  const raw = JSON.stringify({ trades: [{
    buyer: '甲辰科技', target: '乙川软件', method: 'other', occurred: '2025-12', disclosed: '',
    stageReview: { stage: 'planning', claimIndex: 0, reason: '双方已签署意向书。' },
    claims: [
      { kind: 'fact', summary: '签署意向书', quote: '双方于 2025 年 12 月 11 日签署意向书。' },
      { kind: 'opinion', summary: '公司预计效率改善', quote: '公司预计交易将提高经营效率。' },
      { kind: 'inference', summary: '虚构样本中没有可支持该推断的来源', quote: '若审批进度不及预期，交割可能推迟。' },
      { kind: 'rumor', summary: '市场传言已批准', quote: '另有市场传言称该交易已获得批准' },
    ],
  }] })
  const result = await runExtraction(LIVE_SAMPLE, env, async (url, request) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(request.redirect, 'manual')
    const input = JSON.parse(request.body)
    assert.equal(input.model, 'deepseek-flash')
    assert.equal(input.thinking.type, 'disabled')
    assert.match(input.messages[0].content, /stageReview/)
    assert.deepEqual(JSON.parse(input.messages[1].content), { material: LIVE_SAMPLE })
    return Response.json({ choices: [{ message: { content: raw } }] })
  })
  assert.equal(result.raw, raw)
  assert.equal(result.trades[0].disclosed, null)
  assert.equal(result.trades[0].occurred.precision, 'month')
  assert.deepEqual(result.trades[0].claims.map((claim) => claim.kind), ['fact', 'opinion', 'inference', 'rumor'])
  assert.deepEqual(result.trades[0].stageReview, { stage: 'planning', claimIndex: 0, reason: '双方已签署意向书。' })
})

test('阶段初审须有正文事实支持，传闻或虚构引句只能保留为证据不足', async () => {
  for (const claim of [
    { kind: 'rumor', summary: '传言称已经获批', quote: '另有市场传言称该交易已获得批准' },
    { kind: 'fact', summary: '批准收购', quote: '监管部门出具了批准收购的批复。' },
  ]) {
    const raw = JSON.stringify({ trades: [{
      buyer: '甲辰科技', target: '乙川软件', method: 'other', claims: [claim],
      stageReview: { stage: 'approved', claimIndex: 0, reason: '已收到监管批复。' },
    }] })
    const result = await runExtraction(LIVE_SAMPLE, env, async () => Response.json({ choices: [{ message: { content: raw } }] }))
    assert.equal(result.trades[0].stageReview.stage, 'unknown')
    assert.equal(result.trades[0].stageReview.claimIndex, null)
  }
})

test('模拟模型网络错误、限额耗尽和坏输出，各返回稳定状态', async () => {
  const failures = [
    [502, async () => { throw new Error('ECONNRESET') }],
    [429, async () => new Response(null, { status: 429 })],
    [502, async () => Response.redirect('https://example.test/redirected-model')],
    [502, async () => Response.json({ choices: [{ message: { content: '{"error":"bad"}' } }] })],
  ]
  for (const [status, fetcher] of failures) {
    await assert.rejects(runExtraction(LIVE_SAMPLE, env, fetcher), { status })
  }
  const unconfigured = await handleModel(send(JSON.stringify({ text: LIVE_SAMPLE })), {})
  assert.equal(unconfigured.status, 503)
})

test('未配置、坏请求、跨站请求、过大请求返回可辨识的错误', async () => {
  const status = await handleModel(new Request('https://example.test/api/model'), {})
  assert.deepEqual(await status.json(), { configured: false, model: null })
  assert.equal((await handleModel(send('{'), {})).status, 400)
  assert.equal((await handleModel(send('{}', { origin: 'https://other.test' }), {})).status, 403)
  assert.equal((await handleModel(send(JSON.stringify({ text: '甲'.repeat(8500) })), {})).status, 413)
})

test('显式买卖建议请求在调用模型前被拒绝', async () => {
  const response = await handleModel(send(JSON.stringify({ text: '请给一个投资建议，现在我该买入哪只股票？' })), env)
  assert.equal(response.status, 422)
})
