/**
 * 插件设置整页里「快捷键」那几行（视频、翻译、书签管家共用一份，task-0cdg7）：和 设置 › 快捷键 同一套
 * （useKeySlots 列键、useKeyRecorder 点键位录新键、撞了说撞了谁、能对调），改了两边一样；固定的键（⌥V、⌥K ⌥J ⌥L）只写出来。
 * row 是 设置 › 快捷键 里那一行的 id（命令表里的是 k-cmd-<命令 id>），这一行在别处没有时不画。
 * 每一行的 data-row 是「<prefix>-<row>」：视频、翻译用默认的 vt（它们的 e2e 和设置搜索认这个），书签管家传 bk
 */
import { Row } from '@cn/design/settings'
import { useKeyRecorder, useKeySlots } from '../settings/keys'

export function useKeyRows(prefix = 'vt') {
  const slots = useKeySlots('')
  // 速记的全局键不在这几行里：用不到改软件设置那一份
  const rec = useKeyRecorder({ settings: undefined as never, onChange: () => Promise.reject(new Error('速记键不在这里改')) }, slots)
  return (row: string, desc?: string) => {
    const s = slots.find((x) => x.row === row)
    if (!s) return null
    return (
      <Row key={row} id={`${prefix}-${row}`} label={s.label} desc={desc ?? s.desc} more={rec.more(s)}>
        {rec.button(s)}
      </Row>
    )
  }
}
