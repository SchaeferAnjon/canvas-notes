/**
 * 「改进技能…」（task-1n6dq 第二期，设计页第 3 节、原型 feedback 场景）：
 * - FeedbackCard：用过技能的回答下面点了快捷回复「改进技能…」，就地出一张小卡（这次哪里不好？· 取消 · 发送）；
 * - SkillEditCard：AI 改好的技能，样子照 AI 改动卡（.aichg，默认收起，点开是历史那套对照 TextDiff）；
 *   「收下 · 记为 v3」「丢掉」；收下后写「已收下 · 实验课件 v3 · 恢复 v2」。这一次做好的东西不动。
 */
import { useMemo, useRef, useState } from 'react'
import './skill-use.css'
import { Codicon } from '@cn/design'
import type { DiffEntry, DiffResult } from '../../shared/diff'
import { TextDiff } from '../diff/DiffTab'
import { useT } from '../i18n'
import type { SkillEdit } from '../../shared/skill-use'

export function FeedbackCard(p: { name: string; onCancel(): void; onSend(text: string): void }) {
  const t = useT()
  const [text, setText] = useState('')
  const ok = !!text.trim()
  const go = () => ok && p.onSend(text.trim())
  return (
    <div className="skfb" data-testid="skill-feedback">
      <div className="hd">
        <Codicon name="thumbsdown" size={14} />
        <span className="truncate">{t('改进技能「{name}」', { name: p.name })}</span>
        <span className="sp" />
        <button type="button" className="ib" aria-label={t('关闭')} onClick={p.onCancel}>
          <Codicon name="close" size={14} />
        </button>
      </div>
      <textarea
        className="input"
        rows={2}
        autoFocus
        value={text}
        placeholder={t('这次哪里不好？')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            go()
          } else if (e.key === 'Escape') p.onCancel()
        }}
      />
      <div className="acts">
        <button type="button" className="btn btn-sm" onClick={p.onCancel}>
          {t('取消')}
        </button>
        <button type="button" className="btn btn-sm btn-primary" disabled={!ok} onClick={go}>
          {t('发送')}
        </button>
      </div>
    </div>
  )
}

/** 粗数加减几行（同一行算没动）：卡头上的 +1 −1 */
function counts(before: string, after: string): { added: number; removed: number } {
  const a = before.split('\n')
  const b = after.split('\n')
  const left = new Map<string, number>()
  for (const l of a) left.set(l, (left.get(l) ?? 0) + 1)
  let kept = 0
  for (const l of b) {
    const n = left.get(l) ?? 0
    if (n > 0) {
      left.set(l, n - 1)
      kept++
    }
  }
  return { added: b.length - kept, removed: a.length - kept }
}

export function SkillEditCard(p: { edit: SkillEdit; busy?: boolean; onTake(): void; onDrop(): void; onRestore(): void }) {
  const t = useT()
  const e = p.edit
  const [open, setOpen] = useState(false)
  const files = useMemo(() => [{ path: 'SKILL.md', before: e.before, after: e.after }, ...e.files.map((f) => ({ path: f.path, before: f.before, after: f.after }))], [e])
  const n = useMemo(() => files.map((f) => counts(f.before, f.after)).reduce((x, y) => ({ added: x.added + y.added, removed: x.removed + y.removed }), { added: 0, removed: 0 }), [files])
  const res: DiffResult = useMemo(
    () => ({
      note: '',
      left: t('现在的 · v{n}', { n: e.from }),
      right: t('收下后 · v{n}', { n: e.to }),
      files: files.map((f): DiffEntry => {
        const c = counts(f.before, f.after)
        return { path: f.path, status: 'changed', kind: f.path.endsWith('.md') ? 'md' : 'text', before: f.before, after: f.after, size: f.after.length, added: c.added, removed: c.removed, summary: '', exists: true }
      }),
    }),
    [files, e.from, e.to, t],
  )
  const box = useRef<HTMLDivElement>(null)
  const label = files.length === 1 ? 'SKILL.md' : t('{n} 个文件', { n: files.length })
  return (
    <div ref={box} className={'aichg skedit' + (e.state === 'dropped' ? ' reverted' : '')} data-testid="skill-edit" data-state={e.state}>
      <div className={'fi' + (open ? ' on' : '')}>
        <div className="fr">
          <button className="frb" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Codicon name={open ? 'chevron-down' : 'chevron-right'} size={14} className="tw" />
            <Codicon name="symbol-event" size={14} />
            <span className="truncate">
              {e.name} · {label}
            </span>
            <span className="tot">
              {n.added > 0 && <span className="num add">+{n.added}</span>}
              {n.removed > 0 && <span className="num del">−{n.removed}</span>}
            </span>
          </button>
        </div>
        {open ? (
          res.files.map((f) => (
            <div key={f.path} className="fx" data-testid="skill-edit-diff">
              <div className="fx-bar">
                <span className="truncate">{files.length > 1 ? f.path : `${res.left} → ${res.right}`}</span>
              </div>
              <div className="fx-scroll">
                <TextDiff f={f} res={res} look="source" layout="unified" />
              </div>
            </div>
          ))
        ) : (
          <div className="fs truncate" title={e.say} onClick={() => setOpen(true)}>
            {e.say}
          </div>
        )}
      </div>
      <div className="skacts">
        {e.state === 'open' && (
          <>
            <button type="button" className="btn btn-sm btn-primary" disabled={p.busy} onClick={p.onTake} data-testid="skill-edit-take">
              {t('收下 · 记为 v{n}', { n: e.to })}
            </button>
            <button type="button" className="btn btn-sm" disabled={p.busy} onClick={p.onDrop} data-testid="skill-edit-drop">
              {t('丢掉')}
            </button>
          </>
        )}
        {e.state === 'taken' && (
          <span className="done" data-testid="skill-edit-taken">
            <Codicon name="pass" size={12} />
            {t('已收下 · {name} v{n}', { name: e.name, n: e.to })}
            {!e.restored && (
              <>
                {' · '}
                <button type="button" className="lnk" disabled={p.busy} onClick={p.onRestore} data-testid="skill-edit-restore">
                  {t('恢复 v{n}', { n: e.from })}
                </button>
              </>
            )}
            {e.restored && ` · ${t('已恢复 v{n}（记为 v{m}）', { n: e.from, m: e.restored })}`}
          </span>
        )}
        {e.state === 'dropped' && <span className="done">{t('已丢掉')}</span>}
      </div>
    </div>
  )
}
