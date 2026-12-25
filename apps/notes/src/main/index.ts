// 测试模式最先载入：CN_E2E_NOW 换的钟要在别的模块取「现在」之前换好（test-mode.ts）
import { clockArgs, E2E, guardScreen, quitLog } from './test-mode'
// Intel 包靠 Rosetta 转译跑时让 V8 少编机器码：越早越好，排在别的模块前面
import './rosetta'
import { app, autoUpdater as nativeUpdater, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeTheme, session, shell, systemPreferences } from 'electron'
import { registerFeedsWidget } from './feeds-widget'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import * as git from '@cn/git'
import { inkId, isStateFile, noteOfInk } from '@cn/format'
import { conflictDetail, DEVICE, listConflicts, mergeOldStateCopies, resolveConflict, setThisDevice } from './sync-conflicts'
import type { Activity, AiAskOpts, AiChange, AiCommitFailed, BackupState, CommitInfo, GitState, StrandedNote, VaultInfo } from '../shared/api'
import { activeSkin, type AppSettings, skinOf } from '../shared/appearance'
import { themeCss, themeInfo, type ThemeFile } from '../shared/vscode-theme'
import { isExtUrl } from '../shared/bookmarkkeeper'
import { BRAND } from '../shared/brand'
import { commitErrorText, initErrorText, syncErrorText } from '../shared/git-errors'
import { kindOf, titleOf } from '../shared/layout'
import { dayKey, logActivity, readActivity } from './activity'
import { agentExternal, agentOwnWrite, attachWeb, markedClips, moveChatPlace, ownPick, registerAgent, storedCustom, unmarkClips } from './agent'
import { setupPersonal, watchPersonal, withCustom } from './personal'
import { ask } from './ai'
import { registerAiCmds, vaultImages } from './ai-cmds'
import { registerSkills } from './skills'
import { registerSkillSource } from './skill-source'
import { onSkillsChanged, registerSkillUse } from './skill-use'
import { registerCourseBridge } from './course-bridge'
import { registerAttachments, registerFileScheme } from './attachments'
import { setupPasted } from './pasted'
import { registerSlides } from './slides'
import { flushLogins, importChromeLogin, keepLogins, listChromeProfiles } from '@cn/web-session'
import { chromeRoot } from './web/chrome-data'
import { setupDream } from './dream-main'
import { setupGrowth, stopGrowth } from './growth'
import { setupMindmap } from './mindmap'
import { setupVoice } from './voice'
import { setupFeynman } from './feynman'
import { setupFeynmanAfter } from './feynman-after'
import { setupMapExport } from './mindmap/export'
import { setupDocExport } from './export-doc'
import { readAll } from './duplicates'
import { duplicatesWithProgress, stopSimilar } from './similar'
import { registerHome } from './home'
import { organizeCategories } from './categories'
import { type Tidied, tidyNotes, undoTidy } from './tidy-notes'
import { recheckCommit } from './git-retry'
import { registerFolderHome } from './folder-home'
import { menuKey, registerCommands } from './commands'
import { accelOf } from '../shared/cmd-keys'
import { registerRestore } from './restore'
import { registerTrash } from './trash-recent'
import { registerBoard } from './board'
import { registerNoteContent } from './note-content'
import { registerInk } from './ink'
import { registerInkText } from './ink-text'
import { registerDecor } from './decor'
import { registerRelated } from './related-main'
import { registerBaseWrite } from './base-write'
import { registerAiColumn } from './ai-column'
import { setupAutomation } from './automation'
import { setupSources } from './sources'
import { followMoves, registerReadAlong } from './read-along'
import { registerNoteAttach } from './note-attach'
import { registerOrphans } from './orphan-attach'
import { registerAttachClean } from './attach-usage'
import { readPins, repin } from './pins'
import { setupQuick } from './quick'
import { capQuitWait, disableSlowFeatures, skipWindowRestore } from '@cn/quit-fast'
import { loadShellPath, stopProbes } from '@cn/ai-engines'
import { logLine, RollingLog, shareLog } from './crash-log'
import { logIpcErrors, revealLogs, setupCrashLog, watchWebFlicker, watchWindow } from './crash-watch'
import { Updater } from './updater'
import { menuLabel, releaseUrl, updateError } from '../shared/update'
import { SettingsFile } from './settings'
import { ThemeStore } from './themes'
import { Vault } from './vault'
import { macIdentity } from './git-identity'
import { setupPlugins } from './plugins'
import { pluginSpecs } from './plugins/spec'
import { moveReadingState, setupReading } from './reading'
import { setupAiFig } from './ai-fig'
import { reopenSearch, rescanSearch, searchMeaning, searchPassages, searchRelated, searchStatus, searchVault, setupSearch } from './search'
import { setupMcpExt } from './mcp-ext'
import { localBinOnPath } from '@cn/agent-access/settings'
import { setupChromeExt } from './chrome-ext'
import { registerFiles } from './files'
import { registerTodo } from './todo'
import { registerWhen } from './when-ai'
import { registerFamily } from './family'
import { registerMeetCaption } from './meetcaption'
import { registerCalendar } from './calendar'
import { registerMobileAi } from './mobile-ai'
import { moveManyNow, moveReadAt, planMoves, testTrash, trashFiles } from './folder-ops'
import { setupImport } from './import'
import { attachEditMenu, closeAllMenus, followOpen, forwardWebContext, popup, setupCtxMenu } from './ctx-menu'
import { attachWebview, isExtensionPage, setupWeb } from './web'
import { zoomCommand } from './web/zoom'
import { noteMediaHold } from './web/media-hold'
import { applyWebIdentity, identityOf } from './web/identity'
import { guardStoreInTest } from './web/chrome-store'
import { attachVideo, flushVideo, setupVideo } from './video'
import { menuIn, settleVaultLang, setupLang, startLang } from './lang'
import { t } from '../shared/i18n'
import { warnLargeFiles } from './large-files'
import { registerBigGifs } from './big-gif'
import { onImageSaved } from './web/save-image'
import { RECYCLE_DIR, atomicCopySync, atomicWriteSync, setLockDir, sweepTemps } from '@cn/atomic'
import { useBundledGit } from './bundled-git'

// 打包好的软件只用安装包里的 git（main/bundled-git.ts）；要在任何 git 调用、起子进程之前
useBundledGit(__dirname)
import { burst, sharedRun } from './shared-run'
import { agentHeldPath, aiTurnsBusy, bulkBusy } from './bulk'
import { forwardPeekKeys } from './peek-keys'

/** 软件自己挪了库里一个文件（文件树、首页卡、整理分类）：读 PDF 记在本机的进度和会话、这里的 AI 对话跟到新路径（AI 挪的走 agent 的 movedFiles，同这两样） */
const fileMoved = (root: string, from: string, to: string) => (moveReadingState(root, from, to), moveChatPlace(root, from, to))

/** 内置浏览器的登录分区：和软件自己的界面分开，导入的 Chrome 登录放这里 */
const WEB_PARTITION = 'persist:web'
const webviewPreload = () => join(__dirname, '../preload/webview.js')

// 设置目录固定叫 canvas-notes（工作名时代就是它）：显示名换了，用户的设置、AI 对话、网页登录不搬家。测试和多开时用自己的
app.setPath('userData', process.env.CN_USER_DATA || join(app.getPath('appData'), 'canvas-notes'))
// 写文件的短锁放设置目录 locks/（画布今日、命令 canvas-today 用同一处，task-d0gjb）；测试给 CN_LOCK_DIR 让几个程序对上
setLockDir(process.env.CN_LOCK_DIR || join(app.getPath('userData'), 'locks'))
registerFileScheme()
// 界面语言：交给浏览器内核要在 app ready 之前（main/lang.ts）
startLang()
// 端到端测试用 Chromium 的假摄像头：不碰真的摄像头、不弹系统的授权框。
// CN_REAL_MEDIA=1：不换假设备（假设备把录网页标签的声音也换成了嘀嘀声，测 Chrome 插件的 tabCapture 时要真的）
if (E2E && process.env.CN_REAL_MEDIA !== '1') {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
  // 语音输入的测试：假麦克风循环放这段 wav，不用 Chromium 自带的嘀嘀声
  if (process.env.CN_FAKE_AUDIO) {
    app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.CN_FAKE_AUDIO)
    app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess')
  }
}
// 退出时会在后台优先级的线程上写盘的 Chromium 功能不开：盘忙时它们写不完，退出就一直等（packages/quit-fast，退出卡顿）
disableSlowFeatures(app.commandLine)
// 隐藏窗口的网页不降优先级（要在 app ready 之前）：Electron 45 起从没显示过的窗口，渲染进程一开始就按「在后台」降优先级，机器一忙就一直停在加载中。
// 测试模式窗口从不显示；正式用时主窗口显示前（等 ready-to-show）、速记小窗、导图导出 PDF 的窗口也是隐藏的。scripts/test/renderer-backgrounding.test.ts 守着
app.commandLine.appendSwitch('disable-renderer-backgrounding')
// 不读、不存 AppKit 的窗口状态（窗口是自己建的，用不上）：上次退出被结束过，这次开起来就去问系统要「崩溃数据」，盘忙时一分钟不回话，退出跟着等
skipWindowRestore(systemPreferences)

let win: BrowserWindow | null = null
let vault: Vault | null = null
/** AI 改动写进库、一次提交（setupIpc 里接上；ai:change 和手机交给这台跑的整个库的命令都用它） */
let aiChange: (change: AiChange) => Promise<CommitInfo | AiCommitFailed | null> = async () => {
  throw new Error('还没准备好')
}
/** 技能（task-1n6dq）：打开库时查一遍全局文件夹里的链接 */
let skillsMain: ReturnType<typeof registerSkills> | null = null
let skillUse: ReturnType<typeof registerSkillUse> | null = null
/** 主窗口第一次该显示了（主题套上、画过一帧）：不急的开库杂事（查技能链接）等到这时再做，不和开软件抢 */
let markShown = () => {}
const firstShown = new Promise<void>((r) => (markShown = r))
const skillsOpened = () => void firstShown.then(() => skillsMain?.opened())
/** 设置 › 软件家族（main/family.ts）：换库时看新库里的联动开关 */
let family: ReturnType<typeof registerFamily> | null = null
/** 上次同步成功的时间 */
let lastSync: number | null = null
/** 最近一次同步没成功的原因（中文）；成功一次就清掉 */
let syncError: { at: number; text: string } | null = null
/** 软件正在同步（自动同步、点的、打开时先拉）：哪一步、推送传了多少；底栏写「正在同步」「正在推送 · 45%」（task-9qvqk） */
let syncing: GitState['syncing'] = null
function setSyncing(s: GitState['syncing']) {
  syncing = s
  if (win && !win.isDestroyed()) win.webContents.send('git:sync-state')
}
/** 联网那几步多久没进展算卡住（@cn/git 的 net-watch）：测试用 CN_NET_IDLE_MS、CN_NET_WAIT_MS 缩短，平时用 @cn/git 的默认（3 分钟、10 分钟） */
const netLimits = {
  ...(Number(process.env.CN_NET_IDLE_MS) ? { idleMs: Number(process.env.CN_NET_IDLE_MS) } : {}),
  ...(Number(process.env.CN_NET_WAIT_MS) ? { waitMs: Number(process.env.CN_NET_WAIT_MS) } : {}),
}
/** 最近一次自动提交没成功的原因（中文）；随便哪次提交成功就清掉（第 5 轮：以前只在主进程 console.error，底栏弹层只列文件、不说为什么） */
let autoCommitError: { at: number; text: string } | null = null

/** 自动提交间隔在设置里（默认每 10 分钟）；测试用 CN_MINUTE_MS 把「一分钟」缩短 */
const MINUTE_MS = Number(process.env.CN_MINUTE_MS) || 60_000
let autoTimer: NodeJS.Timeout | null = null

/** 按设置里的间隔重新排自动提交；0 = 不自动提交 */
function scheduleAutoCommit() {
  if (autoTimer) clearInterval(autoTimer)
  autoTimer = null
  const min = settings.app().autoCommitMinutes
  if (!vault || min === 0) return
  autoTimer = setInterval(
    () =>
      // AI 正在答、还没提交完这一轮：这一轮的改动归它自己那一次提交（bulk.ts），这一回自动提交跳过，下一回照常
      !aiTurnsBusy() &&
      void commitPending().catch((e) => {
        // 正在同步（rebase 那一会儿）：这一回跳过，下一回照常
        if (e instanceof git.GitBusyError && e.why === 'syncing') return
        console.error('自动提交失败', e)
        if (!(e instanceof git.GitError)) return
        autoCommitError = { at: Date.now(), text: commitErrorText(e.message) }
        win?.webContents.send('files:changed')
      }),
    min * MINUTE_MS,
  )
}

async function commitPending(opts: { all?: boolean } = {}): Promise<string | null> {
  if (!vault) return null
  // 正在导入旧笔记：写了一半的别提交走（导入写完自己提交一次），下一轮再看
  if (bulkBusy()) return null
  // 后台子 Agent 认领了的（它写的）留给它做完单独提交；用户的字照常提交、照常同步（task-wejy8）
  const all = await git.status(vault.root)
  const st = all.filter((c) => !agentHeldPath(c.path))
  if (!st.length) return null
  // 只有应用的状态文件（读到哪、书桌、左栏……）变了：不单为它们提交一次，跟着下一次提交、同步、退出时带上（task-urq7b，偏好「状态文件不算没提交的改动」）
  if (!opts.all && st.every((c) => isStateFile(c.path))) return null
  await warnLarge(vault.root, st)
  const hash = st.length === all.length ? await git.commitAll(vault.root, git.describeChanges(st)) : await git.commitPaths(vault.root, st.map((c) => c.path), git.describeChanges(st))
  autoCommitError = null
  win?.webContents.send('files:changed')
  syncSoon()
  return hash
}

/**
 * 提交以后 2 秒内同步一次（推上去），几次提交挨着只同步一次（task-urq7b 规则第七节「改完马上推」）。
 * 设置 › Git和同步「自动同步」选了「只在我点时」不推；没远程、正在导入不推；推失败照旧等下一次定时同步
 */
let soonTimer: NodeJS.Timeout | null = null
function syncSoon() {
  if (soonTimer) clearTimeout(soonTimer)
  // 正在退出：不再排（退出时已经停下正在跑的同步，2 秒后再起一次会和退出前的提交、推撞上：审查第 12 条）
  if (quitStarted) return
  soonTimer = setTimeout(() => {
    soonTimer = null
    const root = vault?.root
    if (!root || quitStarted || settings.app().sync.autoMinutes === 0 || bulkBusy()) return
    void (async () => {
      if (!(await git.hasRemote(root))) return
      const r = await runSync(root)
      if (r.kind === 'ok' && r.conflicts.length) notify(t('已同步 · 冲突 · {n}', { n: conflictUnits(r.conflicts) }))
      win?.webContents.send('files:changed')
    })().catch((e) => console.error('提交后同步没成功（等下一次定时同步）', e))
  }, Number(process.env.CN_SYNC_SOON_MS) || 2000)
}

// ---------- 设置 › Git和同步：自动同步、打开库时先拉、每天备份（2026-11-21 方向 A 第一批新加） ----------

/** 要提交的里有大于 20 MB 的文件：底栏说一句（远程是 GitHub 时大于 100 MB 说推送会被拒） */
async function warnLarge(root: string, st: git.FileStatus[]) {
  const github = /github\.com/i.test((await git.remote(root))?.url ?? '')
  // 里面有大 GIF（没点过「不用」）：那一句带「转换」「不用」（main/big-gif.ts），不然照旧进底栏
  await warnLargeFiles(root, st, github, async (text, files) => {
    if (!(await bigGifs?.pushWarn(root, files, text))) notify(text)
  })
}
/** 库里的大 GIF 提示转成视频（main/big-gif.ts，task-va5o6） */
let bigGifs: ReturnType<typeof registerBigGifs> | null = null

/** 主进程要在底栏说的话：界面还没听上时先排着，界面一听上就取走（app:notices） */
const pendingNotices: string[] = []
let noticeReady = false
function notify(text: string) {
  if (noticeReady && win && !win.isDestroyed()) win.webContents.send('app:notice', text)
  else pendingNotices.push(text)
}

/**
 * 这台 Mac 的编号（冲突记录 copyFrom.deviceId，审查第 8 条）：userData/device-id，第一次用时随机起 8 个字，不进库、不带电脑名和用户名。
 * 两台都叫 Mac 时，解决页凭它认哪边是这台
 */
let deviceIdKnown: string | null = null
function thisDeviceId(): string {
  if (deviceIdKnown) return deviceIdKnown
  const file = join(app.getPath('userData'), 'device-id')
  const had = existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  deviceIdKnown = /^[0-9a-z]{8}$/.test(had) ? had : inkId()
  if (deviceIdKnown !== had) atomicWriteSync(file, deviceIdKnown + '\n')
  setThisDevice(deviceIdKnown)
  return deviceIdKnown
}

/** 同步出的冲突有几个：一篇算一个（笔记和它的笔迹都冲突了也是 1 个，同底栏「N 个冲突」） */
const conflictUnits = (cs: { kind: string; path: string }[]) => new Set(cs.map((c) => (c.kind === 'ink' ? (noteOfInk(c.path) ?? c.path) : c.path))).size

/** 正在跑的同步、打开时先拉（退出软件时停下它：rebase 停在半路的留给下次打开时修回同步前，见 @cn/git 的 recover） */
const syncRuns = new Set<{ stop: AbortController; done: Promise<unknown> }>()
function tracked<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController()
  const done = fn(stop.signal)
  const me = { stop, done }
  syncRuns.add(me)
  void done.finally(() => syncRuns.delete(me)).catch(() => undefined)
  return done
}

/** 同步一次（底栏「同步」、设置里「现在同步」、自动同步都走这里）：记下上次同步的时间或没成的原因 */
async function runSync(root: string): Promise<git.SyncResult> {
  setSyncing({ step: 'pull' })
  try {
    // 同步会先提交没提交的：大文件先说一句（main/large-files.ts）
    await warnLarge(root, await git.status(root))
    // 推送进度只在这一次同步还没结束时记（结束后晚到的不算）
    let running = true
    const r = await tracked((signal) => git.sync(root, { device: DEVICE, deviceId: thisDeviceId(), signal, ...netLimits, onStep: (s) => running && setSyncing(s), keep: agentHeldPath })).finally(() => (running = false))
    if (r.kind === 'ok') {
      lastSync = Date.now()
      pluginSpecs()?.api.emit('sync.done', {})
      syncError = null
      // 拉下来了、出了冲突副本：搜索马上重扫，不等文件监听（search/index.ts 的 rescanSearch）
      if (r.pulled || r.conflicts.length) rescanSearch()
    }
    return r
  } catch (e) {
    // git 的英文原话换成一句中文，记下来（设置 › Git 和同步的状态行一直写着，直到下次同步成功）
    if (!(e instanceof git.GitError)) throw e
    console.error('同步失败', e.message)
    syncError = { at: Date.now(), text: syncErrorText(e.message) }
    throw new Error(syncError.text)
  } finally {
    setSyncing(null)
  }
}

let syncTimer: NodeJS.Timeout | null = null
/** 下次自动同步的时间（设置 › Git和同步、底栏「同步」旁写着） */
let nextSyncAt: number | null = null
/** 按设置里的间隔排下一次自动同步；只在我点时（0）不排 */
function scheduleAutoSync() {
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = null
  nextSyncAt = null
  const min = settings.app().sync.autoMinutes
  if (!vault || min === 0) return
  const root = vault.root
  nextSyncAt = Date.now() + min * MINUTE_MS
  // 底栏、设置里「下次 HH:MM」跟着换（同步失败后写的是这一次排的时间，不是刚过去的那个）
  if (win && !win.isDestroyed()) win.webContents.send('git:sync-state')
  syncTimer = setTimeout(() => {
    void (async () => {
      // 正在导入旧笔记：同步会先把没提交的都提交掉（写了一半的导入），这一轮跳过，下一轮再同步
      if (vault?.root !== root || bulkBusy() || !(await git.hasRemote(root))) return
      try {
        const r = await runSync(root)
        if (r.kind === 'ok' && r.conflicts.length) notify(t('已同步 · 冲突 · {n}', { n: conflictUnits(r.conflicts) }))
        else if (r.kind === 'ok' && r.pulled) notify(`自动同步：已拉取 ${r.pulled} 个提交${r.pushed ? '，已推送' : ''}`)
      } catch (e) {
        // 推送、拉取卡住了：原因后面写下次几点再试（底栏那一项、设置 › Git和同步也写着），不只说「正在同步」然后没下文
        const text = String((e as Error).message ?? e)
        const next = new Date(Date.now() + min * MINUTE_MS).toTimeString().slice(0, 5)
        notify(/^(推送|拉取)失败/.test(text) ? t('{text} · 下次 {time}', { text, time: next }) : `自动同步失败：${text}`)
      }
      win?.webContents.send('files:changed')
    })().finally(scheduleAutoSync)
  }, min * MINUTE_MS)
}

/** 打开库时先拉一次（设置 › Git和同步）：在后台拉，拉下来了底栏说一句；拉不成照样用，说为什么 */
async function pullOnOpen(root: string) {
  if (!settings.app().sync.pullOnOpen || !(await git.hasRemote(root))) return
  try {
    setSyncing({ step: 'pull' })
    const r = await tracked((signal) => git.pull(root, { device: DEVICE, deviceId: thisDeviceId(), signal, ...netLimits, keep: agentHeldPath })).finally(() => setSyncing(null))
    if (vault?.root !== root) return
    if (r.kind === 'ok' && (r.pulled || r.conflicts.length)) rescanSearch()
    if (r.kind === 'ok' && r.conflicts.length) notify(t('已同步 · 冲突 · {n}', { n: conflictUnits(r.conflicts) }))
    else if (r.kind === 'ok') notify(r.pulled ? `打开时先拉了一次：已拉取 ${r.pulled} 个提交` : '打开时先拉了一次：已是最新')
  } catch (e) {
    const text = e instanceof git.GitError ? syncErrorText(e.message) : String((e as Error).message ?? e)
    syncError = { at: Date.now(), text }
    notify(`打开时先拉没成功：${text}`)
  }
  win?.webContents.send('files:changed')
}

/**
 * 打开库时先看一眼同步有没有停在半路（上次退出、断电、被杀时正在 rebase；0.5.15 以前被 60 秒的上限杀掉的）：
 * 修回同步前（卡住期间的提交、改动都留下，没写出来、写了一半的文件换回完整的，修之前的样子记在 refs/canvas-notes/ 下），
 * 底栏说一句；返回修好没有（修好了接着同步一次）
 */
async function recoverOnOpen(root: string): Promise<boolean> {
  try {
    const r = await git.recover(root)
    if (!r) return false
    if (r.kind === 'busy') {
      notify(r.message)
      return false
    }
    console.log('同步停在半路，修回同步前', r)
    notify(
      r.copies.length
        ? t('上次同步中断，已恢复到同步前 · 补回 {n} 个文件 · 冲突副本 {m} 个', { n: r.restored.length, m: r.copies.length })
        : t('上次同步中断，已恢复到同步前 · 补回 {n} 个文件', { n: r.restored.length }),
    )
    return true
  } catch (e) {
    console.error('同步停在半路，没修好', e)
    const text = String((e as Error).message ?? e).replace(/^git \w+ 失败：/, '')
    syncError = { at: Date.now(), text: t('上次同步中断，恢复失败：{text}', { text }) }
    notify(syncError.text)
    return false
  }
}

/** 每天备份一份放哪：iCloud 云盘里的「Canvas Notes 备份」或选的文件夹；测试用 CN_ICLOUD_DRIVE，测试模式没给时放在自己的数据目录，绝不碰真的 iCloud */
function backupFile(): string | null {
  const s = settings.app().sync
  if (s.backup === 'off' || !vault) return null
  const drive = process.env.CN_ICLOUD_DRIVE || (E2E ? join(app.getPath('userData'), 'icloud-drive-test') : join(app.getPath('home'), 'Library/Mobile Documents/com~apple~CloudDocs'))
  const dir = s.backup === 'icloud' ? join(drive, 'Canvas Notes 备份') : s.backupDir
  return dir ? join(dir, `${vault.name}.bundle`) : null
}

function backupState(): BackupState {
  const b = vault ? settings.read().backups?.[vault.root] : undefined
  return { at: b?.at ?? null, file: b?.file ?? null, error: b?.error ?? null }
}

/** 备一份（整个库的历史打成一个 git bundle，换掉上一份）；记下时间或没备成的原因 */
async function backupNow(): Promise<BackupState> {
  const file = backupFile()
  if (!file || !vault) return backupState()
  const root = vault.root
  const put = (b: { at?: number; file?: string; error: string | null }) => {
    const all = settings.read().backups ?? {}
    settings.patch({ backups: { ...all, [root]: { ...all[root], ...b } } })
  }
  try {
    mkdirSync(dirname(file), { recursive: true })
    await git.bundle(root, file)
    put({ at: Date.now(), file, error: null })
  } catch (e) {
    const msg = String((e as Error).message ?? e)
    put({ error: /empty bundle/i.test(msg) ? '库里还没有提交，先写点东西' : /ENOENT|EACCES|EPERM|No such file/i.test(msg) ? `写不进「${dirname(file)}」` : msg.slice(0, 200) })
  }
  return backupState()
}

let backupTimer: NodeJS.Timeout | null = null
/** 每天一份：开着软件时每 30 分钟看一次，离上次备份满一天就备 */
function scheduleBackup() {
  if (backupTimer) clearInterval(backupTimer)
  backupTimer = null
  if (!backupFile()) return
  const check = () => {
    const at = backupState().at
    if (!at || Date.now() - at >= 1440 * MINUTE_MS) void backupNow()
  }
  backupTimer = setInterval(check, 30 * MINUTE_MS)
  setTimeout(check, MINUTE_MS)
}

/** 导入的 VS Code 主题（设置目录 themes/） */
const themes = new ThemeStore(join(app.getPath('userData'), 'themes'))
const userSkins = () => themes.list().map(themeInfo)
/** 出错日志（task-pyb39）：~/Library/Logs/Canvas Notes/main.log；测试和多开时放在设置目录的 logs/（CN_LOG_DIR 可指定）。先于设置建好：设置坏了也要记 */
const crashLog = new RollingLog(process.env.CN_LOG_DIR || (E2E || process.env.CN_USER_DATA ? join(app.getPath('userData'), 'logs') : join(app.getPath('home'), 'Library/Logs', BRAND.name)))
shareLog(crashLog)
// 先于下面所有 ipcMain.handle：系统错一律记进 main.log
logIpcErrors(crashLog)
const settings = new SettingsFile(join(app.getPath('userData'), 'settings.json'), userSkins)
// 辅助功能支持（设置 › 一般，task-b1xpz）：关掉时不建网页内容的无障碍树（要在 app ready 之前），打开时一直建；自动照 Chromium 自己的（读界面的应用来读才建）
// 只读设置文件里这一项，不走 settings.app()（那条会把导入的主题一个个读出来、整份设置补齐默认值，都在建窗口之前，拖慢开软件）
const a11y = settings.read().general?.a11y
if (a11y === 'off') app.commandLine.appendSwitch('disable-renderer-accessibility')
if (a11y === 'on') void app.whenReady().then(() => app.setAccessibilitySupportEnabled(true))
/** 现在窗口用的是哪套主题（速记小窗、窗口底色跟着它） */
const currentSkin = () => activeSkin(settings.app().appearance, nativeTheme.shouldUseDarkColors)
const winColor = () => skinOf(currentSkin(), userSkins()).win
/** 速记小卡用的主题：导入的那几套连样式一起带过去 */
function quickSkin() {
  const id = currentSkin()
  const t = themes.list().find((x) => x.id === id)
  return { info: skinOf(id, userSkins()), css: t ? themeCss(t) : undefined }
}

function vaultFromArgs(): string | null {
  const arg = process.argv.find((a) => a.startsWith('--vault='))
  return arg ? arg.slice('--vault='.length) : (process.env.CN_VAULT ?? null)
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

async function openVault(dir: string): Promise<VaultInfo> {
  const root = resolve(dir)
  const fresh = !(await git.isRepo(root))
  // 建不了仓库（没装命令行工具、文件夹不让写）：出错页里说一句怎么办，不再只有 git 的英文原话
  if (fresh)
    await git.init(root).catch((e: unknown) => {
      if (e instanceof git.GitError || (e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(initErrorText(String((e as Error).message)))
      throw e
    })
  // 这台 Mac 上 git 没有署名（全局、库里都没设）：给这个库设一个，不然所有提交都报「作者身份未知」
  const id = await git.ensureIdentity(root, await macIdentity())
  if (id) console.log('git 没有署名，给库设了', id)
  // 换库前把旧库没提交的改动提交掉，和退出前一样
  if (vault && vault.root !== root) await commitPending({ all: true }).catch((e) => console.error('换库前提交失败', e))
  // 同步上次停在半路：先修回同步前，再整理、扫库（不然整理挪文件夹、提交撞上半截的工作区）
  const recovered = await recoverOnOpen(root)
  // 以前同步出的状态文件副本（「读到哪（iPhone 上的一版）.json」）合回主文件、副本挪进回收处（task-urq7b 规则第十一节）
  await mergeOldStateCopies(root).then(
    (m) => m.length && console.log('状态文件的副本合回去了', m),
    (e) => console.error('状态文件的副本没合成', e),
  )
  vault?.close()
  vault = new Vault(root)
  skillsOpened()
  // 上次崩溃、断电留下的临时文件（没换上去的那次保存）挪进 .canvas-notes/回收/、记一行（task-8dula）；不挡着打开
  const swept = sweepTemps(root).then(
    (m) => void (m.length && console.log(`挪走 ${m.length} 个崩溃留下的临时文件，见 ${RECYCLE_DIR}/记录.txt`)),
    (e) => console.error('收拾崩溃留下的临时文件没成功', e),
  )
  // 0.5.16 及以前留的同步备份记号 refs/canvas-notes/stuck-*：打包进回收处、核对过再清（task-urq7b）。后台做，不挡着打开（等上面挪临时文件的做完，
  // 两边都往 回收/记录.txt 记）；失败一个不清、软件日志里记一句，下次打开再来
  void swept.then(() => git.packOldBackups(root)).then(
    (p) => p && logLine('git', `旧版同步备份记号 ${p.refs} 个打包进 ${[p.bundle, p.list].filter(Boolean).join('、')}，清掉 ${p.deleted} 个${p.kept.length ? `；${p.kept.length} 个被别的进程动过没清：${p.kept.join(' ')}` : ''}`),
    (e) => logLine('git', `旧版同步备份记号没打包成，一个没清，下次打开再试：${String((e as Error).message ?? e)}`),
  )
  // 库语言：新建的库照现在的界面语言（英文库的分类文件夹用英文名），已有的照库里记的
  await settleVaultLang(root, fresh)
  // 老库：「素材/」改名「剪藏/」、「素材/微信读书/」挪到「阅读/」，一次提交（新库、整理过的什么都不做）
  let organizeError: string | undefined
  const organized = await organizeCategories(vault, (from, to) => fileMoved(root, from, to)).catch((e: Error) => {
    // 库照样打开：没挪完的留在原处，界面底部说一句为什么
    console.error('整理顶级分类没成功', e)
    organizeError = String(e.message ?? e)
    return null
  })
  // 老库整理一次「一个 PDF 一篇笔记」（2026-11-20）：没改过的「我的疑惑.md」删掉、改过的改名留下，同一份 PDF 的两篇笔记合成一篇；一次提交，能撤回
  let tidyError: string | undefined
  const tidied: Tidied | null = await tidyNotes(vault).catch((e: Error) => {
    console.error('整理「我的疑惑」和笔记没成功', e)
    tidyError = String(e.message ?? e)
    return null
  })
  scheduleAutoCommit()
  scheduleAutoSync()
  scheduleBackup()
  // 修回同步前以后照常同步一次（远程那边的、本机这一串都合上）
  if (recovered)
    void (async () => {
      if (!(await git.hasRemote(root))) return
      await runSync(root)
      win?.webContents.send('files:changed')
    })().catch((e) => notify(t('同步失败：{text}', { text: String((e as Error).message ?? e) })))
  else void pullOnOpen(root)
  // 全能模式下 AI 这一轮结束时分清库里多出来的改动谁改的：软件自己写的不算，在外面改的（AI 自己的工具）算
  // 自动化（task-i921u）：编辑器存的、外面改的、新文件都让它扫一遍（新加一条、某一列改了）
  vault.onOwnWrite = (rel, text) => {
    agentOwnWrite(rel, text)
    automation?.changed()
    pluginSpecs()?.api.emit('note.saved', { path: rel })
  }
  vault.onMoved = followMoves(vault, () => win?.webContents.send('files:changed'))
  // 外面一下子来了很多文件（访达里拷进来、同步拉下来几千个）：一阵并成一次「文件变了」，界面不用一个文件重算一遍整个库
  const filesChangedSoon = burst(() => {
    win?.webContents.send('files:changed')
    automation?.changed()
  })
  vault.watch(
    (path, text) => {
      agentExternal(path, text)
      win?.webContents.send('note:changed', path, text)
      automation?.changed()
      pluginSpecs()?.api.emit('note.saved', { path })
    },
    filesChangedSoon,
    (from, to) => {
      win?.webContents.send('note:renamed', from, to)
      pluginSpecs()?.api.emit('note.renamed', { from, to })
    },
  )
  // 开过的库记下来（对外接口的 list_vaults；新的在前，最多 20 个）
  settings.patch({ lastVault: root, knownVaults: [root, ...(settings.read().knownVaults ?? []).filter((p) => p !== root)].slice(0, 20) })
  family?.watch(root)
  watchPersonal()
  searchVault(root)
  void automation?.open().catch((e) => console.error('自动化没开起来', e))
  pluginSpecs()?.api.emit('vault.opened', {})
  return { path: root, name: vault.name, ...(organized ? { organized: organized.moves } : {}), ...(organizeError ? { organizeError } : {}), ...(tidied ? { tidied } : {}), ...(tidyError ? { tidyError } : {}) }
}

/** 本周一 0 点 */
function startOfWeek(d: Date): Date {
  const day = (d.getDay() + 6) % 7
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day)
}

function needVault(): Vault {
  if (!vault) throw new Error('未打开库')
  return vault
}

/** PDF、HTML、图片移到废纸篓、当场一次删除提交（文件树删文件、丢掉梦游的可视化共用）；测试把废纸篓换成临时文件夹，不往用户真的废纸篓里放 */
function trashVaultFiles(paths: unknown) {
  if (Array.isArray(paths)) for (const p of paths) if (typeof p === 'string') agentOwnWrite(p)
  const testTrashDir = process.env.CN_TRASH_DIR
  return trashFiles(needVault(), paths, testTrashDir ? testTrash(testTrashDir) : (abs) => shell.trashItem(abs))
}

function registerIpc() {
  ipcMain.handle('vault:get', async () => {
    if (vault) return { path: vault.root, name: vault.name }
    const dir = vaultFromArgs() ?? settings.read().lastVault
    if (dir && isDir(dir)) return openVault(dir)
    return null
  })
  ipcMain.handle('vault:tidy:undo', async (_e, t: unknown) => {
    const o = t as Partial<Tidied> | null
    if (!o || typeof o.commit !== 'string' || !Array.isArray(o.paths) || !o.paths.every((p) => typeof p === 'string') || typeof o.back !== 'string') throw new Error('撤销的参数不对')
    const back = await undoTidy(needVault(), { commit: o.commit, paths: o.paths, back: o.back })
    win?.webContents.send('files:changed')
    return back
  })
  ipcMain.handle('vault:choose', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: '打开库',
      buttonLabel: '打开',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (r.canceled || !r.filePaths[0]) return null
    return openVault(r.filePaths[0])
  })
  ipcMain.handle('settings:get', () => settings.app())
  ipcMain.handle('settings:set', (_e, patch: Parameters<SettingsFile['setApp']>[0]) => {
    if (!patch || typeof patch !== 'object') throw new Error('设置参数不对')
    const before = settings.app()
    const next = settings.setApp(patch)
    if (next.autoCommitMinutes !== before.autoCommitMinutes) scheduleAutoCommit()
    if (next.sync.autoMinutes !== before.sync.autoMinutes) scheduleAutoSync()
    if (next.sync.backup !== before.sync.backup || next.sync.backupDir !== before.sync.backupDir) scheduleBackup()
    if (next.general.tray !== before.general.tray || next.general.quickKey !== before.general.quickKey) quick.apply()
    if (next.editor.semantic !== before.editor.semantic) reopenSearch()
    win?.setBackgroundColor(winColor())
    return next
  })
  ipcMain.handle('settings:pickWinBg', async (): Promise<AppSettings | null> => {
    const r = await dialog.showOpenDialog(win!, {
      title: '选一张窗口背景',
      buttonLabel: '用这张',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'] }],
    })
    if (r.canceled || !r.filePaths[0]) return null
    // 拷进软件设置目录，原图挪走、删掉也不影响
    const dir = join(app.getPath('userData'), 'backgrounds')
    mkdirSync(dir, { recursive: true })
    const name = `bg-${Date.now()}${extname(r.filePaths[0]).toLowerCase()}`
    atomicCopySync(r.filePaths[0], join(dir, name))
    return settings.setApp({ appearance: { winBg: 'custom', winBgFile: name } })
  })
  ipcMain.handle('themes:list', (): ThemeFile[] => themes.list())
  ipcMain.handle('themes:import', async (): Promise<{ added: ThemeFile[]; settings: AppSettings } | null> => {
    const r = await dialog.showOpenDialog(win!, {
      title: '导入 VS Code 主题',
      buttonLabel: '导入',
      properties: ['openFile'],
      filters: [{ name: 'VS Code 主题', extensions: ['json', 'vsix'] }],
    })
    if (r.canceled || !r.filePaths[0]) return null
    const added = themes.import(r.filePaths[0])
    // 导进来就用上：跟系统时按浅深换白天或夜里那套
    const a = settings.app().appearance
    const first = themeInfo(added[0]!)
    const appearance = !a.followSystem ? { skin: first.id } : first.tone === 'light' ? { day: first.id } : { night: first.id }
    const next = settings.setApp({ appearance })
    win?.setBackgroundColor(winColor())
    return { added, settings: next }
  })
  ipcMain.handle('themes:remove', (_e, id: unknown): AppSettings => {
    if (typeof id !== 'string') throw new Error('主题 id 不对')
    themes.remove(id)
    win?.setBackgroundColor(winColor())
    return settings.app()
  })
  ipcMain.handle('git:remote', async () => (vault ? git.remote(vault.root) : null))
  ipcMain.handle('git:setRemote', async (_e, url: unknown) => {
    if (typeof url !== 'string') throw new Error('远程地址不对')
    await git.setRemote(needVault().root, url)
    return git.remote(needVault().root)
  })
  // 列整个库、底栏 git 状态这类整库的活：同时只算一份，后来问的等下一份（shared-run.ts）
  const listNotes = sharedRun(() => needVault().list())
  ipcMain.handle('notes:list', () => listNotes())
  ipcMain.handle('note:read', (_e, path: string) => needVault().read(path))
  // 那篇每一行是哪次提交写的（右栏「笔记」里别处写的那几条的时间，task-6cxtc）
  ipcMain.handle('git:line-times', (_e, path: string) => {
    const v = needVault()
    return git.lineTimes(v.root, v.rel(v.abs(path)))
  })
  ipcMain.handle('note:write', (_e, path: string, text: string, base: string) => {
    if (typeof text !== 'string' || typeof base !== 'string') throw new Error('写入参数不对')
    const v = needVault()
    // 同步正在换工作区：等换完再写（盘上换成远程那一版后「先比后写」对不上，交给编辑器合，不被 git 盖掉：审查第 7 条）
    return git.whileApplying(v.root).then(() => v.write(path, text, base))
  })
  ipcMain.handle('note:rescue', (_e, path: string, text: string) => {
    if (typeof path !== 'string' || typeof text !== 'string') throw new Error('写入参数不对')
    return needVault().rescue(path, text)
  })
  // 库里哪都写不进去（盘满了、没有写权限）：字备份进软件自己的设置目录，同一篇一直写同一个备份
  ipcMain.handle('note:stash', (_e, path: unknown, text: unknown, into: unknown) => {
    if (typeof path !== 'string' || typeof text !== 'string') throw new Error('写入参数不对')
    const dir = stashDir()
    const name = typeof into === 'string' && dirname(into) === dir ? into : join(dir, `${path.replace(/\.md$/i, '').replace(/\//g, '／')} ${stashStamp(new Date())}.md`)
    mkdirSync(dir, { recursive: true })
    atomicWriteSync(name, text)
    return name
  })
  ipcMain.handle('note:revealStash', (_e, file: unknown) => {
    // ui-text-keep：文件夹名，旧库里已有这个名字的文件夹
    if (typeof file !== 'string' || dirname(file) !== stashDir()) throw new Error('不是没存上的字的备份')
    shell.showItemInFolder(file)
  })
  ipcMain.handle('note:conflictCopy', (_e, path: string, text: string) => {
    if (typeof text !== 'string') throw new Error('写入参数不对')
    return needVault().saveConflictCopy(path, text)
  })
  ipcMain.handle('note:create', (_e, folder: string, name: string, text: string) => {
    if (typeof folder !== 'string' || typeof name !== 'string' || typeof text !== 'string') throw new Error('新建参数不对')
    return needVault().create(folder, name, text)
  })
  ipcMain.handle('note:rename', async (_e, path: string, newName: string, free?: unknown) => {
    if (typeof newName !== 'string') throw new Error('重命名参数无效')
    const v = needVault()
    const to = await v.rename(path, newName, free === true)
    await repin(v, path, to)
    moveChatPlace(v.root, path, to)
    return to
  })
  ipcMain.handle('board:create', (_e, folder: string, name: string, parent?: unknown) => {
    if (typeof folder !== 'string' || typeof name !== 'string' || (parent !== undefined && typeof parent !== 'string')) throw new Error('新建参数不对')
    return needVault().createBoard(folder, name, parent)
  })
  ipcMain.handle('note:trash', async (_e, path: string) => {
    const v = needVault()
    const p = v.abs(path)
    agentOwnWrite(path)
    // 测试把「废纸篓」换成临时文件夹，不往用户真的废纸篓里放东西
    const testTrash = process.env.CN_TRASH_DIR
    if (testTrash) renameSync(p, join(testTrash, `${Date.now()}-${p.split('/').pop()}`))
    else await shell.trashItem(p)
    await repin(v, path, null)
  })
  // 文件树里删 PDF、HTML、图片（不是笔记）：进废纸篓，当场单独一次提交（历史里能撤回），不留给下一次别的提交顺带进去
  ipcMain.handle('files:trash', async (_e, paths: unknown) => void (await trashVaultFiles(paths)))
  ipcMain.handle('inbox:capture', (_e, text: string) => {
    if (typeof text !== 'string') throw new Error('速记参数不对')
    return needVault().capture(text)
  })
  // 网页右键链接「剪进收件箱」：那个链接进收件箱一张
  ipcMain.handle('web:clip', async (_e, c: { text: unknown; url: unknown; title: unknown }) => {
    if (typeof c?.text !== 'string' || typeof c.url !== 'string' || typeof c.title !== 'string') throw new Error('剪藏参数不对')
    if (!/^https?:\/\//.test(c.url)) throw new Error('只剪 http(s) 网页')
    const v = needVault()
    const path = await v.clip(c.text.slice(0, 20000), c.url, c.title.slice(0, 300), new Date())
    await logActivity(v.root, { t: Date.now(), kind: 'clip', path })
    return path
  })
  // 网页上剪成卡片的那几张（source 是这一页）：网页上也打 💬（剪藏去处 2026-11-25）
  ipcMain.handle('web:cards', (_e, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return []
    return vault ? vault.cardsOf(url) : []
  })
  ipcMain.handle('chrome:profiles', () => listChromeProfiles(chromeRoot()))
  // 导进来的会话 cookie 也留住、导完马上写盘（@cn/web-session，ui-b A11：以前重开软件、强杀以后又得再导一次）
  ipcMain.handle('chrome:import', (_e, profileId: string) => {
    if (typeof profileId !== 'string') throw new Error('参数不对')
    const test = process.env.CN_TEST_KEYCHAIN_PASSWORD
    return importChromeLogin(session.fromPartition(WEB_PARTITION), profileId, { root: chromeRoot(), ...(test ? { password: async () => test } : {}) })
  })
  const asking = new Map<number, AbortController>()
  ipcMain.handle('ai:ask', async (_e, id: number, system: string, prompt: string, opts?: AiAskOpts) => {
    if (typeof system !== 'string' || typeof prompt !== 'string') throw new Error('AI 参数不对')
    const ac = new AbortController()
    asking.set(id, ac)
    try {
      // / 命令跟着输入框底行选的那一家、模型、想多久（task-0fhyo）；带库里的图（截图转成文字）
      const pick = opts?.pick ? ownPick(opts.pick) : undefined
      const images = opts?.images ? await vaultImages(needVault(), opts.images) : undefined
      // 边生成边给界面（和 AI 浮窗的一轮对话用同一个事件）
      // 自定义指令（设置 › 个性化「用于」勾着 / 命令、选中工具栏时）接在系统提示后面
      const sys = withCustom(system, opts?.feature === 'selbar' ? 'selbar' : 'cmd')
      return await ask(sys, prompt, ac.signal, (delta) => win?.webContents.send('ai:event', id, { type: 'text', delta }), 'chat', { ...(pick ? { pick } : {}), ...(images ? { images } : {}) })
    } catch (e) {
      // 点了「停下」：界面收到的是「停下了」（同 AI 对话一轮停下），不是「AbortError: 停下了」被当成「没答出来」（r172）
      if (ac.signal.aborted) throw new Error('停下了')
      throw e
    } finally {
      asking.delete(id)
    }
  })
  ipcMain.handle('ai:stop', (_e, id: number) => asking.get(id)?.abort())
  ipcMain.handle('ai:change', (_e, change: AiChange) => aiChange(change))
  /** AI 改动写进库、一次提交（右栏 AI 的 / 命令，手机交给这台跑的整个库的命令也用它，mobile-ai/lib.ts） */
  aiChange = async (change: AiChange) => {
    const v = needVault()
    const writes = Array.isArray(change?.writes) ? change.writes : []
    const moves = Array.isArray(change?.moves) ? change.moves : []
    if (typeof change?.message !== 'string') throw new Error('AI 改动参数不对')
    const touched = [...writes.map((w) => w.path), ...moves.map((m) => m.from)]
    // 挪动和文件树、AI 对话的 note_move 同一套（folder-ops 的 planMoves / moveManyNow，task-6uzxt）：挂着的数据库记录文件夹、附件、
    // 别处指向它们的链接、置顶跟着改，和这次改动同一次提交。先照现在的样子打算一次，好知道要先提交哪些用户没提交的字
    const toMove = moves.map((m) => ({ path: m.from, folder: m.toFolder }))
    const before = toMove.length ? await planMoves(v, toMove) : null
    // 这几个文件里用户没提交的字先单独提交，AI 的提交里只有 AI 的改动，撤回才不会带走用户的字
    const pending = (await git.status(v.root)).filter((s) => touched.includes(s.path) || !!before?.touches(s.path))
    // 先提交用户的字没成（锁文件、没署名）：照样替 AI 写进文件，AI 这次也不提交（不然用户的字混进 AI 的提交），照实说提交没成功
    let preFailed: string | null = null
    if (pending.length) {
      try {
        await git.commitPaths(v.root, pending.map((s) => s.path), git.describeChanges(pending))
      } catch (e) {
        if (!(e instanceof git.GitError)) throw e
        preFailed = e.message
      }
    }
    const paths: string[] = []
    for (const w of writes) {
      if (typeof w.path !== 'string' || typeof w.text !== 'string') throw new Error('AI 改动参数不对')
      if (w.create) paths.push(await v.create(w.path.includes('/') ? w.path.slice(0, w.path.lastIndexOf('/')) : '', titleOf(w.path), w.text))
      else {
        const cur = await v.read(w.path)
        const r = await v.write(w.path, w.text, cur.text)
        if (!r.ok) throw new Error('文件刚被改过，AI 这次没改，再试一次')
        paths.push(w.path)
        // 这次写入是替 AI 写的，打开着这篇的编辑器要收到，按外部改动合并；先说是 AI 写的（新的字一点点长出来，task-6kun1）
        win?.webContents.send('ai:act', { turn: 0, kind: 'wrote', path: w.path })
        win?.webContents.send('note:changed', w.path, w.text)
      }
    }
    const follow = win ? followOpen(win.webContents) : undefined
    if (toMove.length) {
      // 写完再打算一次：AI 刚写进去的字里提到它们的也算进来
      const plan = await planMoves(v, toMove)
      // 开着的那篇马上跟到新路径（跟着挪的记录文件夹会改它的数据库块，新内容要认得出是它）；读 PDF 的进度、AI 对话也跟过去
      const r = await moveManyNow(v, plan, (from, to) => (fileMoved(v.root, from, to), follow?.(from, to)))
      for (const s of await git.status(v.root)) if (r.touched(s.path)) paths.push(s.path)
    }
    const message = change.noAi === true ? change.message : `AI：${change.message}`
    if (preFailed) {
      win?.webContents.send('files:changed')
      return { failed: commitErrorText(preFailed), paths, message } satisfies AiCommitFailed
    }
    let hash: string | null
    try {
      hash = await git.commitPaths(v.root, paths, message)
    } catch (e) {
      // 改动已经写进文件、只是没提交上（没署名、锁一直不放）：照实说，界面不当成 AI 没答出来；
      // 带上改了哪几个文件、提交说明，「再提交一次」只提交这几个（第 5 轮：以前是「现在提交」整个库，提交说明成了「更新 2 个文件」、也没了撤回）
      if (!(e instanceof git.GitError)) throw e
      console.error('AI 改完提交失败', e.message)
      win?.webContents.send('files:changed')
      return { failed: commitErrorText(e.message), paths, message } satisfies AiCommitFailed
    }
    win?.webContents.send('files:changed')
    if (!hash) return null
    // 照提交号取（不是取最新的一次）：同一会儿视频条存字幕全文、自动提交也在提交，取最新的会把别人的那次当成 AI 这次
    return (await git.log(v.root, 1, hash))[0] ?? null
  }
  ipcMain.handle('ai:commit', async (_e, paths: string[], message: string) => {
    const v = needVault()
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string') || typeof message !== 'string' || !message.trim()) throw new Error('AI 提交参数不对')
    let hash: string | null
    try {
      hash = await git.commitPaths(v.root, paths, message)
    } catch (e) {
      if (!(e instanceof git.GitError)) throw e
      throw new Error(commitErrorText(e.message))
    }
    win?.webContents.send('files:changed')
    if (hash) syncSoon()
    if (hash) return (await git.log(v.root, 1, hash))[0] ?? null
    // 没有要提交的：自动提交（或「现在提交」）已经把这几个文件收进去了。告诉界面是哪一次，撤回时只撤这几个文件
    // （第 6 轮：以前只说「没有要提交的改动了」，没有撤回）
    const at = await git.lastCommitOf(v.root, paths)
    const taken = at ? (await git.log(v.root, 1, at))[0] : undefined
    return taken ? { taken: { ...taken, files: taken.files.filter((f) => paths.includes(f.path)) } } : null
  })
  ipcMain.handle('ai:revert', async (_e, hash: string, only?: { paths: string[]; message: string }) => {
    const v = needVault()
    if (only && (!Array.isArray(only.paths) || only.paths.some((p) => typeof p !== 'string') || typeof only.message !== 'string')) throw new Error('撤销参数不对')
    // AI 挪过的 PDF、笔记要挪回原处（task-6uzxt）：读到哪.json、读 PDF 记在本机的进度和会话、这里的 AI 对话先跟回去（同挪的时候），
    // 赶在文件挪回去、界面跟回原处之前：开着的 PDF 跟回原处时读的就是换回来的读到哪，不从第 1 页开始再写回去。撤不成再换回来
    const moved = [...(await git.renamesIn(v.root, hash))].filter(([, to]) => !only || only.paths.includes(to))
    const follow = async (pairs: [string, string][]) => {
      if (!pairs.length) return
      for (const [from, to] of pairs) fileMoved(v.root, from, to)
      const map = new Map(pairs)
      await moveReadAt(v, (p) => map.get(p) ?? null)
    }
    await follow(moved.map(([from, to]) => [to, from]))
    // 自动提交收进去的：只撤回 AI 改的那几个文件，同一次里别处的字不动
    let head: string
    try {
      head = only ? await git.revertPaths(v.root, hash, only.paths, `撤销${only.message}`) : await git.revert(v.root, hash)
    } catch (e) {
      await follow(moved)
      throw e
    }
    // 开着的编辑器马上换成撤回后的字（不等监听）：紧接着跑的 / 命令读的就是撤回后的（task-x532g）
    await recheckCommit(v, head)
    // AI 在网页里剪的段落：剪进去的那篇撤回后不在了，网页里那一段的「✂ 剪成卡片」标记跟着去掉（DESIGN.v3 2.3）
    const gone = markedClips().filter((p) => !existsSync(v.abs(p)))
    if (gone.length) await unmarkClips(gone)
    return (await git.log(v.root, 1))[0] ?? null
  })
  ipcMain.handle('git:state', () => gitState())
  const gitState = sharedRun(async (): Promise<GitState> => {
    const v = needVault()
    if (!(await git.isRepo(v.root))) return { isRepo: false, branch: null, busy: null, changes: [], conflicts: [], weekCommits: 0, hasRemote: false, lastSync: null, syncError: null, autoCommitMinutes: 0, autoCommitError: null, nextSync: null, syncing: null }
    // 同步途中（pull --rebase，HEAD 临时分离）也照常回状态，不抛「HEAD is not a symbolic ref」
    const [{ branch, busy }, changes, weekCommits, hasRemote, conflicts] = await Promise.all([
      git.headState(v.root),
      git.status(v.root),
      git.countCommitsSince(v.root, startOfWeek(new Date())),
      git.hasRemote(v.root),
      listConflicts(v.root),
    ])
    // 没有要提交的了（别处提交上了）：自动提交的那次失败不再挂着
    if (!changes.length) autoCommitError = null
    return { isRepo: true, branch, busy, changes: changes.map((c) => ({ ...c, internal: git.isInternalPath(c.path), ...(isStateFile(c.path) ? { state: true } : {}) })), conflicts, weekCommits, hasRemote, lastSync, syncError, autoCommitMinutes: settings.app().autoCommitMinutes, autoCommitError, nextSync: hasRemote ? nextSyncAt : null, syncing }
  })
  ipcMain.handle('git:commit', async () => {
    const v = needVault()
    const busy = bulkBusy()
    if (busy) throw new Error(`正在${busy}，导完会自己提交一次，到时再点`)
    const st = await git.status(v.root)
    if (!st.length) return null
    await warnLarge(v.root, st)
    let hash: string | null
    try {
      hash = await git.commitAll(v.root, git.describeChanges(st))
    } catch (e) {
      // git 的原话（可能带完整路径、英文命令）换成一句中文原因
      if (!(e instanceof git.GitError)) throw e
      console.error('现在提交失败', e.message)
      throw new Error(commitErrorText(e.message))
    }
    autoCommitError = null
    if (!hash) return null
    syncSoon()
    return (await git.log(v.root, 1))[0] ?? null
  })
  // 同步冲突（task-urq7b）：解决页要的两版、完成合并
  ipcMain.handle('sync:conflict-detail', (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('冲突编号不对')
    return conflictDetail(needVault().root, id)
  })
  ipcMain.handle('sync:conflict-resolve', async (_e, id: unknown, how: unknown) => {
    const h = how as { kind?: unknown; text?: unknown; pick?: unknown }
    if (typeof id !== 'string' || !h || typeof (h as { stamp?: unknown }).stamp !== 'string' || !((h.kind === 'md' && typeof h.text === 'string') || (h.kind === 'pick' && ['mine', 'theirs', 'both'].includes(h.pick as string)))) throw new Error('完成合并的参数不对')
    const v = needVault()
    const trashDir = process.env.CN_TRASH_DIR
    const r = await resolveConflict(v.root, id, how as Parameters<typeof resolveConflict>[2], { trash: trashDir ? testTrash(trashDir) : (abs) => shell.trashItem(abs), ownWrite: (p) => agentOwnWrite(p) })
    if ('changed' in r) return r
    // 开着的那篇马上换上合好的字（同 AI 列、待办写回，不等文件监听）
    if (r.wrote) win?.webContents.send('note:changed', r.wrote.path, r.wrote.text)
    win?.webContents.send('files:changed')
    rescanSearch()
    syncSoon()
    return { hash: r.hash }
  })
  ipcMain.handle('git:identity', () => git.identity(needVault().root))
  ipcMain.handle('git:setIdentity', async (_e, name: unknown, email: unknown) => {
    const v = needVault()
    if (typeof name !== 'string' || typeof email !== 'string') throw new Error('署名参数不对')
    await git.setIdentity(v.root, name, email)
    return git.identity(v.root)
  })
  ipcMain.handle('git:sync', () => {
    const busy = bulkBusy()
    if (busy) throw new Error(`正在${busy}，导完再同步`)
    return runSync(needVault().root)
  })
  // 不进Git的文件（设置 › Git和同步）：库里的 .gitignore；改了写进去、单独提交一次（删光了就把文件删掉）
  ipcMain.handle('git:ignore', () => (existsSync(join(needVault().root, '.gitignore')) ? readFileSync(join(needVault().root, '.gitignore'), 'utf8') : ''))
  ipcMain.handle('git:set-ignore', async (_e, text: unknown) => {
    if (typeof text !== 'string' || text.length > 100_000) throw new Error('.gitignore 的内容不对')
    const v = needVault()
    const file = join(v.root, '.gitignore')
    if (text.trim()) atomicWriteSync(file, text.endsWith('\n') ? text : text + '\n')
    else if (existsSync(file)) rmSync(file)
    await git.commitPaths(v.root, ['.gitignore'], '改了忽略的文件')
    win?.webContents.send('files:changed')
  })
  ipcMain.handle('git:backup-state', () => backupState())
  ipcMain.handle('git:backup-now', () => backupNow())
  ipcMain.handle('git:pick-backup-dir', async () => {
    const r = await dialog.showOpenDialog(win!, { title: '每日备份到哪个文件夹', buttonLabel: '备份到这里', properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    settings.setApp({ sync: { backup: 'folder', backupDir: r.filePaths[0] } })
    scheduleBackup()
    return r.filePaths[0]
  })
  // 设置 › 高级：软件设置目录
  ipcMain.handle('app:data-dir', () => app.getPath('userData'))
  ipcMain.handle('app:reveal-data-dir', () => shell.openPath(app.getPath('userData')))
  // 主进程要在底栏说的话（自动同步、打开时先拉）：界面听上以后取走排着的
  ipcMain.handle('app:notices', () => {
    noticeReady = true
    return pendingNotices.splice(0)
  })
  ipcMain.handle('search', (_e, q: string) => (typeof q === 'string' ? needVault().search(q) : []))
  ipcMain.handle('pins:get', () => readPins(needVault()))
  ipcMain.handle('activity:log', (_e, kind: string, path: string) => {
    if (kind !== 'clip' || typeof path !== 'string') throw new Error('参数不对')
    return logActivity(needVault().root, { t: Date.now(), kind: 'clip', path })
  })
  ipcMain.handle('activity:get', () => activity())
  const activity = sharedRun(async (): Promise<Activity> => {
    const v = needVault()
    const now = new Date()
    const weekStart = startOfWeek(now).getTime()
    const lastWeek = weekStart - 7 * 86400_000
    const since = new Date(weekStart - 52 * 7 * 86400_000)
    const [entries, commits] = await Promise.all([readActivity(v.root), git.commitsSince(v.root, since)])
    const days: Record<string, number> = {}
    for (const e of entries) days[dayKey(e.t)] = (days[dayKey(e.t)] ?? 0) + 1
    for (const c of commits) days[dayKey(c.t)] = (days[dayKey(c.t)] ?? 0) + 1
    return {
      days,
      clipsThisWeek: entries.filter((e) => e.t >= weekStart).length,
      clipsLastWeek: entries.filter((e) => e.t >= lastWeek && e.t < weekStart).length,
      workEditsThisWeek: commits.filter((c) => c.t >= weekStart && c.files.some((f) => kindOf(f).kind === 'work')).length,
      lastSync,
    }
  })
  // ⌘K「找重复」：边算边把进度（已比几篇、新找到的几对）发给界面；「停下」结束那个进程
  let dupRun: { stop(): void } | null = null
  ipcMain.handle('notes:duplicates', async (e) => {
    const v = needVault()
    const docs = await readAll(v.root, (await v.list()).map((n) => n.path))
    dupRun?.stop()
    const run = duplicatesWithProgress(docs, (p) => !e.sender.isDestroyed() && e.sender.send('notes:dups-progress', p))
    dupRun = run
    try {
      return await run.done
    } finally {
      if (dupRun === run) dupRun = null
    }
  })
  ipcMain.handle('notes:duplicates-stop', () => {
    dupRun?.stop()
    dupRun = null
  })
  setupCtxMenu(needVault, () => win?.webContents.send('files:changed'), fileMoved)
  registerAttachments(needVault, () => win, app.getPath('userData'))
  // 删笔记（连图）是软件自己删的：正在答的全能模式那一轮不把它算成 AI 删的
  registerNoteAttach(needVault, app.getPath('userData'), () => win?.webContents.send('files:changed'), agentOwnWrite)
  registerOrphans(needVault, () => win?.webContents.send('files:changed'), agentOwnWrite)
  registerAttachClean(needVault, () => win?.webContents.send('files:changed'), agentOwnWrite)
  bigGifs = registerBigGifs({ vault: needVault, win: () => win, changed: () => win?.webContents.send('files:changed'), trashed: agentOwnWrite })
  onImageSaved((root, rel, bytes) => void bigGifs?.added(root, rel, bytes))
  setupPasted(app.getPath('userData'))
  registerSlides(needVault, app.getPath('userData'), () => win?.webContents.send('files:changed'))
  registerHome(needVault, () => win)
  registerFolderHome(needVault, () => win, fileMoved)
  registerCommands(needVault, buildMenu)
  registerAiCmds({ vault: needVault, userData: app.getPath('userData') })
  // 技能（task-1n6dq）：库里 .claude/skills，挂到全局技能文件夹；打开库时查一遍链接
  skillsMain = registerSkills({ vault: needVault, userData: app.getPath('userData'), send: (ch, ...a) => win?.webContents.send(ch, ...a) })
  // 用技能和越用越好（task-1n6dq 第二期）：使用记录、改进技能、默认技能、Claude Code 里已有的
  registerSkillSource({ vault: needVault })
  onSkillsChanged(() => skillsMain?.changed() ?? Promise.resolve())
  skillUse = registerSkillUse({ vault: needVault, userData: app.getPath('userData'), trash: process.env.CN_TRASH_DIR ? testTrash(process.env.CN_TRASH_DIR) : (abs) => shell.trashItem(abs), win: () => win })
  if (vault) skillsOpened()
  // 课件桥（task-1n6dq 第二期）：库里 HTML 课件能用的三样、读所在文件夹
  registerCourseBridge({ vault: needVault, send: (ch, ...a) => win?.webContents.send(ch, ...a) })
  registerRestore(needVault, () => win?.webContents.send('files:changed'))
  registerTrash(needVault, () => win?.webContents.send('files:changed'))
  registerBoard(needVault, () => win?.webContents.send('files:changed'))
  registerInk(needVault, () => win?.webContents.send('files:changed'))
  registerInkText(needVault)
  registerNoteContent(needVault)
  registerDecor(needVault, () => win?.webContents.send('files:changed'))
  registerRelated({
    vault: needVault,
    settings: () => settings.app().dream,
    noteChanged: (path, text) => win?.webContents.send('note:changed', path, text),
    filesChanged: () => win?.webContents.send('files:changed'),
  })
  registerBaseWrite(needVault, (path, text) => win?.webContents.send('note:changed', path, text), () => win?.webContents.send('files:changed'))
  registerAiColumn(needVault, app.getPath('userData'), (path, text) => win?.webContents.send('note:changed', path, text), () => win?.webContents.send('files:changed'))
  registerReadAlong(needVault)
  ipcMain.handle('git:history', async (_e, limit: number, opts?: { hideInternal?: boolean }) => {
    const root = needVault().root
    // 藏起软件自己的设置文件（CN-116，历史 ⋯ 里的开关）：git 自己跳过只动了设置的提交，「最近100次」全是用户的改动
    const commits = await git.log(root, Math.min(Math.max(1, Number(limit) || 50), 500), undefined, opts?.hideInternal ? git.HIDE_INTERNAL : undefined)
    // 每个文件现在还在不在（挪走、删了的右键「打开」灰掉，「看这一版」照样能用）
    const here = new Map<string, boolean>()
    for (const c of commits)
      for (const f of c.files) {
        if (!here.has(f.path)) here.set(f.path, await stat(join(root, f.path)).then((s) => s.isFile(), () => false))
        ;(f as { exists?: boolean }).exists = here.get(f.path)
        // 软件自己的文件：界面（历史栏）照这个标齿轮、藏起来，名单只有 @cn/git 一份
        ;(f as { internal?: boolean }).internal = git.isInternalPath(f.path)
      }
    return commits
  })
  // AI 回答里的「canvas-notes://commit/<号>」预览卡（task-3e53q）：那一次提交的说明、时间、改了哪几篇；号不对、库里没有是 null
  ipcMain.handle('git:commit-info', async (_e, hash: unknown) => {
    if (typeof hash !== 'string' || !/^[0-9a-f]{7,40}$/i.test(hash)) return null
    try {
      return (await git.log(needVault().root, 1, hash.toLowerCase()))[0] ?? null
    } catch (e) {
      if (e instanceof git.GitError && /unknown revision|bad revision|ambiguous argument/i.test(e.stderr)) return null
      throw e
    }
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    // 端到端测试的窗口放到屏幕外，不挡人
    ...(E2E ? { x: -3000, y: 80 } : {}),
    title: BRAND.name,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    backgroundColor: winColor(),
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      webviewTag: true,
      // 文档、白板里的视频照播放规则放（renderer/media/video-player.ts）：要知道它有没有声音，video.audioTracks 在 Chromium 里要开这一项（task-va5o6）
      enableBlinkFeatures: 'AudioVideoTracks',
      // 测试时窗口不激活，也要照常渲染；界面靠 --cn-e2e 知道是测试模式（只在这时能注入渲染错误，task-pyb39）
      // 连着说多久没声音自动停（renderer/voice/dictation.tsx），测试里改短：CN_DICT_IDLE_MS
      // 网页里点全屏（YouTube 的全屏键）时窗口不进系统全屏、不开新桌面（测试窗口从不上屏；网页自己的全屏照样有）
      ...(E2E ? { backgroundThrottling: false, disableHtmlFullscreenWindowResize: true, additionalArguments: ['--cn-e2e', ...clockArgs(), ...(Number(process.env.CN_DICT_IDLE_MS) > 0 ? [`--cn-dict-idle-ms=${Number(process.env.CN_DICT_IDLE_MS)}`] : [])] } : {}),
    },
  })
  watchWindow(crashLog, win)
  // 库里 HTML、AI 画的图那些小框（cn-file://，没有来源的沙箱）自己跳去别的地址：当场停下，框里什么都不变（task-5rk3i）。
  // 沙箱已经不许它开新窗口、改整个软件的地址，但「让自己这个小框跳走」（location.href = …、点链接、提交表单）拦不住，
  // 跳去别处以后图就没了、换成一张出错页；这类跳转不报 will-frame-navigate，只能在开始跳时让那一页 window.stop()。
  // 软件自己换小框的地址（发起的是外面那一层）照常；停不住、已经跳走的，界面那边再换回原来的地址（reading/html-frame.ts keepHome）
  win.webContents.on('did-start-navigation', (e) => {
    const f = e.frame
    if (e.isMainFrame || e.isSameDocument || !f || !f.url.startsWith('cn-file:')) return
    if (e.initiator && e.initiator.frameTreeNodeId !== f.parent?.frameTreeNodeId) void f.executeJavaScript('window.stop()').catch(() => undefined)
  })
  // 右栏网页：只许用我们的预加载、我们的登录分区，网页拿不到 Node
  win.webContents.on('will-attach-webview', (_e, prefs, params) => {
    delete (prefs as { preloadURL?: string }).preloadURL
    // 从 Chrome 导入的插件自己的页面（设置页、侧边栏）：能开，不要网页用的预加载
    const ext = isExtensionPage(params.src)
    if (ext) delete prefs.preload
    else prefs.preload = webviewPreload()
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    params.partition = WEB_PARTITION
    // 测试模式：网页全屏不动窗口（窗口外壳那边也关了，见上面 webPreferences）
    if (E2E) prefs.disableHtmlFullscreenWindowResize = true
    // 重开软件时恢复的标签：视频不自己播（web/media-hold.ts）
    noteMediaHold(prefs)
    if (!ext && !/^(https?:|about:blank)/.test(params.src ?? '') && !isExtUrl(params.src)) params.src = 'about:blank'
  })
  win.webContents.on('did-attach-webview', (_e, wc) => {
    // AI 要能操纵右栏网页
    attachWeb(wc)
    // ⌘ 悬停预览：焦点在网页里时也知道 ⌘ 按下松开（peek-keys.ts）
    forwardPeekKeys(wc, () => win?.webContents)
    // 新窗口链接开成新网页标签、记历史、插件、网页焦点时的快捷键：都在 web/index.ts
    attachWebview(wc, win!)
    // 视频页：字幕、记下这一刻、框一块问（video/）
    attachVideo(wc)
    // 网页里的右键转给界面拼菜单
    forwardWebContext(wc, win!.webContents)
    // 闪烁记录（task-47ku6）：网页进程没了、整页重载
    watchWebFlicker(wc)
  })
  // 主题套上、画过一帧才显示（ui-b A10：以前第一次画完就显示，那一帧还是写死的薄荷、没套主题，深色主题启动时先白一下）；
  // 界面出岔子没报（读设置失败的出错页也算），第一次画完 2 秒后照样显示。测试模式窗口根本不显示（截图、点按、打字走 CDP），只记下是哪一下该显示
  const w0 = win
  let shown = false
  const show = (by: string) => {
    if (shown || w0.isDestroyed()) return
    shown = true
    markShown()
    if (!E2E) return w0.show()
    // 测试记下：哪一下该显示、那时套的是哪套主题（e2e/uib-start-look.spec.ts）
    const g = globalThis as { cnShown?: { by: string; at: number; skin?: string } }
    g.cnShown = { by, at: Date.now() }
    void w0.webContents.executeJavaScript('document.documentElement.dataset.skin').then((skin: string) => (g.cnShown!.skin = skin))
  }
  w0.webContents.ipc.once('look:ready', () => show('主题已套用'))
  w0.once('ready-to-show', () => setTimeout(() => show('等满 2 秒'), 2000))
  // 关主窗口（软件不退）：先存编辑器里没存的字再关。退出时（含装更新）字已经存过，这里不拦：拦了 Electron 会取消这次退出
  const w = win
  let notesSaved = false
  w.on('close', (e) => {
    quitLog('窗口 close')
    if (notesSaved || quitStarted) return
    e.preventDefault()
    void saveOpenNotes([w]).then(async ({ stranded }) => {
      // 有篇的字只在内存里：关了窗口编辑器就没了，先问
      if (!(await confirmStranded(stranded))) return quitLog('没关窗口：有篇写不进去，用户先不关')
      notesSaved = true
      if (!w.isDestroyed()) w.close()
    })
  })
  win.on('closed', () => (quitLog('窗口 closed'), (win = null)))
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

guardScreen()

app.whenReady().then(async () => {
  thisDeviceId()
  const web = session.fromPartition(WEB_PARTITION)
  // 登录留得住：网站设的会话 cookie 留到下次、cookie 一变半秒内写盘（强杀、崩溃、更新重启不丢刚登录的；@cn/web-session，ui-b A11）
  keepLogins(web)
  // 网站看到的身份：一般网站是 Chromium（不带 Electron 字样，有的网站会拦），Google 登录页如实说是画布笔记（web/identity.ts）
  applyWebIdentity(web, identityOf(app.userAgentFallback, process.versions))
  guardStoreInTest(web)
  app.setAboutPanelOptions({
    applicationName: BRAND.name,
    applicationVersion: app.getVersion(),
    version: '',
    copyright: `© ${BRAND.year} ${BRAND.author} · ${BRAND.license}`,
    website: BRAND.site,
  })
  registerIpc()
  setupCrashLog(crashLog, () => win)
  registerAgent({ win: () => win, vault: () => vault, moved: (root, from, to) => moveReadingState(root, from, to) })
  // 设置 › 个性化：自定义指令、提示词、记忆、文件夹指令（存在库里，task-9pkxa）
  setupPersonal({ root: () => vault?.root ?? null, win: () => win, oldCustom: storedCustom, userData: app.getPath('userData') })
  setupMindmap({ win: () => win, vault: () => vault })
  setupVoice({ win: () => win })
  setupFeynman({ win: () => win, vault: () => vault })
  setupFeynmanAfter()
  setupMapExport(() => win, () => vault)
  setupDocExport(needVault)
  const dreams = setupDream({
    root: () => vault?.root ?? null,
    // 补双链找候选的向量那一路：搜索索引里每篇切段的向量（意思索引没开、没建好时没有这一路）
    related: async (paths, k) => {
      const r = await searchRelated(paths, k)
      return r ? { model: r.model, map: r } : null
    },
    // Wiki 化找候选的向量那一路：每句在全库最像的几段
    passages: (qs, k) => searchPassages(qs, k),
    // 周记那条自动化开着：梦游的「写本周小结」并进周记，不另写（用户定的 ⑥，task-i921u）
    settings: () => {
      const s = settings.app().dream
      return automation?.weekOn() ? { ...s, steps: { ...s.steps, week: false } } : s
    },
    send: (ch, ...args) => win?.webContents.send(ch, ...args),
    // 丢掉可视化：走文件树删 HTML 那一条路
    trashFiles: trashVaultFiles,
    // 技能可以这样改（task-1n6dq 第二期）
    skills: {
      dreamInput: (root) => skillUse?.dreamInput(root) ?? Promise.resolve({ uses: [], spent: [] }),
      spend: (root, ids, on) => skillUse?.spend(root, ids, on) ?? Promise.resolve(),
      changed: () => skillsMain?.changed() ?? Promise.resolve(),
    },
    // 收下、撤回时 git 挪文件、改字：和写笔记排同一个队，挪完开着的那篇跟到新路径、拿新内容重载（单条、一组、全部收下都走这里）
    exclusive: (f) => (vault ? vault.exclusive(f) : f()),
    async followMoves(moves, edits) {
      const v = vault
      if (!v) return
      for (const m of moves) {
        const text = await v.followOwnMove(m.from, m.to)
        win?.webContents.send('note:renamed', m.from, m.to, true)
        if (text !== null) win?.webContents.send('note:changed', m.to, text)
      }
      for (const p of edits) {
        const text = await v.followOwnEdit(p)
        if (text !== null) win?.webContents.send('note:changed', p, text)
      }
    },
  })
  setupGrowth({ vault: () => vault, report: () => dreams.report(), send: (ch, ...args) => win?.webContents.send(ch, ...args) })
  automation = setupAutomation({
    vault: () => vault,
    win: () => win,
    userData: app.getPath('userData'),
    dream: {
      on: () => settings.app().dream.auto,
      setOn: (on) => void settings.setApp({ dream: { auto: on } }),
      now: () => dreams.dreamNow(),
      tidyInbox: () => dreams.tidyInbox(),
      weekItems: (from) => dreams.weekItems(from),
    },
    sources: () => sources,
  })
  // 同步来源（设计页 61）：和自动化共用一个钟、记录和撤回
  sources = setupSources({ vault: () => vault, win: () => win, userData: app.getPath('userData'), engine: automation.engine, prefs: () => automation!.prefs() })
  // 库在这之前就开了（窗口先问了 vault:get）：现在开始
  if (vault) void automation.open().catch((e) => console.error('自动化没开起来', e))
  quick = setupQuick({
    vault: () => vault,
    onSaved: () => win?.webContents.send('files:changed'),
    openMain: () => {
      if (!win) createWindow()
      else if (!E2E) win.show()
      if (!E2E) app.focus({ steal: true })
    },
    dreamNow: () => void dreams.dreamNow().catch((e) => console.error('梦游失败', e)),
    settings: () => settings.read(),
    saveSettings: (patch) => settings.patch(patch),
    skin: quickSkin,
    prefs: () => settings.app().general,
    topItems: readyItems,
    mainWindow: () => win,
  })
  await setupWeb({ partition: WEB_PARTITION, window: () => win, vault: () => vault, downloads: () => settings.app().web.downloads, keepRecent: () => settings.app().web.keepRecent })
  setupPlugins({ window: () => win, vault: () => vault, lastSync: () => lastSync })
  setupReading({ win: () => win, vault: () => vault })
  setupAiFig({ win: () => win, vault: () => vault })
  setupSearch({ win: () => win, vault: () => vault, semantic: () => settings.app().editor.semantic })
  registerFiles(() => vault)
  family = registerFamily({
    vault: () => vault,
    send: (ch, ...a) => win?.webContents.send(ch, ...a),
    fetchOn: () => settings.app().familyFetch,
    // 测试模式：装了哪些读 CN_FAMILY_INSTALLED_FILE；CN_TODAY_INSTALLED=1（以前的测试）也算装了画布今日；名单只从 CN_FAMILY_URL 读
    test: E2E
      ? {
          installedFile: process.env.CN_FAMILY_INSTALLED_FILE,
          url: process.env.CN_FAMILY_URL,
          extra: process.env.CN_TODAY_INSTALLED === '1' ? { 'canvas-today': { version: '0.3.0', path: '/Applications/Canvas Today.app' } } : {},
        }
      : null,
  })
  family.watch(vault?.root ?? null)
  const todo = registerTodo({ vault: () => vault, win: () => win, family })
  // 画布订阅联动：文件夹首页「画布订阅」组件读它写的 widget.json
  registerFeedsWidget()
  // MeetCaption 联动（画布笔记这一侧）：文件夹首页组件、上课记录、两边互跳
  registerMeetCaption({ vault: () => vault, win: () => win, installed: () => family!.installed() })
  // 「日历」格：系统日历只读、AI 排进空着的时间（task-kzr3n）
  registerCalendar({ win: () => win, todos: todo.list, root: () => vault?.root ?? null })
  // 待办写时间：本地认不出的那一行问 AI（task-pd289）
  registerWhen()
  registerMobileAi({
    vault: () => vault,
    win: () => win,
    applyChange: (c) => aiChange(c),
    dreamNow: () => dreams.dreamNow(),
    // iPad 让这台的 AI 改了笔记：这一轮提交完马上推（不看「只在我点时」），推上去了 iPad 收到就拉（task-urq7b 规则第七节）
    pushNow: async () => {
      const root = vault?.root
      if (!root || bulkBusy() || !(await git.hasRemote(root))) return false
      return runSync(root).then(
        (r) => r.kind === 'ok',
        (e) => (console.error('给 iPad 推上去没成功', e), false),
      )
    },
  })
  // 设置 › 对外接口（task-av5t8）：别的 AI 经小程序 canvas-notes-mcp 连进来读笔记、在这里打开某篇
  // 命令行工具那一行要知道 ~/.local/bin 在不在用户 shell 的 PATH 里（登录 shell 取一次，和找 claude、codex 命令同一份）
  let shellDirs: string[] | null = null
  void loadShellPath().then((d) => (shellDirs = d))
  const mcpExt = setupMcpExt({
    userData: app.getPath('userData'),
    vault: () => vault,
    ready: () => !!vault && noticeReady,
    win: () => win,
    knownVaults: () => settings.read().knownVaults ?? [],
    semantic: () => settings.app().editor.semantic,
    meaning: searchMeaning,
    meaningStatus: searchStatus,
    familyInstalled: () => family!.installed(),
    onPath: () => localBinOnPath(shellDirs, app.getPath('home')),
  })
  void mcpExt.open().catch((e: unknown) => console.error('对外接口没起来', e))
  // 官方 Chrome 扩展程序连回来的本机口（task-katl3）
  setupChromeExt({ userData: app.getPath('userData'), vault: () => vault, win: () => win, ready: () => !!vault && noticeReady })
  setupVideo({ window: () => win, vault: () => vault, ses: web, userData: app.getPath('userData') })
  // 退出时最后存一次：窗口都关了以后（before-quit 时网页还在，之后还会改它，留下的定时器会在 Node 收尾时才跑）
  app.on('will-quit', flushVideo)
  setupImport({ win: () => win, vault: () => vault, filesChanged: () => win?.webContents.send('files:changed') })
  // 开发时程序坞里也显示应用图标（打包后用 .icns）
  if (E2E) app.dock?.hide()
  else if (!app.isPackaged) app.dock?.setIcon(join(__dirname, '../../build/icon.png'))
  createWindow()
  buildMenu()
  setupLang({ settings, rebuildMenus: () => (buildMenu(), quick.refreshMenu()) })
  void setupUpdater()
  app.on('activate', () => {
    if (!win) createWindow()
  })
})

// 检查更新：正式发布的包（打包时带了 app-update.yml）才查；开发版、本机自己打的包、端到端测试不查。
// CN_UPDATE_URL：测试时指向本机的更新服务器
let updater: Updater | null = null
/** 自动化（task-i921u）：whenReady 里建，打开库时开始 */
let automation: ReturnType<typeof setupAutomation> | null = null
let sources: ReturnType<typeof setupSources> | null = null
let quick: ReturnType<typeof setupQuick>
async function setupUpdater() {
  const feedUrl = process.env.CN_UPDATE_URL ?? ''
  const supported = app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml')) && (!E2E || !!feedUrl)
  // electron-updater 是 CommonJS，autoUpdater 是取值时才建的属性：从 ESM 里 import 时它在 default 上
  type Engine = ConstructorParameters<typeof Updater>[0]['engine']
  const mod = supported ? ((await import('electron-updater')) as unknown as { autoUpdater?: Engine; default?: { autoUpdater: Engine } }) : null
  const engine = mod ? (mod.default?.autoUpdater ?? mod.autoUpdater) : undefined
  updater = new Updater({
    supported,
    enabled: () => settings.app().autoUpdate,
    feedUrl,
    engine,
    native: process.platform === 'darwin' ? nativeUpdater : null,
    inApps: !app.isPackaged || app.isInApplicationsFolder(),
    version: app.getVersion(),
    checkedAt: Number(settings.read().updateCheckedAt) || 0,
  })
  let phase = ''
  updater.on('state', (st) => {
    win?.webContents.send('update:state', st)
    if (st.phase === phase) return // 下载进度一秒好几次，菜单只在阶段变了时重建
    phase = st.phase
    if (st.phase === 'latest') settings.patch({ updateCheckedAt: st.checkedAt })
    buildMenu()
    quick.refreshMenu()
  })
  updater.on('quitting', () => (quitting = true))
  nativeUpdater.on('before-quit-for-update', () => (quitting = true))
  ipcMain.handle('update:status', () => updater!.status())
  ipcMain.handle('update:check', async () => {
    try {
      const state = await updater!.check()
      return state.phase === 'error' ? { ok: false, error: updateError(state.error, state.version).text, state } : { ok: true, state }
    } catch (e) {
      const st = updater!.status()
      return { ok: false, error: updateError(String((e as Error)?.message ?? e), st.version).text, state: st }
    }
  })
  ipcMain.handle('update:install', () => installUpdate())
  // 不在「应用程序」文件夹：挪过去并重开（「应用程序」里有旧的、没在跑时旧的进废纸篓）；用户在授权框点取消返回 false
  ipcMain.handle('update:moveToApps', () => app.moveToApplicationsFolder())
  ipcMain.handle('update:reveal', () => shell.showItemInFolder(app.getPath('exe').replace(/\/Contents\/MacOS\/[^/]+$/, '')))
  ipcMain.handle('update:releaseUrl', () => releaseUrl(BRAND.repo, updater!.status().version || app.getVersion()))
  updater.start()
}

/** 下好的新版：先存编辑器里没存的字、提交没提交的改动，再退出、装上、重新打开 */
async function installUpdate(): Promise<boolean> {
  if (updater?.status().phase !== 'ready') return false
  await saveOpenNotes()
  await commitPending({ all: true }).catch((err) => console.error('更新前提交失败', err))
  quitting = true
  return updater.install()
}

/** 「检查更新…」：显示主窗口、打开设置的「更新」页、立刻查一次 */
function checkFromMenu() {
  if (!win) createWindow()
  else if (!E2E) win.show()
  win?.webContents.send('update:open')
  void updater?.check().catch(() => undefined)
}

/** 下好了时菜单栏图标的菜单最上面多这一项 */
function readyItems(): Electron.MenuItemConstructorOptions[] {
  const st = updater?.status()
  return st?.phase === 'ready' ? [{ label: t('重启并更新到 {v}', { v: st.version, ctx: '菜单栏' }), click: () => void installUpdate() }, { type: 'separator' }] : []
}

/**
 * 菜单栏：应用菜单里多「检查更新…」和「设置…」，文件、显示、前往三个菜单是软件的命令。每项的键都照命令表（shared/cmd-table.ts），
 * 界面里改了键这里跟着换（commands.ts 的 menuKey）；键由界面自己接（网页有焦点时主进程转过去），菜单上只显示、不注册，点了交给界面跑那条命令。
 * 放大、缩小、原大是系统的整个窗口缩放：白板、PDF 上界面先接住缩它们，别处才轮到菜单缩整个窗口。
 * 不放「重新载入」「强制重新载入」：⌘R、⇧⌘R 会把整个软件重新载入（0.4.6 里 ⇧⌘R 写在「最近」上，按了是这个），⌘R 现在是重新载入右栏网页
 */
function buildMenu() {
  const accel = (id: string) => {
    const k = menuKey(id)
    return k ? accelOf(k) : undefined
  }
  // 按键触发的（macOS 上菜单栏那一项的键总是注册着）发 cmd:，界面和同一下按键的 keydown 算一对、只跑一次；鼠标点的发 pick:，每点一下都跑
  const via = (e: Electron.KeyboardEvent | undefined) => (e?.triggeredByAccelerator ? 'cmd' : 'pick')
  const cmd = (id: string, label: string): Electron.MenuItemConstructorOptions => ({ label, accelerator: accel(id), registerAccelerator: false, click: (_i, _w, e) => win?.webContents.send('app:key', `${via(e)}:${id}`) })
  const st = updater?.status()
  const updateItem: Electron.MenuItemConstructorOptions =
    st?.phase === 'ready'
      ? { label: t('重启并更新到 {v}', { v: st.version, ctx: '菜单栏' }), click: () => void installUpdate() }
      : { label: st ? menuLabel(st) : t('检查更新…', { ctx: '菜单栏' }), enabled: !!st && ['idle', 'latest', 'error'].includes(st.phase), click: checkFromMenu }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(menuIn([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          updateItem,
          { type: 'separator' },
          cmd('settings', '设置…'),
          { type: 'separator' },
          { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }],
      },
      {
        label: '文件',
        submenu: [
          cmd('new-note', '新建笔记'),
          cmd('new-board', '新建白板'),
          cmd('new-course', '新建课程'),
          cmd('new-folder', '新建文件夹'),
          cmd('capture', '拍照导图'),
          cmd('import', '导入笔记…'),
          cmd('save-desk', '存储为书桌…'),
          { type: 'separator' },
          // 关闭走界面那条路（CN-98）：主窗口里关当前栏里的东西（标签、网页标签、收起历史这一格……），不关整个窗口；别的窗口照旧关掉，所以这一项注册键
          {
            label: '关闭',
            accelerator: accel('close'),
            click: (_i, _w, e) => {
              const w = BrowserWindow.getFocusedWindow()
              if (!w || w === win) win?.webContents.send('app:key', `${via(e)}:close`)
              else w.close()
            },
          },
        ],
      },
      // 编辑：系统那几项照旧，多一项「在这一页里找」（⇧⌘F，键照命令表；⌘F 是搜索，在「前往」里）
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' },
          { type: 'separator' },
          cmd('find-in-page', '查找'),
          { type: 'separator' },
          { label: '朗读', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] },
        ],
      },
      {
        label: '显示',
        submenu: [
          cmd('toggle-left', '显示/隐藏左栏'),
          cmd('toggle-right', '显示/隐藏右栏'),
          cmd('fold-center', '最大化当前栏 / 还原'),
          cmd('split-center', '拆分 / 合并'),
          { type: 'separator' },
          cmd('left-files', '左栏：文件'),
          cmd('left-recent', '左栏：最近'),
          cmd('left-desks', '左栏：书桌'),
          cmd('left-trash', '左栏：最近删除'),
          cmd('dream-report', '梦游报告'),
          cmd('growth', '生长'),
          cmd('outline', '大纲'),
          cmd('related', '相关'),
          cmd('open-web', '网页'),
          cmd('history', '历史'),
          cmd('ask-ai', 'AI'),
          { type: 'separator' },
          cmd('toggle-view', '切换白板 / 文档'),
          { type: 'separator' },
          // 焦点在网页里缩网页（照 Chrome 的档位，按网站记），别处照以前缩有焦点的那一页（web/zoom.ts）；白板、PDF 自己接这三个键
          { label: '放大', accelerator: accel('zoom-in'), click: () => void zoomCommand(1) },
          { label: '缩小', accelerator: accel('zoom-out'), click: () => void zoomCommand(-1) },
          { label: '实际大小', accelerator: accel('zoom-reset'), click: () => void zoomCommand(0) },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { role: 'toggleDevTools' },
        ],
      },
      {
        label: '前往',
        submenu: [cmd('back', '后退'), cmd('forward', '前进'), cmd('home', '首页'), { type: 'separator' }, cmd('goto', '快速打开…'), cmd('search', '搜索…')],
      },
      { role: 'windowMenu' },
      // 白屏这类问题让用户把日志发过来（task-pyb39）
      { role: 'help', label: '帮助', submenu: [{ label: '打开日志文件夹', click: () => void revealLogs(crashLog) }] },
    ])),
  )
}

/**
 * 退出途中主进程里再抛出来的错（包括没人接的 Promise 失败）只记下来，不弹 Electron 默认的「A JavaScript error occurred in the main process」框。
 * 那个框是模态的：退出途中弹出来，软件就停在框上退不出去（端到端测试里窗口在屏幕外，没人点，一直挂着），
 * Node 的事件循环也跟着停，正在跑的 git 退出了没人收（ps 里的 <defunct>）。平时出错还是照常弹框（不加这个监听，Electron 的默认处理才在）。
 */
let quietErrors = false
function quietErrorsWhileQuitting() {
  if (quietErrors) return
  quietErrors = true
  process.on('uncaughtException', (err, origin) => {
    console.error('退出途中出错（不弹框）', origin, err)
    quitLog(`出错（不弹框）：${String((err as Error)?.stack ?? err).replace(/\n/g, ' | ')}`)
  })
}

/** 存的结果：problems 没存好的（写不进去只在内存里的篇、保存出错、5 秒没完）；stranded 哪都写不进去、字只在内存里的篇；rescued 原文件写不进去、字在另存那篇的 */
interface SavedNotes {
  problems: string[]
  stranded: StrandedNote[]
  rescued: string[]
}

/**
 * 编辑器里还没自动保存的字（停手 0.8 秒才存）先写到磁盘；网页卡住时最多等 5 秒。
 * 写不进去的篇另存了的照实记另存到哪；哪都写不进去的（字只在内存里）单独回给调的人，退出、关窗口前要用户确认
 */
async function saveOpenNotes(wins = BrowserWindow.getAllWindows()): Promise<SavedNotes> {
  let timer: NodeJS.Timeout | undefined
  const each = await Promise.race([
    Promise.all(
      wins
        .filter((w) => !w.isDestroyed())
        .map((w) =>
          w.webContents.executeJavaScript('window.cnSaveAll && window.cnSaveAll()').then(
            (r: unknown): SavedNotes => {
              const s = (r ?? {}) as Partial<SavedNotes>
              const stranded = Array.isArray(s.stranded) ? s.stranded : []
              return { problems: stranded.map((x) => `${x.path} 无法写入，内容仅在内存中`), stranded, rescued: Array.isArray(s.rescued) ? s.rescued : [] }
            },
            (e): SavedNotes => (console.error('退出前保存失败', e), { problems: [`保存出错：${String((e as Error)?.message ?? e)}`], stranded: [], rescued: [] }),
          ),
        ),
    ),
    new Promise<SavedNotes[]>((r) => (timer = setTimeout(() => (console.error('退出前保存 5 秒没完，接着退出'), r([{ problems: ['5 秒内未保存完'], stranded: [], rescued: [] }])), 5000))),
  ])
  clearTimeout(timer)
  return { problems: each.flatMap((x) => x.problems), stranded: each.flatMap((x) => x.stranded), rescued: each.flatMap((x) => x.rescued) }
}

/**
 * 有篇哪都写不进去、字只在内存里（盘满了、没有写权限）：退出、关窗口前问一句，用户点「仍然退出」才走（测试模式下记进 cnScreen）。
 * 返回要不要接着退
 */
async function confirmStranded(stranded: StrandedNote[]): Promise<boolean> {
  if (!stranded.length) return true
  const home = app.getPath('home')
  const where = stranded.map((s) => `《${titleOf(s.path)}》：${s.stash ? s.stash.replace(home, '~') : '备份也没写进去'}`)
  const opts: Electron.MessageBoxOptions = {
    type: 'warning',
    message: `有 ${stranded.length} 篇无法写入，内容仅在内存中`,
    detail: `原文件和它旁边都写不进去（磁盘满了，或者没有写权限）。文字已备份到：\n${where.join('\n')}\n\n请先腾出空间或修正权限，回到该笔记再输入一个字即可保存。现在退出，编辑器中的文字只保留这份备份。`,
    buttons: ['先不退出', '仍然退出'],
    defaultId: 0,
    cancelId: 0,
  }
  const r = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  return r.response === 1
}

/** 没存上的字的备份放这里（软件自己的设置目录，不在库里，不进 Git） */
// ui-text-keep：文件夹名，旧库里已有这个名字的文件夹
const stashDir = () => join(app.getPath('userData'), '没存上的字')
/** 2026-11-17 18.25 */
function stashStamp(d: Date): string {
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`
}


// 退出：先存编辑器里没存的字，再把没提交的改动提交掉，再退
let quitting = false
let savingForQuit = false
/** 开始退出了：关窗口时不再拦（见 createWindow） */
let quitStarted = false
app.on('before-quit', (e) => {
  quitLog('before-quit')
  quietErrorsWhileQuitting()
  quitStarted = true
  // 提交后 2 秒的同步、定时同步都不再起（审查第 12 条）
  if (soonTimer) clearTimeout(soonTimer)
  soonTimer = null
  if (syncTimer) clearTimeout(syncTimer)
  syncTimer = null
  // 开着的系统菜单（右键、「更多」）先收起：不收，进程出不了菜单循环（ctx-menu.ts）
  const menus = closeAllMenus()
  if (menus) quitLog(`收起菜单 ${menus} 个`)
  // 梦游、找重复正在算的（大库要几分钟）直接停掉，下次再算
  const jobs = stopSimilar()
  if (jobs) quitLog(`停止查找相似笔记 ${jobs} 个`)
  if (stopGrowth()) quitLog('停下生长图')
  if (quitting || !vault) return
  // 先拦下这次退出：存字要等界面回话
  e.preventDefault()
  if (savingForQuit) return
  savingForQuit = true
  void saveOpenNotes().then(async ({ problems, stranded, rescued }) => {
    // 有篇的字只在内存里：先问，用户说先不退出就停下（字还在编辑器里，腾出空间后接着存）
    if (!(await confirmStranded(stranded))) {
      quitLog(`没退出：${stranded.map((s) => s.path).join('、')} 写不进去，用户先不退出`)
      savingForQuit = false
      quitStarted = false
      return
    }
    quitLog(problems.length ? `未保存：${problems.join('；')}` : `已保存${rescued.length ? `（原文件写不进去，字在另存的那篇：${rescued.join('；')}）` : ''}`)
    quitting = true
    // 同步还在跑：停下（rebase 停在半路的，记号上的进程退出后就认得出是被打断的，下次打开时修回同步前），最多等 5 秒
    if (syncRuns.size) {
      const runs = [...syncRuns]
      for (const r of runs) r.stop.abort(new Error('退出应用'))
      await Promise.race([Promise.allSettled(runs.map((r) => r.done)), new Promise((r) => setTimeout(r, 5_000))])
      quitLog('停止正在运行的同步')
    }
    try {
      if (vault) quitLog(commitPendingSync(vault.root))
      // 设置 › Git和同步「退出前推一次」：最多等 8 秒，没网、远程比本机新都照常退出
      if (vault && settings.app().sync.pushOnQuit) quitLog(pushSync(vault.root))
    } catch (err) {
      console.error('退出前提交失败', err)
      // 锁一直不放（上次 git 崩了留下的）等情况：字在文件里，没提交；照实记，不写「提交完」
      quitLog(`没提交上：${commitErrorText(String((err as { stderr?: string }).stderr || (err as Error).message))}`)
    }
    // 窗口直接销毁，不走网页的卸载：右栏网页（视频页、框着问过的页）偶尔卸载不完，窗口就一直关不掉。字都存过、提交过了，销毁不丢东西
    // 网络进程、主进程收尾前先把 cookie 和网页存储写盘：退出时它们要是没自己退，会被直接结束（packages/quit-fast）
    quitLog(`cookie ${await flushLogins([session.defaultSession, session.fromPartition(WEB_PARTITION)])}`)
    for (const w of BrowserWindow.getAllWindows()) w.destroy()
    app.quit()
  })
})

/**
 * 退出前的提交用同步的 git：不靠事件循环，正常一两百毫秒，每步最多 10 秒；失败了照样退出（改动还在文件里，下次自动提交时带上）。
 * 刚好撞上后台正在提交（视频、微信读书这些自己会提交），index.lock 被占着：等它一会儿再试，最多约 3 秒
 */
function commitPendingSync(root: string): string {
  // 库停在 rebase、merge 的半路上，HEAD 没指着分支，或者同步正在换工作区（记号在：停下同步只等 5 秒，写工作区的 git 可能还在写）：
  // 不提交（不往分离的 HEAD 上记，不把写了一半的文件、远程拉下来的改动当成本机改动收进去，审查第 5 条）。字都在文件里，下次打开再提交
  const busy = git.busyNowSync(root)
  if (busy) return `没提交：${busy === 'rebase' ? '库停在变基的半路上' : busy === 'merge' ? '库停在合并的半路上' : busy === 'syncing' ? '同步还在换工作区' : '库的 HEAD 没指着分支'}`
  const g = git.gitEnv()
  const run = (args: string[]) => execFileSync(g.file, ['-c', 'core.quotepath=false', ...args], { cwd: root, timeout: 10_000, encoding: 'utf8', stdio: 'pipe', env: g.env })
  for (let i = 0; ; i++) {
    try {
      const st = git.parseStatus(run(git.STATUS_ARGS))
      if (!st.length) return '提交完'
      run(['add', '-A'])
      run(['commit', '-q', '-m', git.describeChanges(st)])
      return '提交完'
    } catch (err) {
      if (i >= 20 || !/index\.lock/.test(String((err as Error).message))) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
    }
  }
}
/** 退出前推一次：同步的 git（不靠事件循环），推不上不重试、不拉，照常退出；返回记进 quit.log 的那句 */
function pushSync(root: string): string {
  const run = (args: string[], timeout = 10_000) => {
    const g = git.gitEnv()
    return execFileSync(g.file, ['-c', 'core.quotepath=false', ...args], { cwd: root, timeout, encoding: 'utf8', stdio: 'pipe', env: g.env })
  }
  try {
    const remote = run(['remote']).trim().split('\n')[0]
    if (!remote) return '退出前推：没有远程'
    // 停在半路上、HEAD 分离时不推（以前推的是 HEAD，分离时会把半截的那一头推上去）
    if (git.busyNowSync(root)) return '退出前没推：库停在半路上'
    const branch = run(['symbolic-ref', '--short', 'HEAD']).trim()
    run(['push', remote, `refs/heads/${branch}:refs/heads/${branch}`], 8000)
    return '退出前推完'
  } catch (err) {
    return `退出前没推上：${String((err as { stderr?: string }).stderr || (err as Error).message).trim().split('\n')[0]}`
  }
}
app.on('quit', () => quitLog('quit'))
// 主进程的 JS 到这里就收尾了；之后是 Chromium 自己收尾（等网络进程、线程池里的写盘，见 packages/quit-fast）
if (E2E) process.on('exit', () => quitLog('主进程 exit'))
// 软件自己的窗口（主窗口、速记小窗）里界面没接管的右键（输入框、选了字）：标准编辑菜单
app.on('browser-window-created', (_e, w) => attachEditMenu(w.webContents))

// 关掉窗口不退出：菜单栏和 ⌥⌘N 速记还要用（⌘Q 或菜单栏「退出」才退）
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    vault?.close()
    app.quit()
  }
})

app.on('will-quit', () => {
  quitLog(`will-quit（子进程：${app.getAppMetrics().filter((m) => m.type !== 'Browser').map((m) => m.serviceName || m.name || m.type).join('、')}）`)
  globalShortcut.unregisterAll()
  vault?.close()
  // 还没跑完的命令行查询（--version、拉模型、登录 shell 的 PATH）连它们起的子进程一起杀掉，不留到退出以后还往家目录里写（@cn/ai-engines 的 probe.ts）
  stopProbes()
  // Chromium 收尾时最多等网络进程 10 秒，机器忙时常常等满：过 0.8 秒它还在就杀掉；主进程的 JS 走完 2 秒还没退（后台线程上的活卡住）就结束它（packages/quit-fast）
  const net = capQuitWait(app, E2E ? join(app.getPath('userData'), 'quit-sh.log') : '')
  if (net) quitLog(net)
  // 测试演 Chromium 收尾时一直写不完的后台写盘：主进程的 JS 走完以后主线程停住这么久（e2e/quit-disk-stall.spec.ts）
  const stall = E2E ? Number(process.env.CN_E2E_STALL_QUIT_MS) : 0
  if (stall > 0) process.once('exit', () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, stall))
})
