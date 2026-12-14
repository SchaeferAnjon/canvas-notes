// 库里的大 GIF 提示了才转成视频（task-va5o6，用户：「2 不用自动转, 你可以在软件上提示我」）。GIF 是脚本现画的（fixtures/gif.ts，25 MB），不上网。真点：
// 1. 访达里拖进文档一张 25 MB 的 GIF：马上出提示「这张图 25 MB，转成视频约 … KB」带「不用」「转换」；点「不用」什么都不变（GIF、链接、没有 MP4），本机记下；
//    再拖一张点「转换」：MP4 出来、文档里换成播放器在放（静音循环，同原来的 GIF）、链接改了、GIF 进了废纸篓（测试的临时文件夹）、只多一次提交；
//    重开软件：点过「不用」的那张不再问，库里另一张本来就有的大 GIF 在后台查到、提示一次。
// 2. 转换失败（移到废纸篓那一步不成）：报原因，GIF、链接、提交都不动。
// 3. 推送前的大文件提醒（点「提交」）里那张 GIF 也带「不用」「转换」；设置 › Git 和同步「大文件」列着它，在那里点「转换」也转得成。
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { gitAct, launch, openNote, pane, rmRoot, type Running } from './app'
import { bigGif } from './fixtures/gif'
import { shotPart, shotTone, shotWindow } from './shots'

const git = (vault: string, ...args: string[]) => execFileSync('git', ['-C', vault, ...args], { encoding: 'utf8' }).trim()
const toast = (page: Page) => page.getByTestId('toast')
/** 提示条上的字（不连按钮） */
const said = (page: Page) => page.getByTestId('toast-text')
/** 转好了、没转成：后台的事，底栏那一格说（偏好「提示按四类放」，task-vv9nd） */
const barSaid = (page: Page) => page.getByTestId('toast-bar-text')
const NOTE = '# 动图\n\n第一段。\n'
/** 76 帧 640×480 的彩条：25 MB；第二张左上角一块透明，内容不一样 */
const GIF_A = bigGif({ frames: 76 })
const GIF_B = bigGif({ frames: 76, transparent: true })

/** 像从访达里拖一个文件到文档最后：源文件放在库里 . 开头的文件夹（软件扫库时跳过），用 cnGif.read 取到字节，造一个 File 松在文末 */
async function dropGif(page: Page, src: string, name: string) {
  const end = (await pane(page).locator('.cm-content .cm-line').last().boundingBox())!
  await page.evaluate(
    async ({ src, name, x, y }) => {
      const bytes = await window.cnGif.read(src)
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(bytes)], name, { type: "image/gif" }))
      const at = document.elementFromPoint(x, y)!
      at.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
      at.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }))
    },
    { src, name, x: end.x + 20, y: end.y + end.height / 2 },
  )
}

/** 提示条上的一颗按钮 */
const btn = (page: Page, name: string) => toast(page).getByRole('button', { name, exact: true })

const playing = async (page: Page, n: number) => {
  const v = pane(page).locator('.cm-content .cm-image video').nth(n)
  await expect(v).toHaveAttribute('data-mode', 'loop')
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => !e.paused && e.loop && e.muted)).toBe(true)
  const t0 = await v.evaluate((e: HTMLVideoElement) => e.currentTime)
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.currentTime)).toBeGreaterThan(t0 + 0.2)
  return v
}

test('拖进 25 MB 的 GIF：提示大小和估算；「不用」什么都不变、重开不再问；再拖一张点「转换」：MP4 在放、链接改了、GIF 进废纸篓、提交一次；重开后后台提示库里本来就有的那张', async () => {
  test.setTimeout(150_000)
  const run = await launch({ '动图.md': NOTE, '.素材/大动图.gif': GIF_A, '.素材/第二张.gif': GIF_B }, { CN_GIF_FIRST_MS: '600000' })
  const { page, vault, userData, trash } = run
  let closed = false
  try {
    await shotTone(page)
    await openNote(page, '动图')
    // 1. 拖进第一张：马上提示，字里有大小和估算
    await dropGif(page, '.素材/大动图.gif', '大动图.gif')
    await expect.poll(() => existsSync(join(vault, '附件/动图/大动图.gif'))).toBe(true)
    await expect(said(page)).toHaveText(/^这张图 25 MB，转成视频约 \d+ KB$/, { timeout: 20_000 })
    await expect(btn(page, '不用')).toBeVisible()
    await expect(btn(page, '转换')).toBeVisible()
    await shotWindow(run, 'gif-1-提示')
    await shotPart(toast(page), 'gif-1-提示条')
    // 「不用」：什么都不变，本机记下
    await btn(page, '不用').click()
    await expect(toast(page)).toHaveCount(0)
    await expect.poll(() => readFileSync(join(vault, '动图.md'), 'utf8')).toContain('附件/动图/大动图.gif)')
    expect(existsSync(join(vault, '附件/动图/大动图.mp4'))).toBe(false)
    expect(existsSync(join(vault, '附件/动图/大动图.gif'))).toBe(true)
    await expect(pane(page).locator('.cm-content .cm-image img')).toHaveCount(1)
    await expect.poll(() => (existsSync(join(userData, 'big-gif.json')) ? readFileSync(join(userData, 'big-gif.json'), 'utf8') : '')).toContain('附件/动图/大动图.gif')

    // 2. 再拖一张，点「转换」
    await dropGif(page, '.素材/第二张.gif', '第二张.gif')
    await expect(said(page)).toHaveText(/^这张图 25 MB，转成视频约 \d+ KB$/, { timeout: 20_000 })
    await expect.poll(() => readFileSync(join(vault, '动图.md'), 'utf8')).toContain('附件/动图/第二张.gif)')
    const before = Number(git(vault, 'rev-list', '--count', 'HEAD'))
    const t0 = Date.now()
    await btn(page, '转换').click()
    await expect(barSaid(page)).toHaveText(/^已转换为视频：第二张\.mp4 · \d+ KB$/, { timeout: 60_000 })
    console.log(`[转换] 点「转换」到出「已转换」：${((Date.now() - t0) / 1000).toFixed(1)} 秒`)
    await shotPart(barSaid(page), 'gif-2-已转换')
    // MP4 出来了；GIF 进了测试的废纸篓；链接换成 MP4
    expect(readFileSync(join(vault, '附件/动图/第二张.mp4')).subarray(4, 8).toString()).toBe('ftyp')
    expect(existsSync(join(vault, '附件/动图/第二张.gif'))).toBe(false)
    expect(readdirSync(trash).some((f) => f.endsWith('第二张.gif'))).toBe(true)
    await expect.poll(() => readFileSync(join(vault, '动图.md'), 'utf8')).toContain('附件/动图/第二张.mp4)')
    expect(readFileSync(join(vault, '动图.md'), 'utf8')).not.toContain('第二张.gif')
    // 只多一次换视频的提交（之前没提交的那几处先单独提交，这一次里只有 GIF → MP4 和改了链接的那篇）
    await expect.poll(() => git(vault, 'log', '-1', '--format=%s')).toBe('转换为视频：附件/动图/第二张.gif → 附件/动图/第二张.mp4')
    expect(git(vault, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual(['动图.md', '附件/动图/第二张.gif', '附件/动图/第二张.mp4'])
    expect(Number(git(vault, 'rev-list', '--count', 'HEAD'))).toBeLessThanOrEqual(before + 2)
    // 文档里换成播放器，在放（没声音的短片：静音循环，看着同原来的 GIF），76 帧 × 0.1 秒
    await expect(pane(page).locator('.cm-content .cm-image video')).toHaveCount(1)
    const v = await playing(page, 0)
    expect(await v.evaluate((e: HTMLVideoElement) => [e.videoWidth, e.videoHeight, Math.round(e.duration * 10)])).toEqual([640, 480, 76])
    await shotWindow(run, 'gif-3-转好在放')

    // 3. 重开软件（同一个库、同一个设置目录）：库里放一张「本来就有」的大 GIF；点过「不用」的那张不再问，后台查到的这张提示一次
    copyFileSync(join(vault, '附件/动图/大动图.gif'), join(vault, '附件/动图/老的.gif'))
    git(vault, 'add', '-A')
    git(vault, '-c', 'user.name=T', '-c', 'user.email=t@e', 'commit', '-q', '-m', '老的')
    await run.app.close()
    closed = true
    const app = await electron.launch({
      executablePath: electronPath as unknown as string,
      args: [join(__dirname, '../out/main/index.js')],
      env: { ...process.env, CN_VAULT: vault, CN_USER_DATA: userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: trash, CN_GIF_FIRST_MS: '800' },
    })
    try {
      const p2 = await app.firstWindow()
      await expect(p2.locator('.vault b')).toHaveText('测试库')
      await expect(said(p2)).toHaveText(/^「老的\.gif」25 MB，转成视频约 \d+ KB$/, { timeout: 30_000 })
      await btn(p2, '不用').click()
      // 再等一会儿：点过「不用」的两张都不再问
      await p2.waitForTimeout(3000)
      await expect(toast(p2)).toHaveCount(0)
      expect(readFileSync(join(userData, 'big-gif.json'), 'utf8')).toContain('附件/动图/老的.gif')
    } finally {
      await app.close()
    }
  } finally {
    if (closed) rmRoot(dirname(vault))
    else await run.close()
  }
})

test('转换失败（移到废纸篓那一步不成）：说原因，GIF、链接、提交都不动', async () => {
  test.setTimeout(90_000)
  const files = { '坏.md': '# 坏\n\n![[坏的.gif]]\n', '附件/坏的.gif': GIF_A }
  // 「废纸篓」指到一个不存在的文件夹：挪 GIF 那一步一定失败
  const run: Running = await launch(files, { CN_GIF_FIRST_MS: '800', CN_TRASH_DIR: '/nonexistent/cn-trash' })
  const { page, vault } = run
  try {
    const head = git(vault, 'rev-parse', 'HEAD')
    await expect(said(page)).toHaveText(/^「坏的\.gif」25 MB，转成视频约 \d+ KB$/, { timeout: 30_000 })
    await btn(page, '转换').click()
    await expect(barSaid(page)).toHaveText(/^「坏的\.gif」转换失败：/, { timeout: 60_000 })
    expect(readFileSync(join(vault, '坏.md'), 'utf8')).toBe(files['坏.md'])
    expect(existsSync(join(vault, '附件/坏的.gif'))).toBe(true)
    expect(existsSync(join(vault, '附件/坏的.mp4'))).toBe(false)
    expect(git(vault, 'rev-parse', 'HEAD')).toBe(head)
    expect(git(vault, 'status', '--porcelain')).toBe('')
  } finally {
    await run.close()
  }
})

test('推送前的大文件提醒里那张 GIF 也带「不用」「转换」；设置 › Git 和同步「大文件」列着它，点「转换」转得成', async () => {
  test.setTimeout(120_000)
  const run = await launch({ '推送.md': '# 推送\n\n开头。\n' }, { CN_GIF_FIRST_MS: '600000' })
  const { page, vault } = run
  try {
    await shotTone(page)
    // 访达里直接放进库一张大 GIF、笔记里写上它（没提交）
    mkdirSync(join(vault, '附件'), { recursive: true })
    writeFileSync(join(vault, '附件/录屏.gif'), GIF_A)
    writeFileSync(join(vault, '推送.md'), '# 推送\n\n开头。\n\n![录屏](附件/录屏.gif)\n')
    await expect(page.getByTestId('git-changed')).toContainText('未提交', { timeout: 15_000 })
    await gitAct(page, '提交')
    await expect(said(page)).toHaveText(/^「录屏\.gif」25 MB，大于 20 MB：同步会变慢 · 转成视频约 \d+ KB$/, { timeout: 30_000 })
    await expect(btn(page, '转换')).toBeVisible()
    await shotPart(toast(page), 'gif-4-推送提醒')
    await btn(page, '不用').click()
    await expect(toast(page)).toHaveCount(0)

    // 设置 › Git 和同步「大文件」：列着它（点过「不用」也在），点「转换」
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: 'Git 和同步', exact: true }).click()
    const list = page.getByTestId('large-files')
    await expect(list.locator('li')).toHaveCount(1)
    await expect(list.locator('li')).toContainText('附件/录屏.gif')
    await expect(list.locator('li')).toContainText('25 MB')
    await list.locator('li').scrollIntoViewIfNeeded()
    await shotWindow(run, 'gif-5-设置大文件')
    await list.getByRole('button', { name: '转换', exact: true }).click()
    // 设置开着（盖住了底栏）：照旧弹在设置自己的左栏最下面（同一句、同一个 testId）
    await expect(barSaid(page)).toHaveText(/^已转换为视频：录屏\.mp4 · \d+ KB$/, { timeout: 60_000 })
    {
      const t = (await barSaid(page).boundingBox())!
      const nav = (await page.locator('.set-back .set-nav').boundingBox())!
      expect(t.x >= nav.x && t.x + t.width <= nav.x + nav.width).toBe(true)
    }
    await expect(page.locator('[data-row="largeFiles"]')).toContainText('没有大于 20 MB 的文件')
    await expect.poll(() => readFileSync(join(vault, '推送.md'), 'utf8')).toContain('![录屏](附件/录屏.mp4)')
    expect(existsSync(join(vault, '附件/录屏.gif'))).toBe(false)
    await expect.poll(() => git(vault, 'log', '-1', '--format=%s')).toBe('转换为视频：附件/录屏.gif → 附件/录屏.mp4')
  } finally {
    await run.close()
  }
})
