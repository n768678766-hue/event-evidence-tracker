import assert from 'node:assert/strict'
import test from 'node:test'
import { DOCUMENTS, LIVE_SAMPLE, MERGER, OFFER } from '../src/data.js'
import {
  addPending, appendTestDocument, emptyState, getEvents, importReplay, newDemo, reviewMaterial, tradeKey, verifyQuote,
} from '../src/engine.js'

const time = '2026-12-08T13:00:00.000Z'
const later = '2026-12-08T13:01:00.000Z'
const doc = (id, stage, day, props) => ({
  id, stage, title: '虚构测试公告 ' + id, origin: 'test',
  occurred: { value: day, precision: 'day' }, disclosed: { value: day, precision: 'day' },
  trade: MERGER, reason: '虚构材料用于测试状态规则。',
  pages: { 1: '本公司董事会审议通过虚构测试议案。' },
  stageEvidence: 'proof', claims: [{ id: 'proof', kind: 'fact', page: 1, quote: '审议通过虚构测试议案' }],
  ...props,
})

test('归并海光信息换股合并，保留筹划、预案和终止三版', () => {
  const seeded = newDemo(time)
  assert.equal(getEvents(seeded)[0].stage, 'proposal')
  assert.equal(seeded.alerts.length, 0)
  const { state, outcome } = importReplay(seeded, 'terminate', later)
  assert.equal(outcome, 'updated')
  const [event] = getEvents(state)
  assert.equal(tradeKey(event.trade), tradeKey(MERGER))
  assert.deepEqual(event.versions.map((version) => version.document.stage), ['planning', 'proposal', 'terminated'])
  assert.equal(event.stage, 'terminated')
  assert.deepEqual(state.alerts.map(({ before, after }) => [before, after]), [['proposal', 'terminated']])
  assert.equal(event.current.document.claims[1].kind, 'opinion')
  assert.equal(state.updated[event.key], later)
})

test('分开同收购方的要约收购，并保留经核验的依赖证据', () => {
  const { state } = importReplay(newDemo(time), 'cancel', later)
  const events = getEvents(state)
  assert.deepEqual(events.map((event) => event.stage), ['proposal', 'cancelled'])
  const offer = events.find((event) => event.key === tradeKey(OFFER))
  assert.equal(offer.current.document.relation.type, 'requires')
  assert.equal(tradeKey(offer.current.document.relation.trade), tradeKey(MERGER))
  assert.equal(offer.current.document.claims[1].page, 2)
  const secondRound = appendTestDocument(state, doc('separate', 'planning', '2026-08-02', {
    trade: { ...MERGER, round: '2026-08' },
  }), later)
  assert.equal(getEvents(secondRound.state).length, 3)
})

test('重复导入幂等，晚到的原公告补入历史且不改变提醒', () => {
  const a = importReplay(emptyState(), 'terminate', time)
  const b = importReplay(a.state, 'pause', later)
  const c = importReplay(b.state, 'plan', later)
  const d = importReplay(c.state, 'terminate', later)
  assert.equal(b.outcome, 'history')
  assert.equal(c.outcome, 'history')
  assert.equal(d.outcome, 'duplicate')
  assert.equal(d.state, c.state)
  assert.equal(d.state.alerts.length, 1)
  assert.equal(getEvents(d.state)[0].stage, 'terminated')
  assert.deepEqual(getEvents(d.state)[0].versions.map((version) => version.document.id), ['pause', 'plan', 'terminate'])
})

test('冲突保留历史，明确引用更正后恢复结论', () => {
  const a = appendTestDocument(emptyState(), doc('first', 'terminated', '2025-08-04'), time)
  const b = appendTestDocument(a.state, doc('conflict', 'completed', '2025-08-05'), later)
  const disputed = getEvents(b.state)[0]
  assert.equal(disputed.stage, 'conflict')
  assert.match(disputed.current.explanation, /冲突/u)
  assert.equal(disputed.versions[0].document.stage, 'terminated')
  const c = appendTestDocument(b.state, doc('correction', 'terminated', '2025-08-06', { corrects: 'conflict' }), later)
  const resolved = getEvents(c.state)[0]
  assert.equal(resolved.stage, 'terminated')
  assert.equal(resolved.versions[1].result, 'corrected')
  assert.match(resolved.current.explanation, /明确更正/u)
})

test('状态否认及失效均保留依据和旧说法', () => {
  for (const stage of ['denied', 'expired']) {
    const a = appendTestDocument(emptyState(), doc('first', 'planning', '2025-05-16'), time)
    const b = appendTestDocument(a.state, doc('end', stage, '2025-06-12'), later)
    const event = getEvents(b.state)[0]
    assert.equal(event.stage, stage)
    assert.equal(event.versions[0].result, 'historical')
    assert.equal(event.versions[0].document.stage, 'planning')
  }
})

test('公告只接受逐字可定位的事实证据，并校验四份公告', () => {
  for (const document of DOCUMENTS) {
    for (const item of document.claims) assert.ok(verifyQuote(item.quote, document.pages[item.page]))
  }
  assert.equal(verifyQuote('会议审议通过', '会\n议审议通过'), true)
  assert.equal(verifyQuote('会议，审议通过', '会议审议通过'), false)
  assert.equal(verifyQuote('审议通过', ['审议', '通过']), false)
  assert.equal(appendTestDocument(emptyState(), doc('bad', 'planning', '2025-08-04', { pages: { 1: '完全不同的原文' } }), time).outcome, 'rejected')
  assert.equal(importReplay(emptyState(), 'unknown', time).outcome, 'rejected')
})

test('未核验材料单独保存，标记虚构引句且不改变正式状态或提醒', () => {
  const original = newDemo(time)
  const saved = addPending(original, { text: LIVE_SAMPLE, source: 'live', trades: [{
    buyer: '甲辰科技', target: '乙川软件', method: 'other',
    claims: [
      { quote: '双方于 2025 年 12 月 11 日签署意向书。', kind: 'fact' },
      { quote: '双方已完成交割', kind: 'fact' },
    ],
  }] })
  assert.equal(saved.pending.length, 1)
  assert.deepEqual(saved.pending[0].trades[0].claims.map((claim) => claim.anchored), [true, false])
  assert.equal(saved.pending[0].trades[0].candidate, null)
  assert.equal(addPending(saved, saved.pending[0]), saved)
  assert.equal(getEvents(saved)[0].stage, 'proposal')
  assert.equal(saved.alerts.length, 0)
})

test('人工核验新建事件并补入乱序公告，保留原始模型结果和来源时间', () => {
  let state = emptyState()
  const stages = ['planning', 'approved', 'proposal', 'implemented']
  const dates = ['2025-09-06', '2025-11-08', '2025-10-12', '2026-01-18']
  let eventKey
  for (const [index, stage] of stages.entries()) {
    const id = 'approved-source-' + index
    const quote = '模拟公告原句：交易披露内容第 ' + index + ' 份。'
    state = addPending(state, {
      id, text: quote, importedAt: time, source: { name: id + '.pdf', format: 'pdf', from: 1, to: 1 },
      trades: [{ buyer: '甲公司', target: '乙公司', method: 'swap', claims: [{ kind: 'fact', quote, summary: '有相应公告' }] }],
    }, [{ number: 1, text: quote }])
    const input = {
      tradeIndex: 0, claimIndex: 0, title: '测试公告', publisher: '甲公司', confirmed: true,
      url: index < 2 ? '' : 'https://example.com/notice-' + index + '.pdf',
      buyer: '甲公司', target: '乙公司', method: 'swap', eventKey, stage,
      occurred: index ? '' : '2025-09-05', disclosed: dates[index], summary: '人工选定的节点',
    }
    assert.equal(reviewMaterial(state, id, { ...input, url: 'javascript:alert(1)' }).outcome, 'rejected')
    assert.equal(reviewMaterial(state, id, { ...input, occurred: '2025-02-29' }).outcome, 'rejected')
    assert.equal(reviewMaterial(state, id, { ...input, claimIndex: 1 }).outcome, 'rejected')
    assert.equal(reviewMaterial(state, id, { ...input, confirmed: false }).outcome, 'rejected')
    const result = reviewMaterial(state, id, input, later)
    assert.equal(result.outcome, index === 2 ? 'history' : 'updated')
    assert.equal(reviewMaterial(result.state, id, input).state, result.state)
    state = result.state
    eventKey = result.key
  }
  const events = getEvents(state)
  assert.equal(events.length, 1)
  assert.equal(events[0].stage, 'implemented')
  assert.deepEqual(events[0].versions.map((version) => version.document.stage), ['planning', 'proposal', 'approved', 'implemented'])
  assert.equal(events[0].versions[0].document.occurred.value, '2025-09-05')
  assert.equal(events[0].versions[0].document.claims[0].page, 1)
  assert.equal(events[0].versions[0].document.url, null)
  assert.equal(events[0].versions[0].document.materialId, 'approved-source-0')
  assert.equal(events[0].versions[0].importedAt, time)
  assert.equal(events[0].versions[0].document.reviewedAt, later)
  assert.equal(state.pending.at(-1).trades[0].occurred, undefined)
  assert.equal(state.alerts.length, 3)
})
