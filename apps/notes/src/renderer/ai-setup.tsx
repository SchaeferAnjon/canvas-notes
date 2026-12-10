/**
 * 一个 AI 都没接上时的三选一卡（task-587os 收口第 2 条，设计页 64-没装ClaudeCode时的AI 第 3 节，原型 proto.html）：
 * 放在 AI 栏空对话里（问候下面），不弹窗、不挡别的操作。三条路各两三步：
 * - 填一个 API Key（推荐，放第一）：选一家 → 粘 Key（先验，认了才存进钥匙串）→ 接上了；
 * - 用这台 Mac 上的模型：找 Ollama、LM Studio → 选一个模型 → 接上了；没找到说清要做什么；
 * - 装 Claude Code：跑官方安装命令（命令原样摆出来）→ 浏览器里登录 → 接上了。
 * 走完在同一张卡里用一句话说清全能模式和梦游（能做什么、花多少、在哪关），不要求点同意（用户定：全能模式和梦游默认开、不拦着）。
 * 画布今日的设置 › AI 也用这一张（home="today"）。
 */
import { Codicon } from '@cn/design'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineId } from '../shared/agent'
import { ANTHROPIC_MODELS, type ModelOption, pickLabel } from '@cn/ai-engines/shared'
import { API_DEFAULT, type ApiId, KEY_SHAPE, type LocalId, preferModel, PROVIDER_NAME, sizeText, SOURCE_LABEL } from '@cn/ai-engines/shared'
import { normalizeDream } from '../shared/dream-settings'
import { EngineLogo } from './engine-logo'
import { useT } from './i18n'
import './ai-setup.css'
import { ipcOn } from './crash/ipc'

type Step =
  | { s: 'pick' }
  | { s: 'provider'; id: ApiId }
  | { s: 'key'; id: ApiId; busy?: boolean; error?: string }
  | { s: 'local'; found: LocalRow[] | null; pick?: string }
  | { s: 'cc'; lines: string[]; state: 'idle' | 'installing' | 'installed' | 'login' | 'failed'; error?: string }
  | { s: 'done'; engine: EngineId; model: string; effort?: string; models: ModelOption[] }

type LocalRow = { id: LocalId; on: boolean; models: { id: string; size?: number }[] }

/** 每家选它时右边那一句（原型「选一家」那一列） */
const providerNote = (id: ApiId, t: ReturnType<typeof useT>) => ({ anthropic: t('Claude，梦游最准'), deepseek: t('便宜，中文好'), openai: t('GPT 系列'), openrouter: t('一个 Key 用多家模型') })[id]
/** 列的顺序照原型：Anthropic、DeepSeek、OpenAI、OpenRouter */
const PROVIDER_ORDER: ApiId[] = ['anthropic', 'deepseek', 'openai', 'openrouter']

/** Haiku 5.5 · Low 判一篇约 0.0021 美元（设计页 42-梦游模型对比实测）：一晚 50 篇约 0.1，第一遍按库里的篇数现算 */
const PER_NOTE = 0.0021
const money = (usd: number) => (usd >= 10 ? `$${Math.round(usd)}` : usd >= 1 ? `$${usd.toFixed(1).replace(/\.0$/, '')}` : `$${Math.max(0.01, usd).toFixed(2).replace(/0$/, '')}`)

/** 步骤条：三格，走到第几步亮几格 */
function Steps(p: { at: 1 | 2 | 3 }) {
  return (
    <div className="aiset-steps" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <i key={i} className={i <= p.at ? 'on' : ''} />
      ))}
    </div>
  )
}

export function SetupCard(props: {
  /** 「开始用」：回到空对话，之前被这张卡挡住的那一问接着发 */
  onDone(): void
  /** 「去设置看看」 */
  onSettings(): void
  /** 画布今日的设置页里用：画布今日自己存选择 */
  home?: 'notes' | 'today'
}) {
  const t = useT()
  const [step, setStep] = useState<Step>({ s: 'pick' })
  const [key, setKey] = useState('')
  const [notes, setNotes] = useState<number | null>(null)
  const [idle, setIdle] = useState(15)
  // 找到了 Claude Code 但运行不了（r172 A7）：说清楚，那一条换成「修复Claude Code」（照它的装法重装一遍）
  const [ccBroken, setCcBroken] = useState(false)
  useEffect(() => {
    void window.cn.aiEngines().then((r) => setCcBroken(!!r.engines.find((e) => e.id === 'claude' && !e.path && e.broken)))
  }, [])

  // 完成卡上梦游那一句要的：库里几篇（第一遍补全库花多少）、闲多久开始梦游
  useEffect(() => {
    if (step.s !== 'done' || props.home === 'today') return
    void window.cn.listNotes().then((l) => setNotes(l.length))
    void window.cn.settings().then((s) => setIdle(normalizeDream((s as { dream?: unknown }).dream).idleMinutes))
  }, [step.s, props.home])

  // 装 Claude Code：安装命令的输出一行行来
  useEffect(() => {
    if (step.s !== 'cc') return
    return ipcOn(window.cn.onAiCcLine, 'cn.onAiCcLine')((line) => setStep((x) => (x.s === 'cc' ? { ...x, lines: [...x.lines, line].slice(-12) } : x)))
  }, [step.s])

  async function findLocal() {
    setStep({ s: 'local', found: null })
    const rows = await window.cn.aiLocal(true)
    const first = rows.find((r) => r.on && r.models.length)
    setStep({ s: 'local', found: rows, ...(first ? { pick: first.models[0]!.id } : {}) })
  }

  async function verify(id: ApiId) {
    setStep({ s: 'key', id, busy: true })
    const r = await window.cn.aiKeySet(id, key)
    if (!r.ok) return setStep({ s: 'key', id, error: r.error })
    setKey('')
    const model = preferModel(
      r.models.map((m) => m.id),
      API_DEFAULT[id].chat,
    )
    // 新装默认 Sonnet 5.5 · Medium（设计页：不用 Opus）
    const effort = id === 'anthropic' ? 'medium' : undefined
    await connect({ engine: id, model, ...(effort ? { effort } : {}) }, r.models)
  }

  async function connect(p: { engine: EngineId; model: string; effort?: string }, models: ModelOption[]) {
    if (props.home !== 'today') await window.cn.aiConnect(p)
    setStep({ s: 'done', engine: p.engine, model: p.model, ...(p.effort ? { effort: p.effort } : {}), models })
  }

  async function install() {
    setStep({ s: 'cc', lines: [], state: 'installing' })
    const r = await window.cn.aiCcInstall(ccBroken ? 'repair' : 'install')
    setStep((x) => (x.s === 'cc' ? (r.ok ? { ...x, state: 'installed' } : { ...x, state: 'failed', error: r.error }) : x))
  }

  async function login() {
    setStep((x) => (x.s === 'cc' ? { ...x, state: 'login' } : x))
    const r = await window.cn.aiCcLogin()
    if (!r.ok) return setStep((x) => (x.s === 'cc' ? { ...x, state: 'installed', error: r.error ?? t('尚未登录：在浏览器中完成登录后再次点击「登录」') } : x))
    // 订阅用户梦游照旧 Sonnet · Medium；AI 对话用 Claude Code 的默认模型
    await connect({ engine: 'claude', model: 'claude-opus-5-5' }, [])
  }

  const back = (
    <button className="aiset-back" onClick={() => setStep({ s: 'pick' })}>
      <Codicon name="chevron-left" size={12} />
      {t('换一种')}
    </button>
  )

  let body: React.ReactNode
  if (step.s === 'pick') {
    body = (
      <>
        <h3>{t('先接上一个 AI')}</h3>
        <p className="aiset-lead" data-testid="setup-lead">{ccBroken ? t('本机的 Claude Code 无法运行，且未找到 Codex、Gemini 或 OpenCode。修复后重试，或选择其他方式连接。') : t('本机未找到 Claude Code、Codex、Gemini 或 OpenCode。选择一种连接，之后可在 设置 › AI 随时更改。')}</p>
        <button className="aiset-opt" data-testid="setup-key" onClick={() => setStep({ s: 'provider', id: 'anthropic' })}>
          <Codicon name="key" size={16} className="ic" />
          <span className="tx">
            <span className="aiset-tt">
              {t('填一个 API Key')}
              <span className="aiset-tag">{t('推荐')}</span>
            </span>
            <span className="aiset-dd">{t('支持 Anthropic、OpenAI、DeepSeek、OpenRouter，按用量付费，约两分钟完成设置')}</span>
          </span>
        </button>
        <button className="aiset-opt" data-testid="setup-local" onClick={() => void findLocal()}>
          <Codicon name="chip" size={16} className="ic" />
          <span className="tx">
            <span className="aiset-tt">{t('使用本机模型')}</span>
            <span className="aiset-dd">{t('Ollama 或 LM Studio：免费，笔记不离开本机；速度较慢，准确度不如云端')}</span>
          </span>
        </button>
        <button className="aiset-opt" data-testid="setup-cc" onClick={() => setStep({ s: 'cc', lines: [], state: 'idle' })}>
          <EngineLogo id="claude" size={16} className="ic" />
          <span className="tx">
            <span className="aiset-tt">{ccBroken ? t('修复 Claude Code') : t('安装 Claude Code')}</span>
            <span className="aiset-dd">{ccBroken ? t('按官方方式重新安装，然后在浏览器中登录') : t('有 Claude 订阅时选择：在此安装，然后在浏览器中登录')}</span>
          </span>
        </button>
        <p className="aiset-foot">
          {t('已安装 Codex、Gemini 或 OpenCode？')}
          <button className="aiset-link" onClick={() => void window.cn.aiEngines(true)}>
            {t('重新检测')}
          </button>
        </p>
      </>
    )
  } else if (step.s === 'provider') {
    body = (
      <>
        {back}
        <Steps at={1} />
        <h3>{t('选一家')}</h3>
        <div role="radiogroup" aria-label={t('选一家')}>
          {PROVIDER_ORDER.map((id) => (
            <button key={id} role="radio" aria-checked={step.id === id} className={'aiset-radio' + (step.id === id ? ' on' : '')} onClick={() => setStep({ s: 'provider', id })}>
              <span className="aiset-dot" />
              <EngineLogo id={id} size={16} />
              <span className="n">{PROVIDER_NAME[id]}</span>
              <span className="s">{providerNote(id, t)}</span>
            </button>
          ))}
        </div>
        <div className="aiset-btns">
          <button className="btn btn-primary btn-sm" data-testid="setup-next" onClick={() => setStep({ s: 'key', id: step.id })}>
            {t('下一步')}
          </button>
        </div>
      </>
    )
  } else if (step.s === 'key') {
    const name = PROVIDER_NAME[step.id]
    body = (
      <>
        <button className="aiset-back" onClick={() => setStep({ s: 'provider', id: step.id })}>
          <Codicon name="chevron-left" size={12} />
          {t('换一家')}
        </button>
        <Steps at={2} />
        <h3 className="aiset-name">
          <EngineLogo id={step.id} size={16} />
          {SOURCE_LABEL[step.id]}
        </h3>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (key.trim() && !step.busy) void verify(step.id)
          }}
        >
          <label className="aiset-field">
            <input type="password" autoFocus value={key} placeholder={KEY_SHAPE[step.id]} aria-label={t('{name}的 API Key', { name })} data-testid="setup-key-input" onChange={(e) => setKey(e.target.value)} spellCheck={false} autoComplete="off" />
          </label>
          <button type="button" className="aiset-link" onClick={() => void window.cn.aiOpenPage(step.id)}>
            {t('前往 {name} 获取 Key', { name })}
            <Codicon name="link-external" size={12} />
          </button>
          <p className="aiset-note">{t('存储在本机钥匙串中，不写入库、不进入 Git、不发送给我们。')}</p>
          {step.error && (
            <p className="aiset-bad" role="alert" data-testid="setup-key-error">
              <Codicon name="error" size={14} className="bic" />
              {step.error.split('\n')[0]}
            </p>
          )}
          <div className="aiset-btns">
            <button type="submit" className="btn btn-primary btn-sm" disabled={!key.trim() || step.busy} data-testid="setup-verify">
              {step.busy ? t('在验证…') : t('验证并用它')}
            </button>
          </div>
        </form>
      </>
    )
  } else if (step.s === 'local') {
    const on = step.found?.filter((r) => r.on && r.models.length) ?? []
    body = (
      <>
        {back}
        {step.found === null ? (
          <p className="aiset-note" data-testid="setup-local-finding">
            <span className="aiset-spin" />
            {t('正在检测 Ollama 和 LM Studio…')}
          </p>
        ) : on.length ? (
          <>
            <Steps at={2} />
            {step.found.map((r) => (
              <p key={r.id} className={r.on && r.models.length ? 'aiset-ok' : 'aiset-note'}>
                {r.on && r.models.length ? <Codicon name="check" size={14} className="okic" /> : null}
                {r.on && r.models.length ? t('{name}开着，有 {n} 个模型', { name: SOURCE_LABEL[r.id], n: r.models.length }) : r.on ? t('{name} 已打开，尚无模型', { name: SOURCE_LABEL[r.id] }) : t('{name} 未打开', { name: SOURCE_LABEL[r.id] })}
              </p>
            ))}
            <div role="radiogroup" aria-label={t('选一个模型')}>
              {on.flatMap((r) =>
                r.models.map((m) => (
                  <button key={`${r.id}/${m.id}`} role="radio" aria-checked={step.pick === m.id} className={'aiset-radio' + (step.pick === m.id ? ' on' : '')} onClick={() => setStep({ ...step, pick: m.id })}>
                    <span className="aiset-dot" />
                    <span className="n">{m.id}</span>
                    <span className="s">{sizeText(m.size)}</span>
                  </button>
                )),
              )}
            </div>
            <div className="aiset-btns">
              <button
                className="btn btn-primary btn-sm"
                disabled={!step.pick}
                data-testid="setup-local-use"
                onClick={() => {
                  const row = on.find((r) => r.models.some((m) => m.id === step.pick))!
                  void connect({ engine: row.id, model: step.pick! }, row.models.map((m) => ({ id: m.id, label: m.id, efforts: [] })))
                }}
              >
                {t('用这个模型')}
              </button>
            </div>
          </>
        ) : (
          <>
            <Steps at={1} />
            <h3>{t('未找到 Ollama 或 LM Studio')}</h3>
            <p className="aiset-lead" data-testid="setup-local-none">
              {t('安装其中一个并保持运行，再点「重新检测」。模型 5 到 10 GB，只需下载一次。')}
            </p>
            <div className="aiset-btns">
              <button className="btn btn-sm" onClick={() => void window.cn.aiOpenPage('ollama')}>
                {t('安装 Ollama')}
                <Codicon name="link-external" size={12} />
              </button>
              <button className="btn btn-sm" onClick={() => void window.cn.aiOpenPage('lmstudio')}>
                {t('安装 LM Studio')}
                <Codicon name="link-external" size={12} />
              </button>
              <button className="btn btn-primary btn-sm" data-testid="setup-local-again" onClick={() => void findLocal()}>
                {t('重新检测')}
              </button>
            </div>
          </>
        )}
      </>
    )
  } else if (step.s === 'cc') {
    body = (
      <>
        {back}
        <Steps at={step.state === 'idle' || step.state === 'installing' || step.state === 'failed' ? 1 : 2} />
        <h3 className="aiset-name">
          <EngineLogo id="claude" size={16} />
          {ccBroken ? t('修复 Claude Code') : t('安装 Claude Code')}
        </h3>
        <p className="aiset-lead">{t('需要 Claude 订阅（Pro 及以上）或 Anthropic 账户。将运行官方安装命令：')}</p>
        <pre className="aiset-code">{'curl -fsSL https://claude.ai/install.sh | bash'}</pre>
        {step.lines.length > 0 && (
          <pre className="aiset-log" data-testid="setup-cc-log">
            {step.lines.join('\n')}
          </pre>
        )}
        {(step.state === 'installed' || step.state === 'login') && (
          <>
            <p className="aiset-note">{t('安装在 ~/.local/bin/claude，无需 Node；之后自动更新。')}</p>
            <p className="aiset-note">{t('登录：会打开浏览器，在 Anthropic 自己的页面登录。')}</p>
          </>
        )}
        {step.error && (
          <p className="aiset-bad" role="alert">
            <Codicon name="error" size={14} className="bic" />
            {step.error}
          </p>
        )}
        <div className="aiset-btns">
          {step.state === 'idle' || step.state === 'failed' ? (
            <button className="btn btn-primary btn-sm" data-testid="setup-cc-install" onClick={() => void install()}>
              {step.state === 'failed' ? t('重新安装') : ccBroken ? t('修复', { ctx: '按钮' }) : t('安装')}
            </button>
          ) : step.state === 'installing' ? (
            <span className="aiset-note">
              <span className="aiset-spin" />
              {t('正在安装…')}
            </span>
          ) : (
            <button className="btn btn-primary btn-sm" data-testid="setup-cc-login" disabled={step.state === 'login'} onClick={() => void login()}>
              {step.state === 'login' ? t('等浏览器里登好…') : t('登录')}
            </button>
          )}
        </div>
      </>
    )
  } else {
    body = <DoneCard step={step} notes={notes} idle={idle} home={props.home ?? 'notes'} onDone={props.onDone} onSettings={props.onSettings} />
  }
  return (
    <div className="aiset" data-testid="ai-setup" data-step={step.s}>
      {body}
    </div>
  )
}

/** 接上了：一家 · 模型；全能模式、梦游各一句（能做什么、花多少、在哪关），不要求点同意 */
function DoneCard(p: { step: Extract<Step, { s: 'done' }>; notes: number | null; idle: number; home: 'notes' | 'today'; onDone(): void; onSettings(): void }) {
  const t = useT()
  const { engine, model, effort, models } = p.step
  const local = engine === 'ollama' || engine === 'lmstudio'
  const label = useMemo(() => pickLabel({ engine, model }, engine === 'anthropic' && !models.length ? ANTHROPIC_MODELS : models), [engine, model, models])
  const dream = (() => {
    if (engine === 'anthropic') {
      const first = p.notes === null ? '' : t('，第一次补全库约{cost}', { cost: money(p.notes * PER_NOTE) })
      return t('空闲 {idle} 分钟后整理收件箱和剪藏、补全双链，使用 Haiku 5.5，按用量计入当前 Key：每晚 50 篇约 {night}{first}。可在 设置 › 梦游 中关闭。', { idle: p.idle, night: money(50 * PER_NOTE), first })
    }
    if (engine === 'claude') return t('空闲 {idle} 分钟后整理收件箱和剪藏、补全双链，使用 Sonnet 5.5，占用订阅额度。可在 设置 › 梦游 中关闭。', { idle: p.idle })
    return t('空闲 {idle} 分钟后整理收件箱和剪藏，使用 {name}，按用量计入当前 Key；补全双链需要 Claude（Claude Code 或 Claude API）。可在 设置 › 梦游 中关闭。', { idle: p.idle, name: SOURCE_LABEL[engine as ApiId] ?? engine })
  })()
  return (
    <>
      <Steps at={3} />
      <p className="aiset-ok aiset-done" data-testid="setup-done">
        <Codicon name="check" size={14} className="okic" />
        <b>{t('已连接：')}</b>
        <EngineLogo id={engine} size={16} />
        <span>{label}</span>
      </p>
      <p className="aiset-lead">{p.home === 'today' ? t('画布今日的拆步、排时间、认时间用它。') : t('之后默认使用；各功能使用的引擎可在 设置 › AI 中更改。')}</p>
      {p.home === 'notes' &&
        (local ? (
          <>
            <p className="aiset-info">
              <Codicon name="info" size={14} className="iic" />
              <span>{t('本机模型只聊天、做小活，不动手改笔记（9B 到 12B 的模型调工具不稳）。')}</span>
            </p>
            <p className="aiset-info">
              <Codicon name="info" size={14} className="iic" />
              <Head text={t('梦游不支持本机模型：本机模型判断双链的准确率为 50%–64%（云端约 97%）。如需梦游，请添加 API Key 或安装 Claude Code。')} />
            </p>
            <p className="aiset-info">
              <Codicon name="info" size={14} className="iic" />
              <span>{t('一问大约 10 到 80 秒，这段时间风扇会转。')}</span>
            </p>
          </>
        ) : (
          <>
            <p className="aiset-info" data-testid="setup-omni">
              <Codicon name="workspace-trusted" size={14} className="iic" />
              <Head text={t('全能模式已开启：AI 可读写本机文件、运行命令、联网，不再逐步确认。可随时用 AI 栏底部的开关关闭。')} />
            </p>
            <p className="aiset-info" data-testid="setup-dream">
              <Codicon name="wand" size={14} className="iic" />
              <Head text={t('梦游开着：{what}', { what: dream })} />
            </p>
          </>
        ))}
      <div className="aiset-btns">
        <button
          className="btn btn-primary btn-sm"
          data-testid="setup-start"
          onClick={() => {
            if (p.home === 'notes') {
              void window.cn.aiIntroSeen('ai')
              if (!local) void window.cn.aiIntroSeen('dream')
            }
            p.onDone()
          }}
        >
          {t('开始用')}
        </button>
        <button className="btn btn-sm" onClick={p.onSettings}>
          {t('打开设置')}
        </button>
      </div>
    </>
  )
}

/** 一句话，第一个冒号前那截加粗（「全能模式开着：…」「Full access is on: …」）：整句是一个模板，不拼句子 */
function Head({ text }: { text: string }) {
  const m = /^(.+?)([：:]\s?)([\s\S]*)$/.exec(text)
  if (!m) return <span>{text}</span>
  return (
    <span>
      <b>{m[1]}</b>
      {m[2]}
      {m[3]}
    </span>
  )
}

/**
 * 问 AI 时 Claude Code 没登录（首次问AI引导登录）：右栏那一问的回答处换成这张卡，样子照上手卡（.aiset）。
 * 一句说明 +「用Claude会员登录」（跑 claude auth login --claudeai，授权页在系统浏览器里开）；登好调 onDone，接着把刚才那句发出去。
 * 没装 Claude Code（mode="install"）：先照上手卡跑官方安装命令，装好看登没登过，没登过换成登录那一步；
 * 装了运行不了（mode="repair"，r172 A7）：同一条路，按钮是「修复」（照它的装法重装一遍）。
 */
export function LoginCard(props: { mode: 'login' | 'install' | 'repair'; onDone(): void; onSwitch?(): void; live?: boolean }) {
  const t = useT()
  const [mode, setMode] = useState(props.mode)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [lines, setLines] = useState<string[]>([])
  // 点了「取消」：登录那边返回没登好时回到原样，不出「还没登好」
  const canceled = useRef(false)

  useEffect(() => {
    if (mode === 'login') return
    return ipcOn(window.cn.onAiCcLine, 'cn.onAiCcLine')((line) => setLines((l) => [...l, line].slice(-12)))
  }, [mode])

  const finish = () => {
    setState('done')
    props.onDone()
  }

  async function login() {
    setError(null)
    canceled.current = false
    setState('busy')
    // 在终端里登过了（或者别处登好了）：不用再开浏览器
    if ((await window.cn.aiCcStatus()).loggedIn) return finish()
    const r = await window.cn.aiCcLogin()
    if (r.ok) return finish()
    if (canceled.current && !r.error) return setState('idle')
    setState('failed')
    setError(r.error ?? t('尚未登录：在浏览器中完成登录后，再次点击「用 Claude 会员登录」'))
  }

  async function install() {
    setError(null)
    setLines([])
    setState('busy')
    const r = await window.cn.aiCcInstall(mode === 'repair' ? 'repair' : 'install')
    if (!r.ok) {
      setState('failed')
      return setError(r.error)
    }
    if ((await window.cn.aiCcStatus()).loggedIn) return finish()
    setMode('login')
    setState('idle')
  }

  const head = mode === 'install' ? t('本机未安装 Claude Code') : mode === 'repair' ? t('Claude Code 已安装但无法运行') : t('Claude Code 尚未登录')
  // 不是最后一轮（后面又问过）：收成 AI 出错那一行，不带按钮（一屏只留最新那张能点，设计复审）
  if (props.live === false && state !== 'busy')
    return (
      <div className="aierr" data-testid="ai-login-past">
        <div className="t">
          <Codicon name="error" size={12} className="ic" />
          <span>{head}</span>
        </div>
      </div>
    )
  const bad = error && (
    <p className="aiset-bad" role="alert">
      <Codicon name="error" size={14} className="bic" />
      {error.split('\n')[0]}
    </p>
  )
  const switchBtn = props.onSwitch && state !== 'busy' && state !== 'done' && (
    <button className="btn btn-sm" data-testid="login-switch" onClick={props.onSwitch}>
      <Codicon name="arrow-swap" size={14} />
      {t('换一家')}
    </button>
  )
  return (
    <div className="aiset aiset-login" data-testid="ai-login" data-mode={mode} data-state={state}>
      <h3 className="aiset-name">
        <EngineLogo id="claude" size={16} />
        {head}
      </h3>
      {mode !== 'login' ? (
        <>
          <p className="aiset-lead">{mode === 'repair' ? t('按官方方式重新安装，安装后自动发送刚才的消息。将运行：') : t('需要 Claude 会员：安装并在浏览器中登录后，自动发送刚才的消息。将运行官方安装命令：')}</p>
          <pre className="aiset-code">{'curl -fsSL https://claude.ai/install.sh | bash'}</pre>
          {lines.length > 0 && (
            <pre className="aiset-log" data-testid="login-install-log">
              {lines.join('\n')}
            </pre>
          )}
          {bad}
          <div className="aiset-btns">
            {/* 在装：同一颗按钮转圈（不灰掉：字要看得清，点不了） */}
            <button className="btn btn-primary btn-sm" data-testid="login-install" aria-busy={state === 'busy' || undefined} onClick={() => state !== 'busy' && void install()}>
              {state === 'busy' ? <span className="aiset-spin" /> : <Codicon name={mode === 'repair' ? 'tools' : 'cloud-download'} size={14} />}
              {state === 'busy' ? (mode === 'repair' ? t('在修…') : t('正在安装…')) : state === 'failed' ? (mode === 'repair' ? t('再修一次') : t('重新安装')) : mode === 'repair' ? t('修复', { ctx: '按钮' }) : t('安装 Claude Code')}
            </button>
            {switchBtn}
          </div>
        </>
      ) : state === 'done' ? (
        <p className="aiset-ok" data-testid="login-done">
          <Codicon name="check" size={14} className="okic" />
          {t('已登录，发送刚才的消息')}
        </p>
      ) : (
        <>
          <p className="aiset-lead">{t('使用 Claude 会员账户（Pro、Max）登录，登录后自动发送刚才的消息。')}</p>
          <p className="aiset-note">{t('会打开浏览器，在 Anthropic 自己的页面登录。')}</p>
          {bad}
          <div className="aiset-btns">
            <button className="btn btn-primary btn-sm" data-testid="login-go" aria-busy={state === 'busy' || undefined} onClick={() => state !== 'busy' && void login()}>
              {state === 'busy' ? <span className="aiset-spin" /> : <EngineLogo id="claude" size={14} />}
              {state === 'busy' ? t('等浏览器里登好…') : t('用 Claude 会员登录')}
            </button>
            {state === 'busy' ? (
              <button
                className="btn btn-sm"
                data-testid="login-cancel"
                onClick={() => {
                  canceled.current = true
                  void window.cn.aiCcLoginCancel()
                }}
              >
                <Codicon name="close" size={14} />
                {t('取消')}
              </button>
            ) : (
              switchBtn
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** 第一次开 AI（命令行用户没走上手卡）：一句话说明全能模式，不拦着；点「知道了」不再出 */
export function AiIntro(p: { onSeen(): void }) {
  const t = useT()
  return (
    <div className="aiset-intro" data-testid="ai-intro">
      <Codicon name="workspace-trusted" size={14} className="iic" />
      <Head text={t('全能模式已开启：AI 可读写本机文件、运行命令、联网，不再逐步确认。可随时用输入框底部的开关关闭。')} />
      <button className="aiset-link" onClick={p.onSeen}>
        {t('好')}
      </button>
    </div>
  )
}
