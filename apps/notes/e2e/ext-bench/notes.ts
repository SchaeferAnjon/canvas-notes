/**
 * 验收台（e2e/ext-bench.spec.ts）里机器看不出来、要人知道的事：用户 Chrome 里 21 个插件各自的主要功能、要不要登录、
 * 要不要电脑上的配套程序。判定时和机器量到的合在一起（verdictOf）。
 * 「卡在 nativeMessaging」「卡在 identity」的说法照用户 2026-12-09 定的两句（这两类这次不做）。
 */
import { API_LABELS, API_LIMITS } from '../../src/shared/extension-apis'

export interface ExtNote {
  /** 用户 Chrome 里的叫法 */
  name: string
  /** 主要功能（不登录能做的那部分） */
  main: string
  /** 主要功能离不开的接口：缺了就算不能用（不是缺了就少一块） */
  core?: string[]
  /** 要登录才有用：做到登录页能打开为止 */
  login?: string
  /** 要电脑上的配套程序（不是 nativeMessaging，比如本机 HTTP 端口） */
  app?: string
  /**
   * 主要功能靠 nativeMessaging 和电脑上的程序通话：程序叫什么、插件找的清单名（包里 connectNative / sendNativeMessage 用的）。
   * 通话这一套用假程序测过（e2e/ext-step3-apis.spec.ts），真程序测试里一律不起（iCloud 密码会弹系统验证、碰用户的密码），
   * 所以这类单独一类「要电脑上的程序」，不和机器量的「能用」混着数
   */
  native?: { app: string; hosts: string[] }
}

/** 以前插件面板的两句（这两类 2026-12-09 晚补上前，面板写这两句；量旧构建时认） */
export const NATIVE = '不能用：要和电脑上的程序通话'
export const IDENTITY = '不能用：要登录Google账号'
const BLOCKER_TEXT: Record<string, string> = { nativeMessaging: NATIVE, identity: IDENTITY }
/** 339ac1acc 那一版插件面板的说法（量修前的构建时认它） */
const OLD_LABELS: Record<string, string> = { nativeMessaging: '和电脑上的程序通信', identity: '登录Google账号' }

/** 用户 Chrome 里的 21 个插件（大哥 2026-12-09 在用户 MacBook 上读的 manifest；d0gek-step2.md） */
export const USER_EXTENSIONS: Record<string, ExtNote> = {
  bkhaagjahfmjljalopjnoealnfndnagc: { name: 'Octotree', main: 'GitHub 网页左边的代码文件树' },
  bpoadfkcbjbfhfodiogcnhhhpibjhbnh: { name: '沉浸式翻译', main: '网页整页双语翻译、划词翻译', core: ['offscreen'] },
  cnjifjpddelmedmihgijeibhnjfabmlf: { name: 'Obsidian Web Clipper', main: '小窗里把网页剪成 Markdown', app: '存进 Obsidian 要电脑上装着 Obsidian' },
  dhdgffkkebhmkfjojejmpbldmpobfkfo: { name: '篡改猴', main: '管理、运行用户脚本', core: ['userScripts'] },
  diankknpkndanachmlckaikddgcehkod: { name: '滴答清单', main: '侧边栏里的待办', core: ['sidePanel'], login: '要登录滴答清单账号' },
  eeijfnjmjelapkebgockoeaadonbchdd: { name: 'Antigravity Browser Extension', main: '新标签页（Antigravity）' },
  efaidnbmnnnibpcajpcglclefindmkaj: { name: 'Adobe Acrobat', main: '网页转 PDF、看 PDF', core: ['nativeMessaging'], native: { app: 'Adobe Acrobat', hosts: ['com.adobe.acrobat.chrome_webcapture'] } },
  ekhagklcjbdpajgpjgmbionohlpdbjgc: { name: 'Zotero Connector', main: '把网页、论文存进 Zotero', app: '要电脑上开着 Zotero' },
  fcoeoabgfenejglbffodgkkbkcdhcgfn: { name: 'Claude', main: '侧边栏里的 Claude、操作网页', core: ['sidePanel'], login: '要登录 Claude 账号', native: { app: 'Claude 桌面版或 Claude Code', hosts: ['com.anthropic.claude_browser_extension', 'com.anthropic.claude_code_browser_extension'] } },
  fmnecdkodmebkjieiiihcpefkkgapnap: { name: 'Save to Scholaread', main: '论文页上的「存进 Scholaread」按钮', login: '要登录 Scholaread 账号' },
  gighmmpiobklfepjocnamgkkbiglidom: { name: 'AdBlock', main: '拦广告', core: ['declarativeNetRequest'] },
  hehggadaopoacecdllhhajmbjkdcmajg: { name: 'ChatGPT', main: '侧边栏里的 ChatGPT', core: ['sidePanel'], login: '要登录 ChatGPT 账号', native: { app: 'ChatGPT 桌面版（Codex）', hosts: ['com.openai.codexextension'] } },
  jgibaoklabopileepldnlkbbcibhbgmd: { name: 'YouTube 字幕', main: 'YouTube 视频字幕、总结', login: '要登录' },
  jpbjcnkcffbooppibceonlgknpkniiff: { name: 'Global Speed', main: '视频倍速、快捷键' },
  kefjpfngnndepjbopdmoebkipbgkggaa: { name: 'RSSHub Radar', main: '小窗里列出这一页的 RSS' },
  kobncfkmjelbefaoohoblamnbackjggk: { name: 'YouTube to NotebookLM', main: '把视频送进 NotebookLM', login: '要登录 Google 账号（NotebookLM）' },
  lieogkinebikhdchceieedcigeafdkid: { name: 'Eagle for Chrome', main: '把网页里的图存进 Eagle', app: '要电脑上开着 Eagle' },
  lmjegmlicamnimmfhcmpkclmigmmcbeh: { name: '云端硬盘应用启动器（Google）', main: '从云端硬盘打开电脑上的程序', core: ['nativeMessaging'], native: { app: 'Google 云端硬盘桌面版', hosts: ['com.google.drive.nativeproxy'] } },
  nmmhkkegccagdldgiimedpiccmgmieda: { name: 'Chrome 网上应用店付款系统', main: 'Chrome 网上应用店里付款（没有自己的界面）', core: ['identity'] },
  ohlencieiipommannpdfcmfdpjjmeolj: { name: 'PrintFriendly', main: '把网页排成好打印的样子、存 PDF' },
  pejdijmoenmkgeppbflobdenhhabjlaj: { name: 'iCloud 密码', main: '网页上填 iCloud 钥匙串里的密码', core: ['nativeMessaging'], native: { app: 'macOS 的「密码」（PasswordManagerBrowserExtensionHelper）', hosts: ['com.apple.passwordmanager'] } },
}

/**
 * 插件为了跨浏览器先探一下有没有的名字，Chrome 里本来也没有：Firefox 才有的（menus、contentScripts……）、
 * MV2 才有的（browserAction、pageAction）、Chrome 内部的（app、mimeHandler）。碰了不算缺
 */
export const FEATURE_DETECT = new Set(['menus', 'contentScripts', 'sidebarAction', 'theme', 'browserAction', 'pageAction', 'app', 'mimeHandler', 'browserSettings', 'captivePortal'])
export const isFeatureDetect = (api: string) => FEATURE_DETECT.has(api.replace(/^browser:/, '').split('.')[0]!)

/** 缺的接口说成一句（插件面板、验收表同一个说法） */
export function apiPhrase(api: string): string {
  if (api.startsWith('browser:')) return `browser.${api.slice(8)} 没有（Chrome 里 browser 和 chrome 是同一个，这里 browser 只有原生的几样）`
  if (api === 'nativeMessaging' || api.startsWith('runtime.connectNative') || api.startsWith('runtime.sendNativeMessage')) return NATIVE
  if (api === 'identity' || api.startsWith('identity.')) return IDENTITY
  const root = api.split('.')[0]!
  return `缺${API_LABELS[root] ?? root}（chrome.${api}）`
}

/** 主要功能要电脑上的程序配合、真程序没试的那类（单独数，不算进能用） */
export const NEEDS_APP = '要电脑上的程序'
export type Verdict = '能用' | '部分能用' | '不能用' | typeof NEEDS_APP

export interface Measured {
  imported: boolean
  importNote?: string
  loaded: boolean
  loadError?: string
  /** 后台起来了（MV3 的 service worker、MV2 的后台页）；没有后台的插件是 null */
  background: boolean | null
  /** 探针记下的：插件碰了、我们没有的 chrome.xxx（去掉 chrome. 前缀） */
  missingCalls: string[]
  /** electron-chrome-extensions 里只是占位、调了不做事的（控制台里「xxx is not yet implemented」） */
  noopCalls: string[]
  /** 插件面板（⋯ › 插件）里那一行写的 */
  panel?: string
  /** 后台、插件页面、内容脚本的报错（去重，最多几条） */
  errors: string[]
  pages: { kind: 'popup' | 'options' | 'sidePanel'; ok: boolean; why?: string }[]
  /** 内容脚本：manifest 里有、在本机假网页上跑起来了没有；没有内容脚本是 null */
  content: { url: string; ran: boolean | null; why?: string } | null
}

/**
 * 机器量到的 + 人知道的 → 能用 / 部分能用 / 不能用 / 要电脑上的程序，和一条条原因。
 * installed：note.native 里的清单这台 Mac 上 Chrome 那几个位置有没有（只看清单文件在不在，不起程序）；验收台量了传进来
 */
export function verdictOf(note: ExtNote | undefined, m: Measured, installed?: string[]): { verdict: Verdict; reasons: string[]; notes: string[] } {
  const fatal: string[] = []
  const part: string[] = []
  if (!m.imported) fatal.push(`没导进来：${m.importNote ?? '从 Chrome 导入时没列出它'}`)
  else if (!m.loaded) fatal.push(`加载失败：${m.loadError ?? '不明'}`)
  else if (m.background === false) fatal.push('后台（service worker）没起来')
  const missing = [...new Set(m.missingCalls)].filter((x) => !isFeatureDetect(x))
  // 比面板的字时不看空格（各线的构建里「要登录 Google 账号」有的带空格有的不带）
  const bare = (t: string) => t.replace(/\s+/g, '')
  const panel = bare(m.panel ?? '')
  // 面板写了「要和电脑上的程序通话」「要登录Google账号」（或以前的「和电脑上的程序通信」「登录Google账号」）：一律不能用，不管是不是主要功能
  for (const [api, sentence] of Object.entries(BLOCKER_TEXT)) {
    const said = [sentence.replace(/^不能用：/, ''), OLD_LABELS[api]!].some((w) => panel.includes(bare(w)))
    if (said || missing.some((x) => x === api || x.startsWith(api + '.'))) fatal.push(sentence)
  }
  for (const c of note?.core ?? []) {
    if (c in BLOCKER_TEXT) continue
    // 插件面板写的缺口（API_LABELS 的说法），或探针看到它碰了
    const hit = missing.some((x) => x === c || x.startsWith(c + '.')) || panel.includes(bare(API_LABELS[c] ?? c))
    if (hit) fatal.push(apiPhrase(c) + '（主要功能靠它）')
  }
  for (const x of missing) {
    const p = apiPhrase(x)
    if (!fatal.includes(p) && !fatal.some((f) => f.startsWith(p)) && !part.includes(p)) part.push(p)
  }
  // 补了但和 Chrome 不全一样、插件面板照实写了的（比如「用 Chrome 登录的 Google 账户授权用不了」）：也算部分能用
  for (const t of Object.values(API_LIMITS)) if (panel.includes(bare(t))) part.push(`插件面板写：${t}`)
  for (const x of m.noopCalls) part.push(`chrome.${x} 只是占位，调了不做事`)
  for (const p of m.pages) if (!p.ok) part.push(`${p.kind === 'popup' ? '小窗' : p.kind === 'options' ? '设置页' : '侧边栏'}打不开：${p.why ?? ''}`)
  if (m.content?.ran === false) part.push(`内容脚本没在网页上跑起来（${m.content.why ?? m.content.url}）`)
  if (m.errors.length) part.push(`有 ${m.errors.length} 种报错（看「报错」一栏）`)
  // 要登录、要配套程序的不算缺，写在「说明」里
  const notes = [...(note?.login ? [`${note.login}（验收只做到登录页能打开，不登录）`] : []), ...(note?.app ? [note.app] : [])]
  const measured: Verdict = fatal.length ? '不能用' : part.length ? '部分能用' : '能用'
  // 主要功能靠电脑上的程序：机器量到的再好也只说到「通话这一套通了」，真程序没起过，单独一类
  if (note?.native && measured !== '不能用') {
    const where = installed?.length ? `这台 Mac 上装着（${installed.join('、')}）` : '这台 Mac 上没装'
    const head = `主要功能要电脑上的 ${note.native.app} 配合：和电脑上的程序通话这一套用假程序测过，真程序测试里没起，没试；${where}`
    return { verdict: NEEDS_APP, reasons: [head, part.length ? `不看真程序时算${measured}：${part.join('；')}` : `不看真程序时算${measured}`], notes }
  }
  return { verdict: measured, reasons: [...fatal, ...part], notes }
}
