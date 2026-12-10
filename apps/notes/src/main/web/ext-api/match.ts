/**
 * Chrome 插件的网址匹配：match pattern（https://*.example.com/path*、<all_urls>）和 glob（* 任意串、? 一个字）。
 * 规则照 developer.chrome.com/docs/extensions/develop/concepts/match-patterns。
 */

const SCHEMES = ['http', 'https', 'file', 'ftp', 'ws', 'wss']

/** 一条 match pattern 认不认这个网址；写错的 pattern 一律不认 */
export function matchPattern(pattern: string, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const scheme = u.protocol.slice(0, -1)
  if (pattern === '<all_urls>') return SCHEMES.includes(scheme)
  const m = /^(\*|[a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)$/i.exec(pattern)
  if (!m) return false
  const [, ps, ph, pp] = m as unknown as [string, string, string, string]
  if (ps === '*' ? scheme !== 'http' && scheme !== 'https' : ps.toLowerCase() !== scheme) return false
  if (scheme !== 'file') {
    const host = u.hostname.toLowerCase()
    const want = ph.toLowerCase().replace(/:\d+$|:\*$/, '')
    if (want !== '*') {
      if (want.startsWith('*.')) {
        const base = want.slice(2)
        if (host !== base && !host.endsWith('.' + base)) return false
      } else if (host !== want) return false
    }
    const port = /:(\d+)$/.exec(ph)?.[1]
    if (port && u.port !== port) return false
  }
  return glob(pp, u.pathname + u.search)
}

/** glob：* 任意串（可以空），? 一个字，别的照字面 */
export function glob(pattern: string, s: string): boolean {
  const re = new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 's')
  return re.test(s)
}

export interface UrlFilter {
  matches?: string[]
  excludeMatches?: string[]
  includeGlobs?: string[]
  excludeGlobs?: string[]
}

/** 用户脚本、内容脚本的那一套：matches 里有一条认、excludeMatches 都不认；有 includeGlobs 时还要认一条，excludeGlobs 都不认 */
export function urlMatches(f: UrlFilter, url: string): boolean {
  if (!f.matches?.some((p) => matchPattern(p, url))) return false
  if (f.excludeMatches?.some((p) => matchPattern(p, url))) return false
  if (f.includeGlobs?.length && !f.includeGlobs.some((g) => glob(g, url))) return false
  if (f.excludeGlobs?.some((g) => glob(g, url))) return false
  return true
}
