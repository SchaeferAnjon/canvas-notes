/**
 * 起 git 进程。用哪个 git 看 CN_GIT_DIR（gitProgram）：打包好的画布笔记在主进程一开头设成安装包里那份，子进程继承；
 * 没设时用 PATH 里的系统 git（开发、测试、还没带 git 的画布今日这些）。每个调用都有超时；git 报错原样抛出。
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { atomicWrite, atomicWriteSync, finishTemp, RECYCLE_DIR, TEMP_GLOB, tempPathFor, unlinkTemp } from '@cn/atomic'
import { conflictCopyName, mergeVaultText } from '@cn/format'
import { APP_DIRS, APP_FILE_NAMES, isHiddenPath } from '@cn/format/app-files'

export class GitError extends Error {
  constructor(
    message: string,
    readonly args: string[],
    readonly stderr: string,
  ) {
    super(message)
  }
}

export interface GitOptions {
  /**
   * 超过这么久就杀掉这个 git（默认 30 秒）。0 = 不限时：本机改工作区、改分支的那几步（rebase、它的 abort、revert、cherry-pick）
   * 用 0，半路杀掉会让库停在一半（2026-11-27 那台 Mac：rebase 被 60 秒的上限杀在 87 步的第 2 步，35 个文件不见了）
   */
  timeoutMs?: number
  /**
   * 联网那几步（fetch、push，带 --progress）：这么久一点输出都没有才算卡住、杀掉。传着几百 MB 时进度一直在动，总时长不设上限
   */
  idleMs?: number
  /** 再加的环境变量（同步途中 rebase --continue 不开编辑器：GIT_EDITOR=true） */
  env?: Record<string, string>
  /** 停下时杀掉这个 git（导入「停下」时正在记进历史的那一批），拒绝的理由是 signal.reason */
  signal?: AbortSignal
  /** 喂给 git 的标准输入（update-index --index-info、cat-file --batch-check） */
  input?: string
  /** git 进程起来了：它的 pid（同步把正在 rebase 的那个 git 记下来，别的进程、下次打开时认得出它还在不在跑） */
  onSpawn?(pid: number): void
}

/**
 * 从访达、程序坞打开的软件只拿到 /usr/bin:/bin 这样的 PATH，Homebrew 装的 git-lfs 这类 git 钩子要用的程序找不到
 * （用户全局 core.hooksPath 里有 Git LFS 的 post-checkout 钩子时，git worktree 会直接失败）。补上常见安装位置，排在继承来的后面。
 */
export function gitPath(path = process.env.PATH ?? ''): string {
  const dirs = [...path.split(':'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
  return [...new Set(dirs.filter(Boolean))].join(':')
}

/** 安装包里 git 的目录结构（scripts/fetch-git.mjs 放成这样）：root 是 Resources/git */
export function bundledGitLayout(root: string) {
  const execPath = join(root, 'libexec', 'git-core')
  return { bin: join(execPath, 'git'), execPath, templateDir: join(root, 'share', 'git-core', 'templates') }
}

/**
 * 苹果 git 的系统设置里写着用钥匙串存 https 的账号密码（credential.helper=osxkeychain），自带的 git 不读那份设置：
 * 这台 Mac 装着命令行工具或 Xcode 时，借它们那个钥匙串小程序（直接写绝对路径，不经过会弹安装窗口的 /usr/bin 那些壳），
 * 以前用 https 同步、密码存在钥匙串里的照样能推能拉。都没装就不加（用户全局设置里的照样生效）
 */
export const KEYCHAIN_HELPERS = [
  '/Library/Developer/CommandLineTools/usr/libexec/git-core/git-credential-osxkeychain',
  '/Applications/Xcode.app/Contents/Developer/usr/libexec/git-core/git-credential-osxkeychain',
]

/**
 * 这一次起哪个 git、带什么环境变量。dir 是自带 git 的目录（CN_GIT_DIR）；没给就是系统 git（execFile 照 PATH 找 'git'）。
 * 给了却找不到：抛错，不退回系统 git（没装命令行工具的 Mac 上系统 git 一跑就弹安装窗口）。
 * GIT_EXEC_PATH、GIT_TEMPLATE_DIR 指进安装包（这份 git 编的时候前缀是 /，不设就找不到 git-remote-https、git-upload-pack 和模板）；
 * https 证书用 macOS 系统的（它连的是系统的 libcurl），不另设
 */
export function gitProgram(dir = process.env.CN_GIT_DIR, exists: (p: string) => boolean = existsSync, path = process.env.PATH): { file: string; env: Record<string, string> } {
  const base = { PATH: gitPath(path), GIT_TERMINAL_PROMPT: '0' }
  if (!dir) return { file: 'git', env: base }
  const g = bundledGitLayout(dir)
  if (!exists(g.bin)) throw new GitError('安装包里的 Git 不见了：重新安装画布笔记', [], `找不到 ${g.bin}`)
  const helper = KEYCHAIN_HELPERS.find(exists)
  return {
    file: g.bin,
    env: {
      ...base,
      GIT_EXEC_PATH: g.execPath,
      GIT_TEMPLATE_DIR: g.templateDir,
      ...(helper ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: helper } : {}),
    },
  }
}

/** 起 git 子进程时用的环境（execFile / spawn 的 env），配 gitProgram().file 用 */
export function gitEnv(extra: Record<string, string | undefined> = {}): { file: string; env: NodeJS.ProcessEnv } {
  const p = gitProgram()
  return { file: p.file, env: { ...process.env, ...p.env, ...extra } }
}

export function git(cwd: string, args: string[], opts: GitOptions = {}, tries = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    let prog: ReturnType<typeof gitEnv>
    try {
      prog = gitEnv(opts.env)
    } catch (e) {
      reject(e)
      return
    }
    const ms = opts.timeoutMs ?? 30_000
    const timers: NodeJS.Timeout[] = []
    const stop = () => timers.forEach((t) => (clearTimeout(t), clearInterval(t)))
    let stalled = false
    try {
      const child = execFile(
        prog.file,
        ['-c', 'core.quotepath=false', ...args],
        { cwd, timeout: ms, maxBuffer: 64 * 1024 * 1024, env: prog.env, ...(opts.signal ? { signal: opts.signal } : {}) },
        (err, stdout, stderr) => {
          stop()
          const said = args.includes('--progress') ? dropProgress(stderr) : stderr
          if (err && opts.signal?.aborted) reject(opts.signal.reason)
          else if (err && stalled) reject(new GitError(`git ${args[0]} 没有回音：${Math.round(opts.idleMs! / 1000)} 秒没有进展`, args, said))
          else if (err) reject(new GitError(`git ${args[0]} 失败：${said.trim() || err.message}`, args, said))
          else resolve(stdout)
        },
      )
      if (opts.input !== undefined) child.stdin?.end(opts.input)
      if (child.pid) opts.onSpawn?.(child.pid)
      // 兜底：软件里偶尔 git 已经退出（ps 里是 <defunct>）、Node 却一直没收到它退出的消息，回调永远不来（端到端测试里约百分之一，
      // 退出软件时就卡在提交上）。超时后再等 5 秒还没回音就算失败，不让调用的一直等；不限时的每 30 秒看一眼它是不是已经成了僵尸
      const lost = () => (stop(), reject(new GitError(`git ${args[0]} 没有回音`, args, '')))
      if (ms > 0) timers.push(setTimeout(lost, ms + 5_000))
      else if (child.pid && process.platform !== 'win32') {
        const pid = child.pid
        timers.push(setInterval(() => void psField(pid, 'stat').then((s) => s.startsWith('Z') && timers.push(setTimeout(lost, 5_000))), 30_000))
      }
      if (opts.idleMs) {
        let idle: NodeJS.Timeout
        const poke = () => {
          clearTimeout(idle)
          idle = setTimeout(() => ((stalled = true), child.kill()), opts.idleMs)
          timers.push(idle)
        }
        child.stdout?.on('data', poke)
        child.stderr?.on('data', poke)
        poke()
      }
    } catch (e) {
      stop()
      // macOS 上别的线程正好在关文件时（收下几百处、库里几百个文件一起变），起子进程偶尔当场报 EBADF；
      // 进程根本没起来，隔一会儿再起一次就好
      if ((e as NodeJS.ErrnoException).code === 'EBADF' && tries > 1) setTimeout(() => git(cwd, args, opts, tries - 1).then(resolve, reject), 50)
      else reject(e)
    }
  })
}

/** --progress 的进度行（「Writing objects: 45% (40/87)」，一行里用 \r 刷新）不算 git 说的话：报错时只留真正的那几句 */
export function dropProgress(stderr: string): string {
  return stderr
    .split(/\r\n|\r|\n/)
    .filter((l) => l.trim() && !/^(remote: )?(Enumerating|Counting|Compressing|Writing|Receiving|Resolving|Total|Delta compression|Unpacking|Finding sources|Indexing)\b|^remote:\s*$/.test(l))
    .join('\n')
}

/** ps 里这个进程的一项（stat、lstart）；进程没了是空的 */
function psField(pid: number, field: 'stat' | 'lstart'): Promise<string> {
  return new Promise((res) => execFile('ps', ['-o', `${field}=`, '-p', String(pid)], { timeout: 5_000, env: { ...process.env, LC_ALL: 'C' } }, (err, out) => res(err ? '' : out.trim())))
}

/**
 * 这个文件夹自己是不是一个 Git 仓库（它就是仓库的最上层）。
 * 只是放在别的仓库下面的不算（2026-11-26 收件箱「新 Mac、空文件夹当库，CPU 被 git 占满」）：以前问的是「在不在某个仓库里」，
 * 空文件夹放在一个本身是仓库的目录下面（主目录被做成了放配置文件的仓库、某个项目仓库里）时答「在」，软件就不建自己的仓库，
 * 拿上层那个当库的仓库用：每次刷新底栏都对整个上层跑 git status（主目录几十万个文件，一次几十秒），
 * 自动提交、退出前的提交把上层的东西整个 add 进去（实测上层 3000 个文件、一半改过：提交了 1500 个不属于这个库的文件）。
 * 比的是「仓库最上层」和这个文件夹是不是同一个目录（按设备号和节点号比，不管路径写法、大小写、/tmp 和 /private/tmp）
 */
export async function isRepo(dir: string): Promise<boolean> {
  let top: string
  try {
    top = (await git(dir, ['rev-parse', '--show-toplevel'])).trim()
  } catch (e) {
    if (e instanceof GitError) return false
    throw e
  }
  const [a, b] = await Promise.all([stat(top), stat(dir)])
  return a.dev === b.dev && a.ino === b.ino
}

export async function init(dir: string): Promise<void> {
  await git(dir, ['init', '-b', 'main'])
  await ensureExcludes(dir)
}

/**
 * Git 不看的软件内部文件（task-8dula）：原子写的临时文件（`.<名字>.cn-<进程>-<随机>.tmp`，保存那一下才有，崩溃会留下）、
 * 崩溃残留挪去的回收处。写进这个库自己的 .git/info/exclude（不进提交、不改用户的 .gitignore）：
 * 软件里的提交、状态（左栏「没提交的」）和终端里的 git 都看不见它们
 */
export const EXCLUDES = [TEMP_GLOB, `/${RECYCLE_DIR}/`]
const excluded = new Map<string, Promise<void>>()
export function ensureExcludes(dir: string): Promise<void> {
  let p = excluded.get(dir)
  if (!p) {
    p = (async () => {
      const rel = (await git(dir, ['rev-parse', '--git-path', 'info/exclude'])).trim()
      const file = isAbsolute(rel) ? rel : join(dir, rel)
      const cur = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return ''
        throw e
      })
      const have = new Set(cur.split(/\r?\n/).map((l) => l.trim()))
      const missing = EXCLUDES.filter((l) => !have.has(l))
      if (!missing.length) return
      const head = cur && !cur.endsWith('\n') ? cur + '\n' : cur
      await atomicWrite(file, `${head}# 画布笔记：保存时的临时文件、崩溃残留的回收处\n${missing.join('\n')}\n`, { mkdir: true })
    })()
    // 不是仓库、读不到：下次再试，不把失败记住
    p.catch(() => excluded.delete(dir))
    excluded.set(dir, p)
  }
  return p
}

/** 当前分支；还没有提交时也能拿到名字 */
export async function currentBranch(dir: string): Promise<string> {
  try {
    return (await git(dir, ['symbolic-ref', '--short', 'HEAD'])).trim()
  } catch (e) {
    // HEAD 分离（停在 rebase 的半路上、检出了旧提交）：说清是哪样，不给 git 的原话「ref HEAD is not a symbolic ref」
    if (!(e instanceof GitError) || !/not a symbolic ref/.test(e.stderr)) throw e
    throw busyError(stateOf(await gitFiles(dir)).busy ?? 'detached')
  }
}

/** 库里正在进行的 rebase / merge（同步时 pull --rebase 那一会儿 HEAD 是分离的，symbolic-ref 会失败） */
export type GitBusy = 'rebase' | 'merge' | null

/**
 * 分支和是否正在 rebase / merge：git:state 用，同步途中也不抛错。
 * rebase 时 HEAD 分离，分支名从 rebase-merge/head-name（或 rebase-apply/head-name）读；别的分离 HEAD（检出了某个提交）分支是 null。
 */
export async function headState(dir: string): Promise<{ branch: string | null; busy: GitBusy }> {
  const { busy, rebaseDir } = stateOf(await gitFiles(dir))
  let branch: string | null
  try {
    branch = (await git(dir, ['symbolic-ref', '-q', '--short', 'HEAD'])).trim()
  } catch (e) {
    // -q：HEAD 分离时不说话、退出码 1；别的失败照样抛
    if (!(e instanceof GitError) || e.stderr.trim()) throw e
    branch = null
  }
  if (branch === null && rebaseDir) {
    const name = await readFile(join(rebaseDir, 'head-name'), 'utf8').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return ''
      throw e
    })
    branch = name.trim().replace(/^refs\/heads\//, '') || null
  }
  return { branch, busy }
}


// ---------- 同步停在半路（task-c4nmt）：认出来、拦住提交、修回同步前 ----------
//
// 2026-11-27 那台 Mac：同步的 git rebase 被 60 秒的上限杀在 87 步的第 2 步（正在写一个 30 多 MB 的动图），库停在半路：
// HEAD 分离，后面 35 个文件还没写出来，写了一半的那个留在文件夹里。之后自动提交、画布今日照常往分离的 HEAD 上提交，
// 把半截文件和「消失」当成用户的改动收进去；下一次同步一到 symbolic-ref 就报错，再也同步不上。
// 现在：rebase 不限时；同步开始前在 .git 里记一笔（谁在同步、同步前在哪）；库停在 rebase 上时所有提交入口都不提交；
// 认出是同步被打断留下的（记那笔的进程已经没了，或者是 0.5.15 以前没记号的），就先修回同步前再做别的（recover）。

/** 同步正在 rebase 的记号（.git 里，画布笔记、画布今日都看）：谁在同步（进程号和起来的时间，防进程号被别人重用）、正在跑的那个 git */
const MARK = 'canvas-notes-sync.json'
interface SyncMark {
  pid: number
  since: number
  git?: number
  gitSince?: number
  branch: string
  before: string | null
  at: number
}
/** 这个进程起来的时间（毫秒） */
const procSince = Date.now() - process.uptime() * 1000
/** 这个进程里正在同步的库 */
const syncing = new Set<string>()

/** 这个库里 git 自己的几个文件在哪（--git-path：工作副本各有各的）；同一个库问一次就记住 */
interface GitFiles {
  rebaseMerge: string
  rebaseApply: string
  mergeHead: string
  head: string
  index: string
  mark: string
  /** 放分支、标签的 refs/（工作副本共用的那一份） */
  refs: string
}
const filesKnown = new Map<string, GitFiles>()
const GIT_FILES = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'HEAD', 'index', MARK, 'refs']
function toFiles(dir: string, out: string): GitFiles {
  const [rebaseMerge, rebaseApply, mergeHead, head, index, mark, refs] = out
    .trim()
    .split('\n')
    .map((x) => (isAbsolute(x) ? x : join(dir, x)))
  const f = { rebaseMerge: rebaseMerge!, rebaseApply: rebaseApply!, mergeHead: mergeHead!, head: head!, index: index!, mark: mark!, refs: refs! }
  filesKnown.set(dir, f)
  return f
}
async function gitFiles(dir: string): Promise<GitFiles> {
  return filesKnown.get(dir) ?? toFiles(dir, await git(dir, ['rev-parse', ...GIT_FILES.flatMap((p) => ['--git-path', p])]))
}

interface RepoState {
  busy: GitBusy
  rebaseDir: string | null
  /** HEAD 没指着分支（rebase 途中，或者检出了某次旧提交） */
  detached: boolean
}
function stateOf(f: GitFiles): RepoState {
  const rebaseDir = existsSync(f.rebaseMerge) ? f.rebaseMerge : existsSync(f.rebaseApply) ? f.rebaseApply : null
  let head = ''
  try {
    head = readFileSync(f.head, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  return { busy: rebaseDir ? 'rebase' : existsSync(f.mergeHead) ? 'merge' : null, rebaseDir, detached: !!head && !head.startsWith('ref:') }
}

/**
 * 退出软件前那次同步的提交、推用（不靠事件循环）：库停在 rebase、merge 上，或者 HEAD 没指着分支时说是哪样，好的时候是 null
 */
export function busyNowSync(dir: string): GitBusy | 'detached' | null {
  let f = filesKnown.get(dir)
  if (!f) {
    const g = gitEnv()
    f = toFiles(dir, execFileSync(g.file, ['rev-parse', ...GIT_FILES.flatMap((p) => ['--git-path', p])], { cwd: dir, env: g.env, encoding: 'utf8', timeout: 10_000, stdio: 'pipe' }))
  }
  const s = stateOf(f)
  return s.busy ?? (s.detached ? 'detached' : null)
}

/** 库停在 rebase、merge 上，或者 HEAD 没指着分支：提交、同步都先不做，message 是给人看的那句 */
export class GitBusyError extends GitError {
  constructor(
    message: string,
    readonly why: 'syncing' | 'rebase' | 'merge' | 'detached',
  ) {
    super(message, [], '')
  }
}
const busyError = (why: GitBusyError['why']) =>
  new GitBusyError(
    {
      syncing: '正在同步：同步完成后再提交',
      rebase: '库正在变基（rebase，不是画布笔记开始的）：在终端里做完或放弃（git rebase --continue 或 --abort）再提交',
      merge: '库正在合并（merge）：在终端里做完或放弃（git merge --continue 或 --abort）再提交',
      detached: 'HEAD 没指向分支（检出了旧提交）：在终端里切回分支（git switch main）再提交',
    }[why],
    why,
  )

const readText = (p: string) =>
  readFile(p, 'utf8').then(
    (s) => s.trim(),
    (e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? '' : Promise.reject(e)),
  )

/** 这个进程还在不在（进程号被别的进程重用了不算：比起来的时间） */
async function running(pid: number, since: number): Promise<boolean> {
  try {
    process.kill(pid, 0)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return false
    if (code !== 'EPERM') throw e
  }
  if (process.platform === 'win32') return true
  const at = await psField(pid, 'lstart')
  if (!at) return false
  const t = Date.parse(at)
  return Number.isNaN(t) || Math.abs(t - since) < 3_000
}

/**
 * 库停在 rebase 上是哪一种：live 有人正在做（这个进程里正在同步、记号上的进程或那个 git 还在跑），
 * user 用户自己在终端里做的（停在冲突上、交互式的 edit 这些、git am），stuck 同步被打断留下的、该修回去
 */
async function rebaseKind(dir: string, f: GitFiles, rebaseDir: string): Promise<'live' | 'user' | 'stuck'> {
  const raw = await readText(f.mark)
  if (raw) {
    const m = JSON.parse(raw) as SyncMark
    if (m.pid === process.pid && Math.abs(m.since - procSince) < 3_000) return syncing.has(dir) ? 'live' : 'stuck'
    if (m.git && (await running(m.git, m.gitSince ?? 0))) return 'live'
    return (await running(m.pid, m.since)) ? 'live' : 'stuck'
  }
  // 没有记号：0.5.15 及以前的画布笔记被打断留下的，或者是用户自己在终端里 rebase
  if (rebaseDir !== f.rebaseMerge) return 'user'
  if ((await git(dir, ['diff', '--name-only', '--diff-filter=U'])).trim()) return 'user'
  const steps = `${await readText(join(rebaseDir, 'done'))}\n${await readText(join(rebaseDir, 'git-rebase-todo'))}`
  if (steps.split('\n').some((l) => l.trim() && !l.startsWith('#') && !/^(pick|p) /.test(l))) return 'user'
  // 刚刚还在动：可能有人正在做（旧版本的画布笔记、终端），过一会儿再看
  if (Date.now() - (await stat(rebaseDir)).mtimeMs < 60_000) return 'live'
  return 'stuck'
}

/**
 * 提交入口（commitAll、commitPending、commitPaths、revert、revertPaths）先过这一关，在提交队里调：
 * 库停在同步被打断的 rebase 上就先修回同步前（recover），别的 rebase、merge、HEAD 分离一律不提交（GitBusyError），
 * 不往分离的 HEAD 上记、更不把 rebase 写了一半的文件当改动收进去
 */
export async function ensureReady(dir: string): Promise<void> {
  const f = await gitFiles(dir)
  const s = stateOf(f)
  if (!s.busy && !s.detached) return
  if (s.busy === 'rebase') {
    const kind = await rebaseKind(dir, f, s.rebaseDir!)
    if (kind === 'stuck') return void (await recoverNow(dir, f, s.rebaseDir!))
    throw busyError(kind === 'live' ? 'syncing' : 'rebase')
  }
  throw busyError(s.busy ?? 'detached')
}

export interface Recovered {
  kind: 'recovered'
  /** 修之前的样子都记在这下面：head（卡住时的 HEAD）、orig（同步前）、onto（远程那头）、worktree（卡住时的工作区，含没提交的） */
  backup: string
  /** 换回同步前那份的文件：没写出来的、写了一半的、卡住期间不见了的 */
  restored: string[]
  /** 卡住期间真改了的，留下了（和同步前的合在一起） */
  kept: string[]
  /** 卡住期间改了、和同步前合不到一起的：同步前那份留在原处，卡住期间那份另存在这些冲突副本里 */
  copies: string[]
  /** 修好后分支指着的提交 */
  head: string
}

/**
 * 打开库时（画布笔记、画布今日）先看一眼：库停在同步被打断的 rebase 上就修回同步前（见 recoverNow）。
 * 没停在半路返回 null；别人正在同步、或是用户自己在终端里 rebase 的返回 busy 和那句话，什么都不动
 */
export function recover(dir: string): Promise<Recovered | { kind: 'busy'; message: string } | null> {
  return withCommitLock(dir, async () => {
    const f = await gitFiles(dir)
    const s = stateOf(f)
    if (s.busy !== 'rebase') return null
    const kind = await rebaseKind(dir, f, s.rebaseDir!)
    if (kind === 'stuck') return recoverNow(dir, f, s.rebaseDir!)
    return { kind: 'busy', message: busyError(kind === 'live' ? 'syncing' : 'rebase').message }
  })
}

/** HEAD 的 reflog 里这次 rebase 最后做成的那一步（「rebase (pick): …」）；这次 rebase 还没动过 HEAD、没有 reflog 时是 null */
async function lastRebaseStep(dir: string): Promise<string | null> {
  let out: string
  try {
    out = await git(dir, ['reflog', 'show', '--format=%H%x1f%gs', '-n', '2000', 'HEAD'])
  } catch (e) {
    if (e instanceof GitError) return null
    throw e
  }
  for (const line of out.split('\n')) {
    const [hash, what = ''] = line.split('\x1f')
    if (!what.startsWith('rebase')) continue
    return /^rebase \((finish|abort)\)/.test(what) ? null : hash!
  }
  return null
}

/** git diff --raw / log --raw 加 -z 的输出 → 每一条：旧、新的模式和对象号，状态，路径 */
function parseRaw(out: string): { srcMode: string; dstMode: string; src: string; dst: string; status: string; path: string }[] {
  const items: ReturnType<typeof parseRaw> = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const head = parts[i]!.replace(/^\n+/, '')
    if (!head.startsWith(':')) continue
    const [srcMode, dstMode, src, dst, status] = head.slice(1).split(' ') as [string, string, string, string, string]
    items.push({ srcMode, dstMode, src, dst, status: status[0]!, path: parts[++i]! })
  }
  return items
}

/** 这个对象（前 n 个字节，不给是整个）的 sha1：一边读一边算，几百 MB 的视频也不整个读进内存 */
function blobDigest(dir: string, sha: string, n = Infinity): Promise<string> {
  return new Promise((resolve, reject) => {
    const g = gitEnv()
    const child = spawn(g.file, ['cat-file', 'blob', sha], { cwd: dir, env: g.env, stdio: ['ignore', 'pipe', 'ignore'] })
    const h = createHash('sha1')
    let left = n
    let done = false
    const finish = () => {
      done = true
      resolve(h.digest('hex'))
    }
    child.stdout.on('data', (b: Buffer) => {
      if (done) return
      const take = b.subarray(0, Math.min(b.length, left))
      h.update(take)
      left -= take.length
      if (left <= 0) {
        finish()
        child.kill()
      }
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (done) return
      if (code === 0) finish()
      else reject(new GitError(`git cat-file 失败：读不出 ${sha}`, ['cat-file', 'blob', sha], ''))
    })
  })
}

const NO_OBJECT = /^0+$/

/**
 * 修回同步前：库停在被打断的 rebase 上（HEAD 分离、文件写了一半、后面的没写出来，上面可能又被自动提交了几次）。
 *
 * 1. 先把现在的样子都记下来，什么都不丢：卡住时的工作区（含没提交的）拍成一次提交，连同卡住时的 HEAD、同步前（orig-head）、
 *    远程那头（onto）记进 refs/canvas-notes/stuck-<时间>/ 下面，用 git log 这几个名字随时找得回来。
 * 2. 以同步前（orig-head）为底，看卡住期间（rebase 最后做成的那一步 → 现在的工作区）每个变了的文件：
 *    - 不见了（删了、没写出来）、内容是历史里某一版或某一版的开头（rebase 写出来的、写了一半的）、还在冲突里的：用同步前那份；
 *    - 真改了的：同步前那份和卡住时看到的一样就用改了的，不一样就三方合（底是卡住时看到的那份），合不上的同步前那份留在原处、
 *      改了的那份另存成冲突副本。宁可把真删的文件找回来，也不丢。
 * 3. 有卡住期间的改动就在同步前那次上面再记一次提交；工作区换成这个样子（只动不一样的文件，拍完之后又有人改了就不动、报错），
 *    分支指回去，rebase 的状态清掉（rebase --quit，不 reset --hard），记号删掉。之后照常同步一次就和远程合上了。
 * 中途又被打断：rebase 的状态还在，下次再修一遍，结果一样。
 */
async function recoverNow(dir: string, f: GitFiles, rebaseDir: string): Promise<Recovered> {
  const orig = await readText(join(rebaseDir, 'orig-head'))
  const onto = await readText(join(rebaseDir, 'onto'))
  const headName = await readText(join(rebaseDir, 'head-name'))
  if (!orig || !headName.startsWith('refs/heads/')) throw new GitError('库正在变基，认不出同步前的分支：没有改动这个库，在终端里 git rebase --abort 后再试', [], '')
  const branch = headName.slice('refs/heads/'.length)
  const stuckHead = await revParse(dir, 'HEAD')
  const markText = await readText(f.mark)
  const mark = markText ? (JSON.parse(markText) as SyncMark) : null
  await ensureExcludes(dir)
  const snap = `${f.index}.cn-recover`
  const build = `${f.index}.cn-recover-tree`
  try {
    // 1. 拍下现在的工作区（从现在的暂存区抄一份再 add -A：没改的文件不用再读一遍）
    await copyFile(f.index, snap).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? undefined : Promise.reject(e)))
    const inSnap = { env: { GIT_INDEX_FILE: snap } }
    await git(dir, ['add', '-A'], { ...inSnap, timeoutMs: WRITE_MS })
    const wTree = (await git(dir, ['write-tree'], inSnap)).trim()
    const wCommit = (await git(dir, ['commit-tree', wTree, ...(stuckHead ? ['-p', stuckHead] : []), '-m', '同步中断时的工作区（恢复到同步前之前记下的）'])).trim()
    const d = new Date()
    const p2 = (n: number) => String(n).padStart(2, '0')
    const backup = `refs/canvas-notes/stuck-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
    const keep = [`update ${backup}/orig ${orig}`, `update ${backup}/worktree ${wCommit}`, ...(stuckHead ? [`update ${backup}/head ${stuckHead}`] : []), ...(onto ? [`update ${backup}/onto ${onto}`] : [])]
    await git(dir, ['update-ref', '--stdin'], { input: keep.join('\n') + '\n' })

    // 2. 卡住期间变了的文件，一个一个定
    const stuckAt = (await lastRebaseStep(dir)) ?? orig
    const unmerged = new Set((await git(dir, ['ls-files', '-u', '-z'])).split('\0').filter(Boolean).map((l) => l.slice(l.indexOf('\t') + 1)))
    const treeOf = async (rev: string) => {
      const m = new Map<string, { mode: string; sha: string }>()
      for (const e of (await git(dir, ['ls-tree', '-r', '-z', '--full-tree', rev])).split('\0')) {
        const tab = e.indexOf('\t')
        if (tab < 0) continue
        const [mode, , sha] = e.slice(0, tab).split(' ')
        m.set(e.slice(tab + 1), { mode: mode!, sha: sha! })
      }
      return m
    }
    const origTree = await treeOf(orig)
    // 历史里出现过的每一版（同步前那一边、远程那一边，从分开的地方算起）：rebase 写出来的文件都是其中某一版
    const known = new Map<string, Set<string>>()
    const addKnown = (path: string, sha: string) => !NO_OBJECT.test(sha) && (known.get(path) ?? known.set(path, new Set()).get(path)!).add(sha)
    const fork = onto ? await git(dir, ['merge-base', orig, onto]).then((s) => s.trim(), () => '') : ''
    const ranges = fork ? [`${fork}..${orig}`, `${fork}..${onto}`] : [orig, ...(onto ? [onto] : [])]
    for (const r of parseRaw(await git(dir, ['log', '--format=', '--raw', '--no-renames', '--no-abbrev', '-z', ...ranges]))) {
      addKnown(r.path, r.src)
      addKnown(r.path, r.dst)
    }
    for (const [path, e] of origTree) addKnown(path, e.sha)
    if (onto) for (const [path, e] of await treeOf(onto)) addKnown(path, e.sha)
    const sizes = new Map<string, number>()
    /** 写了一半的：比它长的那几版，开头是不是就是它 */
    const isPartOfKnown = async (path: string, sha: string): Promise<boolean> => {
      const versions = known.get(path)
      if (!versions) return false
      if (versions.has(sha)) return true
      const ask = [sha, ...versions].filter((v) => !sizes.has(v))
      if (ask.length) {
        const out = await git(dir, ['cat-file', '--batch-check=%(objectname) %(objectsize)'], { input: ask.join('\n') + '\n' })
        for (const l of out.trim().split('\n')) {
          const [obj, size] = l.split(' ')
          sizes.set(obj!, size && /^\d+$/.test(size) ? Number(size) : 0)
        }
      }
      const size = sizes.get(sha) ?? 0
      const longer = [...versions].filter((v) => (sizes.get(v) ?? 0) > size)
      if (!longer.length) return false
      const mine = await blobDigest(dir, sha)
      for (const v of longer) if ((await blobDigest(dir, v, size)) === mine) return true
      return false
    }

    /**
     * 卡住时（stuckAt）到 to 之间变了的文件一个一个定，在同步前那次上面搭出一棵树。提交用卡住时的 HEAD 搭（卡住期间提交了的），
     * 工作区用拍下来的工作区搭（再加上没提交的）：没提交的改完照旧是没提交的，画布今日、自动提交照常各提交各的
     */
    const decide = async (to: string) => {
      const kept: { path: string; code: string }[] = []
      const copies: string[] = []
      const put: string[] = []
      for (const c of parseRaw(await git(dir, ['diff', '--raw', '--no-renames', '--no-abbrev', '-z', stuckAt, to]))) {
        const o = origTree.get(c.path)
        if (unmerged.has(c.path) || c.status === 'D' || (await isPartOfKnown(c.path, c.dst))) continue
        const at = c.status === 'A' ? null : c.src
        if (!o || o.sha === at) {
          put.push(`${c.dstMode} ${c.dst}\t${c.path}`)
          kept.push({ path: c.path, code: o ? ' M' : '??' })
          continue
        }
        // 两边都改了：三方合，底是卡住时看到的那份（日记在旧版上勾掉一条，同步前那份后来又加了几行：都留下）
        const m = at ? await mergeStuck(dir, c.path, at, o.sha, c.dst) : { merged: null, copy: c.dst }
        if (m.merged) {
          put.push(`${o.mode} ${m.merged}\t${c.path}`)
          kept.push({ path: c.path, code: ' M' })
        }
        if (m.copy) {
          const slash = c.path.lastIndexOf('/')
          let copy = ''
          for (let n = 1; !copy || origTree.has(copy) || copies.includes(copy); n++) copy = c.path.slice(0, slash + 1) + conflictCopyName(c.path.slice(slash + 1), d, n)
          put.push(`${c.dstMode} ${m.copy}\t${copy}`)
          copies.push(copy)
          kept.push({ path: copy, code: '??' })
        }
      }
      let tree = (await git(dir, ['rev-parse', `${orig}^{tree}`])).trim()
      if (put.length) {
        const inBuild = { env: { GIT_INDEX_FILE: build } }
        await git(dir, ['read-tree', orig], inBuild)
        await git(dir, ['update-index', '-z', '--add', '--index-info'], { ...inBuild, input: put.join('\0') + '\0' })
        tree = (await git(dir, ['write-tree'], inBuild)).trim()
        await rm(build, { force: true })
      }
      return { tree, kept, copies }
    }
    const done = stuckHead && stuckHead !== stuckAt ? await decide(stuckHead) : null
    const head = done?.kept.length ? (await git(dir, ['commit-tree', done.tree, '-p', orig, '-m', `同步中断时的提交：${describeChanges(done.kept)}`])).trim() : orig
    const work = await decide(wTree)

    // 3. 换回同步前那份的：工作区里会变、最后是同步前那份的（没写出来的、写了一半的、卡住期间不见了的）
    const mine = new Set(work.kept.map((k) => k.path))
    const restored = (await git(dir, ['diff', '--name-only', '--no-renames', '-z', wTree, work.tree])).split('\0').filter((p) => p && origTree.has(p) && !mine.has(p))
    // 工作区换成修好的样子：只动和拍下来时不一样的文件；拍完之后又被改了的，git 不覆盖、报错，下次再修。
    // 暂存区换成修好的那次提交（一棵树的 read-tree -m：内容一样的照用拍下来时的文件信息，不用再读一遍）
    await git(dir, ['read-tree', '-m', '-u', wTree, work.tree], { ...inSnap, timeoutMs: 0 })
    await git(dir, ['read-tree', '-m', head], inSnap)
    await moveStaleLocks(f, mark)
    await takeIndex(snap, f.index)
    await git(dir, ['update-ref', '-m', '修回同步前', `refs/heads/${branch}`, head])
    await git(dir, ['rebase', '--quit'])
    await git(dir, ['symbolic-ref', '-m', '修回同步前', 'HEAD', `refs/heads/${branch}`])
    await rm(f.mark, { force: true })
    return { kind: 'recovered', backup, restored, kept: work.kept.filter((k) => !work.copies.includes(k.path)).map((k) => k.path), copies: work.copies, head }
  } finally {
    await rm(snap, { force: true })
    await rm(build, { force: true })
  }
}

/**
 * 卡住期间改了、同步前那份也和卡住时看到的不一样的文件：三方合（base 卡住时看到的，ours 同步前的，theirs 卡住期间改的）。
 * 笔记（.md）、白板笔迹（.ink）用同步时合并的那一套（@cn/format mergeVaultText：按段、按笔画）；别的文字文件 git merge-file。
 * merged 是合好的对象号（同一处两边都改了的地方留同步前那份）；copy 是要另存成冲突副本的对象号（卡住期间那一版），合得干净时没有
 */
async function mergeStuck(dir: string, path: string, base: string, ours: string, theirs: string): Promise<{ merged: string | null; copy: string | null }> {
  const blob = (text: string) => git(dir, ['hash-object', '-w', '--stdin'], { input: text }).then((s) => s.trim())
  if (/\.(md|ink)$/i.test(path)) {
    const [b, o, t] = await Promise.all([base, ours, theirs].map((x) => git(dir, ['cat-file', 'blob', x])))
    const r = mergeVaultText(path, b!, t!, o!, 'remote')!
    return { merged: await blob(r.text), copy: r.copy === null ? null : await blob(r.copy) }
  }
  const merged = await git(dir, ['merge-file', '--object-id', ours, base, theirs]).then(
    (s) => s.trim(),
    (e) => (e instanceof GitError ? null : Promise.reject(e)),
  )
  return merged ? { merged, copy: null } : { merged: null, copy: theirs }
}

/**
 * 同步的 git 被直接杀掉（断电、强制退出，SIGKILL 收不到）时留下的锁：index.lock、HEAD.lock、AUTO_MERGE.lock、refs/heads/main.lock
 * 这些一直在，之后谁都写不了暂存区、改不了分支，下一次 rebase 也做不下去。
 * 记号上的进程和那个 git 都已经没了（rebaseKind 认过）、锁是这次同步开始以后才有的，就是它留下的：挪进 .git/cn-stale-locks/<时间>/
 * （不删；也不能留在 refs/ 里改个名，git 会把它当成一个分支来读）。
 * 没有记号（旧版本留下的）不动：照常报「库里留着一个Git锁文件」，交给人
 */
async function moveStaleLocks(f: GitFiles, mark: SyncMark | null): Promise<void> {
  if (!mark) return
  const locks = async (d: string, deep: boolean): Promise<string[]> => {
    const items = await readdir(d, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? [] : Promise.reject(e)))
    const out: string[] = []
    for (const e of items) {
      if (e.isFile() && e.name.endsWith('.lock')) out.push(join(d, e.name))
      else if (deep && e.isDirectory()) out.push(...(await locks(join(d, e.name), true)))
    }
    return out
  }
  const gitDir = dirname(f.head)
  const to = join(gitDir, 'cn-stale-locks', String(Date.now()))
  for (const lock of [...(await locks(gitDir, false)), ...(await locks(f.refs, true))]) {
    const st = await stat(lock).catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e)))
    if (!st || st.mtimeMs < mark.at - 2_000) continue
    const dest = join(to, relative(dirname(gitDir), lock).replace(/[/\\]/g, '__'))
    await mkdir(to, { recursive: true })
    await rename(lock, dest)
  }
}

/** 拍快照用的暂存区换成库的暂存区：占着 index.lock 换（别的 git 正占着就报错，下次再修） */
async function takeIndex(from: string, index: string): Promise<void> {
  const lock = `${index}.lock`
  try {
    await (await open(lock, 'wx')).close()
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new GitError(`git 正占着 ${lock}：等它做完再修`, [], `Unable to create '${lock}': File exists.`)
    throw e
  }
  try {
    await rename(from, lock)
    await rename(lock, index)
  } catch (e) {
    await rm(lock, { force: true })
    throw e
  }
}

export interface FileStatus {
  path: string
  /** 两个字母的状态，同 git status --porcelain：' M'、'??'、'A ' 等 */
  code: string
  /** 改名（R）、复制（C）的旧路径 */
  from?: string
}

export async function status(dir: string): Promise<FileStatus[]> {
  await ensureExcludes(dir)
  // 不抢 index.lock：界面随时在查状态，抢了锁会让同时进行的提交、撤回失败
  return parseStatus(await git(dir, STATUS_ARGS))
}

export const STATUS_ARGS = ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all']

/** git status --porcelain=v1 -z 的输出 → 每个文件的状态 */
export function parseStatus(out: string): FileStatus[] {
  const items: FileStatus[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!
    if (!p) continue
    const code = p.slice(0, 2)
    // 改名时下一段是旧路径
    if (code[0] === 'R' || code[0] === 'C') items.push({ path: p.slice(3), code, from: parts[++i]! })
    else items.push({ path: p.slice(3), code })
  }
  return items
}

/** 别的 git 进程正占着 index.lock */
export const isLocked = (e: unknown) => e instanceof GitError && /index\.lock|Unable to create .*\.lock|another git process/i.test(e.stderr || e.message)

/**
 * 要写 index 的那一步（add、commit）撞上别的 git 进程正占着 index.lock（终端、编辑器、测试里不带 --no-optional-locks 的
 * git status 都会短暂占着，软件自己两处同时提交也会）：等一下这一步再来，最多 6 次（共约 1.8 秒）。
 * 不等的话 add 已经暂存、commit 却失败，暂存的改动就一直挂着没提交（删文件夹后留下「D 写作/冰岛/.gitkeep」）。
 * 只重来撞锁的那一步：add 成功后整段重来，已经暂存的删除再 add 会报「pathspec did not match」。
 * 锁一直不放（上次 git 崩了留下的）照样报错。
 */
/**
 * add、commit 要把改了的文件整个读一遍、压一遍：库里一下子多了几百 MB（导入、拖进一大堆 PDF）时机器忙的话要好几分钟。
 * 以前用默认的 30 秒：超时杀掉、下一轮（自动提交每 10 分钟）从头再来，永远做不完、风扇一直转（2026-11-26 导入卡死）
 */
const WRITE_MS = 20 * 60_000

async function gitLocking(dir: string, args: string[]): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      return await git(dir, args, { timeoutMs: WRITE_MS })
    } catch (e) {
      if (!isLocked(e) || i >= 5) throw e
      await new Promise((r) => setTimeout(r, 120 * (i + 1)))
    }
  }
}

/**
 * 提交这一步：查过有要提交的、到真的 commit 之间，软件里另一处提交（自动提交、「现在提交」、AI 那次）可能已经把它们收进去了，
 * git 这时说「nothing to commit」、退出码不是 0。再看一眼还有没有要提交的：没有了就当没有要提交的（返回 false），还有才照样报错
 */
async function commitStep(dir: string, args: string[], pending: () => Promise<boolean>): Promise<boolean> {
  try {
    await gitLocking(dir, args)
    return true
  } catch (e) {
    if (e instanceof GitError && !(await pending())) return false
    throw e
  }
}

/** 正在占着哪个库的提交队（同一段异步调用里再提交不用再排，免得自己等自己） */
const holding = new AsyncLocalStorage<Set<string>>()
const queues = new Map<string, Promise<void>>()

/**
 * 同一个库的提交排队，同一时刻只有一个在 add / commit / 撤回（2026-11-26「AI 这一轮提交没成功」）：
 * 以前自动提交、AI 这一轮结束时的提交、导入的提交各跑各的，你刚 add 完他就把你的改动一起提交走了，
 * 后面的那个照自己的清单再提交时清单对不上。排队的只是提交这一下（几百毫秒），不是谁的整件事
 */
export function withCommitLock<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const mine = holding.getStore()
  if (mine?.has(dir)) return fn()
  const prev = queues.get(dir) ?? Promise.resolve()
  const run = prev.then(() => holding.run(new Set([...(mine ?? []), dir]), fn))
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  queues.set(dir, tail)
  void tail.then(() => {
    if (queues.get(dir) === tail) queues.delete(dir)
  })
  return run
}

/** 把所有改动提交成一次；没有改动时返回 null */
export function commitAll(dir: string, message: string): Promise<string | null> {
  return withCommitLock(dir, () => commitAllNow(dir, message))
}
async function commitAllNow(dir: string, message: string): Promise<string | null> {
  await ensureReady(dir)
  await ensureExcludes(dir)
  await gitLocking(dir, ['add', '-A'])
  if ((await status(dir)).length === 0) return null
  if (!(await commitStep(dir, ['commit', '-q', '-m', message], async () => (await status(dir)).length > 0))) return null
  return (await git(dir, ['rev-parse', 'HEAD'])).trim()
}

/**
 * 工作区里没提交的都提交，说明按改了什么写：先暂存再看状态，git 才认得出改名（「挪了 1 个文件：a → b」，
 * 不是「新增 1 个文件：b；删除 1 个：a」）。没有要提交的返回 null
 */
export function commitPending(dir: string): Promise<string | null> {
  return withCommitLock(dir, () => commitPendingNow(dir))
}
async function commitPendingNow(dir: string): Promise<string | null> {
  await ensureReady(dir)
  await ensureExcludes(dir)
  await gitLocking(dir, ['add', '-A'])
  const st = await status(dir)
  if (!st.length) return null
  if (!(await commitStep(dir, ['commit', '-q', '-m', describeChanges(st)], async () => (await status(dir)).length > 0))) return null
  return (await git(dir, ['rev-parse', 'HEAD'])).trim()
}

export interface Commit {
  hash: string
  date: string
  subject: string
  files: { path: string; added: number; removed: number }[]
}

/**
 * 软件自己的文件（CN-116）：清单在 @cn/format 的 app-files.ts（扫库也用这一份）。`.canvas-notes/` 下面的全部（首页、左栏、置顶、对话、字幕）、
 * 画布今日的 `.canvas-tasks/`、画布订阅的 `.canvas-feeds/`、各文件夹的 `.首页.json` 和 `.首页模板.json`、空文件夹的 `.gitkeep`，
 * 还有一切 . 开头的（.DS_Store、.obsidian/……）。提交说明不写它们，历史默认不列。白板笔迹（附件/<白板>/笔迹.ink）是用户写的，不算
 */
export function isInternalPath(p: string): boolean {
  return isHiddenPath(p)
}

/**
 * 读历史时排除的路径（git 自己跳过只动了这些的提交，「最近100次」全是用户的改动；混着的提交只列用户的文件）。
 * `.gitkeep` 不排除：新建文件夹那次只有它，历史里列成「课程/ecpc/」一行。别的 . 开头的：. 开头的文件夹里的全部、.DS_Store
 * （pathspec 写不出「. 开头但不是 .gitkeep」，.gitignore 这种单个的隐藏文件照列）
 */
export const HIDE_INTERNAL = [
  '.',
  ...APP_DIRS.map((d) => `:(exclude)${d}`),
  ...APP_FILE_NAMES.filter((n) => n !== '.gitkeep').map((n) => `:(exclude)*/${n}`),
  ':(exclude).*/*',
  ':(exclude)*/.*/*',
  ':(exclude).DS_Store',
  ':(exclude)*/.DS_Store',
]

/** rev：从哪次提交往前数（不给是 HEAD）；paths：只看这些路径（git 的 pathspec，比如 HIDE_INTERNAL） */
export async function log(dir: string, limit = 50, rev?: string, paths?: readonly string[]): Promise<Commit[]> {
  if (rev !== undefined && !/^[0-9a-f]{7,40}$/.test(rev)) throw new Error('提交号不对')
  let out: string
  try {
    out = await git(dir, ['log', `-n${limit}`, '--format=%x1e%H%x1f%aI%x1f%s', '--numstat', '-z', ...(rev ? [rev] : []), ...(paths ? ['--', ...paths] : [])])
  } catch (e) {
    // 还没有任何提交
    if (e instanceof GitError && /does not have any commits|bad default revision/.test(e.stderr)) return []
    throw e
  }
  const commits: Commit[] = []
  for (const rec of out.split('\x1e')) {
    if (!rec.trim()) continue
    // 用了 -z 之后头一行以 \0 结尾
    const nl = rec.search(/[\0\n]/)
    const head = nl === -1 ? rec : rec.slice(0, nl)
    const [hash, date, subject] = head.split('\x1f') as [string, string, string]
    const files: Commit['files'] = []
    const rest = nl === -1 ? '' : rec.slice(nl + 1)
    const parts = rest.split('\0')
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i]!.trimStart().match(/^(\d+|-)\t(\d+|-)\t(.*)$/)
      if (!m) continue
      // 挪了、改了名的：-z 下这一条路径是空的，后面跟着旧路径、新路径两段；记新路径
      let path = m[3]!
      if (!path) {
        path = parts[i + 2] ?? ''
        i += 2
      }
      if (path) files.push({ path, added: m[1] === '-' ? 0 : Number(m[1]), removed: m[2] === '-' ? 0 : Number(m[2]) })
    }
    commits.push({ hash, date, subject, files })
  }
  return commits
}

export async function hasRemote(dir: string): Promise<boolean> {
  return (await git(dir, ['remote'])).trim() !== ''
}

/** 第一个远程仓库的名字和地址；没有远程时是 null */
export async function remote(dir: string): Promise<{ name: string; url: string } | null> {
  const name = (await git(dir, ['remote'])).trim().split('\n')[0]
  if (!name) return null
  return { name, url: (await git(dir, ['remote', 'get-url', name])).trim() }
}

/** 设远程仓库地址：已有就改第一个，没有就加一个叫 origin 的。只改本机配置，不联网 */
export async function setRemote(dir: string, url: string): Promise<void> {
  const u = url.trim()
  if (!u || /\s/.test(u) || u.startsWith('-')) throw new Error('远程地址不对')
  const cur = await remote(dir)
  if (cur) await git(dir, ['remote', 'set-url', cur.name, u])
  else await git(dir, ['remote', 'add', 'origin', u])
}

export interface Identity {
  name: string
  email: string
  /** 写在这个库自己的配置里（.git/config），不是全局的 */
  local: boolean
}

/** 读一项配置；没设返回 null（git config --get 没找到时退出码是 1） */
async function configGet(dir: string, key: string, scope: string[] = []): Promise<string | null> {
  try {
    return (await git(dir, ['config', ...scope, '--get', key])).trim() || null
  } catch (e) {
    if (e instanceof GitError) return null
    throw e
  }
}

/** 提交用的署名（全局、系统、库里哪层设的都算）；名字或邮箱缺一样就是 null */
export async function identity(dir: string): Promise<Identity | null> {
  const [name, email, localName, localEmail] = await Promise.all([
    configGet(dir, 'user.name'),
    configGet(dir, 'user.email'),
    configGet(dir, 'user.name', ['--local']),
    configGet(dir, 'user.email', ['--local']),
  ])
  if (!name || !email) return null
  return { name, email, local: !!(localName && localEmail) }
}

/** 给这个库设署名（只写 .git/config，不碰全局） */
export async function setIdentity(dir: string, name: string, email: string): Promise<void> {
  const n = name.trim()
  const m = email.trim()
  if (!n || /[<>\n]/.test(n)) throw new Error('名字不能空着，也不能有尖括号')
  if (!/^[^\s<>@]+@[^\s<>@]+$/.test(m)) throw new Error('邮箱要写成「名字@地方」的样子')
  await git(dir, ['config', '--local', 'user.name', n])
  await git(dir, ['config', '--local', 'user.email', m])
}

/**
 * 这台 Mac 上 git 没有署名（新 Mac 常见：全局、库里都没设）时，所有提交都会报「作者身份未知」。
 * 缺哪样就在这个库里补哪样（fallback 是软件猜的名字和邮箱），返回补了什么；已经有就什么都不做、返回 null
 */
export async function ensureIdentity(dir: string, fallback: { name: string; email: string }): Promise<{ name?: string; email?: string } | null> {
  const [name, email] = await Promise.all([configGet(dir, 'user.name'), configGet(dir, 'user.email')])
  if (name && email) return null
  const set: { name?: string; email?: string } = {}
  if (!name) await git(dir, ['config', '--local', 'user.name', (set.name = fallback.name)])
  if (!email) await git(dir, ['config', '--local', 'user.email', (set.email = fallback.email)])
  return set
}

/** 只动了软件自己的文件时，这一处的人话（「改了左栏设置」「改了「ecp」的首页」「新建文件夹：课程/ecpc」） */
function internalSay(f: FileStatus): string {
  const p = f.path
  const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
  const last = dir.slice(dir.lastIndexOf('/') + 1)
  const base = p.slice(p.lastIndexOf('/') + 1)
  if (base === '.gitkeep') return f.code.includes('D') ? `删了文件夹：${dir}` : `新建文件夹：${dir}`
  if (base === '.首页.json') return `改了「${last}」的首页`
  if (base === '.首页模板.json') return `改了「${last}」的首页模板`
  if (p === '.canvas-notes/左栏.json') return '改了左栏设置'
  if (p === '.canvas-notes/置顶.json') return '改了置顶'
  if (p === '.canvas-notes/首页.json') return '改了首页'
  if (p === '.canvas-notes/anki.json') return '记了送进Anki的疑惑'
  if (p.startsWith('.canvas-notes/对话/')) return '存了AI对话'
  if (p.startsWith('.canvas-notes/字幕/')) return '存了字幕'
  if (p.startsWith('.canvas-tasks/提醒/')) return '记了提醒'
  if (p.startsWith('.canvas-feeds/')) return '同步了订阅和已读'
  return '改了软件设置'
}

/**
 * 提交说明：「更新 3 个文件：所思所想、旅行、收件箱/2026-11-15 1403」；新加的写「新增」，删掉的写「删除」，
 * 挪走的（这边删了、别处新加了同名的）写「挪了 1 个：删测/丁 → 写作/丁」；几样都有时按 更新、新增、挪了、删除 分开写，
 * 第一样写「个文件」（「更新 2 个文件：甲、乙；删除 1 个：丙」）。
 * 软件自己的文件（isInternalPath）不写进说明、不算个数；只动了它们时写人话「改了左栏设置」（CN-116）
 */
export function describeChanges(all: FileStatus[]): string {
  const files = all.filter((f) => !isInternalPath(f.path))
  if (!files.length) return [...new Set(all.map(internalSay))].join('；')
  const name = (p: string) => p.replace(/\.md$/i, '')
  const list = (fs: string[]) => fs.slice(0, 3).join('、') + (fs.length > 3 ? ' 等' : '')
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
  const isNew = (f: FileStatus) => f.code === '??' || f.code[0] === 'A'
  const gone = files.filter((f) => f.code.includes('D'))
  const added = files.filter((f) => !f.code.includes('D') && isNew(f))
  // 挪走：这边删了、别处新加了同名的（或者 git 自己认出的改名）
  const moves: string[] = files.filter((f) => f.code[0] === 'R' && f.from).map((f) => `${name(f.from!)} → ${name(f.path)}`)
  const paired = new Set<FileStatus>()
  for (const g of gone) {
    const to = added.find((a) => !paired.has(a) && base(a.path) === base(g.path))
    if (!to) continue
    paired.add(g).add(to)
    moves.push(`${name(g.path)} → ${name(to.path)}`)
  }
  const groups: [string, string[]][] = [
    ['更新', files.filter((f) => !f.code.includes('D') && !isNew(f) && f.code[0] !== 'R').map((f) => name(f.path))],
    ['新增', added.filter((f) => !paired.has(f)).map((f) => name(f.path))],
    ['挪了', moves],
    ['删除', gone.filter((f) => !paired.has(f)).map((f) => name(f.path))],
  ]
  return groups
    .filter(([, fs]) => fs.length)
    .map(([what, fs], i) => `${what} ${fs.length} 个${i === 0 ? '文件' : ''}：${list(fs)}`)
    .join('；')
}

/** 从 since 起的提交数 */
export async function countCommitsSince(dir: string, since: Date): Promise<number> {
  try {
    return Number((await git(dir, ['rev-list', '--count', `--since=${since.toISOString()}`, 'HEAD'])).trim())
  } catch (e) {
    if (e instanceof GitError && /unknown revision|ambiguous argument 'HEAD'/.test(e.stderr)) return 0
    throw e
  }
}

export type SyncResult =
  | { kind: 'no-remote' }
  /** 远程和本地改了同一处，已经退回同步前的样子 */
  | { kind: 'conflict'; message: string }
  | { kind: 'ok'; committed: string | null; pulled: number; pushed: boolean }

export type PullResult = { kind: 'no-remote' } | { kind: 'conflict'; message: string } | { kind: 'ok'; committed: string | null; pulled: number }

export interface PullOptions extends GitOptions {
  /**
   * rebase 停在冲突上时，按行合不了的文件再试一次（白板笔迹 .ink 按编号合，@cn/format 的 mergeVaultText）：
   * base 是共同的祖先，remote 是远程那边（rebase 里的 ours），local 是本机正在重放的那次提交（theirs）；返回合好的字，合不了给 null
   */
  resolve?(path: string, base: string, remote: string, local: string): string | null
}

/** rebase 停在冲突上：每个冲突的文件交给 resolve，全合好了就接着 rebase；有一个合不了返回 false（调用的修回同步前） */
async function resolveRebase(dir: string, resolve: NonNullable<PullOptions['resolve']>, signal?: AbortSignal): Promise<boolean> {
  // 一次 rebase 重放好几次提交，每一次都可能停一下；有限次数，不会一直转
  for (let round = 0; round < 200; round++) {
    const files = (await git(dir, ['diff', '--name-only', '--diff-filter=U', '-z'])).split('\0').filter(Boolean)
    if (!files.length) return false
    const merged: [string, string][] = []
    for (const f of files) {
      const stage = (n: number) => git(dir, ['show', `:${n}:${f}`]).catch((e) => (e instanceof GitError ? null : Promise.reject(e)))
      const [base, remote, local] = await Promise.all([stage(1), stage(2), stage(3)])
      const text = remote !== null && local !== null ? resolve(f, base ?? '', remote, local) : null
      if (text === null) return false
      merged.push([f, text])
    }
    for (const [f, text] of merged) await atomicWrite(join(dir, f), text)
    await git(dir, ['add', '--', ...files])
    try {
      await git(dir, ['rebase', '--continue'], { timeoutMs: 0, env: { GIT_EDITOR: 'true' }, ...(signal ? { signal } : {}) })
      return true
    } catch (e) {
      if (!(e instanceof GitError)) throw e
      // 下一次提交又停在冲突上：接着合
    }
  }
  return false
}

/** 联网那几步（fetch、push）多久一点进度都没有算卡住：传几百 MB 时进度一直在动，不设总时长 */
export const NET_IDLE_MS = 3 * 60_000
const net = (o: PullOptions): GitOptions => ({ timeoutMs: o.timeoutMs ?? 0, idleMs: o.idleMs ?? NET_IDLE_MS, ...(o.signal ? { signal: o.signal } : {}) })

/** 同一个库的同步排队（自动同步、点「同步」、打开时先拉撞在一起时）：一个做完再做下一个 */
const syncQueues = new Map<string, Promise<unknown>>()
function oneSyncAtATime<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const run = (syncQueues.get(dir) ?? Promise.resolve()).then(fn, fn)
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  syncQueues.set(dir, tail)
  void tail.then(() => syncQueues.get(dir) === tail && syncQueues.delete(dir))
  return run
}

/**
 * 把本机的提交 rebase 到远程那头上（拉、同步都走这里）。在提交队里做：这一会儿软件里别的提交都等着，不往分离的 HEAD 上记。
 * 开始前在 .git 里记一笔（谁在同步、同步前在哪、正在跑的那个 git）：画布今日、下次打开时认得出这是正在做的还是被打断留下的。
 * rebase 本机做，不限时（半路杀掉库就停在一半）。停在冲突上先交给 resolve 合；合不了、或者 rebase 出了别的错，修回同步前
 * （recoverNow：同步前的提交、rebase 途中又改了的都留下），修不回来照实报，不吞。
 * 被 signal 停下（退出软件）：不在这里修，留给下次打开时修（记号上的进程那时已经没了）
 */
async function rebaseOnto(dir: string, upstream: string, branch: string, opts: PullOptions): Promise<{ kind: 'conflict'; message: string } | null> {
  return withCommitLock(dir, async () => {
    const f = await gitFiles(dir)
    const mark: SyncMark = { pid: process.pid, since: procSince, branch, before: await revParse(dir, 'HEAD'), at: Date.now() }
    await atomicWrite(f.mark, JSON.stringify(mark))
    syncing.add(dir)
    try {
      try {
        await git(dir, ['rebase', upstream], {
          timeoutMs: 0,
          env: { GIT_EDITOR: 'true' },
          ...(opts.signal ? { signal: opts.signal } : {}),
          onSpawn: (pid) => atomicWriteSync(f.mark, JSON.stringify({ ...mark, git: pid, gitSince: Date.now() })),
        })
      } catch (e) {
        if (!(e instanceof GitError) || opts.signal?.aborted) throw e
        const conflict = (await git(dir, ['diff', '--name-only', '--diff-filter=U'])).trim() !== ''
        if (!(conflict && opts.resolve && (await resolveRebase(dir, opts.resolve, opts.signal)))) {
          const rebaseDir = stateOf(f).rebaseDir
          if (rebaseDir) {
            try {
              await recoverNow(dir, f, rebaseDir)
            } catch (er) {
              throw new GitError(`同步中断，没能恢复到同步前：${String((er as Error).message).replace(/^git \w+ 失败：/, '')}`, ['rebase', upstream], (er as GitError).stderr ?? '')
            }
          }
          if (conflict) return { kind: 'conflict', message: e.message }
          throw new GitError(`同步中断，已恢复到同步前：${e.message.replace(/^git \w+ 失败：/, '')}`, e.args, e.stderr)
        }
      }
      return null
    } finally {
      syncing.delete(dir)
      // 库不在 rebase 上了（做完了、修回去了、根本没开始）：记号不留，免得以后用户自己在终端里 rebase 时被当成同步留下的
      if (!stateOf(f).rebaseDir) await rm(f.mark, { force: true })
    }
  })
}

/**
 * 拉：先把本地改动提交，再取远程、rebase 到远程上（不推）。打开库时先拉一次（设置 › Git和同步）用它，同步也是先走这一步。
 * 库停在上次被打断的同步上：先修回同步前（ensureReady）再拉。rebase 冲突时先交给 resolve（给了的话）合；还是合不了就修回拉之前，交给用户处理。
 * opts.timeoutMs 只管联网那几步的总时长（默认不限），卡住看的是 idleMs（默认 3 分钟没有进度）；本机的 rebase 不限时
 */
export function pull(dir: string, opts: PullOptions = {}): Promise<PullResult & { remote?: string; branch?: string; remoteHead?: string | null; before?: string | null }> {
  return oneSyncAtATime(dir, () => pullNow(dir, opts))
}
async function pullNow(dir: string, opts: PullOptions): Promise<PullResult & { remote?: string; branch?: string; remoteHead?: string | null; before?: string | null }> {
  // 排在前一次后面、轮到时已经被停下（退出软件）：不开始
  opts.signal?.throwIfAborted()
  if (!(await hasRemote(dir))) return { kind: 'no-remote' }
  await withCommitLock(dir, () => ensureReady(dir))
  const st = await status(dir)
  const committed = st.length ? await commitAll(dir, describeChanges(st)) : null
  const branch = await currentBranch(dir)
  const remote = (await git(dir, ['remote'])).trim().split('\n')[0]!
  const before = await revParse(dir, 'HEAD')

  await git(dir, ['fetch', '--progress', remote], net(opts))
  const remoteHead = await revParse(dir, `${remote}/${branch}`)
  let pulled = 0
  if (remoteHead) {
    pulled = Number((await git(dir, ['rev-list', '--count', `HEAD..${remote}/${branch}`])).trim())
    if (pulled > 0) {
      opts.signal?.throwIfAborted()
      const r = await rebaseOnto(dir, `${remote}/${branch}`, branch, opts)
      if (r) return r
    }
  }
  return { kind: 'ok', committed, pulled, remote, branch, remoteHead, before }
}

/**
 * 同步：先把本地改动提交，再 pull --rebase，再 push。
 * rebase 冲突时先交给 resolve 合（pull 那里）；合不了修回同步前，交给用户处理。
 * 推的是分支本身（refs/heads/<分支>），推之前再看一眼库没停在半路上、HEAD 指着这个分支：不往远程推分离的 HEAD
 */
export function sync(dir: string, opts: PullOptions = {}): Promise<SyncResult> {
  return oneSyncAtATime(dir, async () => {
    const p = await pullNow(dir, opts)
    if (p.kind !== 'ok') return p.kind === 'no-remote' ? { kind: 'no-remote' } : { kind: 'conflict', message: p.message }
    const { remote, branch, remoteHead, before } = p as Required<typeof p>
    const local = `refs/heads/${branch}`
    const ahead = remoteHead ? Number((await git(dir, ['rev-list', '--count', `${remote}/${branch}..${local}`])).trim()) : before ? 1 : 0
    if (ahead > 0) {
      await withCommitLock(dir, () => ensureReady(dir))
      if ((await currentBranch(dir)) !== branch) throw new GitError(`同步途中分支换了（原来是 ${branch}）：这次没推`, [], '')
      await git(dir, ['push', '--progress', '-u', remote, `${local}:${local}`], net(opts))
    }
    return { kind: 'ok', committed: p.committed, pulled: p.pulled, pushed: ahead > 0 }
  })
}

/**
 * 备一份整个库的历史（设置 › Git和同步「每天备份一份到」）：git bundle 打成一个文件，先写临时文件再换名，
 * 写到一半断了也不坏上一份。要找回时 git clone 这个文件就是一个完整的库
 */
export async function bundle(dir: string, file: string): Promise<void> {
  const tmp = tempPathFor(file)
  try {
    await git(dir, ['bundle', 'create', tmp, '--all'], { timeoutMs: 10 * 60_000 })
  } catch (e) {
    await unlinkTemp(tmp)
    throw e
  }
  await finishTemp(tmp, file)
}

async function revParse(dir: string, ref: string): Promise<string | null> {
  try {
    return (await git(dir, ['rev-parse', '--verify', '--quiet', ref])).trim() || null
  } catch (e) {
    if (e instanceof GitError) return null
    throw e
  }
}

/** 只提交这几个路径（新建、修改、删除都算）；返回提交号，没有改动返回 null */
export function commitPaths(dir: string, paths: string[], message: string): Promise<string | null> {
  if (!paths.length) return Promise.resolve(null)
  return withCommitLock(dir, () => commitPathsNow(dir, paths, message))
}
async function commitPathsNow(dir: string, paths: string[], message: string): Promise<string | null> {
  await ensureReady(dir)
  await ensureExcludes(dir)
  // 已经暂存了删除的（文件不在了、index 里也没了）不再 add：add 会报「pathspec did not match」，整次提交失败
  const inIndex = new Set((await git(dir, ['ls-files', '-z', '--', ...paths])).split('\0'))
  const onDisk = await Promise.all(paths.map((p) => stat(join(dir, p)).then(() => true, () => false)))
  const toAdd = paths.filter((p, i) => onDisk[i] || inIndex.has(p))
  if (toAdd.length) await gitLocking(dir, ['add', '-A', '--', ...toAdd])
  const staged = (await git(dir, ['diff', '--cached', '--no-renames', '--name-only', '-z', '--', ...paths])).split('\0').filter(Boolean)
  if (!staged.length) return null
  // 只把真有改动要提交的交给 commit（2026-11-26「AI 这一轮提交没成功」）：清单里已经被别的提交带走的删除——文件不在了、
  // 暂存区和上一次提交里也都没有它——交给 git commit 就是「pathspec did not match any file(s) known to git」，整次失败，
  // 「再提交一次」点几次都一样。staged 是 git 自己给的名字，一定认得
  const pending = async () => (await git(dir, ['status', '--porcelain', '-z', '--', ...staged])).split('\0').some(Boolean)
  if (!(await commitStep(dir, ['commit', '-q', '-m', message, '--', ...staged], pending))) return null
  // 取「最近一次改了这几个文件的提交」，不取 HEAD：提交完到这里之间软件里别处（视频条存字幕全文、自动提交）可能又提交了一次，
  // HEAD 就是别人的那次了，AI 回答下面的改动块、「打开」、撤回会指到别人那次上
  return (await git(dir, ['log', '-1', '--format=%H', '--', ...staged])).trim()
}

export interface RevertOptions {
  /** 提交说明（不给是「撤回」+ 原来那次的说明，比如「撤回AI：加一行」） */
  message?: string
  /**
   * 按行合不了的文件再试一次：base 是要撤回的那次提交里的样子，ours 是现在的，theirs 是那次提交之前的；
   * 返回合好的字，合不了给 null
   */
  resolve?(base: string, ours: string, theirs: string, path: string): string | null
  /** 还是合不了时报的那句（files 是合不了的文件） */
  conflict?(files: string[]): string
}

/** 撤回一次提交：再做一次反向提交，返回新的提交号。合不了就退回撤回之前，什么都不动 */
export function revert(dir: string, hash: string, o: RevertOptions = {}): Promise<string> {
  return withCommitLock(dir, () => revertNow(dir, hash, o))
}
async function revertNow(dir: string, hash: string, o: RevertOptions): Promise<string> {
  if (!/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('提交号不对')
  await ensureReady(dir)
  const fail = async (files: string[]) => {
    // 退回撤回之前没成功（以前吞掉，库就一直停在撤回的半路上）：照实报
    try {
      await git(dir, ['revert', '--abort'], { timeoutMs: 0 })
    } catch (e) {
      if (!(e instanceof GitError)) throw e
      return new GitError(`撤回不了，退回撤回之前也没成功：${e.message.replace(/^git \w+ 失败：/, '')}`, e.args, e.stderr)
    }
    return new Error(o.conflict?.(files) ?? '撤回不了：那之后这几处又被改过了，需要手动处理。')
  }
  // 不给说明：用中文「撤回」接上原来那次的说明（AI、剪藏、导入、视频的撤回都走这里；git 自己的是英文「Revert "…"」）
  const message = o.message ?? `撤回${(await git(dir, ['log', '-1', '--format=%s', hash])).trim()}`
  try {
    if (!o.resolve) {
      // 不用按字合并的：照旧一步撤回（git 要求暂存区干净，不会把别的东西带进来），再把说明换成中文
      await git(dir, ['revert', '--no-edit', hash], { timeoutMs: 0 })
    } else await git(dir, ['revert', '--no-commit', hash], { timeoutMs: 0 })
  } catch (e) {
    if (!(e instanceof GitError)) throw e
    const files = (await git(dir, ['diff', '--name-only', '--diff-filter=U', '-z'])).split('\0').filter(Boolean)
    if (!o.resolve || !files.length) throw await fail(files)
    const merged: [string, string][] = []
    for (const f of files) {
      const stage = (n: number) => git(dir, ['show', `:${n}:${f}`]).catch(() => null)
      const [base, ours, theirs] = await Promise.all([stage(1), stage(2), stage(3)])
      const text = base !== null && ours !== null && theirs !== null ? o.resolve(base, ours, theirs, f) : null
      if (text === null) throw await fail(files)
      merged.push([f, text])
    }
    for (const [f, text] of merged) await atomicWrite(join(dir, f), text)
    await git(dir, ['add', '--', ...files])
  }
  await git(dir, o.resolve ? ['commit', '-q', '-m', message] : ['commit', '--amend', '-q', '-m', message])
  return (await git(dir, ['rev-parse', 'HEAD'])).trim()
}

/** 最近一次改到这几个路径的提交号；从没提交过返回 null */
export async function lastCommitOf(dir: string, paths: string[]): Promise<string | null> {
  if (!paths.length) return null
  try {
    return (await git(dir, ['log', '-1', '--format=%H', '--', ...paths])).trim() || null
  } catch (e) {
    if (e instanceof GitError && /does not have any commits|bad default revision/.test(e.stderr)) return null
    throw e
  }
}

/**
 * 只撤回一次提交里 paths 这几个文件的改动（自动提交把 AI 改的和别处正写着的字一起收进去了，撤回只撤 AI 的那几个）：
 * 把那几个文件的改动反着打回去，再只提交它们，返回新的提交号。那之后这几个文件又被改过、打不回去：什么都不动，报「撤回不了」
 */
export function revertPaths(dir: string, hash: string, paths: string[], message: string): Promise<string> {
  return withCommitLock(dir, () => revertPathsNow(dir, hash, paths, message))
}
async function revertPathsNow(dir: string, hash: string, paths: string[], message: string): Promise<string> {
  if (!/^[0-9a-f]{7,40}$/.test(hash)) throw new Error('提交号不对')
  await ensureReady(dir)
  const patch = await git(dir, ['diff', '--binary', '-M', `${hash}^`, hash, '--', ...paths])
  if (!patch.trim()) throw new Error('那次提交里没有这几个文件的改动')
  const rel = (await git(dir, ['rev-parse', '--git-path', 'cn-revert.patch'])).trim()
  const file = isAbsolute(rel) ? rel : join(dir, rel)
  await atomicWrite(file, patch)
  try {
    // 不加 --3way：打不上就整个不动（git apply 要么全打上，要么一个文件都不改）
    await git(dir, ['apply', '-R', file], { timeoutMs: 0 })
  } catch (e) {
    if (!(e instanceof GitError)) throw e
    throw new Error('撤回不了：那之后这几处又被改过了，需要手动处理。')
  } finally {
    await rm(file, { force: true })
  }
  const done = await commitPaths(dir, paths, message)
  if (!done) throw new Error('那次提交里没有这几个文件的改动')
  return done
}

/** since 以来每次提交的时间（毫秒）和改了哪些文件，新的在前 */
export async function commitsSince(dir: string, since: Date): Promise<{ t: number; files: string[] }[]> {
  let out: string
  try {
    out = await git(dir, ['log', `--since=${since.toISOString()}`, '--format=%x1e%at', '--name-only'])
  } catch (e) {
    if (e instanceof GitError && /does not have any commits|bad default revision/.test(e.stderr)) return []
    throw e
  }
  return out
    .split('\x1e')
    .filter((r) => r.trim())
    .map((r) => {
      const [t, ...files] = r.trim().split('\n')
      return { t: Number(t) * 1000, files: files.filter(Boolean) }
    })
}

export interface LineTimes {
  /** 工作区里这个文件的每一行 */
  lines: string[]
  /** 每一行所在提交的作者时间（毫秒）；还没提交的行是 0 */
  at: number[]
}

/**
 * 解析 `git blame --porcelain`：每一行字前面一行头「提交号 原行号 现行号 [行数]」，同一提交第一次出现时跟着 author-time 等几行，
 * 再出现就不带了，所以按提交号记时间；字是 tab 开头的那一行。全 0 的提交号是还没提交的字（时间记 0）。
 */
export function parseBlame(out: string): LineTimes {
  const time = new Map<string, number>()
  const lines: string[] = []
  const at: number[] = []
  let sha = ''
  for (const l of out.split('\n')) {
    if (l.startsWith('\t')) {
      lines.push(l.slice(1))
      at.push(/^0+$/.test(sha) ? 0 : (time.get(sha) ?? 0))
      continue
    }
    const head = /^([0-9a-f]{40}) \d+ \d+/.exec(l)
    if (head) sha = head[1]!
    else if (l.startsWith('author-time ')) time.set(sha, Number(l.slice('author-time '.length)) * 1000)
  }
  return { lines, at }
}

/** 这个文件（工作区里的字）每一行是哪次提交写的、作者时间；库里还没有它的历史（没跟踪、还没有任何提交）返回 null */
export async function lineTimes(dir: string, path: string): Promise<LineTimes | null> {
  try {
    return parseBlame(await git(dir, ['blame', '--porcelain', '--', path]))
  } catch (e) {
    if (e instanceof GitError && /no such ref: HEAD|no such path .* in HEAD|does not have any commits/.test(e.stderr)) return null
    throw e
  }
}
