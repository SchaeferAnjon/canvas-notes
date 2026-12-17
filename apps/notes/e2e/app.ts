import { _electron as electron, expect, type ElectronApplication, type Locator, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'

export interface Running {
  app: ElectronApplication
  page: Page
  vault: string
  /** 测试用的「废纸篓」（不往用户真的废纸篓里放） */
  trash: string
  /** 软件的设置目录 */
  userData: string
  /** 开始启动软件的时间（库已经建好、提交好之后），量启动耗时用 */
  launchedAt: number
  /** 退出软件、删掉临时库；keep：留着库和设置目录（看退出后磁盘上的样子，测试自己删） */
  close(opts?: { keep?: boolean }): Promise<void>
}

/**
 * 库里软件自己的 JSON（.canvas-notes/左栏.json、置顶.json…），还没写出来时是 null。
 * 界面先变、文件后写：expect.poll 里直接 readFileSync，文件还没写出来时抛 ENOENT，poll 不重试抛错的读法，当场失败（机器忙时偶发，task-98vlt）
 */
export function vaultJson<T>(vault: string, rel: string): T | null {
  const p = join(vault, rel)
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null
}

/**
 * 测试失败时留下当时窗口的样子（Electron 的窗口没有 Playwright 自带的失败快照）：整窗截图、整窗的无障碍树
 * 都挂进这条测试的附件（test-results）；开着哪些弹窗、焦点、每个弹窗无障碍树的前 40 行也打进日志，测试机的失败记录里就有。
 * 用法：try { … } catch (e) { await failDump(run); throw e } finally { await run.close() }
 */
export async function failDump(run: Pick<Running, 'page'>) {
  const { page } = run
  const info = test.info()
  const said: string[] = []
  try {
    const png = info.outputPath('失败时的窗口.png')
    await page.screenshot({ path: png, timeout: 5000 })
    await info.attach('窗口.png', { path: png, contentType: 'image/png' })
    said.push(`截图：${png}`)
  } catch (e) {
    said.push(`截图没截成：${String(e)}`)
  }
  try {
    const dialogs = await page.evaluate(() =>
      [...document.querySelectorAll('[role=dialog]')].map((d) => `${d.getAttribute('aria-label') ?? '(没名字)'}${(d as HTMLElement).offsetParent || getComputedStyle(d).position === 'fixed' ? '' : '（藏着）'}`),
    )
    const focus = await page.evaluate(() => {
      const a = document.activeElement
      return a ? `${a.tagName.toLowerCase()}${a.getAttribute('aria-label') ? ` 「${a.getAttribute('aria-label')}」` : ''}${a.className ? ` .${String(a.className).split(' ').join('.')}` : ''}` : '无'
    })
    said.push(`弹窗：${dialogs.join('、') || '无'}`, `焦点：${focus}`)
    const tree = await page.locator('body').ariaSnapshot({ timeout: 5000 })
    await info.attach('无障碍树.txt', { body: tree, contentType: 'text/plain' })
    for (const d of await page.getByRole('dialog').all()) said.push(...(await d.ariaSnapshot({ timeout: 2000 })).split('\n').slice(0, 40))
  } catch (e) {
    said.push(`读页面没读成：${String(e)}`)
  }
  console.error(`[失败时的窗口] ${info.title}\n${said.join('\n')}`)
}

/**
 * 删一条测试的临时目录（库、设置目录）。软件退了以后，退出时起的那个盯网络进程的 sh（packages/quit-fast）还要再扫 1 秒孤儿，
 * 测试模式下边扫边往设置目录的 quit-sh.log 里记，边删边写会报 ENOTEMPTY：删不干净就再试，最多 10 次（每次多等 100 毫秒，一共 5.5 秒）。
 * 自己重开软件的测试收尾也用它，不直接 rmSync
 */
export const rmRoot = (root: string) => rmSync(root, { recursive: true, force: true, maxRetries: 10 })

/**
 * 视频条「点了才出现」（task-m73jf）以后，打开视频网页时字幕、记下这一刻那一条默认不出来。
 * 用本机假视频站（CN_VIDEO_TEST_ORIGIN）的测试测的是那一条里的功能：启动前在本机视频设置里记下「这个网站上次开着视频条」
 * （和用户在这个网站点过一次图标一样，同一个网站下次照上次），测试照旧一打开视频页就有那一条。
 * 测「默认不出来、点了才出现」的测试给 CN_E2E_VIDEO_TOOLS=hidden，不记
 */
function seedVideoTools(userData: string, env: Record<string, string>) {
  const origin = env.CN_VIDEO_TEST_ORIGIN
  if (!origin || env.CN_E2E_VIDEO_TOOLS === 'hidden') return
  const file = join(userData, 'video', 'state.json')
  const raw = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { settings?: { toolSites?: string[] } }) : {}
  const host = new URL(origin).hostname
  const sites = raw.settings?.toolSites ?? []
  if (sites.includes(host)) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ ...raw, settings: { ...raw.settings, toolSites: [...sites, host] } }))
}

/**
 * 界面进程里的更新死循环（task-b1xpz，用户 12-14「滚网页和 AI 对话时屏闪」）：React #185（一次更新里连着重画 50 层）、
 * ResizeObserver 来回（量尺寸、改尺寸、又量）。出一次就记下，close() 时整条测试挂，全套都管。
 * 测死循环本身的测试在 launch 的 env 里给 CN_E2E_LOOPS_OK: '1'
 */
const LOOP = /Minified React error #185|Maximum update depth exceeded|ResizeObserver loop/
function watchLoops(page: Page, ok: boolean): string[] {
  const seen: string[] = []
  if (ok || process.env.CN_E2E_LOOPS_OK === '1') return seen
  const take = (s: string) => {
    if (LOOP.test(s) && seen.length < 5) seen.push(s.slice(0, 600))
  }
  page.on('console', (m) => take(m.text()))
  page.on('pageerror', (e) => take(`${e.message}\n${e.stack ?? ''}`))
  return seen
}

/** 建一个临时库（Git 仓库，文件都已提交），用它启动软件 */
/**
 * 起测试实例时给的环境：这一个进程的环境去掉 CLAUDE_CONFIG_DIR（从别的 Claude Code 会话里起测试时环境里带着那个会话的
 * Claude Code 配置目录，是真的）。测试里的 Claude Code 只读临时家目录里造的配置（task-yt3kj 跟着这台电脑走；要用就在 env 里自己给）
 */
export const testEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'CLAUDE_CONFIG_DIR'))

export async function launch(
  files: Record<string, Uint8Array | string>,
  env: Record<string, string> = {},
  /** 提交前再动一下库（比如造一个大库、改修改时间） */
  prepare?: (vault: string) => void,
): Promise<Running> {
  const root = mkdtempSync(join(tmpdir(), 'cn-e2e-'))
  const vault = join(root, '测试库')
  const userData = join(root, 'user-data')
  const trash = join(root, 'trash')
  mkdirSync(trash)
  execFileSync('git', ['init', '-q', '-b', 'main', vault])
  execFileSync('git', ['-C', vault, 'config', 'user.name', 'Test'])
  execFileSync('git', ['-C', vault, 'config', 'user.email', 'test@example.com'])
  execFileSync('git', ['-C', vault, 'config', 'core.autocrlf', 'false'])
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(vault, name)), { recursive: true })
    writeFileSync(join(vault, name), content)
  }
  prepare?.(vault)
  // 测试自己给了设置目录（CN_USER_DATA）时记在那里
  seedVideoTools(env.CN_USER_DATA ?? userData, env)
  execFileSync('git', ['-C', vault, 'add', '-A'])
  // 署名直接写在这一次提交上：prepare 去掉了库里的署名（测「这台 Mac 上 git 没有署名」）时照样提交得上
  execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', '样本'])

  const launchedAt = Date.now()
  const app = await electron.launch({
    // CN_PKG=<打好的 Canvas Notes.app>：起包里的那一份（发版时拿真包跑这一版新东西的流程，同画布今日的 CT_PKG）
    executablePath: process.env.CN_PKG ? join(process.env.CN_PKG, 'Contents/MacOS/Canvas Notes') : (electronPath as unknown as string),
    // CN_E2E_MAIN：起别的工作副本编好的那一份（交付页的修前截图拿开发版跑同一个截图脚本）
    // CN_E2E_ARGS：额外的 Chromium 开关（真网站的测试用 --disable-blink-features=AutomationControlled，网站才不当它是自动化）
    args: [...(process.env.CN_E2E_ARGS?.split(' ').filter(Boolean) ?? []), ...(process.env.CN_PKG ? [] : [process.env.CN_E2E_MAIN ?? join(__dirname, '../out/main/index.js')])],
    env: {
      // 从别的 Claude Code 会话里起测试时，环境里带着那个会话的 Claude Code 配置目录（CLAUDE_CONFIG_DIR，是真的）：去掉，
      // 测试里的 Claude Code 只读临时家目录里造的配置（task-yt3kj 跟着这台电脑走；要用就在 env 里自己给）
      ...testEnv(),
      CN_VAULT: vault,
      CN_USER_DATA: userData,
      // 测试实例：窗口放到屏幕外、全局快捷键换成一个没人用的、不碰辅助功能权限、不往真的废纸篓里放
      CN_E2E: '1',
      CN_NO_AX: '1',
      CN_QUICK_KEY: 'Alt+Command+Shift+F19',
      CN_TRASH_DIR: trash,
      CN_ICLOUD_CONTAINER: join(root, 'icloud'),
      ...env,
    },
  })
  const page = await app.firstWindow()
  const loops = watchLoops(page, env.CN_E2E_LOOPS_OK === '1')
  await expect(page.locator('.vault b')).toHaveText('测试库')
  // 库名画出来时，React 的 effect（⌘F、⌘, 这些快捷键的监听）可能还没挂上；机器忙时紧接着按的第一个快捷键会丢（十次里两三次）。
  // 等两帧再交给测试
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  // 用系统剪贴板的测试（playwright.config.ts 的 clipboard 一组，一条一条跑）：先存下本机剪贴板里原来的，关软件前还回去
  const clip = test.info().project.name === 'clipboard' ? await saveClipboard(app) : null
  let closed = false
  return {
    app,
    page,
    vault,
    trash,
    userData,
    launchedAt,
    async close(opts: { keep?: boolean } = {}) {
      // 重开软件的测试：先关、再 launch，launch 抛错时 finally 里又关一次这个已经关了的，别让「关第二次」的报错盖掉 launch 的真错
      if (closed) return
      closed = true
      if (clip) await restoreClipboard(app, clip)
      // 关不掉时别把整条测试的时间耗完：20 秒还没退出就杀掉，报出退出卡在哪一步（软件在 quit.log 里记的）
      const proc = app.process()
      const quitAt = Date.now()
      let exitAt = 0
      proc.once('exit', () => (exitAt = Date.now()))
      // CN_QUIT_PROBE=<文件夹>：2.5 秒（CN_QUIT_PROBE_MS）还没退出时把主进程 sample 两秒、带这个设置目录的进程列出来存进去（查退得慢卡在哪）
      const probe = process.env.CN_QUIT_PROBE ? setTimeout(() => {
        const out = `${process.env.CN_QUIT_PROBE}/sample-${proc.pid}-${Date.now()}`
        try {
          execFileSync('sh', ['-c', `ps -A -o pid,ppid,pri,stat,etime,command | grep -F -- "${userData}" | grep -v grep | cut -c1-260 > "${out}.ps"; /usr/bin/sample ${proc.pid} 2 -file "${out}.txt" >/dev/null 2>&1`], { timeout: 10_000 })
        } catch (e) {
          console.error(`[退出慢] 取样没取成：${String(e)}`)
        }
      }, Number(process.env.CN_QUIT_PROBE_MS ?? 2500)) : undefined
      let timer: NodeJS.Timeout | undefined
      const stuck = await Promise.race([
        app.close().then(() => false),
        new Promise<boolean>((r) => (timer = setTimeout(() => r(true), Number(process.env.CN_E2E_QUIT_WAIT ?? 20) * 1000))),
      ])
      clearTimeout(timer)
      clearTimeout(probe)
      const quitMs = Date.now() - quitAt
      const logOf = (f: string, none: string) => (existsSync(join(userData, f)) ? readFileSync(join(userData, f), 'utf8').trim().replace(/\n/g, ' → ') : none)
      // 盯网络进程的那个 sh 做了什么（packages/quit-fast，测试模式才记）：网络进程什么时候杀的、主进程什么时候没的
      const shSaid = () => `盯网络进程的 sh：${logOf('quit-sh.log', '没记')}`
      // 退得慢（还没到关不掉）也报一行：退出走到哪、主进程过多久才真的没了（偶尔关不掉的来源要靠这一行找）
      if (!stuck && quitMs > 5000)
        console.error(`[退出慢] ${(quitMs / 1000).toFixed(1)} 秒（主进程过 ${exitAt ? `${exitAt - quitAt} 毫秒` : '？'}才没）· ${logOf('quit.log', '（没有 quit.log）')} · ${shSaid()}`)
      if (stuck) {
        const log = `${logOf('quit.log', '（没有 quit.log）')} · ${shSaid()}`
        // 它这会儿起着的子进程（卡在哪个 git 命令上）
        // 机器上进程多（几千个、命令行很长）时 ps 的输出超过默认 1MB，execFileSync 报 ENOBUFS 盖掉真正的「没退出」
        const all = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
        const ps = all
          .filter((l) => l.trim().split(/\s+/)[1] === String(proc.pid))
          .map((l) => l.trim().slice(0, 200))
          .join(' | ')
        // 主进程已经没了、Playwright 还在等：多半是没收拾掉的子进程（成了孤儿、还攥着输出管道），按设置目录找出来（大库提速）
        const mainAlive = all.some((l) => l.trim().split(/\s+/)[0] === String(proc.pid))
        const left = all.filter((l) => l.includes(`--user-data-dir=${userData}`)).map((l) => `${l.trim().split(/\s+/).slice(0, 3).join(' ')} ${l.match(/--type=\S+/)?.[0] ?? ''}`)
        const where = `主进程${mainAlive ? '还在' : '已经没了'}；子进程：${ps || '无'}${left.length ? `；带这个设置目录的进程：${left.join(' | ')}` : ''}`
        console.error(`[关不掉] ${log} · ${where}`)
        proc.kill('SIGKILL')
        rmRoot(root)
        throw new Error(`软件 ${process.env.CN_E2E_QUIT_WAIT ?? 20} 秒没退出，退出走到：${log}；${where}`)
      }
      if (loops.length) {
        if (!opts.keep) rmRoot(root)
        throw new Error(`界面进程里出了更新死循环（task-b1xpz）：\n${loops.join('\n')}`)
      }
      if (opts.keep) return
      // 退出后 quit-fast 的 sh 还在记 quit-sh.log、大库删的时候系统还在写别的：删不干净就再试几次（rmRoot）
      rmRoot(root)
    },
  }
}

/** 本机剪贴板里的东西：每一项的每一种（text/plain、text/html、image/png……）存成 base64；书签另存 */
export type SavedClipboard = { type: string; data?: string; bookmark?: { title: string; url: string } }[][]

/** 存下本机剪贴板（用它的测试开始前） */
export const saveClipboard = (app: ElectronApplication): Promise<SavedClipboard> =>
  app.evaluate(async ({ clipboard }) =>
    Promise.all(
      (await clipboard.read()).map((item) =>
        Promise.all(
          item.types.map(async (type) => {
            const v = await item.getType(type)
            return v instanceof Blob ? { type, data: Buffer.from(await v.arrayBuffer()).toString('base64') } : { type, bookmark: v as { title: string; url: string } }
          }),
        ),
      ),
    ),
  )

/** 还回去（用它的测试结束时）；原来是空的就清空 */
export const restoreClipboard = (app: ElectronApplication, s: SavedClipboard): Promise<void> =>
  app.evaluate(async ({ clipboard, ClipboardItem }, s) => {
    clipboard.clear()
    const items = s
      .filter((parts) => parts.length)
      .map((parts) => new ClipboardItem(Object.fromEntries(parts.map((p) => [p.type, p.bookmark ?? new Blob([Buffer.from(p.data!, 'base64')], { type: p.type })]))))
    if (items.length) await clipboard.write(items)
  }, s)

/** 窗口最右边的竖条（网页、梦游、历史） */
export const rail = (page: Page) => page.getByRole('navigation', { name: '右栏' })

/** 右图标栏上的几项（不算右下角的 AI 圆按钮；变淡的「大纲（这一页没有标题，没有大纲）」只取名字） */
export const railItems = (page: Page) =>
  rail(page)
    .locator('button.ab')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.replace(/ · .*|（.*$/, '')))

/** 右栏网页面板地址栏右边的「⋯」里点一项（书签和历史、导入 Chrome 登录、插件） */
export async function webMore(page: Page, item: '书签和历史' | '导入 Chrome 登录' | '插件') {
  const web = page.getByRole('complementary', { name: '网页' })
  await web.getByRole('button', { name: '更多', exact: true }).click()
  await web.getByRole('menu', { name: '更多', exact: true }).getByRole('menuitem', { name: new RegExp('^' + item) }).click()
}

/**
 * 打开某个自带插件的设置整页（⌘, › 插件 › 那一块的「设置」），给了 pageName 就换到那一页；
 * 回整页那一块（风格 B 是居中弹窗、风格 A 是中间的设置标签，都按左边「<名字> 设置分页」认）
 */
export async function openPluginPage(page: Page, name: string, pageName?: string): Promise<Locator> {
  await page.keyboard.press('Meta+,')
  await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '插件' }).click()
  await page.getByRole('region', { name }).getByRole('button', { name: `${name} 设置` }).click()
  const set = page.locator('.set').filter({ has: page.getByRole('navigation', { name: `${name} 设置分页` }) })
  await expect(set).toBeVisible()
  if (pageName) {
    await set.getByRole('navigation').getByRole('button', { name: pageName, exact: true }).click()
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText(pageName)
  }
  return set
}

/** 「⋯」菜单里的书签项（加书签 / 已收藏 · 改标签和备注 / 取消书签）：打开菜单，返回这一项 */
export async function starItem(page: Page) {
  const web = page.getByRole('complementary', { name: '网页' })
  await web.getByRole('button', { name: '更多', exact: true }).click()
  // 「显示书签栏 ⇧⌘B」也是一项勾选（task-sta8n）：不算
  return web.getByRole('menu', { name: '更多', exact: true }).getByRole('menuitemcheckbox').filter({ hasText: /书签/ }).filter({ hasNotText: '显示书签栏' })
}

/**
 * AI 的入口（B 是右图标栏最下面的圆钮，A 是底栏最右一项）：aria-pressed 就是 AI 露没露出来。
 * 别按「收起 AI」这个名字数：右栏 AI 标签上的 × 也叫「收起 AI」，AI 开在网页后面（标签在、没露出来）时它也在
 */
export const aiEntry = (page: Page) => page.locator('button.ai-fab, button.ai-corner')

/**
 * AI 问框的发送键（AI 对话、读 PDF、旁支、白板里的问框都是 @cn/ai-chat 那一颗），scope 是它所在的那一栏。
 * 要精确名字：AI 在答、框里有字时还有「立即发送」「更多发送选项」两颗，名字里也有「发送」，按包含找会撞名、当场报错（task-7nt4e）。
 * 它看得见就是 AI 没在答
 */
export const sendButton = (scope: Page | Locator) => scope.getByRole('button', { name: '发送', exact: true })

/**
 * 让右栏 AI 那一格露出来（和点 AI 的入口一样）：已经露着就不点；没开、开在网页后面都点一下，等入口变成按下。
 * 认入口的 aria-pressed，不按名字找「收起 AI」（task-d5lwr：AI 开在网页后面时标签上的 × 也叫它，会以为已经露出来）。
 * AI 只住右栏以后（第 2a 段）打开 PDF 不再自己把 AI 打开，开关记在本机，重开软件照旧
 */
export async function openAi(page: Page) {
  const entry = aiEntry(page)
  if ((await entry.getAttribute('aria-pressed')) !== 'true') await entry.click()
  await expect(entry).toHaveAttribute('aria-pressed', 'true')
}

/** 当前标签的内容区 */
export const pane = (page: Page) => page.locator('.pane:not([hidden])')

/** 标签条右端：当前这一页的动作（属性、白板 / 文档、页码、问这一页、更多……） */
export const acts = (page: Page) => page.getByTestId('tab-acts')

/**
 * AI 去拿的那张卡（白板上 ai-grab-ring）这一刻在不在卡上：外圈和哪一张卡一样位置、一样宽（差 3 以内），「AI」指针在外圈里，外圈带着光。
 * 外圈、指针、卡片在同一次取值里量：外圈每一帧跟着卡走，卡刚被挪到别处的那一刻外圈还在下一帧才跟上，分两次量会撞上这一帧（fix1211c）。
 * 没有外圈时是 null
 */
export const grabState = (board: Locator) =>
  board.evaluate((b) => {
    const ring = b.querySelector('[data-testid="ai-grab-ring"]')
    if (!ring) return null
    const g = ring.getBoundingClientRect()
    const c = b.querySelector('[data-testid="ai-cursor"]')?.getBoundingClientRect()
    const cards = [...b.querySelectorAll('.db-card')].map((e) => e.getBoundingClientRect())
    return {
      onCard: cards.some((k) => Math.abs(k.x - g.x) < 3 && Math.abs(k.width - g.width) < 3),
      cursorIn: !!c && c.x >= g.x - 1 && c.x <= g.x + g.width,
      glow: !!ring.querySelector('.ai-glow-ring'),
    }
  })

/** 白板的收件箱弹窗收着（2026-11-22 起是弹窗、默认就收着，task-8isml）：开着就点白板右上角「收件箱 N」收起 */
export async function foldInbox(page: Page) {
  const p = pane(page).locator('.db-inbox-pop')
  if (await p.isVisible()) await pane(page).getByTestId('db-inbox').click()
  await expect(p).toHaveCount(0)
}

/** 白板的收件箱弹窗（task-8isml）：没开就点白板右上角「收件箱 N」打开，等落下的动画走完 */
export async function inboxPop(page: Page) {
  const p = pane(page).getByRole('dialog', { name: '收件箱' })
  if (!(await p.isVisible())) await pane(page).getByTestId('db-inbox').click()
  await expect(p).toBeVisible()
  await p.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  return p
}

/** 左边图标栏换到某一页（文件、最近、摘在左边的分类和别的文件夹、梦游报告；分类和文件夹那一格同时开它的首页）；已经开着就不再点（再点是收起） */
export async function leftView(page: Page, name: '文件' | '最近' | '课程' | '收件箱' | '梦游报告' | (string & {})) {
  // 英文界面（task-zojmg）左栏叫 Left sidebar
  const b = page.getByRole('navigation', { name: /^(左栏|Left sidebar)$/ }).getByRole('button', { name, exact: true })
  if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click()
  await expect(b).toHaveAttribute('aria-pressed', 'true')
}

/**
 * 工作区方向 A（task-9okg5）：网页和 AI 默认叠在同一组；把「网页」标签拖到这一组的上半，成了以前「网页在上、AI 在下，各一半」的样子。
 * view 给了拖的是别的标签（历史、大纲）。真拖：按下、挪过 4、指到组的上面 12%、松开
 */
export async function webAboveAi(page: Page, view = 'web') {
  const tab = page.getByTestId(`dtab-${view}`)
  const t = (await tab.boundingBox())!
  const g = (await page.locator('.dgrp').filter({ has: tab }).boundingBox())!
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
  await page.mouse.down()
  await page.mouse.move(t.x + t.width / 2 + 8, t.y + t.height / 2 + 3, { steps: 2 })
  await page.mouse.move(g.x + g.width / 2, g.y + g.height * 0.12, { steps: 10 })
  await expect(page.getByTestId('drop-mark')).toHaveText('移到上半')
  await page.mouse.up()
  await expect(page.locator('.dgrp')).toHaveCount(2)
}

/**
 * 网页里一处（code 是网页里取那个元素的表达式）的中心，换成窗口坐标，给 page.mouse 真点。
 * 两头分开量（<webview> 在窗口里的框、元素在网页里的框）再相加，只有两头对得上才准：网页是另一个进程，那一栏刚藏起来又露出来、
 * 挪到上半、拉宽以后，网页里的视口大小是后到的（量过：AI 盖住网页那一栏时 <webview> 已经 0×0，网页里还是 500×758）。
 * 所以一直量到：网页的视口和 <webview> 一样大（按网页缩放折算）、那一处在视口里、网页里那一点上就是它、窗口里那一点上就是这个网页
 * （不是地址栏那一排、竖排标签条这些盖着的或挨着的东西），再给坐标；对不上就照实说哪一样没对上（task-7nt4e）
 */
export async function webPoint(page: Page, code: string, webview = '.right.web webview.on'): Promise<{ x: number; y: number }> {
  let got: { x: number; y: number } | null = null
  const probe = async () => {
    const r = await page.evaluate(
      async ([sel, c]) => {
        const w = document.querySelector(sel!) as (HTMLElement & { executeJavaScript(c: string): Promise<unknown> }) | null
        if (!w) return { why: `没有 ${sel}` }
        const g = (await w.executeJavaScript(`(() => {
          const el = (${c})
          if (!el) return null
          const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2
          let at = document.elementFromPoint(x, y)
          while (at && at.shadowRoot) { const inner = at.shadowRoot.elementFromPoint(x, y); if (!inner || inner === at) break; at = inner }
          return { x, y, w: innerWidth, h: innerHeight, dpr: devicePixelRatio, on: !!at && (at === el || el.contains(at)), at: at ? at.tagName + (at.id ? '#' + at.id : '') : '' }
        })()`)) as { x: number; y: number; w: number; h: number; dpr: number; on: boolean; at: string } | null
        if (!g) return { why: '网页里找不到那一处' }
        const b = w.getBoundingClientRect()
        // 网页缩放不是 100% 时网页里的 1px 不是窗口里的 1px
        const k = g.dpr / devicePixelRatio
        if (Math.abs(g.w * k - b.width) > 1 || Math.abs(g.h * k - b.height) > 1) return { why: `网页视口 ${Math.round(g.w * k)}×${Math.round(g.h * k)}，<webview> ${Math.round(b.width)}×${Math.round(b.height)}` }
        if (g.x < 0 || g.y < 0 || g.x > g.w || g.y > g.h) return { why: `那一处在视口外（${Math.round(g.x)}, ${Math.round(g.y)}）` }
        if (!g.on) return { why: `网页里那一点上是 ${g.at}` }
        const x = b.x + g.x * k
        const y = b.y + g.y * k
        const top = document.elementFromPoint(x, y)
        if (top !== w) return { why: `窗口里那一点上是 ${top ? top.tagName + '.' + [...top.classList].join('.') : '空'}` }
        return { x, y }
      },
      [webview, code] as const,
    )
    if ('why' in r) return r.why
    got = r
    return 'ok'
  }
  await expect.poll(probe, { message: '网页里那一处量得准、点得到' }).toBe('ok')
  return got!
}

/**
 * 真点网页里的一处（code 同 webPoint）。坐标量准了还不够：测试窗口不上屏，浏览器「窗口里这一点归哪个网页」的命中区不跟着每一帧刷新，
 * 网页刚挂上、刚挪过地方、刚露出来的那一会儿，点下去的鼠标落在软件窗口的 <webview> 元素上，网页里一下也没收到
 * （量过：40 次里 2 次，软件窗口收到 pointerdown、mousedown、click，网页里什么都没有，或者只收到 mouseup；task-7nt4e）。
 * 所以先把鼠标挪到那一点，挪到网页里真收到了鼠标移动，再点
 */
export async function webClick(page: Page, code: string, webview = '.right.web webview.on') {
  const p = await webPoint(page, code, webview)
  const moves = () =>
    page.evaluate(
      ([sel]) =>
        (document.querySelector(sel!) as unknown as { executeJavaScript(c: string): Promise<number> }).executeJavaScript(
          `(() => { if (!window.__e2eMoves) { window.__e2eMoves = 1; addEventListener('pointermove', () => window.__e2eMoves++, true) } return window.__e2eMoves })()`,
        ),
      [webview] as const,
    )
  let n = 0
  await expect
    .poll(
      async () => {
        const before = await moves()
        // 每次挪一个像素，浏览器才发一次移动
        await page.mouse.move(p.x + (n++ % 2), p.y)
        return (await moves()) > before
      },
      { message: '网页里收到了鼠标（窗口里这一点的点击会进网页）' },
    )
    .toBe(true)
  await page.mouse.click(p.x, p.y)
}

/**
 * 工作区方向 A：把右边一个标签（ai、note、web、outline、history）真拖到中间内容的左边成一栏（「放到中间左边」），
 * 比如笔记拖到 PDF 左边，一边问一边看笔记长出来
 */
export async function noteBeside(page: Page, view = 'note') {
  const t = (await page.getByTestId(`dtab-${view}`).boundingBox())!
  const c = (await page.locator('main.center').boundingBox())!
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
  await page.mouse.down()
  await page.mouse.move(t.x + t.width / 2 + 8, t.y + t.height / 2 + 3, { steps: 2 })
  await page.mouse.move(c.x + c.width * 0.08, c.y + c.height / 2, { steps: 12 })
  await expect(page.getByTestId('drop-mark')).toHaveText('移到中间左边')
  await page.mouse.up()
  await expect(page.locator('.dcol').filter({ has: page.getByTestId(`dtab-${view}`) })).toHaveCount(1)
}

/** 拖右栏左边的分隔线，把右栏拉宽 dx（右栏默认 340；网页上要框较长的一段时先拉宽，跟人一样） */
export async function widenRight(page: Page, dx: number) {
  const sep = (await page.getByRole('separator', { name: '拖动调整右栏宽度' }).boundingBox())!
  await page.mouse.move(sep.x + sep.width / 2, sep.y + 300)
  await page.mouse.down()
  await page.mouse.move(sep.x + sep.width / 2 - dx, sep.y + 300, { steps: 6 })
  await page.mouse.up()
}

/**
 * 收件箱的长列表开在中间（⌘K「打开收件箱」）。2026-11-18 起活动栏的「收件箱」一格开的是收件箱这个分类的首页，
 * 左栏是它那一枝目录树，不再有「在中间打开整个收件箱」那颗按钮
 */
export async function openInboxTab(page: Page) {
  await page.keyboard.press('Meta+k')
  const pal = page.getByRole('dialog', { name: '搜索和命令' })
  await pal.getByRole('textbox').fill('打开收件箱')
  const opt = pal.getByRole('option').filter({ hasText: /^打开收件箱/ }).first()
  await expect(opt).toBeVisible()
  await opt.click()
  await expect(page.getByTestId('tab-on')).toHaveText('收件箱')
}

/**
 * 在外面（同步盘、别的程序）写库里的一个文件，写到软件认出来为止（seen 给 true）。
 * 开库后文件监听要几百毫秒到一两秒才真的在听（macOS 的文件事件，机器忙时更久，test/vault.test.ts 也是先等监听在听再测），
 * 刚开好就写的那一下收不到、之后也不会再报；照样再写一遍同样的字，监听开好以后就报了。等的是「软件认出来」，不是固定的时间
 */
export async function writeUntilSeen(file: string, text: string, seen: () => Promise<boolean>) {
  await expect.poll(async () => (writeFileSync(file, text), seen()), { timeout: 15_000, intervals: [700] }).toBe(true)
}

/** 底栏的提交、同步、历史：B（默认）收在「N 处没提交」的弹层里 */
export async function gitAct(page: Page, name: '提交' | '同步' | '历史') {
  if (name === '提交') await expect(page.getByTestId('git-changed')).toContainText('未提交')
  const pop = page.getByRole('dialog', { name: '未提交的改动' })
  // 弹层提交完还开着；再点「N 处没提交」会把它关上
  if (!(await pop.isVisible())) await page.getByTestId('git-changed').click()
  await pop.getByRole('button', { name, exact: true }).click()
}

/** 当前标签（标签上写着这一页的名字；页面里不再有标题行） */
export const tabOn = (page: Page) => page.getByTestId('tab-on')

/** 左栏点一篇；白板默认以白板样式打开，这里切到文档，好打字 */
export async function openNote(page: Page, title: string) {
  const exact = new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
  const row = page.locator('.nav .si').filter({ has: page.locator('.truncate', { hasText: exact }) })
  // 笔记列表是读出来的：等左栏「最近」有了第一行（或空库的那一句）
  await expect(page.locator('aside.side .nav .si, aside.side .s-none').first()).toBeVisible()
  // PDF 的配对笔记和 PDF 合成一行（2026-11-24 最近列PDF），点那一行的「笔记」小钮
  const paired = page.locator(`aside.side .nav .s-note[data-tip=${JSON.stringify(`开配对的笔记「${title}」`)}]`)
  if (await row.count()) await row.first().click()
  else if (await paired.count()) await paired.first().click()
  else {
    // 左栏「最近」只列今天、这周的，更早的按月收起；从中间的「最近」整页里筛出来打开
    await leftView(page, '最近')
    await page.locator('aside.side').getByRole('button', { name: '在中间打开' }).click()
    await pane(page).getByRole('textbox', { name: '筛选' }).fill(title)
    await pane(page).getByRole('list', { name: '最近的笔记' }).getByRole('listitem').filter({ has: page.locator('.t', { hasText: exact }) }).getByRole('button').click()
  }
  await expect(tabOn(page)).toHaveText(title)
  const doc = acts(page).getByRole('tab', { name: '文档' })
  if ((await acts(page).getByRole('tab', { name: '白板' }).getAttribute('aria-selected')) === 'true') {
    // 白板看法（2026-11-21 起 type: board 也是 doc-board；导图、撤回了转写法的旧白板还是 board）
    await expect(pane(page).locator('[data-testid="doc-board"], [data-testid="board"]').first()).toBeVisible()
    await page.waitForTimeout(300)
    await doc.click()
  }
  await expect(pane(page).locator('.cm-content')).toBeVisible()
}

const lines = (page: Page) =>
  pane(page)
    .locator('.cm-content')
    .evaluate((el) => Array.from(el.querySelectorAll('.cm-line'), (l) => l.textContent ?? '').join('\n'))

/** 编辑器里的 md 原文：文档里记号都藏着（没有「源文件」看法），直接读编辑器挂在外框上的 cnText（note-doc.ts） */
export async function editorText(page: Page): Promise<string> {
  return pane(page)
    .locator('.cm-editor')
    .evaluate((el) => (el as HTMLElement & { cnText: string }).cnText)
}

/** 编辑器里现在看得到的字（文档模式下记号是藏起来的） */
export const shownText = lines

export async function waitSaved(page: Page) {
  await expect(acts(page).getByTestId('save-state')).toHaveAttribute('data-state', 'saved', { timeout: 10_000 })
}

export function gitStatus(vault: string): string {
  return execFileSync('git', ['-C', vault, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' })
}

/** 左栏右键是系统原生菜单，Playwright 点不到：把菜单弹出换成「直接点某一项」，其余都走真的代码 */
export async function pickFromNoteMenu(run: Running, label: string) {
  await run.app.evaluate(({ Menu }, label) => {
    Menu.prototype.popup = function (this: Electron.Menu, opts?: Electron.PopupOptions) {
      const item = this.items.find((i) => i.label === label)
      if (!item) throw new Error('菜单里没有 ' + label)
      item.click()
      opts?.callback?.()
    }
  }, label)
}

/** 把库里一篇的修改时间改成 days 天前（模拟很久没动过） */
export function age(vault: string, rel: string, days: number) {
  const t = (Date.now() - days * 86400_000) / 1000
  utimesSync(join(vault, rel), t, t)
}

/**
 * 慢盘：主进程每次读、写 md 先等这么多毫秒（机器忙、盘慢、同步盘拦着时一样）。
 * 写慢：自动保存的那次写还在路上，量「关标签、改名、退出」等没等它写完；读慢：量标签出来了编辑器还没好的那一会儿。
 * 存笔记走原子写（@cn/atomic，task-8dula）：读是 open(md, 'r')，写是 open(.<名字>.md.cn-…tmp, 'wx')，这两样也拦
 */
export async function slowDisk(run: Running, ms: { read?: number; write?: number }) {
  await run.app.evaluate((_e, ms) => {
    type Fn = (p: unknown, ...rest: unknown[]) => Promise<unknown>
    const fsp = process.getBuiltinModule('node:fs/promises') as unknown as Record<'readFile' | 'writeFile' | 'open', Fn>
    const sleep = (n: number) => new Promise((r) => setTimeout(r, n))
    for (const name of ['readFile', 'writeFile'] as const) {
      const wait = name === 'readFile' ? ms.read : ms.write
      if (!wait) continue
      const orig = fsp[name]
      fsp[name] = async (p, ...rest) => {
        if (String(p).endsWith('.md')) await sleep(wait)
        return orig(p, ...rest)
      }
    }
    const open = fsp.open
    fsp.open = async (p, flags, ...rest) => {
      const s = String(p)
      if (ms.read && s.endsWith('.md') && (flags ?? 'r') === 'r') await sleep(ms.read)
      if (ms.write && /\.md\.cn-\d+-[0-9a-z]+\.tmp$/.test(s)) await sleep(ms.write)
      return open(p, flags, ...rest)
    }
  }, ms)
}

/** 「看得到」那一行（@cn/ai-chat SeenStrip）里每一颗的全称（data-tip）：最左那一句在前，接着右边的小图标 */
/**
 * 「看得到」那一行 ⌄ 单子里的动作（2026-12-12 偏好「AI 看得到跟着眼前文档」：「切换到《X》的 AI ⌥⌘J」「这页有 N 段对话 · 打开」
 * 「留在这个对话」不再在顶上「这是在《X》问的」横条里）：scope 是 AI 那一格（AI 对话 / 边读边问 AI），展开它的单子、点 testid 那一行
 */
export async function seenAct(scope: Locator, testid = 'ai-follow') {
  const strip = scope.locator('.seen')
  if (!(await strip.evaluate((el) => el.classList.contains('open')))) await strip.locator('.seen-chev').click()
  await strip.getByTestId(testid).click()
}

/** ⌄ 单子里那一行动作的字（「切换到《X》的 AI ⌥⌘J」；单子收着时也在页面里，不点开、不抢输入框的焦点）；没有这一行是 null */
export async function seenActText(scope: Locator, testid = 'ai-follow'): Promise<string | null> {
  const act = scope.locator('.seen').getByTestId(testid)
  if (!(await act.count())) return null
  return act.evaluate((el) => [...el.children].map((c) => c.textContent?.trim()).filter(Boolean).join(' '))
}

export const seenTips = (strip: Locator): Promise<(string | null)[]> => strip.locator('.seen-row [data-seen]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tip')))

/**
 * 网页标签条最下面那颗「新标签页」（+，⌘T）。开过一个新标签页以后，标签列表里那一行的名字也是「新标签页」，照名字找会找到两颗：
 * 只认标签条（navigation「标签页」）里、不在标签列表（tablist）里的那一颗
 */
export const newTabButton = (page: Page) =>
  page.getByRole('complementary', { name: '网页' }).first().getByRole('navigation', { name: '标签页' }).getByRole('button', { name: '新标签页', exact: true }).and(page.locator(':not([role="tablist"] *)'))

/**
 * 点网页栏那一排里的一颗插件（data-plugin 是 id，拼图里那一行叫 name）：那一排放不下时（右栏 380 宽，地址框里多了配对小牌、
 * 自带插件多了几颗）后面几颗收进拼图，从拼图里点（和点图标同一个动作）
 */
export async function clickWebPlugin(page: Page, id: string, name: string) {
  const web = page.getByRole('complementary', { name: '网页' }).first()
  const icon = web.locator(`.wactions [data-plugin="${id}"]`)
  if (await icon.isVisible()) return icon.click()
  await web.getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name, exact: true }).click()
}

/** 网页栏彩色插件那一排里双语翻译那一颗（task-xk3cn：以前地址框后面的「ab ⌄」那一对并进了它）；开着双语时有 lit（图标下一道短线） */
export const trIcon = (page: Page) => page.getByRole('complementary', { name: '网页' }).first().locator('.wactions [data-plugin="translate"]')

/**
 * 开关这一页的翻译：「翻译」那一颗的小窗（task-m73jf；task-0cdg7 从「视频和翻译」拆回「翻译」，视频页上也是点这颗开小窗）。
 * 小窗里点大按钮「翻译网页 / 显示原文 / 重试」（点了小窗不收，右上写进度）；视频页上同一颗按钮网页和字幕一起翻。
 * 那一排放不下时翻译那颗收在拼图里，从拼图里点。小窗本来关着就点完按 Esc 收起
 */
export async function toggleTranslate(page: Page) {
  const web = page.getByRole('complementary', { name: '网页' }).first()
  const menu = web.getByRole('dialog', { name: '翻译', exact: true })
  const was = await menu.count()
  if (!was) await clickWebPlugin(page, 'translate', '翻译')
  await expect(menu).toBeVisible()
  await menu.getByRole('button', { name: /^(翻译网页|显示原文|重试)/ }).click()
  if (!was) {
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  }
}

/** watchShown 记的一条：at 是界面里的 Date.now()（和测试进程同一个钟），text 是那时看得见的那一个的字，null 是没了 */
export interface Shown {
  at: number
  text: string | null
}

/**
 * 会自己收的东西（按键弹的缩放小框 1.5 秒、「已拷贝」1.5 秒、设置里闪一下的那一行 1.6 秒、跳过去闪一下的卡片 2 秒）：
 * 动作之前先挂上，之后随时查它出现过没有、写的什么、什么时候没的（task-7nt4e）。
 * 别等完网页比例、剪贴板、标签这些再用 toBeVisible / toHaveClass 去看它：机器一忙，前面几步就过了 1.5 秒，它已经收了；
 * Playwright 每次看也隔 100 到 1000 毫秒，它能在两次之间出现又收掉。这里在界面里挂 MutationObserver，DOM 一变当场看一眼
 * （和界面同一条线程，界面再忙也是先记下、再收），所以不管测试这边慢多少都漏不掉。
 * selector 认第一个看得见的（visibility: hidden 的不算，弹层摆好位置以前是藏着的）；它出现、字变了、没了各记一条
 */
export async function watchShown(page: Page, selector: string) {
  const key = await page.evaluate((sel) => {
    const w = window as unknown as { cnShown?: Shown[][] }
    const log: Shown[] = []
    ;(w.cnShown ??= []).push(log)
    let last: string | null | undefined
    const look = () => {
      const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.checkVisibility({ visibilityProperty: true }))
      const text = el ? (el.textContent ?? '').trim() : null
      if (text !== last) log.push({ at: Date.now(), text }), (last = text)
    }
    look()
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    return w.cnShown.length - 1
  }, selector)
  const log = () => page.evaluate((k) => (window as unknown as { cnShown: Shown[][] }).cnShown[k]!, key)
  return {
    log,
    /** 出现过的字，依次（同一次出现里字变了也算一条） */
    texts: async () => (await log()).flatMap((s) => (s.text === null ? [] : [s.text])),
    /** 出现过没有 */
    seen: async () => (await log()).some((s) => s.text !== null),
  }
}

/**
 * 这条提示弹在哪一栏、那一栏的框（偏好「提示按四类放」，task-vv9nd）：那一叠的 data-at 是 left 左栏、center 中间栏，别的是右栏一组的名字
 */
export async function toastPane(page: Page, toast: Locator): Promise<{ at: string; box: { x: number; y: number; width: number; height: number } }> {
  const at = (await page.getByTestId('toast-stack').filter({ has: toast }).getAttribute('data-at'))!
  const sel = at === 'left' ? 'aside.side' : at === 'center' ? '.win > main.center' : `.win section[data-group="${at}"]`
  return { at, box: (await page.locator(sel).boundingBox())! }
}

/**
 * 要点的那一处被一条提示盖着时等它收起（右栏网页底部的提示盖着网页最下面那一截，task-vv9nd）：人也是等它走了再点
 */
export async function clearOfToast(page: Page, x: number, y: number) {
  await expect.poll(() => page.evaluate(({ x, y }) => !document.elementFromPoint(x, y)?.closest('.cn-toasts'), { x, y }), { timeout: 15_000 }).toBe(true)
}
