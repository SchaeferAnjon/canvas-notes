/**
 * 问框正上方一条提示（样子同子 Agent 那一条，subagents.css）：前面信息图标和字，右边一个动作、一个关闭。
 * 2026-12-17 从画布笔记 AiPanel.tsx 搬来（task-hamet）：
 * - InfoBar：画布笔记升级后的「模型已改为跟随 Claude Code 设置」；
 * - ConfigChanged + useConfigChanged：「配置已更改 · 新对话起生效」（task-yt3kj），画布笔记右栏、画布今日右栏共用。
 */
import { useEffect, useState } from 'react'
import { Icon, useUi } from './context'
import './subagents.css'
import './info-bar.css'

export interface InfoBarProps {
  testId: string
  title?: string
  text: string
  lead?: string
  act: { label: string; testId: string; disabled?: boolean; onClick(): void }
  onClose(): void
  closeId: string
}

export function InfoBar(p: InfoBarProps) {
  const { t } = useUi()
  return (
    <div className="sagents cfg-note" data-testid={p.testId} data-state="info" {...(p.title ? { title: p.title } : {})}>
      <div className="sag-head">
        <span className="sag-sum">
          <Icon name="info" size={12} />
          <span className="sag-hd">{p.text}</span>
          {p.lead && (
            <>
              <span className="sag-dot" aria-hidden="true">
                ·
              </span>
              <span className="sag-lead">{p.lead}</span>
            </>
          )}
        </span>
        <button className="sag-act" data-testid={p.act.testId} disabled={p.act.disabled} onClick={p.act.onClick}>
          {p.act.label}
        </button>
        <button className="sag-ib" data-testid={p.closeId} aria-label={t('关闭')} data-tip={t('关闭')} onClick={p.onClose}>
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  )
}

/**
 * 这段对话开的时候以后，这台电脑上这一家（Claude Code、Codex、Gemini、OpenCode）的配置（规矩、库规则、技能、子 Agent、设置、MCP）改了哪几个：
 * deps 变了（换段对话、答完一问、换了一家）、窗口回到前台时问一次，开着时每 15 秒问一次（主进程只 stat 文件）。
 * 关掉以后，改到的还是那几个文件就不再提示，多改了别的文件再出；files 空着就是不用提示
 */
export function useConfigChanged(ask: () => Promise<string[]>, deps: readonly unknown[]): { files: string[]; close(): void } {
  const [files, setFiles] = useState<string[]>([])
  const [seen, setSeen] = useState('')
  useEffect(() => {
    let live = true
    const check = () => void ask().then((f) => live && setFiles(f), () => undefined)
    check()
    const id = setInterval(check, 15_000)
    window.addEventListener('focus', check)
    return () => {
      live = false
      clearInterval(id)
      window.removeEventListener('focus', check)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  const all = files.join('\n')
  return { files: all === seen ? [] : files, close: () => setSeen(all) }
}

/** 「配置已更改 · 新对话起生效」：悬停写改了哪几个文件，右边「新对话」（在答时灰着）和关闭 */
export function ConfigChanged(p: { files: readonly string[]; busy: boolean; onNew(): void; onClose(): void }) {
  const { t } = useUi()
  return (
    <InfoBar
      testId="ai-cfg-changed"
      title={p.files.join('\n')}
      text={t('配置已更改')}
      lead={t('新对话起生效')}
      act={{ label: t('新对话'), testId: 'ai-cfg-new', disabled: p.busy, onClick: p.onNew }}
      onClose={p.onClose}
      closeId="ai-cfg-close"
    />
  )
}
