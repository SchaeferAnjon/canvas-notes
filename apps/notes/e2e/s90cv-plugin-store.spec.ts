// 插件商店（task-s90cv，设计页「插件商店」方向 A，用户 12-12「都按照推荐来」：单独一页「发现」、按钮叫「移除」、移除后设置留着）。真点：
// - 先在设置 › 隐私和联网里关掉「微信读书同步划线」（微信读书的一项设置），库里有一篇微信读书的书摘；
// - 插件页「我的插件」：微信读书卡片底下 详情 · 设置 · 移除；点「移除」先问一句（库里的书摘、划线和笔记不会删除），按「移除」：
//   卡片没了、左栏个数 7 → 6、网页栏那一颗没了、隐私页那一行没了，左栏底下「已移除「微信读书」 · 撤销」；点「撤销」回来；
// - 再移除一次，去「发现」：微信读书写「安装」，别的写「已安装」，回想「即将推出」；点「安装」弹「添加「微信读书」？」两组能力，
//   点「添加插件」：「已安装「微信读书」」，卡片换成已安装，「我的插件」里回来、网页栏那一颗回来，书摘一个字没动，同步划线还是关着；
// - 搜索、分类、排序；详情页（截图、介绍、出现在哪、更新记录、权限、信息），「‹ 发现」回去；
// - 推荐的 Chrome 扩展程序点「Chrome 应用商店」：测试模式不真打开，只记跳去哪（main/web/chrome-store.ts 的 guardStoreInTest）；
// - 右栏 380 宽：左栏收起，顶上「我的插件 | 发现」两格切换，卡片一列；
// - 关掉软件后移除记在 <设置目录>/plugins/state.json 里（下次打开照它）。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { dirname, join } from 'node:path'
import { launch, rail, rmRoot, webMore } from './app'

let server: Server
let port = 0
test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><html lang="en"><title>Ice caves</title><body style="font:16px/1.6 Georgia,serif;padding:22px"><h1>Ice caves</h1><p>Meltwater carves tunnels.</p></body></html>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as { port: number }).port
})
test.afterAll(() => server.close())

const BOOK = '阅读/置身事内.md'
const BOOK_TEXT = '---\n来源: 微信读书\n书名: 置身事内\n---\n\n# 置身事内\n\n> 地方政府的收入，很大一部分来自土地。\n\n想法：第三章讲得最清楚。\n'
const web = (page: Page) => page.getByRole('complementary', { name: '网页' }).first()
const webRow = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' })

async function openWeb(page: Page) {
  await rail(page).getByRole('button', { name: '网页', exact: true }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(`http://127.0.0.1:${port}/`)
  await addr.press('Enter')
  await expect(webRow(page).locator('[data-plugin="clip"]')).toBeVisible()
}

async function privacy(page: Page) {
  await page.keyboard.press('Meta+,')
  await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '隐私和联网' }).click()
  return page.getByRole('dialog', { name: '设置', exact: true })
}

test('移除微信读书、撤销、去「发现」装回来（书摘和设置都在）、搜索分类排序、详情、推荐的 Chrome 扩展程序只记跳去哪、380 宽两格切换、移除记进插件的状态文件', async () => {
  test.setTimeout(240_000)
  // 假 Chrome 目录（「从 Chrome 导入」列 Chrome 用户时读它，不碰本机的 Chrome）
  const env: Record<string, string> = {}
  const run = await launch({ [BOOK]: BOOK_TEXT, '冰岛自驾计划.md': '# 冰岛自驾计划\n' }, env, (vault) => {
    const ud = join(dirname(vault), 'user-data')
    mkdirSync(ud, { recursive: true })
    env.CN_CHROME_ROOT = join(dirname(vault), 'chrome')
    mkdirSync(join(env.CN_CHROME_ROOT, 'Default'), { recursive: true })
    writeFileSync(join(env.CN_CHROME_ROOT, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '测试用户' } }, profiles_order: ['Default'] } }))
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: 'sakura', frame: 'b' } }))
  })
  const { page } = run
  let closed = false
  try {
    await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    // 微信读书的一项设置：关掉同步划线
    const set = await privacy(page)
    const sync = set.getByRole('switch', { name: '微信读书同步划线' })
    await expect(sync).toHaveAttribute('aria-checked', 'true')
    await sync.click()
    await expect(sync).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')

    await openWeb(page)
    await expect(webRow(page).locator('[data-own="weread"]')).toHaveCount(1)
    // 网页占满（插件页宽、左栏在）
    await page.keyboard.press('Control+Meta+Backslash')
    await webMore(page, '插件')
    const pg = page.getByRole('dialog', { name: '插件' })
    const nav = pg.getByRole('navigation', { name: '插件分页' })
    await expect(nav.getByRole('button', { name: /我的插件/ })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('button', { name: /我的插件/ }).locator('.n')).toHaveText('7')
    const own = pg.getByRole('list', { name: '内置插件' })
    const card = own.getByRole('listitem', { name: '微信读书' })
    await expect(card.getByRole('button')).toHaveText(['详情', '设置', '移除'])
    await expect(card.locator('.plug-desc')).toHaveText('在右栏读微信读书，划线自动进中间开着的笔记。')

    // 移除：先问一句；取消不动
    await card.getByRole('button', { name: '移除 微信读书' }).click()
    const ask = page.getByRole('dialog', { name: '移除「微信读书」？' })
    await expect(ask).toContainText('画布笔记自带 · 1.0.0')
    await expect(ask).toContainText('库里的书摘、划线和笔记不会删除。移除后可以在「发现」中重新安装。')
    await ask.getByRole('button', { name: '取消' }).click()
    await expect(ask).toHaveCount(0)
    await expect(card).toHaveCount(1)
    // 点框外面也是取消，插件页还开着
    await card.getByRole('button', { name: '移除 微信读书' }).click()
    await page.mouse.click(20, 450)
    await expect(ask).toHaveCount(0)
    await expect(card).toHaveCount(1)
    await card.getByRole('button', { name: '移除 微信读书' }).click()
    await ask.getByRole('button', { name: '移除', exact: true }).click()
    await expect(card).toHaveCount(0)
    await expect(own.getByRole('listitem')).toHaveCount(6)
    await expect(nav.getByRole('button', { name: /我的插件/ }).locator('.n')).toHaveText('6')
    const toast = page.getByTestId('plugin-removed')
    await expect(page.getByTestId('plugin-removed-text')).toHaveText('已移除「微信读书」')
    // 移除了：网页栏那一颗没了
    await expect(webRow(page).locator('[data-own="weread"]')).toHaveCount(0)
    // 撤销：回来
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect(card).toHaveCount(1)
    await expect(nav.getByRole('button', { name: /我的插件/ }).locator('.n')).toHaveText('7')

    // 再移除，去「发现」装回来
    await card.getByRole('button', { name: '移除 微信读书' }).click()
    await ask.getByRole('button', { name: '移除', exact: true }).click()
    await expect(card).toHaveCount(0)
    await nav.getByRole('button', { name: '发现' }).click()
    await expect(nav.getByRole('button', { name: '发现' })).toHaveAttribute('aria-current', 'page')
    const shelf = pg.getByRole('list', { name: '插件目录' })
    await expect(shelf.getByRole('listitem')).toHaveCount(8)
    await expect(pg.getByText('画布笔记自带 · 8')).toBeVisible()
    await expect(shelf.getByRole('listitem', { name: '剪藏' })).toContainText('已安装')
    await expect(shelf.getByRole('listitem', { name: '剪藏' })).toContainText('收集 · 更新于 12月11日')
    await expect(shelf.getByRole('listitem', { name: '回想' })).toContainText('即将推出')
    await expect(shelf.getByRole('listitem', { name: '回想' }).getByRole('button', { name: /安装/ })).toHaveCount(0)
    const wr = shelf.getByRole('listitem', { name: '微信读书' })
    await wr.getByRole('button', { name: '安装 微信读书' }).click()
    const sheet = page.getByRole('dialog', { name: '添加「微信读书」？' })
    await expect(sheet).toContainText('1.0.0 · 画布笔记自带')
    await expect(sheet.getByRole('group', { name: '能动网页' })).toContainText('weread.qq.com')
    await expect(sheet.getByRole('group', { name: '能动画布笔记' }).locator('li')).toHaveText(['读你正在看的这一篇', '读你库里所有笔记', '新建笔记、往笔记末尾添加'])
    // 自带的不要「我信任这个插件的作者」那一勾
    await expect(sheet.getByRole('checkbox')).toHaveCount(0)
    await sheet.getByRole('button', { name: '添加插件' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByTestId('plugin-installed-text')).toHaveText('已安装「微信读书」')
    await expect(wr).toContainText('已安装')
    await expect(webRow(page).locator('[data-own="weread"]')).toHaveCount(1)
    await nav.getByRole('button', { name: /我的插件/ }).click()
    await expect(own.getByRole('listitem', { name: '微信读书' })).toHaveCount(1)
    await expect(own.getByRole('switch', { name: '启用 微信读书' })).toHaveAttribute('aria-checked', 'true')
    // 书摘一个字没动；设置还是关着同步划线（主进程存的和隐私页那一行）
    expect(readFileSync(join(run.vault, BOOK), 'utf8')).toBe(BOOK_TEXT)
    const info = await page.evaluate(() => window.cnPlugins.list())
    expect(info.find((p) => p.id === 'weread')).toMatchObject({ installed: true, enabled: true, settings: { sync: false } })

    // 搜索、分类、排序
    await nav.getByRole('button', { name: '发现' }).click()
    const search = pg.getByRole('searchbox', { name: '搜索插件' })
    // 名字、一句话、分类都搜：「翻译」搜到翻译和视频（字幕翻译），推荐里只剩沉浸式翻译
    await search.fill('翻译')
    await expect(shelf.getByRole('listitem')).toHaveText([/^视频/, /^翻译/])
    await expect(pg.getByRole('list', { name: '推荐的 Chrome 扩展程序' }).getByRole('listitem')).toHaveText([/沉浸式翻译/])
    await search.fill('微信')
    await expect(shelf.getByRole('listitem')).toHaveText([/^微信读书/])
    await expect(pg.getByRole('list', { name: '推荐的 Chrome 扩展程序' })).toHaveCount(0)
    await search.fill('不存在的插件')
    await expect(pg.getByText('没有找到「不存在的插件」')).toBeVisible()
    await search.fill('')
    await pg.getByRole('radio', { name: '学习' }).click()
    await expect(shelf.getByRole('listitem')).toHaveText([/课程笔记/, /回想/])
    // 只在「全部」里列推荐的 Chrome 扩展程序
    await expect(pg.getByRole('list', { name: '推荐的 Chrome 扩展程序' })).toHaveCount(0)
    await pg.getByRole('radio', { name: '全部' }).click()
    await pg.getByRole('combobox', { name: '排序' }).selectOption('name')
    const names = await shelf.getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    expect(names).toEqual([...names].sort((a, b) => a!.localeCompare(b!, 'zh')))
    await pg.getByRole('combobox', { name: '排序' }).selectOption('updated')
    await expect(shelf.getByRole('listitem').last()).toHaveAttribute('aria-label', '回想')
    await pg.getByRole('combobox', { name: '排序' }).selectOption('default')
    await expect(shelf.getByRole('listitem').first()).toHaveAttribute('aria-label', '剪藏')

    // 详情：从「发现」进来，左上「‹ 发现」
    await wr.getByRole('button', { name: '微信读书 详情' }).click()
    const detail = pg.getByRole('region', { name: '微信读书 详情' })
    await expect(detail.locator('h2')).toContainText('微信读书')
    await expect(detail).toContainText('画布笔记 · 阅读 · 更新于 12月12日 · 已安装')
    await expect(detail.getByRole('list', { name: '截图' }).getByRole('listitem')).toHaveCount(2)
    await expect(detail.getByRole('list', { name: '出现在哪' }).getByRole('listitem')).toHaveCount(3)
    await expect(detail.getByRole('list', { name: '更新记录' })).toContainText('1.0.0')
    await expect(detail.getByRole('group', { name: '权限' })).toContainText('读取和更改你在 weread.qq.com 上的数据')
    await expect(detail.getByRole('group', { name: '信息' })).toContainText('作者画布笔记')
    // 截图真的载进来了
    await expect.poll(() => detail.locator('.pst-shot img').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100)
    // 在详情里移除：回到「发现」，卡片写「安装」；再从卡片装回来
    await detail.getByRole('button', { name: '移除 微信读书' }).click()
    await ask.getByRole('button', { name: '移除', exact: true }).click()
    await expect(detail).toHaveCount(0)
    await expect(wr.getByRole('button', { name: '安装 微信读书' })).toBeVisible()
    await wr.getByRole('button', { name: '安装 微信读书' }).click()
    await sheet.getByRole('button', { name: '添加插件' }).click()
    await expect(wr).toContainText('已安装')
    // 回想的详情：即将推出、版本写「即将推出」、没有安装按钮
    await shelf.getByRole('listitem', { name: '回想' }).getByRole('button', { name: '回想 详情' }).click()
    const recall = pg.getByRole('region', { name: '回想 详情' })
    await expect(recall.locator('.pst-acts')).toHaveText('即将推出')
    await recall.getByRole('button', { name: '发现' }).click()
    await expect(recall).toHaveCount(0)

    // 推荐的 Chrome 扩展程序点「从 Chrome 导入」：和顶上那一颗同一份（只有一个 Chrome 用户时直接读它装了哪些）
    await pg.getByRole('list', { name: '推荐的 Chrome 扩展程序' }).getByRole('listitem', { name: 'Global Speed' }).getByRole('button', { name: '从 Chrome 导入' }).click()
    // 假 Chrome 用户没装扩展程序：照顶上那一颗的老样子说一句（同一份导入）
    await expect(page.locator('.cn-toast', { hasText: 'Chrome「测试用户」未安装扩展程序' })).toBeVisible()
    await expect(shelf).toBeVisible()

    // 推荐的 Chrome 扩展程序：点「Chrome 应用商店」在右栏新标签页打开它那一页（插件页跟着收起），测试模式只记跳去哪
    await pg.getByRole('button', { name: '在 Chrome 应用商店中打开 沉浸式翻译' }).click()
    await expect.poll(() => run.app.evaluate(() => (globalThis as unknown as { cnScreen: string[] }).cnScreen.filter((s) => s.startsWith('打开 Chrome 应用商店')))).toEqual([
      '打开 Chrome 应用商店 https://chromewebstore.google.com/detail/bpoadfkcbjbfhfodiogcnhhhpibjhbnh',
    ])

    // 右栏 380 宽：退出网页占满
    await page.keyboard.press('Control+Meta+Backslash')
    await webMore(page, '插件')
    await expect(nav).toBeHidden()
    const tabs = pg.getByRole('tablist', { name: '插件分页' })
    await expect(tabs).toBeVisible()
    await expect(tabs.getByRole('tab', { name: '我的插件' })).toHaveAttribute('aria-selected', 'true')
    await tabs.getByRole('tab', { name: '发现' }).click()
    await expect(shelf).toBeVisible()
    const w = await pg.boundingBox()
    const c = await shelf.getByRole('listitem').first().boundingBox()
    // 卡片一列：一张卡片占满这一格（留两边 12）
    expect(c!.width).toBeGreaterThan(w!.width - 40)
    await tabs.getByRole('tab', { name: '我的插件' }).click()
    await expect(own).toBeVisible()

    // 隐私页里微信读书那一行：装回来照旧是关着
    const set2 = await privacy(page)
    await expect(set2.getByRole('switch', { name: '微信读书同步划线' })).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')

    // 移除后关掉软件：记在插件的状态文件里
    await webMore(page, '插件')
    await own.getByRole('listitem', { name: '拦广告' }).getByRole('button', { name: '移除 拦广告' }).click()
    await page.getByRole('dialog', { name: '移除「拦广告」？' }).getByRole('button', { name: '移除', exact: true }).click()
    await expect(own.getByRole('listitem', { name: '拦广告' })).toHaveCount(0)
    await run.close({ keep: true })
    closed = true
    const state = JSON.parse(readFileSync(join(run.userData, 'plugins', 'state.json'), 'utf8')) as { removed?: string[] }
    expect(state.removed).toEqual(['adblock'])
    rmRoot(dirname(run.vault))
  } finally {
    if (!closed) await run.close()
  }
})
