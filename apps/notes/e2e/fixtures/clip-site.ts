/**
 * 剪藏插件测试和截图用的编的网站（task-m73jf）：本机一个服务，*.example 用 host-resolver-rules 指过来（不对外连）。
 * deeplearn.example 是设计页原型里那篇文章（标题、作者、发布日期、一张图、几段字），docs.example、wiki.example 是别的网站。
 */
import { createServer, type Server } from 'node:http'
import { solidPng } from './png'

export const ARTICLE_TITLE = 'Backpropagation, one step at a time'
export const PARAS = [
  'Backpropagation is the chain rule applied over and over, from the loss back to every weight. Once you see it that way, the algorithm writes itself.',
  'Each node stores the derivative of its output with respect to its inputs. On the backward pass we multiply them together, edge by edge.',
  'That is why training is cheap: one sweep forward, one sweep back, and every weight knows which way to move.',
]

function article(host: string): string {
  const site = host.replace(/\.example$/, '')
  const title = host.startsWith('deeplearn') ? ARTICLE_TITLE : host.startsWith('docs') ? 'Chain rule cheat sheet' : 'Gradient descent'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<meta property="article:published_time" content="2026-03-03T09:00:00Z"><meta name="author" content="J. Rivera">
<style>body{margin:0;font:16px/1.65 Georgia,serif;color:#1d1d1f;background:#fff}header{height:52px;border-bottom:1px solid #e6e6e6;display:flex;align-items:center;gap:10px;padding:0 24px;font:600 15px -apple-system,sans-serif}
header i{width:22px;height:22px;border-radius:6px;background:linear-gradient(135deg,#5b8def,#7c5bd6)}header a{margin-left:auto;font-weight:400;color:#2b6cb0;text-decoration:none;font-size:14px}
main{max-width:720px;padding:24px 26px}h1{font:600 30px/1.25 Georgia,serif;margin:6px 0 8px}.by{color:#666;font:13px -apple-system,sans-serif;margin-bottom:16px}
.fig{display:block;width:100%;height:150px;border-radius:8px;object-fit:cover;margin:6px 0 16px}p{margin:0 0 14px}</style></head>
<body><header><i></i>${site === 'deeplearn' ? 'Deep Learning' : site}<a href="#">Chapters</a></header>
<main><article><div class="by">Chapter 2 · Calculus</div><h1>${title}</h1><div class="by">By <span class="author">J. Rivera</span> · <time datetime="2026-03-03">Mar 3, 2026</time></div>
<img class="fig" src="/fig.png" alt="A small network">
${PARAS.map((p, i) => `<p id="p${i}">${p}</p>`).join('\n')}
${[...PARAS, ...PARAS, ...PARAS].map((p, i) => `<p id="p${i + 3}">${p}</p>`).join('\n')}</article></main></body></html>`
}

/** 起编的网站：返回服务和端口（测试里 *.example 指到 127.0.0.1:端口） */
export async function startClipSite(): Promise<{ server: Server; port: number }> {
  const fig = solidPng(320, 120, [201, 216, 242])
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0]!
    if (req.url === '/fig.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(fig)
    if (req.url === '/favicon.ico') return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(article(/\.example$/.test(host) ? host : 'deeplearn.example'))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, port: (server.address() as { port: number }).port }
}
