/**
 * AI 回答里的图（task-5rk3i，设计页「AI 回答排版和出图」方向 A，原型 proto-a.html 的 A1）：回答里的 ```svg、```html 代码块就地画成图，
 * AI 在库里写的 .html 也在改动卡下面放同一个预览框。图在没有来源的沙箱小框里跑（reading/html-frame.ts，和中间打开库里的网页、
 * 悬停预览、笔记里嵌的可视化同一套），一出来就能动（用户定「图一出来就能动」），高跟着内容走、最高 480 再高在框里滚。
 * 一圈细线框，鼠标移上去才出头上那一条：左边按住能拖的把手和图名，右边「查看代码」「拷贝」「保存到库」「在中间打开」（整页 HTML）「⋯」；
 * 「⋯」里「插进文档」「添加到白板」「拷贝为图片」「存储为…」。把手按住拖进笔记（插在放手那一段后面）、拖上白板（成一张卡），先存成库里的 .html。
 * 存到哪一律照 shared/ai-fig 的 figHome（task-009pm）；存好以后图名后面写存在哪个文件夹，点了在左栏「文件」里定位。
 * 「改一版」不做版本切换：新图出在下一条回答里（用户定）。
 */
import { AbMenu } from '@cn/ai-chat/answer-bar'
import { Codicon, type CodiconName } from '@cn/design'
import { linkFrom } from '@cn/format'
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { FIG_MIME, type FigDrag, type FigLang, figBlocks, figTitle, isPage } from '../shared/ai-fig'
import { t } from '../shared/i18n'
import { boardPut } from './board-put'
import { app } from './ctx/actions'
import { followTheme, HTML_SANDBOX, keepHome, memUrl, themeUrl, vaultUrl } from './reading/html-frame'
import { fitFrame, type FitLook, fitSrc } from './viz-embed'
import './ai-fig.css'

type Saved = { path: string; title: string; created?: boolean }
/** 存进库的那一份（同一段代码只存一次：保存到库、在中间打开、拖进笔记、插进文档、记笔记都用它） */
const saved = new Map<string, Promise<Saved>>()
/** 已经存好的：代码 → 库里的路径（图头上写存在哪；记笔记、插进文档存的，回答里那张图也跟着显示） */
const savedAt = new Map<string, string>()
const savedSubs = new Set<() => void>()
let savedVer = 0

/**
 * 这段对话挂着的那篇笔记（AI 对话：记笔记记进的那篇，看文档时就是这篇；读 PDF、网页、视频：记笔记记进的那篇）：
 * 「保存到库」「在中间打开」存在它旁边（figHome）。宿主没给（undefined）时照中间开着的那篇
 */
export const FigNote = createContext<string | null | undefined>(undefined)

/**
 * 这张图在库里的那份：已经在库里（AI 写的文件）直接用，回答里的先存进 figHome(near)：near 是图属于的那篇
 * （插进、拖进、记进的那篇；保存、在中间打开是对话挂着的那篇）。keep（「在中间打开」）那里已经有同一张就用那一份（created 是 false）
 */
export function figFile(src: FigSrc, near: string | null, keep = false): Promise<Saved> {
  if ('path' in src) return Promise.resolve({ path: src.path, title: src.title })
  const k = src.lang + '\n' + src.code
  let p = saved.get(k)
  if (!p) {
    p = keep ? window.cnFig.keep(src.code, src.lang, near) : window.cnFig.save(src.code, src.lang, near)
    saved.set(k, p)
    p.then(
      (f) => {
        savedAt.set(k, f.path)
        savedVer++
        savedSubs.forEach((f) => f())
      },
      () => saved.delete(k),
    )
  }
  return p
}

/** 这段代码存进库的路径（还没存是 null），跟着变 */
function useSavedAt(k: string): string | null {
  useSyncExternalStore(
    (f) => (savedSubs.add(f), () => savedSubs.delete(f)),
    () => savedVer,
  )
  return savedAt.get(k) ?? null
}

/** 写进笔记的那一行：![可视化 · 标题](相对这篇的路径)，和「做个可视化」嵌进笔记的一个写法 */
export const figLine = (note: string, f: { path: string; title: string }) => `![可视化 · ${f.title.replace(/[[\]]/g, '')}](${linkFrom(note, f.path)})` // 不翻：写进笔记的字

/**
 * 记进笔记（插进文档、「记笔记」）：回答里收了尾的图存成库里的 .html（同「保存到库」那一份，存过的不再存），
 * 原地换成一行 ![可视化 · 标题](相对这篇的路径)，图在 AI 块里原来的位置（用户定）。没有图原样还回去
 */
export async function figsInline(md: string, note: string): Promise<string> {
  const blocks = figBlocks(md)
  if (!blocks.length) return md
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  for (const b of [...blocks].reverse()) {
    const f = await figFile({ lang: b.lang, code: b.code, title: codeFigTitle(b.code) }, note)
    lines.splice(b.start, b.end - b.start + 1, figLine(note, f))
  }
  return lines.join('\n')
}

export type FigSrc = { lang: FigLang; code: string; title: string } | { path: string; title: string }

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 插进中间开着的那篇（光标处，没点进过接在末尾）：先存成库里的 .html，再写一行嵌入 */
async function insertFig(src: FigSrc) {
  const d = app().doc()
  if (!d) return
  const f = await figFile(src, d.path)
  d.insertAtCursor(figLine(d.path, f), { end: !d.cursorPlaced })
  app().notice(t('已插入「{name}」', { name: f.title }))
}

/** 添加到中间开着的那块白板：先存，再在看得到的地方放一张卡 */
async function boardFig(src: FigSrc) {
  const b = boardPut()
  if (!b) return
  const f = await figFile(src, b.path)
  b.put(figLine(b.path, f), f.title)
}

function Btn(p: { icon: CodiconName; label: string; onClick(): void; disabled?: boolean; tip?: string }) {
  return (
    <button type="button" className="ib" aria-label={p.label} data-tip={p.tip ?? p.label} data-side="below" aria-disabled={p.disabled || undefined} onClick={() => !p.disabled && p.onClick()}>
      <Codicon name={p.icon} size={14} />
    </button>
  )
}

function MenuRow(p: { icon: CodiconName; label: string; id: string; disabled?: boolean; tip?: string; onClick(): void; close(): void }) {
  return (
    <button
      type="button"
      role="menuitem"
      className="cn-ab-mi"
      data-item={p.id}
      aria-disabled={p.disabled || undefined}
      data-tip={p.tip}
      data-side="left"
      onClick={() => {
        if (p.disabled) return
        p.close()
        p.onClick()
      }}
    >
      <span className="cn-ab-mic">
        <Codicon name={p.icon} size={14} />
      </span>
      <span className="cn-ab-ml">{p.label}</span>
    </button>
  )
}

/**
 * 每张图上次量好的高：同一张图换个地方重画（视频问框答完那一下换成能选句开旁支的那一种、切走再切回来）从这个高起，
 * 不先缩回 200 再长回去（问框跟着跳一下）
 */
const lastHeight = new Map<string, string>()

/**
 * 缩到看不清（task-yd3nd）：图比栏宽、整张等比缩小以后最小的字不到 9 像素（13 像素的正文缩到七成以下、AI 照提示写的 12 号字缩到四分之三以下），
 * 图头一直露着、出「在中间打开」看原尺寸，图名后面写缩成了百分之几
 */
const MIN_TEXT = 9
const tooSmall = (l: FitLook | null) => !!l && l.zoom < 0.995 && l.text > 0 && l.text < MIN_TEXT

/** 一张图：回答里的代码（lang + code）或库里的 .html（path） */
export function AiFig(props: { src: FigSrc; className?: string }): ReactNode {
  const { src } = props
  const page = 'path' in src ? true : isPage(src.lang, src.code)
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const moreBtn = useRef<HTMLButtonElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>('path' in src ? null : src.code)
  const [showCode, setShowCode] = useState(false)
  const [menu, setMenu] = useState(false)
  const [copied, setCopied] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [look, setLook] = useState<FitLook | null>(null)
  const small = tooSmall(look)
  const key = 'path' in src ? src.path : src.lang + '\n' + src.code
  const stored = useSavedAt(key)
  const savedTo = 'path' in src ? src.path : stored
  const figNote = useContext(FigNote)
  /** 「保存到库」「在中间打开」存在哪篇旁边：对话挂着的那篇；宿主没说照中间开着的那篇 */
  const nearNote = () => (figNote === undefined ? (app().doc()?.path ?? null) : figNote)

  // 回答里的代码先交给主进程放进内存（cn-file://mem），库里的直接用库里的地址；都带 ?fit（跟着高）、?theme（软件的主题）
  useEffect(() => {
    let stale = false
    if ('path' in src) setUrl(themeUrl(fitSrc(vaultUrl(src.path))))
    else
      void window.cnFig.mem(src.code, src.lang).then(
        (id) => !stale && setUrl(themeUrl(fitSrc(memUrl(id)))),
        () => undefined,
      )
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // 高跟着里面那一页（80 到 480，再高在框里滚）；换主题跟着换颜色。画出来以前就定好起始的高（不露一帧浏览器默认的 150）
  useLayoutEffect(() => {
    const f = frame.current
    if (!f || !url) return
    f.style.height = lastHeight.get(key) ?? '200px'
    const unfit = fitFrame(f, 80, 480, undefined, (l) => setLook((o) => (o && o.zoom === l.zoom && o.text === l.text ? o : l)))
    const untheme = followTheme(f)
    const unhome = keepHome(f)
    return () => {
      lastHeight.set(key, f.style.height)
      unfit()
      untheme()
      unhome()
    }
  }, [url])

  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(id)
  }, [copied])

  /** 代码：回答里的就是它，库里的读出来 */
  const loadCode = async () => {
    if (code !== null) return code
    const c = (await window.cn.readNote((src as { path: string }).path)).text
    setCode(c)
    return c
  }
  const lang: FigLang = 'path' in src ? 'html' : src.lang

  const save = () =>
    void figFile(src, nearNote()).then(
      (f) => app().notice(t('已保存到「{path}」', { path: f.path })),
      (e: unknown) => app().notice(t('未能保存：{err}', { err: errText(e) })),
    )
  // 在中间打开：还没存的先存进库（同「保存到库」那个文件夹；用户「按照推荐」：退出再开也在），中间开的是库里那个文件
  const openBig = () =>
    void figFile(src, nearNote(), true).then(
      (f) => {
        if (f.created) app().notice(t('已保存到「{path}」', { path: f.path }))
        app().openFile(f.path)
      },
      (e: unknown) => app().notice(t('未能保存：{err}', { err: errText(e) })),
    )
  const copyImage = () => {
    const f = frame.current
    if (!f) return
    const r = f.getBoundingClientRect()
    void window.cnFig.copyImage({ x: r.left, y: r.top, width: r.width, height: Math.min(r.height, innerHeight - r.top) }).then(() => app().notice(t('已拷贝为图片')))
  }
  const exportAs = () => void loadCode().then((c) => window.cnFig.exportAs(c, lang)).then((to) => to && app().notice(t('已存储到「{path}」', { path: to })))

  const doc = app().doc()
  const board = boardPut()
  const title = src.title

  return (
    <div
      ref={box}
      className={'md-fig' + (showCode ? ' code' : '') + (menu ? ' hot' : '') + (dragging ? ' dragging' : '') + (small ? ' small' : '') + (props.className ? ' ' + props.className : '')}
      data-testid="ai-fig"
      data-lang={lang}
      data-title={title}
      data-saved={savedTo ?? undefined}
    >
      <div className="fb">
        <button
          type="button"
          className="grip"
          draggable
          aria-label={t('拖到笔记或白板：{name}', { name: title })}
          data-tip={t('拖到笔记或白板')}
          data-side="below"
          onDragStart={(e) => {
            const d: FigDrag = 'path' in src ? { path: src.path, title } : { lang: src.lang, code: src.code, title }
            e.dataTransfer.setData(FIG_MIME, JSON.stringify(d))
            e.dataTransfer.setData('text/plain', title)
            e.dataTransfer.effectAllowed = 'copy'
            // 手里是一张缩小的卡：图标和图名（原来那张变淡）
            const ghost = document.createElement('div')
            ghost.className = 'md-fig-ghost'
            ghost.textContent = title
            document.body.appendChild(ghost)
            e.dataTransfer.setDragImage(ghost, 12, 12)
            setTimeout(() => ghost.remove(), 0)
            setDragging(true)
          }}
          onDragEnd={() => setDragging(false)}
        >
          <Codicon name="gripper" size={14} />
          <span className="ft">{title}</span>
        </button>
        {savedTo && <Where path={savedTo} />}
        {small && (
          <span className="zoom" data-testid="ai-fig-zoom">
            {Math.round(look!.zoom * 100)}%
          </span>
        )}
        <span className="sp" />
        <Btn icon={showCode ? 'preview' : 'code'} label={showCode ? t('预览') : t('查看代码')} onClick={() => void loadCode().then(() => setShowCode((v) => !v))} />
        <Btn icon={copied ? 'check' : 'copy'} label={copied ? t('已拷贝') : t('拷贝')} tip={copied ? t('已拷贝') : t('拷贝代码')} onClick={() => void loadCode().then((c) => navigator.clipboard.writeText(c)).then(() => setCopied(true))} />
        {!('path' in src) && <Btn icon={savedTo ? 'check' : 'save'} label={t('保存到库')} tip={savedTo ? t('已保存到「{path}」', { path: savedTo }) : t('保存到库')} disabled={!!savedTo} onClick={save} />}
        {(page || small) && <Btn icon="screen-full" label={t('在中间打开')} onClick={openBig} />}
        <button type="button" ref={moreBtn} className="ib" aria-label={t('更多')} data-tip={t('更多')} data-side="below" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
          <Codicon name="ellipsis" size={14} />
        </button>
      </div>
      <div className="body">
        {url && <iframe ref={frame} title={title} src={url} sandbox={HTML_SANDBOX} data-testid="ai-fig-frame" />}
        {showCode && code !== null && <pre className="fig-code">{code}</pre>}
      </div>
      {menu && moreBtn.current && (
        <AbMenu anchor={moreBtn.current} label={t('更多')} onClose={() => setMenu(false)}>
          <MenuRow id="insert" icon="insert" label={t('插进文档')} disabled={!doc} tip={doc ? undefined : t('中间开着一篇文档才能插')} onClick={() => void insertFig(src).catch((e: unknown) => app().notice(t('未能插入：{err}', { err: errText(e) })))} close={() => setMenu(false)} />
          <MenuRow id="board" icon="layout" label={t('添加到白板')} disabled={!board} tip={board ? undefined : t('中间开着一块白板才能添加')} onClick={() => void boardFig(src).catch((e: unknown) => app().notice(t('未能添加：{err}', { err: errText(e) })))} close={() => setMenu(false)} />
          <div className="cn-ab-hr" />
          <MenuRow id="copy-image" icon="file-media" label={t('拷贝为图片')} onClick={copyImage} close={() => setMenu(false)} />
          <MenuRow id="export" icon="desktop-download" label={t('存储为…')} onClick={exportAs} close={() => setMenu(false)} />
        </AbMenu>
      )}
    </div>
  )
}

/** 图名后面：存在哪个文件夹（库最外层的写库名），悬停写全路径，点了在左栏「文件」里定位（同对话菜单「在「文件」中显示」） */
function Where(p: { path: string }) {
  const dir = p.path.includes('/') ? p.path.slice(0, p.path.lastIndexOf('/')) : ''
  const name = dir ? dir.split('/').pop()! : app().vaultName()
  return (
    <button
      type="button"
      className="where"
      data-testid="ai-fig-where"
      data-path={p.path}
      aria-label={t('在「文件」中显示：{path}', { path: p.path })}
      data-tip={t('在「文件」中显示 · {path}', { path: p.path })}
      data-side="below"
      onClick={() => app().showInFiles(p.path)}
    >
      <Codicon name="folder" size={14} />
      <span className="wn">{name}</span>
    </button>
  )
}

/** 回答里的代码块认出来的标题（没写 <title> 时叫「图」） */
export const codeFigTitle = (code: string) => figTitle(code) ?? t('图')
