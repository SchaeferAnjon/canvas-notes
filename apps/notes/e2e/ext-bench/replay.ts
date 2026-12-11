/**
 * 录下的网页请求回放（task-hvl0d）：CN_EXT_REPLAY 指一份录下的请求单（ext-fixtures/replay/bilibili-home.json：
 * 在测试模式、临时资料夹、不登录时开过一次真的 bilibili 首页记下的），本机假网页照单子把每个请求原样发一遍（图、脚本、接口、打点、字体、样式、框架）。
 * 拿来量插件的拦截规则在请求很多的网页上花多少 CPU（e2e/ext-dnr-perf.spec.ts、e2e/ext-perf.spec.ts）。录的单子只在本机，不进仓库。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'

export interface Recorded {
  url: string
  method: string
  resourceType: string
}

export const REPLAY = process.env.CN_EXT_REPLAY?.replace(/^~(?=\/)/, homedir())

/** 录下的请求（只留网页里发的 http(s)，整页那一个不算）；没有单子时 null */
export function replayRequests(): Recorded[] | null {
  if (!REPLAY || !existsSync(REPLAY)) return null
  return (JSON.parse(readFileSync(REPLAY, 'utf8')) as { requests: Recorded[] }).requests.filter((r) => /^https?:/.test(r.url) && r.resourceType !== 'mainFrame')
}

/** 录下的请求 → 一页照原样发这些请求的网页 */
export function replayPage(reqs: Recorded[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const parts: string[] = []
  const fetches: string[] = []
  const beacons: string[] = []
  for (const r of reqs) {
    if (r.resourceType === 'image') parts.push(`<img src="${esc(r.url)}" width="1" height="1">`)
    else if (r.resourceType === 'script') parts.push(`<script src="${esc(r.url)}"></script>`)
    else if (r.resourceType === 'stylesheet') parts.push(`<link rel="stylesheet" href="${esc(r.url)}">`)
    else if (r.resourceType === 'subFrame') parts.push(`<iframe src="${esc(r.url)}" width="10" height="10"></iframe>`)
    else if (r.resourceType === 'font') parts.push(`<link rel="preload" as="font" crossorigin href="${esc(r.url)}">`)
    else if (r.resourceType === 'ping') beacons.push(r.url)
    else fetches.push(r.url)
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>哔哩哔哩 (゜-゜)つロ 干杯~</title></head><body>
<h1>回放：bilibili 首页的 ${reqs.length} 个请求</h1>${parts.join('\n')}
<script>for (const u of ${JSON.stringify(fetches)}) fetch(u, { mode: 'no-cors', credentials: 'include' }).catch(() => {});
for (const u of ${JSON.stringify(beacons)}) navigator.sendBeacon(u, 'x');</script></body></html>`
}
