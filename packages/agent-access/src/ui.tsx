/**
 * 设置 › 对外接口的界面（task-av5t8 起在画布笔记 renderer/settings/mcp.tsx；task-4wcw1 搬来，画布今日同一个页面，原型 img/mcp.jpg）：
 * 总开关；命令行工具（canvas-today，装上 / 移除，同一行选权限）；调用记录；各家 AI 一行（装上 / 拷贝配置 / 接上，装上后选「只读」「读和写」）。
 * 下面接各软件自己的（画布笔记的「自动化」）。点「查看记录」进记录那一页。
 * 给人看的字是中文原句，由软件交进来的 t 翻（两个软件都用画布笔记的表，apps/notes/scripts/i18n.mjs 扫这个文件）。
 * 主进程那半是 ./settings，预加载是 ./preload（window.cnMcp）。
 */
import { Codicon } from '@cn/design'
import { Group, Row, Sel, Toggle, useSaid } from '@cn/design/settings'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { CLI_CALLER, type CallerId, type CnMcpApi, MCP_CLIENT_NAMES, MCP_CLIENTS, type McpCall, type McpClientId, type McpLevel, type McpRow, type McpView } from './types'
import './ui.css'

type T = (key: string, p?: Record<string, string | number>) => string

export interface AccessPageProps {
  api: CnMcpApi
  t: T
  /** 「今天 18:14」「11月20日」；clock：「18:14」 */
  when(at: number): string
  clock(at: number): string
  /** 链到本软件设置别的那一行（MeetCaption 没装：去软件家族） */
  onGoRow(row: string): void
  /** 「AI 应用」下面接的本软件自己的组（画布笔记：自动化） */
  extra?: ReactNode
  /** 最下面那句：这个软件开放了什么 */
  note: string
}

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** 各家的名字：Claude 桌面版、其他 AI、命令行有中文叫法，其余是专有名 */
function nameOf(id: CallerId, t: T): string {
  if (id === 'claude-desktop') return t('Claude 桌面版')
  if (id === 'other') return t('其他 AI')
  if (id === CLI_CALLER) return t('命令行')
  return MCP_CLIENT_NAMES[id]
}


export function AccessPage(props: AccessPageProps) {
  const [v, setV] = useState<McpView | null>(null)
  const [sub, setSub] = useState<'main' | 'log'>('main')
  const [logFor, setLogFor] = useState<CallerId | 'all'>('all')
  const { api } = props
  useEffect(() => {
    void api.get().then(setV)
    const off = api.onCalled(() => void api.get().then(setV))
    // 窗口重新拿到焦点（去装了 Claude Code、Codex 回来）：再看一下
    const f = () => void api.recheck().then(setV)
    window.addEventListener('focus', f)
    return () => (off(), window.removeEventListener('focus', f))
  }, [api])
  if (sub === 'log') return <AccessLog {...props} client={logFor} onClient={setLogFor} onBack={() => setSub('main')} />
  return v ? <AccessMain {...props} v={v} setV={setV} onLog={(c) => (setLogFor(c), setSub('log'))} /> : null
}

function AccessMain(props: AccessPageProps & { v: McpView; setV(v: McpView): void; onLog(c: CallerId | 'all'): void }) {
  const { t, v, api } = props
  const said = useSaid()
  const [busy, setBusy] = useState<CallerId | null>(null)
  const act = async (id: CallerId, f: () => Promise<McpView>, ok: (v: McpView) => string) => {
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
    void api
      .setOn(on)
      .then(props.setV)
      .catch((e: unknown) => said.say(t('失败：{why}', { why: errText(e) })))
    said.saved(on ? t('已允许其他 AI 连接：未安装的仍无法连接，新安装的默认只读') : t('已关闭：拒绝所有连接，已安装的配置保留'), () => void api.setOn(!on).then(props.setV))
  }
  const copy = async (id: McpClientId) => {
    setBusy(id)
    try {
      await api.copyConfig(id)
      props.setV(await api.get())
      said.say(id === 'claude-desktop' ? t('已拷贝：粘贴到 Claude 桌面版的配置中，完全退出 Claude 后重新打开') : t('已拷贝：粘贴到它的 MCP 设置中，重新打开后生效'))
    } catch (e) {
      said.say(t('失败：{why}', { why: errText(e) }))
    } finally {
      setBusy(null)
    }
  }
  const levelSel = (id: McpClientId | typeof CLI_CALLER, value: McpLevel, name: string) => (
    <Sel<McpLevel>
      label={t('{name}能做到哪', { name })}
      value={value}
      disabled={!v.on || busy === id}
      options={[
        ['read', t('只读')],
        ['read_write', t('读和写')],
      ]}
      onChange={(level) => {
        void api
          .setLevel(id, level)
          .then(props.setV)
          .catch((e: unknown) => said.say(t('失败：{why}', { why: errText(e) })))
        said.saved(level === 'read_write' ? t('{name}可以添加、更改、完成和删除待办；删除前先问你', { name }) : t('{name}只能读取', { name }), () => void api.setLevel(id, value).then(props.setV))
      }}
    />
  )
  // 一页只有一颗黑色主按钮的规矩：这一页的按钮都是普通按钮（designer 复审）
  const btn = (key: CallerId, label: string, onClick: () => void, aria?: string) => (
    <button type="button" className="sa-btn" disabled={!v.on || busy === key} aria-label={aria} onClick={onClick}>
      {label}
    </button>
  )
  const dot = <i className="dot" />

  const row = (r: McpRow) => {
    const name = nameOf(r.id, t)
    const used = r.lastUsed ? t('{when} 使用 · 7 天内调用 {n} 次', { when: props.when(r.lastUsed), n: r.calls7 }) : t('未使用')
    const remove = btn(r.id, r.id === 'claude-desktop' || r.id === 'other' ? t('作废钥匙') : t('断开'), () =>
      void act(r.id, () => api.remove(r.id), () => t('已断开{name}：密钥已作废，再次调用将被拒绝', { name })),
    )
    const level = levelSel(r.id, r.level, name)
    let desc: ReactNode
    let ctl: ReactNode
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
          ctl = btn(r.id, t('重新检测'), () => void act(r.id, () => api.recheck(), (n) => (n.rows.find((x) => x.id === r.id)?.found ? t('已找到{cmd}，可以安装', { cmd }) : t('仍未找到{cmd}命令', { cmd }))))
        } else {
          desc = r.keyed ? t('配置中已不存在（可能被其他程序修改）：点击「安装」重新写入') : t('写入 {path}，新会话生效', { path: r.configPath ?? '' })
          ctl = btn(r.id, t('安装'), () => void act(r.id, () => api.install(r.id), () => t('已安装：已写入{path}；新建{name}会话后可用', { path: r.configPath ?? '', name })))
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
          ctl = btn(r.id, t('拷贝配置'), () => void copy(r.id), t('拷贝 {name} 的配置', { name }))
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
          ctl = btn(r.id, t('接上'), () => void act(r.id, () => api.install(r.id), () => t('已连接：{name}下次启动 AI 时载入画布笔记', { name })))
        }
        break
      case 'other':
        desc = r.keyed ? t('拷过一份配置 · {used}', { used }) : t('粘贴到 Cursor、Zed、OpenCode 等的 MCP 设置；每份配置单独授权，可单独撤销')
        ctl = (
          <>
            {r.keyed && level}
            {btn(r.id, t('拷贝配置'), () => void copy(r.id), t('拷贝 {name} 的配置', { name }))}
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

  const cli = v.cli
  const cliName = t('命令行工具')
  const cliDesc: ReactNode = cli.installed ? (
    <>
      <code className="mcp-cmd">canvas-today</code>
      {' · '}
      {cli.notOnPath ? t('已安装 · {dir} 不在 PATH 中，用完整路径运行', { dir: '~/.local/bin' }) : t('已安装')}
    </>
  ) : cli.elsewhere ? (
    t('{path} 已被其他程序占用', { path: cli.path })
  ) : (
    <>
      <code className="mcp-cmd">canvas-today</code>
      {' · '}
      {t('安装到 {dir}，附 Claude Code 和 Codex 的用法说明', { dir: '~/.local/bin' })}
    </>
  )

  return (
    <div className="mcp-set">
      <div className="sa-card" role="group" aria-label={t('允许其他 AI 连接')}>
        <Row id="mcpOn" label={t('允许其他 AI 连接')} desc={t('仅限本机程序，不开放网络端口')}>
          <Toggle on={v.on} label={t('允许其他 AI 连接')} onChange={setOn} />
        </Row>
        <Row id="mcpCli" label={cliName} desc={cliDesc} dim={!v.on}>
          <>
            {levelSel(CLI_CALLER, cli.level, cliName)}
            {cli.installed
              ? btn(CLI_CALLER, t('移除'), () => void act(CLI_CALLER, () => api.cliRemove(), () => t('已移除 canvas-today 和用法说明')))
              : btn(CLI_CALLER, t('安装'), () => void act(CLI_CALLER, () => api.cliInstall(), () => t('已安装：在终端运行 canvas-today help 查看用法')))}
          </>
        </Row>
        <Row
          id="mcpLog"
          label={t('调用记录')}
          desc={v.calls7 ? (v.failed7 ? t('最近 7 天 {n} 次 · 失败 {m} 次 · 记录仅保存在本机', { n: v.calls7, m: v.failed7 }) : t('最近 7 天 {n} 次 · 记录仅保存在本机', { n: v.calls7 })) : t('最近 7 天无调用 · 仅存储在本机')}
        >
          <button type="button" className="sa-btn" onClick={() => props.onLog('all')}>
            {t('查看记录')}
          </button>
        </Row>
      </div>

      <Group title={t('AI 应用')} label={t('AI 应用')}>
        <div className="mcp-cl">{v.rows.map(row)}</div>
      </Group>
      {!v.on && <p className="sa-note">{t('开关关闭时，已安装的配置保留，调用将被拒绝。')}</p>}

      {props.extra}
      <p className="sa-note">{props.note}</p>
    </div>
  )
}

/** 回给 AI 的那句在记录里说成人话；认不出的照原话（原话都在悬停里） */
function errorSaid(c: McpCall, t: T): string {
  const e = c.error ?? ''
  if (c.code === 'USER_DECLINED') return t('你点了拒绝')
  if (c.code === 'NEEDS_APP') return t('画布今日未运行，且无法启动')
  if (c.code === 'SANDBOXED') return t('被沙盒挡住')
  if (c.code === 'READ_ONLY_ACCESS') return t('这一家只能读取')
  let m: RegExpExecArray | null
  if ((m = /^No section "(.+?)" in this note/.exec(e))) return t('这篇里没有「{section}」一节', { section: m[1]! })
  if ((m = /^No note at "(.+?)"/.exec(e))) return t('库里没有{path}', { path: m[1]! })
  if (c.code === 'BAD_KEY' || /does not recognize this key/.test(e)) return t('密钥无效（曾断开或重新安装）')
  if (c.code === 'ACCESS_OFF' || /is turned off/.test(e)) return t('对外接口关着')
  if (/not running|did not start/.test(e)) return t('画布笔记未运行，且无法启动')
  if (/has not opened a vault|no vault is open/.test(e)) return t('未打开库')
  return e
}

/** 调用记录那一句：搜了什么、读了哪一节、加了几条 */
function callText(c: McpCall, t: T): string {
  const a = c.args as Record<string, string | number | boolean | undefined>
  if (!c.ok) return t('没成：{why}', { why: errorSaid(c, t) })
  const title = c.title ?? String(a.path ?? '')
  const n = c.count ?? c.n ?? 0
  switch (c.tool) {
    case 'search_notes':
      return t('搜索「{q}」 · 返回 {n} 篇', { q: String(a.query ?? ''), n: c.n ?? 0 })
    case 'read_note':
      if (a.outline_only) return t('读《{title}》的目录', { title })
      if (a.section) return t('读《{title}》「{section}」一节', { title, section: String(a.section) })
      if (a.from_line || a.to_line) return t('读《{title}》第 {line} 行起', { title, line: c.line ?? 1 })
      return t('读《{title}》全篇', { title })
    case 'list_recent':
      return t('查看最近 {days} 天修改的笔记 · {n} 篇', { days: Number(a.days ?? 7), n: c.n ?? 0 })
    case 'list_tasks':
      return t('查看待办 · {n} 条', { n })
    case 'list_vaults':
      return t('查看打开过的库 · {n} 个', { n: c.n ?? 0 })
    case 'open_note':
      return t('在画布笔记中打开《{title}》第 {line} 行', { title, line: c.line ?? 1 })
    case 'today_status':
      return t('查看画布今日的状态')
    case 'get_agenda':
      return t('查看日程和空闲时间')
    case 'add_tasks':
      return t('添加 {n} 条待办', { n })
    case 'add_event':
      return t('添加日程')
    case 'update_item':
      return t('更改 1 条')
    case 'complete_task':
      return a.reopen ? t('{n} 条改回未完成', { n }) : a.cancel ? t('{n} 条标为不做', { n }) : t('完成 {n} 条', { n })
    case 'snooze_reminder':
      return t('推迟提醒')
    case 'check_in_habit':
      return a.name ? (a.undo ? t('取消打卡') : t('习惯打卡')) : t('查看习惯')
    case 'delete_items':
      return t('删除 {n} 条', { n })
    case 'undo_change':
      return a.list ? t('查看能撤销的改动') : t('撤销一次改动')
    default:
      return c.tool
  }
}

function AccessLog(props: AccessPageProps & { client: CallerId | 'all'; onClient(c: CallerId | 'all'): void; onBack(): void }) {
  const { t, api } = props
  const [days, setDays] = useState(7)
  const [calls, setCalls] = useState<McpCall[] | null>(null)
  const q = useMemo(() => ({ days, ...(props.client === 'all' ? {} : { client: props.client }) }), [days, props.client])
  useEffect(() => {
    const load = () => void api.calls(q).then(setCalls)
    load()
    return api.onCalled(load)
  }, [q, api])
  return (
    <div className="mcp-set mcp-log">
      <button type="button" className="sa-lnk mcp-back" onClick={props.onBack}>
        <Codicon name="arrow-left" size={12} />
        {t('对外接口')}
      </button>
      <h3 className="mcp-h">{t('调用记录')}</h3>
      <p className="mcp-sub">{t('调用方、时间、工具和返回字数；仅保存在本机')}</p>
      <div className="mcp-filters">
        <Sel<CallerId | 'all'>
          label={t('客户端')}
          value={props.client}
          options={[['all', t('全部 AI')] as const, ...([...MCP_CLIENTS, CLI_CALLER] as CallerId[]).map((id) => [id, nameOf(id, t)] as const)]}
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
        dayGroups(calls, props.when).map((g, gi) => <AccessDay key={g.day} {...props} label={g.label} calls={g.calls} open={gi < 2 || props.client !== 'all' || days === 1} />)
      ) : (
        <div className="sa-card mcp-empty">{calls ? t('此时段无调用记录。安装后，可在 Claude Code 中提问「我的笔记里哪篇写过……」进行测试。') : ''}</div>
      )}
    </div>
  )
}

/** 按天分：今天、昨天、周四、11月20日（when() 的日子写法，去掉钟点） */
function dayGroups(calls: McpCall[], when: (at: number) => string): { day: string; label: string; calls: McpCall[] }[] {
  const out: { day: string; label: string; calls: McpCall[] }[] = []
  for (const c of calls) {
    const d = new Date(c.at)
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
    let g = out[out.length - 1]
    if (!g || g.day !== day) out.push((g = { day, label: when(c.at).replace(/\s*\d{1,2}:\d{2}.*$/, ''), calls: [] }))
    g.calls.push(c)
  }
  return out
}

/** 一天的记录：今天、昨天开着，更早的收着只写几次，点开再看 */
function AccessDay(props: AccessPageProps & { label: string; calls: McpCall[]; open: boolean }) {
  const { t } = props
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
              <span className="mc-tm">{props.clock(c.at)}</span>
              <span className="mc-who">{c.client ? nameOf(c.client, t) : t('未知密钥')}</span>
              <span className="mc-tool">{c.tool}</span>
              <span className="mc-what" title={c.ok ? callText(c, t) : (c.error ?? '')}>
                {callText(c, t)}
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
