// task-r79us：AI 回答、写进笔记的库内链接改成 [[双链]]（agent/links.ts 的 fixLinks，AI 对话和读 PDF 的 AI 同一个函数），
// 找不到的回给 AI 的那句（missingSay）、回答下面那一行（renderer/missing-links.ts 的 missingAlert）
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fixLinks, missingSay } from '../src/main/agent/links'
import { missingAlert } from '../src/renderer/missing-links'

const P1 = '剪藏/视频/P1 机器学习的应用(超爽中英!).md'
function vault() {
  const root = mkdtempSync(join(tmpdir(), 'cn-links-'))
  for (const p of [P1, '课程/线代/第3讲.pdf', '项目/sp2/笔记.md']) {
    mkdirSync(join(root, p, '..'), { recursive: true })
    writeFileSync(join(root, p), '# x\n')
  }
  return root
}

describe('fixLinks：回答、写进笔记的链接', () => {
  it('回答（读 PDF 的 AI 也是这一个）：带 %20、从库根写的笔记链接改成双链；页码链接、PDF、网址不动；找不到的记下来', async () => {
    const text = '见 [P1 机器学习的应用](剪藏/视频/P1%20机器学习的应用(超爽中英!).md)、[第 4 页](#page=4)、[第 2 页](课程/线代/第3讲.pdf#page=2)、[网页](https://x.com/(a))；[没有](剪藏/没有.md)。'
    const r = await fixLinks(vault(), '', text)
    expect(r.text).toBe('见 [[P1 机器学习的应用(超爽中英!)|P1 机器学习的应用]]、[第 4 页](#page=4)、[第 2 页](课程/线代/第3讲.pdf#page=2)、[网页](https://x.com/(a))；[没有](剪藏/没有.md)。')
    expect(r.missing).toEqual([{ label: '没有', href: '剪藏/没有.md' }])
  })
  it('写在子文件夹的笔记里：从库根写的也认；keep 为真的（原来就在的）不动；没有链接的原样', async () => {
    const root = vault()
    const old = '[旧](剪藏/视频/P1%20机器学习的应用(超爽中英!).md)'
    const r = await fixLinks(root, '项目/sp2/笔记.md', `${old} [新](剪藏/视频/P1%20机器学习的应用(超爽中英!).md)`, (raw) => raw === old)
    expect(r.text).toBe(`${old} [[P1 机器学习的应用(超爽中英!)|新]]`)
    expect(await fixLinks(root, '', '没有链接')).toEqual({ text: '没有链接', missing: [] })
  })
})

describe('找不到时说的话', () => {
  it('回给 AI 的：几条、写的目标、叫它改成 [[笔记名]]；没有就空', () => {
    expect(missingSay([])).toBe('')
    expect(missingSay([{ label: '没有', href: '剪藏/没有.md' }])).toContain('1 个链接在库里找不到：「没有」(剪藏/没有.md)')
  })
  it('回答下面那一行：同一句「库中未找到「…」」，同名的只写一次', () => {
    expect(missingAlert(undefined)).toBeUndefined()
    expect(missingAlert([{ label: 'a' }, { label: 'b' }, { label: 'a' }])).toBe('库中未找到「a」「b」')
  })
})
