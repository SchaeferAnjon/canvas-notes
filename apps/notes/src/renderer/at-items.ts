/**
 * @ 候选（@文档胶囊）：库里能点名的那几篇，各处 AI 输入框共用这一份（宿主的 ChatHost.atItems：右栏 AI、旁支、读 PDF / HTML、视频问框）。
 * 自己写的文档和白板、剪来的网页、库里的 PDF 和 HTML，名字里有打的那几个字；名字打头的排前面。
 * 文档和白板照 App 那份笔记清单（useAiBridge 交进来）；PDF、HTML 照库里的文件清单：开软件就列一遍、库里一变跟着重列
 * （以前用目录树列过的那份，没开过目录树时 PDF、HTML 一篇都不出）
 */
import type { AtItem } from '@cn/ai-chat/mentions'
import type { NoteFile } from '../shared/api'
import type { FileEntry } from '../shared/files'
import { t } from '../shared/i18n'
import { titleOf } from '../shared/layout'
import { listFiles, vaultFiles } from './files/store'

let notesOf: () => readonly NoteFile[] = () => []
let listed: readonly FileEntry[] = []

/** App 交进来现在的笔记清单（读的时候才取，跟着 App 的 state 走） */
export function setAtNotes(get: () => readonly NoteFile[]) {
  notesOf = get
  primeFiles()
}

/** 库里的文件清单：listFiles 记着一份、库里一变自己重列，这里每次拿它最新的那份 */
function primeFiles() {
  void listFiles().then(
    (v) => (listed = v),
    () => undefined,
  )
}

export function atItems(q: string): AtItem[] {
  primeFiles()
  const lq = q.toLowerCase()
  const md: AtItem[] = notesOf()
    .filter((n) => n.kind !== 'inbox')
    .map((n) => ({ path: n.path, title: titleOf(n.path), ...(n.board ? { kind: 'board' as const, sub: t('白板 · {n} 张卡片', { n: n.board.cards }) } : n.kind === 'clip' ? { kind: 'web' as const, sub: t('剪藏的网页') } : { kind: 'doc' as const, sub: t('文档') }) }))
  // 目录树开着时它那份更新（刚新建的也在）；没开过用自己列的那份
  const known = vaultFiles()
  const files = known.length ? known : listed
  const other: AtItem[] = files.flatMap((f): AtItem[] => {
    const name = f.path.split('/').pop()!
    return f.kind === 'pdf' ? [{ path: f.path, title: name.replace(/\.pdf$/i, ''), kind: 'pdf', sub: 'PDF' }] : f.kind === 'html' ? [{ path: f.path, title: name.replace(/\.html?$/i, ''), kind: 'html', sub: 'HTML' }] : []
  })
  const hits = [...md, ...other].filter((x) => x.title.toLowerCase().includes(lq))
  return [...hits.filter((x) => x.title.toLowerCase().startsWith(lq)), ...hits.filter((x) => !x.title.toLowerCase().startsWith(lq))]
}
