/**
 * 梦游报告中间那一栏（task-k0v8u 起照收件箱：一次看一条，条目头和各组正文在 body.tsx，demo proto.html#dir=b）。
 * 下面是 task-m552v 那一版的说明，历史里点收下的那次提交、demo 没画的几组（可视化、附件、别名、失效链接）还是这套对比：
 * 梦游对照（task-m552v，用户点过的 demo /private/tmp/canvas-notes-dream/v2/proto.html）：点报告里的一条，中间像「历史」那样开这一条。
 * 从上到下：条目头（第几条、标题、为什么、谁做的，右边收下 / 丢掉）· 这条改的文件（不止一个时一排，点哪个下面换成哪个）·
 * 文件条（名字、在哪、一句人话、「打开「文件名」」）· 挪动那一块（归类那条）· 对照。
 * 对照就是历史那一套（diff/DiffTab.tsx 的 TextDiff，2026-11-24 用户定：「就用历史那一套就OK了」）：两列行号、改的行淡绿淡红、改的字更深，
 * 没改的折起来「展开没改的 N 行」；标签条右端同历史：并排 / 合一 · 上一处 / 下一处（和历史记同一份）。
 * 只是不露源码（DESIGN.v3 2.7a，偏好「只文档白板不露源码」）：历史那一组「文档 / 源码」这里没有，一直是文档样子。
 * 梦游自己加的只有：链接、双链 ⌘点开（指着梦游分支上新建的开分支上那份）、收下后那边画梦游分支上的可视化。
 * 可视化（HTML）、图片、可能重复（两篇整篇并排，说同一件事的段淡底）不是文字对比，照旧各自的画法。
 * 历史里点收下的那次提交里的文件也是这个样子（头上一条「历史 · …」带「在梦游报告里看这条」）。焦点在这里时 J / K 换条、⌘↵ 收下、⌘⌫ 丢掉。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DreamItem, DreamReport } from '../../shared/api'
import { baseName, type DiffEntry, type DiffResult, type DiffSource } from '../../shared/diff'
import { indexOf } from '../../shared/dream-order'
import { actNames, doneSay, ownOf, rowTitle } from '../../shared/dream-rows'
import { t } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { Images, type Layout, NARROW, rememberedLayout, stepChange, TextDiff, ViewSegs } from '../diff/DiffTab'
import { type BranchFiles, citeClicks } from '../cite'
import { peekBranch } from '../peek/peek'
import { isKey, useKeys } from '../keys'
import { showPropsTable } from '../mindmap/props-block'
import { docLook, noteIndexFeed } from '../doc-editing'
import { fileIcon } from '../Palette'
import { ActBtn, PageNote, TabActs } from '../shell/TabActs'
import { fitFrame, fitSrc, type VizHost, vizHost } from '../viz-embed'
import { vaultName as vaultLabel } from '../vault-name'
import { chunksOf, markExt } from './compare'
import { actOn, dreamNow, openDream, setCur, setCurFile, stepDream } from './nav'
import { AiLine, ClashBody, DupBody, EntryBody, FileBody, Fold, ItemHead, LinkBody, useMakeEntry, WeekBody } from './body'
import './dream-tab.css'
import './report.css'
import '../diff/diff.css'

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const isBoard = (t: string | null) => !!t && /^---\r?\n(?:[\s\S]*?\r?\n)?type:\s*board\s*(?:\r?\n)/.test(t)

export function DreamTab(props: {
  src: DiffSource
  report: DreamReport | null
  /** 历史里点的收下那次提交：这一条（头上一条「历史 · …」，没有条目头） */
  hist?: DreamItem
  active: boolean
  gitVersion: number
  /** 打开库里的文件；line：滚到第几行闪一下 */
  onOpenPath(path: string, line?: number): void
  /** 只在梦游分支上的：HTML 开梦游分支上那份，md 开那一版 */
  onOpenBranch(path: string, rev: string | undefined): void
  /** 历史里看的：换一个文件 */
  onFocus(path: string): void
  /** 历史头上「在梦游报告里看这条」 */
  onShowInReport(id: string): void
  onNotice(text: string): void
  /** 归类那条「跟 AI 说」（左栏预览那一套 dream/preview.tsx 的 ask） */
  onAsk?(ids: string[], label: string): void
}) {
  const { src, report } = props
  const K = useKeys()
  const item = props.hist ?? (src.kind === 'dream' ? (report?.items.find((i) => i.id === src.id) ?? null) : null)
  const hist = !!props.hist
  const [res, setRes] = useState<DiffResult | { error: string } | null>(null)
  const [layout, setLayout] = useState<Layout>(rememberedLayout)
  const [narrow, setNarrow] = useState(false)
  const root = useRef<HTMLElement>(null)
  const focus = 'focus' in src ? src.focus : undefined
  // 冲突、词条只是提醒，没有改动可读；别的读这一条的两版（双链的改前改后、「完整差异」、归类的原句、重复的两篇、周记新建的那篇）
  const needDiff = hist || (!!item && item.group !== 'clash' && item.group !== 'entry')
  // 换了条、这条收下 / 丢掉 / 撤回了（打开哪一份跟着变）、改了去处和新名字（梦游分支上多了一次提交）、历史里库变了，重读
  const key = JSON.stringify({ ...src, focus: undefined }) + `:${item?.state}:${item?.taken ?? ''}:${item?.redoCommits?.length ?? 0}:${hist ? props.gitVersion : ''}:${needDiff}`
  const readFor = useRef('')
  useEffect(() => {
    if (!needDiff) return setRes(null)
    let stale = false
    const fetchSrc: DiffSource = src.kind === 'dream' ? { kind: 'dream', id: src.id } : src.kind === 'commit' ? { kind: 'commit', hash: src.hash } : src
    if (readFor.current !== JSON.stringify(fetchSrc)) setRes(null)
    readFor.current = JSON.stringify(fetchSrc)
    window.cn.diffFiles(fetchSrc).then(
      (r) => !stale && setRes(r),
      (e: unknown) => !stale && setRes({ error: errText(e) }),
    )
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // 中间开的就是左栏亮着的那一条
  useEffect(() => {
    if (props.active && item && !hist) setCur(item.id)
  }, [props.active, item?.id, hist])

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(() => el.clientWidth > 0 && setNarrow(el.clientWidth < NARROW))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const files = res && !('error' in res) ? res.files : []
  const fi = focus ? Math.max(0, files.findIndex((f) => f.path === focus || f.from === focus)) : 0
  const f = files[fi] ?? null
  const shown: Layout = narrow ? 'unified' : layout
  const html = f?.kind === 'html'
  useEffect(() => {
    if (props.active && item && !hist && f) setCurFile(f.path)
  }, [props.active, item?.id, hist, f?.path])
  const scroller = useRef<HTMLDivElement>(null)
  const firstLine = useMemo(() => (f ? firstChangedLine(f) : undefined), [f])
  // 链接按各自那篇的路径点开；收下后那边画梦游分支上的可视化
  const sides = useMemo(() => (f && res && !('error' in res) ? { a: cmpExt(f.from ?? f.path, null), b: cmpExt(f.path, afterHost(res, item, hist)) } : undefined), [f, res, item?.state, hist])
  const make = useMakeEntry(item)

  /** 上一处 / 下一处：这个文件里的改动，按在页面上的位置 */
  /**
   * 上一处 / 下一处：这条的对比里的改动，按在页面上的位置（条目头在滚的那一层外面，不盖着改动）。
   * 长文的对比编辑器只画看得见的那一截：这一截里没有了、页面还能往那头滚，就翻一屏、等它画出来再找（最多翻到头）
   */
  async function step(d: 1 | -1) {
    const page = scroller.current
    // 「完整差异」点开了：在它那一格里跳（它自己滚）；demo 没画的几组对照在整页里，滚不动了也算到头
    const box = page?.querySelector<HTMLElement>('.dwhole, .dwhole-files .dt-diffbox') ?? null
    const el = box ?? page
    if (!el) return
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    for (let i = 0; i < 200; i++) {
      if (stepChange(el, d, !box)) return
      const end = d > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : el.scrollTop <= 0
      if (end) break
      el.scrollBy({ top: d * (el.clientHeight - 80), behavior: 'instant' })
      await frame()
    }
    props.onNotice(d > 0 ? t('后面没有改动了') : t('前面没有改动了'))
  }
  const take = (it: DreamItem) => (it.group === 'entry' ? void make.make() : void actOn('take', it))

  function onKey(e: React.KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]') || hist) return
    if (isKey(e, 'dream-next')) (e.preventDefault(), stepDream(1))
    else if (isKey(e, 'dream-prev')) (e.preventDefault(), stepDream(-1))
    else if (item && item.state === 'pending' && isKey(e, 'dream-take')) (e.preventDefault(), take(item))
    else if (item && item.state === 'pending' && isKey(e, 'dream-drop') && actNames(item)[0]) (e.preventDefault(), void actOn('drop', item))
  }

  const items = report?.items ?? []
  const n = indexOf(items, item?.id ?? null)
  const state = item?.state ?? 'pending'
  const note = hist ? t('历史 · 已提交') : state === 'pending' ? t('未处理') : state === 'taken' ? doneSay(item!) : doneSay(item!)
  /** demo 画了的几组照新样子画；可视化、附件、别名、失效链接，和没有原句的复查照对比画（同一个头和正文框） */
  const look: 'new' | 'diff' = !item || hist ? 'diff' : ['link', 'unsure', 'clash', 'file', 'dup', 'entry', 'week'].includes(item.group) || (item.group === 'recheck' && !!item.own) ? 'new' : 'diff'
  const dup = !!item && !item.commit
  /**
   * 并排 / 合一、上一处 / 下一处：画对比的时候都有。历史里那次提交、demo 没画的几组（可视化、附件、别名、失效链接）在标签条右端；
   * 双链、待定、复查、归类只在「完整差异」点开以后、放在差异头上（复审 11-27：标签条右端只留状态字，同 demo）
   */
  const views = !dup && !!f && f.kind !== 'image' && f.kind !== 'binary'
  const showViews = look === 'diff' && views
  const diffTools = views ? (
    <>
      <ViewSegs look="doc" layout={shown} narrow={narrow} onLayout={setLayout} />
      <ActBtn icon="arrow-up" label={t('上一处')} disabled={html} onClick={() => void step(-1)} />
      <ActBtn icon="arrow-down" label={t('下一处')} disabled={html} onClick={() => void step(1)} />
    </>
  ) : null
  const subject = res && !('error' in res) ? res.note.slice(res.note.indexOf(' · ') + 3) : ''
  const r = res && !('error' in res) ? res : null

  /** 对比那一块（历史、demo 没画的几组）：这条改的文件一排、文件条、对照 */
  const diffArea = (
    <>
      {!res && needDiff && <p className="dv-empty">{t('读取中…')}</p>}
      {res && 'error' in res && <p className="dv-empty">{t('读不出这一条的改动：{error}', { error: res.error })}</p>}
      {r && !files.length && <p className="dv-empty">{t('这一条没有改动')}</p>}
      {r && item && !dup && files.length > 1 && (
        <div className="dt-files" role="tablist" aria-label={t('这条改的文件')}>
          <span className="lb">{t('{n} 个文件', { n: files.length })}</span>
          {files.map((x, k) => (
            <button key={x.path} className={'dt-chip' + (k === fi ? ' on' : '')} role="tab" aria-selected={k === fi} data-testid="dream-file" onClick={() => (hist ? props.onFocus(x.path) : openDream(item.id, x.path))}>
              <Codicon name={dreamIcon(x.path, isBoard(x.after))} size={14} />
              <span className="truncate">{x.kind === 'md' ? titleOf(x.now ?? x.path) : baseName(x.path)}</span>
              {x.status === 'new' ? (
                <span className="nt">{t('新文件')}</span>
              ) : (
                <>
                  {x.added > 0 && <span className="a num">{`+${x.added}`}</span>}
                  {x.removed > 0 && <span className="d num">{`−${x.removed}`}</span>}
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {r && f && item && !dup && <FileBar f={f} item={item} hist={hist} files={files} rev={r.rev} onOpenPath={props.onOpenPath} onOpenBranch={props.onOpenBranch} firstLine={firstLine} />}
      {r && (dup || f) && (
        <div className={hist ? 'dv-body' : 'dt-diffbox'} ref={hist ? scroller : undefined} data-testid="dream-scroll">
          {dup && item?.broken ? (
            <BrokenView files={files} links={item.broken} onOpenPath={props.onOpenPath} />
          ) : dup && item ? (
            <DupView files={files} entry={item.entry?.name} onOpenPath={props.onOpenPath} />
          ) : html ? (
            <HtmlView key={f!.path} f={f!} res={r} layout={shown} item={item} />
          ) : f!.kind === 'image' ? (
            <Images f={f!} res={r} />
          ) : f!.kind === 'binary' ? (
            <p className="dv-empty">{f!.status === 'new' ? t('新文件，无法预览') : t('已修改，无法预览')}</p>
          ) : (
            <TextDiff f={f!} res={r} look={f!.kind === 'md' ? 'doc' : 'source'} layout={shown} sides={sides} cols={colsOf(r, hist)} />
          )}
        </div>
      )}
    </>
  )

  return (
    <section className={'pane dv dt' + (hist ? '' : ' dt2') + (narrow ? ' narrow' : '')} hidden={!props.active} data-testid="dream-tab" data-item={item?.id} ref={root} tabIndex={-1} onKeyDown={onKey} aria-label={t('梦游报告')}>
      <TabActs active={props.active}>
        <PageNote>{note}</PageNote>
        {showViews && <ViewSegs look="doc" layout={shown} narrow={narrow} onLayout={setLayout} />}
        {showViews && <ActBtn icon="arrow-up" label={t('上一处')} disabled={html} onClick={() => void step(-1)} />}
        {showViews && <ActBtn icon="arrow-down" label={t('下一处')} disabled={html} onClick={() => void step(1)} />}
      </TabActs>

      {hist && item ? (
        <>
          <div className="dt-hist" data-testid="dream-hist">
            <Codicon name="history" size={14} />
            <span className="truncate">{`${t('历史')} · ${subject}`}</span>
            <button className="dt-link" onClick={() => props.onShowInReport(item.id)}>
              {t('在梦游报告中查看')}
            </button>
          </div>
          {diffArea}
        </>
      ) : item ? (
        <>
          {/* 条目头在滚的那一层外面：正文、「完整差异」、吸顶的两列抬头往上滚都停在它下沿，不从它底下透出来、不压在它上面 */}
          <ItemHead item={item} index={n} total={items.length} keys={{ take: K('dream-take'), drop: K('dream-drop') }} making={make.making} onTake={() => take(item)} onDrop={() => void actOn('drop', item)} />
          <div className="dt-view" ref={scroller} data-testid="dream-view">
            <div className="dr-body" data-testid="dream-body">
              {look === 'diff' ? (
                <>
                  {diffArea}
                  <div className="dsec dsec-ai">
                    <AiLine item={item} />
                  </div>
                </>
              ) : item.group === 'clash' ? (
                <ClashBody key={item.id} item={item} />
              ) : item.group === 'entry' ? (
                <EntryBody item={item} />
              ) : !r ? (
                <p className="dv-empty">{res && 'error' in res ? t('读不出这一条的改动：{error}', { error: res.error }) : t('读取中…')}</p>
              ) : item.group === 'file' ? (
                <>
                  <FileBody item={item} report={report} files={files} onNotice={props.onNotice} {...(props.onAsk ? { onAsk: () => props.onAsk!([item.id], `「${rowTitle(item)}」`) } : {})} />
                  {/* 挪的那篇以外还改了别的笔记（[[旧名]] 跟着换、图片的相对链接）：「完整差异」点开是这条改的每个文件（历史那一套对比） */}
                  <Fold tools={diffTools}>{diffArea}</Fold>
                </>
              ) : item.group === 'dup' ? (
                <DupBody item={item} files={files} />
              ) : item.group === 'week' ? (
                // 周记是新建的一页，正文就是全部（复审 11-27 去掉「完整差异」）
                <WeekBody item={item} files={files} />
              ) : (
                <LinkBody key={item.id} item={item} f={files.find((x) => x.path === ownOf(item)?.path) ?? f} res={r} {...(sides ? { sides } : {})} cols={colsOf(r, false)} layout={shown} tools={diffTools} />
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="dv-empty">{t('报告里已没有这一条')}</p>
      )}
    </section>
  )
}

/** 这个文件第一处改动在收下后那一版的第几行（「打开「x」」滚到那一行） */
function firstChangedLine(f: DiffEntry): number | undefined {
  if (f.kind !== 'md' || f.after === null) return undefined
  const c = chunksOf(f.before ?? '', f.after)[0]
  return c ? f.after.slice(0, c.fromB).split('\n').length : undefined
}

function FileBar(props: { f: DiffEntry; item: DreamItem; hist: boolean; files: DiffEntry[]; rev?: string; firstLine?: number; onOpenPath(path: string, line?: number): void; onOpenBranch(path: string, rev?: string): void }) {
  const { f, item } = props
  const md = f.kind === 'md'
  // 挪的那篇还没收下：名字照现在收件箱里那份；别的照现在库里那份（后来挪走了的跟过去）
  const nowPath = props.hist ? (f.exists ? f.path : null) : (f.now ?? null)
  const name = md ? titleOf(nowPath ?? f.path) : baseName(nowPath ?? f.path)
  const crumb = crumbOf(f.path, props.files, item)
  const moved = !props.hist && nowPath && nowPath !== f.path && nowPath !== f.from
  const branch = !props.hist && !nowPath && !!f.branch
  const board = isBoard(f.after)
  const label = `打开「${name}」${board ? ' · 白板' : ''}${branch ? ' · 梦游分支上的' : ''}`
  const can = !!nowPath || branch
  const why = can ? undefined : item.state === 'dropped' ? '已丢掉这条，库里没有这个文件' : '此笔记已不在原处（已移动或删除）'
  const at = props.hist ? f.path : (f.now ?? f.path)
  return (
    <div className="dt-fbar" data-testid="dream-fbar">
      <Codicon name={dreamIcon(f.path, board)} size={16} />
      <span className="nm truncate">{md ? titleOf(at) : baseName(at)}</span>
      <span className="dir truncate">{at === f.path ? crumb : crumbOf(at, props.files, item)}</span>
      <span className="say truncate">{`· ${f.summary}`}</span>
      <button
        className="btn btn-ghost btn-sm dt-open"
        data-testid="dream-open"
        disabled={!can}
        data-tip={why ?? (moved ? `此笔记已移到「${dirOf(nowPath!) || vaultLabel()}」，打开的是当前版本` : undefined)}
        data-side="below"
        onClick={() => (branch ? props.onOpenBranch(f.path, props.rev) : nowPath && props.onOpenPath(nowPath, nowPath === f.path || nowPath === f.from ? props.firstLine : undefined))}
      >
        <Codicon name="go-to-file" size={14} />
        <span className="truncate">{label}</span>
        {moved && <span className="kbd">{`已移到${(dirOf(nowPath!) || vaultLabel()).split('/').pop()}`}</span>}
      </button>
    </div>
  )
}

/** 梦游里文件的图标：HTML 都是可视化，用 graph（和左栏那一条、目录树里一样） */
export const dreamIcon = (path: string, board = false): CodiconName => (/\.html?$/i.test(path) ? 'graph' : fileIcon(path, board))

/** 文件条上的「在哪」：读 PDF 的笔记、它的可视化写成目录树里挂着的样子「study project 2 › X.pdf › 笔记」，别的写文件夹 */
export function crumbOf(path: string, files: DiffEntry[], item: DreamItem): string {
  const dir = dirOf(path)
  const last = dir.split('/').pop() || vaultLabel()
  if (/ 笔记\.md$/.test(path)) {
    const pdf = baseName(path).replace(/ 笔记\.md$/, '.pdf')
    return `${last} › ${pdf}`
  }
  if (/\.html?$/i.test(path) && item.group === 'viz') {
    const note = files.find((x) => / 笔记\.md$/.test(x.path))
    if (note) return `${last} › ${baseName(note.path).replace(/ 笔记\.md$/, '.pdf')} › 笔记`
  }
  return dir || vaultLabel()
}

/** 还没收下的几条在梦游分支上新建、挪去改名的文件 → 那条最后一次提交（链接指着它们时开分支上那份） */
function branchFiles(report: DreamReport | null): BranchFiles {
  const out = new Map<string, string>()
  for (const it of report?.items ?? []) {
    if (it.state !== 'pending' || !it.commit) continue
    const rev = it.redoCommits?.at(-1) ?? it.commit
    for (const p of [...it.files, ...(it.move ? [it.move.to] : [])]) out.set(p, rev)
  }
  return out
}
const dreamBranch = () => branchFiles(dreamNow().report)

/** 对照里梦游自己加的：链接、双链、图和文档里一样能点（cite.tsx，指着梦游分支上新建的开分支上那份）；vh：画梦游分支上的可视化 */
function cmpExt(path: string, vh: VizHost | null): Extension[] {
  return [citeClicks(path, dreamBranch), peekBranch.of(dreamBranch), ...(vh ? [vizHost.of(vh)] : [])]
}

/** 可能重复那两篇的编辑器：只读，用编辑器现成的实时预览画（标题是标题、图是图）；链接、双链能点 */
function docExt(path: string): Extension[] {
  return [
    ...cmpExt(path, null),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.lineWrapping,
    // 和打开这篇时同一套画法（docLook，含认 Markdown 的 mdLang）；对照多画属性表，看得出两篇属性哪里不一样
    docLook({ path: () => path, notice: () => {} }),
    noteIndexFeed,
    showPropsTable.of(true),
  ]
}

const vaultSrc = (p: string) => 'cn-file://vault/' + p.split('/').map(encodeURIComponent).join('/')
const revSrc = (rev: string, p: string) => `cn-file://rev/${rev}/` + p.split('/').map(encodeURIComponent).join('/')

/** 收下后那一版里的可视化：还没收下的在梦游分支上（按那次提交读），放大开梦游分支上那份 */
function afterHost(res: DiffResult, item: DreamItem | null, hist: boolean): VizHost {
  const pending = !hist && item?.state === 'pending'
  return {
    src: (p) => (res.rev && (pending || hist) ? revSrc(res.rev, p) : vaultSrc(p)),
    pending,
    open: (p) => window.dispatchEvent(new CustomEvent('cn:dream-open-viz', { detail: { path: p, pending } })),
  }
}

/** 新建的文件：左边「main 上还没有这个文件」 */
function Void(props: { path: string; item: DreamItem | null }) {
  const dir = dirOf(props.path)
  const where = dir.split('/').pop() || vaultLabel()
  const viz = props.item?.group === 'viz' && /\.html?$/i.test(props.path)
  return (
    <div className="dt-void" data-testid="dream-void">
      <Codicon name="new-file" size={28} />
      <span>main 上还没有这个文件</span>
      <span>{`收下后它在「${where}」里${viz ? '，挂在笔记下面' : ''}`}</span>
    </div>
  )
}

function colsOf(res: DiffResult, hist: boolean): [string, string] {
  return [res.left || (hist ? '改之前' : '现在的 · main'), res.right || '收下后']
}

/** 可视化（HTML）：改前、收下后各画一格（新建的左边「main 上还没有这个文件」） */
function HtmlView(props: { f: DiffEntry; res: DiffResult; layout: Layout; item: DreamItem | null }) {
  const { f, res, layout } = props
  const vh = afterHost(res, props.item, false)
  const fitted = (src: string, title: string, testid?: string) => <FitFrame src={src} title={title} testid={testid} />
  const cols = colsOf(res, false)
  const isNew = f.before === null
  return (
    <div className={'dv-diff dt-diff ' + (layout === 'split' ? 'dv-split' : 'dv-unified')}>
      <div className={'dv-cols dt-cols' + (layout === 'split' ? '' : ' one')} data-testid="dream-cols">
        {layout === 'split' ? (
          <>
            <span>{cols[0]}</span>
            <span>{cols[1]}</span>
          </>
        ) : (
          <span>{`${cols[0]} → ${cols[1]}${isNew ? ' · 新文件' : ''}`}</span>
        )}
      </div>
      <div className={'dt-rows' + (layout === 'split' ? '' : ' one')}>
        {layout === 'split' && (isNew ? <Void path={f.path} item={props.item} /> : <div className="dt-cell del">{fitted(vaultSrc(f.path), '改之前')}</div>)}
        <div className="dt-cell add">{fitted(vh.src(f.path), baseName(f.path), 'viz-frame')}</div>
      </div>
    </div>
  )
}

/** 对照格里的可视化：跟着那一页的高（140 到 640） */
function FitFrame(props: { src: string; title: string; testid?: string }) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => fitFrame(ref.current!, 140, 640), [])
  return <iframe ref={ref} className="dt-viz" title={props.title} sandbox="allow-scripts" src={fitSrc(props.src)} data-testid={props.testid} style={{ height: 200 }} />
}

/**
 * 只是提醒的两篇（可能重复、可以建的词条页）：两篇整篇并排，抬头写两篇名字，说同一件事的那几段淡底，不比字、不写改了几处。
 * 词条页那条：淡底的是两篇里提到那个词的段（没有一段提到时退回按字像不像找）
 */
function DupView(props: { files: DiffEntry[]; entry?: string; onOpenPath(path: string): void }) {
  const f = props.files[0]
  const aPath = f?.from ?? ''
  const bPath = f?.path ?? ''
  const ha = useRef<HTMLDivElement>(null)
  const hb = useRef<HTMLDivElement>(null)
  const marks = useMemo(() => (f && f.before !== null && f.after !== null ? marksOf(f.before, f.after, props.entry) : null), [f, props.entry])
  const same = !!marks && (marks.a.length > 0 || marks.b.length > 0)
  useEffect(() => {
    if (!f || f.before === null || f.after === null || !marks) return
    const { a, b } = marks
    const va = new EditorView({ parent: ha.current!, state: EditorState.create({ doc: f.before, extensions: [...docExt(aPath), markExt(a)] }) })
    const vb = new EditorView({ parent: hb.current!, state: EditorState.create({ doc: f.after, extensions: [...docExt(bPath), markExt(b)] }) })
    return () => {
      va.destroy()
      vb.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, marks])
  const head = (p: string) => (
    <span className="dt-duph">
      <Codicon name="file-text" size={14} />
      <b className="truncate">{titleOf(p)}</b>
      <span className="dir truncate">{dirOf(p) || vaultLabel()}</span>
      <button className="btn btn-ghost btn-xs" aria-label={`打开「${titleOf(p)}」`} data-tip={`打开「${titleOf(p)}」`} data-side="below" onClick={() => props.onOpenPath(p)}>
        <Codicon name="go-to-file" size={14} />
        打开
      </button>
    </span>
  )
  return (
    <div className="dv-diff dt-diff dv-split doc-look dt-dup">
      <div className="dv-cols dt-cols dup" data-testid="dream-cols">
        {head(aPath)}
        {head(bPath)}
      </div>
      {same && <p className="dt-same">{marks!.word && props.entry ? t('浅色底的几段都提到{name}。', { name: quoteName(props.entry) }) : '浅色底的几段两篇说的是同一件事。'}</p>}
      <div className="dt-rows">
        <div className="doc dt-cell" ref={ha} />
        <div className="doc dt-cell" ref={hb} />
      </div>
    </div>
  )
}

/**
 * 失效链接那条：这一篇整篇照文档的样子画，有失效链接的那几行铺淡底（同可能重复的淡底），上面一行说淡底是什么；
 * 只是提醒，不改文件。链接照样能点（点一下出预览，库里没有的写「库里没找到这一篇」）
 */
function BrokenView(props: { files: DiffEntry[]; links: { line: number }[]; onOpenPath(path: string, line?: number): void }) {
  const f = props.files[0]
  const path = f?.path ?? ''
  const host = useRef<HTMLDivElement>(null)
  const text = f?.after ?? f?.before ?? null
  useEffect(() => {
    if (text === null) return
    const lines = text.split('\n')
    let pos = 0
    const starts = lines.map((l) => ((pos += l.length + 1), pos - l.length - 1))
    const ranges = [...new Set(props.links.map((l) => l.line))].filter((n) => n >= 1 && n <= lines.length).map((n) => ({ from: starts[n - 1]!, to: starts[n - 1]! + lines[n - 1]!.length }))
    const view = new EditorView({ parent: host.current!, state: EditorState.create({ doc: text, extensions: [...docExt(path), markExt(ranges)] }) })
    // 滚到第一处
    const first = ranges[0]
    if (first) view.dispatch({ effects: EditorView.scrollIntoView(first.from, { y: 'center' }) })
    return () => view.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, path])
  return (
    <div className="dv-diff dt-diff dv-split doc-look dt-dup" data-testid="dream-broken">
      <div className="dv-cols dt-cols dup one" data-testid="dream-cols">
        <span className="dt-duph">
          <Codicon name="file-text" size={14} />
          <b className="truncate">{titleOf(path)}</b>
          <span className="dir truncate">{dirOf(path) || vaultLabel()}</span>
          <button className="btn btn-ghost btn-xs" aria-label={`打开「${titleOf(path)}」`} data-tip={`打开「${titleOf(path)}」`} data-side="below" onClick={() => props.onOpenPath(path, props.links[0]?.line)}>
            <Codicon name="go-to-file" size={14} />
            打开
          </button>
        </span>
      </div>
      <p className="dt-same">{t('浅色底：失效链接')}</p>
      <div className="dt-rows one">
        <div className="doc dt-cell" ref={host} />
      </div>
    </div>
  )
}

/** 「《动手学深度学习》」那样带书名号的词照原样写，别的加「」 */
const quoteName = (name: string) => (/^[《「]/.test(name) ? name : `「${name}」`)

/** 两篇里一个词出现在哪几段（一行算一段；比的时候不分大小写，书名号可有可无） */
function parasWith(text: string, name: string): { from: number; to: number }[] {
  const bare = name.replace(/^[《「](.*)[》」]$/, '$1').toLowerCase()
  const out: { from: number; to: number }[] = []
  let pos = 0
  for (const line of text.split('\n')) {
    if (bare && line.toLowerCase().includes(bare)) out.push({ from: pos, to: pos + line.length })
    pos += line.length + 1
  }
  return out
}

/** 淡底铺哪几段：词条页那条是提到那个词的段，别的（和词条页两篇都没提到时）是两篇说同一件事的段 */
function marksOf(a: string, b: string, entry?: string): { a: { from: number; to: number }[]; b: { from: number; to: number }[]; word: boolean } {
  if (entry) {
    const m = { a: parasWith(a, entry), b: parasWith(b, entry), word: true }
    if (m.a.length || m.b.length) return m
  }
  return { ...sameParas(a, b), word: false }
}

/** 两篇里说同一件事的段落：按字的两两相邻（二元组）比，像的一半以上算 */
function sameParas(a: string, b: string): { a: { from: number; to: number }[]; b: { from: number; to: number }[] } {
  const paras = (t: string) => {
    const out: { from: number; to: number; g: Set<string> }[] = []
    let pos = 0
    for (const line of t.split('\n')) {
      const s = line.replace(/^#+\s*|\s+/g, '')
      if (s.length >= 12 && !/^---$|^[a-z]+:/i.test(line)) {
        const g = new Set<string>()
        for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2))
        out.push({ from: pos, to: pos + line.length, g })
      }
      pos += line.length + 1
    }
    return out
  }
  const pa = paras(a)
  const pb = paras(b)
  const dice = (x: Set<string>, y: Set<string>) => {
    let n = 0
    for (const k of x) if (y.has(k)) n++
    return (2 * n) / (x.size + y.size)
  }
  const ra: { from: number; to: number }[] = []
  const rb = new Map<number, { from: number; to: number }>()
  for (const x of pa) {
    let best = -1
    let score = 0
    pb.forEach((y, k) => {
      const d = dice(x.g, y.g)
      if (d > score) ((score = d), (best = k))
    })
    if (best >= 0 && score >= 0.45) {
      ra.push({ from: x.from, to: x.to })
      rb.set(best, { from: pb[best]!.from, to: pb[best]!.to })
    }
  }
  return { a: ra, b: [...rb.values()] }
}
