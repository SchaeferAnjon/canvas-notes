/**
 * 回答下面等用户的那一排（2026-12-17 从画布笔记 AiPanel.tsx 搬来，task-hamet）：画布笔记右栏、画布今日右栏共用。
 * - 选择题（AskUserQuestion，task-yt3kj）：每个选项一颗按钮，样子照回答下面的快捷回复；几道题各一行，前面写短标题；
 * - 要点头的那一下：「拒绝 · 允许<动作>」两颗按钮（偏好「等点头给两颗按钮」）。
 * 点了等于用户回一句（onAnswer），宿主照平常那样发出去：选项原字，几道题时带上短标题（「格数：9 格」）。
 * 什么时候出由宿主定：最后一条回答、不在答的时候（askOf 取那一步）；用户自己打字回照旧。
 */
import { ChangeBar } from './answer-bar'
import type { AskRisk, AskStep } from './ask'
import { useUi } from './context'
import './ask-bar.css'

export function AskBar({ ask, onAnswer }: { ask: AskStep & { risk: AskRisk }; onAnswer(text: string): void }) {
  const { t } = useUi()
  if (ask.risk === 'question') {
    const qs = ask.choices ?? []
    return (
      <div className="ai-choices" data-testid="ai-ask-choices">
        {qs.map((q, qi) => (
          <div key={qi} className="ai-choice-q" role="group" aria-label={q.header ?? q.question}>
            {qs.length > 1 && <span className="ai-choice-h">{q.header ?? q.question}</span>}
            {q.options.map((o) => (
              <button key={o} type="button" className="cn-ab-btn cn-ab-reply" data-testid="ai-choice" onClick={() => onAnswer(qs.length > 1 ? `${q.header ?? q.question}：${o}` : o)}>
                {o}
              </button>
            ))}
          </div>
        ))}
      </div>
    )
  }
  const yes = { submit: t('允许提交'), login: t('允许登录'), pay: t('允许付款'), upload: t('允许上传'), delete: t('允许删除'), replace: t('允许替换'), move: t('允许移动'), tool: t('允许') }[ask.risk]
  const no = t('拒绝', { ctx: '等点头' })
  return <ChangeBar testId="ai-ask-bar" solid reject={{ label: no, onClick: () => onAnswer(no) }} accept={{ label: yes, onClick: () => onAnswer(yes) }} />
}
