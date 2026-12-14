// 要打开的文件不在了（task-a7qv9）：笔记、PDF、HTML 一样，移到哪了，还是没有、新建时建在哪
import { describe, expect, it } from 'vitest'
import { locateFile } from '../src/shared/locate-file'

describe('locateFile', () => {
  it('文件在：here', () => {
    expect(locateFile('a/X.md', ['a/X.md'])).toEqual({ at: 'here' })
  })

  it('PDF 和笔记一起被挪走：按名字找到新位置', () => {
    const files = ['项目/study/论文/Emo-14.pdf', '项目/study/论文/Emo-14 笔记.md']
    expect(locateFile('课程/study/Emo-14 笔记.md', files)).toEqual({ at: 'moved', to: '项目/study/论文/Emo-14 笔记.md' })
  })

  it('只挪了笔记、PDF 还在原处：按名字找到笔记', () => {
    const files = ['论文/Emo-14.pdf', '读过/Emo-14 笔记.md']
    expect(locateFile('论文/Emo-14 笔记.md', files)).toEqual({ at: 'moved', to: '读过/Emo-14 笔记.md' })
  })

  it('笔记重命名过、属性「来源」还指着那份 PDF：按配对关系找到', () => {
    const files = ['论文/Emo-14.pdf', '读过/情绪数据集.md', '读过/别的.md']
    const src = (n: string) => (n === '读过/情绪数据集.md' ? '[[Emo-14.pdf]]' : undefined)
    expect(locateFile('论文/Emo-14 笔记.md', files, { sourceOf: src })).toEqual({ at: 'moved', to: '读过/情绪数据集.md' })
  })

  it('PDF 在、从来没有笔记：新建在 PDF 旁边，和它配对', () => {
    const files = ['项目/论文/Emo-14.pdf']
    expect(locateFile('项目/论文/Emo-14 笔记.md', files)).toEqual({ at: 'missing', create: '项目/论文/Emo-14 笔记.md', pdf: '项目/论文/Emo-14.pdf' })
  })

  it('PDF 被挪走、记着的旧路径过期、没有笔记：新建在 PDF 的新位置旁边', () => {
    const files = ['项目/论文/Emo-14.pdf']
    expect(locateFile('课程/Emo-14 笔记.md', files)).toEqual({ at: 'missing', create: '项目/论文/Emo-14 笔记.md', pdf: '项目/论文/Emo-14.pdf' })
  })

  it('同名几篇：挑旁边有配对 PDF 的那篇', () => {
    const files = ['a/X 笔记.md', 'b/X.pdf', 'b/X 笔记.md']
    expect(locateFile('c/X 笔记.md', files)).toEqual({ at: 'moved', to: 'b/X 笔记.md' })
  })

  it('普通笔记同名几篇认不出：当没有，原路径新建', () => {
    expect(locateFile('c/周记.md', ['a/周记.md', 'b/周记.md'])).toEqual({ at: 'missing', create: 'c/周记.md', pdf: null })
  })

  it('普通笔记被挪走：按名字找到', () => {
    expect(locateFile('写作/草稿.md', ['归档/草稿.md'])).toEqual({ at: 'moved', to: '归档/草稿.md' })
  })

  it('什么都没有：原路径新建，不配对', () => {
    expect(locateFile('a/Y 笔记.md', ['a/Z.pdf'])).toEqual({ at: 'missing', create: 'a/Y 笔记.md', pdf: null })
  })

  it('PDF 被移走、改了名：按内容找到', () => {
    expect(locateFile('课程/第3讲.pdf', ['项目/归档/线代第三讲.pdf', '项目/归档/别的.pdf'], { sameContent: '项目/归档/线代第三讲.pdf' })).toEqual({ at: 'moved', to: '项目/归档/线代第三讲.pdf' })
  })

  it('PDF 被移走、名字没变：按名字找到；同名两份认不出就当没有', () => {
    expect(locateFile('课程/第3讲.pdf', ['项目/第3讲.pdf'])).toEqual({ at: 'moved', to: '项目/第3讲.pdf' })
    expect(locateFile('课程/第3讲.pdf', ['a/第3讲.pdf', 'b/第3讲.pdf'])).toEqual({ at: 'missing', create: '课程/第3讲.pdf', pdf: null })
  })

  it('内容一样的那份比同名的优先', () => {
    expect(locateFile('a/图.html', ['b/图.html', 'c/图2.html'], { sameContent: 'c/图2.html' })).toEqual({ at: 'moved', to: 'c/图2.html' })
  })
})
