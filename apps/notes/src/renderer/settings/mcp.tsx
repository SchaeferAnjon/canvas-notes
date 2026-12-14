/**
 * 设置 › 对外接口（task-av5t8，方案 46-对外开放MCP 第一批，原型 img/08、09）：
 * 总开关（默认关）；各家 AI 一行（Claude Code、Codex「装上」写进它的配置，Claude 桌面版、别的 AI「拷贝配置」，
 * ParaRead、MeetCaption「接上」；打开后只读，「读和写」灰着写「下一批」）；自动化外面怎么跑（这一批只列出来）；
 * 调用记录（点「看记录」进记录那一页：谁、什么时候、调了什么、回了多少字）。主进程在 main/mcp-ext.ts。
 */
import { Codicon } from '@cn/design'
import { Toggle } from '@cn/design/settings'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { MCP_CLIENT_NAMES, MCP_CLIENTS, type McpCall, type McpClientId, type McpRow, type McpView } from '../../shared/mcp'
import { t as tNow } from '../../shared/i18n'
import { clock, when } from '../../shared/when'
import { type AutoRuleInfo, listing } from '../base/auto-ipc'
import { useT } from '../i18n'
import type { SettingsProps } from '../Settings'
import { SETTINGS_PAGES } from '../../shared/settings-index'
import { Group, PageHead, Row, Sel, useSaid } from './ui'
import './mcp.css'
import { ipcOn } from '../crash/ipc'

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 各家的名字：Claude 桌面版、别的 AI 有中文叫法，其余是专有名 */
function nameOf(id: McpClientId): string {
  if (id === 'claude-desktop') return tNow('Claude 桌面版')
  if (id === 'other') return tNow('其他 AI')
  return MCP_CLIENT_NAMES[id]
}

/** 家里的路径写短：/Users/x/.claude.json → ~/.claude.json */
const tilde = (p: string | undefined) => (p ?? '').replace(/^\/Users\/[^/]+/, '~')

export function McpSettingsPage(props: SettingsProps) {
  const [v, setV] = useState<McpView | null>(null)
  const [sub, setSub] = useState<'main' | 'log'>('main')
  const [logFor, setLogFor] = useState<McpClientId | 'all'>('all')
  const load = () => void window.cnMcp.get().then(setV)
  useEffect(() => {
    load()
    const off = ipcOn(window.cnMcp.onCalled, 'cnMcp.onCalled')(() => load())
    // 窗口重新拿到焦点（去装了 Claude Code、Codex 回来）：再看一下
    const f = () => void window.cnMcp.recheck().then(setV)
    window.addEventListener('focus', f)
    return () => (off(), window.removeEventListener('focus', f))
  }, [])
  if (sub === 'log') return <McpLog client={logFor} onClient={setLogFor} onBack={() => setSub('main')} />
  return (
    <>
      <PageHead page={SETTINGS_PAGES.find((p) => p.id === 'mcp')!} />
      {v && <McpMain {...props} v={v} setV={setV} onLog={(c) => (setLogFor(c), setSub('log'))} />}
    </>
  )
}

function McpMain(props: SettingsProps & { v: McpView; setV(v: McpView): void; onLog(c: McpClientId | 'all'): void }) {
  const t = useT()
  const said = useSaid()
  const { v } = props
  const [busy, setBusy] = useState<McpClientId | null>(null)
  const act = async (id: McpClientId, f: () => Promise<McpView>, ok: (v: McpView) => string) => {
    setBusy(id)
    try {
      const next = await f()
      props.setV(next)
      said.say(ok(next))
    } catch (e) {
      said.say(t('失败：{why}', { why: errText(e) }))
    } finally {
      setBusy(null)
    }
  }
  const setOn = (on: boolean) => {
    void window.cnMcp
      .setOn(on)
      .then(props.setV)
      .catch((e: unknown) => said.say(t('失败：{why}', { why: errText(e) })))
    said.saved(on ? t('已允许其他 AI 连接：只读，未安装的仍无法连接') : t('已关闭：拒绝所有连接，已安装的配置保留'), () => void window.cnMcp.setOn(!on).then(props.setV))
  }
  const copy = async (id: McpClientId) => {
    setBusy(id)
    try {
      await window.cnMcp.copyConfig(id)
      props.setV(await window.cnMcp.get())
      said.say(id === 'claude-desktop' ? t('已拷贝：粘贴到 Claude 桌面版的配置中，完全退出 Claude 后重新打开') : t('已拷贝：粘贴到它的 MCP 设置中，重新打开后生效'))
    } catch (e) {
      said.say(t('失败：{why}', { why: errText(e) }))
    } finally {
      setBusy(null)
    }
  }

  const row = (r: McpRow) => {
    const name = nameOf(r.id)
    const off = !v.on || busy === r.id
    const used = r.lastUsed ? t('{when} 使用 · 7 天内调用 {n} 次', { when: when(r.lastUsed, { time: true }), n: r.calls7 }) : t('未使用')
    const level = (
      <Sel
        label={t('{name}能做到哪', { name })}
        value="read"
        disabled={!v.on}
        options={[
          ['read', t('只读')],
          ['write', t('读和写（下一批）'), true],
        ]}
        onChange={() => undefined}
      />
    )
    // 一页只有一颗黑色主按钮的规矩：这一页的「装上」「接上」「拷贝配置」都是普通按钮（designer 复审）
    const btn = (label: string, onClick: () => void, aria?: string) => (
      <button type="button" className="sa-btn" disabled={off} aria-label={aria} onClick={onClick}>
        {label}
      </button>
    )
    const remove = btn(r.id === 'pararead' || r.id === 'meetcaption' || r.id === 'claude-code' || r.id === 'codex' ? t('断开') : t('作废钥匙'), () =>
      void act(r.id, () => window.cnMcp.remove(r.id), () => t('已断开{name}：密钥已作废，再次调用将被拒绝', { name })),
    )
    let desc: ReactNode
    let ctl: ReactNode
    const dot = <i className="dot" />
    switch (r.id) {
      case 'claude-code':
      case 'codex': {
        const cmd = r.id === 'codex' ? 'codex' : 'claude'
        if (r.installed) {
          desc = (
            <>
              {dot}
              {t('已安装 · {used}', { used })}
            </>
          )
          ctl = (
            <>
              {level}
              {remove}
            </>
          )
        } else if (!r.found) {
          desc = r.id === 'codex' ? t('未找到 codex 命令 · brew install codex') : t('未找到 claude 命令 · 按 claude.ai/install.sh 安装')
          ctl = btn(t('重新检测'), () => void act(r.id, () => window.cnMcp.recheck(), (n) => (n.rows.find((x) => x.id === r.id)?.found ? t('已找到{cmd}，可以安装', { cmd }) : t('仍未找到{cmd}命令', { cmd }))))
        } else {
          desc = r.keyed ? t('配置中已不存在（可能被其他程序修改）：点击「安装」重新写入') : t('写入 {path}，新会话生效', { path: tilde(r.configPath) })
          ctl = btn(t('安装'), () => void act(r.id, () => window.cnMcp.install(r.id), () => t('已安装：已写入{path}；新建{name}会话后可用', { path: tilde(r.configPath), name })))
        }
        break
      }
      case 'claude-desktop':
        if (r.installed) {
          desc = (
            <>
              {dot}
              {t('已在 Claude 桌面版的配置里 · {used}', { used })}
            </>
          )
          ctl = (
            <>
              {level}
              {remove}
            </>
          )
        } else {
          desc = r.found ? t('粘贴到 Claude › 设置 › 开发者 › 编辑配置，然后重启 Claude') : t('未找到 Claude 桌面版')
          ctl = btn(t('拷贝配置'), () => void copy(r.id), t('拷贝 {name} 的配置', { name }))
        }
        break
      case 'pararead':
      case 'meetcaption':
        if (!r.found) {
          desc = t('未安装')
          ctl = (
            <button type="button" className="sa-btn" aria-label={t('在软件家族中查看{name}', { name })} onClick={() => props.onGoRow(`fam-${r.id}`)}>
              {t('查看')}
            </button>
          )
        } else if (r.installed) {
          desc = (
            <>
              {dot}
              {t('已接上 · {used}', { used })}
            </>
          )
          ctl = (
            <>
              {level}
              {remove}
            </>
          )
        } else {
          desc = r.version ? t('已安装 {version} · 连接后可搜索笔记、在画布笔记中打开笔记', { version: r.version }) : t('已安装 · 连接后可搜索笔记、在画布笔记中打开笔记')
          ctl = btn(t('接上'), () => void act(r.id, () => window.cnMcp.install(r.id), () => t('已连接：{name}下次启动 AI 时载入画布笔记', { name })))
        }
        break
      case 'other':
        desc = r.keyed ? t('拷过一份配置 · {used}', { used }) : t('粘贴到 Cursor、Zed、OpenCode 等的 MCP 设置；每份配置单独授权，可单独撤销')
        ctl = (
          <>
            {btn(t('拷贝配置'), () => void copy(r.id), t('拷贝 {name} 的配置', { name }))}
            {r.keyed && remove}
          </>
        )
        break
    }
    return (
      <Row key={r.id} id={`mcp-${r.id}`} label={name} desc={desc} dim={!v.on}>
        {ctl}
      </Row>
    )
  }

  return (
    <div className="mcp-set">
      <div className="sa-card" role="group" aria-label={t('允许其他 AI 连接')}>
        <Row id="mcpOn">
          <Toggle on={v.on} label={t('允许其他 AI 连接')} onChange={setOn} />
        </Row>
        <Row id="mcpLog" desc={v.calls7 ? (v.failed7 ? t('最近 7 天 {n} 次 · 失败 {m} 次 · 记录仅保存在本机', { n: v.calls7, m: v.failed7 }) : t('最近 7 天 {n} 次 · 记录仅保存在本机', { n: v.calls7 })) : t('最近 7 天无调用 · 仅存储在本机')}>
          <button type="button" className="sa-btn" onClick={() => props.onLog('all')}>
            {t('查看记录')}
          </button>
        </Row>
      </div>

      <Group title={t('AI 应用')} label={t('AI 应用')}>
        <div className="mcp-cl">{v.rows.map(row)}</div>
      </Group>
      {!v.on && <p className="sa-note">{t('开关关闭时，已安装的配置保留，调用将被拒绝。')}</p>}

      <McpAuto />
      <p className="sa-note">{t('目前仅限读取：搜索、读取章节、查看最近修改和待办、在画布笔记中打开。可联网的 AI 读取剪藏内容时可能受到误导，写入权限需逐个开启。')}</p>
    </div>
  )
}

/** 自动化外面怎么跑：现在的深链、命令行；让外面的 AI 跑在下一批（这一批只列出来） */
function McpAuto() {
  const t = useT()
  const [rules, setRules] = useState<AutoRuleInfo[] | null>(null)
  useEffect(() => void listing().then((l) => setRules(l.rules)), [])
  const said = useSaid()
  /** 深链：拷的是转义过的，显示的是人认得出的 */
  const link = (r: AutoRuleInfo, raw = false) => {
    const e = raw ? encodeURIComponent : (s: string) => s
    return `canvas-notes://automation/run?name=${e(r.rule.name)}${r.kind === 'base' ? `&where=${e(r.place)}` : ''}`
  }
  return (
    <Group
      row="mcpAuto"
      label={t('自动化')}
      title={
        <>
          {t('自动化')}
          <small>{t('通过深链或命令行运行规则')}</small>
        </>
      }
    >
      {rules?.map((r) => (
        <Row
          key={`${r.ref.where}#${r.ref.index}`}
          id={`mcpAuto-${r.ref.index}`}
          label={t(r.rule.name)}
          desc={
            <span className="mcp-link" title={link(r, true)}>
              {r.rule.on ? t('开着') : t('已关闭')} · <code>{link(r)}</code>
            </span>
          }
        >
          <button
            type="button"
            className="sa-btn"
            aria-label={t('拷贝「{name}」的链接', { name: t(r.rule.name) })}
            onClick={() => void window.cnMcp.copyText(link(r, true)).then(() => said.say(t('已拷贝：在浏览器地址栏或终端 open 命令中用它运行「{name}」', { name: t(r.rule.name) })))}
          >
            {t('拷贝链接')}
          </button>
        </Row>
      ))}
      <Row id="mcpAutoAi" label={t('允许外部 AI 运行和添加自动化')} desc={t('运行前确认（即将推出）')} dim>
        <Toggle on={false} label={t('允许外部 AI 运行和添加自动化')} disabled onChange={() => undefined} />
      </Row>
    </Group>
  )
}

/** 回给 AI 的那句（英文）在记录里说成人话；认不出的照原话（原话都在悬停里） */
function errorSaid(e: string): string {
  let m: RegExpExecArray | null
  if ((m = /^No section "(.+?)" in this note/.exec(e))) return tNow('这篇里没有「{section}」一节', { section: m[1]! })
  if ((m = /^No note at "(.+?)"/.exec(e))) return tNow('库里没有{path}', { path: m[1]! })
  if (/does not recognize this key/.test(e)) return tNow('密钥无效（曾断开或重新安装）')
  if (/is turned off/.test(e)) return tNow('对外接口关着')
  if (/not running|did not start/.test(e)) return tNow('画布笔记未运行，且无法启动')
  if (/has not opened a vault|no vault is open/.test(e)) return tNow('未打开库')
  return e
}

/** 调用记录那一句：搜了什么、读了哪一节、打开到第几行 */
function callText(c: McpCall): string {
  const a = c.args as Record<string, string | number | boolean | undefined>
  if (!c.ok) return tNow('没成：{why}', { why: errorSaid(c.error ?? '') })
  const title = c.title ?? String(a.path ?? '')
  switch (c.tool) {
    case 'search_notes':
      return tNow('搜索「{q}」 · 返回 {n} 篇', { q: String(a.query ?? ''), n: c.n ?? 0 })
    case 'read_note':
      if (a.outline_only) return tNow('读《{title}》的目录', { title })
      if (a.section) return tNow('读《{title}》「{section}」一节', { title, section: String(a.section) })
      if (a.from_line || a.to_line) return tNow('读《{title}》第 {line} 行起', { title, line: c.line ?? 1 })
      return tNow('读《{title}》全篇', { title })
    case 'list_recent':
      return tNow('查看最近 {days} 天修改的笔记 · {n} 篇', { days: Number(a.days ?? 7), n: c.n ?? 0 })
    case 'list_tasks':
      return tNow('查看待办 · {n} 条', { n: c.n ?? 0 })
    case 'list_vaults':
      return tNow('查看打开过的库 · {n} 个', { n: c.n ?? 0 })
    case 'open_note':
      return tNow('在画布笔记中打开《{title}》第 {line} 行', { title, line: c.line ?? 1 })
    default:
      return c.tool
  }
}

function McpLog(props: { client: McpClientId | 'all'; onClient(c: McpClientId | 'all'): void; onBack(): void }) {
  const t = useT()
  const [days, setDays] = useState(7)
  const [calls, setCalls] = useState<McpCall[] | null>(null)
  const q = useMemo(() => ({ days, ...(props.client === 'all' ? {} : { client: props.client }) }), [days, props.client])
  useEffect(() => {
    const load = () => void window.cnMcp.calls(q).then(setCalls)
    load()
    return ipcOn(window.cnMcp.onCalled, 'cnMcp.onCalled')(load)
  }, [q])
  return (
    <div className="mcp-set mcp-log">
      <button type="button" className="sa-lnk mcp-back" onClick={props.onBack}>
        <Codicon name="arrow-left" size={12} />
        {t('对外接口')}
      </button>
      <h3 className="mcp-h">{t('调用记录')}</h3>
      <p className="mcp-sub">{t('调用方、时间、工具和返回字数；仅保存在本机')}</p>
      <div className="mcp-filters">
        <Sel
          label={t('客户端')}
          value={props.client}
          options={[['all', t('全部 AI')] as const, ...MCP_CLIENTS.map((id) => [id, nameOf(id)] as const)]}
          onChange={(c) => props.onClient(c)}
        />
        <Sel<number>
          label={t('多久以内')}
          value={days}
          options={[
            [1, t('今天')],
            [7, t('最近 7 天')],
            [30, t('最近 30 天')],
          ]}
          onChange={setDays}
        />
      </div>
      {calls?.length ? (
        dayGroups(calls).map((g, gi) => (
          <McpDay key={g.day} label={g.label} calls={g.calls} open={gi < 2 || props.client !== 'all' || days === 1} />
        ))
      ) : (
        <div className="sa-card mcp-empty">{calls ? t('此时段无调用记录。安装后，可在 Claude Code 中提问「我的笔记里哪篇写过……」进行测试。') : ''}</div>
      )}
    </div>
  )
}

/** 按天分：今天、昨天、周四、11月20日（when() 的日子写法，去掉钟点） */
function dayGroups(calls: McpCall[]): { day: string; label: string; calls: McpCall[] }[] {
  const out: { day: string; label: string; calls: McpCall[] }[] = []
  for (const c of calls) {
    const d = new Date(c.at)
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
    let g = out[out.length - 1]
    if (!g || g.day !== day) out.push((g = { day, label: when(c.at, { time: true }).replace(/\s*\d{1,2}:\d{2}.*$/, ''), calls: [] }))
    g.calls.push(c)
  }
  return out
}

/** 一天的记录：今天、昨天开着，更早的收着只写几次，点开再看 */
function McpDay(props: { label: string; calls: McpCall[]; open: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(props.open)
  return (
    <section className="mcp-day">
      <button type="button" className="mcp-dh" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Codicon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        {props.label}
        <span>{t('{n} 次', { n: props.calls.length })}</span>
      </button>
      {open && (
        <div className="sa-card mcp-rows" role="list" aria-label={t('{day}的调用', { day: props.label })}>
          {props.calls.map((c, i) => (
            <div key={c.at + ':' + i} role="listitem" className={'mcp-call' + (c.ok ? '' : ' bad')}>
              <span className="mc-tm">{clock(c.at)}</span>
              <span className="mc-who">{c.client ? nameOf(c.client) : t('未知密钥')}</span>
              <span className="mc-tool">{c.tool}</span>
              <span className="mc-what" title={c.ok ? callText(c) : (c.error ?? '')}>
                {callText(c)}
                {c.offline && <span className="mc-off">{t('应用未运行，直接读取文件')}</span>}
              </span>
              <span className="mc-n">{t('{n} 字', { n: c.chars.toLocaleString() })}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
