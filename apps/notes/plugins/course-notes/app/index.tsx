/**
 * 课程笔记插件界面这半（task-29yit，设计页「学习流程」课程笔记插件一节；2026-12-12 用户定单独一颗、只先做课程笔记）：
 * - 网页栏那一排一颗玫红的「一页纸」图标，排在视频后面；点了开小窗（外壳是插件框架那套，中间是 panel.tsx 的 CourseNotesPanel，
 *   和「画布笔记」Chrome 插件同一份）。
 * - 小窗右上角写这一轮生成到哪；底栏「后台在做的事」多一件（job.tsx）。
 * - 设置整页（settings.tsx）：常规、笔记、写作规范、估计、关于。
 * - 「画布笔记」Chrome 扩展程序里同一个小窗：chrome.ts 交给软件（目录在 Chrome 那一页里取，生成在画布笔记里做）。
 * 主进程那半在 main/；两半都只引 @cn/plugin-api（2026-12-12 照插件规范改，task-ubzwo）。
 */
import { type AppPlugin, defineApp, type PluginPopupProps, type PluginSettingsGroup, type PluginStatus, type WebPage } from '@cn/plugin-api/app'
import { useMemo, useRef } from 'react'
import { progressOf } from '../shared'
import { builtinApi, ID, useCourseJobState } from './api'
import { wireChrome } from './chrome'
import { bind, useT } from './ctx'
import { useCourseJob } from './job'
import { CourseNotesLogo } from './logo'
import { CourseNotesPanel } from './panel'
import { AboutPane, EstimatePane, GeneralPane, NotePane, SpecPane } from './settings'

/** 设置整页的页（页名、说明在 scripts/i18n.mjs 登记，画的时候翻） */
const PAGES: PluginSettingsGroup[] = [
  {
    name: '通用',
    pages: [
      { id: 'general', name: '常规', icon: 'settings-gear', desc: '保存到哪、默认生成哪几类、同时生成几项', Body: GeneralPane },
      { id: 'note', name: '笔记', icon: 'edit', desc: '写笔记的模型、写完以后的核对、Jupyter Notebook', Body: NotePane },
      { id: 'spec', name: '写作规范', icon: 'list-ordered', desc: '写笔记时照这份规范，写完照它自检', Body: SpecPane },
      { id: 'estimate', name: '估计', icon: 'clockface', desc: '生成之前的时间和用量怎么算', Body: EstimatePane },
    ],
  },
  { name: '关于', pages: [{ id: 'about', name: '关于', icon: 'info', desc: '版本、权限、Chrome 扩展程序、重置设置', Body: AboutPane }] },
]

function Body({ page, onClose }: PluginPopupProps) {
  const t = useT()
  // 收起小窗的那个函数外壳每次重画都换一个：放在 ref 里，接口不跟着换（换了小窗会重新认课、勾选回到打开时）
  const close = useRef(onClose)
  close.current = onClose
  const api = useMemo(() => {
    if (!page) return null
    const a = builtinApi(page.wcId, page.url)
    return { ...a, openNote: (p: string) => (a.openNote?.(p), close.current()) }
  }, [page?.wcId, page?.url])
  if (!api || !page) return null
  return <CourseNotesPanel api={api} t={t} pageKey={`${page.wcId}|${page.url}`} />
}

/** 小窗右上角：这一轮生成到哪（正在生成 2 / 16、已暂停、已停止、做完绿点） */
function useStatus(_page: WebPage | null): PluginStatus | null {
  const t = useT()
  const j = useCourseJobState()
  if (!j) return null
  const pr = progressOf(j)
  if (j.status === 'running') return { text: t('正在生成 {done} / {total}', pr) }
  if (j.status === 'paused') return { text: t('已暂停 · {done} / {total}', pr), tone: 'off' }
  if (j.status === 'stopped') return { text: t('已停止 · 已生成 {n} 项', { n: pr.done }), tone: 'off' }
  return { text: t('已生成 {n} 项', { n: pr.done }), tone: 'ok' }
}

const plugin: AppPlugin = {
  id: ID,
  icon: 'notebook',
  logo: CourseNotesLogo,
  action: {
    // 亮着（图标下一道短线）：后台在生成
    useOn: () => useCourseJobState()?.status === 'running',
  },
  popup: { Body, useStatus },
  settingsPages: PAGES,
  useJob: useCourseJob,
}

export const courseNotesApp = defineApp({
  id: ID,
  activate(c) {
    bind(c)
    wireChrome()
    return plugin
  },
})
