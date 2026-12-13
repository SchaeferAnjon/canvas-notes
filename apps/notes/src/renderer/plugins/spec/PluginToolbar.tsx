/**
 * 顶栏上别人的插件的图标（清单 contributes.toolbar）：点了跑它的命令，或在图标下面开它的小窗（插件自己的网页，PluginPage）。
 * 这是核心线先放的最简单的一排（搜索框右边、「隐藏右栏」左边，只排开着的插件，放不下不收）：顶栏线照设计页排（固定、拼图、三种位置）时整块换掉，
 * 数据用 store 的 useToolbarItems，小窗用这里的 ToolbarPopup。
 */
import { Codicon } from '@cn/design'
import { useEffect, useRef, useState } from 'react'
import { type ToolbarItem, useToolbarItems } from './store'
import { PluginPage } from './PluginPage'

/** 插件的小窗：340 宽，挂在图标下 4、右边和图标对齐（同网页栏插件小窗）；Esc、点外面收起 */
export function ToolbarPopup(props: { item: ToolbarItem; anchor: DOMRect; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(120)
  useEffect(() => {
    // 点小窗外面收起；点的是它的图标（图标自己开关）、或是插件这时弹的框（用的那一刻问一句）不算
    const down = (e: MouseEvent) => {
      const t = e.target as Element
      if (box.current?.contains(t) || t.closest?.(`[data-toolbar-item="${props.item.plugin.id}/${props.item.id}"]`) || t.closest?.('.trash-scrim')) return
      props.onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    document.addEventListener('mousedown', down, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', down, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [props])
  const left = Math.max(8, Math.min(window.innerWidth - 348, props.anchor.right - 340))
  return (
    <div ref={box} className="pls-pop" role="dialog" aria-label={props.item.title} style={{ left, top: props.anchor.bottom + 4 }} data-plugin-popup={props.item.plugin.id}>
      <PluginPage plugin={props.item.plugin} url={props.item.popup!} onDisabled={props.onClose} onHeight={(x) => setH(Math.max(80, Math.min(600, x)))} height={h} />
    </div>
  )
}

export function PluginToolbar() {
  const items = useToolbarItems()
  const [open, setOpen] = useState<{ item: ToolbarItem; anchor: DOMRect } | null>(null)
  if (!items.length) return null
  return (
    <>
      {items.map((it) => {
        const key = `${it.plugin.id}/${it.id}`
        return (
          <button
            key={key}
            type="button"
            className="tb-btn"
            data-toolbar-item={key}
            aria-label={it.title}
            aria-expanded={open?.item.plugin.id === it.plugin.id && open.item.id === it.id}
            data-tip={it.title}
            data-side="below"
            onClick={(e) => {
              if (it.command) return window.cnPluginSpec.runCommand(it.plugin.id, it.command)
              const r = e.currentTarget.getBoundingClientRect()
              setOpen((o) => (o?.item.plugin.id === it.plugin.id && o.item.id === it.id ? null : { item: it, anchor: r }))
            }}
          >
            {it.plugin.icon ? <img src={it.plugin.icon} width={18} height={18} alt="" /> : <Codicon name="extensions" />}
          </button>
        )
      })}
      {open && <ToolbarPopup item={open.item} anchor={open.anchor} onClose={() => setOpen(null)} />}
    </>
  )
}
