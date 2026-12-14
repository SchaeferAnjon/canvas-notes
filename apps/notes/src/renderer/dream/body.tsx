/**
 * 梦游报告中间一次看一条（task-k0v8u，demo proto.html#dir=b 的 headHtml、bodyHtml）：条目头和各组的正文。
 * 头：「组符号 组名 · 3/11 ⌃ ⌄」、标题；右边丢掉（无边框 ×）和收下（各组叫法见 dream-rows.ts actNames），下面「⌘↵ 收下　⌘⌫ 丢掉」（提醒类不写）；
 * 处理完换成「✓ 已收下 · 提交号　撤回」。
 * 正文：双链 / 待定（「小论文计划 · 第 3 行」、− 改前 + 改后、「完整差异」折起来、→ 链到哪一句、AI 一句）；冲突（每句一行时间和位置、「编辑」原地改）；
 * 归类（原句、移动到去处胶囊和新名字胶囊）；重复（两栏并排）；词条（预览）；周记（新建的一页）。demo 没画的几组（可视化、附件、别名、失效链接、复查）在 DreamTab 里照对比画。
 * 字段回退：own / target / say 见 shared/dream-rows.ts；clash、dup、entry.sections、week 没有时各自在下面写了怎么退。
 * 出处号码一律 <a class="cite cite-n" data-href="路径#L行">（app.css 的样式，点法是 cite.tsx：点一下出预览浮窗、⌘点打开）
 */
import { Codicon } from '@cn/design'
import { ChangeBar, UndoButton } from '@cn/ai-chat/answer-bar'
import { Fragment, useRef, useState } from 'react'
import type { DreamItem, DreamLine, DreamReport } from '../../shared/api'
import type { DiffEntry, DiffResult } from '../../shared/diff'
import { actNames, doneSay, dupPair, groupName, isRemind, markParts, ownOf, rowTitle, sayOf, targetOf, whoOf } from '../../shared/dream-rows'
import { t } from '../../shared/i18n'
import { titleOf } from '../../shared/layout'
import { app } from '../ctx/actions'
import { AiIcon } from '../engine-logo'
import { MovePicker } from '../files/move-pick'
import { openTimeline } from '../growth/store'
import { composing } from '../ime'
import { vaultName as vaultLabel } from '../vault-name'
import { type Layout, TextDiff } from '../diff/DiffTab'
import type { Extension } from '@codemirror/state'
import { chunksOf } from './compare'
import { actOn, advanceFrom, openDream, setReport, stepDream, undoItem } from './nav'
import { errText } from './useDream'
import { expectDreamChange } from './own-change'
import { NoteDoc } from '../note-doc'
import { GroupSym, NO, OK, Sym } from './sym'

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const pad = (n: number) => String(n).padStart(2, '0')
/** 「11-24 12:06」（冲突每句上方那一行） */
const stamp = (ms?: number) => {
  if (!ms) return ''
  const d = new Date(ms)
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** 出处号码的地址：路径（空格这类照 Markdown 链接转写）+ #L行 */
const citeHref = (path: string, line?: number) => encodeURI(path) + (line ? `#L${line}` : '')

/** 出处号码（app.css a.cite.cite-n）：点一下出预览浮窗、⌘点打开（cite.tsx 整个窗口接住） */
export function Cite(props: { n: number; path: string; line?: number }) {
  return (
    <a className="cite cite-n" data-href={citeHref(props.path, props.line)} data-testid="dream-cite">
      {props.n}
    </a>
  )
}

/** AI 的一句：前面 sparkle 图标（不写「AI：」），句末可挂出处号码，右边淡字是谁写的 */
export function AiLine(props: { item: DreamItem; text?: string; cite?: React.ReactNode; /** 归类那条没写 by 时照这晚的账认模型 */ report?: DreamReport | null }) {
  const who = whoOf(props.item, props.report)
  return (
    <div className="dai" data-testid="dream-ai">
      <span>
        <Codicon name="sparkle" size={13} className="spk" />
        {props.text ?? sayOf(props.item)}
        {props.cite}
      </span>
      {who && <span className="who">{who}</span>}
    </div>
  )
}

/** 一行字里的链接记号（[[x|y]]、[[x]]、[字](路径)）去掉只留字，那几个字单独一段（下划线高亮） */
export function linkParts(text: string): { s: string; on: boolean }[] {
  const out: { s: string; on: boolean }[] = []
  const re = /!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\([^)]+\)/g
  let at = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > at) out.push({ s: text.slice(at, m.index), on: false })
    out.push({ s: m[2] ?? m[1] ?? m[3] ?? '', on: true })
    at = m.index! + m[0].length
  }
  if (at < text.length || !out.length) out.push({ s: text.slice(at), on: false })
  return out
}

/** 一行字里的链接记号去掉、只留字（重复两栏、周记回退时画正文） */
const plain = (s: string) => linkParts(s).map((p) => p.s).join('')

const parts = (ps: { s: string; on: boolean }[], tag: 'u' | 'mark' = 'u') => ps.map((p, i) => (p.on ? (tag === 'u' ? <u key={i}>{p.s}</u> : <mark key={i}>{p.s}</mark>) : <Fragment key={i}>{p.s}</Fragment>))

// ---------------------------------------------------------------- 条目头

export function ItemHead(props: { item: DreamItem; index: number; total: number; keys: { take: string | null; drop: string | null }; busy?: boolean; making?: boolean; onTake(): void; onDrop(): void }) {
  const { item } = props
  const [no, yes] = actNames(item)
  const entry = item.group === 'entry'
  return (
    <div className="dr-head" data-testid="dream-head">
      <div className="dr-hl">
        <div className="k" data-testid="dream-k">
          <GroupSym g={item.group} />
          <span>{`${groupName(item.group)} · ${props.index + 1}/${props.total}`}</span>
          <button className="iconbtn" aria-label={t('上一条')} data-tip={t('上一条 K')} data-side="below" disabled={props.index <= 0} onClick={() => stepDream(-1)}>
            <Codicon name="chevron-up" size={14} />
          </button>
          <button className="iconbtn" aria-label={t('下一条')} data-tip={t('下一条 J')} data-side="below" disabled={props.index >= props.total - 1} onClick={() => stepDream(1)}>
            <Codicon name="chevron-down" size={14} />
          </button>
        </div>
        <h1>{rowTitle(item)}</h1>
      </div>
      <div className="acts2">
        {item.state === 'pending' ? (
          <>
            {/* 收不收那一套（@cn/ai-chat 的 ChangeBar）：丢掉无边框在左、收下在右；词条「创建词条」实心（这一屏只有它一颗） */}
            <ChangeBar
              testId="dream-change-bar"
              solid={entry}
              {...(no ? { reject: { label: no, disabled: props.busy || props.making, onClick: props.onDrop } } : {})}
              accept={{
                label: props.making ? t('创建中…') : yes,
                icon: entry ? <Codicon name={props.making ? 'loading' : 'book'} size={14} className={props.making ? 'spin' : undefined} /> : undefined,
                disabled: props.busy || props.making,
                onClick: props.onTake,
              }}
            />
            {!isRemind(item) && (
              <div className="hint" data-testid="dream-hint">
                {[props.keys.take && `${props.keys.take} ${yes}`, props.keys.drop && no && `${props.keys.drop} ${no}`].filter(Boolean).join('　')}
              </div>
            )}
          </>
        ) : (
          <div className={'done' + (item.state === 'dropped' ? ' drop' : '')} data-testid="dream-state">
            {item.state === 'taken' ? <OK /> : <NO />}
            <span>{doneSay(item)}</span>
            {item.taken && <code className="num">{`· ${item.taken.slice(0, 7)}`}</code>}
            <UndoButton label={t('撤销')} onClick={() => void undoItem(item)} />
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 双链、待定（复查也是这一套）

/** 这个文件第一处改动：第几行（收下后那一版）、改前那一行（新加的一行是 null）、改后那一行 */
export function lineChange(f: DiffEntry | null): { line: number; old: string | null; now: string } | null {
  if (!f || f.kind !== 'md' || f.after === null) return null
  const before = f.before ?? ''
  const c = chunksOf(before, f.after)[0]
  if (!c) return null
  const firstOf = (s: string) => {
    const ls = s.split('\n')
    const i = ls.findIndex((l) => l.trim())
    return i < 0 ? null : { i, s: ls[i]! }
  }
  const neu = firstOf(f.after.slice(c.fromB, c.toB))
  const old = firstOf(before.slice(c.fromA, c.toA))
  if (!neu && !old) return null
  const line = f.after.slice(0, c.fromB).split('\n').length + (neu?.i ?? 0)
  return { line, old: old?.s ?? null, now: neu?.s ?? '' }
}

export function LinkBody(props: { item: DreamItem; f: DiffEntry | null; res: DiffResult | null; sides?: { a: Extension[]; b: Extension[] }; cols?: readonly [string, string]; layout: Layout; /** 并排 / 合一、上一处 / 下一处（点开以后在差异头上） */ tools?: React.ReactNode }) {
  const { item, f } = props
  const own = ownOf(item)
  const ch = lineChange(f)
  const tg = targetOf(item)
  // 改前改后两行：own（底层线写的）优先；没有时从这一条的改动里认第一处（旧报告、底层线还没合进来）
  const path = own?.path ?? f?.path ?? item.files[0] ?? ''
  let line = ch?.line ?? own?.line ?? 0
  let old: React.ReactNode = null
  let now: React.ReactNode = null
  if (own?.add) {
    line = own.add.line
    now = parts(linkParts(own.add.text))
  } else if (own && own.after !== undefined) {
    line = own.line || line
    old = own.text
    now = own.after === '' ? null : parts(markParts(own.after, own.words))
  } else if (ch) {
    old = ch.old
    now = ch.now ? parts(linkParts(ch.now)) : null
  } else if (own) {
    old = own.text
  }
  const [whole, setWhole] = useState(false)
  return (
    <>
      <div className="dsec">
        <div className="dlbl">
          {/* 那篇的名字同出处号码一套点法：点一下出预览浮窗、⌘点打开到那一行 */}
          <a className="cite" data-href={citeHref(path, line || undefined)} data-testid="dream-own-at">
            <b>{titleOf(path)}</b>
          </a>
          {line > 0 && <span>{t('· 第 {line} 行', { line })}</span>}
        </div>
        <div className="ddl" data-testid="dream-own">
          {old !== null && <div className="old">{old}</div>}
          {now !== null && <div className="new">{now}</div>}
        </div>
        {f && props.res && (
          <div className="dfold">
            <FoldHead open={whole} onToggle={() => setWhole(!whole)} tools={props.tools} />
            {whole && (
              <div className="dwhole" data-testid="dream-whole-diff">
                <TextDiff f={f} res={props.res} look="doc" layout={props.layout} sides={props.sides} cols={props.cols} />
              </div>
            )}
          </div>
        )}
      </div>
      {tg && (
        <div className="dsec">
          <div className="dlbl">
            <Sym glyph="→" />
            <b>
              {tg.entry && <Codicon name="book" size={13} />}
              {titleOf(tg.path)}
              {tg.heading ? ` › ${tg.heading}` : ''}
            </b>
          </div>
          {tg.quote && (
            <div className="dq acc" data-testid="dream-target">
              {tg.quote}
            </div>
          )}
        </div>
      )}
      <div className="dsec">
        <AiLine item={item} cite={tg && /\.md$/i.test(tg.path) ? <Cite n={1} path={tg.path} line={tg.line} /> : undefined} />
      </div>
    </>
  )
}

/**
 * 「完整差异」那一行（demo .fold summary）：点开以后同一行右端是差异头上的几颗（并排 / 合一、上一处 / 下一处），
 * 这一行和下面的差异一样宽（复审 11-27：这几颗不放标签条右端）
 */
function FoldHead(props: { open: boolean; onToggle(): void; tools?: React.ReactNode }) {
  return (
    <div className={'dfold-h' + (props.open ? ' open' : '')}>
      <button className="dsum-btn" aria-expanded={props.open} data-testid="dream-whole" onClick={props.onToggle}>
        <Codicon name={props.open ? 'chevron-down' : 'chevron-right'} size={12} />
        {t('完整差异')}
      </button>
      {props.open && props.tools && (
        <div className="dtools" data-testid="dream-diff-tools">
          {props.tools}
        </div>
      )}
    </div>
  )
}

/** 「完整差异」折起来（demo .fold）：点开才画里面（对比是编辑器，藏着画会量错） */
export function Fold(props: { children: React.ReactNode; tools?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="dsec">
      <div className="dfold">
        <FoldHead open={open} onToggle={() => setOpen(!open)} tools={props.tools} />
        {open && (
          <div className="dwhole-files" data-testid="dream-whole-diff">
            {props.children}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 冲突

export function ClashBody(props: { item: DreamItem }) {
  const { item } = props
  const c = item.clash
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // 底层线还没写 clash：只画 AI 一句（标题、第二行用 title、sub）
  if (!c) return <div className="dsec">{<AiLine item={item} />}</div>
  const fixed = c.fixed
  // 照 demo 的先后：跟着改了的几句按写的先后，没跟着改的那句放最后（同一篇接着的一句用向下箭头）
  const quotes = [...c.quotes.filter((q) => !q.stale), ...c.quotes.filter((q) => q.stale)]
  const stale = quotes.find((q) => q.stale)
  const cur = [...quotes].reverse().find((q) => !q.stale)
  async function save() {
    const v = input.current?.value.trim() ?? ''
    if (!stale || !v || v === stale.text) return setEditing(false)
    setBusy(true)
    try {
      // 同收下：编辑器里刚打、还没存的字先存盘，这几秒里那篇是软件自己改的（不然编辑器合并会丢掉改的那句）
      expectDreamChange([item])
      await NoteDoc.saveAll()
      const r = await window.cn.dreamFixLine(item.id, v)
      setReport(r.report)
      setEditing(false)
      app().toast({
        text: t('已保存 · {note} · 第 {line} 行', { note: titleOf(stale.path), line: stale.line }),
        icon: 'check',
        act: { label: t('时间线'), icon: 'history', run: () => openTimeline(c!.timeline ?? item.id) },
      })
      advanceFrom(item.id)
    } catch (e) {
      app().notice(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const label = (q: DreamLine & { stale?: boolean }, k: number) => {
    const prev = quotes[k - 1]
    if (q.stale)
      return (
        <div className="dqh" data-testid="dream-stale">
          <Sym icon="warning" tone="warn" />
          <b>{fixed ? t('已更新') : t('未更新')}</b>
          {q.when ? <span>{` · ${stamp(q.when)}`}</span> : null}
          <span>{' · '}</span>
          <b>{titleOf(q.path)}</b>
          <span>{t('· 第 {line} 行', { line: q.line })}</span>
        </div>
      )
    if (prev && prev.path === q.path && !prev.stale)
      return (
        <div className="dqh">
          <Sym icon="arrow-down" tone="acc" />
          <span>{[stamp(q.when), t('第 {line} 行', { line: q.line })].filter(Boolean).join(' · ')}</span>
        </div>
      )
    return (
      <div className="dqh">
        {q.when ? <span>{`${stamp(q.when)} · `}</span> : null}
        <b>{titleOf(q.path)}</b>
        <span>{t('· 第 {line} 行', { line: q.line })}</span>
      </div>
    )
  }
  return (
    <>
      <div className="dsec" data-testid="dream-clash">
        {quotes.map((q, k) => {
          const text = q.stale && fixed ? fixed : q.text
          const ed = editing && q.stale
          return (
            <Fragment key={k}>
              {label(q, k)}
              {ed ? (
                <>
                  <input
                    ref={input}
                    className="dedit"
                    data-testid="dream-edit-input"
                    aria-label={t('编辑')}
                    defaultValue={text}
                    autoFocus
                    disabled={busy}
                    onKeyDown={(e) => {
                      if (composing(e)) return
                      if (e.key === 'Enter') (e.preventDefault(), void save())
                      else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), setEditing(false))
                    }}
                  />
                  <div className="dqrow">
                    <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void save()}>
                      <Codicon name="check" size={14} />
                      {t('保存')}
                    </button>
                    <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(false)}>
                      {t('取消')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className={'dq ' + (q === cur ? 'acc' : 'old') + (q.stale && fixed ? ' newq' : '')}>
                    {text}
                    <Cite n={k + 1} path={q.path} line={q.line} />
                  </div>
                  {q.stale && !fixed && item.state === 'pending' && (
                    <div className="dqrow">
                      <button className="btn btn-sm" data-testid="dream-edit" onClick={() => setEditing(true)}>
                        <Codicon name="edit" size={14} />
                        {t('编辑')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </Fragment>
          )
        })}
      </div>
      <div className="dsec">
        <AiLine item={item} />
      </div>
      <div className="dsec">
        <button className="dlink" data-testid="dream-timeline" onClick={() => openTimeline(c.timeline ?? item.id)}>
          <Sym icon="history" tone="acc" />
          {t('时间线')}
        </button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 归类

/** 一篇正文的第一行（跳过属性块、标题、空行）：归类那条的原句（own 没有时） */
function firstBody(text: string | null | undefined): { line: number; text: string } | null {
  if (!text) return null
  const ls = text.split('\n')
  let i = 0
  if (ls[0]?.trim() === '---') {
    const end = ls.findIndex((l, k) => k > 0 && l.trim() === '---')
    i = end < 0 ? 0 : end + 1
  }
  for (; i < ls.length; i++) if (ls[i]!.trim() && !/^#{1,6}\s/.test(ls[i]!)) return { line: i + 1, text: ls[i]!.trim() }
  return null
}

export function FileBody(props: { item: DreamItem; report: DreamReport | null; files: DiffEntry[]; onNotice(text: string): void; onAsk?(): void }) {
  const { item } = props
  const mv = item.move
  const moved = props.files.find((x) => mv && (x.path === mv.to || x.from === mv.from)) ?? props.files[0]
  const own = item.own ?? (moved ? firstBody(moved.before ?? moved.after) : null)
  return (
    <>
      <div className="dsec">
        <div className="dlbl">
          {/* 还没收下时那篇在原处，收下后在去处 */}
          <a className="cite" data-href={citeHref(item.state === 'taken' && mv ? mv.to : (mv?.from ?? item.files[0] ?? ''), own?.line)} data-testid="dream-own-at">
            <b>{titleOf(mv?.from ?? item.files[0] ?? item.title)}</b>
          </a>
          {own && <span>{t('· 第 {line} 行', { line: own.line })}</span>}
        </div>
        {own && (
          <div className="dq" data-testid="dream-own">
            {own.text}
          </div>
        )}
      </div>
      {mv && (
        <div className="dsec">
          <div className="dlbl">
            <b>{t('移动到')}</b>
          </div>
          <MoveChips key={item.id} item={item} onNotice={props.onNotice} />
        </div>
      )}
      <div className="dsec">
        <AiLine item={item} report={props.report} />
        {props.onAsk && item.state === 'pending' && (
          <button className="dlink ask" onClick={props.onAsk}>
            <AiIcon job="dream" size={13} />
            {t('跟 AI 说')}
          </button>
        )}
      </div>
    </>
  )
}

/**
 * 「移动到」那一排（demo .move）：从哪（收件箱/）→ 去处胶囊（点开「移到…」那个小弹层，files/move-pick.tsx：能搜、刚挪去过、新建文件夹）
 * [原名划掉 →] 新名字胶囊（点了原地改：回车定、Esc 取消、点别处也算定）。改了就在梦游分支上重挪一次（dreamRetarget），收下按改后的挪；
 * 收下、丢掉以后胶囊只是看的（偏好「梦游挪去处可选高亮」）
 */
function MoveChips(props: { item: DreamItem; onNotice(text: string): void }) {
  const { item } = props
  const { from, to } = item.move!
  const renamed = titleOf(from) !== titleOf(to)
  const fromDir = dirOf(from) || vaultLabel()
  const toDir = dirOf(to)
  const can = item.state === 'pending' && !!item.commit
  const [picker, setPicker] = useState<HTMLElement | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  async function change(want: { folder?: string; name?: string }) {
    setBusy(true)
    try {
      const r = await window.cn.dreamRetarget(item.id, want)
      setReport(r.report)
      // 标签跟着写新名字（同一个标签，只换标题）
      if (titleOf(r.to) !== titleOf(to)) openDream(item.id)
      const dir = dirOf(r.to) || vaultLabel()
      if (r.clash) props.onNotice(t('「{dir}」里已有「{name}」，已重命名为「{now}」', { dir, name: want.name ?? titleOf(to), now: titleOf(r.to) }))
      else if (want.folder !== undefined) props.onNotice(t('移动到 {dir}/', { dir }))
      else props.onNotice(t('重命名为「{name}」', { name: titleOf(r.to) }))
    } catch (e) {
      props.onNotice(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dmove" data-testid="dream-move">
      <span className="dr-chip">
        <Codicon name={fromDir === '收件箱' ? 'inbox' : 'folder'} size={13} />
        {`${fromDir}/`}
      </span>
      <Sym glyph="→" />
      {can ? (
        <button className={'dr-chip pick' + (picker ? ' open' : '')} data-testid="dream-dest" disabled={busy} aria-haspopup="menu" aria-label={t('移动到「{dir}」', { dir: toDir || vaultLabel() })} onClick={(e) => setPicker(picker ? null : e.currentTarget)}>
          <Codicon name="folder" size={13} />
          <span className="truncate">{`${toDir || vaultLabel()}/`}</span>
          <Codicon name="chevron-down" size={12} />
        </button>
      ) : (
        <span className="dr-chip pick static" data-testid="dream-dest">
          <Codicon name="folder" size={13} />
          <span className="truncate">{`${toDir || vaultLabel()}/`}</span>
        </span>
      )}
      {renamed && (
        <>
          <span className="dr-chip">
            <s>{titleOf(from)}</s>
          </span>
          <Sym glyph="→" />
        </>
      )}
      {can && editing ? (
        <NameInput
          name={titleOf(to)}
          onDone={(name) => {
            setEditing(false)
            if (name !== null && name.trim() && name.trim() !== titleOf(to)) void change({ name: name.trim() })
          }}
        />
      ) : can ? (
        <button className="dr-chip pick" data-testid="dream-name" disabled={busy} aria-label={t('重命名「{name}」', { name: titleOf(to) })} onClick={() => setEditing(true)}>
          <span className="truncate">{titleOf(to)}</span>
        </button>
      ) : (
        <span className="dr-chip pick static" data-testid="dream-name">
          <span className="truncate">{titleOf(to)}</span>
        </span>
      )}
      {picker && (
        <MovePicker paths={[from]} what={titleOf(from)} dirs={[]} anchor={picker} allowNew current={toDir} onPick={(f) => f !== toDir && void change({ folder: f })} onClose={() => setPicker(null)} />
      )}
    </div>
  )
}

/** 新名字原地改：回车定、Esc 取消（null）、点别处也算定 */
function NameInput(props: { name: string; onDone(name: string | null): void }) {
  const done = useRef(false)
  const finish = (v: string | null) => {
    if (done.current) return
    done.current = true
    props.onDone(v)
  }
  return (
    <input
      className="dr-chip pick din"
      data-testid="dream-name-input"
      aria-label={t('新名字')}
      autoFocus
      defaultValue={props.name}
      size={Math.max(4, props.name.length + 2)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (composing(e)) return
        if (e.key === 'Enter') (e.preventDefault(), finish(e.currentTarget.value))
        else if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), finish(null))
      }}
    />
  )
}

// ---------------------------------------------------------------- 重复

/** 一篇按行切成句子（属性块、标题、空行不算），比两篇哪几句一样 */
function sentences(text: string | null | undefined): string[] {
  if (!text) return []
  const ls = text.split('\n')
  let i = 0
  if (ls[0]?.trim() === '---') {
    const end = ls.findIndex((l, k) => k > 0 && l.trim() === '---')
    i = end < 0 ? 0 : end + 1
  }
  return ls.slice(i).map((l) => l.trim()).filter((l) => l && !/^#{1,6}\s/.test(l))
}

export function DupBody(props: { item: DreamItem; files: DiffEntry[] }) {
  const { item } = props
  const f = props.files[0]
  const [pa, pb] = dupPair(item)
  const a = pa ?? f?.from ?? ''
  const b = pb ?? f?.path ?? ''
  // 两篇的全文：对比里 from 那篇是改前（before），path 那篇是改后（after）
  const textOf = (p: string) => (f && p === f.from ? f.before : f && p === f.path ? f.after : null)
  // dup 没有（底层线还没合进来、旧报告）：两篇按行比，一样的句子、各自多出来的
  const sa = sentences(textOf(a))
  const sb = sentences(textOf(b))
  const d = item.dup ?? { same: sa.filter((s) => sb.includes(s)), onlyA: sa.filter((s) => !sb.includes(s)), onlyB: sb.filter((s) => !sa.includes(s)) }
  const col = (p: string, only: string[]) => (
    <div className="col">
      <h4>
        <Codicon name="file" size={14} />
        <span className="truncate">{titleOf(p)}</span>
        <span className="dir truncate">{dirOf(p) || vaultLabel()}</span>
      </h4>
      {d.same.map((s, i) => (
        <p key={'s' + i} className="same">
          {plain(s)}
        </p>
      ))}
      {only.map((s, i) => (
        <p key={'o' + i}>
          <Sym glyph="＋" tone="acc" /> {plain(s)}
        </p>
      ))}
    </div>
  )
  return (
    <>
      <div className="dsec">
        <div className="dvs" data-testid="dream-dup">
          {col(a, d.onlyA)}
          {col(b, d.onlyB)}
        </div>
      </div>
      <div className="dsec">
        <AiLine item={item} />
      </div>
      <div className="dsec">
        <button className="dlink" data-testid="dream-side-by-side" onClick={() => app().openDiff({ kind: 'pair', a, b }, `${titleOf(a)} ≈ ${titleOf(b)}`)}>
          <Codicon name="split-horizontal" size={13} />
          {t('并排打开')}
        </button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 词条（预览）

export function EntryBody(props: { item: DreamItem }) {
  const { item } = props
  const e = item.entry
  let n = 0
  return (
    <div className="dsec">
      <div className="dlbl">
        <b>{t('预览')}</b>
      </div>
      <div className="dpage" data-testid="dream-entry-preview">
        <div className="pt">{e?.name ?? item.title}</div>
        <AiLine item={item} text={e?.lead ?? sayOf(item)} />
        {e?.sections
          ? e.sections.map((s) => (
              <Fragment key={s.path + s.where}>
                <h2>
                  {titleOf(s.path)}
                  <span>{s.where}</span>
                  {s.fresh && <span className="tag chg">{t('新')}</span>}
                </h2>
                {s.quotes.map((q, i) => (
                  <div key={i} className={'dq' + (s.fresh ? ' newq' : '')}>
                    {q.text}
                    <Cite n={++n} path={q.path} line={q.line} />
                    {q.stale && <span className="tagc">{t('已过时')}</span>}
                  </div>
                ))}
              </Fragment>
            ))
          : // 底层线还没写 sections（旧报告）：只列提到它的几篇
            (e?.notes ?? item.files).map((p) => (
              <h2 key={p}>
                {titleOf(p)}
                <span>{dirOf(p) || vaultLabel()}</span>
              </h2>
            ))}
        <div className="dlegend">
          <Sym icon="history" tone="acc" />
          <button className="dlink" data-testid="dream-entry-timeline" onClick={() => void openTimelineOf(e?.name ?? item.title)}>
            {t('时间线')}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * 「创建词条」（task-k0v8u 底层 B 线）：词条页夜里已经起草好、在梦游分支上是一次提交，点了就是收下这一条（和别的条目同一条路，底栏能撤回）；
 * 收下后打开那一页（报告里会冒出几条链回词条的双链 / 待定）。没有提交的旧报告照旧只是提醒，收下 = 确认
 */
export function useMakeEntry(item: DreamItem | null) {
  const [making, setMaking] = useState(false)
  const make = async () => {
    if (!item?.entry) return
    setMaking(true)
    try {
      await actOn('take', item)
      const page = item.files.find((p) => titleOf(p) === item.entry!.name)
      if (page && item.commit) app().openFile(page)
    } finally {
      setMaking(false)
    }
  }
  return { making, make }
}

/** 中间开一件事的时间线：时间线的 id 是主进程按名字算的，这里按名字从列表里找（没有就不开） */
export async function openTimelineOf(name: string) {
  const tl = (await window.cn.dreamTimelines()).find((x) => x.name === name)
  if (tl) openTimeline(tl.id)
  else app().notice(t('「{name}」还没有时间线', { name }))
}

// ---------------------------------------------------------------- 周记

export function WeekBody(props: { item: DreamItem; files: DiffEntry[] }) {
  const { item } = props
  const path = item.files[0] ?? ''
  const f = props.files.find((x) => x.path === path) ?? props.files[0]
  let n = 0
  return (
    <div className="dsec">
      <div className="dlbl">
        <b>
          <Sym glyph="＋" tone="acc" /> {t('新建')}
        </b>
        <span>{path.replace(/\.md$/i, '')}</span>
      </div>
      <div className="dpage" data-testid="dream-week">
        <div className="pt">{item.title || titleOf(path)}</div>
        <AiLine item={item} />
        {item.week
          ? item.week.days.map((d) => (
              <Fragment key={d.day}>
                <h2>{d.day}</h2>
                {d.quotes.map((q, i) => (
                  <div key={i} className="dq">
                    {q.text}
                    <Cite n={++n} path={q.path} line={q.line} />
                    <span className="src">{titleOf(q.path)}</span>
                  </div>
                ))}
              </Fragment>
            ))
          : // 底层线还没写 week（旧报告）：照新建那篇的正文一段一段画（最多 60 段，全文在「完整差异」里）
            sentences(f?.after).slice(0, 60).map((s, i) => (
              <p key={i} className="dp">
                {plain(s)}
              </p>
            ))}
      </div>
    </div>
  )
}

