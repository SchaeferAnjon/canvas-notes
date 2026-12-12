// 书签管家插件的交付截图（task-0cdg7）：编的书签、编的网页 deeplearn.example（本机回放，不对外连），
// 浅色（樱花）、深色（墨夜）各一套，右栏 380 宽和网页占满：网页栏那一排、小窗、星标小卡、整理全部书签、设置整页每一页。
// 修前拿开发版跑同一份（CN_E2E_MAIN 指开发版编好的那一份，CN_BEFORE=1：那时没有小窗和设置整页，截「⋯」、星标小卡、设置 › 插件、设置 › 网页）。
// 跑法：CN_SHOTS=<目录> npx playwright test e2e/plug6-bookmarks-shots.spec.ts
import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launch, rail, widenRight } from './app'

test.skip(!process.env.CN_SHOTS, '只在截图时跑')
test.setTimeout(240_000)

const BEFORE = !!process.env.CN_BEFORE
const BUNDLED = join(__dirname, '../resources/bookmarkkeeper')

const ARTICLE = `<!doctype html><html lang="en"><title>__TITLE__</title>
<body style="font:17px/1.75 Georgia,serif;color:#2b1a1f;padding:26px 30px;max-width:760px;margin:0">
<div style="font:13px -apple-system,sans-serif;color:#6c5058">Chapter 2 · Calculus</div>
<h1 style="font-size:34px;line-height:1.2;margin:14px 0 6px">__TITLE__</h1>
<div style="font:13px -apple-system,sans-serif;color:#6c5058;margin-bottom:18px">By J. Rivera · Mar 3, 2026 · 9 min read</div>
<p>Backpropagation is nothing more than the chain rule, applied over and over, from the loss back to every weight. Once you see it that way, the algorithm writes itself.</p>
<div style="height:200px;border-radius:12px;background:linear-gradient(120deg,#c9d6f2,#e7d3ec 55%,#f3dfcf);margin:18px 0"></div>
<p>Each node stores two things on the forward pass: its output and the local derivative of that output with respect to its inputs. On the backward pass we multiply them together, edge by edge.</p>
<p>That is why training is roughly twice the cost of inference: one sweep forward, one sweep back.</p>
</body></html>`

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

let app: ElectronApplication
async function shot(l: Locator, name: string) {
  const dir = process.env.CN_SHOTS!
  mkdirSync(dir, { recursive: true })
  await l.page().waitForTimeout(350)
  // 走窗口的 capturePage：网页（webview）里的内容也截进去
  const b = (await l.boundingBox())!
  const rect = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
  const b64 = await app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 编的书签：书签栏三个、两个文件夹、标签和备注；最近添加的在前 */
export function seedBookmarks(ud: string) {
  mkdirSync(join(ud, 'web'), { recursive: true })
  const now = Date.now()
  const h = 3600_000
  const bm = (id: string, title: string, url: string, folder: string, ago: number, extra: Record<string, unknown> = {}) => ({ id, title, url, folder, addedMs: now - ago, ...extra })
  writeFileSync(
    join(ud, 'web', 'bookmarks.json'),
    JSON.stringify([
      bm('b1', 'Attention Is All You Need', 'https://papers.example/attention', '书签栏 / 论文', 2 * h, { tags: ['transformer'], note: '第 3 节的图' }),
      bm('b2', 'CS231n 课程笔记', 'https://cs231n.example/notes', '书签栏', 26 * h, { tags: ['课程'] }),
      bm('b3', '冰岛自驾路线', 'https://travel.example/iceland-ring-road', '其他书签 / 旅行', 3 * 24 * h),
      bm('b4', 'React 文档 · Hooks', 'https://react.example/reference/hooks', '书签栏 / 开发', 5 * 24 * h, { tags: ['前端'] }),
      bm('b5', '冷萃咖啡比例', 'https://coffee.example/cold-brew', '其他书签', 9 * 24 * h),
      bm('b6', 'Linear Algebra Done Right', 'https://books.example/ladr', '书签栏 / 论文', 20 * 24 * h, { tags: ['数学'] }),
    ]),
  )
}

function prepare(skin: string) {
  return (vault: string) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin, frame: 'b' } }))
    seedBookmarks(ud)
    // 设置整页「AI 整理」填过 Key 的样子（编的 Key，同设计页那张）
    mkdirSync(join(ud, 'web', 'bookmarkkeeper'), { recursive: true })
    writeFileSync(join(ud, 'web', 'bookmarkkeeper', 'storage.json'), JSON.stringify({ local: { aiConfig: { provider: 'zhipu', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash', apiKey: 'sk-demo-0000a1b2' } }, sync: {} }))
  }
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

for (const skin of ['sakura', 'ink'] as const) {
  test(`书签管家截图（${skin === 'ink' ? '深色' : '浅色'}）`, async () => {
    const tone = skin === 'ink' ? 'dark' : 'light'
    const p = `${BEFORE ? 'before' : 'after'}-${tone}`
    // 快捷书签存在 iCloud 的样子：测试用的「iCloud 容器」先建好（不碰真的 iCloud）
    const icloud = join(process.env.CN_SHOTS!, '.icloud-' + tone)
    mkdirSync(icloud, { recursive: true })
    const run = await launch({ 'a.md': '# a\n' }, { CN_BOOKMARKKEEPER_DIR: BUNDLED, CN_ICLOUD_CONTAINER: icloud }, prepare(skin))
    const { page } = run
    app = run.app
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
      await app.evaluate(({ session }, html) => {
        // 网页名照路径换：backprop 是加过书签的那一页，attention-visualized 是没加过的
        const titles: Record<string, string> = { '/backprop': 'Backpropagation, one step at a time', '/attention-visualized': 'Attention, visualized' }
        session.fromPartition('persist:web').protocol.handle('https', (req) => new Response(html.replaceAll('__TITLE__', titles[new URL(req.url).pathname] ?? 'Deep learning notes'), { headers: { 'content-type': 'text/html; charset=utf-8' } }))
      }, ARTICLE)
      await rail(page).getByRole('button', { name: '网页', exact: true }).click()
      await go(page, 'https://deeplearn.example/backprop')
      await page.mouse.move(700, 600)
      await shot(web(page), `${p}-380-row`)

      // 星标小卡（加上书签以后）
      const star = web(page).locator('.addr .star')
      await star.click()
      const card = web(page).getByRole('dialog', { name: '书签管家' })
      await expect(card).toBeVisible()
      await shot(web(page), `${p}-380-star`)
      await page.keyboard.press('Escape')
      await expect(card).toHaveCount(0)

      // 「⋯」：书签那一组、稍后再看
      await web(page).getByRole('button', { name: '更多', exact: true }).click()
      await shot(web(page), `${p}-380-more`)
      await page.keyboard.press('Escape')

      if (BEFORE) {
        // 整理全部书签：⌘K「书签管家」
        await page.keyboard.press('Meta+k')
        await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('书签管家')
        await page.keyboard.press('Enter')
        await expect(web(page).getByRole('list', { name: '书签管家列表' })).toBeVisible()
        await shot(web(page), `${p}-380-all`)
        await page.keyboard.press('Escape')
        // 设置 › 插件那一块、设置 › 网页和视频那一行
        await page.keyboard.press('Meta+,')
        const set = page.getByRole('dialog', { name: '设置', exact: true })
        await set.locator('.si', { hasText: /^插件$/ }).click()
        await set.getByRole('region', { name: '书签管家' }).scrollIntoViewIfNeeded()
        await shot(set, `${p}-set-plugins`)
        await set.locator('.si', { hasText: /^网页和视频$/ }).click()
        await shot(set, `${p}-set-web`)
        await set.getByRole('button', { name: '关闭', exact: true }).click()
        // 修前 BookmarkKeeper 自己的设置页：书签首页上点「设置」，在这个标签页里开它那一页
        await page.keyboard.press('Meta+t')
        await expect.poll(() => guest(page, 'location.href')).toBe('cn-ext://bookmarkkeeper/newtab/index.html')
        await expect.poll(() => guest(page, `!!document.querySelector('#bkTools a[href*="options"]')`)).toBe(true)
        await guest(page, `document.querySelector('#bkTools a[href*="options"]').click()`)
        await expect.poll(() => guest(page, 'location.pathname')).toBe('/options/options.html')
        await page.waitForTimeout(800)
        await shot(web(page), `${p}-380-options`)
        return
      }

      // 修后：网页栏那一排的书签管家，点开小窗
      // 右栏 380 宽时书签管家（排在最后）收进了拼图：拉到 600 宽让它露出来截图（拼图里那一行另截一张）
      await web(page).getByTestId('web-row1').getByRole('button', { name: '插件', exact: true }).click()
      await shot(web(page), `${p}-380-puzzle`)
      await page.keyboard.press('Escape')
      await widenRight(page, 220)
      // 拖完底下那句「布局已保存」4 秒多才收起：等它收起再截
      await expect(page.getByText('布局已保存')).toHaveCount(0, { timeout: 30_000 })
      const icon = web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="bookmarks"]')
      const pop = web(page).getByRole('dialog', { name: '书签管家', exact: true })
      await icon.click()
      await expect(pop.locator('.bm-recent')).toBeVisible()
      await shot(web(page), `${p}-380-popup`)
      await shot(pop, `${p}-pop-added`)
      // 小窗里「整理全部书签」
      await pop.getByRole('button', { name: '整理全部书签' }).click()
      await expect(web(page).getByRole('list', { name: '书签管家列表' })).toBeVisible()
      await shot(web(page), `${p}-380-all`)
      await page.keyboard.press('Escape')
      // 没加书签的一页
      await go(page, 'https://deeplearn.example/attention-visualized')
      await icon.click()
      await expect(pop.getByRole('button', { name: /为此标签页添加书签/ })).toBeVisible()
      await shot(web(page), `${p}-380-popup-new`)
      await shot(pop, `${p}-pop-new`)
      await page.keyboard.press('Escape')

      // 同一套外壳：剪藏、拦广告的小窗同尺寸截一张（和书签管家并排比）
      if (tone === 'light') {
        const own = (id: string) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator(`[data-plugin="${id}"]`)
        await own('clip').click()
        await shot(web(page).locator('[data-plugin-popup="clip"]'), `${p}-family-clip`)
        await page.keyboard.press('Escape')
        await web(page).getByTestId('web-row1').getByRole('button', { name: '插件', exact: true }).click()
        await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '拦广告' }).click()
        await shot(web(page).locator('[data-plugin-popup="adblock"]'), `${p}-family-adblock`)
        await page.keyboard.press('Escape')
        await icon.click()
        await shot(pop.first(), `${p}-family-bookmarks`)
        await page.keyboard.press('Escape')

        // 动图的帧（整个窗口 1440 × 900，16:10）：点图标 → 没加过的一页 → 添加 → 改文件夹、保存 → 稍后再看 → 整理全部书签
        const body = page.locator('body')
        let n = 0
        const frame = async () => shot(body, `gif/${String(++n).padStart(2, '0')}`)
        mkdirSync(join(process.env.CN_SHOTS!, 'gif'), { recursive: true })
        await frame()
        await icon.click()
        await expect(pop).toBeVisible()
        await frame()
        await pop.getByRole('button', { name: /为此标签页添加书签/ }).click()
        await expect(pop.getByRole('status')).toHaveText(/已添加书签/)
        await frame()
        await pop.getByRole('combobox', { name: '书签文件夹' }).selectOption('书签栏 / 论文')
        await frame()
        await pop.getByRole('button', { name: '保存', exact: true }).click()
        await frame()
        await pop.getByRole('switch', { name: '稍后再看' }).click()
        await frame()
        await pop.getByRole('button', { name: /整理全部书签/ }).click()
        await expect(web(page).getByRole('list', { name: '书签管家列表' })).toBeVisible()
        await frame()
        await page.keyboard.press('Escape')
        await frame()
      }

      // 网页占满
      await web(page).getByRole('button', { name: '更多', exact: true }).click()
      await web(page).getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: /^网页占满/ }).click()
      await page.waitForTimeout(500)
      await icon.click()
      await expect(pop).toBeVisible()
      await shot(page.locator('body'), `${p}-full-popup`)

      // 新标签页上的小窗（只有最近添加和下面两行）
      await page.keyboard.press('Escape')
      await page.keyboard.press('Meta+t')
      await expect.poll(() => guest(page, 'location.href')).toBe('cn-ext://bookmarkkeeper/newtab/index.html')
      await page.waitForTimeout(600)
      await icon.click()
      await expect(pop).toBeVisible()
      await shot(pop, `${p}-pop-newtab`)
      await shot(page.locator('body'), `${p}-full-newtab`)

      // 设置整页每一页
      await pop.getByRole('button', { name: '书签管家 设置' }).click()
      const set = page.getByRole('dialog', { name: '书签管家', exact: true })
      for (const [name, id] of [
        ['常规', 'general'],
        ['AI 整理', 'ai'],
        ['关于', 'about'],
      ] as const) {
        await set.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        await expect(set.getByTestId('settings-head').locator('h2')).toHaveText(name)
        await shot(set, `${p}-set-${id}`)
      }
      await set.getByRole('button', { name: '关闭', exact: true }).click()
      // 设置 › 网页和视频：新标签页那一行改成一行链接
      await page.keyboard.press('Meta+,')
      const app2 = page.getByRole('dialog', { name: '设置', exact: true })
      await app2.locator('.si', { hasText: /^网页和视频$/ }).click()
      await shot(app2, `${p}-set-web`)
      await app2.locator('.si', { hasText: /^插件$/ }).click()
      await app2.getByRole('region', { name: '书签管家' }).scrollIntoViewIfNeeded()
      await shot(app2, `${p}-set-plugins`)
    } finally {
      await run.close()
    }
  })
}
