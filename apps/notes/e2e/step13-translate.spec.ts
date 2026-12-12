// 双语翻译补强（2026-11-16，方向 A「按钮带菜单」）：菜单里换语言、显示、七种样式；没翻成说原因和办法；
// 一个能用的都没有时一开就说；设置里「翻译用什么」（顺序、指定一个、DeepSeek Key 只露 4 位、测试连接、试一句）；
// 整页剪藏带不带译文；PDF 不假装在翻（课程术语表 2026-11-22 拿掉了，task-6cxtc；没有了的样子在 6cxtc-selbar.spec.ts）。
// AI 都是假的：命令行走 CN_AI_FAKE（CN_TR_FAKE_CLI / CN_TR_FAKE_FAIL 定状态和出错），DeepSeek 走本机假的 OpenAI 兼容服务，不用真 Key。
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clickWebPlugin, gitStatus, launch, openNote, type Running, rail, tabOn, widenRight } from './app'

const SRC = {
  h: 'Lecture 7: Eigenvalues and Eigenvectors',
  p1: 'An eigenvector of a square matrix A is a nonzero vector x that does not change direction when A acts on it.',
  p2: 'We find the eigenvalues first by solving the characteristic equation, and then find each eigenvector.',
  li: 'The trace of A equals the sum of the eigenvalues.',
}
const ALL_MISSING = 'claude=missing,codex=missing,gemini=missing,opencode=missing'

let server: Server
let base: string
let pdfFile: string
/** 假 DeepSeek 收到的请求 */
const apiSeen: { auth?: string; model?: string }[] = []
let apiMode: 'ok' | '401' = 'ok'

test.beforeAll(async () => {
  // 一个有字的 PDF（macOS 自带的 cupsfilter 把一段字印成 PDF）
  const dir = mkdtempSync(join(tmpdir(), 'cn-pdf-'))
  writeFileSync(join(dir, 'a.txt'), 'The eigenvalue of a matrix.\n')
  pdfFile = join(dir, 'a.pdf')
  writeFileSync(pdfFile, execFileSync('/usr/sbin/cupsfilter', ['-m', 'application/pdf', join(dir, 'a.txt')], { stdio: ['ignore', 'pipe', 'ignore'] }))
  server = createServer((req, res) => {
    if (req.url === '/chat/completions') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const b = JSON.parse(body) as { model: string; messages: { content: string }[] }
        apiSeen.push({ auth: req.headers.authorization, model: b.model })
        if (apiMode === '401') {
          res.writeHead(401, { 'content-type': 'application/json' })
          return res.end('{"error":{"message":"Authentication Fails"}}')
        }
        const items = JSON.parse(/^段落：\n([\s\S]*)$/m.exec(b.messages[1]!.content)?.[1] ?? '[]') as { id: number; text: string }[]
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        for (const it of items) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ id: it.id, text: it.text === 'eigenvalue' ? '特征值' : `DS：${it.text.slice(0, 30)}` }) + '\n' } }] })}\n\n`)
        res.end('data: [DONE]\n\n')
      })
      return
    }
    if (req.url === '/doc.pdf') {
      res.setHeader('content-type', 'application/pdf')
      return res.end(readFileSync(pdfFile))
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html lang="en"><title>Lecture 7</title><body style="font:16px/1.5 Georgia,serif;padding:20px;max-width:640px;background:#fff;color:#1b1b1b">
      <article><h1 id="h">${SRC.h}</h1><p id="p1">${SRC.p1}</p><p id="p2">${SRC.p2}</p><ul><li id="li">${SRC.li}</li></ul>
      <p id="w">Look up <span id="term">eigenspace</span> later.</p></article></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => {
  server.close()
  rmSync(join(pdfFile, '..'), { recursive: true, force: true })
})

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
/**
 * 网页栏彩色插件那一排里双语翻译那一颗（task-xk3cn：地址框后面的「ab ⌄」那一对并进了它）：点了开 / 关它的小窗，
 * 开着双语时图标下一道短线（lit），没翻成时角标「!」
 */
const trIcon = (page: Page) => web(page).locator('.wactions [data-plugin="translate"]')
const menuBtn = trIcon
// 翻译拆回单独一颗以后（task-0cdg7）小窗叫「翻译」；大按钮「翻译网页 / 显示原文 / 重试」，点了小窗不收（右上写进度）
const menu = (page: Page) => web(page).getByRole('dialog', { name: '翻译', exact: true })
/** 设置整页（和小窗同名，在网页栏外面） */
const settingsPage = (page: Page) => page.getByRole('dialog', { name: '翻译', exact: true }).filter({ has: page.getByTestId('settings-head') })
const badge = (page: Page) => trIcon(page).getByTestId('badge-translate')
/** 开翻译小窗：那一排放不下（配了对，地址框多了配对小牌）时翻译那颗收在拼图里，从拼图里点 */
const openTr = (page: Page) => clickWebPlugin(page, 'translate', '翻译')
/** 以前点地址栏里的开关：现在是小窗里的大按钮「翻译网页 / 显示原文」（点了小窗不收）；小窗本来关着就按完 Esc 收起 */
async function toggleTr(page: Page) {
  const was = await menu(page).count()
  if (!was) await openTr(page)
  await menu(page).getByRole('button', { name: /^(翻译网页|显示原文)/ }).click()
  await expect(menu(page)).toBeVisible()
  if (!was) {
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
  }
}

function guest(page: Page, code: string): Promise<unknown> {
  return page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)
}

async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href')).toBe(`complete|${u}`)
}

async function openWeb(page: Page, u: string) {
  await rail(page).getByRole('button', { name: '网页' }).click()
  await expect(web(page)).toBeVisible()
  await go(page, u)
}

const trOf = (page: Page, id: string) => guest(page, `document.getElementById('${id}')?.querySelector('cn-tr')?.textContent ?? null`)
const attrOf = (page: Page, id: string, a: string) => guest(page, `document.getElementById('${id}')?.querySelector('cn-tr')?.getAttribute('${a}') ?? null`)
const css = (page: Page, sel: string, prop: string) => guest(page, `getComputedStyle(document.querySelector('${sel}')).${prop}`)
const fake = (t: string) => '译文：' + t.slice(0, 40)
// 插件设置是后台写的（task-m73jf 拦广告那条线改的）：刚改完文件可能还没有，当成还没存
const savedSettings = (run: Running): Record<string, unknown> => {
  const f = join(run.userData, 'plugins/state.json')
  return existsSync(f) ? ((JSON.parse(readFileSync(f, 'utf8')) as { settings: { translate?: Record<string, unknown> } }).settings.translate ?? {}) : {}
}

async function guestRect(page: Page, code: string) {
  const w = (await web(page).locator('webview.on').boundingBox())!
  const r = JSON.parse(String(await guest(page, `JSON.stringify(${code}.getBoundingClientRect())`))) as { x: number; y: number; width: number; height: number }
  return { x: w.x + r.x + r.width / 2, y: w.y + r.y + r.height / 2 }
}

test('小窗：换语言、对照 / 只看译文、七种样式（点开带预览的七格），网页上马上变、小窗不关；改了就记住，下次按上次的翻；点外面、Esc、再点图标都关', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '200' })
  const { page } = run
  try {
    await openWeb(page, `${base}/lecture`)
    // 关着翻译时也能开菜单先挑好：选「日本語」
    await menuBtn(page).click()
    await expect(menu(page)).toBeVisible()
    await expect(menuBtn(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(menu(page).getByRole('button', { name: /^翻译网页/ })).toBeVisible()
    // 翻译对象那一格：网页、名字、网站
    await expect(menu(page).getByRole('group', { name: '翻译对象' })).toContainText('网页')
    await menu(page).getByRole('combobox', { name: '翻译成' }).selectOption('ja')
    await expect(menu(page).getByRole('combobox', { name: '翻译成' })).toHaveValue('ja')
    await expect.poll(() => savedSettings(run).target).toBe('ja')
    // 再点箭头关
    await menuBtn(page).click()
    await expect(menu(page)).toHaveCount(0)

    // 点开关：按刚选的翻成日文；彩色那颗下面一道短线
    await toggleTr(page)
    await expect(trIcon(page)).toHaveClass(/\blit\b/)
    await expect.poll(() => trOf(page, 'p1')).toBe(fake(SRC.p1))

    // 菜单里换回简体中文：先出「翻译中…」再重翻；菜单不关
    await menuBtn(page).click()
    await expect(menu(page).locator('.vtp-lang .src')).toHaveText('English')
    await menu(page).getByRole('combobox', { name: '翻译成' }).selectOption('zh-CN')
    await expect.poll(() => trOf(page, 'p1'), { timeout: 2000 }).toBe('翻译中…')
    await expect.poll(() => trOf(page, 'p1')).toBe(fake(SRC.p1))
    await expect(menu(page).getByRole('combobox', { name: '翻译成' })).toHaveValue('zh-CN')
    await expect(menu(page)).toBeVisible()
    // 默认样式淡色：译文比原文淡一档
    expect(await attrOf(page, 'p1', 'data-s')).toBe('plain')
    expect(await css(page, '#p1 cn-tr', 'color')).not.toBe(await css(page, '#p1', 'color'))

    // 七种样式挨个点：网页上马上换
    const styles: [string, string, () => Promise<void>][] = [
      ['下划线', 'underline', async () => expect(String(await css(page, '#p1 cn-tr', 'textDecorationLine'))).toBe('underline')],
      ['虚线框', 'dashed', async () => expect(await css(page, '#p1 cn-tr', 'borderTopStyle')).toBe('dashed')],
      ['荧光笔', 'marker', async () => expect(String(await css(page, '#p1 cn-tr > span', 'backgroundImage'))).toContain('linear-gradient')],
      ['左竖线', 'bar', async () => expect(await css(page, '#p1 cn-tr', 'borderLeftWidth')).toBe('2px')],
      ['淡化原文', 'fade', async () => expect(await guest(page, `document.getElementById('p1').hasAttribute('data-cn-fade')`)).toBe(true)],
      ['模糊自测', 'blur', async () => expect.poll(() => css(page, '#p1 cn-tr', 'filter')).toBe('blur(5px)')],
    ]
    // 「译文样式」那一行点开：七格，一格一个小预览
    await menu(page).getByRole('button', { name: /^译文样式/ }).click()
    await expect(menu(page).getByRole('radiogroup', { name: '译文样式' }).getByRole('radio')).toHaveCount(7)
    for (const [name, id, check] of styles) {
      await menu(page).getByRole('radiogroup', { name: '译文样式' }).getByRole('radio', { name }).click()
      await expect(menu(page).getByRole('radio', { name })).toHaveAttribute('aria-checked', 'true')
      await expect.poll(() => attrOf(page, 'p1', 'data-s')).toBe(id)
      await check()
    }
    await expect.poll(() => savedSettings(run).style).toBe('blur')
    // 淡化原文换走了：段落上的淡化也拿掉
    expect(await guest(page, `document.querySelectorAll('[data-cn-fade]').length`)).toBe(0)

    // 模糊自测：点一下显出来，再点糊回去（真的鼠标点在网页里）
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    const t = await guestRect(page, `document.querySelector('#p1 cn-tr')`)
    await page.mouse.click(t.x, t.y)
    await expect.poll(() => attrOf(page, 'p1', 'data-shown')).toBe('')
    await expect.poll(() => css(page, '#p1 cn-tr', 'filter')).toBe('none')
    await page.mouse.click(t.x, t.y)
    await expect.poll(() => attrOf(page, 'p1', 'data-shown')).toBeNull()
    // ⌘F「模糊自测：全部显示」
    await page.keyboard.press('Meta+f')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('模糊自测')
    await expect(page.getByRole('option', { name: /模糊自测：全部显示/ })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect.poll(() => guest(page, `[...document.querySelectorAll('cn-tr')].every((t) => t.hasAttribute('data-shown'))`)).toBe(true)

    // 只看译文：原文藏起来，译文不套样式；样式组不能点
    await menuBtn(page).click()
    await menu(page).getByRole('radio', { name: '只看译文' }).click()
    await expect.poll(() => css(page, '#p1 cn-orig', 'display')).toBe('none')
    expect(await attrOf(page, 'p1', 'data-s')).toBeNull()
    await expect(menu(page).getByRole('button', { name: /^译文样式/ })).toBeDisabled()
    await expect(menu(page).getByRole('radiogroup', { name: '译文样式' })).toHaveCount(0)
    await menu(page).getByRole('radio', { name: '对照' }).click()
    await expect.poll(() => guest(page, `document.querySelectorAll('cn-orig').length`)).toBe(0)
    // 点菜单外面关
    await page.locator('.pane:not([hidden])').click({ position: { x: 200, y: 300 } })
    await expect(menu(page)).toHaveCount(0)

    // 显示原文；设置还在：再翻直接按上次的样式
    await toggleTr(page)
    await expect.poll(() => guest(page, `document.querySelectorAll('cn-tr').length`)).toBe(0)
    expect(savedSettings(run)).toMatchObject({ target: 'zh-CN', display: 'below', style: 'blur' })
    // ⌘F 里「翻译成…」打开同一个小窗
    await page.keyboard.press('Meta+f')
    await page.getByRole('textbox', { name: '搜索笔记、输入网址或命令' }).fill('翻译成')
    await expect(page.getByRole('option', { name: /翻译成…/ })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(menu(page)).toBeVisible()
  } finally {
    await run.close()
  }
})

test('没翻成：图标角标「!」，小窗右上红字「N 段未翻译」、大按钮变「重试」；段落下一行固定 12px「没翻成 · 重试」；小窗里写原因和办法（登录方法、改用 Codex）', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '100', CN_TR_FAKE_FAIL: 'claude=Claude Code 没答完：Invalid API key · Please run /login' })
  const { page } = run
  try {
    // 指定只用 Claude Code，它没登录（问了才知道）
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'pick', pick: 'claude' }))
    await openWeb(page, `${base}/lecture`)
    await toggleTr(page)
    await expect.poll(() => trOf(page, 'p1')).toBe('没翻成 · 重试')
    // 彩色那颗：角标一个「!」（读屏念「未翻译」）
    await expect(badge(page)).toHaveText('!')
    await expect(badge(page)).toHaveAttribute('aria-label', '未翻译')
    // 标题下面那行也是 12px，不跟 h1 放大；悬停写原因
    expect(await css(page, '#h cn-tr', 'fontSize')).toBe('12px')
    expect(await guest(page, `document.querySelector('#h cn-tr').title`)).toBe('Claude Code 尚未登录。点「重试」再翻这一段')
    // 菜单不自己弹出来；点开才看到原因
    await expect(menu(page)).toHaveCount(0)
    await menuBtn(page).click()
    const alert = menu(page).getByRole('alert', { name: '未翻译的原因' })
    await expect(alert).toContainText('段未翻译：Claude Code 尚未登录')
    await expect(alert).toContainText('设置里指定了只用 Claude Code。')
    await expect(menu(page).locator('.ps-st')).toHaveText(/\d+ 段未翻译/)
    await expect(menu(page).getByRole('button', { name: /^重试/ })).toBeVisible()
    await expect(menu(page).locator('.ps-ft')).toContainText('Claude Code')
    await alert.getByRole('button', { name: '登录方法' }).click()
    await expect(alert).toContainText('打开「终端」，输入 claude 并回车')
    // 改用 Codex：设置切成指定 Codex，失败的段重翻
    await alert.getByRole('button', { name: '改用Codex' }).click()
    await expect.poll(() => trOf(page, 'p1')).toBe(fake(SRC.p1))
    expect(await trOf(page, 'h')).toBe(fake(SRC.h))
    await expect(badge(page)).toHaveCount(0)
    await expect(trIcon(page)).toHaveClass(/\blit\b/)
    await expect(menu(page).getByRole('alert')).toHaveCount(0)
    await expect(menu(page).locator('.ps-ft')).toContainText('Codex')
    await page.keyboard.press('Escape')

    // 自动模式：Claude Code 不行就换下一个，不打扰人
    await toggleTr(page)
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'auto' }))
    await page.evaluate(() => window.cnPlugins.call('translate', 'clearCache'))
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await expect.poll(() => guest(page, 'document.readyState')).toBe('complete')
    await toggleTr(page)
    await expect.poll(() => trOf(page, 'p1')).toBe(fake(SRC.p1))
    expect(await guest(page, `document.querySelectorAll('cn-tr[data-st="err"]').length`)).toBe(0)
    await expect(trIcon(page)).toHaveClass(/\blit\b/)
  } finally {
    await run.close()
  }
})

test('一个能用的都没有：一按就打开菜单说原因，不往段落里写字；去设置填 DeepSeek Key（只露最后 4 位）、测试连接，网页接着用 DeepSeek 翻', async () => {
  apiSeen.length = 0
  apiMode = 'ok'
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_TR_FAKE_CLI: ALL_MISSING, CN_TR_API_BASE_DEEPSEEK: base })
  const { page } = run
  try {
    // 测「自动换家」：默认（2026-11-25 起）是只用 Claude Code · Opus，先换成自动
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'auto' }))
    await openWeb(page, `${base}/lecture`)
    // 点开关（小窗里那个）：没有能用的，小窗留着说原因
    await trIcon(page).click()
    await menu(page).getByRole('button', { name: /^翻译网页/ }).click()
    await expect(menu(page)).toBeVisible()
    const alert = menu(page).getByRole('alert')
    await expect(alert).toContainText('现在没有能翻的')
    await expect(alert).toContainText('Claude Code、Codex、Gemini、OpenCode 未安装，API 均未填写 Key')
    await expect(alert).toContainText('最快：填写 DeepSeek Key')
    await expect(badge(page)).toHaveText('!')
    expect(await guest(page, `document.querySelectorAll('cn-tr').length`)).toBe(0)

    // 去设置：翻译的设置整页「翻译服务」那一页，最上面同样一块，「填 DeepSeek Key」展开那一行、光标在框里
    await alert.getByRole('button', { name: '去设置' }).click()
    const set = settingsPage(page)
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('翻译服务')
    await expect(set.getByRole('alert', { name: '现在没有能翻的' })).toBeVisible()
    await set.getByRole('button', { name: '填写 DeepSeek Key' }).click()
    const input = set.getByRole('textbox', { name: 'DeepSeek 的 API Key' })
    await expect(input).toBeFocused()
    await expect(set.getByRole('button', { name: '测试连接' })).toBeDisabled()
    const KEY = 'sk-e2e-0123456789abcdefa3f9'
    await input.fill(KEY)
    await set.getByRole('button', { name: '保存' }).click()
    // 只露最后 4 位：整串 Key 不在界面上
    const row = set.getByRole('listitem', { name: 'DeepSeek' })
    await expect(row).toContainText('可用 · ••••a3f9')
    await expect(row).toContainText('使用中')
    expect(await page.content()).not.toContain(KEY)
    await expect(set.getByLabel('已保存的 Key')).toHaveText('••••••••••••a3f9')
    // 存在测试实例的内存里，不写进软件文件夹（真软件是 safeStorage 加密进钥匙串）
    expect(existsSync(join(run.userData, 'plugins/translate/keys.json'))).toBe(false)
    // 测试连接：走本机假的 DeepSeek（照官方格式）
    await set.getByRole('button', { name: '测试连接' }).click()
    await expect(set.getByRole('status').filter({ hasText: '能用' })).toContainText('eigenvalue → 特征值（DeepSeek）')
    expect(apiSeen.at(-1)).toEqual({ auth: `Bearer ${KEY}`, model: 'deepseek-flash' })
    // 试一句：用现在的设置
    await set.getByRole('button', { name: '测试', exact: true }).click()
    await expect(set.locator('[data-row="trTry"]').getByRole('status')).toContainText(/DeepSeek API · [\d.]+ 秒 · eigenvalue → 特征值/)
    await expect(set.getByRole('alert', { name: '现在没有能翻的' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)

    // 网页那边刚才不能用的：现在用 DeepSeek 翻了
    await expect.poll(() => trOf(page, 'p1')).toBe(`DS：${SRC.p1.slice(0, 30)}`)
    await expect(trIcon(page)).toHaveClass(/\blit\b/)

    // Key 不对：测试连接说 401
    apiMode = '401'
    await page.keyboard.press('Meta+,')
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '插件' }).click()
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '翻译 设置' }).click()
    const set2 = settingsPage(page)
    await set2.getByRole('navigation').getByRole('button', { name: '翻译服务', exact: true }).click()
    await set2.getByRole('listitem', { name: 'DeepSeek' }).getByRole('button', { name: '更换 Key' }).click()
    await set2.getByRole('button', { name: '测试连接' }).click()
    await expect(set2.getByRole('status').filter({ hasText: 'Key 无效' })).toHaveText('Key 无效（401），请到 DeepSeek 检查是否拷贝完整')
    await expect(set2.getByRole('listitem', { name: 'DeepSeek' })).toContainText('Key 不对')
    // 删掉 Key
    await set2.getByRole('button', { name: '删除' }).click()
    await expect(set2.getByRole('listitem', { name: 'DeepSeek' })).toContainText('未设置 Key')
  } finally {
    apiMode = 'ok'
    await run.close()
  }
})

test('翻译 › 设置 › 翻译服务：选择方式（指定一家 / 自动切换），上移下移换顺序，记在设置里；指定一家时写着现在的模型，能跳到 设置 › AI', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_TR_FAKE_CLI: 'claude=login,gemini=missing' })
  const { page } = run
  try {
    // 测「自动换家」：默认（2026-11-25 起）是只用 Claude Code · Opus，先换成自动
    await page.evaluate(() => window.cnPlugins.setSettings('translate', { engineMode: 'auto' }))
    await page.keyboard.press('Meta+,')
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '插件' }).click()
    await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '翻译 设置' }).click()
    const set = settingsPage(page)
    await set.getByRole('navigation').getByRole('button', { name: '翻译服务', exact: true }).click()
    const list = set.getByRole('list', { name: '翻译服务' })
    await expect(list.getByRole('listitem')).toHaveText([/1.*Claude Code.*本机命令行.*未登录.*登录方法/, /2.*Codex.*使用中.*可用/, /3.*Gemini CLI.*未安装.*安装方法/, /4.*OpenCode/, /5.*DeepSeek.*API.*未设置 Key/, /6.*智谱GLM.*未设置 Key/])
    await expect(set.getByText('从上到下用第一家可用的；出错时换下一家')).toBeVisible()
    // 登录方法：展开命令
    await list.getByRole('listitem', { name: 'Claude Code' }).getByRole('button', { name: '登录方法' }).click()
    await expect(set.getByText('打开「终端」，输入 claude 并回车')).toBeVisible()
    // DeepSeek 往上挪 4 格到最上面；第一家的「上移」点不了，最后一家的「下移」点不了
    for (let i = 0; i < 4; i++) await list.getByRole('button', { name: 'DeepSeek 上移' }).click()
    await expect.poll(() => savedSettings(run).engineOrder).toEqual(['deepseek', 'claude', 'codex', 'gemini', 'opencode', 'zhipu'])
    await expect(list.getByRole('listitem').first()).toContainText('DeepSeek')
    await expect(list.getByRole('button', { name: 'DeepSeek 上移' })).toBeDisabled()
    await expect(list.getByRole('button', { name: '智谱GLM 下移' })).toBeDisabled()
    // 底下提示条「已保存 · 翻译服务的顺序已更改」，撤销一次回到上一步
    await expect(page.getByTestId('settings-toast')).toContainText('已保存 · 翻译服务的顺序已更改')
    await page.getByTestId('settings-toast').getByRole('button', { name: '撤销' }).click()
    await expect.poll(() => savedSettings(run).engineOrder).toEqual(['claude', 'deepseek', 'codex', 'gemini', 'opencode', 'zhipu'])
    // 指定一家：单选
    await set.getByRole('radiogroup', { name: '选择方式' }).getByRole('radio', { name: '指定一家' }).click()
    const radios = set.getByRole('radiogroup', { name: '翻译服务', exact: true })
    await radios.getByRole('radio', { name: 'OpenCode' }).click()
    await expect(radios.getByRole('radio', { name: 'OpenCode' })).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => savedSettings(run)).toMatchObject({ engineMode: 'pick', pick: 'opencode' })
    await expect(set.getByText('只用选中的那一家；出错时不换别家')).toBeVisible()
    // 命令行那几家：多一组「模型」，写着现在用的；「在设置 › AI 中修改」跳到 设置 › AI 的翻译那一行
    await expect(set.locator('[data-row="trModel"]')).toContainText('OpenCode')
    await set.getByRole('button', { name: '在设置 › AI 中修改' }).click()
    await expect(page.locator('[data-row="fTrans"]')).toBeVisible()
  } finally {
    await run.close()
  }
})

test('整页剪藏带上译文：默认关只存原文；菜单里打开，每段原文后面跟一段「> 」引用，提示条多半句「· 带了译文」；只看译文时也存原文', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50' })
  const { page, vault } = run
  try {
    await openWeb(page, `${base}/lecture`)
    await toggleTr(page)
    await expect.poll(() => trOf(page, 'p2')).toBe(fake(SRC.p2))
    const clip = async () => {
      // 剪藏这一页在「⋯」里（地址栏那一排的引号拿掉了，task-xk3cn）
      await web(page).getByRole('button', { name: '更多' }).click()
      await web(page).getByRole('menu', { name: '更多' }).getByRole('menuitem', { name: '剪藏这一页' }).click()
      // 剪藏去处重新设计：没配对先弹选择框，回车在收件箱新建整页那篇；剪完底栏说一句
      await expect(page.getByTestId('clip-pick')).toBeVisible()
      // 焦点进了选择框再回车（机器忙时选择框露出来以后焦点晚一两帧才从网页里拿过来）
      await expect(page.getByTestId('clip-pick').locator('input:focus')).toHaveCount(1)
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('toast')).toContainText('已新建《')
      const files = readdirSync(join(vault, '收件箱')).sort()
      return { md: readFileSync(join(vault, '收件箱', files.at(-1)!), 'utf8'), note: await page.getByTestId('toast').innerText() }
    }
    const off = await clip()
    expect(off.md).toContain(SRC.p1)
    expect(off.md).not.toContain('译文：')
    expect(off.note).not.toContain('带了译文')

    // 小窗里「剪藏时带上译文」（原来菜单里的「整页剪藏包含译文」，task-m73jf）
    // 剪过一次这一页就配了对：地址框多了配对小牌，380 宽时翻译那颗收进拼图
    if (!(await menu(page).count())) await openTr(page)
    const sw = menu(page).getByRole('switch', { name: '剪藏时带上译文' })
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await sw.click()
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await menu(page).getByRole('radio', { name: '只看译文' }).click()
    await page.keyboard.press('Escape')
    await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click()
    await expect(page.getByTestId('toast')).toContainText('已撤销')
    const on = await clip()
    expect(on.md).toContain(`${SRC.p1}\n\n> ${fake(SRC.p1)}`)
    expect(on.md).toContain(`> ${fake(SRC.li)}`)
    await expect(page.getByTestId('toast')).toContainText('· 带了译文')
    await expect.poll(() => savedSettings(run).clipWithTranslation).toBe(true)
    expect(gitStatus(vault)).toBe('')
  } finally {
    await run.close()
  }
})

test('PDF：右栏网页打开 PDF 时 ⌘K 没有「翻译网页」；点网页栏那一颗、按 ⌥A 都只说一句翻不了、去 PDF 阅读器选一段「翻译」（PDF 对照读 2026-11-18 删了，不再指过去）', async () => {
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1' })
  const { page } = run
  try {
    await rail(page).getByRole('button', { name: '网页' }).click()
    // 先在普通网页上：网页栏那一颗点开是小窗
    const addr = web(page).getByRole('textbox', { name: '网址' })
    await addr.fill(`${base}/en`)
    await addr.press('Enter')
    await expect(trIcon(page)).toBeVisible()
    // 等这一页载完再打下一个网址：没载完时地址框会被这一页的网址改回去，回车又开了这一页
    await expect.poll(() => guest(page, 'location.pathname + " " + document.readyState').catch(() => '')).toBe('/en complete')
    await addr.fill(`${base}/doc.pdf`)
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.contentType').catch(() => '')).toBe('application/pdf')
    // PDF 上点那一颗：不开小窗，说一句翻不了
    await trIcon(page).click()
    await expect(menu(page)).toHaveCount(0)
    await expect(page.locator('.toast-cn')).toHaveText(/这是 PDF，网页翻译无法翻译/)
    await page.keyboard.press('Meta+k')
    const pal = page.getByRole('dialog', { name: '搜索和命令' })
    await pal.getByRole('textbox').fill('翻译网页')
    await expect(pal.getByRole('option').filter({ hasText: /^翻译网页/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(pal).toBeHidden()
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Alt+KeyA')
    await expect(page.locator('.toast-cn')).toHaveText(/这是 PDF，网页翻译无法翻译。添加到库中用 PDF 阅读器打开，选中一段后点「翻译」/)
    await expect(page.locator('.toast-cn')).not.toContainText('对照读')
    // 回到普通网页：点那一颗又是小窗
    await addr.fill(`${base}/en`)
    await addr.press('Enter')
    await expect.poll(() => guest(page, 'document.contentType').catch(() => '')).toBe('text/html')
    // 网页报上来「不是 PDF 了」要一小会儿：没开出来就再点
    await expect(async () => {
      if (!(await menu(page).count())) await trIcon(page).click()
      await expect(menu(page)).toBeVisible({ timeout: 1500 })
    }).toPass()
  } finally {
    await run.close()
  }
})
