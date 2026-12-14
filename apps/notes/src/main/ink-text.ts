/**
 * 白板手写转成文字（task-276m4，方向 A「选中就转」）主进程这边：选中的几组笔迹认成字。白板上点「转成文字」、右键、⌘K（界面走 ink:toText），
 * AI 调 board_ink_to_text（agent/tools.ts）都走这一个 readInkText，不另写一份识别。
 * 用哪个认（识别评估 queue/41mg）：
 * - 默认交给 AI 看图，Claude 的 Sonnet 那一档（设置 › AI「手写转成文字」能换，能选 Ollama、LM Studio 的本机看图模型，走 @cn/ai-engines 的 localEngine）；
 * - 选的那家这台 Mac 上用不了：依次试 Claude Code、Claude API、OpenAI API（都是 Sonnet 或它默认的模型）；
 * - 一家都没有：macOS 自带的 Vision（ink-read.ts 的 visionRead，细线图、没汉字再只开英文认一遍），出不了 LaTeX。
 * 卡怎么写是 @cn/format 的 ink-text.ts（addInkText），放在哪从 inkCardFrom 的起点走 doc-board.ts 的 clearSpot（和白板别的新卡同一套）；界面那条路由界面写（进白板的 ⌘Z），AI 那条在 tools.ts 写。
 */
import { ANTHROPIC_DEFAULT, type AiPick, canReadInk, ENGINE_LABEL, type EngineId, pickLabel } from '@cn/ai-engines/shared'
import { type BoardBox, convertedGroups, groupStrokeIds, inkBlocks, inkSig, splitDoc } from '@cn/format'
import { ipcMain } from 'electron'
import { askImage, engineReady, pickFor } from './agent'
import { boardNow, boxOf, inkLines, inkReadPng, type Line } from './agent/board-ink'
import { INK_PROMPT, INK_SYSTEM, readAnswer, visionRead } from './ink-read'
import type { Vault } from './vault'

export type InkReader = { kind: 'ai'; pick: AiPick; label: string } | { kind: 'vision'; label: string }

/** 这一次用哪个认（见文件头） */
export function inkReader(): InkReader {
  const p = pickFor('ink')
  const ok = (id: EngineId) => canReadInk(id) && engineReady(id)
  const ai = (pick: AiPick): InkReader => ({ kind: 'ai', pick, label: pickLabel(pick) })
  if (ok(p.engine)) return ai(p)
  for (const alt of [{ engine: 'claude', model: 'sonnet' }, { engine: 'anthropic', model: ANTHROPIC_DEFAULT }, { engine: 'openai' }] as AiPick[]) if (ok(alt.engine)) return ai(alt)
  // 不翻：界面上画成「macOS 文字识别」由界面翻
  return { kind: 'vision', label: 'macOS 文字识别' }
}

export interface InkReadReq {
  notePath: string
  /** 组号 */
  groups: string[]
  /** 只认这几笔（只选了一组里的几笔）；不给是整组 */
  strokes?: string[]
  /** 界面量好的组原点（白板坐标，挂卡的组跟着卡真实的位置）；AI 那条不给，按卡的位置估 */
  origins?: Record<string, { x: number; y: number }>
}

export interface InkReadResult {
  /** 认出的字（没字是空串） */
  text: string
  by: string
  /** 认的那几笔占的地方（白板坐标） */
  box: BoardBox
  /** 认的那几笔的指纹（写进卡的 ink-sig） */
  sig: string
}

/** 选中的那几笔（白板坐标的折线） */
function picked(lines: Line[], req: Pick<InkReadReq, 'groups' | 'strokes'>): Line[] {
  const want = new Set(req.groups)
  const only = req.strokes?.length ? new Set(req.strokes) : null
  return lines.filter((l) => want.has(l.g) && (!only || only.has(l.id)))
}

/** 认这几组（几笔）手写：一笔都找不到（删了）抛错；认不出字给空串 */
export async function readInkText(v: Vault, req: InkReadReq, signal: AbortSignal): Promise<InkReadResult> {
  const now = await boardNow(v, req.notePath)
  const origins = req.origins ? new Map(Object.entries(req.origins)) : undefined
  const lines = picked(inkLines(now.ink, now.cards, origins), req)
  if (!lines.length) throw new Error('所选笔迹已不存在')
  const box = boxOf(lines.flatMap((l) => l.pts))
  const sig = inkSig(lines.map((l) => l.id))
  const r = inkReader()
  if (r.kind === 'vision') return { text: await visionRead(lines), by: r.label, box, sig }
  const png = inkReadPng(lines)!
  const answer = await askImage(INK_SYSTEM, INK_PROMPT, { mime: 'image/png', data: png.toString('base64'), path: '' }, r.pick, signal)
  if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
  return { text: readAnswer(answer), by: r.label, box, sig }
}

/**
 * 整块白板一下转（AI 调、没开着白板时）：还没转过的手写按 inkBlocks 分块（和 board_list 的 regions 同一份），一块一张卡；
 * 已经转过、笔没变过的组（整组转的卡的 ink-from 记着它、ink-sig 对得上）跳过。groups 给了只看这几组
 */
export async function inkBlocksToRead(v: Vault, notePath: string, groups?: readonly string[]): Promise<{ groups: string[]; box: BoardBox }[]> {
  const now = await boardNow(v, notePath)
  // 转过、笔没变过的组跳过（ink-sig 对得上）；补写、擦断过的再转一张
  const done = convertedGroups(splitDoc(now.md), (gs) => groupStrokeIds(now.ink, gs))
  const want = groups?.length ? new Set(groups) : null
  const lines = inkLines(now.ink, now.cards).filter((l) => !done.has(l.g) && (!want || want.has(l.g)))
  return inkBlocks(lines.map((l) => ({ group: l.g, box: boxOf(l.pts) }))).map((b) => ({ groups: b.groups, box: b.box }))
}

/** 正在认的（界面那条和 AI 那条都在这里）：界面按 × 或 Esc 时 ink:toTextStop 按号停下 */
const running = new Map<string, AbortController>()

/** AI 那条认一块：这一块记一个号（白板上那张「正在转换…」的卡按 × 停的就是它），这一轮停下（esc）也停 */
export async function readInkTextAs(key: string, v: Vault, req: InkReadReq, turn: AbortSignal): Promise<InkReadResult> {
  const ac = new AbortController()
  running.set(key, ac)
  try {
    const r = await readInkText(v, req, AbortSignal.any([turn, ac.signal]))
    if (ac.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    return r
  } catch (e) {
    if (ac.signal.aborted || turn.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    throw e
  } finally {
    running.delete(key)
  }
}

/** 界面那条（ink:toText）：一次一个号，界面按 × 或 Esc 时 ink:toTextStop 停下 */
export function registerInkText(vault: () => Vault) {
  ipcMain.handle('ink:toText', async (_e, id: unknown, req: unknown) => {
    const r = (req ?? {}) as Partial<InkReadReq>
    const okIds = (x: unknown) => Array.isArray(x) && x.every((g) => typeof g === 'string' && /^[0-9A-Za-z_-]{1,40}$/.test(g))
    if (typeof id !== 'string' || typeof r.notePath !== 'string' || !r.notePath || !okIds(r.groups) || !r.groups!.length || (r.strokes !== undefined && !okIds(r.strokes))) throw new Error('手写转成文字参数不对')
    const origins = r.origins && typeof r.origins === 'object' ? Object.fromEntries(Object.entries(r.origins).filter(([, p]) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map(([g, p]) => [g, { x: p.x, y: p.y }])) : undefined
    const ac = new AbortController()
    running.set(id, ac)
    try {
      return await readInkText(vault(), { notePath: r.notePath, groups: r.groups!, ...(r.strokes ? { strokes: r.strokes } : {}), ...(origins ? { origins } : {}) }, ac.signal)
    } finally {
      running.delete(id)
    }
  })
  ipcMain.handle('ink:toTextStop', (_e, id: unknown) => {
    if (typeof id === 'string') running.get(id)?.abort()
  })
  // 转换出错那张卡上「重试」「换一家」要知道是哪家（AiError 的 engine）
  ipcMain.handle('ink:reader', () => {
    const r = inkReader()
    return r.kind === 'ai' ? { id: r.pick.engine, label: ENGINE_LABEL[r.pick.engine] } : { label: r.label }
  })
}
