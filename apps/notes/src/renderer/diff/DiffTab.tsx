/**
 * 对比标签（CN-48 方向 A，照 GitHub 提交页 / VS Code 的 changes）：历史里一次提交、梦游的一条改动、可能重复的两篇。
 * 每个文件一段：文件条（路径、+N −N、一句人话、打开这篇）+ 对比。md 两列各有行号，改的行整行淡绿淡红、改的字更深，
 * 没改的折起来（「展开没改的 N 行」点开，能一路展开到整篇）；新建的 md 只显示一列全文；新建的 HTML、大文件一行，源码默认收起。
 * 标签右端：文档 / 源码、并排 / 合一（中间栏窄于 900 自动合一）、上一处 / 下一处。两边都只读，要改点「打开这篇」。
 * 用 @codemirror/merge（MIT）的 MergeView 和 unifiedMergeView，先按行比再在改了的行里按字比（line-diff.ts，几千行的长文也比得准、不卡）。
 */
import { Codicon } from '@cn/design'
import { ChangeBar } from '@cn/ai-chat/answer-bar'
import { t } from '../../shared/i18n'
import { mdLang } from '../md-lang'
import { MergeView, unifiedMergeView } from '@codemirror/merge'
import { EditorState, type Extension, Prec } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BIG_LINES, type DiffEntry, type DiffResult, type DiffSource, sizeText } from '../../shared/diff'
import { blocksField, editorHost } from '../editor-host'
import { livePreview } from '../live-preview'
import { mdWidgets } from '../md-widgets'
import { propsBlock, showPropsTable } from '../mindmap/props-block'
import { fileIcon } from '../Palette'
import { ActBtn, PageNote, TabActs } from '../shell/TabActs'
import { proposalDiff, useProposal } from '../commands/proposals'
import { sectionNames } from '../../shared/cmd-run'
import { blockChanges } from './blocks'
import { app } from '../ctx/actions'
import { LINE_DIFF } from './line-diff'
import { deletedAsDoc } from './deleted-doc'
import './diff.css'

export type Look = 'doc' | 'source'
export type Layout = 'split' | 'unified'

/** 设好就收起来：上次选的看法、排法记住（本机） */
function remembered<T extends string>(key: string, def: T, ok: readonly T[]): T {
  try {
    const v = localStorage.getItem(key) as T | null
    return v && ok.includes(v) ? v : def
  } catch {
    return def
  }
}
function remember(key: string, v: string) {
  try {
    localStorage.setItem(key, v)
  } catch {
    // 记不住不影响使用
  }
}

/** 中间栏窄于这个宽度时自动合一（GitHub 也这样） */
export const NARROW = 900
/** 没改的超过 6 行才折，挨着改动的两头各留 3 行（「存成命令」的对照照这个算折起的里面有几处依据） */
export const COLLAPSE = { margin: 3, minSize: 6 }
const phrases = EditorState.phrases.of({ '$ unchanged lines': '展开 $ 行未修改内容' })

export function baseExt(path: string, look: Look, md: boolean): Extension[] {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.lineWrapping,
    lineNumbers(),
    phrases,
    ...(md ? [mdLang()] : []),
    // 文档：用编辑器现成的实时预览画（标题是标题、链接是链接、图片是图片）
    ...(md && look === 'doc' ? [livePreview, propsBlock, showPropsTable.of(true), editorHost.of({ path: () => path, notice: () => {} }), blocksField, mdWidgets, blockChanges] : []),
  ]
}

/** 合一里删掉的那几行的文档样子（deleted-doc.ts）：只读、实时预览，没有行号；side 是改前那一边多加的（链接按那篇的路径点开） */
function deletedDocExt(path: string, side: Extension[]): Extension {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.lineWrapping,
    mdLang(),
    livePreview,
    propsBlock,
    showPropsTable.of(true),
    editorHost.of({ path: () => path, notice: () => {} }),
    blocksField,
    mdWidgets,
    ...side,
  ]
}

/** 文档 / 源码、并排 / 合一：上次选的（本机，历史和梦游对照共用一份） */
export const rememberedLook = () => remembered<Look>('cn.diffLook', 'doc', ['doc', 'source'] as const)
export const rememberedLayout = () => remembered<Layout>('cn.diffLayout', 'split', ['split', 'unified'] as const)

/** 标签条右端的两组：文档 / 源码 · 并排 / 合一（中间栏窄时并排灰掉）；选了记住。onLook 不给就只有并排 / 合一（梦游对照不露源码） */
export function ViewSegs(props: { look: Look; layout: Layout; narrow: boolean; onLook?(l: Look): void; onLayout(l: Layout): void }) {
  const { look, narrow, onLook } = props
  return (
    <>
      {onLook && (
        <div className="seg" role="tablist" aria-label="看法">
          {(
            [
              ['doc', 'file-text', '文档'],
              ['source', 'code', '源码'],
            ] as const
          ).map(([m, icon, name]) => (
            <button key={m} className={look === m ? 'on' : ''} onClick={() => (onLook(m), remember('cn.diffLook', m))} role="tab" aria-selected={look === m} aria-label={name} data-tip={name} data-side="below">
              <Codicon name={icon} size={14} />
              <span className="lb">{name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="seg" role="tablist" aria-label="排序">
        {(
          [
            ['split', 'split-horizontal', '并排'],
            ['unified', 'diff-single', '合一'],
          ] as const
        ).map(([m, icon, name]) => (
          <button
            key={m}
            className={props.layout === m ? 'on' : ''}
            disabled={narrow && m === 'split'}
            onClick={() => (props.onLayout(m), remember('cn.diffLayout', m))}
            role="tab"
            aria-selected={props.layout === m}
            aria-label={name}
            data-tip={narrow && m === 'split' ? '中间栏太窄，自动合一' : name}
            data-side="below"
          >
            <Codicon name={icon} size={14} />
            <span className="lb">{name}</span>
          </button>
        ))}
      </div>
    </>
  )
}

/** 上一处 / 下一处：scroller 里改了的那些块，按在页面上的位置排（跳到离顶 40 的地方；滚完落在 40.x 的那一处不算「下一处」）；没有了回 false */
/** stopAtEnd：一下子滚过去（不平滑），滚不动了（页面不够长、最后一处已经在眼前）也算到头（梦游对照的整页；条目头 task-1wlgb 起在滚的那一层外面，不再让位） */
export function stepChange(scroller: HTMLElement, dir: 1 | -1, stopAtEnd = false): boolean {
  const starts = [...scroller.querySelectorAll<HTMLElement>('.cm-merge-b .cm-changedLine, .dv-unified .cm-changedLine, .dv-unified .cm-deletedChunk')].filter((el) => {
    const prev = el.previousElementSibling
    return !prev || !(prev.classList.contains('cm-changedLine') || prev.classList.contains('cm-deletedChunk'))
  })
  const top = scroller.getBoundingClientRect().top
  const ys = starts.map((el) => el.getBoundingClientRect().top - top)
  const next = dir === 1 ? ys.findIndex((y) => y > 44) : (ys.map((y, i) => [y, i] as const).filter(([y]) => y < -4).pop()?.[1] ?? -1)
  if (next === -1) return false
  const was = scroller.scrollTop
  scroller.scrollBy({ top: ys[next]! - 40, ...(stopAtEnd ? { behavior: 'instant' as const } : {}) })
  return !stopAtEnd || scroller.scrollTop !== was
}

export function DiffTab(props: {
  src: DiffSource
  active: boolean
  /** 库的 Git 状态每变一次（提交了、自动提交了、文件变了）加一：「还没提交的改动」跟着重读 */
  gitVersion: number
  /** 打开这篇（现在库里的） */
  onOpen(path: string): void
  /** 预览 HTML：梦游的看梦游分支上那份 */
  onPreviewHtml(path: string, dream: boolean): void
  onNotice(text: string): void
}) {
  const { src } = props
  const [res, setRes] = useState<DiffResult | { error: string } | null>(null)
  const [look, setLook] = useState<Look>(rememberedLook)
  const [layout, setLayout] = useState<Layout>(rememberedLayout)
  const [narrow, setNarrow] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // 换的只是要滚到哪个文件时不重读；「还没提交的改动」每次切回这个标签、库的 Git 状态每次变了都重读
  // （第 3 轮：标签开着点「现在提交」，标签还写「→ 现在 · 还没提交」列着刚提交的文件）
  const [gen, setGen] = useState(0)
  const wasActive = useRef(props.active)
  useEffect(() => {
    if (props.active && !wasActive.current && src.kind === 'working') setGen((g) => g + 1)
    wasActive.current = props.active
  }, [props.active, src.kind])
  const srcKey = JSON.stringify({ ...src, focus: undefined })
  const key = srcKey + (src.kind === 'working' ? `:${gen}:${props.gitVersion}` : '')
  /** 上次读的是哪一份：同一份重读时旧的留着、新的到了再换（不闪「读取中」） */
  const readFor = useRef('')

  // AI 命令「先给你看」：改好的样子在界面里（还没写进文件），不用问主进程
  const prop = useProposal(src.kind === 'proposal' ? src.id : null)
  useEffect(() => {
    if (src.kind !== 'proposal') return
    setRes(prop ? proposalDiff(prop) : { error: '这份改动已经收下或不要了' })
  }, [src, prop])
  useEffect(() => {
    if (src.kind === 'proposal') return
    let stale = false
    if (readFor.current !== srcKey) setRes(null)
    readFor.current = srcKey
    window.cn.diffFiles(src).then(
      (r) => !stale && setRes(r),
      (e: unknown) => !stale && setRes({ error: String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }),
    )
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => el.clientWidth > 0 && setNarrow(el.clientWidth < NARROW))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 侧栏点的那个文件：滚到它那段
  const focus = 'focus' in src ? src.focus : undefined
  useEffect(() => {
    if (!res || 'error' in res || !focus) return
    const sec = box.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(focus)}"]`)
    sec?.scrollIntoView({ block: 'start' })
  }, [res, focus])

  const shown: Layout = narrow ? 'unified' : layout

  function step(dir: 1 | -1) {
    if (box.current && !stepChange(box.current, dir)) props.onNotice(dir === 1 ? '后面没有改动了' : '前面没有改动了')
  }

  return (
    <section className="pane dv" hidden={!props.active} data-testid="diff-tab">
      <TabActs active={props.active}>
        {res && !('error' in res) && res.note && <PageNote>{res.note}</PageNote>}
        <ViewSegs look={look} layout={shown} narrow={narrow} onLook={setLook} onLayout={setLayout} />
        {/* 一处改动都没有（都提交了）：上一处、下一处灰掉 */}
        <ActBtn icon="arrow-up" label="上一处" disabled={!res || 'error' in res || !res.files.length} onClick={() => step(-1)} />
        <ActBtn icon="arrow-down" label="下一处" disabled={!res || 'error' in res || !res.files.length} onClick={() => step(1)} />
      </TabActs>
      <div className="dv-body" ref={box}>
        {!res && <p className="dv-empty">读取中…</p>}
        {res && 'error' in res && <p className="dv-empty">读不出这次改动：{res.error}</p>}
        {res && !('error' in res) && res.files.length === 0 && <p className="dv-empty">{src.kind === 'working' ? '已全部提交' : '这次没有改动'}</p>}
        {res &&
          !('error' in res) &&
          res.files.map((f) => (
            <FileSection key={f.path + (f.from ?? '')} f={f} res={res} look={look} layout={shown} dream={src.kind === 'dream'} restore={src.kind === 'commit' ? src.hash : undefined} onOpen={props.onOpen} onPreviewHtml={props.onPreviewHtml} />
          ))}
      </div>
      {/*
        先给你看：底下一条「收下 · 不要」，收下才写进去（一次提交，回答下面能撤回）。
        改完少了整节、命令又没说要删（task-1l29q）：这一条红字说少了哪几节，「收下」换成不是实心的「照样收下」，不让人顺手收下
      */}
      {prop && (
        <div className={'dv-take' + (prop.warn ? ' warn' : '')} data-testid="proposal-bar">
          {/* 节名放最后：窄了先截掉的是名字（文件条、回答里都有），「少了几节、命令没说要删」那半句总在 */}
          <span className="lt" {...(prop.warn ? { 'data-tip': warnLine(prop.warn.lost) } : {})}>
            <Codicon name={prop.warn ? 'warning' : 'eye'} size={14} />
            <span className="truncate">{prop.warn ? warnLine(prop.warn.lost) : `/${prop.name} 已修改，尚未写入`}</span>
          </span>
          {/* 收不收那一套（task-eavzx，和右栏回答下面同一个组件）：不要（无边框）· 收下（实心；少了整节时描边的「照样收下」） */}
          <ChangeBar
            className="dv-cb"
            reject={{ label: t('丢掉'), onClick: () => prop.drop() }}
            accept={{ label: prop.warn ? t('仍然收下') : t('收下'), onClick: () => void prop.take() }}
            solid={!prop.warn}
          />
        </div>
      )}
    </section>
  )
}

/** 先给你看里少了整节那一条：「比原文少了3节，命令中未要求删除，请先确认再决定：广播、自动微分、线性回归回顾」 */
const warnLine = (lost: readonly string[]) => `比原文少 ${lost.length} 节，命令中未要求删除，请先确认再决定：${sectionNames(lost)}`

function FileSection(props: {
  f: DiffEntry
  res: DiffResult
  look: Look
  layout: Layout
  dream: boolean
  /** 历史里一次提交的对比：文件条右边「恢复此版本」（task-uqgdc，iPad 历史设计稿第 3、5 件），这次提交的号 */
  restore?: string | undefined
  onOpen(path: string): void
  onPreviewHtml(path: string, dream: boolean): void
}) {
  const { f } = props
  const [open, setOpen] = useState(true)
  const text = f.kind === 'md' || f.kind === 'text'
  const lines = (f.after ?? f.before ?? '').split('\n').length
  // 新建的大文件、HTML：只露一行，源码默认收起
  const oneLine = f.kind === 'html' || f.kind === 'binary' || (text && f.status === 'new' && lines > BIG_LINES)
  const [src, setSrc] = useState(false)
  return (
    <section className="dv-file" data-file={f.path} aria-label={f.path}>
      <header className="dv-fh">
        <button className="dv-tw" aria-label={open ? '收起这个文件' : '展开这个文件'} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Codicon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
        </button>
        <Codicon name={fileIcon(f.path)} size={16} />
        <span className="dv-path truncate">{f.from && f.from !== f.path ? `${f.from} → ${f.path}` : f.path}</span>
        {f.status === 'new' && <span className="dv-tag">新文件</span>}
        {f.status === 'deleted' && <span className="dv-tag del">删除</span>}
        {text && (f.added > 0 || f.removed > 0) && (
          <span className="dv-num num">
            <span className="add">+{f.added}</span> <span className="del">−{f.removed}</span>
          </span>
        )}
        <span className={'dv-sum truncate' + (f.warn ? ' warn' : '')}>{f.summary}</span>
        <span className="sp" />
        <button className="btn btn-ghost btn-sm" disabled={!f.exists} data-tip={f.exists ? undefined : '此笔记已不在原处（已移动或删除）'} onClick={() => props.onOpen(f.path)}>
          <Codicon name="go-to-file" size={14} />
          打开这篇
        </button>
        {props.restore && f.status !== 'deleted' && (
          <button className="btn btn-sm" data-testid="diff-restore" onClick={() => void app().restoreVersion(props.restore!, f.path)}>
            <Codicon name="discard" size={14} />
            {t('恢复此版本')}
          </button>
        )}
      </header>
      {open && oneLine && (
        <div className="dv-one">
          <span className="meta">
            {f.status === 'new' ? '新文件' : f.status === 'deleted' ? '已删除的文件' : '修改'} · {sizeText(f.size)}
            {text || f.kind === 'html' ? ` · ${lines} 行` : ''}
          </span>
          <span className="sp" />
          {f.kind === 'html' && f.status !== 'deleted' && (f.exists || props.dream) && (
            <button className="btn btn-sm" onClick={() => props.onPreviewHtml(f.path, props.dream)}>
              <Codicon name="eye" size={14} />
              预览
            </button>
          )}
          {f.kind !== 'binary' && (
            <button className="btn btn-ghost btn-sm" aria-expanded={src} onClick={() => setSrc(!src)}>
              <Codicon name="code" size={14} />
              {src ? '收起源码' : f.kind === 'html' ? '看源码' : '查看全文'}
            </button>
          )}
        </div>
      )}
      {open && f.kind === 'image' && <Images f={f} res={props.res} />}
      {open && (!oneLine || src) && f.kind !== 'image' && f.kind !== 'binary' && <TextDiff f={f} res={props.res} look={f.kind === 'md' && !(oneLine && src) ? props.look : 'source'} layout={props.layout} />}
    </section>
  )
}

export function Images(props: { f: DiffEntry; res: DiffResult }) {
  const { f } = props
  if (!f.before && !f.after) return <div className="dv-one meta">图片过大，未加入对比 · {sizeText(f.size)}</div>
  return (
    <div className="dv-imgs">
      {f.before && (
        <figure>
          <figcaption>{props.res.left || '之前'}</figcaption>
          <img src={f.before} alt="之前" />
        </figure>
      )}
      {f.after && (
        <figure>
          <figcaption>{props.res.right || '之后'}</figcaption>
          <img src={f.after} alt="之后" />
        </figure>
      )}
    </div>
  )
}

/** 画出来的编辑器：并排是左右两个（a 改之前、b 之后），合一和只有一列的是 one */
export type DiffViews = { a: EditorView; b: EditorView } | { one: EditorView }

/** 抬头里的提交号用等宽字（DESIGN.md 等宽的名单里有提交号）：「改之前 · ceea70b」 */
function hashMono(label: string): React.ReactNode {
  return label.split(/\b([0-9a-f]{7,40})\b/).map((part, i) => (i % 2 ? <span key={i} className="mono">{part}</span> : part))
}

/**
 * 并排两栏一直对齐（梦游对照复审：两栏错开约 24px，一行字的高）。@codemirror/merge 只在「高变了、而且这次更新不是它自己刚调过空白」时重新对齐：
 * 调空白的那次更新里，别处的高也跟着变了（没画过的长段估的是一行、画出来折成两行，图读完，展开折起的）就漏掉，之后再没人叫它对，
 * 两栏就一直错开。这里哪一栏的高一变都在下一帧再对一次：编辑器报的高变了（不管是不是调空白那一次），
 * 或者内容实际的高变了（编辑器自己还没量到的）先叫两边量一次。对出来和现在一样时它不再改，不会来回。
 */
function keepAligned(): { ext: Extension; start(mv: MergeView): () => void } {
  let again = () => {}
  return {
    ext: EditorView.updateListener.of((u) => u.heightChanged && again()),
    start(mv) {
      // scheduleMeasure 是 MergeView 自己对齐用的（下一帧对一次，已经排着就不重复排）；没公开，这里借用
      const merge = mv as unknown as { scheduleMeasure(): void }
      again = () => merge.scheduleMeasure()
      const ro = new ResizeObserver(() => {
        mv.a.requestMeasure()
        mv.b.requestMeasure()
        again()
      })
      ro.observe(mv.a.contentDOM)
      ro.observe(mv.b.contentDOM)
      return () => {
        ro.disconnect()
        again = () => {}
      }
    },
  }
}

/**
 * 一个文本文件的对比：两边都有 → 并排或合一；只有一边（新建、删掉）→ 一列全文。
 * 「存成命令」那张表也用它画对照（task-9womr）：ext 是多加的编辑器扩展（亮出依据），onViews 拿到画出来的编辑器（钉住时展开折起的、滚到下一处）。
 * 梦游对照也用它（梦游对比滚动）：sides 是只加在改前（a）、之后（b）一边的（链接按各自那篇的路径点开、之后那边画梦游分支上的可视化）；
 * 只有一列、合一时画的是之后那一版，用 b 的（只有改前那一版时用 a 的）
 */
export function TextDiff(props: {
  f: DiffEntry
  res: DiffResult
  look: Look
  layout: Layout
  ext?: Extension[]
  sides?: { a: Extension[]; b: Extension[] }
  onViews?(v: DiffViews | null): void
  /** 并排两列的抬头（「存成命令」那张表要提交号用等宽字）；不给就写 res.left、res.right */
  cols?: readonly [React.ReactNode, React.ReactNode]
}) {
  const { f, look, layout, ext: more, sides } = props
  const host = useRef<HTMLDivElement>(null)
  const md = f.kind === 'md'
  const both = f.before !== null && f.after !== null
  const same = both && f.before === f.after
  const onViews = useRef(props.onViews)
  onViews.current = props.onViews
  useEffect(() => {
    const parent = host.current!
    // 编辑器自己那几样（属性表、图、表格这些块部件）放低一档：@codemirror/merge 的「展开没改的 N 行」是后加进去的、优先级最低，
    // 文首的属性表就盖住了折叠那段的开头，折叠条映射回的位置和那段起点对不上，点了不展开（录屏里要连点几下，task-m552v）
    const ext = [Prec.low([...baseExt(f.path, look, md), ...(more ?? [])])]
    const side = (s: 'a' | 'b') => [...ext, ...(sides ? [Prec.low(sides[s])] : [])]
    const done = (views: DiffViews, destroy: () => void) => {
      onViews.current?.(views)
      return () => {
        onViews.current?.(null)
        destroy()
      }
    }
    if (!both || same) {
      const v = new EditorView({
        parent,
        state: EditorState.create({
          doc: f.after ?? f.before ?? '',
          extensions: side(f.after !== null ? 'b' : 'a'),
        }),
      })
      return done({ one: v }, () => v.destroy())
    }
    if (layout === 'split') {
      const align = keepAligned()
      const mv = new MergeView({
        parent,
        a: { doc: f.before!, extensions: [...side('a'), align.ext] },
        b: { doc: f.after!, extensions: [...side('b'), align.ext] },
        collapseUnchanged: COLLAPSE,
        gutter: true,
        highlightChanges: true,
        diffConfig: LINE_DIFF,
      })
      const stop = align.start(mv)
      return done({ a: mv.a, b: mv.b }, () => (stop(), mv.destroy()))
    }
    const v = new EditorView({
      parent,
      state: EditorState.create({
        doc: f.after!,
        extensions: [
          ...side('b'),
          unifiedMergeView({
            original: f.before!,
            mergeControls: false,
            collapseUnchanged: COLLAPSE,
            gutter: true,
            syntaxHighlightDeletions: false,
            diffConfig: LINE_DIFF,
          }),
          // 文档看法：删掉的那几行也画成文档样子，不露「# 」「**」（偏好「只文档白板不露源码」）
          ...(md && look === 'doc' ? [deletedAsDoc(deletedDocExt(f.from ?? f.path, sides?.a ?? []))] : []),
        ],
      }),
    })
    return done({ one: v }, () => v.destroy())
  }, [f, look, layout, md, both, same, more, sides])
  const label = !both ? (f.after !== null ? '这一版全文' : '删除前的最后一版') : same ? '内容未变' : null
  return (
    <div className={'dv-diff ' + (md && look === 'doc' ? 'doc-look' : 'src-look') + (layout === 'unified' || !both || same ? ' dv-unified' : ' dv-split')}>
      {label ? (
        <div className="dv-cols one">
          <span>{label}</span>
        </div>
      ) : layout === 'split' ? (
        <div className="dv-cols">
          <span>{props.cols?.[0] ?? hashMono(props.res.left)}</span>
          <span>{props.cols?.[1] ?? hashMono(props.res.right)}</span>
        </div>
      ) : (
        <div className="dv-cols one">
          <span>
            {hashMono(props.res.left)} → {hashMono(props.res.right)}
          </span>
        </div>
      )}
      <div className={md && look === 'doc' ? 'doc' : ''} ref={host} />
    </div>
  )
}
