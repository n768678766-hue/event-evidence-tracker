import { COMPANIES, DOCUMENTS, INITIAL_IDS, STAGES } from './data.js'

const forward = {
  planning: new Set(['proposal', 'terminated', 'cancelled', 'completed', 'denied', 'expired']),
  proposal: new Set(['terminated', 'cancelled', 'completed', 'denied', 'expired']),
}
const keyFields = ['buyer', 'target', 'method', 'round']
export const tradeKey = (trade) => keyFields.map((field) => trade[field]).join('/')
export const normalized = (text) => text.normalize('NFC').replace(/\s+/gu, '')

export function verifyQuote(quote, text) {
  if (Array.isArray(text)) return text.some((excerpt) => verifyQuote(quote, excerpt))
  return typeof quote === 'string' && typeof text === 'string' &&
    normalized(quote).length >= 4 && normalized(text).includes(normalized(quote))
}

export function chronological(a, b) {
  const dateA = a.document.disclosed
  const dateB = b.document.disclosed
  return dateA.value.localeCompare(dateB.value) || a.document.id.localeCompare(b.document.id)
}

export function timelineOrder(a, b) {
  const dateA = a.document.occurred ?? a.document.disclosed
  const dateB = b.document.occurred ?? b.document.disclosed
  return dateA.value.localeCompare(dateB.value) || chronological(a, b)
}

function evaluate(records) {
  const ordered = records.toSorted(chronological)
  const versions = []
  let current = null
  let unresolved = null
  for (const [index, record] of ordered.entries()) {
    const doc = record.document
    const corrected = doc.corrects ? versions.find((item) => item.document.id === doc.corrects) : null
    const changesCurrent = corrected && (current === corrected || unresolved === corrected)
    let result = 'current'
    let explanation = doc.reason
    const sameDay = current?.document.disclosed.value === doc.disclosed.value
    if (changesCurrent) {
      corrected.result = 'corrected'
      corrected.explanation = '此版本由公告「' + doc.title + '」更正，原文留档。'
      if (current) current.result = current === corrected ? 'corrected' : 'historical'
      if (unresolved) unresolved.result = unresolved === corrected ? 'corrected' : 'historical'
      explanation = '公告明确更正「' + corrected.document.title + '」。' + doc.reason
    } else if (doc.corrects || unresolved ||
      (current && current.document.stage !== doc.stage &&
        (sameDay || !forward[current.document.stage]?.has(doc.stage)))) {
      result = 'conflict'
      explanation = doc.corrects && !corrected
        ? '更正指向的版本尚未导入，等待核查。'
        : '与已核验版本存在冲突或缺少明确更正依据，等待复核。'
    } else if (current) {
      current.result = 'historical'
    }
    const version = { ...record, result, explanation, number: index + 1 }
    versions.push(version)
    if (result === 'conflict') unresolved = version
    else {
      unresolved = null
      current = version
    }
  }
  const displayed = unresolved ?? current
  return {
    current: displayed,
    stage: unresolved ? 'conflict' : current?.document.stage,
    versions,
  }
}

export function getEvents(state) {
  const groups = new Map()
  for (const record of state.records) {
    const trade = record.document.trade
    const key = tradeKey(trade)
    if (!groups.has(key)) groups.set(key, { key, trade, records: [] })
    groups.get(key).records.push(record)
  }
  return Array.from(groups.values(), (group) => ({ ...group, ...evaluate(group.records) }))
}

export function emptyState() {
  return { records: [], alerts: [], pending: [], updated: {} }
}

function appendOfficial(state, document, importedAt, notify) {
  if (state.records.some((record) => record.document.id === document.id)) {
    return { state, outcome: 'duplicate' }
  }
  const stageClaim = document.claims.find((claim) => claim.id === document.stageEvidence)
  const relationClaim = document.claims.find((claim) => claim.id === document.relation?.evidence)
  if (!keyFields.every((field) => document.trade?.[field]) ||
    !Object.hasOwn(STAGES, document.stage) || stageClaim?.kind !== 'fact' ||
    (document.relation && (relationClaim?.kind !== 'fact' ||
      !keyFields.every((field) => document.relation.trade?.[field]))) ||
    !verifyQuote(stageClaim.quote, document.pages[stageClaim.page]) ||
    document.claims.some((claim) => !verifyQuote(claim.quote, document.pages[claim.page]))) {
    return { state, outcome: 'rejected' }
  }
  const key = tradeKey(document.trade)
  const before = getEvents(state).find((event) => event.key === key)
  const afterState = { ...state, records: [...state.records, { document, importedAt }] }
  const after = getEvents(afterState).find((event) => event.key === key)
  const changed = before?.stage !== after.stage || before?.current.document.id !== after.current.document.id
  if (changed) afterState.updated = { ...state.updated, [key]: importedAt }
  if (notify && changed) {
    afterState.alerts = [...state.alerts, {
      key, id: document.id, at: importedAt,
      before: before?.stage ?? null, after: after.stage,
    }]
  }
  return { state: afterState, outcome: changed ? 'updated' : 'history', key }
}

export function importReplay(state, id, at = new Date().toISOString()) {
  const document = DOCUMENTS.find((entry) => entry.id === id)
  return document ? appendOfficial(state, document, at, true) : { state, outcome: 'rejected' }
}

export function appendTestDocument(state, document, at) {
  if (document.origin !== 'test') return { state, outcome: 'rejected' }
  return appendOfficial(state, document, at, true)
}

export function newDemo(at = new Date().toISOString()) {
  return INITIAL_IDS.reduce((state, id) => {
    return appendOfficial(state, DOCUMENTS.find((doc) => doc.id === id), at, false).state
  }, emptyState())
}

export function displayCompany(id) {
  return COMPANIES[id]?.name ?? id
}

function identifyCompany(name) {
  const cleaned = normalized(name).normalize('NFKC')
  return Object.keys(COMPANIES).find((id) => {
    const company = COMPANIES[id]
    return [id, company.name, ...company.aliases].some((alias) => alias.normalize('NFKC') === cleaned)
  })
}

export function verifyExtraction(result, text, state, pages = []) {
  return result.trades.map((trade) => {
    const claims = trade.claims.map((claim) => {
      const anchored = verifyQuote(claim.quote, text)
      const page = anchored && pages.find((item) => verifyQuote(claim.quote, item.text))
      return { ...claim, anchored, ...(page ? { page: page.number } : {}) }
    })
    const buyer = identifyCompany(trade.buyer)
    const target = identifyCompany(trade.target)
    const possible = buyer && target && claims.some((claim) => claim.anchored) &&
      getEvents(state).filter((event) => event.trade.buyer === buyer &&
        event.trade.target === target && event.trade.method === trade.method)
    return { ...trade, claims, candidate: possible?.length === 1 ? possible[0].key : null }
  })
}

export function sameMaterial(saved, text, source) {
  return saved.source?.name === source?.name && saved.source?.from === source?.from &&
    normalized(saved.text) === normalized(text)
}

export function addPending(state, item, pages = []) {
  if (state.pending.some((saved) => sameMaterial(saved, item.text, item.source))) return state
  return { ...state, pending: [{ ...item, trades: verifyExtraction(item, item.text, state, pages) }, ...state.pending] }
}
