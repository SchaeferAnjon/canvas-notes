/**
 * 「属性」弹层里这篇的附件（四件事第 2 条，小样 2a、2b）：属性下面一组「附件 40 张 · 86.4 MB」，最多列 5 张（缩略图、名字、在文中哪一节、大小），
 * 多了一行「全部 40 张 ›」，点开同一个弹层换成 4 列缩略图网格：搜名字、按文中先后 / 按大小 / 文中没用到。
 * 单击一张（一行）跳到文中用它的那一处（2026-11-23 用户「属性里点这张图 我希望能跳到文档里对应的位置」，attach-jump.ts）：
 * 用了几处一处一处跳，到最后一处再点回第一处；双击放大看图（用户「单击跳到位置 双击放大打开 这才对吧」）；文中没用到的单击也是看大图。
 * 右键在访达中显示、拷贝、删除（别的笔记没在用、文中也没用到的才能删）。
 */
import { videoMode } from './media/video-player'
import { Codicon } from '@cn/design'
import { imageRefs, isVideoPath } from '@cn/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type AttachItem, type NoteAttachments, sizeText } from '../shared/attach'
import { copy, menuAt } from './ctx/menu'
import './props-attach.css'
import { useT } from './i18n'
import { handKeys, holdKeys, holdingKeys } from './focus-hold'
import { t as tNow } from '../shared/i18n'

const LIST = 5
const imgUrl = (p: string) => 'cn-file://vault/' + p.split('/').map(encodeURIComponent).join('/')
const nameOf = (p: string) => p.split('/').pop()!

/** 附件的缩略图：图就是图；本地视频（task-va5o6）是它的第一帧（不放、不出声） */
function Thumb(props: { path: string }) {
  return isVideoPath(props.path) ? <video src={imgUrl(props.path)} preload="metadata" muted playsInline /> : <img src={imgUrl(props.path)} alt="" />
}

/** 读这篇的附件；文中的图变了（加了、删了一张）再读一次 */
export function useAttachments(path: string, text: string): [NoteAttachments | null, () => void] {
  const [a, setA] = useState<NoteAttachments | null>(null)
  const [seq, setSeq] = useState(0)
  const key = useMemo(() => (text.match(/!\[[^\]\n]*\]\([^)\n]+\)/g) ?? []).join('\n'), [text])
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => void window.cnAttach.of(path, false).then((x) => alive && setA(x), () => alive && setA(null)), seq ? 0 : 120)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [path, key, seq])
  return [a, () => setSeq((s) => s + 1)]
}

function itemMenu(e: React.MouseEvent, i: AttachItem, reload: () => void) {
  void menuAt(e, [
    { label: tNow('在访达中显示'), run: () => window.cnMenu.reveal(i.path) },
    { copyImageAt: { x: e.clientX, y: e.clientY } },
    { label: tNow('拷贝路径'), run: () => copy(i.path) },
    '-',
    {
      label: tNow('移到废纸篓'),
      // 文中用到的删了链接就断了：只有没用到的能在这里删
      enabled: i.offset === null,
      run: async () => {
        await window.cn.trashFiles([i.path])
        reload()
      },
    },
  ])
}

/** 一张图在文中用到的每一处（照现在编辑器里的字算，没存的也算）；![[图.png]] 这种只认主进程找到的那一处 */
function placesOf(text: string, note: string, i: AttachItem): number[] {
  const at = imageRefs(text, note, true)
    .filter((r) => r.path === i.path)
    .map((r) => r.offset)
  return at.length ? at : i.offset === null ? [] : [i.offset]
}

/**
 * 单击一张：用到的跳到下一处（第一次点是第一处），没用到的看大图。
 * 双击：第一下照单击先跳（不等双击的延迟），第二下（detail 2）放大看图
 */
export function useAttachOpen(note: string, text: string, onJump: (offset: number) => void) {
  const next = useRef(new Map<string, number>())
  const [big, setBig] = useState<AttachItem | null>(null)
  const [at, setAt] = useState<{ path: string; k: number; n: number } | null>(null)
  const open = (e: React.MouseEvent, i: AttachItem) => {
    if (e.detail === 2) return setBig(i)
    if (e.detail > 2) return
    const places = placesOf(text, note, i)
    if (!places.length) return setBig(i)
    const k = (next.current.get(i.path) ?? 0) % places.length
    next.current.set(i.path, k + 1)
    setAt({ path: i.path, k, n: places.length })
    onJump(places[k]!)
  }
  /** 这张用了几处（网格角上写「2处」，跳过以后写「1/2」） */
  const count = (i: AttachItem) => {
    const n = placesOf(text, note, i).length
    if (n < 2) return null
    return at?.path === i.path && at.n === n ? `${at.k + 1}/${n}` : tNow('{n} 处', { n, ctx: '附件用了几处' })
  }
  const viewer = big && <BigImage item={big} onClose={() => setBig(null)} />
  return { open, count, viewer }
}

/** 看大图里的一张：库里的图（path、bytes）；文档里点的图、视频另给 src（外面的网址、Obsidian 写法的图），bytes 不知道时不写大小 */
export type BigItem = { path: string; bytes?: number; where?: string | null; src?: string; video?: boolean }

/**
 * 放大看图（双击、文中没用到的单击；文件树里双击一张图；文档里点一张图、一个视频）：盖住窗口，点空白、按 Esc 收起（连点时后几下落在它上面不算）。
 * sub 换掉最后那段「在哪一节」；nav：同一篇里有几张，← → 切换（文档里点图，2026-11-26 用户「不能点击之后放大显示，而是只能在访达中打开」）
 */
export function BigImage(props: { item: BigItem; sub?: string; nav?: { go(d: -1 | 1): void }; onClose(): void; restore?(): void }) {
  const t = useT()
  const src = props.item.src ?? imgUrl(props.item.path)
  const [fit, setFit] = useState<{ src: string; width: number; height: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // 开着时键盘焦点在它身上（2026-11-27 用户定：大图开着时键盘只认 ← → 和 Esc，别的键都不进文档）：
  // 以前焦点还留在下面的文档里，打字打进文档、选中图按退格把图删掉、⌘V 贴进去。关掉时焦点还给原来那处，光标还在原地
  // 页面上的选区也拿掉：它还在文档里时，输入法打的字、不经按键进来的字照样落进文档（编辑器自己记着光标，焦点还回去时放回原处）；
  // 再挡一道：开着时任何要改可编辑区的输入（打字、退格、撤销、粘贴）都不让进
  // 关掉时焦点还回去（restore：文档里点开的，光标放回点开时的那处）；Esc、点一下关掉后马上打的字先接着，还回去以后补进去（focus-hold.ts，task-652ph）
  const restore = useRef(props.restore)
  restore.current = props.restore
  useEffect(() => {
    const was = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.getSelection()?.removeAllRanges()
    box.current?.focus({ preventScroll: true })
    const block = (e: Event) => (e.preventDefault(), e.stopPropagation())
    window.addEventListener('beforeinput', block, true)
    window.addEventListener('paste', block, true)
    return () => {
      window.removeEventListener('beforeinput', block, true)
      window.removeEventListener('paste', block, true)
      const now = document.activeElement
      const back = restore.current ?? (() => was?.focus({ preventScroll: true }))
      if (holdingKeys()) handKeys(back)
      else if (was?.isConnected && (!now || now === document.body || box.current?.contains(now) || !now.isConnected)) back()
    }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // ⌘、⌃ 的组合是菜单和软件的快捷键（⌘W 关标签、⌘Q 退出）：照常；焦点不在文档里，⌘Z、⌘V 也到不了文档
      if (e.metaKey || e.ctrlKey) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return (holdKeys(), props.onClose())
      const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (d && props.nav) props.nav.go(d)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [props])
  // 刚好放下：按图的长宽比撑到窗口 92% 宽、82% 高里最大（小截图也放大，同 ParaRead 的看大图）；视频按它自己的长宽比
  const place = (w: number, h: number) => {
    const k = Math.min((window.innerWidth * 0.92) / w, (window.innerHeight * 0.82) / h)
    setFit({ src, width: Math.round(w * k), height: Math.round(h * k) })
  }
  const style = fit?.src === src ? { width: fit.width, height: fit.height } : { visibility: 'hidden' as const }
  const name = nameOf(props.item.path)
  return createPortal(
    <div ref={box} className="pa-big" role="dialog" aria-modal="true" tabIndex={-1} aria-label={t('查看大图')} onClick={(e) => e.detail < 2 && (holdKeys(), props.onClose())}>
      {(props.item.video ?? isVideoPath(props.item.path)) ? (
        <video
          key={src}
          src={src}
          controls
          autoPlay
          style={style}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget
            place(v.videoWidth, v.videoHeight)
            // 当动图放的（没声音、≤ 60 秒，media/video-player.ts）：静音循环，同文档里
            if (videoMode(v) === 'loop') (v.muted = true), (v.loop = true)
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <img key={src} src={src} alt={name} style={style} onLoad={(e) => place(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onClick={(e) => e.stopPropagation()} />
      )}
      <p>
        {[name, props.item.bytes === undefined ? null : sizeText(props.item.bytes), props.sub ?? props.item.where ?? t('文中没用到')].filter(Boolean).join(' · ')}
      </p>
    </div>,
    document.body,
  )
}

/** 文档里点了一张图、一个视频（md-widgets.ts 发 cn:big-view，带这一篇里画出来的全部图和视频、点的是第几个）：看大图，← → 切同一篇里的 */
export const BIG_VIEW_EVENT = 'cn:big-view'
export type BigView = { items: BigItem[]; at: number; from?: Element; back?(): void }
export function DocBigView() {
  const t = useT()
  const [v, setV] = useState<BigView | null>(null)
  useEffect(() => {
    const on = (e: Event) => setV((e as CustomEvent<BigView>).detail)
    window.addEventListener(BIG_VIEW_EVENT, on)
    return () => window.removeEventListener(BIG_VIEW_EVENT, on)
  }, [])
  // 它是从哪篇文档点开的：那一篇的标签关了（⌘W）、换走了，大图跟着关
  const from = v?.from
  useEffect(() => {
    if (!from) return
    const gone = () => !from.isConnected || !!from.closest('[hidden]')
    const mo = new MutationObserver(() => gone() && setV(null))
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] })
    return () => mo.disconnect()
  }, [from])
  if (!v) return null
  const n = v.items.length
  const go = (d: -1 | 1) => setV({ ...v, at: (v.at + d + n) % n })
  return (
    <BigImage
      item={v.items[v.at]!}
      // 「第2张，共3张」（中文和数字之间不手打空格，同「第{i}处，共{n}处」）；有视频时数「个」
      sub={n < 2 ? '' : v.items.some((i) => i.video) ? t('第 {i} 个，共 {n} 个', { i: v.at + 1, n }) : t('第 {i} 张，共 {n} 张', { i: v.at + 1, n })}
      nav={n > 1 ? { go } : undefined}
      onClose={() => setV(null)}
      // 光标放回点开时的那处（编辑器自己放焦点，页面上的选区跟着它的光标，不再读回差几个字的那处）
      restore={v.back}
    />
  )
}

/** 属性下面那一组：最多 5 行 */
export function AttachList(props: { a: NoteAttachments; onAll(): void; onReveal(): void; reload(): void; open: ReturnType<typeof useAttachOpen> }) {
  const { a } = props
  const t = useT()
  if (!a.items.length) return null
  const unused = a.items.filter((i) => i.offset === null).length
  return (
    <section className="pa-sec" aria-label={t('附件')}>
      <div className="pa-hd">
        <b>{t('附件')}</b>
        <span className="num">
          {t('{n} 张 · {size}', { n: a.items.length, size: sizeText(a.bytes) })}
        </span>
        <span className="sp" />
        <button className="pa-ib" aria-label={t('在访达中打开附件文件夹')} data-tip={t('在访达中打开附件文件夹')} data-side="below" onClick={props.onReveal}>
          <Codicon name="folder-opened" size={16} />
        </button>
      </div>
      {a.items.slice(0, LIST).map((i) => (
        <button key={i.path} className="pa-row" title={i.path} onClick={(e) => props.open.open(e, i)} onContextMenu={(e) => itemMenu(e, i, props.reload)}>
          <Thumb path={i.path} />
          <span className="tx">
            <span className="n truncate">{nameOf(i.path)}</span>
            <span className="w truncate">{i.where ?? t('文中没用到')}</span>
          </span>
          <span className="sz num">{sizeText(i.bytes)}</span>
          <span className="rv">
            <Codicon name={i.offset === null ? 'zoom-in' : 'go-to-file'} size={14} />
            {i.offset === null ? t('查看大图') : t('跳到文中')}
          </span>
        </button>
      ))}
      {a.items.length > LIST && (
        <div className="pa-more">
          <button onClick={props.onAll}>
            {t('全部 {n} 张', { n: a.items.length })}
            <Codicon name="chevron-right" size={12} />
          </button>
          <span>
            {unused ? t('还有 {n} 张 · {unused} 张文中没用到', { n: a.items.length - LIST, unused }) : t('还有 {n} 张', { n: a.items.length - LIST })}
          </span>
        </div>
      )}
    </section>
  )
}

type Order = 'text' | 'size' | 'unused'

/** 「全部 N 张」：同一个弹层换成 4 列缩略图网格 */
export function AttachGrid(props: { a: NoteAttachments; onBack(): void; onReveal(): void; reload(): void; open: ReturnType<typeof useAttachOpen> }) {
  const { a } = props
  const t = useT()
  const [q, setQ] = useState('')
  const [order, setOrder] = useState<Order>('text')
  const unused = a.items.filter((i) => i.offset === null)
  const list = useMemo(() => {
    const w = q.trim().toLowerCase()
    let l = a.items.filter((i) => !w || nameOf(i.path).toLowerCase().includes(w))
    if (order === 'size') l = [...l].sort((x, y) => y.bytes - x.bytes)
    if (order === 'unused') l = l.filter((i) => i.offset === null)
    return l
  }, [a, q, order])
  return (
    <div className="pa-grid-pop">
      <div className="pa-hd">
        <button className="pa-ib" aria-label={t('回到属性')} onClick={props.onBack}>
          <Codicon name="arrow-left" size={16} />
        </button>
        <b>{t('附件')}</b>
        <span className="num">
          {t('{n} 张 · {size}', { n: a.items.length, size: sizeText(a.bytes) })}
        </span>
        <span className="sp" />
        <button className="pa-ib" aria-label={t('在访达中打开附件文件夹')} onClick={props.onReveal}>
          <Codicon name="folder-opened" size={16} />
        </button>
      </div>
      <label className="pa-find">
        <Codicon name="search" size={14} />
        <input aria-label={t('搜索名称')} placeholder={t('搜索名称')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </label>
      <div className="pa-tg" role="tablist" aria-label={t('排列方式')}>
        {(
          [
            ['text', t('按文中先后')],
            ['size', t('按大小')],
            ['unused', t('文中没用到 {n}', { n: unused.length })],
          ] as const
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={order === k} className={order === k ? 'on' : ''} onClick={() => setOrder(k)}>
            {k === 'unused' && <Codicon name="warning" size={12} />}
            {label}
          </button>
        ))}
      </div>
      <div className="pa-grid" role="list" aria-label={t('全部附件')}>
        {list.map((i) => (
          <button
            key={i.path}
            role="listitem"
            className={'pa-cell' + (i.offset === null ? ' unused' : '')}
            title={`${i.path} · ${sizeText(i.bytes)}`}
            onClick={(e) => props.open.open(e, i)}
            onContextMenu={(e) => itemMenu(e, i, props.reload)}
          >
            <span className="pa-th">
              <Thumb path={i.path} />
              {props.open.count(i) && <span className="uses num">{props.open.count(i)}</span>}
            </span>
            <span className="n truncate">{i.offset === null ? t('没用到 · {name}', { name: nameOf(i.path) }) : nameOf(i.path)}</span>
          </button>
        ))}
        {!list.length && <p className="pa-none">{q ? t('没有名字里带「{q}」的', { q }) : t('没有文中没用到的图')}</p>}
      </div>
      <p className="pa-foot">{t('单击跳到文中那一处 · 双击放大 · 右键更多')}</p>
    </div>
  )
}
