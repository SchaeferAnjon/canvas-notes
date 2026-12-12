/**
 * 翻译插件测试和截图用的编的网站（task-0cdg7）：本机一个服务，*.example 用 host-resolver-rules 指过来（不对外连）。
 * glacier.example 是 Fable 那份翻译设计里那篇英文文章（冰岛冰洞，几段字、一张图）；TR_MAP 是截图时假翻译回的中文（CN_TR_FAKE_MAP）。
 */
import { createServer, type Server } from 'node:http'
import { solidPng } from './png'

export const TITLE = 'Ice caves in Iceland'
export const PARAS = [
  'Ice caves are only safe in winter. Always go with a certified guide; entrances move every year.',
  'Most tours leave from Jökulsárlón. Book at least two weeks ahead in February, and bring crampons if the company does not supply them.',
  'The blue colour comes from old, dense ice that absorbs every colour except blue.',
  'Wind is the main danger on the road. If the gusts go above 20 metres per second, stop and wait.',
]

/** 假翻译按原文开头回这几句（fake.ts 的 CN_TR_FAKE_MAP） */
export const TR_MAP: Record<string, string> = {
  [TITLE]: '冰岛的冰洞',
  'Ice caves are only safe': '冰洞只有冬天才安全。一定要跟持证向导进去，入口每年都会变。',
  'Most tours leave': '大多数行程从杰古沙龙冰河湖出发。二月至少提前两周预订；向导公司不提供冰爪的话，自己带。',
  'The blue colour': '蓝色来自古老而致密的冰，它吸收了蓝色以外的所有颜色。',
  'Wind is the main': '大风是路上最主要的危险。风速超过每秒 20 米就停下来等。',
  'Iceland / Winter guide': '冰岛 / 冬季指南',
  '6 min read': '6 分钟读完',
}

function page(host: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title>
<style>body{margin:0;font:16px/1.65 Georgia,serif;color:#1d1d1f;background:#fff}header{height:52px;border-bottom:1px solid #e6e6e6;display:flex;align-items:center;gap:10px;padding:0 24px;font:600 15px -apple-system,sans-serif}
header i{width:22px;height:22px;border-radius:6px;background:linear-gradient(135deg,#3b8fd9,#6fc3d6)}header a{margin-left:auto;font-weight:400;color:#2b6cb0;font-size:14px}
main{max-width:720px;padding:24px 26px}h1{font:600 30px/1.25 Georgia,serif;margin:6px 0 8px}.by{color:#666;font:13px -apple-system,sans-serif;margin-bottom:16px}
.fig{display:block;width:100%;height:150px;border-radius:8px;object-fit:cover;margin:6px 0 16px}p{margin:0 0 14px}</style></head>
<body><header><i></i>Travel Notes<a href="#">Aurora forecast</a></header>
<main><article><div class="by" id="crumb">Iceland / Winter guide</div><h1 id="h">${TITLE}</h1><div class="by" id="read">6 min read</div>
<img class="fig" src="/fig.png" alt="Icebergs">
${PARAS.map((p, i) => `<p id="p${i}">${p}</p>`).join('\n')}</article></main>
<!-- ${host} --></body></html>`
}

/** 起编的网站：返回服务和端口（测试里 *.example 指到 127.0.0.1:端口） */
export async function startGlacierSite(): Promise<{ server: Server; port: number }> {
  const fig = solidPng(320, 120, [168, 206, 226])
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]!
    if (req.url === '/fig.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(fig)
    if (req.url === '/favicon.ico') return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(host))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, port: (server.address() as { port: number }).port }
}
