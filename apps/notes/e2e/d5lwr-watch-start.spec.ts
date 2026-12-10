// 发版前收尾（task-d5lwr）：开库后那一两秒在外面改的文件，以前要等下一次别的改动左栏、底栏才刷新。
// macOS 的文件监听开了以后 0.4 到 2 秒才真送通知（实测 0.3 到 1.6 秒，机器忙时更久），这段时间改的监听不会再报。
// 现在监听真在听了（探针报回来）以后补对一次账：开着的几篇照监听那一套对，左栏、底栏重算一次。
// CN_WATCH_START_MS 让测试里的监听晚 2.5 秒才开始听，把这一段拉长到一定撞得上
import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch } from './app'

test('开库后马上在外面新建一篇、改一篇，不再做别的操作：左栏列出新的那篇，底栏数到 2 处未提交', async () => {
  const run = await launch({ '周记.md': '# 周记\n\n第一段。\n' }, { CN_WATCH_START_MS: '2500' })
  const { page, vault } = run
  try {
    // 库名一出来就改：这时监听还没在听
    writeFileSync(join(vault, '周记.md'), '# 周记\n\n第一段。\n\n外面加的一段。\n')
    writeFileSync(join(vault, '外面新建.md'), '# 外面新建\n\n一段字。\n')
    await expect(page.locator('aside.side .nav .si .truncate', { hasText: /^外面新建$/ })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('git-changed')).toContainText('未提交 · 2', { timeout: 15_000 })
  } finally {
    await run.close()
  }
})
