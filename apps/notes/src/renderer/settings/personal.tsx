/**
 * 设置 › 个性化（task-9pkxa，设计页方向 A「设置里一页管齐」，原型 proto-a.html）：
 * 一页四组：自定义指令（能整个关、选用在哪些功能上）、软件自带的提示词（一段一行，点进去看、改、关、恢复默认、和默认比较；
 * 软件需要的格式收成一行只能查看；只给软件读的列名字）、记忆（三个开关、管理、导入导出）、文件夹指令（一个文件夹一行）。
 * 点一行进详情页（照「周记」：这一页换成详情，页头左上「‹ 个性化」回来）。
 * 都存在库里（main/personal.ts）；外面改了（iPad 同步、别的编辑器、AI 记了一条）收到 personal:changed 当场跟上，正在打的字不丢。
 * 提示词详情（PromptPane）也是插件设置里「写作规范」那一页（经 @cn/plugin-api/ui 的 PromptPane 交给插件），两处改的是同一份。
 */
import { Codicon } from '@cn/design'
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FEATURES, type Feature, lineDiff, type Memory, type PersonalPrompt, type PersonalSnapshot, whenText } from '../../shared/personal'
import { Toggle } from '@cn/design/settings'
import { t as tNow } from '../../shared/i18n'
import { useT } from '../i18n'
import { composing } from '../ime'
import { folderLook } from '../files/left-store'
import { Group, Row, useSaid } from './ui'
import './personal.css'
import { ExternalGroup, SkillPage, SkillsGroup } from './skills'
import { useSkills } from '../commands/store'

export type PersonalSub = null | 'memory' | `prompt:${string}` | `folder:${string}` | `skill:${string}`

/** 库里那几样现在的样子：进页时读一次，库里改了再读 */
function usePersonal(): [PersonalSnapshot | null, () => Promise<void>] {
  const [snap, setSnap] = useState<PersonalSnapshot | null>(null)
  const load = useCallback(async () => setSnap(await window.cn.personal.get()), [])
  useEffect(() => {
    void load()
    return window.cn.personal.onChanged(() => void load())
  }, [load])
  return [snap, load]
}

const slash = (folder: string) => folder.split('/').join(' / ')

function FolderIcon({ folder, size = 14 }: { folder: string; size?: number }) {
  const color = folderLook(folder.split('/')[0]!).color
  return (
    <span className={'pz-fc' + (color ? ' fglyph tint' : '')} style={color ? ({ color, '--fc': color } as CSSProperties) : undefined}>
      <Codicon name="folder" size={size} />
    </span>
  )
}

export function PersonalPage(props: { sub: PersonalSub; onSub(s: PersonalSub): void }) {
  const [snap, reload] = usePersonal()
  if (!snap) return null
  const sub = props.sub
  if (sub === 'memory') return <MemoryPage snap={snap} reload={reload} onBack={() => props.onSub(null)} />
  if (sub?.startsWith('prompt:')) {
    const p = snap.prompts.find((x) => x.id === sub.slice(7))
    if (p) return <PromptPage p={p} reload={reload} onBack={() => props.onSub(null)} />
  }
  if (sub?.startsWith('skill:')) return <SkillPage slug={sub.slice(6)} onBack={() => props.onSub(null)} />
  if (sub?.startsWith('folder:')) {
    const f = sub.slice(7)
    return <FolderPage folder={f} snap={snap} reload={reload} onBack={() => props.onSub(null)} />
  }
  return <MainPage snap={snap} reload={reload} onSub={props.onSub} />
}

/** 详情页的页头左上「‹ 个性化」 */
export function Back(props: { onBack(): void }) {
  const t = useT()
  return (
    <button type="button" className="pz-back" data-testid="pz-back" onClick={props.onBack}>
      <Codicon name="chevron-left" size={14} />
      {t('个性化')}
    </button>
  )
}

/** 详情页的页头：名字（后面的标）、一句说明、右边「启用」 */
export function DetailHead(props: { title: ReactNode; desc: ReactNode; on?: { value: boolean; label: string; set(v: boolean): void } }) {
  const t = useT()
  return (
    <div className="pz-dh" data-testid="settings-head">
      <div>
        <h2>{props.title}</h2>
        <p>{props.desc}</p>
      </div>
      {props.on && (
        <div className="pz-en">
          <span>{t('启用')}</span>
          <Toggle on={props.on.value} label={props.on.label} onChange={props.on.set} />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 主页

function MainPage(props: { snap: PersonalSnapshot; reload(): Promise<void>; onSub(s: PersonalSub): void }) {
  const t = useT()
  const said = useSaid()
  const { snap } = props
  const s = snap.settings
  const edits = snap.prompts.filter((p) => p.kind === 'edit')
  const formats = snap.prompts.filter((p) => p.kind === 'format')
  const internals = snap.prompts.filter((p) => p.kind === 'internal')
  // 文件夹那一行右边「默认技能：实验课件」（task-1n6dq 第二期）：库里没了的写原来的英文名
  const skills = useSkills()
  const skillName = (slug: string) => skills.find((x) => x.skill.slug === slug)?.skill.name ?? slug
  const [fmtOpen, setFmtOpen] = useState(false)
  const [intOpen, setIntOpen] = useState(false)
  // 库规则（task-yt3kj）：库里 .claude/rules/canvas-notes.md，只能查看；跟着这台电脑走时才有
  const [rules, setRules] = useState<Awaited<ReturnType<typeof window.cn.personal.vaultRules>>>(null)
  const [rulesOpen, setRulesOpen] = useState(false)
  useEffect(() => {
    let live = true
    void window.cn.personal.vaultRules().then((r) => live && setRules(r), () => undefined)
    return () => {
      live = false
    }
  }, [])
  const setSettings = async (patch: Parameters<typeof window.cn.personal.setSettings>[0]) => {
    await window.cn.personal.setSettings(patch)
    await props.reload()
  }
  const toggled = (on: boolean, what: string, undo: () => void) => said.ok(on ? tNow('已开启{what} · 下一问起生效', { what }) : tNow('已关闭{what} · 下一问起生效', { what }), undo)
  const lastMem = snap.memories.at(-1)
  return (
    <div className="pz" data-testid="personal-page">
      <CustomGroup snap={snap} reload={props.reload} />

      <div className="sa-grph">
        <span>{t('内置提示词')}</span>
        {/* 内置提示词默认每次都带（task-5qtcl）：回答头只列用户自己的，带了哪些在这里看 */}
        <small className="pz-small" data-testid="pz-prompts-note">{t('默认开启，每次发给 AI 时附带；可查看、修改、关闭')}</small>
      </div>
      <div className="sa-card" role="group" aria-label={t('内置提示词')} data-row="prompts">
        {edits.map((p) => (
          <div
            key={p.id}
            className="sa-row pz-click"
            data-row={`prompt-${p.id}`}
            data-testid="pz-prompt"
            role="button"
            tabIndex={0}
            aria-label={t(p.name)}
            onClick={(e) => !(e.target as HTMLElement).closest('.sa-cc') && props.onSub(`prompt:${p.id}`)}
            onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && props.onSub(`prompt:${p.id}`)}
          >
            <div className="sa-txt">
              <div className="sa-lb">
                {t(p.name)}
                {p.plugin && (
                  <span className="pz-tag">
                    <Codicon name="extensions" size={11} />
                    {t(p.plugin)}
                  </span>
                )}
                {p.modified && <span className="pz-tag mod">{t('已修改')}</span>}
                {p.stale && <span className="pz-tag warn">{t('默认有更新')}</span>}
              </div>
              <div className="sa-ds">{p.uses.map((u) => t(u)).join(' · ')}</div>
            </div>
            <div className="sa-cc">
              <Toggle
                on={p.on}
                label={tNow('启用{name}', { name: t(p.name) })}
                onChange={(on) => {
                  void setSettings({ prompts: { [p.id]: { on } } })
                  toggled(on, tNow('「{name}」', { name: t(p.name) }), () => void setSettings({ prompts: { [p.id]: { on: !on } } }))
                }}
              />
              <Codicon name="chevron-right" size={14} className="pz-chev" />
            </div>
          </div>
        ))}
        {rules && (
          <div
            className="sa-row pz-click"
            data-row="vaultRules"
            role="button"
            tabIndex={0}
            aria-expanded={rulesOpen}
            data-testid="pz-rules"
            onClick={() => setRulesOpen(!rulesOpen)}
            onKeyDown={(e) => e.key === 'Enter' && setRulesOpen(!rulesOpen)}
          >
            <div className="sa-txt">
              <div className="sa-lb">
                <Codicon name="lock" size={13} />
                {t('库规则')}
                {rules.state === 'modified' && <span className="pz-tag mod">{t('已修改')}</span>}
                {rules.stale && <span className="pz-tag warn">{t('默认有更新')}</span>}
              </div>
              <div className="sa-ds">{tNow('{path} · 只能查看', { path: rules.path })}</div>
            </div>
            <div className="sa-cc">
              <Codicon name={rulesOpen ? 'chevron-up' : 'chevron-down'} size={14} className="pz-chev" />
            </div>
          </div>
        )}
        {rules && rulesOpen && (
          <div className="sa-row pz-sm" data-testid="pz-rules-text">
            <pre className="pz-rules">{rules.text}</pre>
          </div>
        )}
        <div
          className="sa-row pz-click"
          data-row="promptFmt"
          role="button"
          tabIndex={0}
          aria-expanded={fmtOpen}
          data-testid="pz-fmt"
          onClick={() => setFmtOpen(!fmtOpen)}
          onKeyDown={(e) => e.key === 'Enter' && setFmtOpen(!fmtOpen)}
        >
          <div className="sa-txt">
            <div className="sa-lb">
              <Codicon name="lock" size={13} />
              {t('格式规则 · {n}', { n: formats.length })}
            </div>
            <div className="sa-ds">{t('链接、公式、加粗、AI 块、待办的写法和回答语言；画布笔记靠它们识别 AI 写的内容，只能查看')}</div>
          </div>
          <div className="sa-cc">
            <Codicon name={fmtOpen ? 'chevron-up' : 'chevron-down'} size={14} className="pz-chev" />
          </div>
        </div>
        {fmtOpen && (
          <>
            {formats.map((p) => (
              <div key={p.id} className="sa-row pz-click pz-sm" role="button" tabIndex={0} data-testid="pz-fmt-row" aria-label={t(p.name)} onClick={() => props.onSub(`prompt:${p.id}`)} onKeyDown={(e) => e.key === 'Enter' && props.onSub(`prompt:${p.id}`)}>
                <div className="sa-txt">
                  <div className="sa-lb">{t(p.name)}</div>
                  <div className="sa-ds">{p.uses.map((u) => t(u)).join(' · ')}</div>
                </div>
                <div className="sa-cc">
                  <span className="sa-val">{t('查看')}</span>
                  <Codicon name="chevron-right" size={14} className="pz-chev" />
                </div>
              </div>
            ))}
            <div className="sa-row info pz-sm">
              <div className="sa-txt">
                <div className="sa-ds">
                  {t('另有 {n} 段内部提示词（{some}……），只用于读取 AI 返回的结果，不影响回答的写法。', { n: internals.length, some: internals.slice(0, 4).map((p) => t(p.name)).join(t('、', { ctx: '列举' })) })}
                  <button type="button" className="sa-lnk" onClick={() => setIntOpen(!intOpen)}>
                    {intOpen ? t('收起') : t('查看全部')}
                  </button>
                </div>
                {intOpen && (
                  <div className="pz-int" data-testid="pz-internal">
                    {internals.map((p) => (
                      <span key={p.id} className="pz-tag">
                        {t(p.name)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <Group title={t('记忆')}>
        <Row id="memRef">
          <Toggle
            on={s.memory.ref}
            label={t('参考以前的对话')}
            onChange={(ref) => {
              void setSettings({ memory: { ref } })
              toggled(ref, t('参考以前的对话'), () => void setSettings({ memory: { ref: !ref } }))
            }}
          />
        </Row>
        <Row id="memGen">
          <Toggle
            on={s.memory.gen}
            label={t('从对话中生成记忆')}
            onChange={(gen) => {
              void setSettings({ memory: { gen } })
              toggled(gen, t('从对话中生成记忆'), () => void setSettings({ memory: { gen: !gen } }))
            }}
          />
        </Row>
        <Row id="memSens">
          <Toggle
            on={s.memory.sens}
            label={t('记住敏感话题')}
            onChange={(sens) => {
              void setSettings({ memory: { sens } })
              toggled(sens, t('记住敏感话题'), () => void setSettings({ memory: { sens: !sens } }))
            }}
          />
        </Row>
        <Row id="memManage" desc={snap.memories.length ? t('{n} 条 · 最近一条：{when}', { n: snap.memories.length, when: lastMem?.date ? dayText(lastMem.date) : '' }) : t('还没有记忆')}>
          <button type="button" className="sa-btn" data-testid="pz-mem-manage" onClick={() => props.onSub('memory')}>
            {t('管理')}
          </button>
        </Row>
        <Row id="memImport">
          <button
            type="button"
            className="sa-btn"
            onClick={async () => {
              const n = await window.cn.personal.memImport()
              if (n === null) return
              await props.reload()
              said.ok(n ? t('已导入 {n} 条记忆', { n }) : t('没有新的记忆'))
            }}
          >
            {t('导入…')}
          </button>
        </Row>
        <Row id="memExport" more={<div className="pz-warn">{t('记忆存在库里：库推到公开的远程仓库时，记忆也会公开。')}</div>}>
          <button
            type="button"
            className="sa-btn"
            onClick={async () => {
              const to = await window.cn.personal.memExport()
              if (to) said.ok(t('已导出 · {name}', { name: to.split('/').pop()! }))
            }}
          >
            {t('导出…')}
          </button>
        </Row>
      </Group>

      <SkillsGroup onOpen={(slug) => props.onSub(`skill:${slug}`)} />
      <ExternalGroup />

      <div className="sa-grph">
        <span>{t('文件夹指令')}</span>
        <small className="pz-small">{t('在这个文件夹里提问时，加在自定义指令后面')}</small>
      </div>
      <div className="sa-card" role="group" aria-label={t('文件夹指令')} data-row="folderRules">
        {snap.folders.map((f) => (
          <div
            key={f.folder}
            className="sa-row pz-click"
            role="button"
            tabIndex={0}
            data-testid="pz-folder"
            aria-label={slash(f.folder)}
            onClick={(e) => !(e.target as HTMLElement).closest('.sa-cc') && props.onSub(`folder:${f.folder}`)}
            onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && props.onSub(`folder:${f.folder}`)}
          >
            <div className="sa-txt">
              <div className="sa-lb">
                <FolderIcon folder={f.folder} />
                {slash(f.folder)}
              </div>
              <div className="sa-ds pz-one">{f.text.split('\n').find((l) => l.trim()) ?? ''}</div>
            </div>
            <div className="sa-cc">
              {f.skill && <span className="pz-meta-r">{t('默认技能：{name}', { name: skillName(f.skill) })}</span>}
              <Toggle
                on={f.on}
                label={tNow('启用{name}', { name: slash(f.folder) })}
                onChange={(on) => {
                  void setSettings({ folders: { [f.folder]: on } })
                  toggled(on, tNow('「{name}」的文件夹指令', { name: slash(f.folder) }), () => void setSettings({ folders: { [f.folder]: !on } }))
                }}
              />
              <Codicon name="chevron-right" size={14} className="pz-chev" />
            </div>
          </div>
        ))}
        <Row id="folderAdd">
          <button
            type="button"
            className="sa-btn"
            data-testid="pz-folder-pick"
            onClick={async () => {
              try {
                const f = await window.cn.personal.folderPick()
                if (f) props.onSub(`folder:${f}`)
              } catch (e) {
                said.say(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
              }
            }}
          >
            {t('选择文件夹…')}
          </button>
        </Row>
      </div>
      <p className="pz-note">
        {t('这一页的内容都存在库里，跟着 Git 同步到 iPad。')}
        <button type="button" className="sa-lnk" onClick={() => void window.cn.personal.reveal()}>
          {t('在访达中显示')}
        </button>
      </p>
    </div>
  )
}

/** 「12月10日」「今天」 */
function dayText(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const at = new Date(y!, m! - 1, d!)
  const now = new Date()
  if (at.toDateString() === now.toDateString()) return tNow('今天')
  return tNow('{m}月{d}日', { m: m!, d: d! })
}

/** 离开框就存、打着字被外面改了不丢（照 settings-ai 原来的 PromptRow）：saved 是库里现在的，返回 [框里的字, 改, 离开框] */
function useDraft(saved: string, save: (text: string) => Promise<void>): [string, (s: string) => void, () => void] {
  const [text, setText] = useState(saved)
  const typing = useRef(false)
  const last = useRef(saved)
  const now = useRef(saved)
  useEffect(() => {
    // 外面改了：没在打字就换成新的；正在打字留着框里的（离开框时存的是框里的字）
    if (!typing.current) {
      setText(saved)
      now.current = saved
    }
    last.current = saved
  }, [saved])
  const blur = () => {
    typing.current = false
    if (now.current === last.current) return
    last.current = now.current
    void save(now.current)
  }
  // 打着字就关上设置：照样存
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(
    () => () => {
      if (typing.current && now.current !== last.current) void saveRef.current(now.current)
    },
    [],
  )
  return [
    text,
    (s) => {
      typing.current = true
      now.current = s
      setText(s)
    },
    blur,
  ]
}

function CustomGroup(props: { snap: PersonalSnapshot; reload(): Promise<void> }) {
  const t = useT()
  const said = useSaid()
  const saved = props.snap.settings.custom
  // 勾选、开关当场变（存好、读回来以前），读回来以后照库里的
  const [mine, setMine] = useState<{ on?: boolean; uses?: Feature[] }>({})
  useEffect(() => setMine({}), [saved])
  const c = { ...saved, ...mine }
  const [open, setOpen] = useState(false)
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !pop.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-testid="pz-uses"]') && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])
  const [text, setText, blur] = useDraft(props.snap.custom, async (s) => {
    await window.cn.personal.setCustom(s)
    await props.reload()
    said.ok(s.trim() ? t('已保存 · 自定义指令下一问起生效') : t('已保存 · 自定义指令为空，不再附带'))
  })
  const setCustom = async (patch: { on?: boolean; uses?: Feature[] }) => {
    setMine((m) => ({ ...m, ...patch }))
    await window.cn.personal.setSettings({ custom: patch })
    await props.reload()
  }
  return (
    <>
      <div className="sa-grph">{t('自定义指令')}</div>
      <div className="sa-card pz-rel" role="group" aria-label={t('自定义指令')}>
        <Row
          id="customOn"
          desc={
            <>
              {t('用于 {n} 项功能', { n: c.uses.length })}
              <button type="button" className="sa-lnk" data-testid="pz-uses" aria-expanded={open} onClick={() => setOpen(!open)}>
                {t('更改')}
              </button>
            </>
          }
        >
          <Toggle
            on={c.on}
            label={t('启用自定义指令')}
            onChange={(on) => {
              void setCustom({ on })
              said.ok(on ? t('已开启自定义指令 · 下一问起生效') : t('已关闭自定义指令 · 下一问起生效'), () => void setCustom({ on: !on }))
            }}
          />
        </Row>
        {open && (
          <div className="pz-pop" ref={pop} role="group" aria-label={t('自定义指令用于')} data-testid="pz-uses-pop">
            <div className="pz-pt">{t('自定义指令用于')}</div>
            {FEATURES.map(([id, name]) => (
              <label key={id} className="pz-ck">
                <input
                  type="checkbox"
                  checked={c.uses.includes(id)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked
                    const uses = FEATURES.map(([x]) => x).filter((x) => (x === id ? on : c.uses.includes(x)))
                    void setCustom({ uses })
                  }}
                />
                <span>{t(name)}</span>
              </label>
            ))}
          </div>
        )}
        <Row id="customText" label={null} full>
          <textarea
            className="sa-fld pz-custom"
            aria-label={t('自定义指令')}
            placeholder={t('例如：用中文回答，先说结论')}
            rows={4}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onBlur={blur}
          />
        </Row>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- 一段提示词

const fmtTip = '画布笔记靠这一段识别 AI 写的链接、公式和待办，修改后无法识别，所以只能查看。'

/** 一段提示词的那张表：用于、全文（能改的离开框就存）、已修改 · 时间 · 与默认比较、默认有更新、恢复默认。个性化的详情页、插件设置的「写作规范」都是它 */
export function PromptCard(props: { p: PersonalPrompt; reload(): Promise<void>; withToggle?: boolean }) {
  const t = useT()
  const said = useSaid()
  const { p } = props
  const edit = p.kind === 'edit'
  const name = t(p.name)
  const [text, setText, blur] = useDraft(p.text, async (s) => {
    await window.cn.personal.setPrompt(p.id, s === p.def ? null : s)
    await props.reload()
    said.ok(tNow('已保存 · 「{name}」下一问起生效', { name }))
  })
  const [diff, setDiff] = useState<'' | 'def' | 'new'>('')
  const modified = text !== p.def
  const d = useMemo(() => (diff ? lineDiff(p.def, text) : null), [diff, p.def, text])
  const setOn = async (on: boolean) => {
    await window.cn.personal.setSettings({ prompts: { [p.id]: { on } } })
    await props.reload()
  }
  const reset = async () => {
    const before = p.text
    await window.cn.personal.setPrompt(p.id, null)
    await props.reload()
    setText(p.def)
    setDiff('')
    said.ok(tNow('已恢复默认 · 「{name}」', { name }), () => void window.cn.personal.setPrompt(p.id, before).then(props.reload))
  }
  return (
    <div className="sa-card" role="group" aria-label={name} data-testid="pz-prompt-card">
      {props.withToggle && edit && (
        <Row id={`pz-on-${p.id}`} label={t('启用提示词')} desc={t('关闭后不发送给 AI')}>
          <Toggle
            on={p.on}
            label={tNow('启用{name}', { name })}
            onChange={(on) => {
              void setOn(on)
              said.ok(on ? tNow('已开启「{name}」 · 下一问起生效', { name }) : tNow('已关闭「{name}」 · 下一问起生效', { name }), () => void setOn(!on))
            }}
          />
        </Row>
      )}
      <Row id={`pz-uses-${p.id}`} label={t('用于')}>
        {p.uses.map((u) => (
          <span key={u} className="pz-tag">
            {t(u)}
          </span>
        ))}
      </Row>
      <div className="sa-row full" data-row={`pz-text-${p.id}`}>
        <div className="sa-cc pz-col">
          <textarea className="sa-fld pz-big" aria-label={name} spellCheck={false} readOnly={!edit} value={text} onChange={(e) => setText(e.currentTarget.value)} onBlur={blur} />
          {edit ? (
            <div className="pz-meta">
              {modified && (
                <span data-testid="pz-modline">
                  {t('已修改')}
                  {p.at ? ` · ${whenLabel(p.at)}` : ''} ·{' '}
                  <button type="button" className="sa-lnk" onClick={() => setDiff(diff === 'def' ? '' : 'def')}>
                    {t('与默认比较')}
                  </button>
                </span>
              )}
              <span className="pz-sp" />
              <span className="pz-cnt">{t('{n} 字', { n: [...text].length })}</span>
            </div>
          ) : (
            <div className="sa-ds pz-fmt-tip">{t(fmtTip)}</div>
          )}
          {p.stale && modified && (
            <div className="pz-stale" data-testid="pz-stale">
              <Codicon name="info" size={13} />
              <span>{t('默认有更新，当前使用修改后的版本')}</span>
              <span className="pz-sp" />
              <button type="button" className="sa-lnk" onClick={() => setDiff(diff === 'new' ? '' : 'new')}>
                {t('与新默认比较')}
              </button>
              <button
                type="button"
                className="sa-lnk"
                onClick={async () => {
                  await window.cn.personal.keepPrompt(p.id)
                  await props.reload()
                }}
              >
                {t('保留修改')}
              </button>
            </div>
          )}
          {d && (
            <div className="pz-diff" data-testid="pz-diff">
              <div className="hd">{diff === 'new' ? t('新默认 → 当前') : t('默认 → 当前')}</div>
              {d.rows.map((r, i) => (
                <div key={i} className={r.kind}>
                  {r.kind === 'del' ? '− ' : '+ '}
                  {r.text}
                </div>
              ))}
              <div className="hd">{t('另有 {n} 行相同', { n: d.same })}</div>
            </div>
          )}
        </div>
      </div>
      {edit && (
        <Row id={`pz-reset-${p.id}`} label={t('恢复默认')} desc={t('换回画布笔记内置的版本；以后这一段更新时自动使用新版本')}>
          <button type="button" className="sa-btn" disabled={!modified && !p.modified} onClick={() => void reset()}>
            {t('恢复默认')}
          </button>
        </Row>
      )}
    </div>
  )
}

const whenLabel = (at: number) => {
  const w = whenText(at)
  return w.startsWith('今天 ') ? tNow('今天 {hm}', { hm: w.slice(3) }) : w
}

function PromptPage(props: { p: PersonalPrompt; reload(): Promise<void>; onBack(): void }) {
  const t = useT()
  const said = useSaid()
  const { p } = props
  const name = t(p.name)
  const setOn = async (on: boolean) => {
    await window.cn.personal.setSettings({ prompts: { [p.id]: { on } } })
    await props.reload()
  }
  return (
    <div className="pz pz-detail" data-testid="pz-prompt-page">
      <Back onBack={props.onBack} />
      <DetailHead
        title={
          <>
            {name}
            {p.modified && <span className="pz-tag mod">{t('已修改')}</span>}
          </>
        }
        desc={p.kind === 'format' ? t('格式规则 · 只能查看') : p.plugin ? tNow('插件「{plugin}」内置 · 与插件设置中的「写作规范」为同一份', { plugin: t(p.plugin) }) : t('画布笔记内置')}
        {...(p.kind === 'edit'
          ? {
              on: {
                value: p.on,
                label: tNow('启用{name}', { name }),
                set: (on: boolean) => {
                  void setOn(on)
                  said.ok(on ? tNow('已开启「{name}」 · 下一问起生效', { name }) : tNow('已关闭「{name}」 · 下一问起生效', { name }), () => void setOn(!on))
                },
              },
            }
          : {})}
      />
      <PromptCard p={p} reload={props.reload} />
    </div>
  )
}

/** 插件设置整页里的那一段提示词（课程笔记的「写作规范」）：和个性化的详情页同一张表、同一个文件，多一行「启用」 */
export function PromptPane(props: { id: string }) {
  const [snap, reload] = usePersonal()
  const p = snap?.prompts.find((x) => x.id === props.id)
  if (!p) return null
  return <PromptCard p={p} reload={reload} withToggle />
}

// ---------------------------------------------------------------- 记忆

function MemoryPage(props: { snap: PersonalSnapshot; reload(): Promise<void>; onBack(): void }) {
  const t = useT()
  const said = useSaid()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(false)
  const list = [...props.snap.memories].reverse()
  const shown = q.trim() ? list.filter((m) => m.text.includes(q.trim()) || (m.from ?? '').includes(q.trim())) : list
  const n = props.snap.memories.length
  return (
    <div className="pz pz-detail" data-testid="pz-memory-page">
      <Back onBack={props.onBack} />
      <DetailHead
        title={
          <>
            {t('记忆')}
            <small className="pz-small">{t('{n} 条', { n })}</small>
          </>
        }
        desc={t('AI 在对话里记下的。也可以直接对 AI 说「记住……」「忘掉……」')}
      />
      <div className="pz-memtools">
        <label className="pz-srch">
          <Codicon name="search" size={14} />
          <input value={q} placeholder={t('搜索记忆')} aria-label={t('搜索记忆')} onChange={(e) => setQ(e.currentTarget.value)} />
        </label>
        <span className="pz-sp" />
        <button type="button" className="sa-btn" onClick={() => (setAdding(true), setEditing(null))}>
          <Codicon name="add" size={14} />
          {t('添加')}
        </button>
      </div>
      <div className="sa-card" role="list" aria-label={t('记忆')} data-testid="pz-mem-list">
        {adding && (
          <MemEdit
            initial=""
            onDone={async (text) => {
              setAdding(false)
              if (text === null || !text.trim()) return
              try {
                await window.cn.personal.memAdd(text)
                await props.reload()
                said.ok(t('已添加 1 条记忆'))
              } catch (e) {
                said.say(errText(e))
              }
            }}
          />
        )}
        {shown.map((m) =>
          editing === m.id ? (
            <MemEdit
              key={m.id}
              initial={m.text}
              onDone={async (text) => {
                setEditing(null)
                if (text === null || !text.trim() || text.trim() === m.text) return
                await window.cn.personal.memEdit(m.id, text)
                await props.reload()
                said.ok(t('已保存'))
              }}
            />
          ) : (
            <MemRow
              key={m.id}
              m={m}
              onEdit={() => (setEditing(m.id), setAdding(false))}
              onDelete={async () => {
                await window.cn.personal.memEdit(m.id, null)
                await props.reload()
                said.ok(t('已删除 1 条记忆'), () => void window.cn.personal.memAdd(m.text).then(props.reload))
              }}
            />
          ),
        )}
        {!shown.length && !adding && (
          <div className="sa-row info">
            <div className="sa-txt">
              <div className="sa-ds">{q.trim() ? t('没有找到') : t('还没有记忆')}</div>
            </div>
          </div>
        )}
      </div>
      {n > 0 && (
        <div className="pz-memfoot">
          {asking ? (
            <span className="pz-ask" role="group" aria-label={t('删除全部记忆')}>
              {t('删除全部 {n} 条记忆？', { n })}
              <button
                type="button"
                className="sa-btn danger"
                onClick={async () => {
                  setAsking(false)
                  await window.cn.personal.memClear()
                  await props.reload()
                  said.ok(t('已删除全部记忆'))
                }}
              >
                {t('删除')}
              </button>
              <button type="button" className="sa-btn" onClick={() => setAsking(false)}>
                {t('取消')}
              </button>
            </span>
          ) : (
            <button type="button" className="sa-btn ghost danger" onClick={() => setAsking(true)}>
              {t('删除全部记忆…')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function MemRow(props: { m: Memory; onEdit(): void; onDelete(): void }) {
  const t = useT()
  const { m } = props
  return (
    <div className="sa-row pz-mem" role="listitem" data-testid="pz-mem">
      <div className="sa-txt">
        <div className="pz-mt">{m.text}</div>
        <div className="sa-ds">{[m.date ? dayText(m.date) : '', m.from ? t(m.from) : ''].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="sa-cc">
        <button type="button" className="ib" aria-label={t('编辑')} onClick={props.onEdit}>
          <Codicon name="edit" size={14} />
        </button>
        <button type="button" className="ib" aria-label={t('删除')} onClick={props.onDelete}>
          <Codicon name="trash" size={14} />
        </button>
      </div>
    </div>
  )
}

function MemEdit(props: { initial: string; onDone(text: string | null): void }) {
  const t = useT()
  const [v, setV] = useState(props.initial)
  return (
    <div className="sa-row pz-mem editing" role="listitem">
      <div className="pz-memedit">
        <input autoFocus value={v} aria-label={t('记忆')} onChange={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => !composing(e) && (e.key === 'Enter' ? props.onDone(v) : e.key === 'Escape' ? (e.stopPropagation(), props.onDone(null)) : undefined)} />
        <button type="button" className="sa-btn primary" onClick={() => props.onDone(v)}>
          {t('保存')}
        </button>
        <button type="button" className="sa-btn ghost" onClick={() => props.onDone(null)}>
          {t('取消')}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 文件夹指令

/**
 * 文件夹的默认技能（task-1n6dq 第二期，设计页第 4 节）：下拉选一个；存在 .AI 指令.md 开头（「技能: lab-courseware」），挪文件夹跟着走。
 * 在这个文件夹里打 / 排第一、右键「使用技能」排第一、AI 在这里干活时先想到它；不会自己跑
 */
function FolderSkillRow(p: { folder: string; slug: string | null; reload(): Promise<void> }) {
  const t = useT()
  const said = useSaid()
  const skills = useSkills().filter((x) => x.skill.enabled || x.skill.slug === p.slug)
  const name = (slug: string | null) => (slug ? (skills.find((x) => x.skill.slug === slug)?.skill.name ?? slug) : t('不设置'))
  const set = async (slug: string | null) => {
    await window.cn.personal.folderSkill(p.folder, slug)
    await p.reload()
  }
  return (
    <Row id="pz-folder-skill" label={t('默认技能')} desc={t('在这个文件夹里打 / 和右键「使用技能」时排在第一个')}>
      <select
        className="sa-sel"
        aria-label={t('默认技能')}
        data-testid="pz-folder-skill"
        value={p.slug ?? ''}
        onChange={(e) => {
          const was = p.slug
          const v = e.currentTarget.value || null
          void set(v).then(
            () => said.saved(tNow('「{folder}」的默认技能改为「{name}」', { folder: slash(p.folder), name: name(v) }), () => void set(was)),
            (err: unknown) => said.say(String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')),
          )
        }}
      >
        <option value="">{t('不设置')}</option>
        {skills.map((x) => (
          <option key={x.skill.slug} value={x.skill.slug}>
            {x.skill.name}
          </option>
        ))}
      </select>
    </Row>
  )
}

function FolderPage(props: { folder: string; snap: PersonalSnapshot; reload(): Promise<void>; onBack(): void }) {
  const t = useT()
  const said = useSaid()
  const { folder } = props
  const f = props.snap.folders.find((x) => x.folder === folder)
  const [text, setText, blur] = useDraft(f?.text ?? '', async (s) => {
    await window.cn.personal.folderSet(folder, s)
    await props.reload()
    said.ok(tNow('已保存 · 「{name}」的文件夹指令下一问起生效', { name: slash(folder) }))
  })
  const parts = folder.split('/')
  const chain = parts.map((_, i) => parts.slice(0, i + 1).join('/'))
  const has = (x: string) => !!props.snap.folders.find((y) => y.folder === x && y.text.trim() && y.on)
  const setOn = async (on: boolean) => {
    await window.cn.personal.setSettings({ folders: { [folder]: on } })
    await props.reload()
  }
  return (
    <div className="pz pz-detail" data-testid="pz-folder-page">
      <Back onBack={props.onBack} />
      <DetailHead
        title={
          <span className="pz-ftitle">
            <FolderIcon folder={folder} size={17} />
            {slash(folder)}
          </span>
        }
        desc={t('文件夹指令 · 在这个文件夹和它下面的文件夹里提问时用')}
        {...(f
          ? {
              on: {
                value: f.on,
                label: tNow('启用{name}', { name: slash(folder) }),
                set: (on: boolean) => {
                  void setOn(on)
                  said.ok(on ? tNow('已开启「{name}」的文件夹指令 · 下一问起生效', { name: slash(folder) }) : tNow('已关闭「{name}」的文件夹指令 · 下一问起生效', { name: slash(folder) }), () => void setOn(!on))
                },
              },
            }
          : {})}
      />
      <div className="sa-card" role="group" aria-label={t('文件夹指令')}>
        <Row id="pz-chain" label={t('叠加顺序')} desc={t('越靠后越优先；说法冲突时听后面的')}>
          <span className="pz-chain" data-testid="pz-chain">
            <span className={props.snap.settings.custom.on && props.snap.custom.trim() ? '' : 'none'}>{t('自定义指令')}</span>
            {chain.map((c) => (
              <span key={c} className="pz-link">
                <Codicon name="chevron-right" size={12} />
                <span className={c === folder || has(c) ? '' : 'none'}>{c === folder || has(c) ? slash(c) : tNow('{name}（无）', { name: slash(c) })}</span>
              </span>
            ))}
          </span>
        </Row>
        <div className="sa-row full">
          <div className="sa-cc pz-col">
            <textarea className="sa-fld pz-big pz-folder" aria-label={tNow('「{name}」的文件夹指令', { name: slash(folder) })} placeholder={t('例如：这门课用吴恩达的记号')} value={text} onChange={(e) => setText(e.currentTarget.value)} onBlur={blur} />
            <div className="pz-meta">
              <span>{t('存在这个文件夹里，移动、重命名文件夹时跟着走')}</span>
              <span className="pz-sp" />
              <span className="pz-cnt">{t('{n} 字', { n: [...text].length })}</span>
            </div>
          </div>
        </div>
        <FolderSkillRow folder={folder} slug={f?.skill ?? null} reload={props.reload} />
        {f && (
          <Row id="pz-folder-del" label={t('删除文件夹指令')} desc={t('只删除这段指令，文件夹和笔记不变')}>
            <button
              type="button"
              className="sa-btn danger"
              onClick={async () => {
                const before = f.text
                await window.cn.personal.folderDel(folder)
                await props.reload()
                props.onBack()
                said.ok(tNow('已删除「{name}」的文件夹指令', { name: slash(folder) }), () => void window.cn.personal.folderSet(folder, before).then(props.reload))
              }}
            >
              {t('删除')}
            </button>
          </Row>
        )}
      </div>
    </div>
  )
}
