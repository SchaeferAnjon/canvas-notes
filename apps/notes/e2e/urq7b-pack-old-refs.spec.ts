/**
 * 打开库时打包旧版同步备份记号（task-urq7b）：0.5.16 及以前「修回同步前」每次在 refs/canvas-notes/stuck-<时间>/ 下记一组、从来不清，
 * 用户的库里攒了 384 个。库是编的（packages/git/test/old-refs-lib.ts，400 个，远程是临时目录里的裸仓库）。
 * 1. 打开：库照常打开（量和没有记号的同一个库比多花多久），后台打包进 .canvas-notes/回收/<日期>/、记录.txt 记一行、stuck-* 清光，
 *    recover-* 不动；不弹窗、底栏不提；软件日志里一行。
 * 2. 退出再打开：什么都不做（记录还是一行、回收处没多东西）。写一篇、点「立即同步」照常推上去。
 * SHOT_DIR 给了时截打开后的样子（浅色薄荷、深色深湖）：这件不改界面，截图只为看出没有弹窗、底栏没多东西。
 */
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { makeOldRefsVault, recoverRefs, stuckRefs } from '../../../packages/git/test/old-refs-lib'
import { sh } from '../../../packages/git/test/stuck-lib'
import { rmRoot } from './app'
import { CLOCK, day } from './clock'

const SHOTS = process.env.SHOT_DIR

async function open(root: string, vault: string, tag: string) {
  const userData = join(root, `user-data-${tag}`)
  mkdirSync(join(root, 'trash'), { recursive: true })
  const at = Date.now()
  const app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [join(__dirname, '../out/main/index.js')],
    // 回收处按软件的今天建文件夹：钟定在今天中午（e2e/clock.ts）
    env: { ...process.env, ...CLOCK, CN_VAULT: vault, CN_USER_DATA: userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: join(root, 'trash'), CN_ICLOUD_CONTAINER: join(root, 'icloud') },
  })
  const page = await app.firstWindow()
  await expect(page.locator('.vault b')).toHaveText('测试库')
  return { app, page, userData, at, openMs: Date.now() - at }
}
/** 连换下来的 main.1.log… 一起读：全套跨过半夜时，软件的「今天」（测试钟）和文件的真日期不是同一天，日志会换文件 */
const mainLog = (userData: string) => {
  const d = join(userData, 'logs')
  return existsSync(d) ? readdirSync(d).filter((f) => /^main(\.\d+)?\.log$/.test(f)).map((f) => readFileSync(join(d, f), 'utf8')).join('') : ''
}
const records = (vault: string) => {
  const f = join(vault, '.canvas-notes', '回收', '记录.txt')
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []
}
const recycled = (vault: string) => {
  const d = join(vault, '.canvas-notes', '回收')
  return existsSync(d) ? (readdirSync(d, { recursive: true }) as string[]).sort() : []
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

async function shoot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  for (const [skin, file] of [['mint', `${name}-light.png`], ['petrol', `${name}-dark.png`]] as const) {
    await page.evaluate((s) => window.cn.setSettings({ appearance: { followSystem: false, skin: s, winBg: 'none' } }), skin)
    await page.reload()
    await expect(page.locator('.vault b')).toHaveText('测试库')
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(SHOTS, file) })
  }
}

test('打开攒了 400 个旧版同步备份记号的库：照常打开，后台打包进回收处、记一行、清光 stuck-*，recover-* 不动，不弹窗；再打开什么都不做，同步照常', async () => {
  test.setTimeout(240_000)
  const root = mkdtempSync(join(tmpdir(), 'cn-oldrefs-e2e-'))
  try {
    const v = makeOldRefsVault(root, { groups: 100, aName: '测试库' })
    // 量开库多花多久：同一个库拷几份，一份把记号先删光（和用户的库只差这 400 个记号），轮着开三轮
    const copies = ['有记号1', '有记号2', '有记号3'].map((n) => {
      const d = join(root, n, '测试库')
      cpSync(v.a, d, { recursive: true })
      return d
    })
    const plain = join(root, '没有记号', '测试库')
    cpSync(v.a, plain, { recursive: true })
    execFileSync('git', ['update-ref', '--stdin'], { cwd: plain, input: [...v.stuck.keys()].map((r) => `delete ${r}\n`).join('') })
    expect(stuckRefs(plain).size).toBe(0)
    const plainMs: number[] = []
    const withMs: number[] = []
    const packMs: number[] = []
    for (const [i, dir] of copies.entries()) {
      const p = await open(root, plain, `plain${i}`)
      plainMs.push(p.openMs)
      await p.app.close()
      const w = await open(root, dir, `with${i}`)
      withMs.push(w.openMs)
      await expect.poll(() => stuckRefs(dir).size, { timeout: 60_000, intervals: [50] }).toBe(0)
      packMs.push(Date.now() - w.at)
      await w.app.close()
    }
    console.log(`开库（启动到库名出来）：没有记号 ${plainMs.join('、')} 毫秒（中位 ${median(plainMs)}），有 400 个记号 ${withMs.join('、')} 毫秒（中位 ${median(withMs)}）；启动到 400 个清光 ${packMs.join('、')} 毫秒`)

    // 1. 打开用户那样的库（v.a）
    const dayDir = day(0)
    let run = await open(root, v.a, 'a')
    await expect.poll(() => stuckRefs(v.a).size, { timeout: 60_000 }).toBe(0)
    expect(recoverRefs(v.a)).toEqual(v.recover)
    await expect.poll(() => mainLog(run.userData), { timeout: 10_000 }).toContain('旧版同步备份记号 400 个打包进')
    expect(recycled(v.a)).toEqual([dayDir, `${dayDir}/旧版同步备份记号-已在分支历史里.txt`, `${dayDir}/旧版同步备份记号.bundle`, '记录.txt'])
    const lines = records(v.a)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('同步留下的 400 个备份记号 refs/canvas-notes/stuck-* 已打包到')
    console.log(`[记录.txt] ${lines[0]}`)
    console.log(`[main.log] ${mainLog(run.userData).split('\n').find((l) => l.includes('旧版同步备份记号'))}`)
    // 不弹窗、不进底栏
    const body = await run.page.locator('body').innerText()
    expect(body).not.toMatch(/记号|备份|bundle|回收/)
    await expect(run.page.getByRole('dialog')).toHaveCount(0)
    await shoot(run.page, '1-opened')
    await run.app.close()

    // 2. 再打开：什么都不做；写一篇、点「立即同步」照常推上去
    run = await open(root, v.a, 'a')
    await run.page.waitForTimeout(3000)
    expect(records(v.a)).toEqual(lines)
    expect(recycled(v.a)).toHaveLength(4)
    writeFileSync(join(v.a, '笔记', '打开后写的.md'), '# 打开后写的\n\n同步照常\n')
    await run.page.evaluate(() => window.cn.setSettings({ appearance: { frame: 'a' } }))
    await run.page.reload()
    await expect(run.page.locator('.vault b')).toHaveText('测试库')
    await run.page.getByTestId('sync-btn').click()
    await run.page.getByText('立即同步', { exact: true }).click()
    await expect.poll(() => sh(v.bare, 'log', '--name-only', '--format=', 'main'), { timeout: 60_000 }).toContain('笔记/打开后写的.md')
    expect(stuckRefs(v.a).size).toBe(0)
    expect(recoverRefs(v.a)).toEqual(v.recover)
    expect(sh(v.a, 'status', '--porcelain', '--untracked-files=all')).toBe('')
    expect(mainLog(run.userData).split('\n').filter((l) => l.includes('[git] 旧版同步备份记号'))).toHaveLength(1)
    await run.app.close()
  } finally {
    rmRoot(root)
  }
})
