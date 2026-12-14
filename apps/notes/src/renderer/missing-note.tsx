/**
 * 要打开的笔记不在（task-a7qv9）：以前标签里一片空白（读文件失败没人接）。现在标签里换成这一屏：
 * 读 PDF 的配对笔记还没建时「暂无笔记」+ 那份 PDF +「新建」，别的「找不到此文件」+ 路径 +「新建」；文件在却读不了写原因。
 * 移走了的不到这里：NoteTab 先问主进程（note:locate），打开新位置、底部说一句。
 * 「新建」和 ParaRead 带 create=1 跳过来时走同一个 createMissing：配对笔记走主进程 note:createPaired（新建配对笔记只有这一处，
 * PDF 右键「在白板中打开笔记」也用它），别的走 note:create（和别处新建笔记同一处）
 */
import { Codicon } from '@cn/design'
import { titleOf } from '../shared/layout'
import type { FileWhere } from '../shared/locate-file'
import { useEffect, useRef, useState } from 'react'
import { useT } from './i18n'

export type MissingNote = Extract<FileWhere, { at: 'missing' }>

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/** 新建这一篇，返回建好的路径：配对笔记走 window.cn.createPairedNote（新建配对笔记只有这一处），别的空一篇只有标题 */
export async function createMissing(m: MissingNote): Promise<string> {
  if (m.pdf) return (await window.cn.createPairedNote(m.pdf)).path
  const name = titleOf(m.create)
  return window.cn.createNote(dirOf(m.create), name, `# ${name}\n`)
}

/** 这一份打不开时中间那一屏：笔记、PDF、HTML 同一个样子（空状态：图标 32、标题 13/500、路径 12、最多一颗「新建」，只有笔记能新建） */
export function MissingFileView(props: { state: MissingNote | { at: 'error' }; path: string; onCreate?: () => void }) {
  const t = useT()
  const m = props.state
  const paired = m.at === 'missing' && m.pdf
  const icon = m.at === 'error' ? 'error' : paired || /\.pdf$/i.test(props.path) ? 'file-pdf' : /\.html?$/i.test(props.path) ? 'file-code' : 'file'
  return (
    <div className="note-missing" data-testid="note-missing" data-state={m.at === 'error' ? 'error' : paired ? 'paired' : 'missing'}>
      <Codicon name={icon} size={32} className="nm-ic" />
      <b className="nm-t">{m.at === 'error' ? t('无法打开此文件') : paired ? t('暂无笔记') : t('找不到此文件')}</b>
      <p className="nm-p">{paired ? m.pdf : props.path}</p>
      {m.at === 'missing' && props.onCreate && (
        <button type="button" className="btn btn-primary nm-new" onClick={props.onCreate}>
          <Codicon name="new-file" size={14} />
          {t('新建')}
        </button>
      )}
    </div>
  )
}

/**
 * PDF、HTML 标签打开前先看文件在不在（task-a7qv9）：在就照常打开；被移走了交给 onMoved（标签换到新路径、底部说「已移到」）；
 * 没有就是「找不到此文件」那一屏。系统的英文原因不上界面，写进日志
 */
export function FileGate(props: { path: string; active: boolean; onMoved(to: string): void; children: React.ReactNode }) {
  const [state, setState] = useState<'checking' | 'here' | MissingNote>('checking')
  const onMoved = useRef(props.onMoved)
  onMoved.current = props.onMoved
  useEffect(() => {
    let live = true
    setState('checking')
    window.cn.locateFile(props.path).then(
      (w) => {
        if (!live) return
        if (w.at === 'moved') return onMoved.current(w.to)
        if (w.at === 'missing') console.error(`打开文件没成：${props.path}：库里没有这一份，也没找到移到哪了`)
        setState(w.at === 'here' ? 'here' : w)
      },
      // 问不到（库刚换、主进程出错）：照常打开，标签自己报打不开
      (e: Error) => (console.error(`找文件去哪了没成：${props.path}：${e.message}`), live && setState('here')),
    )
    return () => void (live = false)
  }, [props.path])
  if (state === 'here') return <>{props.children}</>
  if (state === 'checking') return null
  return (
    <section className="pane" hidden={!props.active} data-path={props.path}>
      <MissingFileView state={state} path={props.path} />
    </section>
  )
}
