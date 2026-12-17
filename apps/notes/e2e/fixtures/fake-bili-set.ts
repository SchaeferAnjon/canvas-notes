/**
 * 本机假 B站（选集，task-9cgge）：一个 5 集的合集、一个 3 个分 P 的视频、一个不在合集里的视频。照真网站的样子（2026-12-12 不登录看公开页量的）：
 * - 网页的 window.__INITIAL_STATE__.videoData 带 ugc_season（sections[].episodes[]：bvid、title、arc.duration）和 pages；
 *   在右边「视频选集」里点另一集时网页不整页打开：播放器先换视频、问播放器接口，过一会儿 pushState 改地址，__INITIAL_STATE__ 不变；
 * - 播放器有 window.player.getManifest()（aid、bvid、cid、p）；视频信息接口 /x/web-interface/view 也给 ugc_season、pages；
 * - 右边那列（.right-container，里面是 .video-pod 视频选集）在网页窄于 560 时整列藏起来（真网站窄排版也这样，用户报的就是这个）。
 * 合集项的 data-key 是 BV 号、一项里的 .simple-base-item 能点；分 P 一项本身是 .simple-base-item，data-key 是 cid。
 * 每一集的播放器接口回登录后的样子（bili-player.ts 的 signedIn），B站 AI 字幕的字带集数（「第 3 集：…」），测试照它查字幕换没换。
 * 不上网、不登录；接口的地址照 fake-sites 的写法：/api.bilibili.com/…、/aisubtitle.hdslb.com/…
 */
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { aiSub, signedIn, subFile } from './bili-player'

interface Ep {
  bvid: string
  aid: number
  cid: number
  title: string
  duration: number
}

const ep = (n: number, title: string, duration: number): Ep => ({ bvid: `BV1Sd411c7m${n}`, aid: 3000 + n, cid: 400000 + n, title, duration })

/** 合集「【数之道】机器学习」：5 集 */
export const SEASON = {
  title: '【数之道】机器学习',
  eps: [ep(1, '【数之道 21】线性回归是什么', 507), ep(2, '【数之道 22】逻辑回归和分类', 618), ep(3, '【数之道 23】决策树怎么长出来', 455), ep(4, '【数之道 24】随机森林', 389), ep(5, '【数之道 25】支持向量机的数学精华', 1038)],
}

/** 分 P 视频「线性代数的本质」：3 个分 P（cid 500001…） */
export const PARTS = {
  bvid: 'BV1Pt411c7mP',
  aid: 5000,
  title: '线性代数的本质',
  parts: [
    { cid: 500001, part: '01 向量究竟是什么', duration: 309 },
    { cid: 500002, part: '02 线性组合与基', duration: 597 },
    { cid: 500003, part: '03 矩阵与线性变换', duration: 655 },
  ],
}

/** 不在合集里、只有一个分 P 的视频 */
export const SINGLE: Ep = { bvid: 'BV1Sg411c7mS', aid: 6000, cid: 600001, title: '一个单独的视频', duration: 24 }

/** 第 n 集（或第 n 个分 P）的字幕：每句前面带「第 n 集：」 */
export const epLine = (n: number, i: number) => `第 ${n} 集：第 ${i + 1} 句`

const viewOf = (bvid: string) => {
  const e = SEASON.eps.find((x) => x.bvid === bvid)
  if (e)
    return {
      bvid: e.bvid,
      aid: e.aid,
      cid: e.cid,
      title: e.title,
      owner: { name: 'FunInCode' },
      duration: e.duration,
      pic: '',
      pages: [{ cid: e.cid, page: 1, part: e.title, duration: e.duration }],
      ugc_season: { id: 77, title: SEASON.title, ep_count: SEASON.eps.length, sections: [{ title: '正片', episodes: SEASON.eps.map((x) => ({ bvid: x.bvid, aid: x.aid, cid: x.cid, title: x.title, arc: { duration: x.duration }, page: { duration: x.duration, part: x.title } })) }] },
    }
  if (bvid === PARTS.bvid) return { bvid, aid: PARTS.aid, cid: PARTS.parts[0]!.cid, title: PARTS.title, owner: { name: '3Blue1Brown' }, duration: 1561, pic: '', pages: PARTS.parts.map((x, i) => ({ ...x, page: i + 1 })) }
  if (bvid === SINGLE.bvid) return { bvid, aid: SINGLE.aid, cid: SINGLE.cid, title: SINGLE.title, owner: { name: 'Uploader' }, duration: 24, pic: '', pages: [{ cid: SINGLE.cid, page: 1, part: SINGLE.title, duration: 24 }] }
  return null
}

/** cid → 第几集 / 第几个分 P（字幕的字照它写） */
const nthOf = (cid: number) => (cid >= 500001 && cid <= 500003 ? cid - 500000 : cid >= 400001 && cid <= 400005 ? cid - 400000 : 0)

function page(bvid: string): string {
  const v = viewOf(bvid)!
  const season = (v as { ugc_season?: { title: string } }).ugc_season
  const items = season
    ? SEASON.eps.map((x) => `<div class="pod-item video-pod__item simple" data-key="${x.bvid}"><div class="simple-base-item${x.bvid === bvid ? ' active' : ''}"><div class="title">${x.title}</div><div class="duration">${x.duration}</div></div></div>`).join('')
    : v.pages.length > 1
      ? v.pages.map((x, i) => `<div class="simple-base-item video-pod__item${i === 0 ? ' active' : ''}" data-key="${x.cid}"><div class="title">${x.part}</div></div>`).join('')
      : ''
  const manifests = season ? SEASON.eps.map((x) => ({ bvid: x.bvid, aid: x.aid, cid: x.cid, p: 1, title: x.title })) : v.pages.map((x, i) => ({ bvid, aid: v.aid, cid: x.cid, p: i + 1, title: v.title }))
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${v.title}_哔哩哔哩_bilibili</title>
  <style>body{margin:0;font:14px/1.6 "PingFang SC",-apple-system,sans-serif;background:#fff;color:#18191c}.wrap{display:flex;gap:16px;padding:12px 16px}.left{flex:1;min-width:0}
  h1{font-size:17px;margin:0 0 8px}video{width:100%;aspect-ratio:16/9;background:#000;display:block;border-radius:6px}.right-container{width:300px;flex:none}
  .video-pod{border-radius:6px;background:#f1f2f3;padding:10px}.video-pod .head{font-weight:600;margin-bottom:6px}.simple-base-item{padding:4px 6px;border-radius:4px;cursor:pointer;font-size:13px}
  .simple-base-item.active{color:#00aeec}.duration{display:none}@media (max-width:560px){.right-container{display:none}}</style></head>
  <body><div class="wrap"><div class="left"><h1 class="video-title">${v.title}</h1><video id="v" src="/video.webm" muted playsinline></video></div>
  <div class="right-container">${items ? `<div class="video-pod"><div class="head">视频选集</div>${items}</div>` : ''}</div></div>
  <script>window.__INITIAL_STATE__ = { videoData: ${JSON.stringify(v)} }
  const all = ${JSON.stringify(manifests)}
  const p0 = Number(new URLSearchParams(location.search).get('p')) || 1
  let cur = all.find((x) => x.bvid === '${bvid}' && x.p === p0) || { bvid: '${bvid}', aid: ${v.aid}, cid: ${v.cid}, p: 1 }
  window.player = { getManifest: () => ({ p: cur.p, aid: cur.aid, cid: cur.cid, bvid: cur.bvid }), getDuration: () => 24 }
  const ask = (x) => fetch('/api.bilibili.com/x/player/wbi/v2?aid=' + x.aid + '&cid=' + x.cid + '&web_location=1315873&w_rid=fakewrid&wts=1797100000')
  ask(cur)
  document.querySelectorAll('.simple-base-item').forEach((el, i) => el.addEventListener('click', () => {
    const item = el.closest('.video-pod__item')
    const key = item.dataset.key
    const x = /^BV/.test(key) ? all.find((m) => m.bvid === key) : all.find((m) => String(m.cid) === key)
    if (!x || (x.bvid === cur.bvid && x.p === cur.p)) return
    cur = x
    document.querySelectorAll('.simple-base-item').forEach((s) => s.classList.toggle('active', s === el))
    document.querySelector('.video-title').textContent = x.title
    // 真网站上：播放器先换视频、问播放器接口，过一会儿地址才改（pushState，不整页打开）
    ask(x)
    window.switches = (window.switches || 0) + 1
    setTimeout(() => history.pushState({}, '', '/video/' + x.bvid + (x.p > 1 ? '?p=' + x.p : '') + (x.p > 1 ? '&' : '?') + 'spm_id_from=333.788.videopod.sections'), 300)
  }))</script></body></html>`
}

export async function startFakeBiliSet(): Promise<{ server: Server; base: string; requests: string[] }> {
  const video = readFileSync(join(__dirname, 'video.webm'))
  const requests: string[] = []
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    const p = u.pathname
    requests.push(p + u.search)
    const json = (b: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
      res.end(JSON.stringify(b))
    }
    const m = /^\/video\/(BV[0-9A-Za-z]{10})$/.exec(p)
    if (m && viewOf(m[1]!)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(page(m[1]!))
    }
    if (p === '/api.bilibili.com/x/web-interface/view') {
      const v = viewOf(u.searchParams.get('bvid') ?? '')
      return json(v ? { code: 0, message: '0', data: v } : { code: -404, message: '啥都木有' })
    }
    if (p === '/api.bilibili.com/x/player/wbi/v2') {
      const cid = Number(u.searchParams.get('cid'))
      const n = nthOf(cid)
      const host = `http://${req.headers.host}/aisubtitle.hdslb.com`
      return json(signedIn({ aid: Number(u.searchParams.get('aid')) || 0, cid, bvid: '' }, n ? [aiSub('ai-zh', '中文', cid * 10 + 1, 0, { host })] : []))
    }
    if (p.startsWith('/aisubtitle.hdslb.com/')) {
      const id = Number(/\/(\d{7})/.exec(p)?.[1] ?? 0)
      const n = nthOf(Math.floor(id / 10))
      return n ? json(subFile([0, 1, 2, 3, 4, 5, 6, 7].map((i) => epLine(n, i)), 'zh')) : json({ code: -404 }, 404)
    }
    if (p === '/video.webm') {
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
      if (range) {
        const start = Number(range[1])
        const end = range[2] ? Number(range[2]) : video.length - 1
        res.writeHead(206, { 'content-type': 'video/webm', 'content-range': `bytes ${start}-${end}/${video.length}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 })
        return res.end(video.subarray(start, end + 1))
      }
      res.writeHead(200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': video.length })
      return res.end(video)
    }
    res.statusCode = 404
    res.end('not found')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, requests }
}
