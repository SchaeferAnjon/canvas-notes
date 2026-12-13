/**
 * 「翻译」在顶栏的那一颗（appPopup，2026-12-12 设计页分工 A「翻译两处各一颗」）：网页栏那颗翻右栏这一页，顶栏这颗翻中间这篇笔记。
 * 翻译对象写这篇的名字和「中间这一栏」，翻成什么和网页那颗同一份设置；大按钮「翻译这篇笔记」把整篇的字交给翻译服务，
 * 译文出在笔记标题下面的译文小卡里（和笔记右键「翻译这一块」同一张卡，不写进文件）。中间这一栏没开笔记时说一句。
 */
import type { EditorDoc } from '@cn/plugin-api'
import type { PluginPopupProps } from '@cn/plugin-api/app'
import { findBlocks, plainOf } from '@cn/plugin-api/format'
import { detectLang, effectiveTarget, LANGS } from '@cn/plugin-api/translate'
import { Codicon } from '@cn/plugin-api/ui'
import { ctx } from './ctx'
import { settingsNow } from './shared'

/** 整篇的正文（去掉 Markdown 记号，一块一段） */
const plainNote = (text: string) =>
  findBlocks(text)
    .map((b) => plainOf(text, b).trim())
    .filter(Boolean)
    .join('\n\n')

/** 「冰岛自驾计划」：路径的最后一段去掉 .md */
const titleOf = (path: string) => path.split('/').pop()!.replace(/\.md$/i, '')

/** 译文小卡挂在这篇第一行下面（编辑器「一段下面显示内容、不写进文件」）；译文用翻译服务翻，原文和「翻成」同一种语言时照网页翻译换一种 */
function translateNote(doc: EditorDoc, text: string) {
  const first = doc.text.indexOf('\n')
  doc.showBelow(
    { from: 0, to: first < 0 ? doc.text.length : first },
    {
      text,
      load: () => ctx().call<string>('selection', { text, target: effectiveTarget(settingsNow().target, detectLang(text)) }),
    },
  )
}

export function TrNotePopup({ onClose, onNotice }: PluginPopupProps) {
  const c = ctx()
  c.useInfo()
  const s = settingsNow()
  const doc = c.editor.visible()
  const path = doc?.path ?? ''
  const set = (patch: Record<string, unknown>) => void c.setSettings(patch).catch((e) => onNotice(c.errText(e)))
  const off = !s.scope.note
  const run = () => {
    if (!doc) return
    const text = plainNote(doc.text)
    onClose()
    translateNote(doc, text)
  }
  return (
    <div className="vtp trp">
      <div className="ps-sec">
        <div className="trp-card" role="group" aria-label="翻译对象">
          <span className="k">
            <Codicon name="file" size={13} />
            笔记
          </span>
          <b className="truncate">{path ? titleOf(path) : '没有打开的笔记'}</b>
          {path && <span className="u truncate">中间这一栏</span>}
        </div>
        <div className="vtp-lang trp-lang">
          <span className="vtp-sel">
            <select aria-label="翻译成" value={LANGS.some((l) => l.code === s.target) ? s.target : ''} onChange={(e) => set({ target: e.currentTarget.value })}>
              {!LANGS.some((l) => l.code === s.target) && <option value="">{s.target}</option>}
              {LANGS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <Codicon name="chevron-down" size={12} className="cv" />
          </span>
        </div>
        {doc && !off && (
          <button type="button" className="ps-big trp-big" onClick={run}>
            翻译这篇笔记
          </button>
        )}
        {off && <div className="ps-dest">笔记翻译已关闭</div>}
      </div>
    </div>
  )
}
