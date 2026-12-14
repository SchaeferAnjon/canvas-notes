// AI 右栏顶上那一行写这段对话关联在哪（task-zd7g3，用户「能不能也显示出来它链接哪个文档或者文件夹」）：
// 关联文件夹、文档、别的页、没关联，各是什么图标、写什么、悬停写什么、「在「文件」中显示」定位到哪
import { describe, expect, it } from 'vitest'
import { linkOf } from '../src/renderer/ai-head'
import { type ConvPages, NO_PAGE } from '../src/shared/ai-chats'
import { t } from '../src/shared/i18n'

const pages: ConvPages = {
  'conv:1': { page: NO_PAGE, label: '未关联页面', at: 1 },
  'conv:2': { page: 'folder:课程/study project 2', label: 'study project 2', at: 1 },
}

describe('linkOf', () => {
  it('关联文件夹：文件夹图标，悬停「关联文件夹 · 课程 › study project 2」，定位到那个文件夹', () => {
    expect(linkOf({ key: 'folder:课程/study project 2', label: 'study project 2' }, {}, t)).toEqual({
      kind: 'folder',
      icon: 'folder',
      label: 'study project 2',
      tip: '关联文件夹 · 课程 › study project 2',
      path: '课程/study project 2',
    })
    // 搬过去挂在文件夹上的那段，照它挂的那页
    expect(linkOf({ key: 'conv:2', label: 'study project 2' }, pages, t)).toMatchObject({ kind: 'folder', path: '课程/study project 2' })
  })

  it('关联文档：文件的图标，悬停带路径；PDF 写带扩展名的文件名', () => {
    expect(linkOf({ key: 'file:课程/study project 2/能跑的数据集.md', label: '能跑的数据集' }, {}, t)).toEqual({
      kind: 'doc',
      icon: 'file-text',
      label: '能跑的数据集',
      tip: '关联文档 · 课程 › study project 2 › 能跑的数据集',
      path: '课程/study project 2/能跑的数据集.md',
    })
    expect(linkOf({ key: 'read:课程/线代/第3讲.pdf', label: '第3讲.pdf' }, {}, t)).toMatchObject({ kind: 'doc', icon: 'file-pdf', tip: '关联文档 · 课程 › 线代 › 第3讲.pdf', path: '课程/线代/第3讲.pdf' })
  })

  it('首页、网页这些不是库里的文件：照标签上的图标，悬停「关联页面 · 名字」，不给定位', () => {
    expect(linkOf({ key: 'home', label: '首页' }, {}, t)).toEqual({ kind: 'page', icon: 'home', label: '首页', tip: '关联页面 · 首页', path: null })
    expect(linkOf({ key: 'read:web:https://a.com/x', label: 'A' }, {}, t)).toMatchObject({ kind: 'page', icon: 'globe', path: null })
  })

  it('没关联任何页面：写「未关联页面」（不照表里存的那时的名字），对话图标；左栏多选「问AI」那段照写它的名字', () => {
    expect(linkOf({ key: 'conv:1', label: 'Not on a page' }, pages, t)).toEqual({ kind: 'none', icon: 'comment-discussion', label: '未关联页面', tip: '未关联页面', path: null })
    expect(linkOf({ key: 'picked', label: '已选中 3 个' }, {}, t)).toEqual({ kind: 'none', icon: 'list-selection', label: '已选中 3 个', tip: '已选中 3 个', path: null })
  })
})
