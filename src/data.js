export const COMPANIES = {
  '688041': { name: '海光信息', market: '上交所', aliases: ['海光信息技术股份有限公司', '海光信息技术有限公司'] },
  '603019': { name: '中科曙光', market: '上交所', aliases: ['曙光信息产业股份有限公司'] },
  '920808': { name: '曙光数创', market: '北交所', aliases: ['曙光数据基础设施创新技术（北京）股份有限公司'] },
}

export const METHODS = { swap: '换股吸收合并', offer: '要约收购', other: '其他方式' }
export const STAGES = {
  planning: '筹划中', proposal: '已披露预案', approved: '已获监管批复', implemented: '换股实施完成',
  terminated: '已终止', cancelled: '已取消',
  completed: '已完成', denied: '已否认', expired: '已失效', conflict: '待核验',
}
export const KINDS = { fact: '披露事实', opinion: '公司判断', inference: '推测', rumor: '传闻' }
export const MERGER = { buyer: '688041', target: '603019', method: 'swap', round: '2025-05' }
export const OFFER = { buyer: '688041', target: '920808', method: 'offer', round: '2025-06' }
const date = (value) => ({ value, precision: 'day' })
const official = (document) => ({ origin: 'replay', ...document })

export const DOCUMENTS = [
  official({
    id: 'pause', title: '海光信息筹划重大资产重组停牌公告',
    publisher: '海光信息 · 巨潮资讯', number: '2025-019',
    url: 'https://static.cninfo.com.cn/finalpage/2025-05-26/1223675981.PDF',
    occurred: date('2025-05-25'), disclosed: date('2025-05-26'), trade: MERGER,
    stage: 'planning', stageEvidence: 'intent',
    headline: '双方签署吸收合并意向协议',
    reason: '披露意向协议，海光信息自 5 月 26 日开市起停牌，具体方案仍待确定。',
    pages: {
      1: '将于 2025 年 5 月 26 日（星期一）开市时起开始停牌。',
      3: '2025 年 5 月 25 日，公司与中科曙光签署《吸收合并意向协议》，就本次重组作出若干原则性约定。',
    },
    claims: [
      { id: 'intent', kind: 'fact', page: 3, quote: '公司与中科曙光签署《吸收合并意向协议》', summary: '签署意向协议，交易进入筹划阶段' },
      { id: 'halt', kind: 'fact', page: 1, quote: '将于 2025 年 5 月 26 日（星期一）开市时起开始停牌。', summary: '公告确定海光信息停牌安排', occurred: { value: '2025-05-26', precision: 'session', label: '开市时起' } },
    ],
  }),
  official({
    id: 'plan', title: '海光信息换股吸收合并中科曙光预案',
    publisher: '海光信息 · 上交所', number: '重组预案',
    url: 'https://star.sse.com.cn/disclosure/listedinfo/announcement/c/new/2025-06-10/688041_20250610_0BJR.pdf',
    occurred: date('2025-06-06'), disclosed: date('2025-06-10'), trade: MERGER,
    stage: 'proposal', stageEvidence: 'agreement',
    headline: '换股吸收合并预案公开披露',
    reason: '6 月 6 日已签署换股吸收合并协议，6 月 10 日预案披露，交易进入预案阶段。',
    pages: {
      61: '2025 年 6 月 6 日，海光信息与中科曙光签订了《换股吸收合并协议》，协议内容概要如下：',
      29: '即每 1 股中科曙光股票可以换得 0.5525 股海光信息股票。',
    },
    claims: [
      { id: 'agreement', kind: 'fact', page: 61, printed: 60, quote: '海光信息与中科曙光签订了《换股吸收合并协议》', summary: '双方签约，随后公开披露预案' },
      { id: 'ratio', kind: 'fact', page: 29, printed: 28, quote: '每 1 股中科曙光股票可以换得 0.5525 股海光信息股票。', summary: '预案披露拟定换股比例为 1 : 0.5525', topic: 'swap-ratio' },
    ],
  }),
  official({
    id: 'terminate', title: '中科曙光终止重大资产重组公告',
    publisher: '中科曙光 · 巨潮资讯', number: '2025-071',
    url: 'https://static.cninfo.com.cn/finalpage/2025-12-10/1224863798.PDF',
    occurred: date('2025-12-09'), disclosed: date('2025-12-10'), trade: MERGER,
    stage: 'terminated', stageEvidence: 'board',
    headline: '董事会通过终止重组议案',
    reason: '董事会同意终止原换股吸收合并。同一主体、标的及交易方式指向已披露预案。原状态及换股条款仍可在时间线回看。',
    pages: {
      3: [
        '会议审议通过了《关于公司终止重大资产重组的议案》，表决结果为同意 6 票，反对 0 票，弃权 0 票，关联董事历军先生回避表决。',
        '后做出的决定。目前公司生产经营情况正常，本次交易终止不会对公司的生产经营和财务状况造成重大不利影响，不存在损害公司及中小股东利益的情形。',
      ],
    },
    claims: [
      { id: 'board', kind: 'fact', page: 3, printed: 3, quote: '会议审议通过了《关于公司终止重大资产重组的议案》', summary: '中科曙光董事会审议通过终止议案' },
      { id: 'impact', kind: 'opinion', page: 3, printed: 3, quote: '本次交易终止不会对公司的生产经营和财务状况造成重大不利影响', summary: '中科曙光对本次终止的经营和财务影响作出判断' },
    ],
  }),
  official({
    id: 'cancel', title: '曙光数创收到取消筹划要约收购事项通知函的公告',
    publisher: '曙光数创 · 巨潮资讯', number: '2025-094',
    url: 'https://static.cninfo.com.cn/finalpage/2025-12-09/1224863829.PDF',
    occurred: date('2025-12-09'), disclosed: date('2025-12-09'), trade: OFFER,
    stage: 'cancelled', stageEvidence: 'cancellation',
    headline: '全面要约收购筹划已取消',
    reason: '海光信息是同一收购方。标的为曙光数创、方式为要约收购，单独立项。公告明确要约以换股合并完成为前提，并披露因换股交易终止而同步取消。',
    pages: {
      1: '海光信息同步取消筹划对曙光数创的要约收购事项。',
      2: '本次要约收购以海光信息换股吸收合并中科曙光完成为前提，',
    },
    relation: { trade: MERGER, type: 'requires', evidence: 'prerequisite' },
    claims: [
      { id: 'cancellation', kind: 'fact', page: 1, quote: '海光信息同步取消筹划对曙光数创的要约收购事项。', summary: '曙光数创披露海光信息取消要约收购筹划' },
      { id: 'prerequisite', kind: 'fact', page: 2, quote: '本次要约收购以海光信息换股吸收合并中科曙光完成为前提', summary: '要约收购依赖换股吸收合并完成' },
    ],
  }),
]

export const INITIAL_IDS = ['pause', 'plan']
export const LIVE_SAMPLE = '【虚构测试材料】甲辰科技称，正在筹划以发行股份方式收购乙川软件，双方于 2025 年 12 月 11 日签署意向书。公司预计交易将提高经营效率。另有市场传言称该交易已获得批准，材料未给出公告出处。'
