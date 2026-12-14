/**
 * 滚网页和 AI 对话时屏闪（task-b1xpz，用户 12-14）：用户那台 main.log 里 AI 答题时 React #185（Maximum update depth exceeded）每秒一次，
 * 界面进程 100%。成因：界面忙的时候（一帧几百毫秒）主进程发来的几十段字排在 React 自己的任务前面一起到，以前每段字同步重画、提交一次，
 * React 把这一串当成套娃更新数到 50 就抛。这里照这个样子真跑：AI 吐字很快的时候让界面主线程连着忙几次 1.5 秒，攒下上千段字一起到；
 * 不许出 #185 / ResizeObserver loop（launch 的守门也管），答完以后整段字都在；再空闲 1 分钟，界面进程 CPU 低于一个核的 5%。
 * 一律无头（CN_E2E=1）、编的样本库、假 AI（CN_FAKE_SCRIPT）。
 */
import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import electronPath from 'electron'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, openAi, openNote, sendButton } from './app'
import { FIG_ANSWER, MATH_ANSWER } from './fixtures/svm-answer'

const NOTE = 'SVM 复习.md'
const LONG = [MATH_ANSWER, FIG_ANSWER, MATH_ANSWER].join('\n\n')

test('AI 吐字时界面主线程忙：攒着的字一起到一帧只重画一回、不报 #185，字一个不少；空闲 1 分钟界面进程 CPU 低于 5%', async () => {
  test.setTimeout(4 * 60_000)
  const script = join(mkdtempSync(join(tmpdir(), 'cn-b1xpz-')), 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '讲讲', steps: [{ say: LONG }] }]))
  // 语义搜索关掉：不然测试里在后台下载、建本机模型的索引（底栏「下载本机模型」），空闲那一分钟量的就不是界面本身
  const run = await launch({ [NOTE]: '# SVM 复习\n\n间隔是 $\\frac{2}{\\|w\\|}$。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '1' }, (vault) => {
    const ud = join(vault, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ editor: { semantic: false } }))
  })
  const { app, page } = run
  const loops: string[] = []
  page.on('console', (m) => /Minified React error #185|Maximum update depth|ResizeObserver loop/.test(m.text()) && loops.push(m.text().slice(0, 200)))
  page.on('pageerror', (e) => /Minified React error #185|Maximum update depth|ResizeObserver loop/.test(e.message) && loops.push(e.message.slice(0, 200)))
  try {
    await openNote(page, 'SVM 复习')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const box = chat.getByRole('textbox', { name: '问 AI' })
    await box.fill('讲讲软间隔')
    await box.press('Enter')
    await expect(chat.getByTestId('ai-msg').last().locator('.txt')).not.toBeEmpty()
    // 数这一段里对话那一格变了几回（每回是一次重画提交，MutationObserver 一个任务报一次）、画了几帧
    await chat.locator('.msgs').first().evaluate((list) => {
      const w = window as unknown as { cnMo: number; cnFr: number; cnCount: boolean }
      w.cnMo = 0
      w.cnFr = 0
      w.cnCount = true
      const mo = new MutationObserver(() => w.cnMo++)
      mo.observe(list, { childList: true, subtree: true, characterData: true })
      // 数完就停（cnCount 置 false）：一直要下一帧会让界面每帧都画，下面空闲那一分钟量的就成了这个计数器自己（测试机上 5% 挂过）
      const f = () => {
        if (!w.cnCount) return mo.disconnect()
        w.cnFr++
        requestAnimationFrame(f)
      }
      requestAnimationFrame(f)
    })
    // 界面主线程连着忙三次，每次 1.5 秒（同用户那台一帧几百毫秒、又开着无障碍树）：这中间主进程发来的字都排着
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        const t = performance.now()
        while (performance.now() - t < 1500);
      })
      await page.waitForTimeout(100)
    }
    await expect(sendButton(chat)).toBeVisible({ timeout: 90_000 })
    const n = await page.evaluate(() => {
      const w = window as unknown as { cnMo: number; cnFr: number; cnCount: boolean }
      w.cnCount = false
      return { commits: w.cnMo, frames: w.cnFr }
    })
    console.log(`答题这段：对话那一格变了 ${n.commits} 回，画了 ${n.frames} 帧`)
    expect(loops).toEqual([])
    // 一帧最多变一回（答完那一下另算几回）：以前攒着的一千多段字一段一回，帧都画不出来
    expect(n.commits).toBeLessThanOrEqual(n.frames + 20)
    // 字一个不少（最后一段的末尾在）
    await expect(chat.getByTestId('ai-msg').last()).toContainText('这就是过拟合（overfitting）')

    // 空闲 1 分钟：界面进程累计 CPU 秒数的增量 ÷ 60 秒 < 5%（一个核跑满是 100%）
    await page.mouse.move(5, 400)
    const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getOSProcessId())
    const cpu = () => app.evaluate(({ app }, p) => app.getAppMetrics().find((m) => m.pid === p)!.cpu.cumulativeCPUUsage ?? 0, pid)
    await page.waitForTimeout(5000)
    const s0 = await cpu()
    const t0 = Date.now()
    await page.waitForTimeout(60_000)
    const pct = (((await cpu()) - s0) / ((Date.now() - t0) / 1000)) * 100
    console.log(`空闲 1 分钟：界面进程 CPU ${pct.toFixed(1)}%`)
    expect(pct).toBeLessThan(5)
  } finally {
    await run.close()
  }
})

test('没有全局的 ::highlight 规则：找字、白板卡长字的高亮只在用得到的那一块里生效（全局的让每个元素多算一遍样式）', async () => {
  const run = await launch({ [NOTE]: '# SVM 复习\n\n间隔。\n' })
  try {
    const global = await run.page.evaluate(() => {
      const out: string[] = []
      const walk = (rules: CSSRuleList) => {
        for (const r of Array.from(rules)) {
          if (r instanceof CSSStyleRule) for (const sel of r.selectorText.split(',')) if (/^\s*::highlight\(/.test(sel)) out.push(sel.trim())
          if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules)
        }
      }
      for (const s of Array.from(document.styleSheets)) {
        try {
          walk(s.cssRules)
        } catch {
          // 别的来源的样式表读不了规则：软件自己的都是同源
        }
      }
      return out
    })
    expect(global).toEqual([])
    // 限定以后照样画得出来：<html class="cn-finding"> 下找到的字有淡底，.cn-growing 卡里还没显的字透明，别处不受影响
    const look = await run.page.evaluate(() => {
      const hl = (CSS as unknown as { highlights: Map<string, unknown> }).highlights
      const H = (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight
      const p = document.createElement('p')
      p.textContent = '找到的字'
      const card = document.createElement('div')
      card.textContent = '长出来的字'
      document.body.append(p, card)
      const range = (el: Element) => {
        const r = new Range()
        r.selectNodeContents(el)
        return r
      }
      hl.set('cn-find', new H(range(p)))
      hl.set('cn-ai-grow', new H(range(card)))
      const before = { find: getComputedStyle(p, '::highlight(cn-find)').backgroundColor, grow: getComputedStyle(card, '::highlight(cn-ai-grow)').color }
      document.documentElement.classList.add('cn-finding')
      card.classList.add('cn-growing')
      const after = { find: getComputedStyle(p, '::highlight(cn-find)').backgroundColor, grow: getComputedStyle(card, '::highlight(cn-ai-grow)').color }
      document.documentElement.classList.remove('cn-finding')
      hl.delete('cn-find')
      hl.delete('cn-ai-grow')
      p.remove()
      card.remove()
      return { before, after }
    })
    expect(look.before.find).toBe('rgba(0, 0, 0, 0)')
    expect(look.after.find).not.toBe('rgba(0, 0, 0, 0)')
    expect(look.before.grow).not.toBe('rgba(0, 0, 0, 0)')
    expect(look.after.grow).toBe('rgba(0, 0, 0, 0)')
  } finally {
    await run.close()
  }
})

test('设置 › 一般 › 辅助功能支持：默认自动；点「关闭」存进设置，重新打开后不建网页内容的无障碍树（--disable-renderer-accessibility），点回「自动」再打开就没有这个开关', async () => {
  const run = await launch({ [NOTE]: '# SVM 复习\n\n间隔。\n' })
  const settingsJson = () => JSON.parse(readFileSync(join(run.userData, 'settings.json'), 'utf8')) as { general?: { a11y?: string } }
  const relaunch = async () => {
    const app = await electron.launch({
      executablePath: electronPath as unknown as string,
      args: [join(__dirname, '../out/main/index.js')],
      env: { ...process.env, CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash },
    })
    const page = await app.firstWindow()
    await expect(page.locator('.vault b')).toHaveText('测试库')
    return { app, page, off: await app.evaluate(({ app }) => app.commandLine.hasSwitch('disable-renderer-accessibility')) }
  }
  try {
    const { page } = run
    expect(await run.app.evaluate(({ app }) => app.commandLine.hasSwitch('disable-renderer-accessibility'))).toBe(false)
    await page.keyboard.press('Meta+,')
    const dlg = page.getByRole('dialog', { name: '设置' })
    await dlg.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '一般', exact: true }).click()
    const seg = dlg.getByRole('radiogroup', { name: '辅助功能支持' })
    await expect(seg.getByRole('radio', { name: '自动' })).toHaveAttribute('aria-checked', 'true')
    await seg.getByRole('radio', { name: '关闭' }).click()
    await expect(page.getByTestId('settings-toast')).toContainText('重新打开 Canvas Notes 后生效')
    await expect.poll(() => settingsJson().general?.a11y).toBe('off')
    await run.app.close()
    const b = await relaunch()
    expect(b.off).toBe(true)
    await b.page.keyboard.press('Meta+,')
    const dlg2 = b.page.getByRole('dialog', { name: '设置' })
    await dlg2.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '一般', exact: true }).click()
    const seg2 = dlg2.getByRole('radiogroup', { name: '辅助功能支持' })
    await expect(seg2.getByRole('radio', { name: '关闭' })).toHaveAttribute('aria-checked', 'true')
    await seg2.getByRole('radio', { name: '自动' }).click()
    await expect.poll(() => settingsJson().general?.a11y).toBe('auto')
    await b.app.close()
    const c = await relaunch()
    expect(c.off).toBe(false)
    await c.app.close()
  } finally {
    await run.close().catch(() => undefined)
  }
})

test('慢机器（界面进程放慢 4 倍，近似用户那台 M1 Pro 又开着读界面的应用）吐一段 3000 多字带公式和图卡的回答：不报 #185，长任务不超过 20 个，间隔超过 50 毫秒的帧不超过 100 个（修前 132 个、修后 65 个，负载 500 上下量的）', async () => {
  test.setTimeout(5 * 60_000)
  const script = join(mkdtempSync(join(tmpdir(), 'cn-b1xpz-')), 'script.json')
  writeFileSync(script, JSON.stringify([{ say: '讲讲', steps: [{ say: LONG }] }]))
  const run = await launch({ [NOTE]: '# SVM 复习\n\n间隔是 $\\frac{2}{\\|w\\|}$。\n' }, { CN_AI_FAKE: '1', CN_FAKE_SCRIPT: script, CN_FAKE_SAY_MS: '12' })
  const { app, page } = run
  const loops: string[] = []
  page.on('console', (m) => /Minified React error #185|Maximum update depth|ResizeObserver loop/.test(m.text()) && loops.push(m.text().slice(0, 200)))
  try {
    await app.evaluate(({ app }) => app.setAccessibilitySupportEnabled(true))
    await openNote(page, 'SVM 复习')
    await openAi(page)
    const chat = page.getByRole('complementary', { name: 'AI 对话' })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.evaluate(() => {
      const w = window as unknown as { cnLong: number[]; cnGaps: number[]; cnOn: boolean }
      w.cnLong = []
      w.cnGaps = []
      w.cnOn = true
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (w.cnOn) w.cnLong.push(e.duration)
      }).observe({ type: 'longtask' })
      let last = performance.now()
      const f = (now: number) => {
        if (!w.cnOn) return
        w.cnGaps.push(now - last)
        last = now
        requestAnimationFrame(f)
      }
      requestAnimationFrame(f)
    })
    const box = chat.getByRole('textbox', { name: '问 AI' })
    await box.fill('讲讲软间隔')
    await box.press('Enter')
    await expect(chat.getByTestId('ai-msg').last().locator('.txt')).not.toBeEmpty()
    await expect(sendButton(chat)).toBeVisible({ timeout: 4 * 60_000 })
    const m = await page.evaluate(() => {
      const w = window as unknown as { cnLong: number[]; cnGaps: number[]; cnOn: boolean }
      w.cnOn = false
      return { long: w.cnLong.length, slow: w.cnGaps.filter((g) => g > 50).length, frames: w.cnGaps.length }
    })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    console.log(`慢机器吐字：长任务 ${m.long} 个，帧 ${m.frames}，间隔超过 50 毫秒的 ${m.slow} 个`)
    expect(loops).toEqual([])
    await expect(chat.getByTestId('ai-msg').last()).toContainText('这就是过拟合（overfitting）')
    expect(m.long).toBeLessThanOrEqual(20)
    expect(m.slow).toBeLessThanOrEqual(100)
  } finally {
    await run.close()
  }
})
