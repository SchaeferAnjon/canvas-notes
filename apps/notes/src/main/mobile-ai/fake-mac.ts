/**
 * iPhone / iPad 的 UI 测试用的「假 Mac」（task-wwqf0）：跑的是真的服务（server.ts）、真的 Bonjour 登记（advertise.ts），
 * 只有 AI 是假的（照着问的话一小段一小段吐固定的字）。不碰 Electron，apps/apple/scripts/fake-mac-ai.mjs 打包了跑。
 * 测试从旁边的控制端口摆布它：
 *   GET  /link          一个新的配对链接（新的配对码）
 *   POST /reset         下面这些设置全回到默认、服务开着（每条测试开头按一次）
 *   POST /offline       关掉服务、撤掉 Bonjour（演 Mac 睡着了）    POST /online  再开（同一个端口）
 *   POST /slow?ms=6000  回第一帧前等这么久（演 Mac 在、但两秒没回话） POST /fast  不等
 *   POST /answer-ms?ms=400  每一小段字之间等多久（默认 30；演答得慢，几段对话同时在答）
 *   GET  /asked         收到过的问题（JSON）
 *   GET  /confirms      手机全能模式：手机点过的头（[{ label, ok }]，两分钟没回的记 ok: false、timeout: true）
 *   GET  /undone        撤回过的提交号                            POST /nofull  这台设备当成在 Mac 设置里关了全能模式   POST /full  再打开
 *   POST /omni?on=1     Mac 右栏的全能模式开关（hello 里报给手机，手机不切时跟它；默认关，以前的测试照旧按只读答）
 *   POST /confirm-ms?ms=1500  等手机点头最多等多久（默认 CN_FAKE_CONFIRM_MS 或两分钟）
 *   手机全能模式只读的几种原因（「在吗」和真问都照 danger.ts 的 askMode / fullNo 判，和真 Mac 一样）：
 *   POST /novault  演 Mac 上没开库      POST /vault  再开
 *   POST /engine?id=anthropic  AI 对话换成这一家（claude 是默认；anthropic、ollama 是一把 Key、本机模型，全能模式挡在 engine）
 *   POST /notlan   来的地址当成不在局域网（演「不在同一个网络」）   POST /lan  照实认
 *   POST /old      演旧的 Mac：「在吗」不带 omni、full、no，真问不带 mode     POST /new  照常
 *   GET  /wants    手机「请 Mac 打开」过几次（[{ why }]）          POST /grant  在 Mac 上点了「允许」（device 那种打开这台的全能模式）
 *   POST /viz?on=1  讲解那一路的回答末尾标〔可以做个可视化〕（iPad 读 PDF「做个可视化」）；AI 对话里问「排版」答带表格、公式、两张图的一段
 *   POST /agent-ms?ms=3000  后台子 Agent 跑多久做完（默认 3000）    POST /agent-cut  在跑的子 Agent 全记成中断了（演 Mac 上的软件退出过）
 *   立即发送（task-iyrl6）：AI 对话这一家能插话时（claude 等，/engine?id=gemini 只能排队）meta 带 steer，答着时手机 POST /v1/interject 的一句
 *   在吐下一小段字之前读到（回一帧 mid），回答里接一段「读到了：那句话」；GET /mids 收到过的几句（[{ id, text }]）
 *   整个库的命令（lib.ts，task-y4jsc）：「在吗」报 lib（POST /old 时不报，演旧的 Mac）；手机打了交过来，跑的是真 Mac 同一份 runLib，
 *   库、AI、提交是假的（FAKE_LIB）：收件箱两条，整理收件箱归到「生活」「课程/线代」，点了「同意，移过去」记下来；GET /applied 是写进库的那几次（AiChange）
 *   POST /used?on=1  答完报这一问用了用户自己的什么（自定义指令 1 条、文件夹指令 1 条、记忆 2 条，回答头「指令 2 · 记忆 2」）  POST /used?on=0  不报
 * 手机全能模式的假 AI：AI 对话里按全能模式问时，「删掉「甲.md」」先报一步、在手机上等点头（可以：删了、报改了哪些文件；不要：没删），
 * 「在「甲.md」末尾加上「…」」报一步改、改了哪些文件；「派子 Agent：名字」派一个后台子 Agent（task-wejy8：答着时发一帧 agents，
 * 「派出去了」就答完；过 /agent-ms 毫秒做完，主 Agent 自己接着说的那一轮攒着等 POST /v1/agents 来拿）；「问我选一个格数」问两道选择题就停（AskUserQuestion 那一步，带选项）、「自己用技能「lab-courseware」」报一步「使用技能」；别的照常答，开头写「（全能模式）」。等点头最多 CN_FAKE_CONFIRM_MS 毫秒（默认两分钟）
 * 环境变量：CN_FAKE_MAC_NAME（Bonjour 和配对里的名字）、CN_FAKE_MAC_PORT、CN_FAKE_MAC_CONTROL（控制端口）；起好后打印一行 READY <端口> <控制端口>
 */
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { fakeCmdAnswer } from '../../shared/cmd-run'
import { advertise, type Advert } from './advertise'
import { askMode, fullNo } from './danger'
import { canInterject, cutRunning, ENGINE_LABEL as LABELS, publicAgent, rerunPrompt, type SubAgentRecord } from '@cn/ai-engines/shared'
import type { AnswerUsed } from '@cn/ai-chat/host'
import type { MobileAsk } from './prompt'
import { b64u, newKeyPair, pairLink, PROTO_VERSION } from './protocol'
import { type AskIO, type Device, type MobileServer, startMobileServer } from './server'
import { type LibDeps, LIB_CMDS, runLib } from './lib'
import type { AiChange, DreamReport } from '../../shared/api'

const name = process.env.CN_FAKE_MAC_NAME || `CN-e2e-${process.pid}`
const id = b64u(randomBytes(9))
const keys = newKeyPair()
const devices: Device[] = []
const asked: MobileAsk[] = []
let code: { code: Buffer; expires: number } | null = null
let delay = 0
let answerMs = 30
let omni = false
const CONFIRM_MS = Number(process.env.CN_FAKE_CONFIRM_MS || 120_000)
let confirmMs = CONFIRM_MS
let noFull = false
let vault = true
let engine = 'claude'
let notLan = false
let old = false
/** 讲解那一路的回答末尾标〔可以做个可视化〕（POST /viz?on=1） */
let vizMark = false
const wanted: { why: string }[] = []
const mids: { id: string; text: string }[] = []
let reportUsed = false
/** 假的「这一问用了」：自定义指令、文件夹指令各一条，记忆两条 */
const USED: AnswerUsed = {
  rules: 2,
  memories: 2,
  rows: [
    { kind: 'custom', key: 'custom', lines: ['用中文回答，先说结论'] },
    { kind: 'folder', key: 'folder:课程', name: '课程', lines: ['这门课用吴恩达的记号'] },
    { kind: 'memory', key: 'memory', count: 2, lines: ['在学机器学习', '周五交编程作业'] },
  ],
}
const label = () => (engine === 'claude' ? '假 AI · Opus 5.5' : `${LABELS[engine as keyof typeof LABELS] ?? engine} · 假的`)
let commits = 0
const confirms: { label: string; ok: boolean }[] = []
const undone: string[] = []
const applied: AiChange[] = []

/** 假 Mac 的库和 AI（整个库的命令用）：收件箱两条、课程和生活各一篇；AI 照提示词的头一行给固定的回答 */
const FAKE_LIB: LibDeps = {
  notes: async () => ['收件箱/冰岛签证.md', '收件箱/线代作业.md', '课程/线代/线性代数 第3讲.md', '生活/冰岛旅游.md', '写作/去冰岛之前.md'],
  read: async (p) => `# ${p.split('/').pop()!.replace(/\.md$/, '')}\n\n${p.includes('冰岛') ? '冰岛签证要提前一个月办。' : '第 3 讲的作业：线性映射。'}\n`,
  ask: async (prompt) => {
    if (prompt.startsWith('命令：归类和改名'))
      return '```json\n' + JSON.stringify([
        { path: '收件箱/冰岛签证.md', folder: '生活', name: null, why: '冰岛旅行的事', say: '和《冰岛旅游》同类' },
        { path: '收件箱/线代作业.md', folder: '课程/线代', name: null, why: '线代第 3 讲的作业', say: '课程笔记' },
      ]) + '\n```'
    if (prompt.startsWith('命令：写这周的周记')) return '## 做了什么\n\n- 读完线代第 3 讲\n\n## 下周想做什么\n\n- 办冰岛签证'
    if (prompt.startsWith('命令：写成文章')) return '# 冰岛行程\n\n## 出发前\n\n先办签证，再订车。'
    return 'Mac 上的假 AI。'
  },
  roles: async () => [],
  apply: async (c) => {
    applied.push(c)
    const files = [...(c.writes ?? []).map((w) => ({ path: w.path, kind: w.create ? '新' : '改' })), ...(c.moves ?? []).map((m) => ({ path: `${m.toFolder}/${m.from.split('/').pop()}`, kind: '移动' }))]
    return { hash: `${'1234abcd'.repeat(4)}${String(applied.length).padStart(8, '0')}`, date: new Date().toISOString(), subject: `AI：${c.message}`, files } as never
  },
  dream: async () => ({ branch: 'dream/12-18', base: 'main', baseCommit: '', started: 0, finished: 0, trigger: 'manual', items: [{ group: 'file' }, { group: 'file' }, { group: 'link' }], notes: [], closed: false }) as unknown as DreamReport,
  duplicates: async () => [{ a: '生活/冰岛旅游.md', b: '写作/去冰岛之前.md', score: 0.82, why: '都讲冰岛几月去' }],
  week: async () => ({ week: '2026-W51', from: '2026-12-14', to: '2026-12-20', notes: [{ path: '课程/线代/线性代数 第3讲.md', title: '线性代数 第3讲', excerpt: '线性映射' }], books: [], had: null }),
}

let server: MobileServer | null = null
let advert: Advert | null = null
let port = Number(process.env.CN_FAKE_MAC_PORT || 0)

/**
 * 假 AI 的回答：说清是 Mac 上的假 AI、问的是什么，讲解里带页码和选中的字；圈的一块（带图）写「框住的这块（带图 N KB）」；带了公式截图的末尾写收到几张、哪几块；
 * / 命令照电脑版测试用的固定回答（shared/cmd-run.ts 的 fakeCmdAnswer，自测题、补双链、每页讲什么都是能读的 JSON）
 */
function answer(q: MobileAsk): string {
  // 带了原文公式的截图（读 PDF 的 AI 看得到公式）：回答末尾说收到几张、是哪几块
  const f = q.formulas?.length ? `\n\n收到公式截图 ${q.formulas.length} 张：${q.formulas.map((x) => x.what).join('；')}` : ''
  // 贴了图：说收到几张、这一问看的是第几页（贴截图问定的页）
  const g = q.images?.length ? `\n\n收到贴图 ${q.images.length} 张${q.found ? `（${q.found}${q.found !== 'none' && q.source?.kind === 'pdf' ? ` 第 ${q.source.page} 页` : ''}）` : ''}` : ''
  // @ 点名了文档：说收到哪几篇、带了正文的那几篇
  const m = q.mentions?.length ? `\n\n收到点名：${q.mentions.map((x) => `${x.title}${x.text ? '（带正文）' : ''}`).join('、')}` : ''
  return answerText(q) + m + g + f
}

/** iPad 补齐清单 20 的 UI 测试（task-y4jsc）：问「链接」答一段带双链（链到一节、带别名）、PDF 那一页的链接、一张图（点过图再长按链接也要出预览） */
export const FAKE_LINK_ANSWER = `行程看 [[冰岛旅游#第二天 · 黄金圈]]，出发前的事在 [[去冰岛之前|那篇清单]] 里。

\`\`\`svg
<svg viewBox="0 0 240 80" role="img"><title>冰岛 · 路线</title><rect x="0" y="0" width="240" height="80" style="fill:var(--cn-fill)"/><line x1="20" y1="60" x2="220" y2="20" style="stroke:var(--cn-acc);stroke-width:3"/></svg>
\`\`\`

- 矩阵乘法见 [第 3 页](课程/线代/Linear%20transformations.pdf#page=3)`

/** iPad 补齐第二批 7 条的 UI 测试：AI 对话里问「排版」答一段带小标题、表格、公式、两张图（一张静态 SVG、一张能拖的 HTML）的 */
export const FAKE_LOOK_ANSWER = `先说结论：**路宽**由 $\\|w\\|$ 决定，$C$ 越大越不肯放过错点。

## 一句话

SVM 找一条最宽的马路，把两类点分开。

### 两个量

| 量 | 意思 | 大了会怎样 |
| --- | --- | --- |
| $C$ | 错点罚多重 | 路变窄 |
| $\\|w\\|$ | 法向量长短 | 路变窄 |

路宽是：

$$
\\text{路宽} = \\frac{2}{\\|w\\|}
$$

下图画的是马路和两边的点：

\`\`\`svg
<svg viewBox="0 0 240 120" role="img"><title>SVM 的马路 · 两边的点</title><rect x="0" y="40" width="240" height="40" style="fill:var(--cn-fill)"/><line x1="0" y1="60" x2="240" y2="60" style="stroke:var(--cn-acc);stroke-width:2"/><circle cx="40" cy="20" r="6" style="fill:var(--cn-c1)"/><circle cx="200" cy="100" r="6" style="fill:var(--cn-c2)"/></svg>
\`\`\`

拖滑块看 $C$ 一变路宽怎么变：

\`\`\`html
<title>拖 C 看路宽 · 滑块</title>
<div style="font:13px sans-serif;color:var(--cn-text)"><input id="c" type="range" min="1" max="10" value="5"> C = <b id="v">5</b>，路宽 <b id="w">0.40</b></div>
<script>c.oninput=()=>{v.textContent=c.value;w.textContent=(2/c.value).toFixed(2)}</script>
\`\`\`

- 第一点
- 第二点`

/** 「做个可视化」那一问（话以 VIZ_SYSTEM 开头，iPad 当 / 命令那一种问）：一整页能拖的 HTML */
const FAKE_VIZ_PAGE = '```html\n<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>旋转矩阵 · 拖动角度看基向量</title></head><body><input id="a" type="range" min="0" max="90" value="30"> 角度 <b id="v">30</b>°<script>a.oninput=()=>{v.textContent=a.value}</script></body></html>\n```'

function answerText(q: MobileAsk): string {
  const where = q.source?.kind === 'pdf' ? `第 ${q.source.page} 页` : ''
  if (q.kind === 'cmd' && q.text.startsWith('你帮一个正在读课件的人做一个能拖能点的小可视化网页')) return FAKE_VIZ_PAGE
  if (q.kind === 'chat' && q.text.includes('排版')) return FAKE_LOOK_ANSWER
  if (q.kind === 'chat' && q.text.includes('链接')) return FAKE_LINK_ANSWER
  if (q.kind === 'cmd') {
    const cmd = /^命令：(\S+)/.exec(q.text)?.[1] ?? ''
    return fakeCmdAnswer(q.text) ?? (cmd === '总结' ? 'Mac 上的假 AI 总结：第一句。第二句。第三句。' : cmd === '翻译' ? 'Mac 上的假 AI 译文：Grid lines stay straight.' : `Mac 上的假 AI 跑了「${cmd}」。`)
  }
  // 问的是前置知识（话里有「前置」）：照真 AI 那样回答末尾单独一行〔前置知识〕，手机上不该露出来
  if (q.kind === 'chat' && q.text.includes('前置')) return `Mac 上的假 AI 回答：${q.text.slice(0, 20)}。\n\n大 O 只看增长得最快的那一项。\n\n〔前置知识〕`
  if (q.kind === 'chat') return `Mac 上的假 AI 回答：${q.text.slice(0, 20)}。\n\n- 第一点\n- 第二点`
  const what = q.image ? `框住的这块（带图 ${Math.round((q.image.length * 3) / 4 / 1024)} KB）` : `「${(q.quote ?? '').slice(0, 24)}」`
  // POST /viz?on=1 以后：照真 AI 那样回答末尾单独一行〔可以做个可视化〕（iPad 读 PDF 回答下面出「做个可视化」）
  const viz = vizMark ? '\n\n〔可以做个可视化〕' : ''
  return `Mac 上的假 AI ${q.kind === 'translate' ? '翻译并讲解' : '讲解'}${where}${what}。\n\n这一段说的是：网格线还是直线。${viz}`
}

/**
 * 一小段一小段吐字；吐下一段之前先看收件箱（立即发送的那几句）：读到了报 seen（手机那句换成「第 N 步后」），接一段「读到了：那句话」
 */
const sayOut = async (text: string, onText: (d: string) => void, signal: AbortSignal, io?: AskIO) => {
  const parts: string[] = [...(text.match(/.{1,6}/gsu) ?? [])]
  for (let i = 0; i < parts.length; i++) {
    if (signal.aborted) throw new Error('停下了')
    for (const it of io?.inbox?.take() ?? []) {
      mids.push({ id: it.id, text: it.text })
      io!.inbox!.seen(it.id)
      parts.push(...(`\n\n读到了：${it.text}。`.match(/.{1,6}/gsu) ?? []))
    }
    onText(parts[i]!)
    await new Promise((r) => setTimeout(r, answerMs))
  }
}

/** 手机全能模式的假 AI（见开头） */
// ---------- 假的后台子 Agent（task-wejy8，字段照 @cn/ai-engines/shared 的 SubAgent） ----------
const AGENT_MS = 3000
let agentMs = AGENT_MS
let agentSeq = 0
const fakeAgents = new Map<string, SubAgentRecord[]>()
const fakeReplies = new Map<string, { id: number; text: string; done: boolean }[]>()
const putAgent = (dev: string, a: SubAgentRecord) => fakeAgents.set(dev, [...(fakeAgents.get(dev) ?? []).filter((x) => x.id !== a.id), a])

/** 派一个：过 agentMs 做完，攒一条主 Agent 报的话 */
function spawnAgent(dev: string, name: string, io?: AskIO) {
  const a: SubAgentRecord = { id: `task-${++agentSeq}`, name, startedAt: Date.now(), step: `运行命令 ls -la`, status: 'run', prompt: `做「${name}」` }
  putAgent(dev, a)
  io?.agents(fakeAgents.get(dev)!.map(publicAgent))
  setTimeout(() => {
    const cur = fakeAgents.get(dev)?.find((x) => x.id === a.id)
    if (cur?.status !== 'run') return
    putAgent(dev, { ...cur, status: 'ok', endedAt: Date.now(), step: undefined, result: { label: `写好了 ${name}.html`, paths: [`子Agent/${name}.html`] } } as SubAgentRecord)
    fakeReplies.set(dev, [...(fakeReplies.get(dev) ?? []), { id: agentSeq * 1000, text: `「${name}」做好了，在《${name}》。`, done: true }])
  }, agentMs)
}

function agentsAct(dev: string, act: { stop?: string; rerun?: string; clear?: boolean }) {
  const list = fakeAgents.get(dev) ?? []
  if (act.stop) {
    const a = list.find((x) => x.id === act.stop && x.status === 'run')
    if (a) putAgent(dev, { ...a, status: 'cut', endedAt: Date.now() })
  }
  let rerun: string | undefined
  if (act.rerun) {
    const a = list.find((x) => x.id === act.rerun && x.status !== 'run')
    if (a) {
      rerun = rerunPrompt(a)
      fakeAgents.set(dev, (fakeAgents.get(dev) ?? []).filter((x) => x.id !== a.id))
    }
  }
  if (act.clear) fakeAgents.set(dev, (fakeAgents.get(dev) ?? []).filter((x) => x.status === 'run'))
  const replies = fakeReplies.get(dev) ?? []
  fakeReplies.delete(dev)
  return { list: (fakeAgents.get(dev) ?? []).map(publicAgent), replies, ...(rerun ? { rerun } : {}) }
}

async function fullAnswer(q: MobileAsk, onText: (d: string) => void, signal: AbortSignal, io: AskIO) {
  const sub = /派子 Agent[：:]\s*(\S+)/.exec(q.text) ?? (/^上次派的子 Agent「([^」]+)」/.exec(q.text))
  if (sub) {
    io.step({ id: 'ag1', label: `启动子 Agent：${sub[1]}`, status: 'run' })
    spawnAgent(io.device.id, sub[1]!, io)
    io.step({ id: 'ag1', label: `启动子 Agent：${sub[1]}`, status: 'ok' })
    return sayOut(`派出去了：「${sub[1]}」，做好告诉你。`, onText, signal, io)
  }
  const [a, b] = [...q.text.matchAll(/「([^」]*)」/g)].map((m) => m[1]!)
  const hash = () => `${'abcdef0123'.repeat(4)}`.slice(0, 36) + String(++commits).padStart(4, '0')
  const title = (p: string) => `《${p.replace(/\.md$/, '').split('/').pop()}》`
  if (/^删掉「/.test(q.text) && a) {
    io.step({ id: 's1', label: `删除${title(a)}`, status: 'run' })
    const ok = await io.confirm({ id: 's1', label: `等你点头：删除${title(a)}`, yes: '可以，删除' })
    confirms.push({ label: `删除${title(a)}`, ok })
    if (!ok) {
      io.step({ id: 's1', label: `删除${title(a)}`, status: 'err', detail: '没点头' })
      return sayOut(`没删${title(a)}：你没点头。`, onText, signal)
    }
    io.step({ id: 's1', label: `删掉${title(a)}（在废纸篓里能找回）`, status: 'ok' })
    await sayOut(`删好了${title(a)}。`, onText, signal)
    io.changed({ commit: hash(), files: [{ path: a, kind: '删' }] })
    return
  }
  if (/^在「[^」]*」末尾加上「/.test(q.text) && a) {
    // 旧的 Mac（POST /old）步骤里不带改的是哪一篇
    const at = old ? {} : { path: a }
    io.step({ id: 'e1', label: `修改${title(a)}`, status: 'run', ...at })
    await new Promise((r) => setTimeout(r, 200))
    io.step({ id: 'e1', label: `修改${title(a)}`, status: 'ok', ...at })
    await sayOut(`在${title(a)}末尾加上了「${b ?? ''}」。`, onText, signal)
    io.changed({ commit: hash(), files: [{ path: a, kind: '改' }] })
    return
  }
  if (q.text === '问我选一个格数') {
    io.step({ id: 'q1', label: '提问', status: 'run' })
    const choices = [
      { question: '课件做几格？', header: '格数', options: ['6 格', '9 格'] },
      { question: '代码要不要能直接运行？', header: '代码', options: ['能运行', '只看不运行'] },
    ]
    io.step({ id: 'q1', label: '等你回答：课件做几格？', status: 'ask', ...(old ? {} : { choices }) })
    return sayOut('先问你两件事，选好了我就开始做。', onText, signal, io)
  }
  const self = /^自己用技能「([^」]+)」/.exec(q.text)
  if (self) {
    io.step({ id: 'sk1', label: `使用技能「${self[1]}」`, status: 'run' })
    io.step({ id: 'sk1', label: `使用技能「${self[1]}」`, status: 'ok' })
    return sayOut('照技能做好了。', onText, signal, io)
  }
  await sayOut(`（全能模式）Mac 上的假 AI 回答：${q.text.slice(0, 20)}。`, onText, signal, io)
}

async function up() {
  server = await startMobileServer(
    {
      identity: () => ({ id, name, keys }),
      device: (d) => devices.find((x) => x.id === d),
      addDevice: (d) => devices.push(d),
      seen: () => undefined,
      code: () => code,
      codeUsed: () => (code = null),
      hello: (_dev, addr) => {
        const base = { engine, label: label(), vault, note: '' }
        if (old) return base
        return { ...base, lib: LIB_CMDS, omni, full: !noFull, no: fullNo({ addr: notLan ? '8.8.8.8' : addr, ...(noFull ? { noFull: true } : {}), vault, engine }) }
      },
      meta: (q, dev, addr) => {
        if (old) return { engine, label: label(), mode: 'read' }
        // 立即发送同真 Mac（index.ts 的 meta）：这家能插话就能（假 Mac 总当有步骤），Gemini 只能排队
        const steer = canInterject(engine as never, { tools: true })
        // 设备叫配对时报的那种（iPad / iPhone），同真 Mac（index.ts 的 dev.kind）：几台模拟器各自配对，回答上面那句照哪台写
        return { engine, label: label(), ...(steer ? { steer: true } : { only: LABELS[engine as keyof typeof LABELS] ?? engine }), ...askMode({ kind: q.kind, ...(q.mode ? { mode: q.mode } : {}), omni, addr: notLan ? '8.8.8.8' : addr, deviceKind: dev.kind, ...(noFull ? { noFull: true } : {}), vault, engine, engineLabel: LABELS[engine as keyof typeof LABELS] ?? engine }) }
      },
      wantFull: (_dev, why) => {
        if (why === 'device' ? !noFull : engine === 'claude') return 'already'
        wanted.push({ why })
        return 'asked'
      },
      get confirmMs() {
        return confirmMs
      },
      beforeMeta: () => new Promise((r) => setTimeout(r, delay)),
      agents: (dev, act) => agentsAct(dev.id, act),
      async undo(_dev, commit) {
        undone.push(commit)
        return `ffff${String(undone.length).padStart(36, '0')}`
      },
      async ask(q, onText, signal, io) {
        asked.push(q)
        // 和真 Mac 一样边跑边出字（去处列出来、再等点头）
        if (q.kind === 'lib') return (await runLib(q, onText, signal, io, FAKE_LIB), undefined)
        if (io.mode === 'full') await fullAnswer(q, onText, signal, io)
        else await sayOut(answer(q), onText, signal, io)
        return reportUsed && q.kind !== 'cmd' ? { used: USED } : undefined
      },
    },
    port,
  )
  port = server.port
  advert = advertise(name, port, { id, v: String(PROTO_VERSION) })
}

async function down() {
  advert?.stop()
  advert = null
  await server?.close()
  server = null
}

const control = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const ok = (body: unknown) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  void (async () => {
    if (url.pathname === '/link') {
      code = { code: randomBytes(16), expires: Date.now() + 10 * 60_000 }
      return ok({ link: pairLink({ v: PROTO_VERSION, id, key: keys.pub, code: b64u(code.code), name, port, addrs: ['127.0.0.1'] }) })
    }
    if (url.pathname === '/offline') return (await down(), ok({ offline: true }))
    if (url.pathname === '/online') return (server || (await up()), ok({ online: true }))
    // 每条测试开头按一次：上一条挂了时（XCTest 当场中断，defer 不跑）留下的设置都回到默认，不连累下一条
    if (url.pathname === '/reset') {
      delay = 0
      answerMs = 30
      omni = false
      confirmMs = CONFIRM_MS
      noFull = false
      vault = true
      engine = 'claude'
      notLan = false
      old = false
      vizMark = false
      reportUsed = false
      agentMs = AGENT_MS
      applied.length = 0
      if (!server) await up()
      return ok({ reset: true })
    }
    if (url.pathname === '/slow') return ((delay = Number(url.searchParams.get('ms') ?? 6000)), ok({ delay }))
    if (url.pathname === '/fast') return ((delay = 0), ok({ delay }))
    if (url.pathname === '/answer-ms') return ((answerMs = Number(url.searchParams.get('ms') ?? 30)), ok({ answerMs }))
    if (url.pathname === '/asked') return ok(asked)
    if (url.pathname === '/confirms') return ok(confirms)
    if (url.pathname === '/undone') return ok(undone)
    if (url.pathname === '/applied') return ok(applied)
    if (url.pathname === '/nofull') return ((noFull = true), ok({ noFull }))
    if (url.pathname === '/full') return ((noFull = false), ok({ noFull }))
    if (url.pathname === '/omni') return ((omni = url.searchParams.get('on') !== '0'), ok({ omni }))
    if (url.pathname === '/viz') return ((vizMark = url.searchParams.get('on') !== '0'), ok({ viz: vizMark }))
    if (url.pathname === '/novault') return ((vault = false), ok({ vault }))
    if (url.pathname === '/vault') return ((vault = true), ok({ vault }))
    if (url.pathname === '/engine') return ((engine = url.searchParams.get('id') ?? 'claude'), ok({ engine }))
    if (url.pathname === '/notlan') return ((notLan = true), ok({ notLan }))
    if (url.pathname === '/lan') return ((notLan = false), ok({ notLan }))
    if (url.pathname === '/old') return ((old = true), ok({ old }))
    if (url.pathname === '/new') return ((old = false), ok({ old }))
    if (url.pathname === '/wants') return ok(wanted)
    if (url.pathname === '/mids') return ok(mids)
    if (url.pathname === '/used') return ((reportUsed = url.searchParams.get('on') !== '0'), ok({ reportUsed }))
    if (url.pathname === '/grant') return ((noFull = false), ok({ noFull }))
    if (url.pathname === '/agent-ms') return ((agentMs = Number(url.searchParams.get('ms') ?? 3000)), ok({ agentMs }))
    if (url.pathname === '/agent-cut') {
      for (const [dev, list] of fakeAgents) fakeAgents.set(dev, cutRunning(list, Date.now()))
      return ok({ cut: true })
    }
    if (url.pathname === '/confirm-ms') return ((confirmMs = Number(url.searchParams.get('ms') ?? 120_000)), ok({ confirmMs }))
    res.writeHead(404)
    res.end()
  })()
})

await up()
control.listen(Number(process.env.CN_FAKE_MAC_CONTROL || 0), '127.0.0.1', () => {
  const c = control.address()
  console.log(`READY ${port} ${typeof c === 'object' && c ? c.port : 0} ${name}`)
})
const quit = () => void down().then(() => process.exit(0))
process.on('SIGTERM', quit)
process.on('SIGINT', quit)
