/**
 * 设置 › 对外接口（task-av5t8，方案 46-对外开放MCP；task-4wcw1 起页面在 @cn/agent-access/ui，画布今日同一个）：
 * 这里只接画布笔记自己的：页头、字（画布笔记的表）、日子的写法、「自动化」那一组（深链、命令行运行规则）。主进程在 main/mcp-ext.ts。
 */
import { AccessPage } from '@cn/agent-access/ui'
import { Toggle } from '@cn/design/settings'
import { useEffect, useMemo, useState } from 'react'
import { clock, when } from '../../shared/when'
import { type AutoRuleInfo, listing } from '../base/auto-ipc'
import { useT } from '../i18n'
import type { SettingsProps } from '../Settings'
import { SETTINGS_PAGES } from '../../shared/settings-index'
import { Group, PageHead, Row, useSaid } from './ui'

export function McpSettingsPage(props: SettingsProps) {
  const t = useT()
  const api = useMemo(() => window.cnMcp, [])
  return (
    <>
      <PageHead page={SETTINGS_PAGES.find((p) => p.id === 'mcp')!} />
      <AccessPage
        api={api}
        t={t}
        when={(at) => when(at, { time: true })}
        clock={clock}
        onGoRow={props.onGoRow}
        extra={<McpAuto />}
        note={t('笔记只能读取：搜索、读取章节、查看最近修改、在画布笔记中打开。待办和日程在「读和写」时可以添加、更改和删除，删除前先问你。可联网的 AI 读取剪藏内容时可能受到误导。')}
      />
    </>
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
