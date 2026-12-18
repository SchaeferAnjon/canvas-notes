/**
 * 画布笔记正在打字时 AI Agent 用 canvas-today 往同一篇加 5 条（task-4wcw1，规格第 7 节、第 15 节第 2 条）：
 * 光标在文末空行上、光标在一条待办末尾，各一条。打的字和 5 条都在，没有冲突副本。
 * 命令是真的 out/main/canvas-today.js（用 Electron 当 Node 跑，和装好的一样）；画布今日没开着，命令自己写（同一份 @cn/tasks-vault）。
 * iPad 那一条在 apps/apple（DocEditTests）。
 */
import { expect, type Page, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { editorText, launch, openNote, pane, type Running, waitSaved } from './app'

const NOTE = '# 组会\n\n- [ ] 买打印纸\n- [ ] 取快递\n'
const FIVE = ['整理三张实验图', '写汇报提纲', '对着幻灯片讲一遍', '交作业', '准备组会']

/** canvas-today --as claude-code add --json -（一次 5 条） */
function agentAdds(run: Running, home: string): Promise<{ out: Record<string, unknown>; code: number }> {
  return new Promise((resolve, reject) => {
    const p = spawn(electronPath as unknown as string, [join(__dirname, '../out/main/canvas-today.js'), '--as', 'claude-code', 'add', '--note', '科研/组会', '--json', '-'], {
      env: { PATH: process.env.PATH ?? '', HOME: home, LANG: 'zh_CN.UTF-8', ELECTRON_RUN_AS_NODE: '1', CN_USER_DATA: run.userData, CT_USER_DATA: join(home, 'today'), CT_VAULT: run.vault, CT_LAUNCH: 'true', CT_LAUNCH_WAIT_MS: '100' },
    })
    let text = ''
    p.stdout.on('data', (d: Buffer) => (text += d.toString('utf8')))
    p.stderr.on('data', (d: Buffer) => process.stderr.write(d))
    p.on('error', reject)
    p.on('close', (code) => resolve({ out: JSON.parse(text) as Record<string, unknown>, code: code ?? -1 }))
    p.stdin.end(JSON.stringify(FIVE.map((title) => ({ title }))))
  })
}

async function typeWhileAgentAdds(page: Page, run: Running, home: string, text: string) {
  const typing = page.keyboard.type(text, { delay: 120 })
  await page.waitForTimeout(300)
  const r = await agentAdds(run, home)
  await typing
  return r
}

for (const [where, place, typed, want] of [
  ['文末空行', async (page: Page) => (await pane(page).locator('.cm-content').click(), await page.keyboard.press('Meta+End')), '接着打的一段字', /取快递\n[\s\S]*接着打的一段字/],
  ['一条待办末尾', async (page: Page) => (await pane(page).locator('.cm-line', { hasText: '买打印纸' }).click(), await page.keyboard.press('End')), '和墨盒', /- \[ \] 买打印纸和墨盒\n/],
] as const)
  test(`光标在${where}，正在打字时 Agent 加 5 条：字和 5 条都在，没有冲突副本`, async () => {
    const home = mkdtempSync(join(tmpdir(), 'cn-agent-home-'))
    const run = await launch({ '科研/组会.md': NOTE })
    const file = join(run.vault, '科研/组会.md')
    try {
      writeFileSync(join(run.userData, 'mcp.json'), JSON.stringify({ on: true, clients: {}, cli: { level: 'read_write' } }), { mode: 0o600 })
      await openNote(run.page, '组会')
      await place(run.page)
      const r = await typeWhileAgentAdds(run.page, run, home, typed)
      expect(r.code).toBe(0)
      expect(r.out).toMatchObject({ ok: true })
      expect((r.out.items as unknown[]).length).toBe(5)
      await expect.poll(() => editorText(run.page)).toContain('准备组会')
      await waitSaved(run.page)
      const disk = readFileSync(file, 'utf8')
      expect(disk).toMatch(want)
      for (const t of FIVE) expect(disk).toMatch(new RegExp(`- \\[ \\] ${t} 🆔 \\w{6}`))
      expect(disk.match(/- \[ \] /g)!.length).toBe(7)
      expect(await editorText(run.page)).toBe(disk)
      expect(readdirSync(join(run.vault, '科研')).filter((f) => f.includes('冲突'))).toEqual([])
    } finally {
      await run.close()
      rmSync(home, { recursive: true, force: true })
    }
  })
