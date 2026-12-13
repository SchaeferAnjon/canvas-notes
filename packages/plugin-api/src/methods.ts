/**
 * 每个接口要哪项能力：软件主进程按这张表查（单独运行的插件每调一次查一次），说明页和测试也读这张表。
 * need 是「有其中一项就行」；web 是要按 Chrome 的 host_permissions 查这个网站（url：参数里的网址，tab：那个网页标签的网址）。
 * 事件（onXxx）挂监听时查同一张表，名字写成 <组>.<事件>。
 */
import type { CanvasPermission } from './manifest'
import { METHODS_A } from './methods-more'

export interface MethodRule {
  need?: CanvasPermission[]
  web?: 'url' | 'tab'
  event?: true
}

export const METHODS: Record<string, MethodRule> = {
  'notes.getActive': { need: ['notes.active', 'notes.read'] },
  'notes.read': { need: ['notes.read'] },
  'notes.list': { need: ['notes.read'] },
  'notes.search': { need: ['notes.read'] },
  'notes.create': { need: ['notes.write'] },
  'notes.append': { need: ['notes.write'] },
  'notes.replace': { need: ['notes.edit'] },
  'notes.rename': { need: ['notes.edit'] },
  'notes.trash': { need: ['notes.edit'] },

  'workspace.openNote': {},
  'workspace.openUrl': {},
  'workspace.notice': {},
  'workspace.activeTab': {},
  'workspace.onActiveTabChanged': { event: true },

  'editor.getSelection': { need: ['notes.active', 'notes.read'] },
  'editor.insert': { need: ['notes.write'] },
  'editor.replaceSelection': { need: ['notes.write'] },

  'commands.onRun': { event: true },
  'menus.onClicked': { event: true },

  'settings.get': {},
  'settings.set': {},
  'settings.onChanged': { event: true },

  'statusBar.set': {},
  'statusBar.clear': {},

  'tasks.start': {},
  'tasks.update': {},
  'tasks.finish': {},
  'tasks.onStop': { event: true },

  'events.note.saved': { need: ['notes.read'], event: true },
  'events.note.created': { need: ['notes.read'], event: true },
  'events.note.renamed': { need: ['notes.read'], event: true },
  'events.note.trashed': { need: ['notes.read'], event: true },
  'events.vault.opened': { need: ['notes.read'], event: true },
  'events.sync.done': { need: ['notes.read'], event: true },

  'board.get': { need: ['notes.read'] },
  'board.addCard': { need: ['notes.write'] },
  'board.addColumn': { need: ['notes.write'] },
  'board.link': { need: ['notes.write'] },

  'ai.ask': { need: ['ai'] },
  'ai.engine': {},
  /** ai.ask 边出字边给（预加载按请求号对上 onText） */
  'ai.onText': { need: ['ai'], event: true },

  'web.activePage': {},
  'web.toMarkdown': { web: 'tab' },
  'web.openAt': {},

  'sync.status': {},
  'sync.commit': { need: ['notes.edit'] },

  'video.material': { web: 'url' },

  'pairing.notes': { need: ['notes.read'] },

  'translate.available': {},
  'translate.blocks': { need: ['ai'] },

  'locale.lang': {},
  'locale.onChanged': { event: true },

  'permissions.contains': {},
  ...METHODS_A,
}
