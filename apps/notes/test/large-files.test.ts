/**
 * 大文件存进库时提醒（task-9qvqk，main/large-files.ts）：大于 20 MB 说同步会变慢，GitHub 上大于 100 MB 说推送会被拒；
 * 几个一起只说一句、点名最大的；每个文件只说一次，删掉的不说。
 */
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { largeFileNotice, warnLargeFiles } from '../src/main/large-files'

const MB = 1024 * 1024
let root = ''
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

it('一个、几个、超过 GitHub 上限各说一句；20 MB 以下不说', () => {
  expect(largeFileNotice([{ path: '附件/截图.png', bytes: 3 * MB }], true)).toBeNull()
  expect(largeFileNotice([{ path: '附件/动图.gif', bytes: 47 * MB }], true)).toBe('「动图.gif」47 MB，大于 20 MB：同步会变慢')
  expect(largeFileNotice([{ path: '附件/录屏.mp4', bytes: 120 * MB }], true)).toBe('「录屏.mp4」120 MB，超过 GitHub 单个文件 100 MB 的上限：推送会被拒绝')
  // 不是 GitHub：只说会变慢
  expect(largeFileNotice([{ path: '附件/录屏.mp4', bytes: 120 * MB }], false)).toBe('「录屏.mp4」120 MB，大于 20 MB：同步会变慢')
  // 照用户那次：四张大动图
  const four = [47, 36, 34, 27].map((m, i) => ({ path: `附件/动图${i}.gif`, bytes: m * MB }))
  expect(largeFileNotice([...four, { path: 'a.md', bytes: 100 }], true)).toBe('4 个文件大于 20 MB（最大「动图0.gif」47 MB）：同步会变慢')
  expect(largeFileNotice([...four, { path: '附件/录屏.mov', bytes: 150 * MB }], true)).toBe('5 个文件大于 20 MB，「录屏.mov」150 MB 超过 GitHub 单个文件 100 MB 的上限：推送会被拒绝')
})

it('看盘上的大小：每个文件只说一次，删掉的、小的不说', async () => {
  root = mkdtempSync(join(tmpdir(), 'cn-large-'))
  writeFileSync(join(root, '动图.gif'), '')
  truncateSync(join(root, '动图.gif'), 47 * MB)
  writeFileSync(join(root, '笔记.md'), '# 小\n')
  const said: string[] = []
  const changes = [
    { path: '动图.gif', code: '??' },
    { path: '笔记.md', code: ' M' },
    { path: '没了.gif', code: '??' },
    { path: '删掉的.gif', code: ' D' },
  ]
  await warnLargeFiles(root, changes, true, (t) => said.push(t))
  await warnLargeFiles(root, changes, true, (t) => said.push(t))
  expect(said).toEqual(['「动图.gif」47 MB，大于 20 MB：同步会变慢'])
})
