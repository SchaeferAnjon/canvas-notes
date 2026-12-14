// 插件规范（task-ubzwo）真走一遍：开发者模式「加载已解压的插件」装说明页的最小示例「字数统计」，装插件时那一张按两组列能力，
// 顶栏多一颗图标、点开小窗数出中间这一篇的字，⌘K「显示字数」底栏说一句；能力两档：没写进清单的拒，改写每次问、拒绝就不做；
// 别人的插件页面死循环只卡它自己（上面一行「没有响应」、软件照常打字），连着 3 次自动停用；
// 在软件里运行的插件（受信任）要勾「我信任这个插件的作者」才能添加，它卡住主进程、软件被强制退出后，下次打开自动停用并说一句。
// CN_SHOTS=<目录> 时另跑截图：装插件那一张（三种）、顶栏小窗、用的那一刻问一句、没有响应那一行、上次卡住停用的提示，浅色（樱花）深色（墨夜）各一套，窗口 1440 × 900。
import { type ElectronApplication, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openNote, rmRoot, type Running } from './app'

const FIX = join(__dirname, 'fixtures', 'plugins')
const WORD_COUNT = join(__dirname, '..', '..', '..', 'docs', 'plugins', 'word-count')
const NOTE = '冰岛自驾计划.md'
const TEXT = '# 冰岛自驾计划\n\n第一天从雷克雅未克出发，沿一号公路往东。\n\n- [ ] 订冰洞团\n- [ ] 租四驱车\n'
const SHOTS = process.env.CN_SHOTS

const sheet = (page: Page) => page.locator('.pls-dlg')
const toast = (page: Page, text: string | RegExp) => page.locator('.cn-toast', { hasText: text })
/** 插件在后台出的事（连续出错停用、上次卡住了停用）在底栏那一格说（偏好「提示按四类放」，task-vv9nd） */
const barNotice = (page: Page, text: string | RegExp) => page.getByRole('contentinfo').getByTestId('plugin-spec-notice').filter({ hasText: text })

async function palette(page: Page, name: string) {
  await page.keyboard.press('Meta+k')
  await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill(name.replace(/…$/, ''))
  await page.locator('.pal-row').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${name}$`) }) }).first().click()
}

/** 在插件自己的页面里跑一段（主进程里按网址找到那个页面） */
const inPlugin = <T,>(app: ElectronApplication, file: string, code: string): Promise<T> =>
  app.evaluate(
    async ({ webContents }, [f, c]) => {
      const wc = webContents.getAllWebContents().reverse().find((w) => !w.isDestroyed() && w.getURL().startsWith('chrome-extension://') && w.getURL().endsWith('/' + f))
      if (!wc) return `__没有这个页面__ ${webContents.getAllWebContents().map((w) => w.getURL()).join(' ')}`
      // 页面正在重新载入（卡住后结束了进程）：这一下问不到，等下一轮
      try {
        return await wc.executeJavaScript(c)
      } catch (e) {
        return `__页面正在换__ ${String(e)}`
      }
    },
    [file, code] as const,
  ) as Promise<T>

async function load(r: Running, dir: string, name: string) {
  await r.app.evaluate((_e, d) => void (process.env.CN_PLUGIN_PICK = d), dir)
  await palette(r.page, '加载已解压的插件…')
  await expect(sheet(r.page)).toBeVisible()
  await expect(sheet(r.page).locator('b')).toHaveText(`添加「${name}」？`)
}

/** 截整个窗口（1440 × 900） */
async function shot(r: Running, name: string) {
  mkdirSync(SHOTS!, { recursive: true })
  await r.page.waitForTimeout(400)
  const b64 = await r.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from(b64, 'base64'))
}

test('装说明页的最小示例「字数统计」：装插件时那一张、顶栏小窗数字、⌘K 命令底栏说一句', async () => {
  const r = await launch({ [NOTE]: TEXT })
  const { page, app } = r
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openNote(page, '冰岛自驾计划')
    await load(r, WORD_COUNT, '字数统计')
    const s = sheet(page)
    await expect(s.locator('.s')).toHaveText('1.0.0 · 本机文件夹 · 开发者模式')
    // 不动网页：虚线框一行灰字；能动画布笔记只列一行
    await expect(s.getByRole('group', { name: '不动网页' })).toBeVisible()
    await expect(s.getByRole('group', { name: '能动画布笔记' }).locator('li')).toHaveText(['读你正在看的这一篇'])
    await expect(s.getByRole('button', { name: '添加插件' })).toBeEnabled()
    await s.getByRole('button', { name: '添加插件' }).click()
    await expect(toast(page, '已添加「字数统计」')).toBeVisible()
    await expect(s).toHaveCount(0)

    // 顶栏多一颗，点开小窗：插件自己的网页读中间这一篇
    const btn = page.locator('header.titlebar').getByRole('button', { name: '字数统计' })
    await expect(btn).toBeVisible()
    await btn.click()
    const pop = page.getByRole('dialog', { name: '字数统计' })
    await expect(pop).toBeVisible()
    const want = TEXT.replace(/\s/g, '').length
    await expect.poll(() => inPlugin(app, 'popup.html', `document.querySelector('#title').textContent + '|' + document.querySelector('#n').textContent`), { timeout: 15_000 }).toBe(`冰岛自驾计划|${want}`)
    // Esc 收起
    await page.keyboard.press('Escape')
    await expect(pop).toHaveCount(0)

    // ⌘K 里的命令交给插件后台，后台在底栏说一句
    await palette(page, '显示字数')
    await expect(toast(page, `《冰岛自驾计划》${want} 字`)).toBeVisible({ timeout: 15_000 })
  } finally {
    await r.close()
  }
})

test('能力两档：清单里没写的拒；往末尾添加一次一个提交署名插件；改写每次问，拒绝不做、允许才做；右栏没开网页时拿到 null', async () => {
  const r = await launch({ [NOTE]: TEXT })
  const { page, app, vault } = r
  try {
    await openNote(page, '冰岛自驾计划')
    await load(r, join(FIX, 'probe'), '接口探针')
    await expect(sheet(page).getByRole('group', { name: '能动画布笔记' }).locator('li')).toHaveText(['读你正在看的这一篇', '新建笔记、往笔记末尾添加', '改写、删除笔记使用时询问'])
    await sheet(page).getByRole('button', { name: '添加插件' }).click()
    await page.locator('header.titlebar').getByRole('button', { name: '接口探针' }).click()
    await expect.poll(() => inPlugin<string>(app, 'probe.html', `document.querySelector('#s').textContent`)).toBe('有 chrome.canvasNotes 0.1.0')
    const probe = (name: string, args: unknown[]) => inPlugin<{ ok: boolean; value?: unknown; error?: string }>(app, 'probe.html', `window.probe(${JSON.stringify(name)}, ${JSON.stringify(args)})`)

    // 没写 notes.read、ai 的：拒，说清要写哪一项
    expect(await probe('notes.read', [NOTE])).toEqual({ ok: false, error: 'chrome.canvasNotes.notes.read 要在 manifest.json 的 canvas_notes 里写 notes.read' })
    expect((await probe('ai.ask', [{ prompt: '你好' }])).error).toMatch(/写 ai$/)
    // 写了的：读正在看的这一篇
    expect((await probe('notes.getActive', [])).value).toMatchObject({ path: NOTE, title: '冰岛自驾计划', kind: 'doc' })
    // 往末尾添加：一次一个提交，说明写插件名
    expect((await probe('notes.append', [NOTE, '> 从插件来的一句'])).ok).toBe(true)
    expect(readFileSync(join(vault, NOTE), 'utf8')).toBe(TEXT + '\n> 从插件来的一句\n')
    expect(execFileSync('git', ['-C', vault, 'log', '-1', '--format=%s'], { encoding: 'utf8' }).trim()).toBe('插件「接口探针」：往《冰岛自驾计划》末尾添加')
    // 编辑器里也看到了（外部改动合进正开着的这一篇）
    await expect(page.locator('.pane:not([hidden]) .cm-content')).toContainText('从插件来的一句')

    // 改写：问用户；拒绝不做
    const asking = probe('notes.replace', [NOTE, { from: '订冰洞团', text: '订冰洞团（已订）' }])
    const ask = page.getByRole('alertdialog', { name: '「接口探针」要改写《冰岛自驾计划》' })
    await expect(ask).toBeVisible()
    await ask.getByRole('button', { name: '拒绝' }).click()
    expect(await asking).toEqual({ ok: false, error: '用户没有允许 notes.replace' })
    expect(readFileSync(join(vault, NOTE), 'utf8')).not.toContain('已订')
    // 再来一次，允许
    const again = probe('notes.replace', [NOTE, { from: '订冰洞团', text: '订冰洞团（已订）' }])
    await ask.getByRole('button', { name: '允许' }).click()
    expect((await again).ok).toBe(true)
    expect(readFileSync(join(vault, NOTE), 'utf8')).toContain('订冰洞团（已订）')

    // 只动画布笔记的插件放在顶栏，右栏没开网页：activePage 是 null（小窗里写「先打开一个网页」）
    expect(await probe('web.activePage', [])).toEqual({ ok: true, value: null })
    // 底栏放一项
    expect((await probe('statusBar.set', [{ id: 'n', text: '探针 · 3 次' }])).ok).toBe(true)
    await expect(page.getByText('探针 · 3 次', { exact: true })).toBeVisible()
  } finally {
    await r.close()
  }
})

test('别人的插件页面死循环只卡它自己：上面一行没有响应、软件照常打字；连着 3 次自动停用', async () => {
  test.setTimeout(180_000)
  const r = await launch({ [NOTE]: TEXT })
  const { page, app } = r
  try {
    await openNote(page, '冰岛自驾计划')
    await openNote(page, '冰岛自驾计划')
    await load(r, join(FIX, 'hang-page'), '卡住的小窗')
    await sheet(page).getByRole('button', { name: '添加插件' }).click()
    await expect(toast(page, '已添加「卡住的小窗」')).toBeVisible()
    const btn = page.locator('header.titlebar').getByRole('button', { name: '卡住的小窗' })
    for (let i = 1; i <= 3; i++) {
      if (!(await page.getByRole('dialog', { name: '卡住的小窗' }).count())) await btn.click()
      const pop = page.getByRole('dialog', { name: '卡住的小窗' })
      await expect.poll(() => inPlugin(app, 'hang.html', 'typeof window.hang')).toBe('function')
      await inPlugin(app, 'hang.html', 'window.hang(), 1')
      if (i < 3) {
        await expect(pop.getByRole('alert')).toHaveText('「卡住的小窗」没有响应重新载入·停用', { timeout: 20_000 })
        if (i === 1) {
          // 软件照常：中间这一篇还能打字（点进正文，小窗照常收起）
          await page.locator('.pane:not([hidden]) .cm-content').click()
          await page.keyboard.press('Meta+ArrowDown')
          await page.keyboard.type('还能打字')
          await expect(page.locator('.pane:not([hidden]) .cm-content')).toContainText('还能打字')
          await expect(pop).toHaveCount(0)
          continue
        }
        await pop.getByRole('button', { name: '重新载入' }).click()
      }
    }
    await expect(barNotice(page, '已停用「卡住的小窗」：连续出错 3 次')).toBeVisible({ timeout: 60_000 })
    await expect(btn).toHaveCount(0)
    const row = (await page.evaluate(() => window.cnPluginSpec.rows())).find((x) => x.name === '卡住的小窗')!
    expect(row.enabled).toBe(false)
    expect(row.disabled?.reason).toBe('error')
  } finally {
    await r.close()
  }
})

test('在软件里运行的插件：勾了信任才能添加；卡住主进程、被强制退出后，下次打开自动停用并说一句', async () => {
  test.setTimeout(180_000)
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-trusted-'))
  const userData = join(root, 'user-data')
  const r = await launch({ [NOTE]: TEXT }, { CN_USER_DATA: userData })
  let r2: Running | null = null
  try {
    const { page } = r
    await load(r, join(FIX, 'trusted-hang'), '卡住测试')
    const s = sheet(page)
    await expect(s.locator('.pls-trust .h')).toHaveText('在画布笔记里面运行')
    await expect(s.locator('.pls-trust')).toContainText('它要测试卡住画布笔记以后，下次打开会不会自动停用。')
    const add = s.getByRole('button', { name: '添加插件' })
    await expect(add).toBeDisabled()
    await s.getByRole('checkbox', { name: '我信任这个插件的作者' }).check()
    await expect(add).toBeEnabled()
    await add.click()
    await expect(toast(page, '已添加「卡住测试」')).toBeVisible()

    // ⌘K「卡住主进程」：插件在主进程里死循环，看门的线程记下是它
    // 点了以后主进程卡住：不等这一下点完（Playwright 的回话也要经主进程）
    await page.keyboard.press('Meta+k')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('卡住主进程')
    await expect(page.locator('.pal-row.on .nm')).toHaveText('卡住主进程')
    void page.keyboard.press('Enter').catch(() => undefined)
    const hang = join(userData, 'plugins', 'hang.json')
    await expect.poll(() => existsSync(hang), { timeout: 30_000 }).toBe(true)
    expect(JSON.parse(readFileSync(hang, 'utf8')).id).toMatch(/^[a-p]{32}$/)
    // 用户强制退出
    r.app.process().kill('SIGKILL')
    await new Promise((ok) => r.app.process().once('exit', ok))

    // 下次打开：自动停用，底栏那一格说一句
    r2 = await launch({ [NOTE]: TEXT }, { CN_USER_DATA: userData })
    await expect(barNotice(r2.page, '上次「卡住测试」卡住了画布笔记，已停用')).toBeVisible({ timeout: 20_000 })
    const row = (await r2.page.evaluate(() => window.cnPluginSpec.rows())).find((x) => x.name === '卡住测试')!
    expect(row).toMatchObject({ enabled: false, disabled: { reason: 'hang' } })
    expect(existsSync(hang)).toBe(false)
  } finally {
    await r2?.close()
    await r.close().catch(() => undefined)
    rmRoot(root)
  }
})

for (const skin of ['sakura', 'ink'] as const) {
  test(`截图：${skin === 'ink' ? '深色' : '浅色'}，装插件那一张三种、顶栏小窗、问一句、没有响应、卡住后停用`, async () => {
    test.skip(!SHOTS, '只在截图时跑')
    test.setTimeout(240_000)
    const root = mkdtempSync(join(tmpdir(), 'cn-e2e-shots-'))
    const userData = join(root, 'user-data')
    mkdirSync(userData, { recursive: true })
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    const r = await launch({ [NOTE]: TEXT }, { CN_USER_DATA: userData })
    let r2: Running | null = null
    const { page, app } = r
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await openNote(page, '冰岛自驾计划')
      // 两组都要（设计页「网页高亮」）
      await load(r, join(FIX, 'highlight'), '网页高亮')
      await shot(r, `${skin}-install-highlight`)
      await sheet(page).getByRole('button', { name: '取消' }).click()
      // 只动画布笔记（说明页的最小示例）
      await load(r, WORD_COUNT, '字数统计')
      await shot(r, `${skin}-install-count`)
      await sheet(page).getByRole('button', { name: '添加插件' }).click()
      await expect(toast(page, '已添加「字数统计」')).toBeVisible()
      // 受信任的
      await load(r, join(FIX, 'trusted-hang'), '卡住测试')
      await shot(r, `${skin}-install-trusted`)
      await sheet(page).getByRole('checkbox', { name: '我信任这个插件的作者' }).check()
      await shot(r, `${skin}-install-trusted-checked`)
      await sheet(page).getByRole('button', { name: '添加插件' }).click()
      await expect(toast(page, '已添加「卡住测试」')).toBeVisible()
      // 顶栏小窗
      await page.locator('header.titlebar').getByRole('button', { name: '字数统计' }).click()
      await expect.poll(() => inPlugin(app, 'popup.html', `document.querySelector('#n').textContent`)).not.toBe('0')
      await shot(r, `${skin}-toolbar-popup`)
      await page.keyboard.press('Escape')
      // 用的那一刻问一句
      await load(r, join(FIX, 'probe'), '接口探针')
      await sheet(page).getByRole('button', { name: '添加插件' }).click()
      await page.locator('header.titlebar').getByRole('button', { name: '接口探针' }).click()
      await expect.poll(() => inPlugin<string>(app, 'probe.html', `document.querySelector('#s').textContent`)).toMatch(/^有/)
      const asking = inPlugin(app, 'probe.html', `window.probe('notes.replace', [${JSON.stringify(NOTE)}, { from: '订冰洞团', text: '订冰洞团（已订）' }])`)
      const ask = page.getByRole('alertdialog', { name: '「接口探针」要改写《冰岛自驾计划》' })
      await expect(ask).toBeVisible()
      await shot(r, `${skin}-ask-edit`)
      await ask.getByRole('button', { name: '拒绝' }).click()
      await asking
      await page.keyboard.press('Escape')
      // 没有响应那一行
      await load(r, join(FIX, 'hang-page'), '卡住的小窗')
      await sheet(page).getByRole('button', { name: '添加插件' }).click()
      await expect(toast(page, '已添加「卡住的小窗」')).toBeVisible()
      await page.locator('header.titlebar').getByRole('button', { name: '卡住的小窗' }).click()
      await expect.poll(() => inPlugin(app, 'hang.html', 'typeof window.hang')).toBe('function')
      await inPlugin(app, 'hang.html', 'window.hang(), 1')
      await expect(page.getByRole('dialog', { name: '卡住的小窗' }).getByRole('alert')).toBeVisible({ timeout: 20_000 })
      await shot(r, `${skin}-page-hung`)
      await page.keyboard.press('Escape')
      // 卡住主进程、强制退出、再开：底栏那一格那一句
      await page.keyboard.press('Meta+k')
      await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('卡住主进程')
      await expect(page.locator('.pal-row.on .nm')).toHaveText('卡住主进程')
      void page.keyboard.press('Enter').catch(() => undefined)
      await expect.poll(() => existsSync(join(userData, 'plugins', 'hang.json')), { timeout: 30_000 }).toBe(true)
      r.app.process().kill('SIGKILL')
      await new Promise((ok) => r.app.process().once('exit', ok))
      r2 = await launch({ [NOTE]: TEXT }, { CN_USER_DATA: userData })
      await r2.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await expect(barNotice(r2.page, '上次「卡住测试」卡住了画布笔记，已停用')).toBeVisible({ timeout: 20_000 })
      await shot(r2, `${skin}-hang-notice`)
    } finally {
      await r2?.close()
      await r.close().catch(() => undefined)
      rmRoot(root)
    }
  })
}
