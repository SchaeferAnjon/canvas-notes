import { composing } from '../../ime'
/**
 * 翻译 › 设置 › 翻译服务（照 Fable 那份翻译设计的「翻译服务」页）：选择方式（指定一家 / 自动切换）、六家一家一行（状态、登录方法、安装方法、填写 Key，
 * 自动切换时上移下移排先后）、模型（只在 设置 › AI 改，这里跳过去）、测试翻译。网页翻译、视频字幕翻译、笔记和 PDF 的译文小卡都用这一家。
 * Key 只在主进程：这里只拿得到「有没有、最后 4 位」。
 */
import { Codicon } from '@cn/design'
import { Group, Lnk, Row, Seg, useSaid } from '@cn/design/settings'
import { useEffect, useRef, useState } from 'react'
import { openSettingsAt } from '../../settings/jump'
import {
  API_PAGES,
  type EngineStatus,
  errorTitle,
  HOW_INSTALL,
  HOW_LOGIN,
  normalizeTranslate,
  STATE_TEXT,
  type TrEngineId,
  type TrError,
} from '../../../shared/plugins/translate'
import type { PluginInfo } from '../../../shared/plugins'
import { errText, webHost } from '../host'
import { EngineLogo, type EnginesInfo, focusRow, ID, useEngines } from './shared'

const STATE_COLOR: Record<EngineStatus['state'], string> = {
  ok: 'var(--green)',
  login: 'var(--yellow)',
  missing: 'var(--t3)',
  nokey: 'var(--t3)',
  badkey: 'var(--red)',
  nobalance: 'var(--red)',
  badmodel: 'var(--red)',
}

type TestResult = { run: true } | { ok: true; ms: number; text: string; who?: string } | { ok: false; ms: number; error: TrError }

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`

export function EnginePane({ info, onChange, onNotice }: { info: PluginInfo; onChange(patch: Record<string, unknown>): void; onNotice(t: string): void }) {
  const s = normalizeTranslate(info.settings)
  const said = useSaid()
  const [engines, setEngines, reload] = useEngines(true, [s.engineMode, s.pick, s.engineOrder.join()])
  const [open, setOpen] = useState<{ id: TrEngineId; how?: boolean } | null>(focusRow.id ? { id: focusRow.id, how: focusRow.how } : null)
  const [tryRes, setTryRes] = useState<TestResult | null>(null)

  useEffect(() => {
    focusRow.id = null
  }, [])

  const list = engines?.list ?? []
  const none = engines?.blocked?.code === 'none' ? engines.blocked : null
  const current = engines?.current ?? null
  const picked = s.engineMode === 'pick' ? list.find((e) => e.id === s.pick) : undefined

  /** 自动切换时换先后：往上挪一格、往下挪一格 */
  function move(id: TrEngineId, by: -1 | 1) {
    const order = [...s.engineOrder]
    const i = order.indexOf(id)
    const j = i + by
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j]!, order[i]!]
    onChange({ engineOrder: order })
    said.saved('翻译服务的顺序已更改', () => onChange({ engineOrder: s.engineOrder }))
  }

  return (
    <>
      {none && (
        <div className="trs-none">
          <NoneBox reason={none.raw} onKey={() => setOpen({ id: 'deepseek' })} onHow={() => setOpen({ id: 'claude', how: true })} />
        </div>
      )}
      <Group title="选择方式">
        <Row id="trMode" label="选择方式" desc={s.engineMode === 'auto' ? '从上到下用第一家可用的；出错时换下一家' : '只用选中的那一家；出错时不换别家'}>
          <Seg
            label="选择方式"
            value={s.engineMode}
            options={[
              ['pick', '指定一家'],
              ['auto', '自动切换'],
            ]}
            onChange={(x) => {
              onChange({ engineMode: x })
              said.saved(x === 'auto' ? '翻译服务：自动切换' : '翻译服务：指定一家', () => onChange({ engineMode: s.engineMode }))
            }}
          />
        </Row>
      </Group>
      <Group title="翻译服务">
        <div className="trs-list" role={s.engineMode === 'pick' ? 'radiogroup' : 'list'} aria-label="翻译服务">
          {list.map((e, i) => (
            <EngineRow
              key={e.id}
              e={e}
              n={i + 1}
              last={i === list.length - 1}
              mode={s.engineMode}
              picked={s.pick === e.id}
              current={current === e.id}
              open={open?.id === e.id ? open : null}
              // 换了一家：上一家选的模型、想多久不带过去（默认的 Claude Code · Opus 5.5 · High 换成 OpenCode 时别把 Opus 交给它）
              onPick={() => {
                if (e.id === s.pick) return
                onChange({ pick: e.id, pickModel: '', pickEffort: '' })
                said.saved(`翻译服务：${e.name}`, () => onChange({ pick: s.pick, pickModel: s.pickModel ?? '', pickEffort: s.pickEffort ?? '' }))
              }}
              onOpen={(how) => setOpen(open?.id === e.id ? null : { id: e.id, how })}
              onMove={(by) => move(e.id, by)}
              onStatuses={(l) => setEngines({ ...(engines as EnginesInfo), list: l })}
              reload={reload}
              onNotice={onNotice}
            />
          ))}
        </div>
      </Group>
      {picked?.kind === 'cli' && (
        <Group title="模型">
          {/* 模型和思考深度只在 设置 › AI 那一行改（同一份，task-m55m7），这里写现在用的、跳过去 */}
          <Row id="trModel" label="模型和思考深度" desc={engines?.label ?? picked.name} info more={<Lnk onClick={() => openSettingsAt('fTrans')}>在设置 › AI 中修改</Lnk>} />
        </Group>
      )}
      <Group title="测试">
        <Row id="trTry" label="测试翻译" desc="用现在的设置翻译「eigenvalue」，看哪家回答、用时多少" more={tryRes && <ResultLine r={tryRes} what={(t) => `${t.who} · ${secs(t.ms)} · eigenvalue → ${t.text}`} />}>
          <button
            type="button"
            className="sa-btn"
            disabled={tryRes !== null && 'run' in tryRes}
            onClick={async () => {
              setTryRes({ run: true })
              const r = await window.cnPlugins.call<{ ok: true; ms: number; text: string; label: string } | { ok: false; ms: number; error: TrError }>(ID, 'tryOne').catch(
                (e) => ({ ok: false as const, ms: 0, error: { code: 'other' as const, raw: errText(e) } }),
              )
              setTryRes(r.ok ? { ok: true, ms: r.ms, text: r.text, who: r.label } : r)
              reload()
            }}
          >
            测试
          </button>
        </Row>
      </Group>
    </>
  )
}

/** 都不能用时最上面那块（和网页菜单里的失败说明块一个样子） */
function NoneBox({ reason, onKey, onHow }: { reason: string; onKey(): void; onHow(): void }) {
  return (
    <div className="tr-callout" role="alert" aria-label="现在没有能翻的">
      <span className="ic">
        <Codicon name="error" size={16} />
      </span>
      <div className="tr-callout-body">
        <b>现在没有能翻的</b>
        <p>{`${reason.replace(/。?$/, '。')}最快：填写 DeepSeek Key，约 1 分钟。`}</p>
        <div className="acts">
          <button type="button" className="btn btn-sm btn-primary" onClick={onKey}>
            填写 DeepSeek Key
          </button>
          <button type="button" className="btn btn-sm" onClick={onHow}>
            如何安装 Claude Code
          </button>
        </div>
      </div>
    </div>
  )
}

function ResultLine({ r, what }: { r: TestResult; what(t: { ms: number; text: string; who?: string }): string }) {
  if ('run' in r)
    return (
      <div className="trs-res">
        <Codicon name="loading" size={12} className="spin" />
        在试…
      </div>
    )
  return (
    <div className="trs-res" role="status">
      <i style={{ background: r.ok ? 'var(--green)' : 'var(--red)' }} />
      {r.ok ? what(r) : errorTitle(r.error)}
    </div>
  )
}

function EngineRow(props: {
  e: EngineStatus
  n: number
  last: boolean
  mode: 'auto' | 'pick'
  picked: boolean
  current: boolean
  open: { id: TrEngineId; how?: boolean } | null
  onPick(): void
  onOpen(how?: boolean): void
  onMove(by: -1 | 1): void
  onStatuses(l: EngineStatus[]): void
  reload(): void
  onNotice(t: string): void
}) {
  const { e, mode } = props
  const api = e.kind === 'api'
  const cli = e.kind === 'cli' ? (e.id as keyof typeof HOW_LOGIN) : null
  const link = cli && e.state === 'login' ? '登录方法' : cli && e.state === 'missing' ? '安装方法' : api ? (e.keyTail ? '更换 Key' : '填写 Key') : null
  const dis = mode === 'pick' && e.state !== 'ok'
  return (
    <>
      <div
        className={'trs-row' + (props.current ? ' on' : '')}
        role={mode === 'pick' ? 'radio' : 'listitem'}
        aria-checked={mode === 'pick' ? props.picked : undefined}
        aria-label={e.name}
        data-dis={dis || undefined}
        onClick={mode === 'pick' ? props.onPick : undefined}
      >
        {mode === 'auto' ? <span className="n num">{props.n}</span> : <span className={'rd' + (props.picked ? ' on' : '')} />}
        <span className="lg">
          <EngineLogo id={e.id} />
        </span>
        <span className="nmw">
          <b>{e.name}</b>
          <span className="sub">{api ? 'API' : '本机命令行'}</span>
        </span>
        <span className="sp" />
        {props.current && <span className="trs-tag">使用中</span>}
        <span className="stt">
          <i style={{ background: STATE_COLOR[e.state] }} />
          {STATE_TEXT[e.state]}
          {e.keyTail && <span className="mono"> · ••••{e.keyTail}</span>}
        </span>
        {link && (
          <button
            type="button"
            className="tr-lnk"
            onClick={(ev) => {
              ev.stopPropagation()
              props.onOpen(!api)
            }}
          >
            {link}
          </button>
        )}
        {mode === 'auto' && (
          <span className="trs-mv">
            <button type="button" className="iconbtn" aria-label={`${e.name} 上移`} disabled={props.n === 1} onClick={() => props.onMove(-1)}>
              <Codicon name="chevron-up" size={14} />
            </button>
            <button type="button" className="iconbtn" aria-label={`${e.name} 下移`} disabled={props.last} onClick={() => props.onMove(1)}>
              <Codicon name="chevron-down" size={14} />
            </button>
          </span>
        )}
      </div>
      {props.open && (api ? <KeyBox e={e} onStatuses={props.onStatuses} reload={props.reload} onNotice={props.onNotice} /> : cli && <HowBox cli={cli} install={e.state === 'missing'} onNotice={props.onNotice} />)}
    </>
  )
}

function HowBox({ cli, install, onNotice }: { cli: keyof typeof HOW_LOGIN; install: boolean; onNotice(t: string): void }) {
  const h = install ? HOW_INSTALL[cli] : HOW_LOGIN[cli]
  return (
    <div className="trs-box">
      <p className="note">{h.text}</p>
      <div className="trs-kin">
        <code className="inp">{h.cmd}</code>
        <button type="button" className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(h.cmd).then(() => onNotice('已拷贝命令'))}>
          <Codicon name="copy" size={12} />
          复制
        </button>
      </div>
    </div>
  )
}

/** API 那一行展开：没 Key 时输入框 + 存好；有 Key 时只读显示最后 4 位 + 删掉；测试连接 */
function KeyBox({ e, onStatuses, reload, onNotice }: { e: EngineStatus; onStatuses(l: EngineStatus[]): void; reload(): void; onNotice(t: string): void }) {
  const [draft, setDraft] = useState('')
  const [test, setTest] = useState<TestResult | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = e.id as 'deepseek' | 'zhipu'
  const has = !!e.keyTail
  useEffect(() => {
    if (!has) input.current?.focus()
  }, [has])

  async function save() {
    try {
      onStatuses(await window.cnPlugins.call<EngineStatus[]>(ID, 'setKey', e.id, draft))
      setDraft('')
      setTest(null)
      reload()
      // 网页那边一开就不能用的：现在有能用的了，再查一次
      const h = webHost()
      const pg = h?.page()
      if (h && pg) h.command(pg.wcId, ID, 'retryIfBlocked')
    } catch (err) {
      onNotice(errText(err))
    }
  }

  async function runTest() {
    setTest({ run: true })
    const r = await window.cnPlugins.call<{ ok: true; ms: number; text: string } | { ok: false; ms: number; error: TrError }>(ID, 'testKey', e.id).catch((err) => ({
      ok: false as const,
      ms: 0,
      error: { code: 'other' as const, raw: errText(err) },
    }))
    setTest(r.ok ? { ok: true, ms: r.ms, text: r.text } : r)
    reload()
  }

  const failText = (err: TrError) =>
    err.code === 'bad-key'
      ? `Key 无效（${/\b(401|403)\b/.exec(err.raw)?.[1] ?? 401}），请到 ${e.name} 检查是否拷贝完整`
      : err.code === 'no-balance'
        ? `余额不够（${/\b402\b/.test(err.raw) ? 402 : /1113/.test(err.raw) ? 1113 : 402}）`
        : err.code === 'timeout'
          ? '连不上，10 秒没回应'
          : err.code === 'network'
            ? `连不上：${err.raw}`
            : errorTitle(err)

  return (
    <div className="trs-box" aria-label={`${e.name} 的 API Key`}>
      <div className="trs-kin">
        {has ? (
          <>
            <span className="inp ro" aria-label="已保存的 Key">
              ••••••••••••{e.keyTail}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                try {
                  onStatuses(await window.cnPlugins.call<EngineStatus[]>(ID, 'clearKey', e.id))
                  setTest(null)
                  reload()
                } catch (err) {
                  onNotice(errText(err))
                }
              }}
            >
              删除
            </button>
          </>
        ) : (
          <>
            <input
              ref={input}
              className="inp"
              aria-label={`${e.name} 的 API Key`}
              placeholder={`粘贴 ${e.name} 的 API Key`}
              value={draft}
              autoComplete="off"
              spellCheck={false}
              onChange={(ev) => setDraft(ev.target.value)}
              onKeyDown={(ev) => !composing(ev) && ev.key === 'Enter' && draft.trim() && void save()}
            />
            <button type="button" className="btn btn-sm btn-primary" disabled={!draft.trim()} onClick={() => void save()}>
              保存
            </button>
          </>
        )}
        <button type="button" className="btn btn-sm" disabled={!has || (test !== null && 'run' in test)} onClick={() => void runTest()}>
          测试连接
        </button>
      </div>
      <p className="note">
        存储在本机钥匙串中，不保存到库和 Git；此处只显示最后 4 位。
        <button type="button" className="tr-lnk" onClick={() => webHost()?.open(API_PAGES[id].key, true)}>
          {`前往 ${e.name} 获取 Key`}
          <Codicon name="link-external" size={11} />
        </button>
      </p>
      {test &&
        ('run' in test ? (
          <div className="trs-res">
            <Codicon name="loading" size={12} className="spin" />{`在连${e.name}…`}
          </div>
        ) : test.ok ? (
          <div className="trs-res" role="status">
            <i style={{ background: 'var(--green)' }} />
            能用 · {secs(test.ms)} · eigenvalue → {test.text}（{e.name}）
          </div>
        ) : (
          <div className="trs-res" role="status">
            <i style={{ background: 'var(--red)' }} />
            {failText(test.error)}
            {test.error.code === 'no-balance' && (
              <button type="button" className="tr-lnk" onClick={() => webHost()?.open(API_PAGES[id].billing, true)}>
                去充值
                <Codicon name="link-external" size={11} />
              </button>
            )}
          </div>
        ))}
    </div>
  )
}
