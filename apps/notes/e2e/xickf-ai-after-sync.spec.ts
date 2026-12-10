/**
 * 「表格和AI改动 修七件」（task-xickf）乙线，2026-12-09 用户（0.5.16）：
 * 「他改了文件，但是我看不到，如果不重新打开文档的话」「我看不到 ai 在改文字的动画」。
 * 用户的库每次同步都冲突、退回同步前（本机领先 94 个提交、落后 36 个）。同步的 rebase 先把工作区换成远程那头，
 * 本机后来才新建的那篇（开着的会议纪要）这时从盘上没了；冲突了修回同步前，它又回来。
 * 以前文件监听把「没了又回来」当成新出现的一篇，不再记它的字：之后 AI 自己写它（全能模式，跑命令、Edit）监听一次都不报，
 * 编辑器一直是旧字、AI 写字的动画也不出，关掉重开（重读）才看到。
 * 这里照用户的路径走一遍：开着这篇，自动同步冲突、退回；右栏是在别的页问的那段对话；AI 跑命令改表格里的格子（整篇写回），
 * 再往末尾加一节，加的时候用户正在第一段打字：编辑器马上换、新加的字一个一个长出来、正在打的字一个不少。
 * task-urq7b 起同步不走 git rebase、不再让这篇从盘上没了又回来（合不上的 data.json 另存副本、照常同步）；这条照旧走「同步以后 AI 写开着的这篇」那一段。
 * 一律无头（CN_E2E=1）、假 AI（CN_AI_FAKE=1，走真的文件监听）、临时库，远程是本机临时目录里的裸仓库（不联网）。
 */
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { editorText, launch, openNote, pane, waitSaved } from './app'

const NOTE = '项目/学习计划/组会/周会纪要.md'
const BODY = `# 周会纪要

本周讨论了下一步要补的课。

| # | 要会的 | 去哪补 |
| --- | --- | --- |
| 1 | 交叉验证 | 第 2 门课 |
| 2 | 留一被试 | 统计视频 |
| 3 | 注意力 | 网上教程 |

下一步：读两篇论文。
`
/** AI 第一次：把表里「去哪补」那一列改成链接（像用户那次「改了 1 个文件 +20 −20」） */
const LINKED = BODY.replace('第 2 门课', '[第 2 门课 p75](https://example.com/course2)').replace('统计视频', '[[统计视频]]').replace('网上教程', '[网上教程](https://example.com/attention)')
/** AI 第二次：末尾加一节（像用户那次「+19 −0」） */
const ADD = '下一步评估：交叉验证、留一被试、数据泄漏这几项，每项都看一遍视频再做练习。'

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const sh = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' }).trim()

async function send(page: Page, text: string) {
  const box = chat(page).getByRole('textbox', { name: '问 AI' })
  await box.fill(text)
  await box.press('Enter')
}
const answered = (page: Page) => expect(chat(page).getByRole('button', { name: '发送' })).toBeVisible({ timeout: 20_000 })

/** 每一帧记下 want 从头起看得见几个字（字一个一个长出来时是一串变大的数） */
async function watchGrowth(page: Page, want: string): Promise<() => Promise<number[]>> {
  const key = await page.evaluate((want) => {
    const k = `cnGrow${Math.random().toString(36).slice(2)}`
    const out: number[] = []
    ;(window as unknown as Record<string, number[]>)[k] = out
    const tick = () => {
      const v = Array.from(document.querySelectorAll('.pane:not([hidden]) .cm-content .cm-line'), (l) => l.textContent ?? '').join('\n')
      let lo = 0
      let hi = want.length
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (v.includes(want.slice(0, mid))) lo = mid
        else hi = mid - 1
      }
      if (lo >= 2 && out.at(-1) !== lo) out.push(lo)
      if (lo < want.length) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return k
  }, want)
  return () => page.evaluate((k) => (window as unknown as Record<string, number[]>)[k]!, key)
}

/** 从现在起每一帧看一眼：中间那一格出没出过 AI 动手的样子（改到的那一节左边的竖线、整篇四边的光） */
async function watchAct(page: Page): Promise<() => Promise<{ line: boolean; glow: boolean }>> {
  const key = await page.evaluate(() => {
    const k = `cnAct${Math.random().toString(36).slice(2)}`
    const seen = { line: false, glow: false }
    ;(window as unknown as Record<string, typeof seen>)[k] = seen
    const tick = () => {
      if (document.querySelector('.pane:not([hidden]) [data-testid="ai-spot-line"]')) seen.line = true
      if (document.querySelector('.pane:not([hidden]) [data-testid="ai-acting"]')) seen.glow = true
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return k
  })
  return () => page.evaluate((k) => ({ ...(window as unknown as Record<string, { line: boolean; glow: boolean }>)[k]! }), key)
}

/**
 * 造用户那样的库（launch 的 prepare：软件起来之前，launch 随后把工作区提交成「样本」）：远程裸仓库；另一台设备推了一次改 data.json；
 * 本机先改了 data.json（同一行，合不了），后来又新建了这篇周会纪要（就是「样本」那次）。
 * 同步时本机这两次要 rebase 到远程上：第一次就冲突，这时周会纪要（第二次才有）不在盘上；退回同步前它又回来
 */
function divergedVault(vault: string) {
  const root = dirname(vault)
  const bare = join(root, 'remote.git')
  sh(vault, 'add', '-A')
  sh(vault, 'commit', '-qm', '第一次')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  sh(vault, 'remote', 'add', 'origin', bare)
  sh(vault, 'push', '-q', '-u', 'origin', 'main')
  const other = join(root, '另一台')
  execFileSync('git', ['clone', '-q', bare, other])
  writeFileSync(join(other, 'data.json'), '{"v":2}\n')
  sh(other, 'commit', '-qam', '另一台改了 data.json')
  sh(other, 'push', '-q')
  writeFileSync(join(vault, 'data.json'), '{"v":3}\n')
  sh(vault, 'commit', '-qam', '本机改了 data.json')
  mkdirSync(join(vault, dirname(NOTE)), { recursive: true })
  writeFileSync(join(vault, NOTE), BODY)
  // 用户的库要重放 94 个提交，周会纪要不在盘上的那一会儿有好几秒；这里只有两个提交，换到远程那头以后停 1.5 秒，监听一定看得见它没了
  mkdirSync(join(vault, '.git/hooks'), { recursive: true })
  writeFileSync(join(vault, '.git/hooks/post-checkout'), '#!/bin/sh\nsleep 1.5\n')
  chmodSync(join(vault, '.git/hooks/post-checkout'), 0o755)
  // 这台 Mac 上全局设了 core.hooksPath（Git LFS 那类）时 .git/hooks 不算数：这个库自己指回来
  sh(vault, 'config', 'core.hooksPath', join(vault, '.git/hooks'))
}

test('同步冲突、退回同步前以后，AI 跑命令改开着的这篇：编辑器马上换成新的、新加的字一个一个长出来、正在打的字一个不少；.git 里不留 REBASE_HEAD、AUTO_MERGE', async () => {
  const run = await launch({ 'data.json': '{"v":1}\n', '项目/学习计划/统计视频.md': '# 统计视频\n\n一段。\n' }, { CN_AI_FAKE: '1', CN_FAKE_OWN_MS: '3000', CN_FAKE_TAIL_MS: '3000' }, divergedVault)
  const { page, vault } = run
  try {
    // 右栏那段对话是在别的页问的（用户截图里「这是在《study project 2》问的」）
    await openNote(page, '统计视频')
    await page.keyboard.press('Meta+j')
    await send(page, '你好')
    await answered(page)
    await openNote(page, '周会纪要')
    await expect(chat(page).getByTestId('ai-away')).toContainText('这是在《统计视频》问的')
    await expect.poll(() => editorText(page)).toBe(BODY)

    // 同步（task-urq7b 起）：data.json 两边改了同一行、合不上，不再整个退回：原处放远程那份，这台的另存「data（Mac …）.json」，
    // 别的照常同步、推上去；不走 git rebase，周会纪要从头到尾在盘上，.git 里不留「停在 rebase 中途」的那几个
    const r = await page.evaluate(() => window.cn.sync().then((x) => (x.kind === 'ok' ? x.conflicts.map((c) => c.copy) : [])))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatch(/^data（Mac \d\d-\d\d \d\d-\d\d）\.json$/)
    expect(readFileSync(join(vault, 'data.json'), 'utf8')).toBe('{"v":2}\n')
    expect(['REBASE_HEAD', 'AUTO_MERGE', 'MERGE_MSG', 'rebase-merge'].filter((n) => existsSync(join(vault, '.git', n)))).toEqual([])
    expect(sh(vault, 'rev-list', '--left-right', '--count', 'main...origin/main').split(/\s+/)).toEqual(['0', '0'])
    expect(readFileSync(join(vault, NOTE), 'utf8')).toBe(BODY)
    await page.waitForTimeout(500)

    // 1. AI 跑命令把表里那一列改成链接（整篇写回）：编辑器马上换，表里看得到链接；改到的地方左边一道竖线、整篇四边亮（AI 动手时看得见）
    const acted = await watchAct(page)
    await send(page, `跑命令写文件「${NOTE}」「${LINKED}」`)
    await expect.poll(() => editorText(page), { timeout: 10_000 }).toContain('[第 2 门课 p75](https://example.com/course2)')
    await expect(pane(page).locator('table').first()).toContainText('第 2 门课 p75')
    await answered(page)
    expect(await acted()).toEqual({ line: true, glow: true })
    expect(sh(vault, 'log', '-1', '--format=%s')).toMatch(/^AI：/)

    // 2. AI 往末尾加一节，加的时候用户正在第一段末尾打字：新加的字一个一个长出来，打的字一个不少
    const grown = await watchGrowth(page, ADD)
    await send(page, `过一会儿在「${NOTE}」末尾加「${ADD}」`)
    await pane(page).locator('.cm-line', { hasText: '本周讨论了下一步要补的课。' }).click()
    await page.keyboard.press('End')
    const typing = page.keyboard.type('我正在打的字', { delay: 150 })
    await expect.poll(() => editorText(page), { timeout: 15_000 }).toContain(ADD)
    const f = await grown()
    expect(f[0]!).toBeLessThan(ADD.length)
    await expect.poll(async () => (await grown()).at(-1), { timeout: 10_000 }).toBe(ADD.length)
    await typing
    await answered(page)
    await waitSaved(page)
    const disk = readFileSync(join(vault, NOTE), 'utf8')
    expect(disk).toContain('本周讨论了下一步要补的课。我正在打的字')
    expect(disk).toContain(ADD)
    expect(disk).toContain('[第 2 门课 p75](https://example.com/course2)')
    // 这一轮结束补包成 AI 块那一下也是在外面写的：编辑器跟着换成和盘上一样
    await expect.poll(() => editorText(page), { timeout: 10_000 }).toBe(readFileSync(join(vault, NOTE), 'utf8'))
  } finally {
    await run.close()
  }
})

test('开着的这篇在外面被删了又放回来（git checkout、stash 这类先删再写）：之后外面再改它，编辑器照样马上换', async () => {
  const run = await launch({ [NOTE]: BODY })
  const { page, vault } = run
  const file = join(vault, NOTE)
  try {
    await openNote(page, '周会纪要')
    execFileSync('/bin/rm', [file])
    // 等监听对完账（它等 50 毫秒再读）、看到「没了」
    await page.waitForTimeout(600)
    writeFileSync(file, BODY)
    await page.waitForTimeout(600)
    writeFileSync(file, LINKED)
    await expect.poll(() => editorText(page), { timeout: 15_000 }).toBe(LINKED)
    // 回来时内容就变了的：也照外部改动合进来
    execFileSync('/bin/rm', [file])
    await page.waitForTimeout(600)
    writeFileSync(file, `${LINKED}\n${ADD}\n`)
    await expect.poll(() => editorText(page), { timeout: 15_000 }).toBe(`${LINKED}\n${ADD}\n`)
  } finally {
    await run.close()
  }
})
