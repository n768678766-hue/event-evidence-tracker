import { DOCUMENTS, KINDS, LIVE_SAMPLE, METHODS, STAGES } from './data.js'
import { addPending, displayCompany, emptyState, getEvents, importReplay, newDemo, sameMaterial, timelineOrder, tradeKey } from './engine.js'

const storageKey = 'ma-evidence-workspace-v1'
const $ = (id) => document.getElementById(id)
const modal = $('modal')
const stages = { ...STAGES, unknown: '未建档' }
const versionLabels = { current: '当前版本', historical: '历史版本', corrected: '已被更正', conflict: '证据冲突' }
const claimLabels = {
  intent: '意向协议', halt: '停牌安排', agreement: '合并协议', ratio: '拟换股比例',
  cancellation: '取消通知', prerequisite: '前置条件',
}
const timezone = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium',
})
const esc = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])
const dateLabel = (date) => date ? esc(date.value) + (date.label ? ' ' + esc(date.label) : '') : '未注明'
const stamp = (iso) => iso ? timezone.format(new Date(iso)) : '—'
const tag = (text, type = '') => '<span class="tag ' + esc(type) + '">' + esc(text) + '</span>'
const stageTag = (stage) => tag(stages[stage || 'unknown'], stage || '')
const title = (trade) => displayCompany(trade.buyer) + ' · ' + displayCompany(trade.target)
const brief = (doc) => ({
  terminate: '终止重大资产重组',
  cancel: '取消筹划要约收购',
})[doc.id] || doc.title

let state = restore()
let selected = getEvents(state)[0]?.key
let selectedVersion = null
let selectedClaim = null
let toastTimer
let analysisRequest = null
let lastDraft = ''
let draftFile = null
let draftSource = null

function blankWorkspace() {
  return { ...emptyState(), workspaceVersion: 2, demo: false }
}

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(stored?.records) && Array.isArray(stored.pending) && Array.isArray(stored.alerts) && stored.updated) {
      if (stored.workspaceVersion === 2) return stored
      return { ...blankWorkspace(), pending: stored.pending, resetId: stored.resetId }
    }
  } catch {}
  return blankWorkspace()
}

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)) } catch {}
}

function toast(text) {
  clearTimeout(toastTimer)
  $('toast').textContent = text
  $('toast').classList.add('visible')
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 4600)
}

function openModal(heading, html) {
  $('modal-title').textContent = heading
  $('modal-content').innerHTML = html
  if (!modal.open) modal.showModal()
}

function closeModal() {
  if (modal.open) modal.close()
}

function showImport() {
  if (!state.demo) return showAnalysis()
  openModal('导入公告', '<div class="import-row"><div><strong>新公告或材料</strong><small>粘贴公开正文，分析结果进入待核验。</small></div>' +
    '<button class="button primary" data-action="analyze-material">导入新公告或材料</button></div>' +
    '<h3 class="import-heading">预置公告回放</h3>' +
    '<div class="import-list">' + DOCUMENTS.map((doc) => {
      const loaded = state.records.some((record) => record.document.id === doc.id)
      return '<div class="import-row"><div><strong>' + esc(doc.title) + '</strong><small>' +
        esc(doc.publisher) + ' · ' + dateLabel(doc.disclosed) + '</small></div><button class="button ' +
        (loaded ? '' : 'primary') + '" data-import="' + doc.id + '">' + (loaded ? '重复导入' : '导入') + '</button></div>'
    }).join('') + '</div>')
}

function showAlerts() {
  const events = getEvents(state)
  openModal('站内提醒', state.alerts.length ? '<div class="import-list">' +
    state.alerts.toReversed().map((alert) => {
      const event = events.find((item) => item.key === alert.key)
      return '<button class="import-row alert-row" data-event="' + esc(alert.key) + '" data-version="' + esc(alert.id) + '">' +
        '<span><strong>' + esc(title(event.trade)) + '</strong><small>' + esc(stamp(alert.at)) + '（北京时间）</small></span>' +
        '<span class="status-change">' + stageTag(alert.before) + '<span aria-hidden="true">→</span>' + stageTag(alert.after) + '</span></button>'
    }).join('') + '</div>' : '<p class="empty">导入公告后，状态发生变化时会在这里显示提醒。</p>')
}

function handleImport(id) {
  const result = importReplay(state, id)
  state = result.state
  if (result.key) {
    selected = result.key
    selectedVersion = result.outcome === 'history' ? id : null
    selectedClaim = null
  }
  save()
  render()
  closeModal()
  toast({
    duplicate: '这份公告已导入，提醒数量保持不变。',
    updated: id === 'cancel' ? '已建立曙光数创要约收购事件，并记录前置依赖。' : '公告已归并，交易结论和提醒已更新。',
    history: '已补入历史位置，当前结论保持不变。',
    rejected: '证据校验失败，公告未导入。',
  }[result.outcome])
}

function showReset() {
  openModal('重置工作台', '<p class="modal-intro">将清空此浏览器的已导入材料、分析结果、草稿和提醒，回到空白工作台。</p>' +
    '<div class="dialog-actions"><button class="button" data-action="close">返回</button><button class="button primary" data-action="reset">确认重置</button></div>')
}

function resetView() {
  analysisRequest?.abort()
  analysisRequest = null
  lastDraft = ''
  draftFile = null
  draftSource = null
  selected = getEvents(state)[0]?.key
  selectedVersion = null
  selectedClaim = null
  closeModal()
  $('modal-content').replaceChildren()
}

function toggleDemo() {
  const demo = !state.demo
  state = { ...state, ...(demo ? newDemo() : emptyState()), pending: state.pending, demo }
  selected = getEvents(state)[0]?.key
  selectedVersion = null
  selectedClaim = null
  save()
  render()
}

function materialTitle(item) {
  return item.source?.name || item.text.slice(0, 58) + (item.text.length > 58 ? '…' : '')
}

function materialRows() {
  return '<div class="import-list">' + state.pending.map((item) =>
    '<button class="import-row alert-row material-row" data-pending="' + esc(item.id) + '"><span><strong>' +
    esc(materialTitle(item)) + '</strong><small>' + esc(item.source?.format?.toUpperCase() || '粘贴正文') + ' · ' +
    esc(stamp(item.importedAt)) + '</small></span>' + tag('待核验', 'past') + '</button>').join('') + '</div>'
}

function render() {
  const events = getEvents(state)
  const event = events.find((item) => item.key === selected) ?? events[0]
  $('demo').textContent = state.demo ? '退出演示' : '加载演示'
  $('replay-panel').hidden = !state.demo
  $('evidence').hidden = !event
  $('workspace').classList.toggle('no-event', !event)
  $('event-count').textContent = events.length
  $('alert-count').textContent = state.alerts.length
  $('pending-count').textContent = state.pending.length
  $('events').innerHTML = events.map((item) => {
    const active = item === event
    return '<button class="event-link' + (active ? ' active' : '') + '" data-event="' + esc(item.key) +
      '" aria-pressed="' + active + '"><strong>' + esc(title(item.trade)) + '</strong><span class="event-link-meta">' +
      esc(METHODS[item.trade.method]) + ' ' + stageTag(item.stage) + '</span></button>'
  }).join('') || '<p class="sidebar-empty">暂无已核验事件</p>'
  $('quick-imports').innerHTML = state.demo ? DOCUMENTS.slice(2).map((doc) => {
    const imported = state.records.some((record) => record.document.id === doc.id)
    return '<div class="replay-item"><div><strong>' + esc(brief(doc)) + '</strong><small>' +
      dateLabel(doc.disclosed) + '</small></div><button class="button replay-button" data-import="' + doc.id + '">' +
      (imported ? '再导入' : '导入') + '</button></div>'
  }).join('') : ''
  if (!event) {
    $('evidence').replaceChildren()
    $('event-content').innerHTML = '<section class="panel library" aria-label="研究材料"><h2>研究材料</h2>' +
      (state.pending.length ? materialRows() :
        '<div class="library-empty"><h3>从一份公告开始</h3><p>选择 PDF、DOCX、TXT，或粘贴正文。分析后可在这里查看交易信息和原文引句。</p>' +
        '<button class="button primary" data-action="analyze-material">导入新公告或材料</button></div>') + '</section>'
    return
  }
  const viewed = event.versions.find((item) => item.document.id === selectedVersion) ?? event.current
  const doc = viewed.document
  const current = viewed === event.current
  const displayStage = current ? event.stage : doc.stage
  const prior = event.versions[viewed.number - 2]
  const relation = doc.relation
  const relationClaim = doc.claims.find((claim) => claim.id === relation?.evidence)
  const linkedEvent = relation && events.find((item) => item.key === tradeKey(relation.trade))
  const involved = [event.trade.buyer, event.trade.target].map((ticker, i) =>
    '<div class="company"><span>' + (i ? '交易标的' : '交易主体') + '</span><strong>' +
    esc(displayCompany(ticker)) + ' <small>' + esc(ticker) + '</small></strong></div>').join('')
  const previous = prior ? '<div class="status-change"><span class="field-caption">本版变化</span>' +
    stageTag(prior.document.stage) + '<span aria-hidden="true">→</span>' + stageTag(displayStage) + '</div>' : ''
  $('event-content').innerHTML = '<article class="panel summary">' +
    '<div class="summary-top"><span class="eyebrow">' + esc(METHODS[event.trade.method]) +
    '</span>' + tag(current ? '当前结论' : '历史快照', current ? 'replay' : 'past') + '</div>' +
    '<h2>' + esc(title(event.trade)) + '</h2><div class="companies">' + involved + '</div>' +
    '<div class="conclusion"><button class="headline" data-claim="' + esc(doc.stageEvidence) + '"><span>' +
    esc(stages[displayStage]) + '</span><span class="headline-note">核对依据</span></button>' +
    previous + '<p>' + esc(viewed.explanation) + '</p></div>' +
    (relationClaim ? '<div class="dependency"><span class="dependency-label">前置依赖</span><div>' +
      (linkedEvent ? '<button class="inline-link" data-event="' + esc(linkedEvent.key) + '">' +
        esc(title(relation.trade)) + '</button>' : esc(title(relation.trade))) + '<span class="dependency-method"> · ' +
      esc(METHODS[relation.trade.method]) + '</span><button class="inline-link evidence-link" data-claim="' +
      esc(relationClaim.id) + '">核对依赖原句</button></div></div>' : '') + '</article>' +
    '<section class="panel timeline"><div class="timeline-head"><h2>证据时间线</h2><span>按事件发生日 › 最近优先</span></div>' +
    '<ol>' + event.versions.toSorted(timelineOrder).reverse().map((version) => {
      const item = version.document
      return '<li class="' + (viewed === version ? 'chosen' : '') + '"><button class="version" data-version="' +
        esc(item.id) + '" aria-pressed="' + (viewed === version) + '">' +
        '<span class="version-date"><strong>' + dateLabel(item.occurred) + '</strong><small>披露 <time>' + dateLabel(item.disclosed) + '</time></small></span>' +
        '<span class="version-body"><strong>' + esc(item.headline) + '</strong><small>' + esc(item.publisher) +
        ' · 第 ' + version.number + ' 版</small></span><span class="version-status">' + stageTag(item.stage) +
        '<small>' + esc(versionLabels[version.result]) + '</small></span></button></li>'
    }).join('') + '</ol></section>'
  renderEvidence(event, viewed)
}

function renderEvidence(event, version) {
  const doc = version.document
  const claim = doc.claims.find((item) => item.id === selectedClaim) ?? doc.claims.find((item) => item.id === doc.stageEvidence)
  const pageLabel = 'PDF 第 ' + claim.page + ' 页' + (claim.printed && claim.printed !== claim.page ? ' · 文内第 ' + claim.printed + ' 页' : '')
  $('evidence').innerHTML = '<div class="evidence-head"><h2 id="evidence-heading">证据详情</h2>' + tag('公告回放', 'replay') + '</div>' +
    '<div class="evidence-main"><div class="source-label">' + esc(doc.publisher) + ' · ' + esc(doc.number) +
    '</div><h3>' + esc(doc.title) + '</h3><div class="claim-tabs" aria-label="公告说法">' +
    doc.claims.map((item) => '<button data-claim="' + esc(item.id) + '" aria-pressed="' + (item.id === claim.id) + '">' +
      esc(claimLabels[item.id] || KINDS[item.kind]) + '</button>').join('') + '</div>' +
    '<div class="claim-head">' + (claimLabels[claim.id] ? tag(KINDS[claim.kind], 'past') + ' ' : '') +
    '<strong>' + esc(claim.summary) + '</strong></div>' +
    '<blockquote>' + esc(claim.quote) + '</blockquote>' +
    '<div class="page-line"><span>' + esc(pageLabel) + '</span><a class="inline-link" target="_blank" rel="noopener noreferrer" href="' +
    esc(doc.url) + '#page=' + claim.page + '">打开原文</a></div>' +
    '<div class="verified"><span aria-hidden="true">✓</span> 引句已与留存的原文片段匹配</div>' +
    '<dl class="dates"><div><dt>事件发生</dt><dd>' + dateLabel(claim.occurred ?? doc.occurred) +
    '</dd></div><div><dt>来源披露</dt><dd>' + dateLabel(doc.disclosed) +
    '</dd></div><div><dt>导入时间</dt><dd>' + esc(stamp(version.importedAt)) +
    '</dd></div><div><dt>当前结论更新</dt><dd>' + esc(stamp(state.updated[event.key])) +
    '</dd></div></dl><p class="time-note">发生与披露沿用来源精度。导入与更新为北京时间。</p></div>'
}

function sourceRange(source) {
  if (source.format !== 'pdf') return '片段 ' + source.from + ' / ' + source.total
  const range = source.from === source.to ? source.from : source.from + '–' + source.to
  return '第 ' + range + ' 页，共 ' + source.total + ' 页' + (source.partial ? '，末页仅提取部分正文' : '')
}

async function showAnalysis() {
  if (document.documentElement.dataset.mode === 'replay') {
    openModal('关于实时分析', '<p class="modal-intro">当前是公告回放镜像。请前往完整演示使用 DeepSeek 实时分析。</p>' +
      '<div class="dialog-actions"><a class="button primary" href="https://event-evidence-tracker-9a3374.netlify.app/">打开完整演示</a></div>')
    return
  }
  openModal('导入新公告或材料', '<p class="modal-intro">在浏览器中读取文件。点击运行后，预览中的正文会发送给 DeepSeek，结果进入待核验。</p>' +
    '<div class="file-panel"><label for="material-file">选择公开公告或研究材料</label>' +
    '<input id="material-file" type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain">' +
    '<p class="file-hint">PDF、DOCX、UTF-8 TXT，单份最多 20 MB。</p>' +
    '<p id="file-status" role="status"></p><div class="file-range" id="file-range" hidden><label for="material-start" id="material-start-label">起始页</label>' +
    '<input id="material-start" type="number" min="1" step="1" value="1"><button class="button" id="read-range" type="button">读取片段</button></div></div>' +
    '<div class="analysis-tools"><span class="tag past" id="model-status">正在检查模型</span><button class="text-button" data-action="sample">填入虚构测试材料</button></div>' +
    '<form id="analysis-form"><label for="input-text">材料正文（可编辑，最多 6000 字符）</label><textarea id="input-text" minlength="8" maxlength="6000" required placeholder="选择文件预览，或直接粘贴正文…">' +
    esc(lastDraft) + '</textarea><div class="dialog-actions"><span id="analysis-error" role="alert"></span><button class="button primary" type="submit">运行实时分析</button></div></form>')
  const input = $('input-text')
  input.addEventListener('input', () => { lastDraft = input.value })
  const modelStatus = $('model-status')
  const fileInput = $('material-file')
  const fileStatus = $('file-status')
  const fileRange = $('file-range')
  const start = $('material-start')
  const startLabel = $('material-start-label')
  const readButton = $('read-range')
  const submit = $('analysis-form').querySelector('[type=submit]')
  let reading = 0

  function displaySource() {
    fileStatus.textContent = draftSource ? draftSource.name + ' · ' + sourceRange(draftSource) : ''
    fileRange.hidden = !draftFile || !draftSource || draftSource.total <= 1
    if (draftSource) {
      start.value = draftSource.from
      start.max = draftSource.total
      startLabel.textContent = draftSource.format === 'pdf' ? '起始页' : '片段号'
    }
  }

  async function loadFile(file, from) {
    const id = ++reading
    const current = () => reading === id && fileInput.isConnected && modal.open
    fileStatus.classList.remove('error')
    fileStatus.textContent = '正在读取文件…'
    submit.disabled = true
    readButton.disabled = true
    try {
      const { readMaterial } = await import('./material.js')
      const source = await readMaterial(file, from)
      if (!current()) return
      draftFile = file
      draftSource = source
      lastDraft = source.text
      input.value = lastDraft
      displaySource()
      if (!lastDraft) {
        fileStatus.textContent += '。这部分没有可提取的文字。扫描件请先 OCR，或粘贴正文。'
        fileStatus.classList.add('error')
      }
    } catch (error) {
      if (!current()) return
      displaySource()
      fileStatus.textContent = error.message + (draftSource ? '。仍保留先前的预览。' : '')
      fileStatus.classList.add('error')
    } finally {
      if (current()) {
        submit.disabled = false
        readButton.disabled = false
      }
    }
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0]
    if (file) void loadFile(file, 1)
  })
  readButton.addEventListener('click', () => {
    if (draftFile && start.reportValidity()) void loadFile(draftFile, start.valueAsNumber)
  })
  $('modal-content').querySelector('[data-action="sample"]').addEventListener('click', () => {
    reading++
    draftFile = null
    draftSource = null
    fileInput.value = ''
    fileStatus.classList.remove('error')
    submit.disabled = false
    readButton.disabled = false
    displaySource()
    lastDraft = LIVE_SAMPLE
    input.value = lastDraft
    input.focus()
  })
  displaySource()
  try {
    const response = await fetch('/api/model')
    const config = await response.json()
    modelStatus.textContent = config.configured ? '实时模型 · ' + config.model : '实时模型未配置'
  } catch {
    modelStatus.textContent = '模型状态无法读取'
  }
}

async function submitAnalysis(event) {
  event.preventDefault()
  if (analysisRequest) return
  const text = $('input-text').value.trim()
  const error = $('analysis-error')
  const button = event.target.querySelector('[type=submit]')
  const pages = draftSource?.pages ?? []
  const source = draftSource && {
    name: draftSource.name, format: draftSource.format, from: draftSource.from,
    to: draftSource.to, total: draftSource.total, partial: draftSource.partial,
  }
  lastDraft = text
  const existing = state.pending.find((item) => sameMaterial(item, text, source))
  if (existing) {
    showPending(existing.id)
    toast('这段材料已在待核验清单中。')
    return
  }
  const request = new AbortController()
  const resetAtSubmit = restore().resetId
  analysisRequest = request
  error.textContent = ''
  button.disabled = true
  button.textContent = '分析中…'
  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: request.signal,
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '实时分析失败。')
    if (analysisRequest !== request || restore().resetId !== resetAtSubmit) return
    const item = { ...result, id: crypto.randomUUID(), text, source, importedAt: new Date().toISOString(), synthetic: text.startsWith('【虚构测试材料】') }
    state = addPending(state, item, pages)
    save()
    render()
    if (modal.open && $('analysis-form') === event.target) showPending(item.id)
    toast('实时提取已保存至待核验材料。')
  } catch (reason) {
    if (analysisRequest === request) error.textContent = reason.message || '请求失败，请重试。'
  } finally {
    if (analysisRequest === request) analysisRequest = null
    button.disabled = false
    button.textContent = '运行实时分析'
  }
}

function showPending(id) {
  const opened = state.pending.find((item) => item.id === id)
  if (!opened) {
    openModal('待核验材料', state.pending.length ? materialRows() : '<p class="empty">导入并分析的材料会留在这里，等待核验出处。</p>')
    return
  }
  const trades = opened.trades.map((trade) => {
    const candidate = trade.candidate && getEvents(state).find((item) => item.key === trade.candidate)
    return '<section class="model-trade"><h3>' + esc(trade.buyer || '主体未提及') + ' · ' +
      esc(trade.target || '标的未提及') + '</h3><p>' + esc(METHODS[trade.method] || '方式未提及') + ' · 发生 ' +
      dateLabel(trade.occurred) + ' · 披露 ' + dateLabel(trade.disclosed) + '</p>' +
      (candidate ? '<p>候选关联事件：' + esc(title(candidate.trade)) + '</p>' : '') +
      trade.claims.map((claim) => '<div class="model-claim">' + tag(KINDS[claim.kind], 'past') + ' ' +
        tag(claim.anchored ? '与提交正文匹配' : '引句未匹配', claim.anchored ? 'replay' : 'terminated') +
        (claim.page ? ' ' + tag('PDF 第 ' + claim.page + ' 页', 'past') : '') +
        '<strong>' + esc(claim.summary) + '</strong><blockquote>' + esc(claim.quote) + '</blockquote></div>').join('') + '</section>'
  }).join('')
  openModal('待核验材料', '<div class="analysis-tools"><div>' + tag('实时模型 · ' + opened.model, 'replay') + ' ' +
    tag('待核验', 'past') + (opened.synthetic ? ' ' + tag('虚构测试材料', 'past') : '') +
    '</div><button class="text-button" data-action="pending-list">返回清单</button></div>' +
    (opened.source ? '<p class="material-source"><strong>' + esc(opened.source.name) + '</strong><br>' + esc(sourceRange(opened.source)) + '</p>' : '') +
    '<p class="modal-intro">引句与提交的正文比较。材料出处和正式结论仍待核验，分析结果保存在此浏览器。</p>' +
    (trades || '<p class="empty">模型未抽取到可识别的并购交易。</p>') +
    '<details><summary>查看送审正文</summary><p class="pasted-text">' + esc(opened.text) + '</p></details>')
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  const data = button.dataset
  if (data.import) return handleImport(data.import)
  if (data.event || data.version) {
    if (data.event) selected = data.event
    selectedVersion = data.version || null
    selectedClaim = null
    closeModal()
    render()
    const newSelection = Array.from(document.querySelectorAll(data.version ? '.version' : '.event-link'))
      .find((item) => data.version ? item.dataset.version === data.version : item.dataset.event === data.event)
    newSelection?.focus({ preventScroll: true })
    return
  }
  if (data.claim) {
    selectedClaim = data.claim
    render()
    $('evidence').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
    if (matchMedia('(max-width: 1050px)').matches) $('evidence').scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  if (data.pending) showPending(data.pending)
  if (data.action === 'pending-list') showPending()
  if (data.action === 'analyze-material') void showAnalysis()
  if (data.action === 'close') closeModal()
  if (data.action === 'reset') {
    state = { ...blankWorkspace(), resetId: crypto.randomUUID() }
    resetView()
    save()
    render()
    toast('已恢复空白工作台。')
  }
})
document.addEventListener('submit', (event) => {
  if (event.target.id === 'analysis-form') void submitAnalysis(event)
})
$('import').addEventListener('click', showImport)
$('demo').addEventListener('click', toggleDemo)
$('alerts').addEventListener('click', showAlerts)
$('paste').addEventListener('click', showAnalysis)
$('pending').addEventListener('click', () => showPending())
$('reset').addEventListener('click', showReset)
$('close').addEventListener('click', closeModal)
modal.addEventListener('click', (event) => { if (event.target === modal) closeModal() })
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey) return
  const lastReset = state.resetId
  state = restore()
  if (state.resetId !== lastReset) {
    resetView()
    toast('已恢复空白工作台。')
  }
  render()
})
save()
render()
