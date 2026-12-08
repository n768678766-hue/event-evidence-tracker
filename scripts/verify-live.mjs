import { appendFile, mkdir } from 'node:fs/promises'
import { DOCUMENTS } from '../src/data.js'
import { emptyState, verifyExtraction } from '../src/engine.js'
import { runExtraction } from '../src/server/api.js'

const source = DOCUMENTS.find((doc) => doc.id === 'terminate')
const input = [
  '公开公告：曙光信息产业股份有限公司关于终止重大资产重组的公告（2025-071）',
  '披露日 2025 年 12 月 10 日。2025 年 12 月 9 日召开董事会。',
  '交易约定由海光信息换股吸收合并中科曙光。',
  ...source.claims.map((item) => item.quote),
].join('\n')

const report = {
  attemptedAt: new Date().toISOString(),
  environment: process.argv[2] || 'local',
  inputType: '公开公告摘录及来源元数据',
  source: source.url + '#page=3',
  input,
}
if (!process.argv[2] && !process.env.MODEL_API_KEY?.trim()) {
  console.error('未配置 MODEL_API_KEY')
  process.exit(2)
}
try {
  let result
  if (process.argv[2]) {
    const url = new URL('/api/analyze', process.argv[2])
    if (url.protocol !== 'https:') throw new Error('公网验收需要 HTTPS')
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: input }),
    })
    const payload = await response.json()
    if (!response.ok) throw Object.assign(new Error(payload.error || '站点调用失败'), { status: response.status })
    result = payload
  } else {
    result = await runExtraction(input, process.env)
  }
  report.result = result
  report.quoteChecks = verifyExtraction(result, input, emptyState()).map((trade) => ({
    buyer: trade.buyer, target: trade.target, method: trade.method,
    claims: trade.claims.map(({ kind, quote, anchored }) => ({ kind, quote, anchored })),
  }))
} catch (error) {
  report.failure = { status: error.status ?? null, message: error.message }
  process.exitCode = 1
}
await mkdir(new URL('../docs/', import.meta.url), { recursive: true })
await appendFile(new URL('../docs/ai-run-log.jsonl', import.meta.url), JSON.stringify(report) + '\n')
console.log(JSON.stringify(report, null, 2))
