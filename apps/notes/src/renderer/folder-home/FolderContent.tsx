/**
 * 文件夹首页下半截「里面有什么」（2026-11-17 左栏重组，小样 1 的 6–10）：每个文件夹点开都有。
 * 一排类型筛选 + 篇数 + 排序（按钮带菜单）；子文件夹是卡片（名字、篇数、修改时间、里面前几篇），
 * 白板是缩略图（卡片的真实摆法），PDF 是封面（课件封面缓存那一份）和读到第几页，笔记每篇一行预览，多了「再显示 N 篇」。
 * 只列这一层；量大时每块先列一些（别把上万条全铺开）。
 */
import { when } from '../../shared/when'
import { withKeys } from '../keys'
import { Codicon } from '@cn/design'
import { useMemo, useState } from 'react'
import type { NoteFile, ThumbRect } from '../../shared/api'
import { buildTree, fileName, folderProgress, subtree, TREE_SORTS, type TreeNode, type TreeSort } from '../../shared/files'
import { folderMenu, onFileMenu } from '../ctx/file-menu'
import { menuAt, showMenu } from '../ctx/menu'
import { FolderGlyph } from '../files/look'
import { useRestored, useVaultFiles } from '../files/store'
import { fileType, noteType, TypeChips, type TypeFilter } from '../files/type-filter'
import { fileIcon } from '../Palette'
import { useCover } from './slide-covers'
import { itemDrag } from './drag-item'
import './folder-content.css'
import { useT } from '../i18n'
import { t as tNow } from '../../shared/i18n'
import { isChildOf } from '../../shared/categories'

/** 每块先列几个 */
const FIRST = { folders: 6, boards: 4, pdfs: 4, notes: 4 }
const MORE = 50

const stem = (name: string) => name.replace(/\.(md|pdf|html?)$/i, '')

/**
 * movable：笔记、白板、PDF 能拖到左栏文件夹、别的文件夹首页标签上，右键有「移到…」（task-r00en，和上面卡里的一样；梦游预览时不能）
 */
export function FolderContent(props: { folder: string; notes: NoteFile[]; onOpen(path: string): void; onOpenFolder(folder: string): void; movable: boolean; onMoveTo(path: string, anchor: HTMLElement): void }) {
  const t = useT()
  const item = (path: string) =>
    props.movable
      ? {
          ...itemDrag(path),
          onContextMenu(e: React.MouseEvent<HTMLElement>) {
            const el = e.currentTarget
            onFileMenu(e, path, { home: { moveTo: () => props.onMoveTo(path, el) } })
          },
        }
      : { onContextMenu: (e: React.MouseEvent<HTMLElement>) => onFileMenu(e, path) }
  const { files } = useVaultFiles()
  const restored = useRestored()
  const [type, setType] = useState<TypeFilter>('all')
  const [sort, setSort] = useState<TreeSort>('mtime-desc')
  const [more, setMore] = useState<Record<string, number>>({})
  const byPath = useMemo(() => new Map(props.notes.map((n) => [n.path, n])), [props.notes])
  const noteTypes = useMemo(() => new Map(props.notes.flatMap((n) => (noteType(n) === 'doc' ? [] : [[n.path, noteType(n)] as const]))), [props.notes])
  const { here, total } = useMemo(() => {
    const keep = type === 'all' ? undefined : (f: Parameters<typeof fileType>[0]) => fileType(f, noteTypes) === type
    // 附件/ 里的图和文件不在「里面有什么」里列（打开「附件」那个文件夹也只看子文件夹）
    const all = buildTree(files.filter((f) => f.kind !== 'img' && f.kind !== 'att'), { sort, keep })
    const here = subtree(all, props.folder)
    return { here, total: here.reduce((s, n) => s + n.count, 0) }
  }, [files, sort, type, noteTypes, props.folder])
  const now = Date.now()
  const dirs = here.filter((n) => n.kind === 'dir')
  const boards = here.filter((n) => n.kind === 'md' && byPath.get(n.path)?.board)
  const pdfs = here.filter((n) => n.kind === 'pdf')
  const docs = here.filter((n) => (n.kind === 'md' && !byPath.get(n.path)?.board) || n.kind === 'html')
  const limit = (k: keyof typeof FIRST) => more[k] ?? FIRST[k]
  // 「再显示N个」「还有N个」：每块自己的量词，各是一整句
  const showMore = (k: keyof typeof FIRST, n: number) => (k === 'folders' ? t('再显示 {n} 个', { n }) : k === 'boards' ? t('再显示 {n} 块', { n }) : k === 'pdfs' ? t('再显示 {n} 份', { n }) : t('再显示 {n} 篇', { n }))
  const left = (k: keyof typeof FIRST, n: number) => (k === 'folders' ? t('还有 {n} 个', { n }) : k === 'boards' ? t('还有 {n} 块', { n }) : k === 'pdfs' ? t('还有 {n} 份', { n }) : t('还有 {n} 篇', { n }))
  const moreBtn = (k: keyof typeof FIRST, list: unknown[]) =>
    list.length > limit(k) && (
      <button className="fc-more" onClick={() => setMore((m) => ({ ...m, [k]: limit(k) + MORE }))}>
        <Codicon name="chevron-down" size={12} />
        <span className="num">{showMore(k, Math.min(MORE, list.length - limit(k)))}</span>
        {list.length - limit(k) > MORE && <span className="c num">{left(k, list.length - limit(k))}</span>}
      </button>
    )
  const sortNow = TREE_SORTS.find((s) => s.id === sort)!
  const empty = !here.length

  return (
    <div className="fcontent" data-testid="folder-content">
      <div className="fc-bar">
        <TypeChips value={type} onChange={setType} />
        <span className="sp" />
        <span className="fc-n num">{t('{n} 篇', { n: total })}</span>
        <button
          className="fc-sort"
          aria-label={t('排序')}
          data-tip={`${t(sortNow.label)} · ${t(sortNow.hint)}`}
          data-side="below"
          onClick={() => void showMenu(TREE_SORTS.map((s) => ({ label: t('{label}（{hint}）', { label: t(s.label), hint: t(s.hint) }), checked: s.id === sort, run: () => setSort(s.id) })))}
        >
          <Codicon name="sort-precedence" size={14} />
          {t(sortNow.label)}
          <Codicon name="chevron-down" size={12} />
        </button>
      </div>
      {empty && <p className="fc-none">{type === 'all' ? withKeys(t('这个文件夹还是空的。右键左栏里的它，或者按 {k:new-note} 新建一篇。')) : t('这里没有这一类的文件')}</p>}

      {dirs.length > 0 && (
        <section className="fc-sec" aria-label={t('文件夹')}>
          <div className="fc-g">
            <span className="num">{t('文件夹 {n}', { n: dirs.length })}</span>
            <span className="ln" />
          </div>
          <div className="fc-fgrid">
            {dirs.slice(0, limit('folders')).map((d) => {
              // 历史里刚放回、之后里面没再改过：后面写「刚放回」，放回的那 2 秒亮一圈（CN-108 小样）
              const back = restoredAt(restored, d.path)
              const just = back !== undefined && (d.time ?? 0) <= back + 3000
              return (
                <button key={d.path} className={'fc-fcard' + (just && now - back! < 2000 ? ' flash' : '')} onClick={() => props.onOpenFolder(d.path)} onContextMenu={(e) => void menuAt(e, folderMenu(d.path))}>
                  <FolderGlyph folder={d.path} size={18} />
                  <span className="fx">
                    <span className="fn">
                      <span className="truncate">{d.name}</span>
                      {/* 课程下面每门课写问完几讲（和「在上的课」一样），别的写篇数（方案 v2 小样，不带日期）；刚从历史放回的后面写「刚放回」 */}
                      <span className="fm num">{just ? t('{meta} · 刚恢复', { meta: courseProgress(d) ?? t('{n} 篇', { n: d.count }) }) : (courseProgress(d) ?? t('{n} 篇', { n: d.count }))}</span>
                    </span>
                    <span className="fp">{firstNames(d)}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {moreBtn('folders', dirs)}
        </section>
      )}

      {(boards.length > 0 || pdfs.length > 0) && (
        <div className={'fc-vis' + (boards.length && pdfs.length ? ' two' : '')}>
          {boards.length > 0 && (
            <section className="fc-sec" aria-label={t('白板')}>
              <div className="fc-g">
                <span className="num">{t('白板 {n}', { n: boards.length })}</span>
                <span className="ln" />
              </div>
              <div className="fc-tgrid">
                {boards.slice(0, limit('boards')).map((b) => {
                  const n = byPath.get(b.path)!
                  return (
                    <button key={b.path} className="fc-tcard" onClick={() => props.onOpen(b.path)} {...item(b.path)}>
                      <BoardThumb rects={n.board!.thumb} color={n.board!.color} />
                      <span className="tn">
                        <span className="truncate">{stem(b.name)}</span>
                        <span className="fm num">
                          {n.board!.nodes !== undefined ? t('{n} 个节点', { n: n.board!.nodes }) : t('{n} 张卡片', { n: n.board!.cards })} · {when(n.mtimeMs, { now })}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
              {moreBtn('boards', boards)}
            </section>
          )}
          {pdfs.length > 0 && (
            <section className="fc-sec" aria-label="PDF">
              <div className="fc-g">
                <span className="num">{`PDF ${pdfs.length}`}</span>
                <span className="ln" />
              </div>
              <div className="fc-tgrid">
                {pdfs.slice(0, limit('pdfs')).map((p) => (
                  <PdfCard key={p.path} node={p} onOpen={() => props.onOpen(p.path)} item={item(p.path)} />
                ))}
              </div>
              {moreBtn('pdfs', pdfs)}
            </section>
          )}
        </div>
      )}

      {docs.length > 0 && (
        <section className="fc-sec" aria-label={t('笔记')}>
          <div className="fc-g">
            <span className="num">{t('笔记 {n}', { n: docs.length })}</span>
            <span className="ln" />
          </div>
          {docs.slice(0, limit('notes')).map((d) => {
            const n = byPath.get(d.path)
            return (
              <button key={d.path} className="fc-row" onClick={() => props.onOpen(d.path)} {...item(d.path)} title={d.path}>
                <span className="ic">
                  <Codicon name={fileIcon(d.path, false, !!n?.digest)} />
                </span>
                <span className="ti">{stem(d.name)}</span>
                <span className="rt num">{when(d.entry?.mtimeMs ?? 0, { now })}</span>
                <span className="pv">{n?.excerpt || (d.kind === 'html' ? t('做好的可视化') : t('空的'))}</span>
              </button>
            )
          })}
          {moreBtn('notes', docs)}
        </section>
      )}
    </div>
  )
}

/** 这个文件夹里最近一次放回的时间（没放回过是 undefined） */
function restoredAt(restored: ReadonlyMap<string, number>, folder: string): number | undefined {
  let at: number | undefined
  for (const [p, t] of restored) if (p.startsWith(folder + '/') && (at === undefined || t > at)) at = t
  return at
}

/** 子文件夹卡片第二行：里面前几篇的名字 */
function firstNames(d: TreeNode): string {
  const names = d.children.filter((c) => c.kind !== 'dir').map((c) => stem(c.name))
  if (!names.length) return d.children.length ? d.children.map((c) => c.name).slice(0, 3).join(' · ') : tNow('空的')
  return names.slice(0, 3).join(' · ') + (names.length > 3 ? ' · …' : '')
}

/** 白板缩略图：卡片、列按真实位置缩小摆在点阵底上 */
function BoardThumb(props: { rects: ThumbRect[]; color: string }) {
  const W = 260
  const H = 132
  const rects = props.rects.slice(0, 40)
  if (!rects.length)
    return (
      <span className="bth empty">
        <i className="sw" style={{ background: props.color }} />
      </span>
    )
  const minX = Math.min(...rects.map((r) => r.x))
  const minY = Math.min(...rects.map((r) => r.y))
  const maxX = Math.max(...rects.map((r) => r.x + r.w))
  const maxY = Math.max(...rects.map((r) => r.y + r.h))
  const scale = Math.min((W - 24) / (maxX - minX || 1), (H - 20) / (maxY - minY || 1), 0.4)
  return (
    <span className="bth" aria-hidden>
      {rects.map((r, i) => (
        <i key={i} className={r.k} style={{ left: 12 + (r.x - minX) * scale, top: 10 + (r.y - minY) * scale, width: Math.max(10, r.w * scale), height: Math.max(8, r.h * scale) }}>
          <s />
          <s style={{ width: '60%' }} />
        </i>
      ))}
    </span>
  )
}

function PdfCard(props: { node: TreeNode; onOpen(): void; item: React.ButtonHTMLAttributes<HTMLButtonElement> }) {
  const t = useT()
  const e = props.node.entry!
  const url = useCover(e.path, e.mtimeMs)
  const p = e.progress
  return (
    <button className="fc-tcard" onClick={props.onOpen} {...props.item}>
      <span className="pth">{url && url !== 'failed' ? <img src={url} alt="" draggable={false} /> : <Codicon name="file-pdf" size={28} />}</span>
      <span className="tn">
        <span className="truncate">{stem(fileName(e.path))}</span>
        <span className="fm num">{p ? (p.asked ? t('{pages} 页 · 读到{at}', { pages: p.pages, at: p.asked }) : t('{pages} 页 · 未开始', { pages: p.pages })) : t('未开始')}</span>
      </span>
    </button>
  )
}

/** 课程下面的一门课（有课件时）：「1/5讲」 */
function courseProgress(d: TreeNode): string | null {
  if (!isChildOf(d.path, '课程')) return null
  const p = folderProgress(d)
  return p ? tNow('{done}/{total} 讲', { done: p.done, total: p.total }) : null
}
