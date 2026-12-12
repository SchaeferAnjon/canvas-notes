/**
 * 拦广告的设置整页（设计页「网页栏自己的插件」#s-ab，插件管理页设计里画的是同一份）：常规、规则列表、自定义规则、例外网站、统计、关于。
 * 外壳（左边的组和页、页头、「启用」、提示条）是插件框架的（settings-page.tsx），这里只画每一页里面，用软件设置的部件。
 */
import { Codicon } from '@cn/design'
import { Group, Row, Sel, Toggle, useSaid } from '@cn/design/settings'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { DEFAULTS, LISTS, mergeRules, normalizeAdblock, numText, siteInput, type StatSummary, subInput } from '../../../shared/plugins/adblock'
import { uiLang } from '../../../shared/i18n'
import { when } from '../../../shared/when'
import { useT } from '../../i18n'
import { composing } from '../../ime'
import { errText, setPluginSettings, webHost } from '../host'
import type { PluginSettingsProps } from '../types'
import { call, ID, listNames, pickElement, saveAndApply, setStatus, useStatus } from './store'

type T = ReturnType<typeof useT>

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

/** 「今天更新」「周四更新」「11月6日更新」（日期照全软件那一种写法，shared/when） */
export const updatedText = (t: T, ms: number) => (sameDay(ms, Date.now()) ? t('今天更新') : t('{when}更新', { when: when(ms) }))
/** 「6.1 万条规则」「812 条规则」；英文界面不用「万」：「61,234 rules」 */
const rulesLabel = (t: T, n: number) => (n >= 10_000 && uiLang() !== 'en' ? t('{n} 万条规则', { n: (n / 10_000).toFixed(1) }) : t('{n} 条规则', { n: numText(n) }))
const addedText = (t: T, ms: number) => (sameDay(ms, Date.now()) ? t('今天添加') : t('{when}添加', { when: when(ms) }))

/** 一页里没有组名的一张卡（规则列表、例外网站：设计里没写组名） */
const Card = (props: { label: string; children: ReactNode }) => (
  <div className="sa-card ab-card" role="group" aria-label={props.label}>
    {props.children}
  </div>
)

// ---------------------------------------------------------------- 常规

export function GeneralPane({ info, onChange, onNotice }: PluginSettingsProps) {
  const t = useT()
  const s = normalizeAdblock(info.settings)
  const st = useStatus()
  const [busy, setBusy] = useState(false)
  const desc =
    st?.state === 'ok'
      ? t('{rules} · {updated} · 每周更新一次', { rules: rulesLabel(t, st.rules), updated: updatedText(t, st.updated) })
      : st?.state === 'loading'
        ? t('正在获取规则…')
        : st?.state === 'error'
          ? (st.error ?? t('规则获取失败'))
          : st?.state === 'off'
            ? t('没有规则（测试实例不联网获取）')
            : t('还没获取规则：第一次打开网站时获取')
  return (
    <>
      <Group title={t('规则')}>
        <Row id="abRules" label={listNames() || t('没有开着的规则列表')} desc={<span className={st?.state === 'error' ? 'ab-bad' : undefined}>{desc}</span>}>
          <button
            type="button"
            className="btn btn-sm ab-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void call<NonNullable<typeof st>>('update')
                .then(setStatus, (e) => onNotice(errText(e)))
                .finally(() => setBusy(false))
            }}
          >
            {busy && <Codicon name="refresh" size={13} className="spin" />}
            {t('立即更新')}
          </button>
        </Row>
      </Group>
      <Group title={t('网页栏')}>
        <Row id="abBadge" label={t('图标上显示这一页拦截的数量')}>
          <Toggle on={s.badge} label={t('图标上显示这一页拦截的数量')} onChange={(v) => onChange({ badge: v })} />
        </Row>
        <Row id="abReload" label={t('暂停一个网站后')}>
          <Sel
            label={t('暂停一个网站后')}
            value={s.reload ? 'auto' : 'no'}
            options={[
              ['auto', t('自动重新载入')],
              ['no', t('不重新载入')],
            ]}
            onChange={(v) => onChange({ reload: v === 'auto' })}
          />
        </Row>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------- 规则列表

export function ListsPane({ info, onNotice }: PluginSettingsProps) {
  const t = useT()
  const said = useSaid()
  const s = normalizeAdblock(info.settings)
  const st = useStatus()
  const [adding, setAdding] = useState(false)
  const [url, setUrl] = useState('')
  const fail = (e: unknown) => onNotice(errText(e))
  const errOf = (key: string) => st?.lists.find((l) => l.key === key)?.error
  const add = () => {
    const u = subInput(url)
    if (!u) return said.say(t('网址需以 http:// 或 https:// 开头'))
    if (s.subs.some((x) => x.url === u)) return said.say(t('已订阅这个规则列表'))
    setAdding(false)
    setUrl('')
    void saveAndApply({ subs: [...s.subs, { url: u }] }).then(() => said.ok(t('已添加订阅 {name}', { name: new URL(u).hostname }), () => void saveAndApply({ subs: s.subs }).catch(fail)), fail)
  }
  return (
    <Card label={t('规则列表')}>
      {LISTS.map((l) => (
        <Row key={l.id} id={`abList-${l.id}`} label={l.name} desc={errOf(l.id) && s.lists[l.id] ? <span className="ab-bad">{t('获取失败：{err}', { err: errOf(l.id)! })}</span> : t(l.desc)}>
          <Toggle on={s.lists[l.id]} label={l.name} onChange={(v) => void saveAndApply({ lists: { ...s.lists, [l.id]: v } }).catch(fail)} />
        </Row>
      ))}
      {s.subs.map((x) => {
        const ls = st?.lists.find((l) => l.key === x.url)
        const u = new URL(x.url)
        return (
          <Row
            key={x.url}
            id="abSub"
            label={<span className="truncate">{u.hostname + u.pathname}</span>}
            desc={ls?.error ? <span className="ab-bad">{t('获取失败：{err}', { err: ls.error })}</span> : ls?.updated ? `${rulesLabel(t, ls.rules)} · ${updatedText(t, ls.updated)}` : t('正在获取规则…')}
          >
            <button
              type="button"
              className="iconbtn ab-x"
              aria-label={t('移除订阅 {name}', { name: u.hostname })}
              data-tip={t('移除')}
              onClick={() => void saveAndApply({ subs: s.subs.filter((y) => y.url !== x.url) }).then(() => said.ok(t('已移除订阅 {name}', { name: u.hostname }), () => void saveAndApply({ subs: s.subs }).catch(fail)), fail)}
            >
              <Codicon name="close" size={14} />
            </button>
          </Row>
        )
      })}
      {adding ? (
        <div className="sa-row ab-addrow" data-row="abAddSub">
          <input
            className="ab-input"
            autoFocus
            value={url}
            placeholder={t('规则列表的网址')}
            aria-label={t('规则列表的网址')}
            onChange={(e) => setUrl(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !composing(e)) add()
              if (e.key === 'Escape') (e.stopPropagation(), setAdding(false))
            }}
          />
          <button type="button" className="btn btn-sm ab-btn" onClick={() => setAdding(false)}>
            {t('取消')}
          </button>
          <button type="button" className="btn btn-sm btn-primary ab-btn" onClick={add}>
            {t('添加')}
          </button>
        </div>
      ) : (
        <Row id="abAddSub" label={t('添加订阅…')} desc={t('规则列表的网址')}>
          <button type="button" className="btn btn-sm ab-btn" aria-label={t('添加订阅')} onClick={() => setAdding(true)}>
            {t('添加')}
          </button>
        </Row>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- 自定义规则

/** 一行的颜色：例外（@@）强调色，注释（!）灰 */
const lineClass = (l: string) => (l.startsWith('@@') ? 'ex' : l.startsWith('!') ? 'cm' : undefined)

export function CustomPane({ info, onNotice }: PluginSettingsProps) {
  const t = useT()
  const said = useSaid()
  const saved = normalizeAdblock(info.settings).custom
  const [text, setText] = useState(saved)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pre = useRef<HTMLPreElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const fail = (e: unknown) => onNotice(errText(e))
  // 别处改了（框选隐藏加了一条、导入）：没在打字时跟着换
  useEffect(() => {
    if (!dirty.current) setText(saved)
  }, [saved])
  const save = (v: string) => {
    clearTimeout(timer.current)
    dirty.current = false
    if (v !== saved) void saveAndApply({ custom: v }).catch(fail)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const lines = text.split('\n')
  return (
    <div className="sa-card ab-card ab-custom" ref={box}>
      {/* 高跟着行数走（原型里卡片包住几行规则），最少 6 行、最多 16 行，再多在里面滚 */}
      <div className="ab-code" style={{ height: Math.round(Math.min(16, Math.max(6, lines.length)) * 19.2 + 20) }}>
        <pre ref={pre} aria-hidden="true">
          {lines.map((l, i) => (
            <span key={i} className={lineClass(l.trim())}>
              {l}
              {'\n'}
            </span>
          ))}
        </pre>
        <textarea
          value={text}
          spellCheck={false}
          aria-label={t('自定义规则')}
          placeholder={'example.com##.newsletter-popup\n||ads.example^'}
          onChange={(e) => {
            const v = e.currentTarget.value
            setText(v)
            dirty.current = true
            clearTimeout(timer.current)
            timer.current = setTimeout(() => save(v), 800)
          }}
          onBlur={(e) => save(e.currentTarget.value)}
          onScroll={(e) => pre.current && (pre.current.scrollTop = e.currentTarget.scrollTop)}
        />
      </div>
      <div className="ab-acts">
        <button
          type="button"
          className="btn btn-sm ab-btn"
          onClick={() => {
            const page = webHost()?.page() ?? null
            if (!page) return said.say(t('先打开一个网页'))
            // 设置是弹窗时先关上，网页露出来才能框
            box.current?.closest('.set')?.querySelector<HTMLButtonElement>('.set-x:not([hidden])')?.click()
            void pickElement(page)
          }}
        >
          <Codicon name="screen-full" size={14} />
          {t('隐藏页面上的元素…')}
        </button>
        <button
          type="button"
          className="btn btn-sm ab-btn"
          onClick={() =>
            void call<string | null>('import').then((got) => {
              if (got === null) return
              const r = mergeRules(text, got)
              if (!r.added) return said.say(t('没有新的规则'))
              setText(r.custom)
              void saveAndApply({ custom: r.custom }).then(() => said.ok(t('已导入 {n} 条规则', { n: r.added }), () => void saveAndApply({ custom: text }).catch(fail)), fail)
            }, fail)
          }
        >
          {t('导入…')}
        </button>
        <button
          type="button"
          className="btn btn-sm ab-btn"
          onClick={() => void call<string | null>('export', text, t('拦广告自定义规则')).then((p) => p && said.ok(t('已导出到 {path}', { path: p.split('/').pop()! })), fail)}
        >
          {t('导出…')}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- 例外网站

export function AllowPane({ info, onNotice }: PluginSettingsProps) {
  const t = useT()
  const said = useSaid()
  const s = normalizeAdblock(info.settings)
  const [v, setV] = useState('')
  const put = (allow: string[], allowAt: Record<string, number>) => setPluginSettings(ID, { allow, allowAt })
  const fail = (e: unknown) => onNotice(errText(e))
  const undo = () => void put(s.allow, s.allowAt).catch(fail)
  const add = () => {
    const site = siteInput(v)
    if (!site) return said.say(t('网站格式不正确，例如 example.com'))
    if (s.allow.includes(site)) return said.say(t('{site} 已在例外网站中', { site }))
    setV('')
    void put([...s.allow, site], { ...s.allowAt, [site]: Date.now() }).then(() => said.ok(t('已添加例外网站 {site}', { site }), undo), fail)
  }
  return (
    <Card label={t('例外网站')}>
      {s.allow.map((h) => (
        <Row key={h} id="abAllow" label={h} desc={s.allowAt[h] ? addedText(t, s.allowAt[h]) : undefined}>
          <button
            type="button"
            className="iconbtn ab-x"
            aria-label={t('移除 {site}', { site: h })}
            data-tip={t('移除')}
            onClick={() => {
              const allowAt = { ...s.allowAt }
              delete allowAt[h]
              void put(
                s.allow.filter((a) => a !== h),
                allowAt,
              ).then(() => said.ok(t('已移除例外网站 {site}', { site: h }), undo), fail)
            }}
          >
            <Codicon name="close" size={14} />
          </button>
        </Row>
      ))}
      <div className="sa-row ab-addrow" data-row="abAddAllow">
        <input className="ab-input" value={v} placeholder={t('添加网站，比如 example.com')} aria-label={t('添加网站')} onChange={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && !composing(e) && add()} />
        <button type="button" className="btn btn-sm ab-btn" onClick={add}>
          {t('添加')}
        </button>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- 统计

const weekday = (t: T, day: string) => [t('周日'), t('周一'), t('周二'), t('周三'), t('周四'), t('周五'), t('周六')][new Date(day + 'T12:00').getDay()]

export function StatsPane() {
  const t = useT()
  const [sum, setSum] = useState<StatSummary | null>(null)
  useEffect(() => {
    const get = () => void call<StatSummary>('stats').then(setSum, () => undefined)
    get()
    const h = setInterval(get, 3000)
    return () => clearInterval(h)
  }, [])
  if (!sum) return null
  const max = Math.max(1, ...sum.days.map((d) => d.n))
  const pct = sum.week ? Math.round((sum.weekTracking / sum.week) * 100) : 0
  return (
    <>
      <div className="sa-card ab-card ab-chart" role="group" aria-label={t('近 7 天')}>
        <div className="ab-big">
          <div>
            <b>{numText(sum.week)}</b>
            <span>{t('近 7 天拦截')}</span>
          </div>
          <div>
            <b>{pct}%</b>
            <span>{t('跟踪占比')}</span>
          </div>
        </div>
        <div className="ab-bars">
          {sum.days.map((d, i) => (
            <div key={d.day} className={'ab-bar' + (i === 6 ? ' on' : '')} aria-label={`${d.day} ${d.n}`}>
              <i style={{ height: `${Math.round((d.n / max) * 120)}px` }} data-tip={numText(d.n)} />
              <span>{i === 6 ? t('今天') : weekday(t, d.day)}</span>
            </div>
          ))}
        </div>
      </div>
      {sum.top.length > 0 && (
        <Group title={t('拦得最多的网站')}>
          {sum.top.map((x) => (
            <Row key={x.site} id="abTop" label={x.site}>
              <span className="ab-num">{numText(x.n)}</span>
            </Row>
          ))}
        </Group>
      )}
    </>
  )
}

// ---------------------------------------------------------------- 关于

export function AboutPane({ info, onNotice }: PluginSettingsProps) {
  const t = useT()
  const said = useSaid()
  const s = normalizeAdblock(info.settings)
  const fail = (e: unknown) => onNotice(errText(e))
  return (
    <Card label={t('关于')}>
      <Row id="abEngine" label={t('拦截引擎')} desc="Ghostery adblocker · MPL-2.0" info />
      <Row id="abReset" label={t('重置设置')} desc={t('规则列表、自定义规则、例外网站、网页栏都回到默认')}>
        <button type="button" className="btn btn-sm ab-btn" onClick={() => void saveAndApply({ ...DEFAULTS }).then(() => said.ok(t('已重置设置'), () => void saveAndApply(s).catch(fail)), fail)}>
          {t('重置')}
        </button>
      </Row>
    </Card>
  )
}
