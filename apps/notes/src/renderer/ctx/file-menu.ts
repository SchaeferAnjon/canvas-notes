/**
 * 库里一个文件、一个文件夹的右键菜单（DESIGN.v3 9.2）：左栏的笔记、全部笔记、归档、目录树、首页和文件夹首页里列出的笔记，
 * 还有文档标签条右端的「更多」，都是这一份。
 */
import { openUsed } from '../settings/jump'
import { fixedFolder } from '../../shared/files'
import { accelFor } from '../keys'
import { folderPinKey } from '../../shared/left'
import { leftConfig } from '../files/left-store'
import { titleOf } from '../../shared/layout'
import { app } from './actions'
import { copy, type MenuEntry, menuAt } from './menu'
import { moveMenu } from './move-menu'
import { pairOf, rightPage } from '../read-along/store'
import { catName } from '../../shared/categories'
import { t } from '../../shared/i18n'
import { exportItems } from '../export-doc'

const folderOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const nameOf = (p: string) => p.split('/').pop()!

/**
 * 左栏目录树里的右键（task-4891y「加进左栏」）：「置顶」写成「钉到最上面」/「取消钉住」（同一份 置顶.json，钉住的在树顶一组），
 * 「移到」不是一层层的子菜单，是「移到…」打字找的小弹层（moveTo 弹它）
 */
export interface TreeMenu {
  moveTo(): void
}
const pinItem = (pinned: boolean, key: string, tree?: TreeMenu): MenuEntry => ({
  label: pinned ? (tree ? t('取消置顶') : t('取消置顶')) : tree ? t('置顶') : t('置顶', { ctx: '右键菜单' }),
  run: () => app().togglePin(key, !pinned),
})

/**
 * rename：这个地方能原地改名时给（左栏、全部笔记、标签）；note：PDF、HTML 和它的笔记合成一行时那篇笔记（多一项「单独打开笔记」）；tree：左栏目录树里；
 * home：文件夹首页卡里的一份（task-r00en）：「移到…」弹打字找的小弹层，PDF、HTML 也有（挂着的笔记、可视化一起走）
 */
export function fileMenu(path: string, on: { rename?(): void; note?: string; tree?: TreeMenu; home?: TreeMenu; view?: 'board' | 'mindmap' } = {}): MenuEntry[] {
  const a = app()
  const md = /\.md$/i.test(path)
  const pinned = a.pins().includes(path)
  const here = folderOf(path)
  const targets = moveMenu(a.allFolders(), here, (f) => a.moveNote(path, f))
  // 和网页配成一对（task-kbnc0）：配了的多「只打开笔记，网页不跟着开」「解除和网页的配对」；没配、右栏开着网页时「和右栏这个网页配成一对…」
  const paired = md && !!pairOf(path)
  const page = rightPage()
  return [
    { label: t('打开'), run: () => a.openHere(path) },
    { label: t('在新标签页中打开'), run: () => a.openFile(path) },
    on.note && { label: t('单独打开笔记'), run: () => a.openFile(on.note!) },
    paired && { label: t('只打开笔记，网页不跟着开'), run: () => a.openNoteOnly(path) },
    '-',
    paired ? { label: t('解除和网页的配对'), run: () => a.unpairWeb(path) } : md && page && { label: t('和右栏这个网页配成一对…'), run: () => a.pairWeb(path) },
    '-',
    md && on.rename && { label: t('重命名'), run: () => on.rename!() },
    on.home ? { label: t('移到…'), run: () => on.home!.moveTo() } : md && targets.length > 0 && (on.tree ? { label: t('移到…'), run: () => on.tree!.moveTo() } : { label: t('移到'), submenu: targets }),
    md && pinItem(pinned, path, on.tree),
    '-',
    { label: t('在访达中显示'), run: () => window.cnMenu.reveal(path) },
    { label: t('拷贝路径'), run: () => copy(a.absPath(path)) },
    { label: t('拷贝双链'), run: () => copy(`[[${md ? titleOf(path) : nameOf(path)}]]`) },
    // 导出（2026-11-24）：一篇文档导出成 PDF、导出成别的软件能开的 md 文件夹；白板、数据库先灰掉（view：这一页正用白板看）；
    // 导图不放（它自己的导出图片 / PDF / OPML 在「⋯」里）
    '-',
    ...(md && on.view !== 'mindmap' ? exportItems(path, on.view === 'board') : []),
    '-',
    { label: t('移到废纸篓'), run: () => a.trash(path) },
  ]
}

/**
 * 文件夹的右键（目录树、左栏、文件夹首页里的子文件夹卡片；2026-11-17 左栏重组，小样 2b）。
 * rename：这个地方能原地改名时给；newFolder：能在这里原地新建文件夹时给（目录树）；look：能贴着这一行弹「换图标和颜色」时给。
 * 最外层固定的文件夹（课程、生活、写作……）没有重命名、移到和移到废纸篓。
 * clean：附件/ 里的文件夹（文件树读到谁用哪张以后）多一项「清理这里没用到的附件」，n 是能清的几个，没有时灰着。
 */
export function folderMenu(folder: string, on: { rename?(): void; newFolder?(): void; look?(): void; tree?: TreeMenu; clean?: { n: number; run(): void } } = {}): MenuEntry[] {
  const a = app()
  const fixed = fixedFolder(folder)
  const pinned = a.pins().includes(folderPinKey(folder))
  const onLeft = leftConfig().left.includes(folder)
  const here = folderOf(folder)
  // 挪到哪：库里任何文件夹；不能挪进自己里面，也不挪回原处
  const targets = moveMenu(a.allFolders(), here, (f) => a.moveFolder(folder, f), (f) => f === folder || f.startsWith(folder + '/'))
  return [
    { label: t('新建笔记'), accel: accelFor('new-note'), run: () => a.newNote(folder) },
    { label: t('新建白板'), run: () => a.newBoard(folder) },
    // 「课程」上多一项（task-xy89o）：以前只有 ⌘K 里有
    folder === catName('课程') && { label: t('新建课程'), run: () => a.newCourse() },
    on.newFolder && { label: t('新建文件夹'), run: () => on.newFolder!() },
    '-',
    { label: t('打开首页'), run: () => a.openFolderHere(folder) },
    { label: t('在新标签页中打开首页'), run: () => a.openFolderHome(folder) },
    '-',
    pinItem(pinned, folderPinKey(folder), on.tree),
    onLeft ? { label: t('从图标栏移除'), run: () => a.takeOffLeft(folder) } : { label: t('添加到图标栏'), run: () => a.putOnLeft(folder) },
    on.look && { label: t('更改图标和颜色…'), run: () => on.look!() },
    // 文件夹指令（task-9pkxa）：在这个文件夹里提问时加在自定义指令后面；打开 设置 › 个性化 这个文件夹那一页
    { label: t('文件夹指令…'), run: () => openUsed(`folder:${folder}`) },
    '-',
    !fixed && on.rename && { label: t('重命名…'), accel: accelFor('rename'), run: () => on.rename!() },
    !fixed && targets.length > 0 && (on.tree ? { label: t('移到…'), run: () => on.tree!.moveTo() } : { label: t('移到'), submenu: targets }),
    '-',
    { label: t('在访达中显示'), run: () => window.cnMenu.reveal(folder) },
    { label: t('拷贝路径'), run: () => copy(a.absPath(folder)) },
    '-',
    on.clean && { label: t('清理这里没用到的附件'), enabled: on.clean.n > 0, run: () => on.clean!.run() },
    !fixed && { label: t('移到废纸篓'), accel: accelFor('tree-trash'), run: () => a.trashFolder(folder) },
  ]
}

/** 右键事件里直接用；extra：这一处自己多的几项，放在最后（文档「⋯」里的宽版） */
export const onFileMenu = (e: React.MouseEvent, path: string, on: { rename?(): void; note?: string; tree?: TreeMenu; home?: TreeMenu; view?: 'board' | 'mindmap' } = {}, extra: MenuEntry[] = []) =>
  void menuAt(e, [...fileMenu(path, on), ...(extra.some(Boolean) ? ['-' as const, ...extra] : [])])
