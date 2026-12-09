import { DOCUMENTS, KINDS, LIVE_SAMPLE, METHODS, STAGES } from './data.js'
import { addPending, displayCompany, emptyState, getEvents, importReplay, newDemo, normalized, reviewMaterial, reviewableClaim, reviewSourceUrl, sameMaterial, timelineOrder, tradeKey, verifyQuote } from './engine.js'

const storageKey = 'ma-evidence-workspace-v1'
const maxBatchFiles = 6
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
let selected = workspaceEvents()[0]?.key
let selectedVersion = null
let selectedClaim = null
let toastTimer
let analysisRequest = null
let runningBatch = null
const blankDraft = () => ({ file: null, source: null, text: '', readError: '' })
let drafts = [blankDraft()]
let activeDraft = 0

function blankWorkspace() {
  return { ...emptyState(), workspaceVersion: 2, demo: false, batches: [] }
}

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey))
    if (Array.isArray(stored?.records) && Array.isArray(stored.pending) && Array.isArray(stored.alerts) && stored.updated) {
      if (stored.workspaceVersion === 2) return { ...stored, batches: Array.isArray(stored.batches) ? stored.batches : [] }
      return { ...blankWorkspace(), pending: stored.pending, resetId: stored.resetId }
    }
  } catch {}
  return blankWorkspace()
}

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); return true } catch { return false }
}

function toast(text) {
  clearTimeout(toastTimer)
  $('toast').textContent = text
  $('toast').classList.add('visible')
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 4600)
}

function openModal(heading, html, tools = '') {
  $('modal-title').textContent = heading
  $('modal-tools').innerHTML = tools
  delete $('modal-content').dataset.batch
  $('modal-content').innerHTML = html
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}

function closeModal() {
  if (modal.open) modal.close()
}

function showImport() {
  if (!state.demo) return showAnalysis()
  openModal('导入公告', '<div class="import-row"><div><strong>新公告或材料</strong><small>选择一个或多个文件，也可以粘贴公开正文。</small></div>' +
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
  const events = workspaceEvents()
  const alerts = state.alerts.filter((alert) => events.some((event) => event.key === alert.key))
  openModal('站内提醒', alerts.length ? '<div class="import-list">' +
    alerts.toReversed().map((alert) => {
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
  runningBatch = null
  drafts = [blankDraft()]
  activeDraft = 0
  selected = workspaceEvents()[0]?.key
  selectedVersion = null
  selectedClaim = null
  closeModal()
  $('modal-tools').replaceChildren()
  $('modal-content').replaceChildren()
}

function workspaceEvents(demo = state.demo) {
  const origin = demo ? 'replay' : 'reviewed'
  return getEvents({ records: state.records.filter((record) => record.document.origin === origin) })
}

function toggleDemo() {
  const demo = !state.demo
  if (demo && !workspaceEvents(true).length) {
    const samples = newDemo()
    state = { ...state, records: [...state.records, ...samples.records], updated: { ...state.updated, ...samples.updated } }
  }
  state = { ...state, demo }
  selected = workspaceEvents()[0]?.key
  selectedVersion = null
  selectedClaim = null
  save()
  render()
}

function materialTitle(item) {
  return item.source?.name || item.text.slice(0, 58) + (item.text.length > 58 ? '…' : '')
}

function materialRows() {
  const batched = new Set(state.batches.flatMap((batch) => batch.files.map((file) => file.materialId)))
  return '<div class="import-list">' + state.pending.filter((item) => !batched.has(item.id)).map((item) =>
    '<button class="import-row alert-row material-row" data-pending="' + esc(item.id) + '"><span><strong>' +
    esc(materialTitle(item)) + '</strong><small>' + esc(item.source?.format?.toUpperCase() || '粘贴正文') + ' · ' +
    esc(stamp(item.importedAt)) + '</small></span>' + reviewTag(item) + '</button>').join('') + '</div>'
}

function reviewTag(item) {
  return item.review ? tag('已核验', 'replay') : tag('待核验', 'past')
}

function batchMaterialKey(ids) {
  return ids.every(Boolean) ? ids.toSorted().join('/') : null
}

function batchRows() {
  const collected = new Set()
  const batches = state.batches.filter((batch) => {
    const key = batchMaterialKey(batch.files.map((file) => file.materialId))
    if (!key) return true
    if (collected.has(key)) return false
    collected.add(key)
    return true
  })
  return batches.length ? '<h3 class="import-heading">批量分析记录</h3><div class="import-list batch-history">' + batches.map((batch) =>
    '<button class="import-row alert-row batch-row" data-batch="' + esc(batch.id) + '"><span><strong>' +
    batch.files.length + ' 份材料</strong><small>' + esc(stamp(batch.at)) + '</small></span>' +
    tag(batchStatus(batch), 'past') + '</button>').join('') + '</div>' : ''
}

function render() {
  const events = workspaceEvents()
  const event = events.find((item) => item.key === selected) ?? events[0]
  $('demo').textContent = state.demo ? '退出演示' : '加载演示'
  $('replay-panel').hidden = !state.demo
  $('evidence').hidden = !event
  $('workspace').classList.toggle('no-event', !event)
  $('event-count').textContent = events.length
  $('alert-count').textContent = state.alerts.filter((alert) => events.some((event) => event.key === alert.key)).length
  $('pending-count').textContent = state.pending.filter((item) => !item.review).length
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
      (state.pending.length || state.batches.length ? batchRows() + materialRows() :
        '<div class="library-empty"><h3>从一份公告开始</h3><p>可一次选择多个 PDF、DOCX 或 TXT。分析后可在这里对照交易信息和原文引句。</p>' +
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
    esc(displayCompany(ticker)) + (displayCompany(ticker) !== ticker ? ' <small>' + esc(ticker) + '</small>' : '') + '</strong></div>').join('')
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
  const pageLabel = claim.page ? 'PDF 第 ' + claim.page + ' 页' + (claim.printed && claim.printed !== claim.page ? ' · 文内第 ' + claim.printed + ' 页' : '') : '正文引句'
  const original = doc.url
    ? '<a class="inline-link" target="_blank" rel="noopener noreferrer" href="' + esc(doc.url) +
      (claim.page ? '#page=' + claim.page : '') + '">打开原文</a>'
    : '<button class="inline-link" type="button" data-pending="' + esc(doc.materialId) + '" data-preview="text">查看导入正文</button>'
  $('evidence').innerHTML = '<div class="evidence-head"><h2 id="evidence-heading">证据详情</h2>' + tag(doc.reviewedAt ? '人工核验' : '公告回放', 'replay') + '</div>' +
    '<div class="evidence-main"><div class="source-label">' + esc(doc.publisher) + (doc.number ? ' · ' + esc(doc.number) : '') +
    '</div><h3>' + esc(doc.title) + '</h3><div class="claim-tabs" aria-label="公告说法">' +
    doc.claims.map((item) => '<button data-claim="' + esc(item.id) + '" aria-pressed="' + (item.id === claim.id) + '">' +
      esc(claimLabels[item.id] || KINDS[item.kind]) + '</button>').join('') + '</div>' +
    '<div class="claim-head">' + (claimLabels[claim.id] ? tag(KINDS[claim.kind], 'past') + ' ' : '') +
    '<strong>' + esc(claim.summary) + '</strong></div>' +
    '<blockquote>' + esc(claim.quote) + '</blockquote>' +
    '<div class="page-line"><span>' + esc(pageLabel) + '</span>' + original + '</div>' +
    '<div class="verified"><span aria-hidden="true">✓</span> 引句已与留存的原文片段匹配</div>' +
    '<dl class="dates"><div><dt>事件发生</dt><dd>' + dateLabel(claim.occurred ?? doc.occurred) +
    '</dd></div><div><dt>来源披露</dt><dd>' + dateLabel(doc.disclosed) +
    '</dd></div><div><dt>导入时间</dt><dd>' + esc(stamp(version.importedAt)) +
    '</dd></div>' + (doc.reviewedAt ? '<div><dt>人工核验</dt><dd>' + esc(stamp(doc.reviewedAt)) + '</dd></div>' : '') +
    '<div><dt>当前结论更新</dt><dd>' + esc(stamp(state.updated[event.key])) +
    '</dd></div></dl><p class="time-note">发生与披露沿用来源精度。导入与更新为北京时间。</p></div>'
}

function sourceRange(source) {
  if (source.format !== 'pdf') return '片段 ' + source.from + ' / ' + source.total
  const range = source.from === source.to ? source.from : source.from + '–' + source.to
  return '第 ' + range + ' 页，共 ' + source.total + ' 页' + (source.partial ? '，末页仅提取部分正文' : '')
}

async function readDraft(file, from) {
  const { readMaterial } = await import('./material.js')
  const source = await readMaterial(file, from)
  return {
    file, source, text: source.text,
    readError: source.text ? '' : '这部分没有可提取的文字。扫描件请先 OCR，或粘贴正文。',
  }
}

function usable(draft) {
  return !draft.readError && draft.text.trim().length >= 8 && draft.text.length <= 6000
}

function existingDraft(draft) {
  return state.pending.find((item) => sameMaterial(item, draft.text.trim(), draft.source))
}

async function showAnalysis() {
  if (document.documentElement.dataset.mode === 'replay') {
    openModal('关于实时分析', '<p class="modal-intro">当前是公告回放镜像。请前往完整演示使用 DeepSeek 实时分析。</p>' +
      '<div class="dialog-actions"><a class="button primary" href="https://event-evidence-tracker-9a3374.netlify.app/">打开完整演示</a></div>')
    return
  }
  if (runningBatch) return showBatch(runningBatch)
  openModal('导入新公告或材料', '<p class="modal-intro">运行分析时，DeepSeek 会逐份提取证据并给出阶段初审。结果保存后可进行人工复核。</p>' +
    '<div class="file-panel"><label for="material-file">选择公开公告或研究材料</label>' +
    '<input id="material-file" type="file" multiple accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain">' +
    '<p class="file-hint">PDF、DOCX、UTF-8 TXT，单份最多 20 MB，一次最多 ' + maxBatchFiles + ' 份。</p>' +
    '<div id="batch-picker" hidden></div><p id="file-status" role="status"></p>' +
    '<div class="file-range" id="file-range" hidden><label for="material-start" id="material-start-label">起始页</label>' +
    '<input id="material-start" type="number" min="1" step="1" value="1"><button class="button" id="read-range" type="button">读取片段</button></div></div>' +
    '<div class="analysis-tools"><span class="tag past" id="model-status">正在检查模型</span><button class="text-button" id="fill-sample">填入虚构测试材料</button></div>' +
    '<form id="analysis-form"><label for="input-text">材料正文（可编辑，最多 6000 字符）</label><textarea id="input-text" minlength="8" maxlength="6000" required placeholder="选择文件预览，或直接粘贴正文…"></textarea>' +
    '<div class="dialog-actions"><span id="analysis-error" role="alert"></span><button class="button primary" type="submit">运行实时分析</button></div></form>')
  const input = $('input-text')
  const fileInput = $('material-file')
  const modelStatus = $('model-status')
  const picker = $('batch-picker')
  const fileStatus = $('file-status')
  const range = $('file-range')
  const start = $('material-start')
  const startLabel = $('material-start-label')
  const readButton = $('read-range')
  const sample = $('fill-sample')
  const submit = $('analysis-form').querySelector('[type=submit]')
  let reading = false

  function showMessage(message, error = false) {
    fileStatus.textContent = message
    fileStatus.classList.toggle('error', error)
  }

  function displayQueue() {
    const batch = drafts.length > 1
    const ready = drafts.filter(usable).length
    picker.hidden = !batch
    picker.innerHTML = batch ? '<p class="file-hint">已选 ' + drafts.length + ' 份，' + ready + ' 份可分析。点击文件名切换预览。</p>' +
      '<div class="batch-picks">' + drafts.map((draft, index) =>
        '<button class="batch-pick" type="button" data-draft="' + index + '" aria-pressed="' + (index === activeDraft) + '"' + (reading ? ' disabled' : '') + '>' +
        '<strong>' + esc(draft.file.name) + '</strong>' + tag(draft.readError === null ? '等待读取' : usable(draft) ? '可分析' : '需检查', 'past') + '</button>').join('') + '</div>' : ''
    fileInput.disabled = reading
    input.disabled = reading
    input.required = !batch
    input.form.noValidate = batch
    readButton.disabled = reading
    sample.disabled = reading
    submit.disabled = reading || (batch && !ready) || !!analysisRequest
    submit.textContent = batch ? '运行批量分析' : '运行实时分析'
  }

  function displayDraft() {
    const draft = drafts[activeDraft]
    const source = draft.source
    input.value = draft.text
    showMessage(draft.readError || (source ? source.name + ' · ' + sourceRange(source) : ''), !!draft.readError)
    range.hidden = !source || source.total <= 1
    if (source) {
      start.value = source.from
      start.max = source.total
      startLabel.textContent = source.format === 'pdf' ? '起始页' : '片段号'
    }
    displayQueue()
  }

  const attached = () => fileInput.isConnected && modal.open
  async function loadFile(file, from, index = activeDraft) {
    reading = true
    showMessage('正在读取文件…')
    displayQueue()
    try {
      const draft = await readDraft(file, from)
      if (!attached()) return
      drafts[index] = draft
      displayDraft()
    } catch (error) {
      if (attached()) showMessage(error.message + (drafts[index].source ? '。仍保留先前的预览。' : ''), true)
    } finally {
      reading = false
      if (attached()) displayQueue()
    }
  }

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files)
    if (!files.length) return
    if (files.length > maxBatchFiles) {
      fileInput.value = ''
      showMessage('单次最多选择 ' + maxBatchFiles + ' 份材料，请分批导入。', true)
      return
    }
    if (files.length === 1) {
      if (drafts.length > 1) { drafts = [blankDraft()]; activeDraft = 0; displayDraft() }
      await loadFile(files[0], 1)
      return
    }
    drafts = files.map((file) => ({ ...blankDraft(), file, readError: null }))
    activeDraft = 0
    reading = true
    displayDraft()
    for (const [index, file] of files.entries()) {
      let draft
      try { draft = await readDraft(file, 1) }
      catch (error) { draft = { ...blankDraft(), file, readError: error.message } }
      if (!attached()) return
      drafts[index] = draft
      displayDraft()
    }
    reading = false
    displayDraft()
  })
  picker.addEventListener('click', (event) => {
    const row = event.target.closest('[data-draft]')
    if (!row) return
    activeDraft = Number(row.dataset.draft)
    displayDraft()
    input.focus()
  })
  input.addEventListener('input', () => {
    drafts[activeDraft].text = input.value
    if (drafts.length > 1) displayQueue()
  })
  readButton.addEventListener('click', () => {
    const file = drafts[activeDraft].file
    if (file && start.reportValidity()) void loadFile(file, start.valueAsNumber)
  })
  sample.addEventListener('click', () => {
    drafts = [{ ...blankDraft(), text: LIVE_SAMPLE }]
    activeDraft = 0
    fileInput.value = ''
    displayDraft()
    input.focus()
  })
  displayDraft()
  try {
    const response = await fetch('/api/model')
    const config = await response.json()
    modelStatus.textContent = config.configured ? '实时模型 · ' + config.model : '实时模型未配置'
  } catch {
    modelStatus.textContent = '模型状态无法读取'
  }
}

function activeAnalysis(request, resetAtSubmit) {
  return analysisRequest === request && restore().resetId === resetAtSubmit
}

async function analyzeDraft(draft, request, resetAtSubmit) {
  const text = draft.text.trim()
  const parsed = draft.source
  const source = parsed && {
    name: parsed.name, format: parsed.format, from: parsed.from,
    to: parsed.to, total: parsed.total, partial: parsed.partial,
  }
  const findMaterial = () => state.pending.find((item) => sameMaterial(item, text, source))
  const existing = findMaterial()
  if (existing) return { id: existing.id, status: 'existing' }
  const response = await fetch('/api/analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }), signal: request.signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '实时分析失败。')
  if (!activeAnalysis(request, resetAtSubmit)) return null
  const concurrent = findMaterial()
  if (concurrent) return { id: concurrent.id, status: 'existing' }
  const item = {
    ...result, id: crypto.randomUUID(), text, source, importedAt: new Date().toISOString(),
    synthetic: text.startsWith('【虚构测试材料】'),
  }
  state = addPending(state, item, parsed?.pages)
  return { id: item.id, status: 'done' }
}

async function submitAnalysis(event) {
  event.preventDefault()
  if (analysisRequest) return
  if (drafts.length > 1) return submitBatch(drafts.map((draft) => ({ ...draft })))
  const draft = drafts[0]
  const error = $('analysis-error')
  if (!usable(draft) && !draft.text.trim()) { error.textContent = '请输入至少 8 字的材料正文。'; return }
  const button = event.target.querySelector('[type=submit]')
  const request = new AbortController()
  const resetAtSubmit = restore().resetId
  analysisRequest = request
  error.textContent = ''
  button.disabled = true
  button.textContent = '分析中…'
  try {
    const result = await analyzeDraft(draft, request, resetAtSubmit)
    if (!result || !activeAnalysis(request, resetAtSubmit)) return
    save()
    render()
    if (modal.open && $('analysis-form') === event.target) showPending(result.id)
    toast(result.status === 'existing' ? '这段材料已在待核验清单中。' : '实时分析结果已保存，可查看证据和阶段初审。')
  } catch (reason) {
    if (activeAnalysis(request, resetAtSubmit)) error.textContent = reason.message || '请求失败，请重试。'
  } finally {
    if (analysisRequest === request) analysisRequest = null
    button.disabled = false
    button.textContent = '运行实时分析'
  }
}
const batchFileLabels = {
  waiting: '待分析', analyzing: '分析中', done: '已分析', existing: '沿用已有结果',
  skipped: '未分析', failed: '分析失败',
}

function batchStatus(batch) {
  if (runningBatch === batch.id) return '分析中'
  return batch.files.every((file) => file.materialId) ? '已完成' : '有文件待处理'
}

function saveBatch(batch) {
  state = { ...state, batches: [batch, ...state.batches.filter((item) => item.id !== batch.id)] }
  save()
  render()
  if (modal.open && $('modal-content').dataset.batch === batch.id) showBatch(batch.id)
}

async function submitBatch(entries) {
  const previousKey = batchMaterialKey(entries.map((draft) => usable(draft) && existingDraft(draft)?.id))
  const previous = previousKey && state.batches.find((batch) => batchMaterialKey(batch.files.map((file) => file.materialId)) === previousKey)
  if (previous) {
    showBatch(previous.id)
    toast('已打开同一批次的分析记录。')
    return
  }
  const request = new AbortController()
  const resetAtSubmit = restore().resetId
  analysisRequest = request
  const id = crypto.randomUUID()
  runningBatch = id
  let batch = {
    id, at: new Date().toISOString(),
    files: entries.map(({ file }) => ({ name: file.name, status: 'waiting' })),
  }
  const update = (index, fields) => {
    batch = { ...batch, files: batch.files.with(index, { ...batch.files[index], ...fields }) }
    saveBatch(batch)
  }
  saveBatch(batch)
  showBatch(id)
  try {
    for (const [index, draft] of entries.entries()) {
      if (!activeAnalysis(request, resetAtSubmit)) return
      if (!usable(draft)) {
        update(index, { status: 'skipped', message: draft.readError || '正文需为 8–6000 字符。' })
        continue
      }
      update(index, { status: 'analyzing' })
      try {
        const result = await analyzeDraft(draft, request, resetAtSubmit)
        if (!result || !activeAnalysis(request, resetAtSubmit)) return
        update(index, { status: result.status, materialId: result.id })
      } catch (error) {
        if (!activeAnalysis(request, resetAtSubmit)) return
        update(index, { status: 'failed', message: error.message || '请求失败，请重试。' })
      }
    }
  } finally {
    if (analysisRequest === request) {
      const active = activeAnalysis(request, resetAtSubmit)
      analysisRequest = null
      runningBatch = null
      if (active) saveBatch(batch)
    }
  }
}

function showBatch(id) {
  const batch = state.batches.find((item) => item.id === id)
  if (!batch) return
  const running = runningBatch === id
  const files = batch.files.map((file) => ({ ...file, item: state.pending.find((item) => item.id === file.materialId) }))
  const ready = files.filter((file) => file.item).length
  const reviewed = files.filter((file) => file.item?.review).length
  const handled = files.filter((file) => !['waiting', 'analyzing'].includes(file.status)).length
  files.sort((a, b) => {
    const date = (file) => file.item?.trades.find((trade) => trade.disclosed)?.disclosed.value ?? '9999'
    return date(a).localeCompare(date(b))
  })
  openModal('批量分析结果', '<div class="batch-summary" role="status" id="batch-status"><strong>' +
    esc(batchStatus(batch)) + '</strong><span>已取得结果 ' + ready + ' / ' + files.length + ' 份 · 已核验 ' + reviewed + ' 份' +
    (running ? '，已处理 ' + handled + ' 份' : '') + '</span></div>' +
    '<p class="modal-intro">按披露日期查看每份材料的阶段初审和提取结果。点「查看证据」可核对原句和页码。</p>' +
    '<div class="import-list batch-results">' + files.map((file) => {
      const status = !running && ['waiting', 'analyzing'].includes(file.status) ? '未完成' : batchFileLabels[file.status]
      const trades = file.item?.trades.map((trade, index) => {
        const suggestion = savedScreening(file.item, index)
        return '<div class="batch-trade"><strong>' +
        esc(trade.buyer || '主体未提及') + ' · ' + esc(trade.target || '标的未提及') + '</strong><p>发生 ' +
        dateLabel(trade.occurred) + ' · 披露 ' + dateLabel(trade.disclosed) + '</p>' +
        '<p class="batch-screen">AI 初审 · ' + stageReviewLabel(suggestion) + '</p>' +
        trade.claims.map((claim) => '<p class="batch-claim">' + tag(KINDS[claim.kind], 'past') + ' ' +
          esc(claim.summary) + (claim.page ? '（PDF 第 ' + claim.page + ' 页）' : '') +
          (claim.anchored ? '' : '（引句未匹配）') + '</p>').join('') + '</div>'
      }).join('')
      return '<section class="batch-result" data-batch-file><div class="batch-result-head"><h3>' + esc(file.name) + '</h3>' +
        '<div class="batch-tags">' + tag(status, file.item ? 'replay' : 'past') + (file.item ? reviewTag(file.item) : '') + '</div></div>' +
        (file.message ? '<p class="error">' + esc(file.message) + '</p>' : '') +
        (file.item ? (trades || '<p>模型未抽取到可识别的并购交易。</p>') + '<button class="text-button" data-pending="' +
          esc(file.item.id) + '" data-parent-batch="' + esc(id) + '">查看证据</button>' : '') + '</section>'
    }).join('') + '</div>' +
    (!running && ready < files.length ? '<div class="dialog-actions"><button class="button" data-action="analyze-material">返回导入</button></div>' : ''))
  $('modal-content').dataset.batch = id
}

function showPending(id, parentBatch, previewText = false) {
  const opened = state.pending.find((item) => item.id === id)
  if (!opened) {
    openModal('待核验材料', state.pending.length || state.batches.length ? batchRows() + materialRows()
      : '<p class="empty">导入并分析的材料会留在这里，等待核验出处。</p>')
    return
  }
  const trades = opened.trades.map((trade, index) => {
    const candidate = trade.candidate && getEvents(state).find((item) => item.key === trade.candidate)
    return '<section class="model-trade"><h3>' + esc(trade.buyer || '主体未提及') + ' · ' +
      esc(trade.target || '标的未提及') + '</h3><p>' + esc(METHODS[trade.method] || '方式未提及') + ' · 发生 ' +
      dateLabel(trade.occurred) + ' · 披露 ' + dateLabel(trade.disclosed) + '</p>' +
      (candidate ? '<p>候选关联事件：' + esc(title(candidate.trade)) + '</p>' : '') +
      '<section class="review-ai"><h4>AI 初审</h4>' + screeningDetails(savedScreening(opened, index)) + '</section>' +
      trade.claims.map((claim) => '<div class="model-claim">' + tag(KINDS[claim.kind], 'past') + ' ' +
        tag(claim.anchored ? '与提交正文匹配' : '引句未匹配', claim.anchored ? 'replay' : 'terminated') +
        (claim.page ? ' ' + tag('PDF 第 ' + claim.page + ' 页', 'past') : '') +
        '<strong>' + esc(claim.summary) + '</strong><blockquote>' + esc(claim.quote) + '</blockquote></div>').join('') + '</section>'
  }).join('')
  const tools = '<div class="review-toolbar"><div class="review-tags">' + tag('实时模型 · ' + opened.model, 'replay') + ' ' +
    reviewTag(opened) + (opened.synthetic ? ' ' + tag('虚构测试材料', 'past') : '') + '</div><div class="review-actions">' +
    (opened.review ? '<button class="button" data-reviewed-event="' + esc(opened.id) + '">查看时间线</button>'
      : '<button class="button primary" data-review="' + esc(opened.id) + '" data-parent-batch="' + esc(parentBatch) + '">人工核验</button>') +
    (parentBatch ? '<button class="text-button" data-batch="' + esc(parentBatch) + '">返回批次</button>'
      : '<button class="text-button" data-action="pending-list">返回清单</button>') + '</div></div>'
  const text = '<details' + (previewText ? ' open' : '') + '><summary>查看分析正文</summary><p class="pasted-text">' + esc(opened.text) + '</p></details>'
  openModal(opened.review ? '已核验材料' : '待核验材料',
    (opened.source ? '<p class="material-source"><strong>' + esc(opened.source.name) + '</strong><br>' + esc(sourceRange(opened.source)) + '</p>' : '') +
    '<p class="modal-intro">' + (opened.review ? '此材料经人工核验后写入当前浏览器的事件时间线。下方保留原始模型分析。'
      : '引句与提交的正文比较。请核对公告出处、日期和原文页码，再写入时间线。') + '</p>' +
    (previewText ? text : '') + (trades || '<p class="empty">模型未抽取到可识别的并购交易。</p>') +
    (previewText ? '' : text), tools)
}

function stageScreening(item, tradeIndex, screenedTrade = item.trades[tradeIndex], model = item.model) {
  const decision = screenedTrade.stageReview
  if (!decision) return null
  const stage = decision.stage !== 'conflict' && Object.hasOwn(STAGES, decision.stage) ? decision.stage : 'unknown'
  const quote = screenedTrade.claims[decision.claimIndex]?.quote
  if (stage === 'unknown' || screenedTrade.claims[decision.claimIndex]?.kind !== 'fact' || !verifyQuote(quote, item.text)) {
    return { stage: 'unknown', model, reason: decision.reason }
  }
  const claims = item.trades[tradeIndex].claims
  const match = screenedTrade === item.trades[tradeIndex]
    ? decision.claimIndex
    : claims.findIndex((claim) => reviewableClaim(item, claim) &&
      (verifyQuote(quote, claim.quote) || verifyQuote(claim.quote, quote)))
  const page = verifyQuote(quote, claims[match]?.quote) ? claims[match].page : null
  return { stage, model, reason: decision.reason, quote, claimIndex: reviewableClaim(item, claims[match]) ? match : -1, page }
}

function savedScreening(item, index) {
  return item.stageScreenings?.[index] ?? stageScreening(item, index)
}

function stageReviewLabel(suggestion) {
  if (!suggestion) return tag('暂无阶段建议', 'past')
  return suggestion.stage === 'unknown' ? tag('证据不足', 'past') : tag(STAGES[suggestion.stage], 'replay')
}

function screeningDetails(suggestion) {
  if (!suggestion) return '<p>暂无阶段建议。</p>'
  return '<div class="screen-heading">' + stageReviewLabel(suggestion) + '<span>' + esc(suggestion.model) +
    '</span></div><p>' + esc(suggestion.reason) + '</p>' +
    (suggestion.quote ? '<blockquote>' + (suggestion.page ? '<small>PDF 第 ' + suggestion.page + ' 页</small>' : '') +
      esc(suggestion.quote) + '</blockquote>' : '')
}

function matchingScreenedTrade(trade, candidates) {
  const company = (name) => normalized(name).normalize('NFKC').replace(/(?:股份有限公司|有限责任公司|有限公司)$/u, '').replace(/证券$/u, '')
  const buyer = company(trade.buyer)
  const target = company(trade.target)
  if (!buyer || !target) return null
  const matches = candidates.filter((candidate) => company(candidate.buyer) === buyer && company(candidate.target) === target &&
    (candidate.method === trade.method || trade.method === 'unknown' || candidate.method === 'unknown'))
  return matches.length === 1 ? matches[0] : null
}

function showReview(id, parentBatch) {
  const item = state.pending.find((material) => material.id === id)
  if (!item || item.review) return
  const events = workspaceEvents(false)
  const back = '<button class="text-button" type="button" data-pending="' + esc(id) + '" data-parent-batch="' + esc(parentBatch) + '">返回证据</button>'
  const eligible = item.trades.filter((trade) => trade.claims.some((claim) => reviewableClaim(item, claim)))
  if (item.synthetic || !eligible.length) {
    openModal('人工核验', '<p class="modal-intro">' + (item.synthetic ? '虚构测试材料只用于测试。'
      : '此材料需要至少一条能定位到正文的披露事实。PDF 还需要对应原文页码。') + '</p><div class="dialog-actions">' + back + '</div>')
    return
  }
  const options = (entries) => entries.map(([value, label]) => '<option value="' + esc(value) + '">' + esc(label) + '</option>').join('')
  const select = (name, label, entries, placeholder) => '<label><span>' + label + '</span><select name="' + name + '" required>' +
    (placeholder ? '<option value="">' + placeholder + '</option>' : '') + options(entries) + '</select></label>'
  const input = (name, label, placeholder = '', required = true) => '<label><span>' + label + '</span><input name="' + name +
    '" type="' + (name === 'url' ? 'url' : 'text') + '" maxlength="' + (name === 'url' ? '2048' : '180') +
    '" placeholder="' + placeholder + '"' + (required ? ' required' : '') + '></label>'
  openModal('核验并写入时间线', '<p class="modal-intro">' + esc(materialTitle(item)) + '</p>' +
    '<form id="review-form" class="review-form" data-material="' + esc(id) + '" data-parent-batch="' + esc(parentBatch) + '">' +
    select('tradeIndex', '核验的交易', eligible.map((trade) => [item.trades.indexOf(trade), title(trade)])) +
    '<fieldset class="review-choice"><legend>写入方式</legend><label><input type="radio" name="action" value="new"' +
    (events.length ? '' : ' checked') + '> 新建事件</label><label><input type="radio" name="action" value="link"' +
    (events.length ? ' checked' : ' disabled') + '> 关联到已有事件</label></fieldset>' +
    '<div id="review-existing">' + select('eventKey', '关联事件', events.map((event) => [event.key, title(event.trade) + ' · ' + (event.versions.length) + ' 条公告']), '选择已有事件') + '</div>' +
    '<div id="review-parties" class="review-grid">' + input('buyer', '交易主体') + input('target', '交易标的') +
    select('method', '交易方式', Object.entries(METHODS), '请选择') + '</div>' +
    '<div class="review-grid">' + input('title', '公告标题') + input('publisher', '发布机构') + '</div>' +
    input('url', '官方公告链接（选填）', 'https://…', false) + '<a id="review-original" class="inline-link" target="_blank" rel="noopener noreferrer" hidden>打开公告原文</a>' +
    '<div class="review-grid">' + input('occurred', '事件发生日期', 'YYYY-MM-DD，可留空', false) + input('disclosed', '公告披露日期', 'YYYY-MM-DD') + '</div>' +
    '<fieldset class="review-stages"><legend>核验后的阶段</legend>' +
    '<section class="review-ai"><h3>AI 初审</h3><div id="stage-screening" aria-live="polite"></div></section>' +
    '<section class="review-human"><h3>人工复核</h3>' +
    select('stage', '最终确认阶段', Object.entries(STAGES).filter(([key]) => key !== 'conflict'), '请选择阶段') +
    select('claimIndex', '支持该阶段的事实引句', []) + '<blockquote id="review-quote"></blockquote>' +
    input('summary', '时间线说明') + '</section></fieldset>' +
    '<label class="review-confirm"><input type="checkbox" name="confirmed" required> 我已对照官方原文，确认公告出处、日期和引句。</label>' +
    '<div class="dialog-actions"><span id="review-error" class="form-error" role="alert"></span>' + back +
    '<button class="button primary" type="submit">确认写入时间线</button></div></form>')
  const form = $('review-form')
  const field = (name) => form.elements.namedItem(name)
  const screen = $('stage-screening')
  let screening = false
  let screenError = ''
  const currentScreen = () => {
    const index = Number(field('tradeIndex').value)
    const saved = state.pending.find((material) => material.id === id) ?? item
    return savedScreening(saved, index)
  }
  field('title').value = (item.source?.name || materialTitle(item)).replace(/\.(pdf|docx|txt)$/i, '')

  function displayChoice() {
    const linking = field('action').value === 'link'
    $('review-existing').hidden = !linking
    field('eventKey').disabled = !linking
    $('review-parties').hidden = linking
    for (const name of ['buyer', 'target', 'method']) field(name).disabled = linking
  }
  function displaySourceLink() {
    const original = $('review-original')
    const url = reviewSourceUrl(field('url').value.trim())
    const claim = item.trades[field('tradeIndex').value]?.claims[field('claimIndex').value]
    original.hidden = !url
    if (url) original.href = url + (claim?.page ? '#page=' + claim.page : '')
    else original.removeAttribute('href')
  }
  function displayClaim() {
    const claim = item.trades[field('tradeIndex').value].claims[field('claimIndex').value]
    $('review-quote').textContent = (claim.page ? 'PDF 第 ' + claim.page + ' 页\n' : '') + claim.quote
    field('summary').value = claim.summary
    displaySourceLink()
  }
  function displayScreen() {
    if (screening) { screen.textContent = 'DeepSeek 正在初审…'; return }
    const suggestion = currentScreen()
    if (!suggestion) {
      screen.innerHTML = '<p>' + esc(screenError || '这份材料还没有阶段建议。') + '</p>' +
        '<button type="button" class="button" data-screen="run">补做 AI 初审</button>'
      return
    }
    screen.innerHTML = screeningDetails(suggestion) + (suggestion.stage !== 'unknown'
      ? '<button type="button" class="button" data-screen="adopt">采用 AI 建议</button>' : '')
  }
  async function runScreen() {
    if (screening) return
    const index = Number(field('tradeIndex').value)
    const resetAt = restore().resetId
    screening = true
    screenError = ''
    displayScreen()
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: item.text }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'AI 初审失败，请重试。')
      const saved = state.pending.find((material) => material.id === id)
      if (!saved || saved.review || restore().resetId !== resetAt) return
      const match = matchingScreenedTrade(item.trades[index], result.trades)
      const suggestion = match && stageScreening(item, index, match, result.model)
      if (!suggestion) throw new Error('模型暂未返回这笔交易的阶段建议。你可以重试或直接人工复核。')
      const previous = state
      state = { ...state, pending: state.pending.map((material) => material.id === id
        ? { ...material, stageScreenings: { ...material.stageScreenings, [index]: suggestion } } : material) }
      if (!save()) { state = previous; throw new Error('浏览器无法保存阶段建议。') }
    } catch (error) {
      screenError = error.message || 'AI 初审失败，请重试。'
    } finally {
      screening = false
      if (form.isConnected) displayScreen()
    }
  }
  function displayTrade() {
    const trade = item.trades[field('tradeIndex').value]
    field('stage').value = ''
    field('buyer').value = trade.buyer
    field('target').value = trade.target
    field('publisher').value = field('publisher').value || trade.buyer
    field('method').value = Object.hasOwn(METHODS, trade.method) ? trade.method : ''
    field('occurred').value = trade.occurred?.value ?? ''
    field('disclosed').value = trade.disclosed?.value ?? ''
    field('claimIndex').innerHTML = options(trade.claims.flatMap((claim, index) => reviewableClaim(item, claim)
      ? [[index, (claim.page ? '第 ' + claim.page + ' 页 · ' : '') + claim.summary]] : []))
    displayClaim()
    displayScreen()
  }
  screen.addEventListener('click', (event) => {
    const action = event.target.closest('[data-screen]')?.dataset.screen
    if (action === 'run') void runScreen()
    if (action === 'adopt') {
      const suggestion = currentScreen()
      if (!suggestion || suggestion.stage === 'unknown') return
      field('stage').value = suggestion.stage
      if (suggestion.claimIndex >= 0) {
        field('claimIndex').value = suggestion.claimIndex
        displayClaim()
      }
      field('stage').focus()
    }
  })
  form.addEventListener('change', (event) => {
    if (event.target.name === 'action') displayChoice()
    if (event.target.name === 'tradeIndex') displayTrade()
    if (event.target.name === 'claimIndex') displayClaim()
  })
  field('url').addEventListener('input', displaySourceLink)
  displayChoice()
  displayTrade()
}

function submitReview(event) {
  event.preventDefault()
  const form = event.target
  const values = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, value.trim()]))
  const previous = state
  const result = reviewMaterial(state, form.dataset.material, values)
  if (result.error) { $('review-error').textContent = result.error; return }
  state = { ...result.state, demo: false }
  if (!save()) {
    state = previous
    $('review-error').textContent = '浏览器无法保存核验结果，请检查本地存储。'
    return
  }
  selected = result.key
  selectedVersion = result.outcome === 'history' ? result.documentId : null
  selectedClaim = null
  render()
  if (form.dataset.parentBatch) showBatch(form.dataset.parentBatch)
  else closeModal()
  toast(result.outcome === 'history' ? '核验完成，已补入事件历史。' : '核验完成，已写入事件时间线。')
}

function openReviewedEvent(id) {
  const review = state.pending.find((item) => item.id === id)?.review
  if (!review) return
  state = { ...state, demo: false }
  selected = review.key
  selectedVersion = review.documentId
  selectedClaim = null
  save()
  closeModal()
  render()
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
  if (data.pending) showPending(data.pending, data.parentBatch, data.preview === 'text')
  if (data.batch) showBatch(data.batch)
  if (data.review) showReview(data.review, data.parentBatch)
  if (data.reviewedEvent) openReviewedEvent(data.reviewedEvent)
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
  if (event.target.id === 'review-form') submitReview(event)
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
  if (modal.open && $('modal-content').dataset.batch) showBatch($('modal-content').dataset.batch)
})
save()
render()
