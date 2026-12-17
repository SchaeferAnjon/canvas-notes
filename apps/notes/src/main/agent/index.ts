/**
 * AI 浮窗的主进程这一半：选引擎、跑一轮对话（边生成边发给界面）、给 AI 动手的 MCP 工具、
 * 把这一轮 AI 改的文件做成一次只含 AI 改动的提交。AI 对话和读 PDF 的问答都走 runAgentTurn。
 *
 * 一轮里 AI 第一次改某个文件前，先把这个文件里用户没提交的字单独提交（和 ai:change 一样），
 * 这样 AI 的那次提交里只有 AI 的改动，撤回才不会带走用户的字。
 *
 * 全能模式（2026-11-19，默认开，AI 输入框下面一键切换、两处共用）：AI 能自己写文件、跑命令（engines.ts），
 * 改了库里哪些文件我们事先不知道：这一轮开始先把用户没提交的字提交掉，结束时库里新冒出来的改动就是这一轮的，
 * 和我们工具改的一起提交成「AI：…」（编辑器自己存的字、软件自己写的不算，除非监听看到外面又改了它）。
 */
import { app, type BrowserWindow, dialog, ipcMain, shell, type WebContents, webContents } from 'electron'
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { findLost, knownSessions } from './recover'
import { readFile, rename } from 'node:fs/promises'
import { basename, isAbsolute, join, resolve, sep } from 'node:path'
import { type AiWrote, aiWroteHead, blockKeys, chatLink, decodeNote, encodeNote, wrapInsert, wrapNewBlocks } from '@cn/format'
import * as git from '@cn/git'
import { createHash } from 'node:crypto'
import { type ActTally, actScope, noTally } from '../../shared/ai-act'
import { type AgentContext, type AiAct, type AiActArea, type AiEvent, type AskChoice, type AskRisk, type BridgeOp, type ChatSide, type EngineId, type EngineInfo, PARALLEL_MAX, type SideTurnRequest, type StoredMsg, type TurnRequest, type TurnResult } from '../../shared/agent'
import type { AiCommitFailed, CommitInfo } from '../../shared/api'
import { commitErrorText } from '../../shared/git-errors'
import { type AiFeature, type AiPick, type AiPrefs, CLAUDE_DEFAULT, FEATURES, fitPick, MODEL_ID, type ModelOption, pickLabel, resolvePick, type SubAgent } from '@cn/ai-engines/shared'
import { problemText } from '@cn/ai-engines/shared'
import { usesOf } from '../../shared/ai-logo'
import { checkMaterials, withMaterials } from '../../shared/materials'
import { ALL_IDS, API_DEFAULT, type CliId, isApi, isCli, isLocal, KEY_JUDGE, KEY_PAGE, LOCAL_SITE, preferModel } from '@cn/ai-engines/shared'
import { cancelClaudeLogin, claudeLoggedIn, installClaudeCode, loginClaudeCode } from './cc-setup'
import { installCli, InstallFailed } from './cli-install'
import { aiErrorCode, BROKEN, NOT_LOGGED_IN } from '../../shared/ai-errors'
import { type ConfigStamp, createInbox, engineConfigStamp, type HostInbox, lastLine, PERMISSION_TOOL, runProc, stampChanged } from '@cn/ai-engines'
import { canInterject, canInterjectImages } from '@cn/ai-engines/shared'
import { imageNames } from '@cn/ai-chat/materials'
import { apiKey, apiKeyTail, bundledOpencode, initSources, localFound, probeAll, removeKey, setKey, sourceModels, sourceReady } from './sources'
import { BRAND } from '../../shared/brand'
import { t, tIn } from '../../shared/i18n'
import { BOLD_RULE, MATH_RULE, PRE_MARK } from '../../shared/reading'
import { CITE_FIND, CITE_RULE, notesLine } from '../../shared/cite-rule'
import { listEntries } from '../files'
import { logActivity } from '../activity'
import type { Vault } from '../vault'
import type { Size } from './board-ops'
import { describeContext } from './context'
import { type AgentBook, agentBook, brokenHint, checkCli, checkNow, type CliFound, COMMAND, createEngines, type Engine, type EngineImage, type EngineLaterReply, type EngineOutcome, type EngineRun, type EngineStep, engineState, forgetChecks, INSTALL_HINT, LABELS, loadShellPath, locateCli, pickedCli, refreshAll, sessionOf, setCustomCli, sideTurnPrompt, startEngineWatch, updateNow, watching, whereOf } from '@cn/ai-engines'
import { fakeCodexModels, fakeEngine } from './fake-engine'
import { pastedImages } from '../pasted'
import { type McpServer, startMcpServer, type ToolSpec } from './mcp-server'
import { readingChats, readingRows } from '../reading/chats'
import type { ChatSummary, ConvoRow, ConvPages } from '../../shared/ai-chats'
import { checkTarget } from '../../shared/ai-note'
import { AgentStore } from './store'
import { fixLinks, type MissingLink } from './links'
import { cardPerPara, type MoveAsk, runTool, stepLabel, stepPaths, type ToolHost, toolLabel, toolSpecs, type WebAsk, type WebOpts } from './tools'
import { pageFor, WEB_PAGE_SAID, type WebPageId, type WebSeen } from '../../shared/web-pages'
import * as vops from './vault-ops'
import { aiBlockLine, figDirLine, langTail, modeLine, NO_REMIND_RE } from './modes'
import { AI_BLOCK_RULE, EXPLAIN_RULE, FIG_RULE, MODES_FOLLOW_RULE, MODES_RULE, TODO_REMIND_RULE, withRules } from '../../shared/prompts'
import { VAULT_RULES_PATH, vaultRulesText } from '../../shared/vault-rules'
import { ensureVaultRules, vaultRulesNow } from '../vault-rules'
import { followUser } from './follow'
import { systemVersion } from './version'
export { systemVersion } from './version'
import { memoryRule } from '../../shared/personal'
import { personalHead, personalSettings, promptNow, setChatsSearch } from '../personal'
import { isMemoryTool, memoryLabel, memorySpecs, runMemoryTool } from './memory-tools'
import type { Feature } from '../../shared/personal'
import type { AnswerUsed, Remembered } from '@cn/ai-chat/host'
import * as web from './web'
import { fragmentUrl } from '../../shared/web-link'
import { clipMarkdown } from '../../shared/layout'
import { atomicWrite, ChangedOutsideError, type FileStamp, readStamped } from '@cn/atomic'
import { remindNewTimed } from '@cn/tasks'
import { contentStepGate, type StepConfirm, stepGate } from './step-gate'
import { type ContentHit, forgetAsked, hitAsk, hitLabel, passAsked, passAskedKeys, toolHit } from './content-gate'
import { inkBlocksToRead, inkReader, readInkTextAs } from '../ink-text'
import { takenOnBoard } from './board-ink'
import { contentWithInk } from '../note-content'
import { vaultMoves } from '../mobile-ai/danger'
import { aiTurnBegin, setAgentHeld } from '../bulk'
import { pluginTool, pluginTools } from '../plugins/ai-tools'

export { attachWeb, markedClips, unmarkClips } from './web'
export { langTail, modeLine, MODES_RULE } from './modes'

const FAKE = () => process.env.CN_AI_FAKE === '1'
const IDS: EngineId[] = ALL_IDS

/**
 * AI 对话的系统提示：骨架（你是谁、工具怎么用）+ 登记表里的几段（shared/prompts.ts）。讲解的写法、出图能在设置 › 个性化里改、关（explain、fig 传进来的是现在生效的那份），
 * 记忆的规矩跟着记忆的开关（shared/personal.ts 的 memoryRule）。AGENT_SYSTEM 是全照默认拼出来的那一份（测试、对照用）
 */
export const agentSystemWith = (explain: string, fig: string, memory = '') =>
  withRules(
    // ui-text-keep：写给 AI 的提示词，不在界面上
    `你是 ${BRAND.name} 笔记软件里的助手，帮一个人整理和写作自己的笔记。库目录就是你的工作目录，里面是普通 md 文件（白板也是 md：卡片写在 <!-- card --> 注释后面）。

你能直接操作这个软件（canvas 这组工具）：
- 笔记和文件夹（note_*、folder_create）：新建笔记（指定文件夹、标题、正文）、整篇改写或在末尾加一段、改名、删到废纸篓（连同只有它在用的附件）、新建文件夹；note_move 把库里任何文件（笔记、文件夹、PDF、HTML、图片和别的附件）挪进别的文件夹，整理时把整张清单一次传进去。改名、挪动时库里的链接跟着改，开着的编辑器跟着刷新。
- 网页（web_*）：在右栏的内置浏览器里打开网址、读页面文字和链接、点击、输入、滚动、把选中的字或整页剪进收件箱。
- 白板（board_*）：列出卡片和列、加卡片、改卡片内容、挪位置、放进列、连线、按网格或按列排整齐。改之前先 board_list 拿到 id。
- 文档（doc_*）：读当前文档、在光标处插入、替换选中的字。
- notes_list、note_read 看库里有哪些笔记、文件夹，读一篇。

${MODES_RULE}

规矩：
- 用户在看网页就用 web_*，在白板上就用 board_*，在文档里就用 doc_*；每条消息开头写着用户现在在看什么。
- 新建、改名、删掉库里的笔记优先用 canvas 这组工具（链接、附件、开着的编辑器跟着走）；挪库里的文件和文件夹一律用 note_move，全能模式开着也不要用 mv、git mv（那样别的笔记里的链接、读 PDF 笔记、读到哪不跟着改）。全能模式下别的事可以直接写文件、跑命令。不管怎么改，这一轮结束软件把库里的改动提交一次，用户能一键撤回，所以直接做，不用先问。
- 不管用哪种办法改了库里的文件（canvas 工具、自己写文件、跑命令），开着的编辑器当场换成新内容，用户正在打的字会合并进来，不用叫用户关掉标签再打开。
${AI_BLOCK_RULE}
${TODO_REMIND_RULE}
- 做完用一两句话说做了什么。回答用哪种语言照每条消息开头的【语言】；平实、直接，不客套。不编造笔记里没有的事。
- ${MATH_RULE}
- ${BOLD_RULE}
- 他问的这一问要讲的主要不是他正在看的网页、视频、文档本身写了什么，而是读懂它要的、它外面的基础知识（大 O 复杂度怎么算、自注意力一般怎么算、某个数学工具、领域常识），在回答最后单独一行写 ${PRE_MARK}；讲眼前这份内容本身的、帮他整理和改笔记的都不写。
${memory ? `${memory}\n` : ''}
${CITE_RULE}
${CITE_FIND}`,
    explain,
    fig,
  )

export const AGENT_SYSTEM = agentSystemWith(EXPLAIN_RULE, FIG_RULE)

/**
 * 跟着这台电脑走时附加在 Claude Code 自己系统提示后面的那一段（task-yt3kj）：只留右栏专用的（你在哪、canvas 工具、两种模式、
 * 派子 Agent、记忆、讲解和出图这两段能改的默认）。库里文件的格式和安全挪进库规则（shared/vault-rules.ts，Claude Code 自己读
 * 库里的 .claude/rules/canvas-notes.md）；说话方式照用户自己的规矩，这里不写
 */
export const agentAppendWith = (explain: string, fig: string, memory = '') =>
  withRules(
    // ui-text-keep：写给 AI 的提示词，不在界面上
    `你现在在 ${BRAND.name} 笔记软件的右栏里回答：你写的字显示在右栏，用户在问他笔记里的事。工作目录是他的库（普通 md 文件），库里文件的格式和安全照库规则（${VAULT_RULES_PATH}）。用户自己的规矩照常适用；其中写给终端里干活的部分（开任务、写交付页这些），照它本来的条件判断，不因为在这里就多做。

你能直接操作这个软件（canvas 这组工具）：
- 笔记和文件夹（note_*、folder_create）：新建、改写或在末尾加一段、改名、删到废纸篓、新建文件夹；note_move 把库里任何文件挪进别的文件夹（链接跟着改），整理时把整张清单一次传进去。
- 网页（web_*）：在右栏的内置浏览器里打开网址、读页面、点击、输入、滚动、剪进收件箱。
- 白板（board_*）：列出卡片和列、加卡片、改卡片、挪位置、放进列、连线、排整齐。改之前先 board_list 拿到 id。
- 文档（doc_*）：读当前文档、在光标处插入、替换选中的字。
- notes_list、note_read 看库里有哪些笔记，读一篇。
用户在看网页就用 web_*，在白板上就用 board_*，在文档里就用 doc_*；每条消息开头写着用户现在在看什么。

${MODES_FOLLOW_RULE}
- 他问的这一问要讲的主要不是他正在看的网页、视频、文档本身写了什么，而是读懂它要的、它外面的基础知识，在回答最后单独一行写 ${PRE_MARK}；讲眼前这份内容本身的、帮他整理和改笔记的都不写。
${memory ? `${memory}\n` : ''}
${CITE_FIND}`,
    explain,
    fig,
  )

/**
 * 现在生效的那一份（每一问现取：设置 › 个性化改了、关了下一问就用上）。跟着这台电脑走（follow.ts）时：Claude Code 只附加 agentAppendWith，
 * 库规则它自己读；读不到库里 .claude/rules 的几家（Codex、Gemini、OpenCode、API）把库规则正文放在前面，同一份文件
 */
export function agentSystem(engine: EngineId = 'claude', rules = ''): string {
  const s = personalSettings().memory
  if (!followUser()) return agentSystemWith(promptNow('explain'), promptNow('fig'), memoryRule(s))
  const own = agentAppendWith(promptNow('explain'), promptNow('fig'), memoryRule(s))
  return engine === 'claude' || !rules ? own : `${vaultRulesText(rules)}\n${own}`
}


/**
 * AGENT_SYSTEM 改过就加一：Claude Code 接着聊时一直用会话第一次的系统提示（--system-prompt-snapshot），
 * 版本对不上的会话不再接着聊，开新会话、补上最近几轮（2：全能模式、笔记和文件夹那组工具；3：改了开着的文件编辑器当场换；
 * 4：回答的语言照每条消息开头的【语言】，task-zojmg；5：往笔记里新加的段落写成 [!ai] 块，头一行照每条消息开头的【AI 块】，task-dtc34；
 * 6：提到库里的东西写成链接，路径照每条消息开头的【库里的笔记】，task-3e53q；7：讲眼前内容外的前置知识时回答末尾标〔前置知识〕，功能小三件；
 * 8：带钟点的待办默认写 🔔 准时，待办默认提醒；9：提到库里的笔记写成 [[笔记名]] 双链，task-r79us；
 * 10：讲解分步说人话、讲几何流程对比时回答里画图，task-5rk3i；11：图里排公式调用软件自带的 KaTeX，task-5rk3i）
 */
export const AGENT_VERSION = 11

/**
 * 引擎表（共用包 @cn/ai-engines 的 createEngines，ParaRead 用同一个）：Key、本机模型、自带 OpenCode 从 sources.ts 来；
 * 假 AI（CN_AI_FAKE=1）换假引擎、演命令行在哪（CN_AI_FAKE_CLI），Codex 给一份固定的模型
 */
const engines = createEngines({
  key: apiKey,
  keyTail: apiKeyTail,
  opencode: bundledOpencode,
  sourceReady,
  sourceModels,
  fake: (id) => (FAKE() ? fakeEngine(id) : null),
  fakeCli: (id) => (REAL_FIND() ? undefined : fakeFound(id)),
  fallbackModels: (id) => (id === 'codex' && FAKE() ? fakeCodexModels() : []),
  changed: () => send('ai:prefs:changed'),
})

/** 读 PDF 边读边问也用同一组引擎（同一个进程、同一个假引擎） */
export const engine = (id: EngineId): Engine => engines.engine(id)

/** 这一轮：记下 AI 改了哪些文件 */
interface Turn {
  /** 用户这一问说了不要提醒：新建的带钟点的待办不补 🔔 准时 */
  noRemind: boolean
  /** AI 这一轮写进去、但不包成「AI 写的」块的几块（块的键，blockKeys）：手写转成文字的卡是用户自己写的字（task-276m4，设计稿 A「这张卡不画成 AI 块」） */
  plain?: Set<string>
  /** 外圈、提示条和「停下」认的编号：AI 对话是消息编号，读 PDF 是负的问答编号（两边的消息编号可能撞上） */
  id: number
  engine: EngineId
  touched: Map<string, string>
  /** 已经先提交过用户的字的文件 */
  checked: Set<string>
  /** 这一轮动过手的地方（白板、文档、网页）：界面上画流光和提示条，做完收起（DESIGN.v3 2.3） */
  acts: Set<AiActArea>
  /** 其中整块亮着的（四边一道光、顶上提示条）；只亮一处的（只加一张卡）不在这里 */
  whole: Set<AiActArea>
  /** 我们的写笔记工具这一轮往哪几篇里写过 md（落盘前已经改好链接，linkTurn 只看还有哪些找不到） */
  linked: Set<string>
  /** 这一轮亮过的网页（右栏 right，中间栏、分屏那一格是它标签的 id）：每页第一次动手发 start（webGlow） */
  webLit: Set<string>
  /**
   * 这一轮改到的每一篇（文档工具、命令行写盘、监听看到的）：每篇发一次 start，开着它的那一格（文档看法、白板看法）四边亮、顶上「AI 正在改这篇」；
   * 'doc'：只是白板工具改的（白板那一格自己画整块或那张卡，只亮文档看法那一格），后来又被别的改了再发一次不带 docOnly 的
   */
  docs: Map<string, 'all' | 'doc'>
  /** 正在跑的白板工具（board_*）有几个：这时写的那一篇白板那一格自己画 */
  boardTools: number
  /** 这一轮做了多少：做完时「整理好了 · 挪了N张卡」、停下时「做完的N步留着」 */
  tally: ActTally
  /** 用户按了停下（esc、提示条「停下」、发送键）：一长串的下一步不做了 */
  signal: AbortSignal
  /** 全能模式：AI 自己的工具改了库里什么，这一轮结束看库里多出来的改动 */
  omni: boolean
  /** 这一轮里软件自己写过的（编辑器存字、剪藏、速记）：不算 AI 改的，除非监听看到外面又改了它 */
  own: Set<string>
  /** 这一轮里监听看到在外面改了的（AI 自己写的、跑命令改的） */
  external: Set<string>
  /** 这一轮改名、挪动了的：新路径 → 旧路径（改动预览里一行写「旧 → 新」） */
  moved: Map<string, string>
  /** 这一轮 note_move 已经挪了几样（用户没看过清单的）：再挪就到 6 样的先问用户（task-6uzxt） */
  movedN: number
  /** 全能模式：命令行自己的写文件、改文件那几步点了名的库里文件 */
  named: Set<string>
  /**
   * 全能模式：这一轮跑过命令、开过子 Agent 这类说不清改了哪些文件的步骤。没跑过时，库里多出来的改动只算点了名的；
   * 跑过就分不清（命令能改任何文件），都算这一轮的
   */
  shell: boolean
  /** 这一轮开始前就有、开始时没提交上（锁一直不放）的改动：不算 AI 的，结束时先单独提交 */
  before: Set<string>
  /** 这一轮往库里的笔记写过字（发过 wrote）：结束时也发 end，那一段下面「AI 在写这一段」跟着收 */
  wrote: boolean
  /**
   * AI 对话（不是读 PDF）：AI 往笔记里新加的整段一律包成 [!ai] 块（task-dtc34），头上写哪家哪个模型、链回这段对话；
   * 我们的工具插的当场包，AI 自己改文件的这一轮结束补包（wrapTurn）
   */
  aiWrote?: AiWrote
  /** 这一轮里库里笔记的每一版（按先后）：own 是软件写的（编辑器存用户打的字），不是的是 AI 写的；补包时认出用户这一轮自己打的整段 */
  trail: { path: string; own: boolean; text: string }[]
  /** 这一轮开始的时刻（毫秒）：结束时这一轮的改动已经被别的提交带走了，认那次提交是不是这一轮开始以后的 */
  startedAt: number
  /** 这一轮 AI 记下的记忆（memory_add）：答完放进结果，回答下面「已记住：……」带撤销 */
  remembered: Remembered[]
  /** 记忆记的是从哪来的（「对话《随手记》」「读 PDF《第 3 周》」） */
  from?: string
  /** 字和步骤发给界面（AI 对话：ai:event；读 PDF：reading:event） */
  emit(e: AiEvent): void
  /** 这一轮操纵过的网页：不给 page 的下一下接着用它（agent/index.ts webFor） */
  web?: WebContents
  /**
   * 手机全能模式：从 iPhone / iPad 来的这一轮。要点头的那几下（删文件、推送、发消息、提交表单、上传、付款、登录、跑改库外东西的命令）
   * 先在手机上问、等回话（两分钟没回当「不要」）；Mac 右栏那种「先在对话里问一句、下一轮再做」的问法这一路不用
   */
  confirm?: PhoneConfirm
  /** 后台子 Agent 那一段（bgTurn）：是哪段对话的 */
  bg?: string
}

/** 手机上点头：id 是步骤行的编号（ask 那一帧换掉同一个 id 的那一行），label 是「等你点头：…」 */
export type PhoneConfirm = StepConfirm

/** 手机上没点头时交给 AI 的话（不翻：给 AI 的工具结果） */
const PHONE_NO = '用户在手机上没同意（点了「不要」，或者两分钟没回），这一步没做。别再试这一步，也别换个办法做同一件事；照实告诉他没做。'

/** 没点头时交给 AI 的话：宿主自己的说法（画布今日在对话里问，不是手机），不给是手机那句 */
const noText = () => host?.no ?? PHONE_NO

/** 存一下编辑器里没存的字：窗口关着（手机那一路，软件还在跑）就不用存 */
const saveAll = () => (deps.win() ? bridge('saveAll') : Promise.resolve())

export interface AgentDeps {
  win(): BrowserWindow | null
  vault(): Vault | null
  /** 文件挪了、改了名：读 PDF 的本机进度跟过去（AI 对话的对话由这里自己跟） */
  moved?(root: string, from: string, to: string): void
}

let store: AgentStore
/** 正在答的每一轮（AI 对话、读 PDF） */
const liveTurns = new Set<Turn>()
/** 答完了、正在提交、还没告诉界面做完（end）的那几轮 */
const closing = new Set<Turn>()
/** 每一轮自己的令牌 → 那一轮（Claude Code 一轮一个进程，令牌写在那一轮的配置文件里；后台子 Agent 在跑、进程常驻时下一问接着用它那一个） */
const byToken = new Map<string, Turn>()
/** Codex、Gemini、OpenCode 的进程一直开着、令牌在起进程时给：一家一个令牌，算在这家正在答的最新那一轮上 */
const engineTokens = new Map<EngineId, string>()
let mcp: McpServer | null = null
let deps: AgentDeps
/** 别的软件借这一套跑时（hostAgent，画布今日）：留哪几样工具、宿主自己的工具、步骤行的说法；画布笔记自己跑时是 null */
let host: AgentHost | null = null

function send(channel: string, ...args: unknown[]) {
  deps.win()?.webContents.send(channel, ...args)
}

/** AI 动手看得见：告诉界面开始动哪一块、去拿哪几样、做完了 */
function act(e: AiAct) {
  send('ai:act', e)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 等 ms，按了停下就不等了 */
async function wait(ms: number, signal: AbortSignal) {
  const end = Date.now() + ms
  while (Date.now() < end && !signal.aborted) await sleep(Math.min(40, end - Date.now()))
}

/**
 * 每拿一样东西的节奏（DESIGN.v3 2.3）：指针移过去 0.55 秒，到了那样东西外圈亮约 0.5 秒（这时候改、卡片滑过去），再拿下一样。
 * 一长串时每步短一点，几十张卡也在十来秒里排完；grab 是指针走的时间，settle 是外圈亮着、卡片滑过去的时间
 */
function pace(of = 1): { grab: number; settle: number } {
  const step = Math.max(450, Math.min(1100, 12000 / Math.max(1, of)))
  return { grab: Math.round(step * 0.55), settle: Math.round(step * 0.45) }
}

/** 软件的强调色（网页里的 AI 指针、剪下的竖线跟着主题） */
async function accent(): Promise<web.AccentColors> {
  return bridge<web.AccentColors>('accent').catch(() => ({ acc: '#8a63d2', accBg: '#8a63d2', accOn: '#fff', ring: 'rgba(138,99,210,.4)' }))
}

function needVault(): Vault {
  const v = deps.vault()
  if (!v) throw new Error('未打开库')
  return v
}

// ---------- 请界面做事（编辑器、标签、右栏只有界面拿得到） ----------

let callSeq = 0
const calls = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }>()

/** ms：等界面多久（AI 剪之前弹选择框问用户：等他选，十分钟） */
export function bridge<T>(op: BridgeOp, arg?: unknown, ms = 30_000): Promise<T> {
  const win = deps.win()
  if (!win) return Promise.reject(new Error('窗口已关闭'))
  const id = ++callSeq
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      calls.delete(id)
      reject(new Error('应用界面没有响应'))
    }, ms)
    calls.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
    win.webContents.send('ai:call', id, op, arg)
  })
}

/** AI 剪的一段写进这个网站配对的那篇末尾（剪藏去处）；开着的编辑器照外部改动合进来 */
async function appendClip(v: Vault, path: string, md: string): Promise<string> {
  const cur = await v.read(path)
  const r = await v.write(path, cur.text.replace(/\n*$/, '\n\n') + md + '\n', cur.text)
  if (!r.ok) throw new Error(`《${path.split('/').pop()!.replace(/\.md$/i, '')}》已在外部修改，请重新剪藏`)
  return path
}

// ---------- 工具落到哪里 ----------

/** 这次工具调用是哪一轮的：带着那一轮自己的令牌来的就是它；一家一个令牌的，算在这家正在答的最新那一轮上 */
function turnOf(token: string): Turn {
  const own = byToken.get(token)
  if (own) return own
  const id = [...engineTokens].find(([, t]) => t === token)?.[0]
  const t = id ? [...liveTurns].reverse().find((x) => x.engine === id) : undefined
  if (!t) throw new Error('现在没有正在进行的对话')
  return t
}

/**
 * 谁在写库里哪个文件（AI 对话同时跑）：库里相对路径 → 那一轮，到那一轮做完（提交完）才放。
 * 同一个文件同一时间只让一段对话写：另一段要写它时等着，步骤里写「等另一段对话改完《X》」，停下了就不等了
 */
const writers = new Map<string, Turn>()
/** 等着写的那几轮（放了一个文件就叫醒它们再看一遍） */
const writeWaits = new Set<() => void>()
let waitSeq = 0

/** 这个文件现在归别的一轮写（那一轮还在答或还在提交）：是哪一轮 */
function writerOf(t: Turn, path: string): Turn | null {
  const w = writers.get(path)
  return w && w !== t && (liveTurns.has(w) || closing.has(w)) ? w : null
}

/** 正在等着写的那几轮各在等哪个文件（两段互相等对方的文件时不再等，各写各的） */
const waitingFor = new Map<Turn, string>()

/** t 等 path 会不会转一圈等回自己（A 拿着甲等乙、B 拿着乙等甲） */
function circular(t: Turn, path: string): boolean {
  const seen = new Set<Turn>()
  for (let w = writerOf(t, path); w && !seen.has(w); ) {
    seen.add(w)
    const next = waitingFor.get(w)
    if (next === undefined) return false
    const by = writers.get(next)
    if (by === t) return true
    w = by && by !== w ? by : null
  }
  return false
}

/** 这一轮要写这个文件：别的一轮正写着就等它做完（步骤行写着在等谁），然后归这一轮写到做完 */
export async function claimWrite(t: Turn, path: string) {
  if (!writerOf(t, path)) return void writers.set(path, t)
  const id = `${t.id}-wait-${++waitSeq}`
  const label = `等另一段对话改完《${basename(path).replace(/\.md$/i, '')}》`
  t.emit({ type: 'tool', id, label, status: 'run', paths: [path] })
  waitingFor.set(t, path)
  try {
    while (writerOf(t, path) && !t.signal.aborted && !circular(t, path))
      await new Promise<void>((r) => {
        const done = () => {
          writeWaits.delete(done)
          t.signal.removeEventListener('abort', done)
          r()
        }
        writeWaits.add(done)
        t.signal.addEventListener('abort', done)
      })
  } finally {
    waitingFor.delete(t)
  }
  t.emit({ type: 'tool', id, label, status: t.signal.aborted ? 'err' : 'ok', ...(t.signal.aborted ? { detail: '停下了' } : {}), paths: [path] })
  if (t.signal.aborted) throw Object.assign(new Error('停下了'), { name: 'AbortError' })
  writers.set(path, t)
}

/** 这一轮做完：它写的文件都放开，叫醒等着的 */
function releaseWrites(t: Turn) {
  for (const [p, w] of writers) if (w === t) writers.delete(p)
  for (const r of [...writeWaits]) r()
}

/** 这个文件是别的一轮（还在答、还在提交）认领了的：它的锁、它点了名写的、它改了的 */
function othersFile(t: Turn, path: string): boolean {
  if (writerOf(t, path)) return true
  // 后台子 Agent 那一段还认领它在跑时外面改的（开始前就没提交的不算）
  for (const o of [...liveTurns, ...closing]) if (o !== t && (o.named.has(path) || o.touched.has(path) || (o.bg && o.external.has(path) && !o.before.has(path)))) return true
  return false
}

/** 第一次改这个文件前：别的一段对话在写它就等着；用户没提交的字先单独提交 */
async function beforeEdit(t: Turn, path: string) {
  await claimWrite(t, path)
  if (t.checked.has(path)) return
  t.checked.add(path)
  const v = needVault()
  const pending = (await git.status(v.root)).filter((s) => s.path === path)
  if (pending.length) await git.commitPaths(v.root, [path], git.describeChanges(pending))
}

/**
 * 宿主自己的工具要写库里的一篇（MeetCaption 往上课记录末尾加问答、待办）：write 拿到这篇现在的字、返回新的字，
 * 照我们自己的工具那样先等别的对话写完、用户没提交的字先提交，写完算进这一轮（结束时一起提交成「AI：…」、能撤回）。
 * turn 是 extra.call 给的那一轮的编号
 */
export async function hostWrite(turn: number, path: string, write: (text: string | null) => string): Promise<void> {
  const t = [...liveTurns].find((x) => x.id === turn)
  if (!t) throw new Error('这一轮已经结束了')
  const v = needVault()
  await beforeEdit(t, path)
  const abs = v.abs(path)
  const had = await readFile(abs, 'utf8').then(
    (s) => s,
    (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null
      throw e
    },
  )
  await atomicWrite(abs, write(had))
  if (!t.touched.has(path)) t.touched.set(path, had === null ? '新' : '改')
}

/** 库里的笔记、文件夹挪了改了名：开着的标签、编辑器跟过去，读 PDF 的进度、这里的 AI 对话跟过去 */
function movedFiles(root: string, from: string, to: string) {
  moveChatPlace(root, from, to)
  deps.moved?.(root, from, to)
}

/** 删到废纸篓（测试把「废纸篓」换成临时文件夹，不往用户真的废纸篓里放） */
async function toTrash(abs: string) {
  const dir = process.env.CN_TRASH_DIR
  if (dir) await rename(abs, join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${abs.split('/').pop()}`))
  else await shell.trashItem(abs)
}

/**
 * 改名、挪动碰过的路径在改动预览里那一列写什么：它自己（旧的、新的路径，文件夹里的、附件文件夹里的）写「改名」或「移动」，
 * 链接跟着改了的那几篇写「改」（小文件改了开头那行，Git 认不出是改名，旧路径、新路径各占一行）
 */
function movedKind(moves: { from: string; to: string }[], kind: string) {
  const strip = (p: string) => p.replace(/\.md$/i, '')
  const own = moves.flatMap((r) => [r.from, r.to]).flatMap((p) => [p, `附件/${strip(p)}`])
  return (p: string) => (own.some((d) => p === d || p.startsWith(d + '/')) ? kind : '改')
}

/** 这一步碰过的路径记进这一轮（结束时一起提交）：kind 是改动预览里那一列（新、改、改名、移动、删） */
function touch(t: Turn, paths: string[], kind: (p: string) => string) {
  for (const p of paths) t.touched.set(p, kind(p))
}

/**
 * 改名、挪动：碰过的路径里，新的那个（文件夹里每一篇、附件文件夹里每一个）对上旧的那个，记成新 → 旧；
 * 前面已经挪过一次的（先改名再挪）接着记最早的旧路径
 */
function noteMoves(t: Turn, r: { from: string; to: string; touched: string[] }) {
  const strip = (p: string) => p.replace(/\.md$/i, '')
  const pairs: [string, string][] = [
    [r.to, r.from],
    [`附件/${strip(r.to)}`, `附件/${strip(r.from)}`],
  ]
  for (const p of r.touched) {
    for (const [to, from] of pairs) {
      const old = p === to ? from : p.startsWith(to + '/') ? from + p.slice(to.length) : null
      if (old === null || old === p) continue
      t.moved.set(p, t.moved.get(old) ?? old)
      t.moved.delete(old)
    }
  }
}

function hostFor(t: Turn): ToolHost {
  return {
    ...(t.aiWrote ? { wrote: t.aiWrote } : {}),
    context: () => bridge<AgentContext>('context'),
    listNotes: () => needVault().list(),
    links: (base, text, keep) => (t.linked.add(base), fixLinks(needVault().root, base, text, keep)),
    readNote: async (path) => {
      await saveAll()
      const v = needVault()
      return (await v.read(vops.relPath(v, path, 'path'))).text
    },
    content: async (path) => {
      await saveAll()
      const v = needVault()
      return contentWithInk(v, vops.relPath(v, path, 'path'))
    },
    // 手写转成文字（task-276m4）：和白板上点「转成文字」同一个识别（main/ink-text.ts）；这一轮停下（esc）时识别也停
    ink: {
      blocks: async (path, groups) => {
        await saveAll()
        const v = needVault()
        return inkBlocksToRead(v, vops.relPath(v, path, 'path'), groups)
      },
      read: async (path, groups, key) => {
        const v = needVault()
        const r = await readInkTextAs(key, v, { notePath: vops.relPath(v, path, 'path'), groups }, t.signal)
        return { text: r.text, by: r.by, sig: r.sig }
      },
      // 转出来的卡是用户自己写的字，这一轮结束不包成「AI 写的」块
      plain: (before, after) => {
        const was = blockKeys(before)
        t.plain ??= new Set()
        for (const k of blockKeys(after)) if (!was.has(k)) t.plain.add(k)
      },
      // 白板上那张「正在转换…」的卡：路径换成库里的相对路径（白板认的是它）
      pending: (e) => {
        const v = needVault()
        send('ink:pending', { ...e, path: vops.relPath(v, e.path, 'path') })
      },
      engine: () => {
        const r = inkReader()
        return r.kind === 'ai' ? { id: r.pick.engine, label: LABELS[r.pick.engine] } : { label: r.label }
      },
      taken: (path) => {
        const v = needVault()
        return takenOnBoard(v, vops.relPath(v, path, 'path'))
      },
    },
    async editNote(path, change) {
      const v = needVault()
      const rel = vops.relPath(v, path, 'path')
      await saveAll()
      await beforeEdit(t, rel)
      const cur = (await v.read(rel)).text
      const next = change(cur)
      if (next === cur) return
      aiWriting.add(rel)
      const r = await v.write(rel, next, cur).finally(() => aiWriting.delete(rel))
      if (!r.ok) throw new Error('文件刚被改过，再试一次')
      if (!t.touched.has(rel)) t.touched.set(rel, '改')
      // 主进程写的，监听不到；打开着这篇的编辑器要收到，按外部改动合并（先说是 AI 写的：新的字一点点长出来，task-6kun1）
      wroteNote(t, rel)
      send('note:changed', rel, next)
    },
    measure: (path) => bridge<Record<string, Size>>('measure', path),
    async grab(path, ids, of) {
      // 白板不在屏幕上（用户换了标签、AI 在改别的白板）：不画也不等
      if (t.signal.aborted || !(await bridge<boolean>('onScreen', path).catch(() => false))) return
      const ms = pace(of).grab
      act({ turn: t.id, kind: 'grab', area: 'board', path, ids, ms })
      await wait(ms, t.signal)
    },
    // 只加一张卡：只亮那一张（这一轮已经整块亮着时不用，指针去拿它时外面跑一圈就够）
    spot(path, ids) {
      if (!t.whole.has('board')) act({ turn: t.id, kind: 'spot', area: 'board', path, ids })
    },
    tally(k, n = 1) {
      t.tally[k] += n
    },
    async settle(path, of) {
      if (t.signal.aborted || !(await bridge<boolean>('onScreen', path).catch(() => false))) return
      await wait(pace(of).settle, t.signal)
    },
    stopped: () => t.signal.aborted,
    vault: {
      folders: () => vops.listFolders(needVault()),
      async create(folder, title, text) {
        const v = needVault()
        const r = await vops.createNote(v, folder, title, text)
        touch(t, r.touched, () => '新')
        send('files:changed')
        return r.path
      },
      async rename(path, name) {
        const v = needVault()
        await saveAll()
        const r = await vops.renamePath(v, opsDeps(v), path, name)
        touch(t, r.touched, movedKind([r], r.folder ? '移动' : '重命名'))
        noteMoves(t, r)
        await bridge('moved', { from: r.from, to: r.to }).catch(() => undefined)
        send('files:changed')
        return r
      },
      async move(list, confirmed) {
        const v = needVault()
        await saveAll()
        const asks = await vops.checkMoves(v, list)
        // 一轮要挪 6 样或更多（这一轮已经挪了的也算）：先问用户；用户看过清单、同意了的那一张不再算进这一轮的数（task-6uzxt）
        const below = t.movedN + asks.length < vops.MOVE_ASK_AT
        const ask = await moveGate(t, asks, confirmed)
        if (ask) return ask
        if (below) t.movedN += asks.length
        const r = await vops.movePaths(v, opsDeps(v), asks)
        touch(t, r.touched, movedKind(r.moves, '移动'))
        // 每一样（跟着挪的数据库记录文件夹、挂着的笔记和可视化也是）：改动预览一行「旧 → 新」，开着的标签、首页、条目跟着换路径
        for (const m of r.moves) {
          noteMoves(t, { ...m, touched: r.touched })
          await bridge('moved', { from: m.from, to: m.to }).catch(() => undefined)
        }
        send('files:changed')
        const dir = new Set(asks.filter((a) => a.dir).map((a) => a.rel))
        return { moves: r.moves.map((m) => ({ ...m, folder: dir.has(m.from) || !!m.with })), relinked: r.relinked }
      },
      files: () => vops.listFiles(needVault()),
      async trash(path) {
        const v = needVault()
        // 没存的字先存掉；查过了要删的那一样开着的标签先收起来（不然编辑器接着存字会把删掉的那篇建回来），再先提交、再删
        await saveAll()
        const r = await vops.trashPath(v, { ...opsDeps(v), beforeTrash: (rel) => bridge('closeTabs', rel).then(() => bridge('saveAll')).then(() => undefined, () => undefined) }, path)
        // ui-text-keep：改动种类的键（新 / 改 / 删），界面上照 ai-change.tsx 显示
        touch(t, r.touched, () => '删')
        send('files:changed')
        return r
      },
      async mkdir(parent, name) {
        const v = needVault()
        const r = await vops.makeFolder(v, parent, name)
        touch(t, r.touched, () => '新')
        send('files:changed')
        return r.path
      },
    },
    // 每一样都 held：AI 开的网页常在 AI 后面看不见，用着的时候不让它当后台页降级（agent/web.ts held）；
    // 操纵哪个网页 webFor 定（给了 page 照 page，不给接着这一轮用过的，再不然是用户正在看的那个）
    web: {
      open: (url, o = {}) =>
        web.held(async () => {
          if (!/^https?:\/\//i.test(url)) throw new Error('只开 http(s) 网址')
          const since = Date.now()
          const pages = await webPages()
          const hit = o.page ? pageFor(pages, o.page) : undefined
          const have = o.page ? live(hit?.wc) : sticky(t) ?? live(pages.find((p) => p.default)?.wc) ?? web.webContents()
          if (have) {
            web.use(have)
            webGlow(t, pages, have)
            void have.loadURL(url).catch(() => undefined)
            const done = await web.waitLoaded(since, 20_000, have)
            t.web = done
            return { url: done.getURL(), title: done.getTitle(), where: whereOf_(pages, done) }
          }
          // 没有那一页：中间栏开一个宽网页标签，右栏开右栏（右栏没开会自动打开）
          if (o.page && o.page !== 'right' && o.page !== 'center') throw new Error(noPage(o.page, pages))
          await bridge(o.page === 'center' ? 'openWide' : 'openWeb', url)
          const done = await web.waitLoaded(since)
          t.web = web.use(done)
          webGlow(t, await webPages(), done)
          // 不翻：回给 AI 的工具结果
          return { url: done.getURL(), title: done.getTitle(), where: o.page === 'center' ? '中间栏' : '右栏' }
        }),
      read: (o) =>
        web.held(async () => {
          const { wc, where } = await webFor(t, o)
          return { ...(await web.readPage(wc)), ...(where ? { where } : {}) }
        }),
      click: (target, o) =>
        web.held(async () => {
          const { wc } = await webFor(t, o)
          const r = await web.clickRisk(wc, target)
          // 选文件的框：web.click 自己说「用 web_upload」，不在这里问
          const ask = r?.risk && r.risk !== 'upload' && (await webGate(t, wc, r.risk, r.label, o?.confirmed))
          return ask || web.click(wc, target)
        }),
      type: (ref, text, submit, o) =>
        web.held(async () => {
          const { wc } = await webFor(t, o)
          if (submit) {
            const r = await web.enterRisk(wc, ref)
            const ask = r.risk && (await webGate(t, wc, r.risk, r.label, o?.confirmed))
            if (ask) return ask
          }
          return web.type(wc, ref, text, submit)
        }),
      select: (target, option, o) => web.held(async () => web.select((await webFor(t, o)).wc, target, option)),
      check: (target, on, o) => web.held(async () => web.check((await webFor(t, o)).wc, target, on)),
      upload: (target, files, o) =>
        web.held(async () => {
          const { wc } = await webFor(t, o)
          const paths = files.map((f) => uploadable(f))
          const ask = await webGate(t, wc, 'upload', paths.map((p) => p.split('/').pop()).join('、'), o?.confirmed)
          return ask || web.upload(wc, target, paths)
        }),
      hover: (target, o) => web.held(async () => web.hover((await webFor(t, o)).wc, target)),
      press: (keys, ref, times, o) =>
        web.held(async () => {
          const { wc } = await webFor(t, o)
          if (/(enter|return|↵)\s*$/i.test(keys)) {
            const r = await web.enterRisk(wc, ref)
            const ask = r.risk && (await webGate(t, wc, r.risk, r.label, o?.confirmed))
            if (ask) return ask
          }
          return web.press(wc, keys, ref, times)
        }),
      drag: (from, to, o) => web.held(async () => web.drag((await webFor(t, o)).wc, from, to)),
      scroll: (to, o) => web.held(async () => web.scroll((await webFor(t, o)).wc, to)),
      clip: (whole, text, o) =>
        web.held(async () => {
          const v = needVault()
          const { wc } = await webFor(t, o)
          const colors = await accent()
          // 给了那一段里的几个字：指针先去找到那一段、亮一下、选中它，再剪（DESIGN.v3 2.3、B3）
          if (text && !whole && !(await web.pickBlock(wc, text, colors, t.engine, () => t.signal.aborted))) throw new Error(`网页上没找到含「${text.slice(0, 20)}」的那一段。先 web_read 看看原文。`)
          const c = await web.pageForClip(wc, whole)
          // 去处照剪藏去处（2026-11-27 重新设计）：配对的那篇；没配对界面那边先弹选择框问用户（已定第 7 件选项 1），用户没选就不剪
          const dest = await bridge<{ folder: string; name?: string; link?: string; pair?: string } | { into: string } | null>('clipDest', { url: c.url, title: c.title, whole: c.whole }, 600_000)
          if (!dest) throw new Error('用户未选择剪藏到哪篇，本次未剪藏')
          // 剪整页（whole，或网页上没选中字）：和地址栏引号、⌘K「剪藏这一页」同一条路，另建一篇、图存进附件、配对那篇末尾加一行链接，一次提交；
          // 一段：写进配对的那篇末尾，来源带回到这一段的链接（同 ⌘S）
          // （main/web 拉着插件、窗口那一串 electron 模块：用到时才载，不让只读提示词的测试跟着载）
          const src = fragmentUrl(c.url, c.text)
          if (c.whole === ('into' in dest)) throw new Error('剪藏参数不对')
          const path = 'into' in dest ? await appendClip(v, dest.into, clipMarkdown(c.text, c.title.slice(0, 300), src)) : (await (await import('../web')).clipPage(wc, dest)).path
          if (!('into' in dest)) {
            t.touched.set(path, '新')
            if (dest.link) t.touched.set(dest.link, '改')
            return path
          }
          t.touched.set(path, '改')
          // 剪下的那一段：左边一道竖线、段尾一个标，撤回后去掉
          await web.markClip(wc, path, colors, t.engine)
          await logActivity(v.root, { t: Date.now(), kind: 'clip', path })
          send('files:changed')
          return path
        }),
    },
    doc: {
      read: () => bridge('docRead'),
      async insert(text) {
        const path = await docPath()
        await beforeEdit(t, path)
        // 只写一段：这一段左边竖线里一道光往下走、下面「AI 在写这一段 · 停下 esc」（turn 给界面认是哪一轮）；
        // AI 对话里写的包成 [!ai] 块（task-dtc34，标题、代码留在外面）
        await bridge('docInsert', { path, text: t.aiWrote ? wrapInsert(text, t.aiWrote) : text, turn: t.id })
        t.touched.set(path, '改')
        t.tally.added++
        return `插好了（${path}）`
      },
      async replaceSelection(text) {
        const path = await docPath()
        await beforeEdit(t, path)
        await bridge('docReplace', { path, text, turn: t.id })
        t.touched.set(path, '改')
        t.tally.changed++
        return `换好了（${path}）`
      },
    },
  }
}

// ---------- 网页：操纵哪一页（右栏、中间栏、分屏的那一格）、要先问用户的那几下 ----------

const live = (id?: number): WebContents | null => {
  if (id === undefined) return null
  const wc = webContents.fromId(id)
  return wc && !wc.isDestroyed() ? wc : null
}
const sticky = (t: Turn) => (t.web && !t.web.isDestroyed() ? t.web : null)
/** 界面上开着的网页（shared/web-pages.ts）：窗口关了、界面没回话时当没有 */
const webPages = () => bridge<WebSeen[]>('webPages').catch(() => [] as WebSeen[])
const whereOf_ = (pages: WebSeen[], wc: WebContents) => {
  const p = pages.find((x) => x.wc === wc.id)
  return p ? WEB_PAGE_SAID[p.page] : undefined
}
// 不翻：回给 AI 的工具结果
const noPage = (page: WebPageId, pages: WebSeen[]) => `没有${WEB_PAGE_SAID[page]}的网页。现在开着的：${pages.map((p) => `page=${p.page}（${WEB_PAGE_SAID[p.page]}）`).join('、') || '没有'}`

/**
 * 这一下操纵哪个网页：给了 page 照 page；不给接着这一轮用过的那个（AI 刚开的网页在 AI 后面，用户的焦点在别处也接着用它），
 * 再不然是界面标着默认的（用户正在看、最后点过的），都没有是最后挂上、切到的那个
 */
async function webFor(t: Turn, o?: WebOpts): Promise<{ wc: WebContents; where?: string }> {
  const pages = await webPages()
  let wc: WebContents | null
  if (o?.page) {
    wc = live(pageFor(pages, o.page)?.wc)
    if (!wc) throw new Error(noPage(o.page, pages))
  } else wc = sticky(t) ?? live(pages.find((p) => p.default)?.wc) ?? web.webContents()
  // 不翻：回给 AI 的工具结果
  if (!wc) throw new Error('网页没开。先用 web_open 打开一个网址。')
  t.web = web.use(wc)
  webGlow(t, pages, wc)
  // 看不见的那一页（在 AI 后面）：给它一个窗口大小再动手
  const seen = pages.find((p) => p.wc === wc.id)
  await web.fit(wc, seen?.shown, seen?.size)
  const where = whereOf_(pages, wc)
  return where ? { wc, where } : { wc }
}

/**
 * 这一轮动到的那一页网页亮起来（右栏、中间栏、分屏的那一格都算）：那一页四边一道光、顶上「AI 正在操作这个网页 · 停下 esc」，
 * 每页第一次发 start，这一轮做完一起收（换去操纵另一页时两页都亮到做完）。认不出是界面上哪一页（界面没回话）不画
 */
function webGlow(t: Turn, pages: WebSeen[], wc: WebContents) {
  t.acts.add('web')
  const key = pages.find((p) => p.wc === wc.id)?.key
  if (!key || t.webLit.has(key)) return
  t.webLit.add(key)
  act({ turn: t.id, kind: 'start', area: 'web', path: key })
}

/**
 * 要先问用户的那几下（提交表单、登录、付款、上传文件，2026-11-24 用户定）：第一次回「先问」（什么都不做），AI 在对话里问一句、停下；
 * 用户回话以后（下一轮）AI 带 confirmed 再来才做。同一轮里自己带 confirmed 不算：问过、用户回了话才算。问过的记半小时
 */
const asked = new Map<string, { turn: Turn; at: number }>()
const ASK_MS = 30 * 60_000
// 不翻：回给 AI 的工具结果
const RISK_SAID: Record<web.Risk, string> = { submit: '提交表单', login: '登录', pay: '付款', upload: '上传文件' }
function askFirst(t: Turn, wc: WebContents, risk: web.Risk, label: string, confirmed?: boolean): WebAsk | null {
  let host = ''
  try {
    host = new URL(wc.getURL()).host
  } catch {
    // about:blank 这类
  }
  const key = `${risk}|${host}|${label}`
  const had = asked.get(key)
  if (confirmed && had && had.turn !== t && Date.now() - had.at < ASK_MS) {
    asked.delete(key)
    return null
  }
  asked.set(key, { turn: t, at: Date.now() })
  // 不翻：回给 AI 的工具结果
  const what = risk === 'upload' ? `把 ${label} 传到 ${host || '这个网页'}` : `点「${label}」`
  // 不翻：回给 AI 的工具结果
  const why = !confirmed ? '' : had?.turn === t ? '同一轮里不能自己说可以，要用户回话。' : '这一下还没问过用户。'
  return {
    // 不翻：回给 AI 的工具结果
    ask: `${why}这一下是${RISK_SAID[risk]}，什么都还没做。先在对话里问用户一句「要我${what}吗？」，然后停下等用户回话；用户说可以以后，再调一次这个工具、参数一样，带上 confirmed: true。用户说不要就别做。`,
    // 不翻：步骤行（和别的步骤行一样是中文）
    label: risk === 'upload' ? `等你点头：上传「${label}」` : `等你点头：点「${label}」`,
    risk,
  }
}

/**
 * 网页上要先问的那一下：Mac 右栏照 askFirst 在对话里问、下一轮再做；手机全能模式在手机上点头（这一下当场等回话），
 * 点了「可以」照做（返回 null），没点头回一句给 AI
 */
async function webGate(t: Turn, wc: WebContents, risk: web.Risk, label: string, confirmed?: boolean): Promise<WebAsk | string | null> {
  if (!t.confirm) return askFirst(t, wc, risk, label, confirmed)
  const what = risk === 'upload' ? `上传「${label}」` : `点「${label}」`
  const ok = await t.confirm({ id: `${t.id}-web-${Math.random().toString(36).slice(2, 8)}`, label: `等你点头：${what}`, kind: risk })
  return ok ? null : noText()
}

/** 问过用户的挪动清单（vault-ops 的 moveAsk 记）：用户回话同意以后，下一轮 AI 带 confirmed 照同一张清单再来才挪 */
const moveAsked = new Map<string, vops.MoveAsked>()

/**
 * 一轮要挪 6 样以上（task-6uzxt）：Mac 上照网页那几下（askFirst）在对话里问，什么都不挪，叫 AI 把清单列给用户、停下（vault-ops 的 moveAsk）；
 * 手机全能模式在手机上点头（这一下当场等回话），不同意报错。返回 null 是可以挪
 */
async function moveGate(t: Turn, asks: vops.CheckedMove[], confirmed: boolean): Promise<MoveAsk | null> {
  if (!t.confirm) return vops.moveAsk(moveAsked, t, t.movedN, asks, confirmed)
  if (t.movedN + asks.length < vops.MOVE_ASK_AT) return null
  // 不翻：步骤行（和别的步骤行一样是中文）
  const ok = await t.confirm({ id: `${t.id}-move-${Math.random().toString(36).slice(2, 8)}`, label: `等你点头：移动 ${asks.length} 项`, kind: 'move' })
  if (!ok) throw new Error(noText())
  return null
}

type BeforeTool = (tool: string, input: Record<string, unknown>, id?: string) => Promise<string | null>

/** 几道检查一道一道过：哪一道不放行就用它的话（后面的不再问） */
const firstNo =
  (...gates: BeforeTool[]): BeforeTool =>
  async (tool, input, id) => {
    for (const g of gates) {
      const no = await g(tool, input, id)
      if (no) return no
    }
    return null
  }

/**
 * 全能模式下命令行用 mv、git mv 挪库里的文件（mobile-ai/danger.ts 的 vaultMoves 认）：这一步不做，回 AI 一句改用 note_move。
 * 用命令挪会绕开软件的挪动：别的笔记里的链接、读 PDF 笔记、读到哪、置顶都不跟着改（task-6uzxt）
 */
const vaultMoveGate =
  (root: string): BeforeTool =>
  async (tool, input) => {
    if (tool !== 'Bash' || typeof input.command !== 'string') return null
    const from = vaultMoves(input.command, root)
    if (!from.length) return null
    // 不翻：交给 AI 的原因
    return `这一步没做：${from.map((p) => `「${p}」`).join('、')}在库里，库里的文件和文件夹要用 note_move 挪（别的笔记里的链接、读 PDF 笔记、读到哪、置顶跟着改，用户能一键撤销），不要用 mv、git mv。照同样的从哪挪进哪个文件夹调 note_move；要挪的多就把整张清单一次写进 moves。`
  }

/** 回答下面「拒绝」那颗按钮发的话（@cn/ai-chat 的 AskBar），中英都认：画布今日借这一套跑，按钮跟它自己的界面语言 */
const isReject = (said: string) => (['zh', 'en'] as const).some((l) => said.trim() === tIn(l, '拒绝', { ctx: '等点头' }))

/** 我们的工具要碰的手写、图片（路径不对、不在了交给工具自己报错，这里不管） */
async function contentHitOf(name: string, args: Record<string, unknown>): Promise<ContentHit | null> {
  const v = needVault()
  let rel: string
  try {
    rel = vops.relPath(v, args.path, 'path')
  } catch {
    return null
  }
  return toolHit(v, name, args, rel)
}

/** 用户在对话里给过的文件（消息里写的绝对路径、贴的图）：web_upload 只能传它们和库里的 */
const givenFiles = new Set<string>()
function noteGiven(prompt: string, images: { path: string }[] = []) {
  const found = [...images.map((i) => i.path)]
  for (const m of prompt.matchAll(/[「『"']((?:~|\/)[^「」『』"'\n]+)[」』"']|(?:^|[\s(（])((?:~|\/)[^\s「」『』"'()（）,，。、；;]+)/g)) found.push((m[1] ?? m[2] ?? '').trim())
  for (const f of found) {
    const abs = f.replace(/^~(?=\/|$)/, homedir())
    if (!isAbsolute(abs)) continue
    try {
      const real = realpathSync(abs)
      if (statSync(real).isFile()) givenFiles.add(real)
    } catch {
      // 不是文件（话里写的别的路径）
    }
  }
}

/** web_upload 的一个文件 → 本机的真路径：库里的（相对库根、或库里的绝对路径），或用户给过的；别的不让传 */
function uploadable(f: string): string {
  const v = needVault()
  const p = f.trim().replace(/^~(?=\/|$)/, homedir())
  let real: string
  try {
    real = realpathSync(isAbsolute(p) ? p : resolve(v.root, p))
  } catch {
    // 不翻：回给 AI 的工具结果
    throw new Error(`没有这个文件：${f}`)
  }
  // 不翻：回给 AI 的工具结果
  if (!statSync(real).isFile()) throw new Error(`「${f}」不是文件`)
  const root = realpathSync(v.root)
  const inVault = real.startsWith(root + sep) && !real.slice(root.length + 1).split(sep).some((s) => s === '.git')
  // 不翻：回给 AI 的工具结果
  if (!inVault && !givenFiles.has(real)) throw new Error(`「${f}」不在库里，也不是用户在对话里给的文件。只能传库里的文件，或者用户给的。`)
  return real
}

/** 删到废纸篓、改名要的（插件公开接口 main/plugin-api 也用这一份） */
export const opsDeps = (v: Vault): vops.OpsDeps => ({ put: toTrash, stage: join(app.getPath('userData'), 'trash-undo'), moved: (from, to) => movedFiles(v.root, from, to) })

async function docPath(): Promise<string> {
  await bridge('saveAll')
  const ctx = await bridge<AgentContext>('context')
  if (ctx.tab.type !== 'note' || !ctx.tab.path || ctx.tab.mode === 'board') throw new Error('现在打开的不是文档。请用户先打开一篇文档（不是白板看法）。')
  return ctx.tab.path
}

/** 这一轮给 AI 的工具：我们的（宿主只留它要的那几样）+ 宿主自己的 */
function mcpSpecs(): ToolSpec[] {
  const ours = toolSpecs().filter((x) => !host?.keep || host.keep(x.name))
  // 插件给 AI 加的工具（plugins/ai-tools.ts）：画布笔记自己用时才有，宿主借去时（画布今日）不给
  const plugins = host?.keep ? [] : pluginTools().map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
  // 记忆的三个工具（设置 › 个性化的开关管着有没有）：画布笔记自己用时才有
  const memory = host?.keep ? [] : memorySpecs()
  return [...ours, ...plugins, ...memory, PERMISSION_SPEC, ...(host?.extra?.specs.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) ?? [])]
}

/** Claude Code 的 --permission-prompt-tool 指向它（@cn/ai-engines PERMISSION_TOOL）：AI 自己不调 */
const PERMISSION_SPEC: ToolSpec = {
  name: PERMISSION_TOOL,
  // ui-text-keep：写给 AI 的工具说明
  description: '内部用：Claude Code 的权限确认，由命令行自己调用。不要直接调用这个工具。',
  inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] },
}

/**
 * Claude Code 交给我们、要用户点头的那几步（permission_prompt，跟着这台电脑走，task-yt3kj）：命令行那一步的 tool_use id → 怎么画。
 * 按 id 记、不挂在哪一轮上：常驻进程（后台子 Agent 在跑）里接着问的那一问，MCP 令牌还是第一问的，那一轮早答完了；
 * 命令行报这一步没做（err）时，正在答的那一轮的步骤行画成「等你点头」（runAgentTurn 的 onStep）
 */
const permAsks = new Map<string, { label: string; code?: string; risk: AskRisk; choices?: AskChoice[] }>()
/** 最近开始的那一问的编号：问过的那一步要等用户回过话（下一问）才放行，常驻进程里的几问也分得清 */
let askRound = 0

const permAnswer = (o: { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string }) => ({ text: JSON.stringify(o) })

/**
 * Claude Code 要用户点头的那一步（跟着这台电脑走时用户自己的权限设置要问的，task-yt3kj）。照右栏现有的「等你点头」那一套
 * （content-gate.ts，Mac 上不卡住这一轮）：第一次回「没做、先问用户」，步骤行画成「等你点头」、回答下面「拒绝 · 允许」，
 * 用户点「允许」（等于回一句）以后的下一轮同一步放行。手机全能模式（给了 confirm）当场在手机上点头。
 * AskUserQuestion（AI 问用户的选择题）：题目和选项画在回答下面，点一个等于回一句；这一轮先停下
 */
async function permissionPrompt(t: Turn, args: Record<string, unknown>): Promise<{ text: string }> {
  const tool = typeof args.tool_name === 'string' ? args.tool_name : ''
  const input = (args.input && typeof args.input === 'object' ? args.input : {}) as Record<string, unknown>
  const id = typeof args.tool_use_id === 'string' ? args.tool_use_id : ''
  const root = needVault().root
  if (tool === 'AskUserQuestion') {
    const qs = Array.isArray(input.questions) ? (input.questions as Record<string, unknown>[]) : []
    const choices: AskChoice[] = qs
      .map((q) => ({
        question: String(q.question ?? ''),
        ...(typeof q.header === 'string' && q.header ? { header: q.header } : {}),
        options: (Array.isArray(q.options) ? (q.options as Record<string, unknown>[]) : []).map((o) => String(o.label ?? '')).filter(Boolean),
      }))
      .filter((q) => q.question && q.options.length)
    if (id) permAsks.set(id, { label: choices[0]?.question ?? tool, risk: 'question', choices })
    // ui-text-keep：回给 AI 的工具结果
    return permAnswer({ behavior: 'deny', message: '题目和选项已经显示在右栏，用户会在下一条消息里回答。这一轮先停下，不要替用户选，也不要再问一遍。' })
  }
  // 跑命令：问的时候一定写出那一行命令（平时步骤行有中文说明就只写说明）
  const cmd = tool === 'Bash' && typeof input.command === 'string' ? input.command.replace(/\s+/g, ' ').trim() : ''
  // 不翻：步骤行（和别的步骤行一样是中文）
  const shown = cmd ? { label: '运行命令', code: cmd.length > 80 ? `${cmd.slice(0, 79)}…` : cmd } : stepLabel(tool, input, root)
  if (t.confirm) {
    const ok = await t.confirm({ id: `${t.id}-${id}`, label: `等你点头：${shown.label}`, ...(shown.code ? { code: shown.code } : {}), kind: 'outside' })
    // ui-text-keep：回给 AI 的工具结果
    return ok ? permAnswer({ behavior: 'allow', updatedInput: input }) : permAnswer({ behavior: 'deny', message: noText() })
  }
  const key = `perm|${tool}|${createHash('sha1').update(JSON.stringify(input)).digest('hex')}`
  if (passAskedKeys(askRound, [key])) return permAnswer({ behavior: 'allow', updatedInput: input })
  if (id) permAsks.set(id, { label: shown.label, ...(shown.code ? { code: shown.code } : {}), risk: 'tool' })
  // ui-text-keep：回给 AI 的工具结果
  return permAnswer({ behavior: 'deny', message: `这一步要用户点头（他在 Claude Code 的权限设置里没放行）：${shown.label}${shown.code ? ` ${shown.code}` : ''}。先在对话里问他一句要不要做，然后停下等回话；他说允许以后，再做同一步。他说不要就别做，也别换别的办法绕过去。` })
}

async function ensureMcp(): Promise<McpServer> {
  if (mcp) return mcp
  mcp = await startMcpServer(
    {
      tools: mcpSpecs,
      async call(name, args, token) {
        const t = turnOf(token)
        if (name === PERMISSION_TOOL) return permissionPrompt(t, args)
        // 宿主自己的工具（画布今日的 today_*）：只发步骤行，别的照宿主做
        const own = host?.extra?.specs.find((x) => x.name === name)
        if (own) {
          const step = `${t.id}-${Math.random().toString(36).slice(2, 8)}`
          const label = own.label(args)
          t.emit({ type: 'tool', id: step, label, status: 'run' })
          try {
            const r = await host!.extra!.call(name, args, t.id)
            t.emit({ type: 'tool', id: step, label, status: r.isError ? 'err' : 'ok', ...(r.isError ? { detail: r.text } : {}) })
            return r
          } catch (e) {
            const detail = String((e as Error).message ?? e)
            t.emit({ type: 'tool', id: step, label, status: 'err', detail })
            return { text: detail, isError: true }
          }
        }
        // 记忆（记一条、忘一条、搜以前的对话）：记下的放进这一轮，回答下面说一句
        // 记一条、忘一条不出步骤行（记下的那条在回答下面「已记住」说，设计页 A5）；搜以前的对话照别的工具出一行
        if (!host?.keep && isMemoryTool(name)) {
          const step = `${t.id}-${Math.random().toString(36).slice(2, 8)}`
          const label = memoryLabel(name, args)
          const shown = name === 'chats_search'
          if (shown) t.emit({ type: 'tool', id: step, label, status: 'run' })
          const r = await runMemoryTool(name, args, t)
          if (shown) t.emit({ type: 'tool', id: step, label, status: r.isError ? 'err' : 'ok', ...(r.isError ? { detail: r.text } : {}) })
          return r
        }
        // 插件给 AI 加的工具：只发步骤行，别的交给插件（plugins/ai-tools.ts）
        const fromPlugin = host?.keep ? null : pluginTool(name)
        if (fromPlugin) {
          const step = `${t.id}-${Math.random().toString(36).slice(2, 8)}`
          const label = fromPlugin.label(args)
          t.emit({ type: 'tool', id: step, label, status: 'run' })
          try {
            const text = await fromPlugin.run(args)
            t.emit({ type: 'tool', id: step, label, status: 'ok' })
            return { text }
          } catch (e) {
            const detail = String((e as Error).message ?? e)
            t.emit({ type: 'tool', id: step, label, status: 'err', detail })
            return { text: detail, isError: true }
          }
        }
        // 宿主没留的工具（画布今日没有白板、文档、网页）：不做
        if (host?.keep && !host.keep(name)) return { text: `没有叫 ${name} 的工具`, isError: true }
        await announce(t, name, args)
        const step = `${t.id}-${Math.random().toString(36).slice(2, 8)}`
        const label = toolLabel(name, args)
        t.emit({ type: 'tool', id: step, label, status: 'run' })
        const board = name.startsWith('board_')
        // 手机全能模式：删笔记、删文件夹先在手机上点头
        if (t.confirm && name === 'note_delete') {
          const ok = await t.confirm({ id: step, label: `等你点头：${label.replace(/（在废纸篓里能找回）$/, '')}`, kind: 'delete' })
          if (!ok) {
            t.emit({ type: 'tool', id: step, label, status: 'err', detail: '没点头' })
            return { text: noText(), isError: true }
          }
          t.emit({ type: 'tool', id: step, label, status: 'run' })
        }
        // 删、整篇替换有手写、图片的笔记：先问（content-gate.ts，task-7e7ls）。Mac 上在对话里问、下一轮带 confirmed 再做；手机上当场点头
        const hit = name === 'note_delete' || name === 'note_write' ? await contentHitOf(name, args) : null
        if (hit && t.confirm) {
          if (name !== 'note_delete') {
            const ok = await t.confirm({ id: step, label: `等你点头：${hitLabel(hit)}`, kind: hit.kind })
            if (!ok) {
              t.emit({ type: 'tool', id: step, label, status: 'err', detail: '没点头' })
              return { text: noText(), isError: true }
            }
            t.emit({ type: 'tool', id: step, label, status: 'run' })
          }
        } else if (hit && !passAsked(t.id, hit, args.confirmed === true)) {
          t.emit({ type: 'tool', id: step, label: `等你点头：${hitLabel(hit)}`, status: 'ask', risk: hit.kind })
          // 不翻：回给 AI 的工具结果
          return { text: hitAsk(hit, true, args.confirmed === true ? '这一下还没问过用户，或者同一轮里不能自己说可以，要用户回话。' : '') }
        }
        if (board) t.boardTools++
        try {
          const r = await runTool(name, args, hostFor(t)).finally(() => {
            if (board) t.boardTools--
          })
          // 改名、挪动、删的原来是个文件夹：做完步骤行换成文件夹的说法
          const paths = r.isError || name === 'notes_list' ? [] : stepPaths(name, args, needVault().root, r.text)
          t.emit({ type: 'tool', id: step, label: r.label ?? label, status: r.isError ? 'err' : r.ask ? 'ask' : 'ok', ...(r.ask && !r.isError ? { risk: r.ask } : {}), ...(r.isError ? { detail: r.text } : {}), ...(paths.length ? { paths } : {}), ...(paths.length && EDIT_TOOLS.has(name) ? { edit: true as const } : {}) })
          // 软件的附注（note_read 后面说这篇还有手写）、白板缩略图（board_list）一起交给 AI
          return { text: r.text, ...(r.isError ? { isError: true } : {}), ...(r.more ? { more: r.more } : {}), ...(r.images ? { images: r.images } : {}) }
        } catch (e) {
          const detail = String((e as Error).message ?? e)
          t.emit({ type: 'tool', id: step, label, status: 'err', detail })
          return { text: detail, isError: true }
        }
      },
    },
    { name: 'canvas-notes', version: app.getVersion() },
  )
  return mcp
}

/**
 * 这一轮在白板、文档、网页上动手时告诉界面（shared/ai-act.ts 的 actScope 定在哪、整块还是一处）：
 * 整块的第一次发 start（四边一道光绕圈、顶上「AI 正在整理这块白板 · 停下 esc」，到这一轮做完为止）；
 * 文档里只写一段发 spot（那一段由界面插的时候亮）；白板只加一张卡的 spot 等卡写好有了 id 再发（hostFor 的 spot）。
 * 只是看（board_list、doc_read）不亮：光只在 AI 真动手的地方
 */
async function announce(t: Turn, name: string, args: Record<string, unknown>) {
  if (!/^(board_|doc_|web_|note_write$)/.test(name)) return
  // 网页：动的是哪一页要等 webFor 定了才知道，那里亮（webGlow）
  if (name.startsWith('web_')) return void t.acts.add('web')
  const ctx = name.startsWith('web_') ? null : await bridge<AgentContext>('context').catch(() => null)
  const tab = ctx?.tab.type === 'note' && ctx.tab.path ? ctx.tab : null
  const scope = actScope(name, args, { path: tab?.path ?? null, mode: tab?.mode ?? null, board: !!tab?.board })
  if (!scope) return
  if (scope.area === 'doc') return docGlow(t, scope.path)
  t.acts.add(scope.area)
  if (scope.whole) {
    if (t.whole.has(scope.area)) return
    t.whole.add(scope.area)
    act({ turn: t.id, kind: 'start', area: scope.area, path: scope.path })
  }
}

/**
 * 这一轮改到这一篇（文档工具、整篇改写、全能模式下命令行写盘 / Edit、git 改回去，监听看到的都算）：每篇第一次发 start，
 * 界面上开着它的文档栏照白板那样四边一道光、顶上「AI 正在改这篇 · 停下 esc」（以白板看法开着的白板那一格也亮，「AI 正在改这块白板」），
 * 到这一轮做完收成「改好了 · +N −M · 撤回」；
 * 没开着的那篇界面不画。改到的那一段竖线、字一点点长出来照旧（ai-spot.ts）
 */
function docGlow(t: Turn, path: string | null) {
  if (!path) return
  // 白板工具正在改（整理、加卡）：白板那一格自己画整块或只那张卡，这里只亮文档看法那一格
  const how = t.boardTools > 0 ? 'doc' : 'all'
  const was = t.docs.get(path)
  if (was === 'all' || was === how) return
  t.docs.set(path, how)
  t.acts.add('doc')
  act({ turn: t.id, kind: 'start', area: 'doc', path, ...(how === 'doc' ? { docOnly: true as const } : {}) })
}

function emit(id: number, e: AiEvent) {
  send('ai:event', id, e)
}

/** 命令行自己的一步换成步骤行（AI 对话、读 PDF、后台子 Agent 做完以后主 Agent 自己接着说的那一轮同一个说法） */
function cliStep(id: string, st: EngineStep, root: string): Extract<AiEvent, { type: 'tool' }> {
  const paths = st.tool === 'Glob' ? [] : stepPaths(st.tool, st.input, root)
  return { type: 'tool', id, ...(host?.step?.(st.tool, st.input, root) ?? stepLabel(st.tool, st.input, root)), status: st.status, ...(st.detail ? { detail: st.detail } : {}), ...(paths.length ? { paths } : {}), ...(paths.length && EDIT_TOOLS.has(st.tool) ? { edit: true as const } : {}) }
}

/** 改一个文件的那几样（命令行自己的、我们的）：步骤行能点，跳到改的那一处（task-qxcub） */
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'note_write'])

// ---------- 后台子 Agent（task-wejy8） ----------

/**
 * 一段对话的后台子 Agent 往哪报（AI 对话、读 PDF、手机各给各的）：key 是这段对话（清单按它记），
 * start / event / end 是子 Agent 做完以后主 Agent 自己接着说的那一轮（一条新的 AI 消息，编号 id）
 */
export interface LaterHost {
  key: string
  label: string
  start(id: number, engine: EngineId): void
  event(id: number, e: AiEvent): void
  end(id: number, r: { text: string; error?: string; commit?: CommitInfo; kinds?: Record<string, string> }): void
}

/** 每段对话派过的子 Agent（registerAgent / hostAgent 时开） */
let agents: AgentBook | null = null
/** 清单变了还要告诉谁（手机那一路） */
const agentWatchers = new Set<(key: string, list: SubAgent[]) => void>()
/** 主 Agent 自己接着说的那一轮的消息编号：比界面自己发的（从 Date.now() 往上数）大得多，不撞 */
let laterSeq = Date.now() * 1000

function openAgents(dir: string) {
  setAgentHeld({ path: agentHeld, any: () => bgTurns.size > 0 })
  agents = agentBook({
    file: join(dir, 'subagents.json'),
    step: (tool, input, key) => {
      const root = deps.vault()?.root ?? homedir()
      // 子 Agent 写哪个库里的文件（Write、Edit 报了路径的）：记在它那一段上（点了名），做完连同它跑命令写的一起提交
      const t = bgTurns.get(key)
      if (t) noteStep(t, root, tool, input)
      const s = host?.step?.(tool, input, root) ?? stepLabel(tool, input, root)
      return s.code ? `${s.label} ${s.code}` : s.label
    },
    path: (abs) => {
      const root = deps.vault()?.root
      return (root && vaultRel(root, abs)) || abs
    },
    changed: (key, list) => {
      send('ai:agents', key, list)
      for (const f of agentWatchers) f(key, list)
      // 有在跑的：这段对话的后台那一段开始（像一问一样记它改了什么）
      if (list.some((a) => a.status === 'run')) void bgTurn(key)
    },
  })
}

// ---------- 后台子 Agent 那一段：和一问同一套记法、同一套提交（commitTurn） ----------

/**
 * 每段对话里子 Agent 在跑的那一段（key →）：一个 bg 的 Turn，在 liveTurns 里，所以
 * - 编辑器存的字记进 own、外面改的记进 external（agentOwnWrite、agentExternal 照常记），
 * - 它报了路径的写文件记进 named（noteStep）、跑过命令就 shell，
 * - 它调我们的工具（两问之间带着常驻进程的令牌来）算在它头上（byToken）；
 * 做完由 commitTurn 照每一问那套分：软件自己存的不算（除非外面又改了）、开始前就没提交的算用户的、别的一问认领的归那一问，
 * 剩下的提交成「AI：子 Agent「…」」。它在跑时别的一问、自动提交都不收它认领的文件（othersFile、agentHeld）
 */
const bgTurns = new Map<string, Turn>()
let bgSeq = 0
/** 后台那一段要的 AbortSignal：不会停（停子 Agent 走引擎的 stop_task） */
const NEVER = new AbortController().signal

function bgTurn(key: string): Turn | null {
  const had = bgTurns.get(key)
  if (had) return had
  const v = deps.vault()
  if (!v) return null
  const t: Turn = { noRemind: false, id: -2_000_000_000 - ++bgSeq, engine: 'claude', touched: new Map(), checked: new Set(), acts: new Set(), whole: new Set(), webLit: new Set(), linked: new Set(), docs: new Map(), boardTools: 0, tally: noTally(), signal: NEVER, omni: true, own: new Set(), external: new Set(), moved: new Map(), movedN: 0, named: new Set(), shell: true, before: new Set(), wrote: false, emit: () => undefined, trail: [], startedAt: Date.now(), bg: key, remembered: [] }
  bgTurns.set(key, t)
  liveTurns.add(t)
  // 开始时库里就没提交的：不是它的（用户的字、派它的那一问还没提交的归那一问）
  void git.status(v.root).then((st) => {
    for (const x of st) if (!git.isInternalPath(x.path) && !othersFile(t, x.path)) t.before.add(x.path)
  })
  return t
}

/** 后台子 Agent 认领了这个文件（它点了名写的、它调我们工具改的、它在跑时外面改的）：自动提交先不收，等它做完单独提交 */
export function agentHeld(path: string): boolean {
  for (const t of bgTurns.values()) if (t.named.has(path) || t.touched.has(path) || (t.external.has(path) && !t.before.has(path))) return true
  return false
}

/**
 * 这段对话的子 Agent 都结束了（主 Agent 也报完了、或进程退了）：这一段收尾，照每一问那套提交一次。返回那次提交（报完的那条消息上画「已修改 · 撤销」）
 */
async function endBgTurn(key: string): Promise<TurnCommit | null> {
  const t = bgTurns.get(key)
  const v = deps.vault()
  if (!t || !v || agents?.list(key).some((a) => a.status === 'run')) return null
  bgTurns.delete(key)
  liveTurns.delete(t)
  closing.add(t)
  for (const [tk, x] of byToken) if (x === t) byToken.delete(tk)
  const names = agents?.list(key).filter((a) => a.endedAt !== undefined && a.endedAt >= t.startedAt).map((a) => a.name) ?? []
  try {
    // 不翻：提交说明（写进 Git，历史里认「AI：」开头）
    return await commitTurn(v, t, `AI：子 Agent「${subject(names.join('、') || '后台')}」`)
  } catch (e) {
    console.error('子 Agent 改的文件没提交上', e)
    return null
  } finally {
    closing.delete(t)
    releaseWrites(t)
  }
}

/** 主 Agent 自己接着说的一轮（子 Agent 做完、停下以后命令行自己起的）：一条新的 AI 消息，字和步骤照这一问的样子写进去；报完收尾那一段、带上提交 */
function laterReply(h: LaterHost, engineId: EngineId, root: string): EngineLaterReply {
  const id = ++laterSeq
  h.start(id, engineId)
  return {
    onText: (delta) => h.event(id, { type: 'text', delta }),
    onStep: (st) => h.event(id, cliStep(`later-${id}-${st.id}`, st, root)),
    done: (r) => {
      void endBgTurn(h.key).then((c) =>
        h.end(id, { text: r.text.replace(/\n{3,}/g, '\n\n'), ...(r.error ? { error: r.error } : {}), ...(c?.commit ? { commit: c.commit, kinds: c.kinds } : {}) }),
      )
    },
  }
}

/** 常驻进程退出了：它的令牌收回；这段对话没有在跑的子 Agent 了就收尾那一段（主 Agent 没来得及报的，提交照样做） */
function laterClosed(h: LaterHost, token: string) {
  for (const [tk] of byToken) if (tk === token) byToken.delete(tk)
  mcp?.revoke(token)
  void endBgTurn(h.key)
}

/** AI 对话那一段的后台事往界面报：主进程不认消息存在哪，交给界面写进 key 那段对话（ai-chats.ts） */
const chatLater = (place: { key: string; label: string }): LaterHost => ({
  key: place.key,
  label: place.label,
  start: (id, engine) => send('ai:later', { kind: 'start', key: place.key, label: place.label, id, engine }),
  event: (id, e) => emit(id, e),
  end: (id, r) => send('ai:later', { kind: 'end', key: place.key, label: place.label, id, ...r }),
})

/** 读 PDF 那边：key 是这份 PDF（加 reading: 前缀，和 AI 对话的地方分开） */
export function readingLater(pdf: string, send: (channel: string, ...args: unknown[]) => void): LaterHost {
  return {
    key: `reading:${pdf}`,
    label: pdf,
    start: (id, engine) => send('reading:later', { kind: 'start', pdf, id, engine }),
    event: (id, e) => send('reading:event', id, e),
    end: (id, r) => send('reading:later', { kind: 'end', pdf, id, ...r }),
  }
}

/** 手机那一路：清单变了就告诉它（mobile-ai 发给 iPad） */
export function watchAgents(f: (key: string, list: SubAgent[]) => void): () => void {
  agentWatchers.add(f)
  return () => agentWatchers.delete(f)
}

/** 手机那一路：主 Agent 自己接着说的那几轮攒着，手机来问（POST /v1/agents）时带回去（这台设备的 key →） */
const phoneReplies = new Map<string, { id: number; text: string; done: boolean; error?: string }[]>()

/** 手机全能模式的一问（runPhoneTurn）：后台子 Agent 记在这台设备上，主 Agent 自己接着说的那一轮攒着等手机来拿 */
function phoneLater(key: string): LaterHost {
  const list = () => phoneReplies.get(key) ?? []
  const put = (id: number, f: (r: { id: number; text: string; done: boolean; error?: string }) => { id: number; text: string; done: boolean; error?: string }) =>
    phoneReplies.set(key, list().map((r) => (r.id === id ? f(r) : r)))
  return {
    key,
    label: key,
    start: (id) => phoneReplies.set(key, [...list(), { id, text: '', done: false }].slice(-10)),
    event: (id, e) => e.type === 'text' && put(id, (r) => ({ ...r, text: r.text + e.delta })),
    end: (id, r) => put(id, (x) => ({ ...x, text: r.text || x.text, done: true, ...(r.error ? { error: r.error } : {}) })),
  }
}

/** 手机来问子 Agent（POST /v1/agents）：先做它要的（停掉、重新运行、收起），回清单和主 Agent 自己接着说的那几轮（答完的回过一次就不再带） */
export function phoneAgents(key: string, act: { stop?: string; rerun?: string; clear?: boolean }) {
  if (act.stop) subAgents.stop(key, act.stop)
  const rerun = act.rerun ? subAgents.rerun(key, act.rerun) : null
  if (act.clear) subAgents.clear(key)
  const replies = phoneReplies.get(key) ?? []
  const left = replies.filter((r) => !r.done)
  if (left.length) phoneReplies.set(key, left)
  else phoneReplies.delete(key)
  return { list: subAgents.list(key), replies, ...(rerun ? { rerun } : {}) }
}

/** 子 Agent 那几样动作（界面、手机都走这里） */
export const subAgents = {
  list: (key: string) => agents?.list(key) ?? [],
  stop: (key: string, id: string) => agents?.stop(key, id) ?? false,
  stopReply: (key: string) => agents?.stopReply(key) ?? false,
  rerun: (key: string, id: string) => agents?.rerun(key, id) ?? null,
  clear: (key: string) => agents?.clear(key),
}

/** 这一轮用我们 MCP 的哪个令牌：Claude Code 一轮一个进程、一轮一个令牌；别家的进程一直开着，一家一个 */
function tokenFor(server: McpServer, id: EngineId): { token: string; own: boolean } {
  if (id === 'claude') return { token: server.issue(), own: true }
  let tk = engineTokens.get(id)
  if (!tk) engineTokens.set(id, (tk = server.issue()))
  return { token: tk, own: false }
}

/**
 * 全能模式开始一轮前：工作区里已经有的改动（用户的字、软件外面删的附件……，软件自己的文件不算）先单独提交，说明照改了什么写
 * （「删除 15 个文件：…」），这一轮结束时库里多出来的改动才是这一轮的。返回没提交上的那几个（结束时也不算 AI 的）
 */
async function commitUserPending(root: string, t: Turn): Promise<string[]> {
  // 别的一段对话（同时在答）正在改的不是用户的字，留给它自己那一轮提交
  const st = (await git.status(root)).filter((s) => !git.isInternalPath(s.path) && !othersFile(t, s.path))
  if (!st.length) return []
  try {
    await git.commitPaths(root, st.map((s) => s.path), git.describeChanges(st))
    return []
  } catch (e) {
    // 提交不上（没署名、锁一直不放）：不挡着这一轮；这几个记下来，结束时不算进 AI 那次，先单独再提交一次
    if (!(e instanceof git.GitError)) throw e
    console.error('全能模式开始前提交工作区的改动没成功', e.message)
    return st.map((s) => s.path)
  }
}

/** 命令行自己那几步里只读的（不改文件）；别的不认识的一律当成说不清改了什么 */
const READ_ONLY_STEPS = new Set(['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'Skill', 'LS', 'ToolSearch'])
/** 点了名改哪个文件的几步：工具名 → 路径在哪个字段 */
const FILE_STEPS: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path', Delete: 'file_path' }

/** 命令行这一步动了什么：点了名的库里文件记进 named（写到库外面的不管），说不清的（跑命令、子 Agent、不认识的）记 shell */
function noteStep(t: Turn, root: string, tool: string, input: Record<string, unknown>) {
  const key = FILE_STEPS[tool]
  if (!key) {
    if (!READ_ONLY_STEPS.has(tool)) t.shell = true
    return
  }
  const all = [input[key], ...(Array.isArray(input.paths) ? input.paths : [])].filter((x): x is string => typeof x === 'string')
  for (const p of all) {
    const rel = vaultRel(root, p)
    if (rel) t.named.add(rel)
  }
}

/** 命令行给的路径（绝对的、相对库的；macOS 上 /var 和 /private/var 是同一处）换成库里的相对路径，不在库里是 null */
function vaultRel(root: string, p: string): string | null {
  if (!p) return null
  const abs = isAbsolute(p) ? p : join(root, p)
  let real = root
  try {
    real = realpathSync(root)
  } catch {
    // 库目录读不到：只按给的路径比
  }
  for (const r of [root, real]) if (abs.startsWith(r + '/')) return abs.slice(r.length + 1)
  return null
}

/**
 * 这一轮改了的提交成一次：我们工具记下的，全能模式下再加上库里多出来的改动（编辑器存的字、软件自己写的不算，
 * 除非监听看到外面又改了它）。提交失败（没署名、锁一直不放）：照实说是哪几个文件，界面「再提交一次」只提交它们
 */
async function commitTurn(v: Vault, t: Turn, message: string): Promise<TurnCommit> {
  // 从看库里有什么改动到提交完，整段排在这个库的提交队里（@cn/git withCommitLock）：中间别的提交插不进来，不会把这一轮的改动收走一半
  return git.withCommitLock(v.root, () => commitTurnNow(v, t, message))
}

type TurnCommit = { commit: CommitInfo | null; kinds: Record<string, string>; failed?: AiCommitFailed; only?: { paths: string[]; message: string }; missing?: TurnMissing[] }
/** 这一轮 AI 写进笔记、库里找不到的链接（哪一篇、链接的字、写的目标） */
type TurnMissing = MissingLink & { path: string }

async function commitTurnNow(v: Vault, t: Turn, message: string): Promise<TurnCommit> {
  const kinds: Record<string, string> = Object.fromEntries(t.touched)
  /** 库里多出来的、不是这一轮 AI 改的：开始前就有、没提交上的；AI 没跑过命令时它没点名的（访达里删的、别的程序写的） */
  const others: git.FileStatus[] = []
  const changed = t.omni ? await git.status(v.root) : []
  // AI 自己写的文件（全能模式下用命令、Edit 写的）不等文件监听：监听晚到时认不出是这一轮写的，开着的那篇不亮、字不长（Vault.recheck）。
  // 这一轮这时在 closing 里，agentExternal 照样算在它头上
  await v.recheck(changed.map((s) => s.path))
  if (t.omni)
    for (const s of changed) {
      if (git.isInternalPath(s.path) || kinds[s.path]) continue
      // 同时在答的另一段对话写的：归它那一轮提交（不当成这一轮的，也不当成用户的）
      if (othersFile(t, s.path)) continue
      // 软件自己写过的（编辑器存的字）不算，除非外面又改了它：监听报过的，或者磁盘上已经不是软件最后写下的（监听还没来得及报）
      if (t.own.has(s.path) && !t.external.has(s.path) && !(/\.md$/i.test(s.path) && (await v.changedOutside(s.path)))) continue
      if (!t.named.has(s.path) && (t.before.has(s.path) || !t.shell)) {
        others.push(s)
        continue
      }
      // ui-text-keep：改动种类的键（新 / 改 / 删），界面上照 ai-change.tsx 显示
      kinds[s.path] = s.code.includes('D') ? '删' : s.code === '??' || s.code[0] === 'A' ? '新' : '改'
    }
  // AI 新建的带钟点的待办忘了写 🔔 的补「🔔 准时」（用户这一问说了不要提醒的不补），和 AI 的改动在同一次提交里
  if (!t.noRemind) await remindTurn(v, kinds)
  // AI 往笔记里新加、没包进 [!ai] 块的整段补包上（task-dtc34），和 AI 的改动在同一次提交里
  if (t.aiWrote) await wrapTurn(v, t, kinds)
  // AI 这一轮写进笔记的库内链接改成 [[双链]]、找不到的记下来标在回答下面（task-r79us），和 AI 的改动在同一次提交里
  const missing = await linkTurn(v, t, kinds)
  // 不是 AI 的先单独提交一次，说明照改了什么写（「删除 15 个文件：…」），不挂 AI 的名字；提交不上就留在工作区，等下次自动提交
  if (others.length)
    await git.commitPaths(v.root, others.map((s) => s.path), git.describeChanges(others)).catch((e: unknown) => {
      if (!(e instanceof git.GitError)) throw e
      console.error('这一轮里不是 AI 的改动提交失败', e.message)
    })
  const paths = Object.keys(kinds)
  // AI 这一轮新建的 .html（全能模式自己写的图）：文件树里打开过以前带「新」的小圆点（task-009pm，同存进库的图）
  const figs = paths.filter((p) => kinds[p] === '新' && /\.html?$/i.test(p))
  if (figs.length) send('fig:new', figs)
  const miss = missing.length ? { missing } : {}
  if (!paths.length) return { commit: null, kinds, ...miss }
  try {
    const hash = await git.commitPaths(v.root, paths, message)
    send('files:changed')
    if (hash) return { commit: (await git.log(v.root, 1, hash))[0] ?? null, kinds, ...miss }
    // 没有要提交的了：这一轮的改动已经被别的提交（「现在提交」、开始前就在跑的自动提交）带走了。照实认出是哪一次，
    // 界面写「已经记进历史」、照样给撤回，撤回只撤那次里这一轮改的几个文件（不是报 pathspec 的错）
    const at = await git.lastCommitOf(v.root, paths)
    const taken = at ? (await git.log(v.root, 1, at))[0] : undefined
    if (taken && Date.parse(taken.date) >= t.startedAt - 1000) return { commit: taken, kinds, only: { paths, message }, ...miss }
    return { commit: null, kinds, ...miss }
  } catch (e) {
    if (!(e instanceof git.GitError)) throw e
    console.error('AI 这一轮改完提交失败', e.message)
    send('files:changed')
    return { commit: null, kinds, failed: { failed: commitErrorText(e.message), paths, message }, ...miss }
  }
}

/** 这一篇在上一次提交里的样子（那时还没有它是空的）；CRLF、BOM 照编辑器读的去掉 */
async function headText(root: string, path: string): Promise<string> {
  const there = (await git.git(root, ['ls-tree', '--name-only', 'HEAD', '--', path]).catch(() => '')).trim()
  if (!there) return ''
  return (await git.git(root, ['show', `HEAD:${path}`])).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

/**
 * 这一轮结束补包（task-dtc34）：这一轮改了的每篇笔记（不是新建的）和这一轮开始时（上一次提交，开始前用户的字已经单独提交了）比，
 * AI 纯新增、没包的整段包成 [!ai] 块；改了用户原有字的地方不包（那是「改」，照「AI 动过」的光和历史看）。
 * 这一轮里用户自己在同一篇打的整段不包：按这一篇的每一版（trail）认，编辑器存下的那一版比上一版多出来的是用户打的。
 * 写回磁盘、告诉开着这篇的编辑器（按外部改动合并），和 AI 的改动一起提交，「撤回」一下都撤掉
 */
async function wrapTurn(v: Vault, t: Turn, kinds: Record<string, string>) {
  for (const [path, kind] of Object.entries(kinds)) {
    if (kind !== '改' || !/\.md$/i.test(path) || git.isInternalPath(path)) continue
    const before = await headText(v.root, path)
    // 直接读磁盘，不经 Vault（Vault.read 会把这一版记成「软件读到过的」，监听就不再报 AI 刚写的那一下，编辑器收不到）
    const disk = await readForTurn(v.abs(path))
    if (!disk) continue
    let prev = blockKeys(before)
    const mine = new Set<string>()
    for (const e of t.trail) {
      if (e.path !== path) continue
      const now = blockKeys(e.text)
      if (e.own) for (const k of now) if (!prev.has(k)) mine.add(k)
      prev = now
    }
    const r = wrapNewBlocks(before, disk.text, t.aiWrote!, (k) => mine.has(k) || !!t.plain?.has(k), await cardPerPara(disk.text, path, () => bridge<AgentContext>('context')))
    if (!r.wrapped) continue
    // 像外面改的一样写（不记进 Vault）：监听读到磁盘上最新的那一版交给编辑器，编辑器照「外部改动不丢正在打的字」三方合并。
    // 以前用 Vault.write + 直接发 note:changed：编辑器刚存过字时，这份旧的字排在后面合进去，把用户刚打的字当成被删掉了
    // 监听报过 AI 写的那一下（编辑器已经拿到 AI 的字、正在长）：这一回只当外部改动合并，不当 AI 又写了一回；
    // 还没报过（AI 写完这一轮马上就答完，两下会并成一下报）：这一回就是编辑器头一次见到 AI 的字，照旧当 AI 写的、一点点长出来
    await writeForTurn(v, path, r.text, disk)
  }
}

/** 这一轮结束补写（补包 AI 块、补提醒）前读的那一版：字、换行和 BOM、读到时文件的样子（写的时候比，中间有人写过就不写） */
async function readForTurn(abs: string): Promise<(ReturnType<typeof decodeNote> & { stamp: FileStamp }) | null> {
  const cur = await readStamped(abs)
  return cur ? { ...decodeNote(cur.bytes), stamp: cur.stamp } : null
}

/**
 * 补写这一篇，只在它还是读到的那一版时写（@cn/atomic 的 expect：换上去前最后一刻比修改时间、大小、inode）。
 * 以前先读一遍比字、再整篇写：比完到写下去之间编辑器正好存了用户刚打的字，就被这份没有那几个字的盖掉，
 * 编辑器再照外部改动合进来，打的字当成被删了（xickf-ai-after-sync 偶发少了「我正在打的字」）。中间有人写过：这次不补，AI 的改动照样提交
 */
async function writeForTurn(v: Vault, path: string, text: string, disk: NonNullable<Awaited<ReturnType<typeof readForTurn>>>) {
  wrapWrites.set(path, { at: Date.now(), grow: await v.changedOutside(path) })
  try {
    await atomicWrite(v.abs(path), encodeNote(text, disk.meta), { expect: disk.stamp })
    // 也不等文件监听：开着的编辑器马上照外部改动合进来（同 commitTurnNow 开头的 recheck）
    await v.recheck([path])
  } catch (e) {
    wrapWrites.delete(path)
    if (!(e instanceof ChangedOutsideError)) throw e
  }
}

/**
 * 这一轮结束补改链接（task-r79us）：AI 自己写文件（全能模式的 Write、Edit、跑命令）改了的笔记里，这一轮新出现的 [字](路径.md)
 * 认得出是库里哪一篇的改成 [[双链]]，认不出的原样留着、记下来（回答下面标出来）；这一轮以前就在的链接（和上一次提交比，原文里有同样一截）一个字不动。
 * 我们的写笔记工具写的那几篇落盘前已经改过，这里只记还有哪些找不到；改名、挪动时软件自己跟着改的链接（旅行.md 里的 [冰岛](新路径)）不碰。写盘照 wrapTurn
 */
async function linkTurn(v: Vault, t: Turn, kinds: Record<string, string>): Promise<TurnMissing[]> {
  const out: TurnMissing[] = []
  for (const [path, kind] of Object.entries(kinds)) {
    if ((kind !== '改' && kind !== '新') || !/\.md$/i.test(path) || git.isInternalPath(path)) continue
    // AI 自己写的：命令行点了名的、这一轮我们的工具没碰过的（全能模式下跑命令改的）
    const own = t.named.has(path) || !t.touched.has(path)
    if (!own && !t.linked.has(path)) continue
    const disk = await readForTurn(v.abs(path))
    if (!disk || !disk.text.includes('](')) continue
    const before = kind === '改' ? await headText(v.root, path) : ''
    const r = await fixLinks(v.root, path, disk.text, (raw) => before.includes(raw))
    for (const m of r.missing) out.push({ ...m, path })
    if (own && r.text !== disk.text) await writeForTurn(v, path, r.text, disk)
  }
  return out
}

/**
 * 这一轮结束补提醒（待办默认提醒，2026-11-24 用户定）：这一轮新建、改了的每篇笔记和这一轮开始时比，新多出来的、有日子有钟点、
 * 没写 🔔 的待办加「🔔 准时」（@cn/tasks remindNewTimed）。写盘照 wrapTurn：像外面改的一样写，编辑器三方合并不丢正在打的字
 */
async function remindTurn(v: Vault, kinds: Record<string, string>) {
  for (const [path, kind] of Object.entries(kinds)) {
    if ((kind !== '改' && kind !== '新') || !/\.md$/i.test(path) || git.isInternalPath(path)) continue
    const disk = await readForTurn(v.abs(path))
    if (!disk) continue
    const r = remindNewTimed(await headText(v.root, path), disk.text)
    if (!r.n) continue
    await writeForTurn(v, path, r.text, disk)
  }
}

/** 这一轮结束补包写的（路径 → 什么时候、要不要当 AI 写的长出来） */
const wrapWrites = new Map<string, { at: number; grow: boolean }>()

export interface AgentTurnResult {
  outcome: EngineOutcome | null
  /** 中途出错或停下（已经改了的照样提交了） */
  error?: string
  /** 中途出错或停下时的会话号（答完的在 outcome 里） */
  session?: string
  commit: CommitInfo | null
  kinds: Record<string, string>
  /** 改好了、提交没成功 */
  failed?: AiCommitFailed
  /** 这一轮的改动已经被别的提交带走了（commit 是那一次）：只算、只撤回这几个文件 */
  only?: { paths: string[]; message: string }
  /** 改名、挪动了的：新路径 → 旧路径 */
  moved?: Record<string, string>
  /** 这一轮 AI 写进笔记、库里找不到的链接（linkTurn） */
  missing?: TurnMissing[]
  /** 这一问带了什么（自定义指令、文件夹指令、提示词、记忆）：回答头「指令 N · 记忆 N」 */
  used?: AnswerUsed
  /** 这一轮 AI 记下的（memory_add）：回答下面「已记住：……」 */
  remembered?: Remembered[]
}

/**
 * 跑一轮能动手的对话（AI 对话、读 PDF 共用）：给我们的 MCP 工具；全能模式开着时命令行自己的工具也全给，它的每一步发成步骤行。
 * 这一轮 AI 改了的提交成一次「AI：subject」；中途出错、停下也把已经改了的提交掉：改动永远能撤回。
 * id：外圈、提示条、「停下」认的编号；omni：调的人读的开关（和它写进话里的【模式】一致）
 */
export async function runAgentTurn(o: {
  id: number
  engine: EngineId
  omni: boolean
  ac: AbortController
  subject: string
  emit(e: AiEvent): void
  run: Omit<EngineRun, 'cwd' | 'mcp' | 'omni' | 'onStep' | 'signal'>
  /** AI 往笔记里新加的整段包成 [!ai] 块时头上写的（AI 对话、旁支给；读 PDF 不给，它的笔记有自己的写法） */
  aiWrote?: AiWrote
  /** 手机全能模式：要点头的那几下在手机上问（见 Turn.confirm） */
  confirm?: PhoneConfirm
  /** 这一问派的后台子 Agent 记在哪段对话、做完以后主 Agent 自己接着说的那一轮往哪写（task-wejy8）；不给就不记 */
  later?: LaterHost
  /** 设置 › 个性化：哪个功能（自定义指令「用于」那几项）、在哪篇上问的（文件夹指令往上找）；不给是 AI 对话、没有当前文档 */
  personal?: { feature: Feature; path?: string | null; from?: string }
  /**
   * 立即发送的收件箱由调的人给（手机经 Mac 问，task-iyrl6：Mac 给手机的服务一问一个，手机 POST /v1/interject 往里放）：
   * 这家能插话才交给引擎；开、关和没取走的几句由给的人管（这里不关、不报 mid-back）。不给照旧自己开一个（界面经 ai:turn:interject 放）
   */
  inbox?: HostInbox | null
}): Promise<AgentTurnResult> {
  const v = needVault()
  const eng = host?.engine?.(o.engine) ?? engine(o.engine)
  askRound = o.id
  // 发出了第一问：迁移那一次的提示不再出（task-yt3kj）。别的软件借这一套跑（画布今日）时不算：提示在画布笔记右栏，用户还没看到（task-hamet）
  if (!host && store.modelNotice()) store.modelNoticeDone(false)
  const t: Turn = { noRemind: NO_REMIND_RE.test(o.subject), id: o.id, engine: o.engine, touched: new Map(), checked: new Set(), acts: new Set(), whole: new Set(), webLit: new Set(), linked: new Set(), docs: new Map(), boardTools: 0, tally: noTally(), signal: o.ac.signal, omni: o.omni, own: new Set(), external: new Set(), moved: new Map(), movedN: 0, named: new Set(), shell: false, before: new Set(), wrote: false, emit: o.emit, ...(o.aiWrote ? { aiWrote: o.aiWrote } : {}), ...(o.confirm ? { confirm: o.confirm } : {}), trail: [], startedAt: Date.now(), remembered: [], ...(o.personal?.from ? { from: o.personal.from } : {}) }
  let outcome: EngineOutcome | null = null
  let error: string | undefined
  /** 没答完（停下、出错）时引擎给的会话号：已经做了的几步在这个会话里，「接着做」接着它 */
  let session: string | undefined
  let token: { token: string; own: boolean } | null = null
  let used: AnswerUsed | undefined
  liveTurns.add(t)
  // 这一轮提交完之前，自动提交、闲时梦游不碰库里没提交的改动（bulk.ts）
  const endTurn = aiTurnBegin()
  turns.set(o.id, o.ac)
  // 立即发送（task-irkps）：能插进去的这几家给一个收件箱，界面经 ai:turn:interject 往里放；AI 读到了报 mid-seen
  const given = o.inbox !== undefined
  const inbox = !canInterject(o.engine, { tools: true }) ? null : given ? o.inbox! : createInbox((id) => o.emit({ type: 'mid-seen', id }))
  if (inbox && !given) inboxes.set(o.id, { inbox, engine: o.engine })
  // 话里写的、贴的文件：web_upload 能传它们
  noteGiven(o.run.prompt, o.run.images)
  try {
    await saveAll()
    if (o.omni) for (const p of await commitUserPending(v.root, t)) t.before.add(p)
    const server = await ensureMcp()
    // 这段对话的常驻进程还开着（后台子 Agent 在跑）：这一问写进它，MCP 令牌接着用它起的时候那一个
    // 只有权限、档没变时这一问才会写进常驻进程（全能模式关了、换了档另起一个，拿新令牌）
    // 跟着这台电脑走时还要模型一样（claudeSig，task-yt3kj）
    const liveToken = o.run.session ? eng.live?.(o.run.session, { omni: o.omni, ...(o.run.effort ? { effort: o.run.effort } : {}), ...(o.run.appendSystem ? { appendSystem: true } : {}), mcp: { url: '', token: '', tools: [] }, ...(followUser() ? { userConfig: true, ...(o.run.model ? { model: o.run.model } : {}) } : {}) })?.token : undefined
    token = liveToken ? { token: liveToken, own: true } : tokenFor(server, o.engine)
    if (token.own) byToken.set(token.token, t)
    // 设置 › 个性化：自定义指令、文件夹指令、记忆放在这一问的最前面（AI 对话、读 PDF、手机都走这里）；回答头「指令 N · 记忆 N」照它
    const head = personalHead(o.personal?.feature ?? 'chat', o.personal?.path)
    used = head.used
    /** 点了「不要」的那几步（步骤行的 id）：它做完报出错时原因写「没点头」 */
    const denied = new Set<string>()
    /** Mac 上要先问的那几步（删、整篇覆盖有手写、图片的笔记）：步骤行画成「等你点头」，回答下面出两颗按钮 */
    const asks = new Map<string, ContentHit>()
    // 用户点了「拒绝」：问过的都忘掉（AI 下一轮再来还得再问）
    if (isReject(o.subject)) forgetAsked()
    const tk = token.token
    // 跟着这台电脑走（task-yt3kj）：库里没有库规则就建一份（单独提交一次；用户改过的不动）
    const follow = followUser()
    if (follow) await ensureVaultRules(v.root)
    outcome = await eng.run({
      ...o.run,
      ...(head.text ? { prompt: `${head.text}${o.run.prompt}` } : {}),
      ...(follow ? { userConfig: true } : {}),
      cwd: v.root,
      mcp: { url: server.url, token: token.token, tools: mcpSpecs().map((x) => x.name) },
      omni: o.omni,
      // 命令行自己写库里的文件（全能模式的 Write、Edit）之前：别的一段对话在写它就等着（Claude Code 走 PreToolUse 钩子）
      beforeWrite: async (abs: string) => {
        const rel = vaultRel(v.root, abs)
        if (rel) await claimWrite(t, rel)
      },
      // 手机全能模式、画布今日：命令行自己那一步要点头的（删、推送、发、上传、改库外东西）先问（四家同一道，step-gate.ts）；
      // Mac 全能模式：删、整篇覆盖有手写或图片的笔记先问（contentStepGate，task-7e7ls）。
      // 两种都先过 vaultMoveGate：用 mv、git mv 挪库里的文件这一步不做，叫它改用 note_move（链接跟着改，task-6uzxt）
      ...(o.confirm
        ? { beforeTool: firstNo(vaultMoveGate(v.root), stepGate(v.root, t.id, async (s) => (await o.confirm!(s)) || (denied.add(s.id), false), noText)) }
        : o.omni
          ? { beforeTool: firstNo(vaultMoveGate(v.root), contentStepGate(v.root, t.id, (id, hit) => asks.set(id, hit))) }
          : {}),
      // 命令行自己的那一步（全能模式下跑命令、写文件、上网搜）：在做转圈、做完绿勾，和我们工具的步骤行一样
      onStep: (st) => {
        if (st.status === 'run') noteStep(t, v.root, st.tool, st.input)
        // 改一篇笔记的那一步（Edit、Write）开始：那篇整篇亮，界面就知道 AI 正在改哪篇（没开着的那篇监听不报，
        // 当前那篇顶上靠这个说「AI 正在改《…》」，点了打开再跳，task-qxcub）；开着的那篇本来写进来时也亮，这里只是早一步
        if (st.status === 'run' && EDIT_TOOLS.has(st.tool)) for (const p of stepPaths(st.tool, st.input, v.root)) if (/\.md$/i.test(p)) docGlow(t, p)
        // 没点头、挡下的那一步：原因写「没点头」（Claude Code 报的是「PreToolUse:Bash hook error: …」，Codex 是 declined，Gemini、OpenCode 是 rejected）
        const detail = st.status === 'err' && (denied.has(`${t.id}-${st.id}`) || st.detail?.includes(noText().slice(0, 12))) ? '没点头' : st.detail
        const ask = st.status === 'err' ? asks.get(`${t.id}-${st.id}`) : undefined
        if (ask) return o.emit({ ...cliStep(`${t.id}-${st.id}`, st, v.root), label: `等你点头：${hitLabel(ask)}`, status: 'ask', risk: ask.kind })
        // Claude Code 自己的权限设置要问的那一步、AI 问用户的选择题（跟着这台电脑走，permissionPrompt）
        const perm = st.status === 'err' ? permAsks.get(st.id) : undefined
        if (perm) {
          permAsks.delete(st.id)
          const base = cliStep(`${t.id}-${st.id}`, st, v.root)
          // 不翻：步骤行（和别的步骤行一样是中文）
          return o.emit({ ...base, label: perm.risk === 'question' ? `等你回答：${perm.label}` : `等你点头：${perm.label}`, ...(perm.code ? { code: perm.code } : {}), status: 'ask', risk: perm.risk, ...(perm.choices ? { choices: perm.choices } : {}) })
        }
        o.emit(cliStep(`${t.id}-${st.id}`, { ...st, ...(detail ? { detail } : {}) }, v.root))
      },
      // 后台子 Agent（Claude Code 全能模式）：清单记在这段对话上，做完以后主 Agent 自己接着说的那一轮写进这段对话；
      // 常驻进程退了，这一问的 MCP 令牌才收回
      ...(o.later && agents ? { later: agents.later(o.later.key, eng, () => laterReply(o.later!, o.engine, v.root), () => laterClosed(o.later!, tk)) } : {}),
      ...(inbox ? { inbox } : {}),
      signal: o.ac.signal,
    })
    if (o.later) agents?.bind(o.later.key, outcome.session)
  } catch (e) {
    error = (e as Error).name === 'AbortError' || o.ac.signal.aborted ? '停下了' : await diagnose(o.engine, explain(o.engine, String((e as Error).message ?? e)))
    session = sessionOf(e)
  } finally {
    liveTurns.delete(t)
    closing.add(t)
    if (t.omni) omniEndedAt = Date.now()
    turns.delete(o.id)
    // 没来得及交给 AI 的（最后一步时的空当、出错停下）：界面退回排队，当下一问的第一句，不丢
    if (inbox && !given) {
      if (inboxes.get(o.id)?.inbox === inbox) inboxes.delete(o.id)
      const left = inbox.close()
      if (left.length) o.emit({ type: 'mid-back', ids: left.map((x) => x.id) })
    }
    if (token?.own) {
      // 常驻进程还开着（后台子 Agent 在跑）：令牌留给它，两问之间子 Agent 调我们的工具算在它那一段上（bgTurn），
      // 下一问接着用；进程退出时收回（laterClosed）
      const sess = outcome?.session ?? session ?? o.run.session
      const bg = o.later && sess && eng.live?.(sess)?.token === token.token ? bgTurn(o.later.key) : null
      if (bg) byToken.set(token.token, bg)
      else {
        byToken.delete(token.token)
        mcp?.revoke(token.token)
      }
    }
    // 网页里的指针收起，剪下的标记留着
    if (t.acts.has('web')) await web.endWebAct()
  }
  let done: Awaited<ReturnType<typeof commitTurn>> | null = null
  try {
    done = await commitTurn(v, t, `AI：${subject(o.subject)}`)
  } finally {
    // 提交好了再收光：做完的提示条带「撤回」（就是这一次提交），停下、出错的变灰淡掉；提交出了错也收
    // 改到的每一篇这次提交里加减了几行（和改动卡上的 +N −M 同一个数）
    const lines = t.docs.size && done?.commit ? Object.fromEntries(done.commit.files.filter((f) => t.docs.has(f.path)).map((f) => [f.path, { added: f.added, removed: f.removed }])) : undefined
    closing.delete(t)
    endTurn()
    releaseWrites(t)
    if (t.acts.size || t.wrote) act({ turn: t.id, kind: 'end', stopped: o.ac.signal.aborted || !!error, commit: done?.commit?.hash ?? null, tally: t.tally, ...(lines ? { lines } : {}) })
  }
  const { commit, kinds, failed, only, missing } = done
  const moved = t.moved.size ? Object.fromEntries(t.moved) : undefined
  return { outcome, ...(error ? { error } : {}), ...(session ? { session } : {}), commit, kinds, ...(failed ? { failed } : {}), ...(only ? { only } : {}), ...(moved ? { moved } : {}), ...(missing ? { missing } : {}), ...(used ? { used } : {}), ...(t.remembered.length ? { remembered: t.remembered } : {}) }
}

/** 软件自己写了库里这个文件（编辑器存字、剪藏、速记、改名挪动）：正在答的全能模式那几轮不把它算成 AI 改的 */
export function agentOwnWrite(path: string, text?: string) {
  for (const t of liveTurns) {
    if (t.omni) t.own.add(path)
    if (t.aiWrote && text !== undefined && /\.md$/i.test(path)) t.trail.push({ path, own: !aiWriting.has(path), text })
  }
}

/** 我们的工具正在写的这几篇（editNote）：软件自己写的，但是是 AI 的字 */
const aiWriting = new Set<string>()

/**
 * 监听看到库里这个文件在外面改了（AI 自己的工具改的）：正在答的全能模式那几轮把它算回 AI 改的；
 * 是笔记就告诉界面这是最新那一轮 AI 写的（紧接着的 note:changed 合进编辑器时新的字一点点长出来，task-6kun1）
 */
export function agentExternal(path: string, text?: string) {
  // 答完、正在提交的那一轮（closing）也算：提交前 Vault.recheck 替晚到的监听对账，报的就是这一轮 AI 写的，要记进它的 external、trail，
  // 不然「编辑器也存过这篇」时会被当成软件自己写的、不进这一轮的提交
  for (const t of [...liveTurns, ...closing]) {
    if (t.omni) t.external.add(path)
    if (t.aiWrote && text !== undefined && /\.md$/i.test(path)) t.trail.push({ path, own: false, text })
  }
  if (!/\.md$/i.test(path)) return
  // 这一轮结束补包成 AI 块写的那一下：编辑器照外部改动合并就好，不是 AI 又写了字
  const wrapped = wrapWrites.get(path)
  if (wrapped) {
    wrapWrites.delete(path)
    if (!wrapped.grow && Date.now() - wrapped.at < 10_000) return
  }
  // 答完了、还在提交（还没发 end）的那一轮也算：AI 写完紧接着答完，监听晚到几十毫秒，那篇照样整篇亮、和这一轮一起收
  // 几段对话同时在答：算在正写着这一篇的那一轮上
  const w = writers.get(path)
  const t = (w && (liveTurns.has(w) || closing.has(w)) ? w : null) ?? [...liveTurns].reverse().find((x) => x.omni) ?? [...closing].reverse().find((x) => x.omni)
  if (t) wroteNote(t, path)
  // 写完紧接着这一轮就答完了（监听晚到几十毫秒）：照样是 AI 写的，只是没有还在答的一轮了（不挂「AI 在写这一段」到这一轮做完）
  else if (Date.now() - omniEndedAt < 3000) act({ turn: 0, kind: 'wrote', path })
}

/** 全能模式最近一轮答完的时候（AI 自己写的文件，监听可能在这一轮结束后才报） */
let omniEndedAt = 0

/** 这一轮 AI 写了这一篇：界面上开着它的编辑器、白板认这一下（DESIGN.v3 2.3「字一点点长出来」） */
function wroteNote(t: Turn, path: string) {
  t.wrote = true
  // 先亮整篇再说写了：编辑器合进这次改动时已经认得是整篇在改（那一段只画竖线、不再挂一颗「停下」）
  docGlow(t, path)
  act({ turn: t.id, kind: 'wrote', path })
}

/** 全能模式开着没有（读 PDF 那边写【模式】、跑引擎用） */
export const omniOn = () => store.omni()

/** 会话接不上时补的最近几轮 */
function historyOf(msgs: StoredMsg[]): string | undefined {
  const recent = msgs.filter((m) => m.text).slice(-10)
  if (!recent.length) return undefined
  const lines = recent.map((m) => `${m.role === 'user' ? '用户' : 'AI'}：${(m.text ?? '').slice(0, 600)}`)
  return `之前聊过的（供参考）：\n${lines.join('\n')}`
}

const turns = new Map<number, AbortController>()
/** 正在答的那几问的收件箱（立即发送，task-irkps）：编号 → 收件箱 */
const inboxes = new Map<number, { inbox: HostInbox; engine: EngineId }>()

/** 界面立即发送的一句：交给那一问的收件箱；那一问结束了、这家只能排队回 false（界面照旧排队） */
/** 界面立即发送的一句（画布今日的主进程也调它：它的 AI 一轮也是 runAgentTurn） */
export async function interject(id: unknown, mid: unknown): Promise<boolean> {
  const m = mid as { id?: unknown; text?: unknown; mats?: unknown } | null
  if (typeof id !== 'number' || !m || typeof m.id !== 'string' || !/^[\w-]{1,80}$/.test(m.id) || typeof m.text !== 'string' || m.text.length > 20_000) return false
  const h = inboxes.get(id)
  // 带的材料（task-irkps 第二轮）：引用是字，照问的那一句一样写成 ①② 后面列出每块；图只给能收图的那家（Claude Code），别家回 false 照旧排队
  const mats = m.mats === undefined ? undefined : checkMaterials(m.mats)
  if (!h || (!m.text.trim() && !mats?.length)) return false
  const names = imageNames(mats)
  if (names.length && !canInterjectImages(h.engine, { tools: true })) return false
  const images = names.length ? await pastedImages(names) : []
  return h.inbox.push({ id: m.id, text: mats?.length ? withMaterials(m.text, mats) : m.text, ...(images.length ? { images } : {}) })
}

/** 界面给的旁支：形状不对的不收（编号只许字母数字和 -，主进程按它记会话号） */
function checkSides(x: unknown[]): ChatSide[] {
  return x.filter((s): s is ChatSide => {
    const o = s as Partial<ChatSide> | null
    return !!o && typeof o.id === 'string' && /^[\w-]{1,80}$/.test(o.id) && typeof o.msg === 'number' && typeof o.quote === 'string' && Array.isArray(o.msgs) && typeof o.createdAt === 'number'
  })
}

/** 地方的 key、名字：界面给的，进文件名前过一遍 */
function placeOf(p: unknown): { key: string; label: string } | null {
  if (p === undefined) return null
  const o = p as { key?: unknown; label?: unknown }
  if (!o || typeof o.key !== 'string' || !o.key || o.key.length > 4000 || typeof o.label !== 'string' || o.label.length > 400) throw new Error('AI 参数不对')
  return { key: o.key, label: o.label }
}

/** 界面给的这段对话挂着的那篇（【出图存哪】）：库里的 .md 路径，认不出的当没有 */
const figNoteOf = (p: unknown): string | null => (typeof p === 'string' && /\.md$/i.test(p) && !p.startsWith('/') && !p.split('/').includes('..') ? p : null)

async function runTurn(req: TurnRequest): Promise<TurnResult> {
  if (!IDS.includes(req.engine) || typeof req.text !== 'string' || typeof req.id !== 'number') throw new Error('AI 参数不对')
  if (req.subject !== undefined && (typeof req.subject !== 'string' || !req.subject.trim() || req.subject.length > 400)) throw new Error('AI 参数不对')
  const place = placeOf(req.place)
  const mats = checkMaterials(req.mats)
  // 不同的对话能同时答（AI 对话同时跑），同一段对话一次一问
  const busyKey = place?.key ?? `#${req.id}`
  if (busyPlaces.has(busyKey)) throw new Error('这段对话上一问还没答完，等它答完或者先停下')
  const v = needVault()
  busyPlaces.add(busyKey)
  // 一开始就登记「停下」（读贴的图、拼话这一会儿按停下也算数）
  const ac = new AbortController()
  turns.set(req.id, ac)
  let text = ''
  try {
    // 接着这个地方自己的会话（D 组 CN-132）；没给地方就不接着谁。系统提示改过版本的旧会话不再接着聊
    const chat = place ? store.chat(v.root, place.key) : null
    const omni = store.omni()
    // 这一问的模型、effort 不对（界面给的）：照旧当这一轮出错说回去，不当成调用失败
    let picked: ReturnType<typeof chatRun>
    try {
      picked = chatRun(req.engine, req)
    } catch (e) {
      return { text: '', commit: null, kinds: {}, error: String((e as Error).message ?? e) }
    }
    const wrote = wroteFor(req.engine, req, place, req.id)
    // 跟着这台电脑走（task-yt3kj）：库规则先建好，再记这段对话开的时候的配置戳（以后变了问框上方提示「新对话起生效」）
    const stamp = await cfgStampNow(req.engine, v.root)
    const system = agentSystem(req.engine, req.engine === 'claude' ? '' : await vaultRulesNow(v.root))
    const sv = systemVersion(AGENT_VERSION, system)
    const r = await runAgentTurn({
      id: req.id,
      engine: req.engine,
      omni,
      ac,
      subject: req.subject ?? req.text,
      emit: (e) => emit(req.id, e),
      aiWrote: wrote,
      personal: { feature: 'chat', path: docOf(req.context), ...(place ? { from: `对话《${place.label}》` } : {}) },
      ...(place ? { later: chatLater(place) } : {}),
      run: {
        ...picked,
        // 开头一行是现在开没开全能模式（系统提示在一个会话里定死了，开关随时会换）；【AI 块】这一问往笔记里新加的段落包成的头；
        // 引用的材料：字里的 ①②，后面按同一套编号列出每块
        prompt: `${modeLine(omni, req.engine, v.root, req.text)}\n${aiBlockLine(aiWroteHead(wrote))}\n${figDirLine(figNoteOf(req.figNote))}\n${describeContext(req.context)}\n${await vaultNotes(v.root, req.context, req.text)}\n\n用户说：\n${withMaterials(req.text, mats)}${langTail(req.text)}`,
        system,
        session: place ? store.session(v.root, place.key, req.engine, sv) : undefined,
        history: chat ? historyOf(chat.msgs.filter((m) => !(m.role === 'user' && m.text === req.text))) : undefined,
        images: await pastedImages(req.pasted),
        onText: (delta) => {
          text += delta
          emit(req.id, { type: 'text', delta })
        },
      },
    })
    // 回答里的库内链接改成 [[双链]]（task-r79us）：记进笔记的、以后再看的都是这份，写在哪一篇里都点得开
    text = (await fixLinks(v.root, '', (r.outcome?.text || text).replace(/\n{3,}/g, '\n\n'))).text
    // 没答完也记下会话号：「接着做」、接着问都接着这个会话，不开新会话（以前只记答完的，停下以后下一问从头开、只补几句之前聊过的）
    const session = r.outcome?.session ?? r.session
    if (place && session) store.setSession(v.root, place.key, req.engine, session, sv)
    if (place && session && stamp) store.setCfg(v.root, place.key, req.engine, stamp)
    const by = ranBy(req.engine, r.outcome, picked)
    return { text, commit: r.commit, kinds: r.kinds, ...(r.error ? { error: r.error } : {}), ...(r.failed ? { failed: r.failed } : {}), ...(r.only ? { only: r.only } : {}), ...(r.moved ? { moved: r.moved } : {}), ...(r.missing ? { missing: r.missing } : {}), ...(r.used ? { used: r.used } : {}), ...(r.remembered ? { remembered: r.remembered } : {}), ...(by ? { by } : {}) }
  } finally {
    busyPlaces.delete(busyKey)
    turns.delete(req.id)
  }
}

/** 这一问之前的配置戳（问完记进这段对话，store.setCfg）；先把库规则建好再算，不然刚建的那份会被当成用户改的。没跟着这台电脑走、不是命令行是 null */
export async function cfgStampNow(engine: EngineId, root: string): Promise<ConfigStamp | null> {
  if (!followUser()) return null
  await ensureVaultRules(root)
  return isCli(engine) ? engineConfigStamp(engine, root) : null
}

/**
 * 这段对话（这一家命令行的那个会话）开的时候以后，用户改了哪几个配置文件（规矩和它 @ 引用的、库规则、技能、子 Agent、设置、MCP）：
 * 只 stat，不读大文件（@cn/ai-engines user-config.ts）。没跟着这台电脑走、这段还没开会话、没改过：空
 */
export function configChanged(place: unknown, engine: unknown): string[] {
  const v = deps?.vault()
  const p = placeOf(place)
  if (!v || !p || !followUser()) return []
  const was = isCli(engine) ? store.chat(v.root, p.key).cfg?.[engine] : undefined
  if (!isCli(engine) || !was) return []
  const now = engineConfigStamp(engine, v.root)
  if (now.key === was.key) return []
  const home = homedir()
  return stampChanged(was.files, now.files).map((f) => (f.startsWith(v.root + '/') ? f.slice(v.root.length + 1) : f.startsWith(home + '/') ? `~/${f.slice(home.length + 1)}` : f))
}

/** 搜以前的对话（chats_search）：问的和答的里每个词都打中的那几轮，新的在前，最多 5 段 */
function searchStoredChats(q: string): { label: string; at: number; ask: string; answer: string }[] {
  const v = deps?.vault()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!v || !words.length) return []
  const out: { label: string; at: number; ask: string; answer: string }[] = []
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)
  for (const f of store.chatFiles(v.root)) {
    let c: { label?: string; msgs?: StoredMsg[]; older?: { msgs?: StoredMsg[] }[] }
    try {
      c = JSON.parse(readFileSync(f, 'utf8'))
    } catch {
      continue
    }
    const all = [...(c.older ?? []).flatMap((o) => o.msgs ?? []), ...(c.msgs ?? [])]
    for (let i = 0; i < all.length; i++) {
      const u = all[i]!
      const a = all[i + 1]
      if (u.role !== 'user' || !u.text || a?.role !== 'ai' || !a.text) continue
      const hay = `${u.text}\n${a.text}`.toLowerCase()
      if (words.every((w) => hay.includes(w))) out.push({ label: c.label ?? '', at: a.time ?? u.time ?? 0, ask: cut(u.text, 200), answer: cut(a.text, 400) })
    }
  }
  return out.sort((x, y) => y.at - x.at).slice(0, 5)
}

/** 这一问在哪篇上问的（文件夹指令从它往上找）：标签开着的笔记、PDF */
const docOf = (ctx: AgentContext | undefined): string | null => (ctx?.tab?.path && typeof ctx.tab.path === 'string' ? ctx.tab.path : null)

/** 正在答的那几段对话（地方的 key）：同一段一次一问，不同的几段能同时答 */
const busyPlaces = new Set<string>()

/** 手机全能模式附在系统提示后面的（不翻：给 AI 的提示词） */
// ui-text-keep：写给 AI 的提示词，不在界面上
export const PHONE_RULE = `这一问从他的 iPhone 或 iPad 来，经这台 Mac 转过来（手机全能模式）：
- 他不在 Mac 前面，看不到 Mac 的屏幕和右栏；回答显示在手机上，段落短一点。
- 删文件、推送或同步到远端、发消息或邮件、提交表单、上传、付款、登录、跑会改库外东西的命令：软件先在他手机上问一句，他点了「可以」才做得成；他没同意时工具会告诉你，照实说没做，别换个办法再做同一件事。
- 改了库里的文件，这一轮结束软件提交一次，他在手机上能一键撤回。`

let phoneSeq = 0

/**
 * 手机全能模式（iPhone / iPad 经这台 Mac 问，全能模式开着）：和右栏 AI 同一套（runAgentTurn）：我们的工具 + 命令行自己的工具全给，
 * 工作目录是库，改了的这一轮提交一次、能撤回；要点头的那几下在手机上问（confirm）。不需要窗口开着（软件还在跑就行；
 * 白板、文档、右栏网页那几样工具要窗口，窗口关着时它们说做不了）。不接会话：手机每一问带着前几轮（history）。
 * 谁答照 AI 对话选的那家（2026-11-25 起四家都行：Claude Code 走 PreToolUse 钩子，Codex、Gemini、OpenCode 每一步先来要批准，见 step-gate.ts）
 */
export async function runPhoneTurn(o: {
  text: string
  /** 前几轮（prompt.ts 的 historyText 拼好的） */
  history?: string
  /** 他在看什么（prompt.ts 的 where 拼好的） */
  where?: string
  /** 「iPhone」「iPad」 */
  device: string
  signal: AbortSignal
  onText(delta: string): void
  onStep(s: { id: string; label: string; code?: string; status: 'run' | 'ok' | 'err' | 'ask'; detail?: string; path?: string; choices?: AskChoice[] }): void
  confirm: PhoneConfirm
  /** 一起给的图（圈的那一块、贴进来的、公式截图；where 里说了第几张是什么） */
  images?: EngineImage[]
  /** 这台设备（phone:<设备编号>）：后台子 Agent 记在它上面（task-wejy8） */
  key?: string
  /** 他在看的那一篇（库里的路径）：文件夹指令从它往上找（task-iyrl6） */
  path?: string | null
  /** 手机立即发送的收件箱（Mac 给手机的服务开的，task-iyrl6）；不给只能排队 */
  inbox?: HostInbox | null
}): Promise<{ commit: CommitInfo | null; kinds: Record<string, string>; failed?: AiCommitFailed; error?: string; used?: AnswerUsed }> {
  const v = needVault()
  const engineId: EngineId = chatPick().engine
  const id = -1_000_000_000 - ++phoneSeq
  const ac = new AbortController()
  const stop = () => ac.abort()
  if (o.signal.aborted) ac.abort()
  else o.signal.addEventListener('abort', stop)
  try {
    const wrote = wroteFor(engineId, {}, null, id)
    const r = await runAgentTurn({
      id,
      engine: engineId,
      omni: true,
      ac,
      subject: `${o.text} · 从${o.device}`,
      emit: (e) => {
        if (e.type !== 'tool') return
        o.onStep({ id: e.id, label: e.label, ...(e.code ? { code: e.code } : {}), status: e.status, ...(e.detail ? { detail: e.detail } : {}), ...(e.edit && e.paths?.[0] ? { path: e.paths[0] } : {}), ...(e.choices?.length ? { choices: e.choices } : {}) })
      },
      aiWrote: wrote,
      confirm: o.confirm,
      personal: { feature: 'chat', from: `${o.device}上的对话`, ...(o.path ? { path: o.path } : {}) },
      inbox: o.inbox ?? null,
      ...(o.key ? { later: phoneLater(o.key) } : {}),
      run: {
        ...chatRun(engineId, {}),
        // ui-text-keep：写给 AI 的提示词，不在界面上
        prompt: `${modeLine(true, engineId, v.root, o.text)}\n${aiBlockLine(aiWroteHead(wrote))}\n【在哪】他在${o.device}上问你（经这台 Mac 转过来）。${o.where ? `\n${o.where}` : ''}\n${await vaultNotes(v.root, null, o.text)}\n\n用户说：\n${o.text}${langTail(o.text)}`,
        system: `${agentSystem(engineId, engineId === 'claude' ? '' : await vaultRulesNow(needVault().root))}\n\n${PHONE_RULE}`,
        ...(o.history ? { history: o.history } : {}),
        ...(o.images?.length ? { images: o.images } : {}),
        onText: o.onText,
      },
    })
    return { commit: r.commit, kinds: r.kinds, ...(r.failed ? { failed: r.failed } : {}), ...(r.error ? { error: r.error } : {}), ...(r.used ? { used: r.used } : {}) }
  } finally {
    o.signal.removeEventListener('abort', stop)
  }
}

/**
 * 每条消息开头的【库里的笔记】（task-3e53q）：AI 照着写链接的路径，不用猜。列哪几篇见 shared/cite-rule.ts 的 notesLine；
 * 读 PDF 也用（current 是那份 PDF）
 */
export async function vaultNotes(root: string, c: { tab?: { path?: string }; recent?: string[] } | null, said: string): Promise<string> {
  const files = await listEntries(root)
  return notesLine({ files, ...(c?.tab?.path ? { current: c.tab.path } : {}), ...(c?.recent ? { recent: c.recent } : {}), said })
}

/**
 * AI 对话这一问往笔记里新加的段落包成 [!ai] 块时头上写的（task-dtc34）：哪家 · 哪个模型（和回答头上一样，不带 effort），
 * 有地方时链回这段对话的这一条回答（msg 是 AI 那条消息的编号）
 */
function wroteFor(engine: EngineId, req: { model?: unknown }, place: { key: string } | null, msg: number): AiWrote {
  const p = effectivePick(engine, typeof req.model === 'string' ? { model: req.model } : {})
  return { by: pickLabel({ engine, ...(p.model !== undefined ? { model: p.model } : {}) }, modelsFor(engine)), ...(place ? { link: chatLink(place.key, msg) } : {}) }
}

/**
 * 旁支里问一句（task-4edsc：AI 对话、文档里 AI 讲解块的旁支）。第一问从这个地方主对话的会话整段分叉（fresh 的不分叉，开新会话），
 * 之后接着旁支自己的会话（记在这个地方的对话文件里），主对话的会话一直不动；不占 AI 对话那一格（主对话照样能问）。
 * 能动手（同 AI 对话，这一轮改的提交一次、能撤回）
 */
async function runSideTurn(req: SideTurnRequest): Promise<TurnResult> {
  if (!req || !IDS.includes(req.engine) || typeof req.text !== 'string' || typeof req.id !== 'number') throw new Error('AI 参数不对')
  const place = placeOf(req.place)
  const side = req.side
  const str = (x: unknown, max: number) => typeof x === 'string' && x.length <= max
  const opt = (x: unknown, max: number) => x === undefined || str(x, max)
  if (!place || !side || !str(side.id, 80) || !/^[\w-]{1,80}$/.test(side.id) || !str(side.quote, 20_000) || !str(side.history, 200_000) || !opt(side.ask, 20_000) || !opt(side.where, 400)) throw new Error('AI 参数不对')
  const mats = checkMaterials(req.mats)
  const v = needVault()
  const ac = new AbortController()
  turns.set(req.id, ac)
  let text = ''
  try {
    let picked: ReturnType<typeof chatRun>
    try {
      picked = chatRun(req.engine, req)
    } catch (e) {
      return { text: '', commit: null, kinds: {}, error: String((e as Error).message ?? e) }
    }
    const mine = store.sideSession(v.root, place.key, side.id, req.engine)
    const system = agentSystem(req.engine, req.engine === 'claude' ? '' : await vaultRulesNow(v.root))
    const base = side.fresh ? undefined : store.session(v.root, place.key, req.engine, systemVersion(AGENT_VERSION, system))
    const omni = store.omni()
    // 旁支里写进笔记的也包成 [!ai] 块；不带「回到对话」（旁支的问答不在对话列表里，没有一条能滚到）
    const wrote = wroteFor(req.engine, req, null, req.id)
    const r = await runAgentTurn({
      id: req.id,
      engine: req.engine,
      omni,
      ac,
      subject: `旁支：${req.text}`,
      emit: (e) => emit(req.id, e),
      aiWrote: wrote,
      personal: { feature: 'chat', path: docOf(req.context), from: `对话《${place.label}》` },
      run: {
        ...picked,
        prompt: `${modeLine(omni, req.engine, v.root, req.text)}\n${aiBlockLine(aiWroteHead(wrote))}\n${figDirLine(figNoteOf(req.figNote))}\n${describeContext(req.context)}\n${await vaultNotes(v.root, req.context, req.text)}\n\n${sideTurnPrompt({ first: !mine, quote: side.quote, ...(side.ask ? { ask: side.ask } : {}), ...(side.where ? { where: side.where } : {}), question: withMaterials(req.text, mats) })}${langTail(req.text)}`,
        system,
        session: mine ?? base,
        ...(!mine && base ? { fork: true } : {}),
        // 分叉不了（Gemini、OpenCode、主对话还没有会话、文档里的讲解块）：被问的那一轮（那段讲解）放在第一问前面
        ...(side.history ? { history: side.history } : {}),
        images: await pastedImages(req.pasted),
        onText: (delta) => {
          text += delta
          emit(req.id, { type: 'text', delta })
        },
      },
    })
    // 回答里的库内链接改成 [[双链]]（task-r79us）：记进笔记的、以后再看的都是这份，写在哪一篇里都点得开
    text = (await fixLinks(v.root, '', (r.outcome?.text || text).replace(/\n{3,}/g, '\n\n'))).text
    const session = r.outcome?.session ?? r.session
    if (session && session !== base) store.setSideSession(v.root, place.key, side.id, req.engine, session)
    const by = ranBy(req.engine, r.outcome, picked)
    return { text, commit: r.commit, kinds: r.kinds, ...(r.error ? { error: r.error } : {}), ...(r.failed ? { failed: r.failed } : {}), ...(r.only ? { only: r.only } : {}), ...(r.moved ? { moved: r.moved } : {}), ...(r.missing ? { missing: r.missing } : {}), ...(r.used ? { used: r.used } : {}), ...(r.remembered ? { remembered: r.remembered } : {}), ...(by ? { by } : {}) }
  } finally {
    turns.delete(req.id)
  }
}

function subject(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > 40 ? one.slice(0, 40) + '…' : one
}

// ---------- 只聊天（/ 命令） ----------

/** 设置 › AI 里这个功能用哪家哪个模型（CN-44）。小活的 Claude Code 模型 CN_FAST_MODEL 能换（测试和自己试用） */
export function pickFor(feature: AiFeature): AiPick {
  const prefs = store.prefs()
  let p = resolvePick(prefs, feature)
  // 选的那家这台 Mac 上没装：小活退回默认那家（以前「装了 Claude Code 就用 Haiku，没装用浮窗选的」的规矩，usesOf 里）
  if (usesOf(prefs, installed)[feature] !== p.engine) p = prefs.default
  // 默认那家也用不了（没装 Claude Code、Key 删了）：找到哪家用哪家（命令行、Key、本机模型依次，task-587os）
  if (!installed(p.engine)) p = firstAvailable(feature) ?? p
  if (feature === 'quick' && p.engine === 'claude' && process.env.CN_FAST_MODEL) p = { engine: 'claude', model: process.env.CN_FAST_MODEL }
  return p
}

/**
 * 这个功能这一轮用 id 这家时传给引擎的模型和 effort：模型 Claude Code、Codex 认（Codex 没选就用它自己的默认）；
 * effort 只传设置里明着选了的（梦游、/ 命令这些没选过就用命令行自己的默认档）；CN_AI_MODEL 能换默认的 Opus（测试用便宜的）
 */
export function modelOpt(feature: AiFeature, id: EngineId): { model?: string; effort?: string } {
  const p = pickFor(feature)
  const own = p.engine === id ? p : store.prefs().default.engine === id ? store.prefs().default : null
  const m = own?.model
  // 跟着这台电脑走（task-yt3kj）：AI 对话（默认那家）选的是 Claude Code「默认」，翻译、梦游、/ 命令这些跟着它也不传 --model（空串）。
  // 它们照旧不读用户的设置（--setting-sources=），所以用的是 Claude Code 账户自己的默认模型，不是用户 settings.json 里的 model
  if (!m && id === 'claude' && own && followUser()) return { model: '', ...(own.effort ? { effort: own.effort } : {}) }
  return {
    ...(m ? { model: m === CLAUDE_DEFAULT && process.env.CN_AI_MODEL ? process.env.CN_AI_MODEL : m } : {}),
    ...(own?.effort ? { effort: own.effort } : {}),
  }
}

/**
 * 这家能选的模型（task-m55m7）：从命令行拉到的（engine-watch.ts，启动后、每天一次、版本变了、点「检查更新」时拉，记在软件设置目录）；
 * 没拉到过用自带的（Claude Code 三个、别家只有「某家默认模型」）。假 AI 又不盯命令行时（CN_AI_FAKE=1）Codex 给一份固定的
 */
const modelsFor = (id: EngineId): ModelOption[] => engines.models(id)

/**
 * 这一问真正用的哪家、哪个模型、哪一档（CN-91）：请求里带了就用请求的（输入框底行选的，只管这个对话），没带用「AI 对话」那一行的，
 * effort 没设过是 High；这个模型不认这一档（Codex 每个模型那几档不一样）就用它自己的默认档；Gemini、OpenCode 只有哪家
 */
function effectivePick(id: EngineId, req: { model?: string; effort?: string } = {}, own = followUser()): AiPick {
  const p = pickFor('chat')
  const def = store.prefs().default
  const mine: AiPick = p.engine === id ? p : def.engine === id ? def : { engine: id }
  return fitPick(id, modelsFor(id), { model: req.model ?? mine.model, effort: req.effort ?? mine.effort }, { own })
}

/** 「AI 对话」这一行现在选的：哪家、哪个模型、想多久（effort 没设过是 High；Gemini、OpenCode 没有 effort） */
export const chatPick = (): AiPick => effectivePick(pickFor('chat').engine)

/**
 * 数据库 AI 列这一格用哪家（task-i921u）：这一列单独选了的照选的（家不认识就跟 AI 对话），没选跟「AI 对话」那一行；
 * by 是新建那篇 [!ai] 块头上写的「Claude Code · Opus 5.5」（和 AI 写的块一样，不带 effort）
 */
export function columnPick(own: { engine: string; model?: string; effort?: string } | null): { pick: AiPick; by: string } {
  const engine = own && IDS.includes(own.engine as EngineId) ? (own.engine as EngineId) : null
  const p = engine ? effectivePick(engine, { ...(own?.model ? { model: own.model } : {}), ...(own?.effort ? { effort: own.effort } : {}) }) : chatPick()
  return { pick: p, by: pickLabel({ engine: p.engine, ...(p.model !== undefined ? { model: p.model } : {}) }, modelsFor(p.engine)) }
}

/**
 * 答完以后回答头上那一行（跟着这台电脑走，task-yt3kj）：Claude Code 实际用的模型（stream-json init 里报的），读不到写「默认」，不猜；
 * 档：命令行报了写它，没报写这一问选了的，没选不写（Claude Code 2.1.347 的 init 不报档）。不跟着走、别的几家不给（照旧用发问时那一行）
 */
export function ranBy(engine: EngineId, ran: EngineOutcome | null | undefined, asked: { model?: string; effort?: string }): string | undefined {
  if (engine !== 'claude' || !followUser()) return undefined
  const effort = ran?.effort ?? asked.effort
  return pickLabel({ engine, model: ran?.model ?? asked.model ?? '', ...(effort ? { effort } : {}) }, modelsFor(engine))
}

/** 「Claude Code · Opus 5.5 · High」：AI 对话、读 PDF 回答头上那行（CN-91） */
export const chatLabel = () => {
  const p = chatPick()
  return pickLabel(p, modelsFor(p.engine))
}

/** AI 浮窗、读 PDF 这一问传给引擎的模型和 effort（effectivePick）；Claude Code 的默认 Opus 能用 CN_AI_MODEL 换（测试用便宜的） */
export function chatRun(id: EngineId, req: { model?: unknown; effort?: unknown }): { model?: string; effort?: string } {
  if (req.model !== undefined && (typeof req.model !== 'string' || !MODEL_ID.test(req.model))) throw new Error('AI 参数不对')
  if (req.effort !== undefined && (typeof req.effort !== 'string' || !/^[a-z]{1,20}$/.test(req.effort))) throw new Error('AI 参数不对')
  // 跟着这台电脑走（task-yt3kj）：Claude Code 没选档就不传 --effort，用它自己设置里的
  const p = effectivePick(id, { ...(typeof req.model === 'string' ? { model: req.model } : {}), ...(typeof req.effort === 'string' ? { effort: req.effort } : {}) })
  const model = p.model === CLAUDE_DEFAULT && process.env.CN_AI_MODEL ? process.env.CN_AI_MODEL : p.model
  return { ...(model ? { model } : {}), ...(p.effort ? { effort: p.effort } : {}) }
}

/**
 * 一个对话自己选的（输入框底行的模型、effort，CN-91）：界面给的，查一遍。模型可以是空串（Codex 自己的默认模型，和设置里选的不一样时也记得住）
 */
export function ownPick(x: unknown): AiPick {
  const o = (x && typeof x === 'object' ? x : {}) as { engine?: unknown; model?: unknown; effort?: unknown }
  if (!IDS.includes(o.engine as EngineId)) throw new Error('AI 参数不对')
  if (o.model !== undefined && (typeof o.model !== 'string' || !MODEL_ID.test(o.model))) throw new Error('AI 参数不对')
  if (o.effort !== undefined && (typeof o.effort !== 'string' || !/^[a-z]{1,20}$/.test(o.effort))) throw new Error('AI 参数不对')
  const engine = o.engine as EngineId
  return { engine, ...(typeof o.model === 'string' ? { model: o.model } : {}), ...(typeof o.effort === 'string' ? { effort: o.effort } : {}) }
}

/** 看图问（视频框一块问、拍导图）用 Claude Code 的哪个模型 */
export const visionModel = () => modelOpt('vision', 'claude').model

/** 各功能用的「Claude Code · Opus 5.5」（界面上写是哪个模型做的，CN-54） */
export const featureLabel = (feature: AiFeature) => {
  const p = pickFor(feature)
  // 跟着这台电脑走、没选模型：写「默认」（modelOpt 不传 --model），不写猜的 Opus
  return pickLabel(p.engine === 'claude' && !p.model && followUser() ? { ...p, model: '' } : p, modelsFor(p.engine))
}

/** 用这个功能选好的引擎问一次，不给工具；onText 边生成边给（/ 命令是 AI 对话，梦游是梦游） */
export async function ask(system: string, prompt: string, signal: AbortSignal, onText: (d: string) => void, feature: AiFeature = 'chat'): Promise<string> {
  const v = deps.vault()
  const p = pickFor(feature)
  // 梦游不用本机模型（2026-11-23 用户定：真库上判双链准确率五六成）
  if (feature === 'dream' && isLocal(p.engine)) throw new Error(t('梦游不支持本机模型：添加 API Key 或安装 Claude Code 后可用'))
  const r = await engine(p.engine)
    .run({ prompt, system, cwd: v?.root ?? app.getPath('home'), signal, onText, ...modelOpt(feature, p.engine) })
    .catch(async (e: Error) => {
      throw signal.aborted ? e : Object.assign(new Error(await diagnose(p.engine, explain(p.engine, String(e.message ?? e)))), { name: e.name })
    })
  return r.text
}

/**
 * 照给的那一家、模型、想多久问一次，不给工具（/ 命令：AI 输入框底行选的，task-0fhyo）；模型、effort 和 AI 对话一样过一遍
 * （chatRun：这个模型不认的档换成它自己的默认档，CN_AI_MODEL 能换默认的 Opus）；images 是一起给的图
 */
export async function askWith(system: string, prompt: string, signal: AbortSignal, onText: (d: string) => void, pick: { engine: EngineId; model?: string; effort?: string }, images: EngineImage[] = []): Promise<string> {
  if (!IDS.includes(pick.engine)) throw new Error('AI 参数不对')
  const v = deps.vault()
  const r = await engine(pick.engine)
    .run({ prompt, system, cwd: v?.root ?? app.getPath('home'), signal, onText, ...chatRun(pick.engine, pick), ...(images.length ? { images } : {}) })
    .catch(async (e: Error) => {
      throw signal.aborted ? e : Object.assign(new Error(await diagnose(pick.engine, String(e.message ?? e))), { name: e.name })
    })
  return r.text
}

/**
 * 照给的那一家、模型看一张图问一次（手写转成文字，task-276m4）：只传给的模型和 effort（没选档就用命令行自己的默认，和识别评估 41mg 时一样，
 * 不像 askWith 那样补 High），不给工具、不留会话
 */
export async function askImage(system: string, prompt: string, image: EngineImage, pick: AiPick, signal: AbortSignal): Promise<string> {
  const v = deps.vault()
  const r = await engine(pick.engine)
    .run({ prompt, system, cwd: v?.root ?? app.getPath('home'), signal, onText: () => undefined, ...(pick.model ? { model: pick.model } : {}), ...(pick.effort ? { effort: pick.effort } : {}), images: [image] })
    .catch(async (e: Error) => {
      throw signal.aborted ? e : Object.assign(new Error(await diagnose(pick.engine, explain(pick.engine, String(e.message ?? e)))), { name: e.name })
    })
  return r.text
}

/** 快而便宜的模型：翻译这类一次要问很多遍的活用它（CN_FAST_MODEL 能换） */
export const FAST_MODEL = process.env.CN_FAST_MODEL || 'haiku'

/** 小活用哪家（设置 › AI 的「小活」，从没设过是 Claude Code · Haiku） */
export function fastEngine(): { id: EngineId; label: string } {
  const p = pickFor('quick')
  return { id: p.engine, label: pickLabel(p, modelsFor(p.engine)) }
}

/** 用小活那家问一次，不给工具 */
export async function askFast(system: string, prompt: string, signal: AbortSignal, onText: (d: string) => void): Promise<string> {
  const v = deps.vault()
  const p = pickFor('quick')
  const r = await engine(p.engine)
    .run({ prompt, system, cwd: v?.root ?? app.getPath('home'), signal, onText, ...modelOpt('quick', p.engine) })
    .catch(async (e: Error) => {
      throw signal.aborted ? e : Object.assign(new Error(await diagnose(p.engine, explain(p.engine, String(e.message ?? e)))), { name: e.name })
    })
  return r.text
}

/**
 * AI 没答出来、而这家命令行不兼容（task-m55m7）：自查查出来过、或者它的原话就是「不认这个参数」，
 * 前面加一行「【不兼容】Claude Code 2.2.0 有一个参数不认了：--x，AI 对话可能出错」（界面认这一行，说清楚、给「换一家」；
 * 梦游报告、翻译这些地方原样显示也看得懂）。原话留在后面
 */
export const INCOMPATIBLE = '【不兼容】'
const CLI_REJECTS = /unknown option '(--?[\w-]+)'|option '(--[\w-]+)[^']*' argument '([^']*)' is invalid|Unknown (--[\w-]+) value '([^']*)'|[Mm]ethod not found/

/**
 * AI 没答出来、原话又说不清为什么（中途退出、没有回答）时看一眼这家命令行本身（r172 A7：没装、没登录、装了运行不了都只回一句「没答出来」）：
 * --version 跑不起来是装坏了（前面加「【运行不了】」，界面给「修复」）；Claude Code 再问 auth status，没登录前面加「【没登录】」（界面给登录卡）。
 * 假引擎不真找命令时不看
 */
async function diagnose(id: EngineId, raw: string): Promise<string> {
  if (!isCli(id) || !REAL_FIND() || raw.startsWith(INCOMPATIBLE) || !['exited', 'other'].includes(aiErrorCode(raw))) return raw
  const exe = locateCli(id)?.path
  if (!exe) return raw
  const broken = (r: { error?: string; code: number | null; stderr: string; stdout: string }) => `${BROKEN}${t('无法运行 {name}：{why}', { name: LABELS[id], why: r.error ?? (lastLine(r.stderr) || lastLine(r.stdout) || `exit ${r.code}`) })}\n${raw}`
  const v = await runProc(exe, ['--version'], { timeoutMs: 15_000 })
  if (v.error || v.code !== 0) return broken(v)
  if (id !== 'claude') return raw
  // auth status 回的 JSON 说没登录才算没登录；它自己都跑不起来（回的不是 JSON 又出错退出）也是运行不了
  const a = await runProc(exe, ['auth', 'status', '--json'], { timeoutMs: 15_000 })
  let said: { loggedIn?: unknown } | null = null
  try {
    said = JSON.parse(a.stdout) as { loggedIn?: unknown }
  } catch {
    if (a.error || a.code !== 0) return broken(a)
  }
  return said && said.loggedIn === false ? `${NOT_LOGGED_IN}${raw}` : raw
}

function explain(id: EngineId, raw: string): string {
  if (raw.startsWith(INCOMPATIBLE) || !isCli(id)) return raw
  const { version, health } = engineState(id)
  const head = `${LABELS[id]}${version ? ` ${version}` : ''}`
  if (health?.state === 'bad') return `${INCOMPATIBLE}${head} ${problemText(health.problems)}\n${raw}`
  const m = CLI_REJECTS.exec(raw)
  if (!m) return raw
  const what = m[1] ?? (m[2] ? `${m[2]} ${m[3]}` : m[4] ? `${m[4]} ${m[5]}` : '我们用的接口')
  return `${INCOMPATIBLE}${head} 不认 ${what}，多半是命令行更新了\n${raw}`
}

// ---------- 本机装了哪几家（CN-87） ----------

/** 找命令是真的：不是假 AI，或者测试要真的找（CN_REAL_FIND=1：找命令走真的，跑的还是假引擎） */
const REAL_FIND = () => !FAKE() || process.env.CN_REAL_FIND === '1'

/** 测试用的假命令行（CN_AI_FAKE=1）：在哪找到照真的样子写；CN_AI_FAKE_CLI=codex=missing,gemini=broken 演没找到、运行不了 */
const FAKE_WHERE: Record<CliId, string> = { claude: '~/.local/bin', codex: '/opt/homebrew/bin', gemini: '/opt/homebrew/bin', opencode: '~/.opencode/bin' }
function fakeFound(id: CliId): CliFound {
  const mine = store.cliPaths()[id]
  if (mine) return { path: mine, where: whereOf(mine, app.getPath('home')), custom: true }
  const state = new Map((process.env.CN_AI_FAKE_CLI ?? '').split(',').map((kv) => kv.split('=') as [string, string])).get(id)
  if (state === 'missing') return { path: null, where: '未找到', hint: INSTALL_HINT[id] }
  if (state === 'broken') return { path: null, where: FAKE_WHERE[id], broken: `运行 ${COMMAND[id]} --version 出错（退出码 1）：测试用的坏命令行`, hint: brokenHint(id) }
  return { path: `/fake/${id}`, where: FAKE_WHERE[id] }
}

export const engineInfo = (): EngineInfo[] => engines.list()

/** 这一家现在能不能用（命令行找到了、Key 填过、本机模型开着）：费曼、认时间这些问之前先看 */
export const engineReady = (id: EngineId) => installed(id)

/** 用不了时说一句怎么办 */
export function notReadyHint(id: EngineId): string {
  if (isCli(id)) return INSTALL_HINT[id]
  if (isApi(id)) return t('未设置 {name} 的 Key：在 AI 栏或设置 › AI 中添加', { name: LABELS[id] })
  return t('{name} 未打开或没有模型：打开后在设置 › AI 点「重新查找」', { name: LABELS[id] })
}

/**
 * 梦游判断这一次用哪家（task-587os，设计页第 5 节）：设置 › 梦游 选的那家能用就照选的；
 * 用不了（没装 Claude Code）而填了 Anthropic Key：Haiku 5.5 · Low（门槛 0.85 由 judgeLine 按 Haiku 定）；
 * 都没有照选的（问的时候说没装）。别家 Key 判双链没量过准确率，第一版不拿来判；本机模型梦游不用（用户定）
 */
export function effectiveJudge<J extends { engine: EngineId; model: string; effort: string }>(j: J): J {
  if (installed(j.engine) && !isLocal(j.engine)) return j
  if (sourceReady('anthropic')) return { ...j, engine: KEY_JUDGE.engine, model: KEY_JUDGE.model, effort: KEY_JUDGE.effort }
  const cli = CLI_ORDER.find((id) => installed(id))
  if (cli) return { ...j, engine: cli, model: cli === 'claude' ? 'sonnet' : '', effort: cli === 'claude' ? 'medium' : '' }
  return j
}

/** 这台 Mac 上一个能用的都没有（没命令行、没 Key、本机模型没开）：AI 栏第一次打开就是三选一卡 */
export const noAi = () => !IDS.some((id) => installed(id))

/**
 * 这个功能在选的那家用不了时找哪家（找到哪家默认哪家，task-587os）：命令行、Key、本机模型依次；
 * 梦游、看图问、出卡不用本机模型（梦游 2026-11-23 用户定去掉本机模型；看图问本机模型不认图）。
 * Key 那家：小活用便宜的（Haiku），别的用推荐的（Sonnet）
 */
function firstAvailable(feature: AiFeature): AiPick | null {
  const id = IDS.find((x) => installed(x) && !(isLocal(x) && feature !== 'chat' && feature !== 'quick'))
  if (!id) return null
  if (isCli(id)) return id === 'claude' ? { engine: id, model: CLAUDE_DEFAULT } : { engine: id }
  const ids = modelsFor(id).map((m) => m.id)
  if (isApi(id)) return { engine: id, model: preferModel(ids, feature === 'quick' ? API_DEFAULT[id].quick : API_DEFAULT[id].chat) }
  return { engine: id, model: ids[0] ?? '' }
}

/** 「重新找一遍」：重新取登录 shell 的 PATH、每家重新跑 --version，跑完再答；和先前不一样就让开着的 AI 面板都再要一次 */
async function findAgain(): Promise<void> {
  // 本机模型（Ollama、LM Studio）每次都真找（测试用 CN_LOCAL_BASE_* 指到假的或关着的地址）
  const before = JSON.stringify(engineInfo())
  await probeAll()
  if (!REAL_FIND()) {
    if (JSON.stringify(engineInfo()) !== before) send('ai:prefs:changed')
    return
  }
  forgetChecks()
  await loadShellPath(true)
  await Promise.all(CLI_ORDER.map((id) => locateCli(id)).map((hit) => hit && checkCli(hit.path)))
  // 重新找到的：版本、模型、自查也再看一遍（等它做完再答）
  await refreshAll()
  if (JSON.stringify(engineInfo()) !== before) send('ai:prefs:changed')
}

/** 启动后在后台取登录 shell 的 PATH：取到以后找到的和先前不一样，通知界面再要一次 */
function findInBackground() {
  // 本机模型开没开（2 秒不回算没开）：找到了让开着的 AI 面板再要一次
  void probeAll().then(() => {
    if (LOCAL_ORDER.some((id) => sourceReady(id))) send('ai:prefs:changed')
  })
  if (!REAL_FIND()) return
  const before = CLI_ORDER.map((id) => locateCli(id)?.path ?? null).join('\n')
  void loadShellPath().then(() => {
    if (CLI_ORDER.map((id) => locateCli(id)?.path ?? null).join('\n') !== before) send('ai:prefs:changed')
    // 找到了：后台读版本、自查、拉模型、看新版本（task-m55m7）
    if (watching()) void refreshAll()
  })
}

/** 「装在别处？指定位置…」：系统选文件框选命令行（或带着它的 App，比如 Codex.app），记进设置、排第一个找 */
async function pickCli(id: EngineId): Promise<EngineInfo | null> {
  if (!isCli(id)) throw new Error('没有这个引擎')
  const win = deps.win()
  const opts: Electron.OpenDialogOptions = {
    title: `${LABELS[id]} 的命令行在哪`,
    message: `选 ${COMMAND[id]} 这个文件${id === 'codex' ? '，或者带着它的 Codex.app、ChatGPT.app' : ''}`,
    defaultPath: id === 'codex' ? '/Applications' : app.getPath('home'),
    properties: ['openFile', 'showHiddenFiles'],
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const picked = r.filePaths[0]
  if (r.canceled || !picked) return null
  const exe = pickedCli(id, picked)
  if (!exe) throw new Error(`选的不是能运行的 ${COMMAND[id]}：${picked}`)
  store.setCliPath(id, exe)
  setCustomCli(store.cliPaths())
  if (REAL_FIND()) await checkCli(exe)
  send('ai:prefs:changed')
  return engineInfo().find((e) => e.id === id)!
}

/**
 * 这台 Mac 上这家能不能用：命令行找到了（假 AI 时照 CN_AI_FAKE_CLI 演的，默认都当装了）；Key 填过；本机模型开着、有模型
 */
const installed = (id: EngineId) => engines.ready(id)
const CLI_ORDER = IDS.filter(isCli)
const LOCAL_ORDER = IDS.filter(isLocal)

function aiPrefsView() {
  const prefs = store.prefs()
  return { prefs, labels: Object.fromEntries(FEATURES.map((f) => [f, featureLabel(f)])) as Record<AiFeature, string>, engines: engineInfo(), uses: usesOf(prefs, installed), follow: followUser() }
}

/** 这次开着软件看过要不要找回的库 */
const recoverSeen = new Set<string>()
/**
 * 找回 0.5.10 以前点「+」清掉的对话（recover.ts）：每个库只做一次。Claude Code 的配置目录照 CLAUDE_CONFIG_DIR，没设是 ~/.claude；
 * 测试实例只看 CN_CLAUDE_DIR（不读这台 Mac 上真的记录）
 */
function recoverOnce(root: string) {
  if (recoverSeen.has(root)) return
  recoverSeen.add(root)
  const dir = process.env.CN_CLAUDE_DIR || (process.env.CN_E2E === '1' ? null : process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'))
  if (!dir) return
  const reading = join(app.getPath('userData'), 'reading')
  let id = -Date.now() * 1000
  const n = store.recoverOnce(root, () => {
    let rs: string[] = []
    try {
      rs = readdirSync(reading).filter((f) => f.endsWith('.sessions.json')).map((f) => join(reading, f))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    return findLost(dir, root, knownSessions([...store.chatFiles(root), ...rs]), () => id--)
  })
  if (n) console.log(`找回了 ${n} 段以前清掉的对话`)
}

/** 文件改了名、挪了地方（标签上改名、文件夹改名挪走里面的）：这个文件的 AI 对话跟过去 */
export function moveChatPlace(root: string, from: string, to: string) {
  if (!store || !/\.md$/i.test(from)) return
  store.move(root, `file:${from}`, `file:${to}`, (to.split('/').pop() ?? to).replace(/\.md$/i, ''))
}

/**
 * 别的软件借这一套 agent 跑（画布今日的右栏 AI，2026-11-25）：同一套工具、同一套全能模式、点头（confirm）、一轮一提交，
 * 不注册画布笔记的 ipc、没有窗口（白板、文档、网页那几样工具要窗口，宿主用 keep 拿掉）。调 runAgentTurn 跑一轮
 */
export interface AgentHost {
  vault(): Vault | null
  /** 存对话、读「给AI的长期说明」、命令行装在哪的那一份（画布今日用画布笔记设置目录里的那份） */
  store: AgentStore
  /** 留哪几样我们的工具；不给全留 */
  keep?(name: string): boolean
  /** 宿主自己的工具：label 是步骤行那一句，call 回给 AI 的话（turn 是 runAgentTurn 给的 id） */
  extra?: { specs: (ToolSpec & { label(args: Record<string, unknown>): string })[]; call(name: string, args: Record<string, unknown>, turn: number): Promise<{ text: string; isError?: boolean }> }
  /** 命令行自己那一步的说法（不给照 stepLabel；画布今日给库外的搜索写上在哪搜） */
  step?(tool: string, input: Record<string, unknown>, root: string): { label: string; code?: string } | null
  /** 用户没点头时交给 AI 的话（不给是手机全能模式那句「用户在手机上没同意…」） */
  no?: string
  /**
   * 宿主自己的引擎（MeetCaption 的内置工具循环：会员、设置里那家 Key，@cn/ai-engines 的 loopEngine）：返回了就用它跑这一轮，
   * 工具、提交、点头照旧；返回 null 用画布笔记那十家
   */
  engine?(id: string): Engine | null
}

export function hostAgent(h: AgentHost) {
  host = h
  deps = { win: () => null, vault: h.vault }
  store = h.store
  openAgents(join(app.getPath('userData'), 'ai'))
  setCustomCli(store.cliPaths())
  app.on('will-quit', () => {
    engines.dispose()
    // 软件退出：还在跑的子 Agent 跟着没了，马上记成中断了（进程报退出可能赶不上软件退出）
    agents?.flush(true)
    void mcp?.close()
  })
}

/** 这台 Mac 上以前存的自定义指令（2026-12 以前存在软件设置目录；设置 › 个性化第一次打开时搬进库里，main/personal.ts） */
export const storedCustom = () => store.prompt()

export function registerAgent(d: AgentDeps) {
  deps = d
  store = new AgentStore(join(app.getPath('userData'), 'ai'))
  // 没选模型用 Claude Code 自己的默认（task-yt3kj）：升级到这一版时存着的「Opus 5.5 · High」改成「默认」，只做一次
  if (followUser()) store.migrateModelDefault()
  // 记忆的「搜以前的对话」：这个库里存着的 AI 对话（含收起来的几段）
  setChatsSearch((q) => searchStoredChats(q))
  initSources(join(app.getPath('userData'), 'ai'))
  openAgents(join(app.getPath('userData'), 'ai'))
  setCustomCli(store.cliPaths())
  // 后台盯着各家命令行（版本、自查、模型、新版本）：测试实例默认不盯，CN_ENGINE_WATCH=1 才盯（e2e 用假命令行）
  startEngineWatch({ dir: join(app.getPath('userData'), 'ai'), changed: () => send('ai:prefs:changed'), enabled: REAL_FIND() && (process.env.CN_E2E !== '1' || process.env.CN_ENGINE_WATCH === '1') })
  findInBackground()
  // 浮窗、边读边问头上的引擎胶囊：现在 AI 对话用的那家；换了它只改「AI 对话」那一行（设置 › AI 里同一行），默认、梦游这些不动。
  // again：「重新找一遍」，重新取登录 shell 的 PATH、每家重新跑 --version 再答
  ipcMain.handle('ai:engines', async (_e, again?: unknown) => {
    if (again === true) await findAgain()
    const chat = chatPick()
    return { engines: engineInfo(), current: chat.engine, label: chatLabel(), chat, omni: store.omni(), none: noAi(), intro: store.introSeen(), follow: followUser() }
  })
  // API Key、本机模型（task-587os）：填 Key（先验，认了才存进钥匙串）、删 Key、再找一遍本机模型、接上一家（设成默认）
  ipcMain.handle('ai:key:set', async (_e, id: unknown, key: unknown) => {
    if (!isApi(id)) throw new Error('没有这一家')
    try {
      const models = await setKey(id, key)
      send('ai:prefs:changed')
      return { ok: true as const, models }
    } catch (e) {
      return { ok: false as const, error: String((e as Error).message ?? e) }
    }
  })
  ipcMain.handle('ai:key:remove', (_e, id: unknown) => {
    if (!isApi(id)) throw new Error('没有这一家')
    removeKey(id)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:local', async (_e, again?: unknown) => {
    if (again === true) await probeAll()
    return LOCAL_ORDER.map((id) => ({ id, ...(localFound(id) ?? { on: false, models: [] }) }))
  })
  ipcMain.handle('ai:connect', (_e, pick: unknown) => {
    const p = ownPick(pick)
    if (!installed(p.engine)) throw new Error('这一家还用不了')
    store.connect(p)
    send('ai:prefs:changed')
  })
  // 上手卡的链接：拿 Key 的页面、本机模型的官网（只开这几个固定的地址）
  ipcMain.handle('ai:open-page', (_e, id: unknown) => {
    const url = isApi(id) ? KEY_PAGE[id] : isLocal(id) ? LOCAL_SITE[id] : null
    if (!url) throw new Error('没有这个页面')
    return shell.openExternal(url)
  })
  // 装 Claude Code：官方安装命令的输出一行行发给界面（ai:cc:line），装好重新找一遍；登录打开浏览器等它登好
  ipcMain.handle('ai:cc:install', async (_e, mode?: unknown) => {
    try {
      await installClaudeCode((line) => send('ai:cc:line', line), mode === 'repair' ? 'repair' : 'install')
    } catch (e) {
      return { ok: false as const, error: String((e as Error).message ?? e) }
    }
    if (process.env.CN_E2E === '1') process.env.CN_AI_FAKE_CLI = (process.env.CN_AI_FAKE_CLI ?? '').replace(/claude=missing,?/, '')
    await findAgain()
    send('ai:prefs:changed')
    return { ok: true as const }
  })
  ipcMain.handle('ai:cc:login', async () => {
    try {
      return { ok: await loginClaudeCode() }
    } catch (e) {
      return { ok: false, error: String((e as Error).message ?? e) }
    }
  })
  // 没登录时右栏那张引导卡（首次问AI引导登录）：「取消」停下等浏览器的登录；装好以后先看登没登过，登过就不用再开浏览器
  ipcMain.handle('ai:cc:login:cancel', () => cancelClaudeLogin())
  ipcMain.handle('ai:cc:status', async () => ({ loggedIn: await claudeLoggedIn() }))
  // 第一次开 AI、第一次梦游前那一句说明（全能模式、梦游能做什么、在哪关）：看过一次就不再出
  ipcMain.handle('ai:intro:seen', (_e, what: unknown) => {
    if (what !== 'ai' && what !== 'dream') throw new Error('AI 参数不对')
    store.setIntroSeen(what)
    send('ai:prefs:changed')
  })
  // 全能模式开关（AI 输入框下面那一行，AI 对话和读 PDF 共用）：记在软件设置目录，开着的 AI 面板都跟着换
  // 同时答几段对话（设置 › AI）：界面按它排队
  ipcMain.handle('ai:parallel', () => store.parallel())
  ipcMain.handle('ai:parallel:set', (_e, n: unknown) => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > PARALLEL_MAX) throw new Error('AI 参数不对')
    store.setParallel(n)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:omni:set', (_e, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('AI 参数不对')
    store.setOmni(on)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:cli:pick', (_e, id: EngineId) => pickCli(id))
  // 设置 › AI「各家命令行」那一行：检查更新（重读版本、重拉模型、看新版本）、更新（跑它官方的更新，跑完再自查）
  ipcMain.handle('ai:cli:check', async (_e, id: unknown) => {
    if (!isCli(id)) throw new Error('没有这个引擎')
    await checkNow(id)
    return engineInfo().find((e) => e.id === id)!
  })
  ipcMain.handle('ai:cli:update', async (_e, id: unknown) => {
    if (!isCli(id)) throw new Error('没有这个引擎')
    await updateNow(id)
    return engineInfo().find((e) => e.id === id)!
  })
  // 「安装」（没找到）、「修复」（找到了运行不了）：照官方装法装在用户目录（cli-install.ts），输出一行行发给界面（ai:cli:line），装好重新找一遍
  ipcMain.handle('ai:cli:install', async (_e, id: unknown, mode: unknown) => {
    if (!isCli(id) || (mode !== 'install' && mode !== 'repair')) throw new Error('AI 参数不对')
    try {
      await installCli(id, mode, (line) => send('ai:cli:line', { id, line }))
    } catch (e) {
      if (!(e instanceof InstallFailed)) throw e
      return { ok: false as const, error: e.message, log: e.log }
    }
    await findAgain()
    send('ai:prefs:changed')
    const info = engineInfo().find((e) => e.id === id)!
    // 装完还是找不到、运行不了：照实说（比如装到了这台 Mac 上不在 PATH 里的地方）
    if (!info.path) return { ok: false as const, error: info.broken ? t('已安装，但仍无法运行：{why}', { why: info.broken }) : t('安装后仍未找到 {cmd}', { cmd: COMMAND[id] }), log: [] }
    return { ok: true as const, info }
  })
  // 输入框底行换了模型、effort（CN-91）：记成「AI 对话」那一行（下次打开还是它），不动默认、梦游、小活
  ipcMain.handle('ai:chat:set', (_e, pick: AiPick) => {
    store.setChatPick(pick)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:engine:set', (_e, id: EngineId) => {
    store.setChatEngine(id)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:prefs', () => aiPrefsView())
  ipcMain.handle('ai:prefs:set', (_e, p: AiPrefs) => {
    store.setPrefs(p)
    // 开着的 AI 面板（浮窗、读 PDF 右栏）马上换成新选的
    send('ai:prefs:changed')
    return aiPrefsView()
  })
  ipcMain.handle('ai:turn', (_e, req: TurnRequest) => runTurn(req))
  // 这段对话开的时候以后，这台电脑上的 Claude Code 配置改了哪几个文件（task-yt3kj）：问框上方「配置已更改 · 新对话起生效」
  ipcMain.handle('ai:cfg:changed', (_e, place: unknown, engine: unknown) => configChanged(place, engine))
  // 迁移那一次的提示（store.migrateModelDefault）：要不要出；关闭、撤销（换回迁移前那一份，各处的选择器跟着换）
  ipcMain.handle('ai:model-notice', () => followUser() && store.modelNotice())
  ipcMain.handle('ai:model-notice:done', (_e, undo: unknown) => {
    store.modelNoticeDone(undo === true)
    send('ai:prefs:changed')
  })
  ipcMain.handle('ai:turn:stop', (_e, id: number) => turns.get(id)?.abort())
  ipcMain.handle('ai:turn:interject', (_e, id: unknown, mid: unknown) => interject(id, mid))
  // 后台子 Agent（task-wejy8）：key 是对话那一段（AI 对话的地方、读 PDF 的 reading:<路径>）
  const agentKey = (k: unknown) => {
    if (typeof k !== 'string' || !k || k.length > 4000) throw new Error('AI 参数不对')
    return k
  }
  const agentId = (x: unknown) => {
    if (typeof x !== 'string' || !/^[\w-]{1,120}$/.test(x)) throw new Error('AI 参数不对')
    return x
  }
  ipcMain.handle('ai:agents', (_e, key: unknown) => subAgents.list(agentKey(key)))
  ipcMain.handle('ai:agents:stop', (_e, key: unknown, id: unknown) => subAgents.stop(agentKey(key), agentId(id)))
  ipcMain.handle('ai:agents:rerun', (_e, key: unknown, id: unknown) => subAgents.rerun(agentKey(key), agentId(id)))
  ipcMain.handle('ai:agents:clear', (_e, key: unknown) => subAgents.clear(agentKey(key)))
  ipcMain.handle('ai:later:stop', (_e, key: unknown) => subAgents.stopReply(agentKey(key)))
  // 对话按地方存（D 组 CN-132）：每个文件、文件夹、首页、收件箱各一份
  ipcMain.handle('ai:chat:load', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    return v ? store.chat(v.root, p.key).msgs : []
  })
  ipcMain.handle('ai:chat:save', (_e, place: unknown, label: unknown, msgs: StoredMsg[], sides?: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label })!
    if (!v || !Array.isArray(msgs) || (sides !== undefined && !Array.isArray(sides))) return
    store.saveMsgs(v.root, p.key, p.label, msgs, sides === undefined ? undefined : checkSides(sides))
  })
  // 这段对话里开的旁支（task-4edsc）
  ipcMain.handle('ai:chat:sides', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    return v ? store.sides(v.root, p.key) : []
  })
  ipcMain.handle('ai:side', (_e, req: SideTurnRequest) => runSideTurn(req))
  // 这个对话自己选的模型、effort（CN-91 方向 C：只管这个对话，记在这个对话里；没选过是 null，用设置 › AI「AI 对话」那一行）
  ipcMain.handle('ai:chat:pick', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    return v ? (store.chat(v.root, p.key).pick ?? null) : null
  })
  ipcMain.handle('ai:chat:pick:set', (_e, place: unknown, pick: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    if (v) store.setPick(v.root, p.key, pick === null ? null : ownPick(pick))
  })
  // 这段对话记进哪篇（AI 对话记笔记开关，shared/ai-note.ts）：和选的模型同一处存，新对话清掉
  ipcMain.handle('ai:chat:note', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    return v ? checkTarget(store.chat(v.root, p.key).noteTo) : null
  })
  ipcMain.handle('ai:chat:note:set', (_e, place: unknown, to: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    const target = to === null ? null : checkTarget(to)
    if (to !== null && !target) throw new Error('AI 参数不对')
    if (v) store.setNoteTo(v.root, p.key, target)
  })
  ipcMain.handle('ai:chat:clear', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    if (v) store.clear(v.root, p.key)
  })
  // 对话菜单：这个库问过的地方，连读 PDF 那一套的（按最后问的时间，新的在前）
  ipcMain.handle('ai:chats', (): ChatSummary[] => {
    const v = deps.vault()
    if (!v) return []
    recoverOnce(v.root)
    const pages = store.pages(v.root)
    return [...store.list(v.root), ...readingChats(join(app.getPath('userData'), 'reading'), v.root)]
      .map((c) => (pages[c.key] ? { ...c, page: pages[c.key]!.page } : c))
      .sort((a, b) => b.at - a.at)
  })
  // 点「+」收起来的几段（AI 对话绑页面第二步，照读 PDF 的「之前的对话」）；第一次看时顺手找回以前清掉的（recover.ts）
  ipcMain.handle('ai:chat:shelve', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    if (v) store.shelve(v.root, p.key)
  })
  ipcMain.handle('ai:chat:older', (_e, place: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    if (v) recoverOnce(v.root)
    return v ? store.olderList(v.root, p.key) : []
  })
  ipcMain.handle('ai:chat:switch', (_e, place: unknown, id: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label: '' })!
    if (typeof id !== 'number') throw new Error('AI 参数不对')
    return v ? store.switchOlder(v.root, p.key, id) : false
  })
  ipcMain.handle('ai:chat:detach', (_e, place: unknown, label: unknown) => {
    const v = deps.vault()
    const p = placeOf({ key: place, label })!
    return v ? store.detach(v.root, p.key, p.label) : null
  })
  // 「全部对话」：每段一行（收起来的也是），连读 PDF 那一套的，新的在前
  ipcMain.handle('ai:convos', (): ConvoRow[] => {
    const v = deps.vault()
    if (!v) return []
    recoverOnce(v.root)
    return [...store.rows(v.root), ...readingRows(join(app.getPath('userData'), 'reading'), v.root)].sort((a, b) => b.at - a.at)
  })
  // 「这段 → 那页」表（AI 对话绑页面，shared/ai-chats.ts ConvPages）
  ipcMain.handle('ai:pages', (): ConvPages => {
    const v = deps.vault()
    return v ? store.pages(v.root) : {}
  })
  ipcMain.handle('ai:page:set', (_e, convo: unknown, to: unknown) => {
    const v = deps.vault()
    if (typeof convo !== 'string' || !convo) throw new Error('AI 参数不对')
    const t = to as { page?: unknown; label?: unknown } | null
    if (t !== null && (typeof t?.page !== 'string' || !t.page || typeof t.label !== 'string')) throw new Error('AI 参数不对')
    if (v) store.setPage(v.root, convo, t ? { page: t.page as string, label: t.label as string } : null)
  })
  ipcMain.handle('ai:reply', (_e, id: number, ok: boolean, value: unknown) => {
    const c = calls.get(id)
    if (!c) return
    calls.delete(id)
    clearTimeout(c.timer)
    if (ok) c.resolve(value)
    else c.reject(new Error(String(value)))
  })
  app.on('will-quit', () => {
    engines.dispose()
    // 软件退出：还在跑的子 Agent 跟着没了，马上记成中断了（进程报退出可能赶不上软件退出）
    agents?.flush(true)
    void mcp?.close()
  })
}
