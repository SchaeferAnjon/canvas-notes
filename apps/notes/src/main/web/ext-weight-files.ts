/**
 * shared/ext-weight.ts 的 weightOf 要读插件文件才知道的几样：开着的拦截规则多少条、插件多大、每个网页注入的脚本多大、后台脚本多大。
 * 只读文件，不加载插件。同一个文件夹（路径 + 版本）只量一次，记在内存里：插件面板每次刷新都要，AdBlock 那种几百 MB、上百万条规则的读一遍要几百毫秒。
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, normalize } from 'node:path'
import { allSiteScripts, type ExtWeight, type WeightExtra, type WeightManifest, weightOf } from '../../shared/ext-weight'

const cache = new Map<string, Promise<WeightExtra>>()

/** 插件文件夹里一个相对路径：不许跳出文件夹 */
const inside = (dir: string, rel: string): string | null => {
  const p = normalize(join(dir, rel.replace(/^\//, '')))
  return p.startsWith(normalize(dir) + '/') ? p : null
}

async function dirBytes(dir: string): Promise<number> {
  let sum = 0
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sum += await dirBytes(p)
    else if (e.isFile()) sum += (await stat(p)).size
  }
  return sum
}

async function fileBytes(dir: string, rel: unknown): Promise<number> {
  const p = typeof rel === 'string' ? inside(dir, rel) : null
  if (!p) return 0
  try {
    return (await stat(p)).size
  } catch {
    return 0
  }
}

/** 静态规则集里开着的一共多少条：on 是插件运行时自己改过的开关（updateEnabledRulesets），没改过照 manifest 的 enabled */
async function staticRules(dir: string, m: WeightManifest, on?: string[]): Promise<number> {
  const all = (m.declarative_net_request as { rule_resources?: { id?: unknown; path?: unknown; enabled?: unknown }[] } | undefined)?.rule_resources ?? []
  const res = all.filter((r) => (on ? on.includes(String(r.id)) : r.enabled !== false))
  let n = 0
  for (const r of res) {
    const p = typeof r.path === 'string' ? inside(dir, r.path) : null
    if (!p) continue
    try {
      const list = JSON.parse(await readFile(p, 'utf8')) as unknown
      if (Array.isArray(list)) n += list.length
    } catch {
      // 规则文件读不了：Chrome 也加载不了这一组，不算
    }
  }
  return n
}

/** import / export … from '…'、import '…'、importScripts('…') 里写死的相对路径（网址和 chrome-extension:// 的不算） */
const IMPORTS = /(?:\bimport\s*(?:[\w*{}\s,$]+?\sfrom\s*)?|\bexport\s*[\w*{}\s,$]+?\sfrom\s*|\bimportScripts\s*\(\s*)["']([^"']+)["']/g

/**
 * 后台脚本一共多大：service worker 连它静态 import、importScripts 的文件（很多插件的 service worker 只是几行的装载器，真东西在 import 的文件里），
 * MV2 的 background.scripts。动态拼出来的路径看不出，不算
 */
async function backgroundBytes(dir: string, m: WeightManifest): Promise<number> {
  const bg = (m.background ?? {}) as { service_worker?: unknown; scripts?: unknown }
  const seen = new Set<string>()
  let sum = 0
  const visit = async (abs: string | null) => {
    if (!abs || seen.has(abs) || seen.size > 500) return
    seen.add(abs)
    let text: string
    try {
      text = await readFile(abs, 'utf8')
    } catch {
      return
    }
    sum += Buffer.byteLength(text)
    for (const x of text.matchAll(IMPORTS)) {
      const ref = x[1]!
      if (/^[a-z][\w+.-]*:/i.test(ref)) continue
      await visit(ref.startsWith('/') ? inside(dir, ref) : inside(dir, join(dirname(abs).slice(normalize(dir).length), ref)))
    }
  }
  if (typeof bg.service_worker === 'string') await visit(inside(dir, bg.service_worker))
  if (Array.isArray(bg.scripts)) for (const f of bg.scripts) if (typeof f === 'string') await visit(inside(dir, f))
  return sum
}

export function weightFacts(dir: string, m: WeightManifest, on?: string[]): Promise<WeightExtra> {
  const key = `${dir}\u0000${String(m.version ?? '')}\u0000${on?.join(',') ?? ''}`
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      const scripts = allSiteScripts(m).flatMap((c) => [...(c.js ?? []), ...(c.css ?? [])]).map((x) => (typeof x === 'string' ? x.replace(/^\//, '') : x))
      const sizes = await Promise.all([...new Set(scripts)].map((s) => fileBytes(dir, s)))
      return { dnrRules: await staticRules(dir, m, on), bytes: await dirBytes(dir), scriptBytes: sizes.reduce((a, b) => a + b, 0), bgBytes: await backgroundBytes(dir, m) }
    })()
    cache.set(key, p)
    // 量失败了（文件夹不见了）下次重量
    p.catch(() => cache.delete(key))
  }
  return p
}

/**
 * 读文件量好再估。rules：插件运行时自己改的拦截规则（ext-api/declarative-net-request.ts 存的 <插件 id>.json：动态规则、开着哪几个规则集），
 * 导入前还没运行过的不给
 */
export async function weightOfDir(dir: string, m: WeightManifest, rules?: { dynamic: number; enabledRulesets?: string[] }): Promise<{ weight: ExtWeight; why: string[] }> {
  const f = await weightFacts(dir, m, rules?.enabledRulesets)
  return weightOf(m, { ...f, dnrRules: (f.dnrRules ?? 0) + (rules?.dynamic ?? 0) })
}

/** ext-api/declarative-net-request.ts 给这个插件存的规则（没有就是没运行过、没改过） */
export async function savedRules(rulesDir: string, runtimeId: string): Promise<{ dynamic: number; enabledRulesets?: string[] } | undefined> {
  try {
    const s = JSON.parse(await readFile(join(rulesDir, `${runtimeId}.json`), 'utf8')) as { dynamic?: unknown[]; enabledRulesets?: unknown[] }
    return { dynamic: Array.isArray(s.dynamic) ? s.dynamic.length : 0, ...(Array.isArray(s.enabledRulesets) ? { enabledRulesets: s.enabledRulesets.map(String) } : {}) }
  } catch {
    return undefined
  }
}
