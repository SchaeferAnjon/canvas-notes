/**
 * 手写转成文字（task-276m4）端到端测试和截图用的样例：设计稿 手写转文字 那块「物理复习」白板，手写「牛二 F=ma」「力大→a大」
 * （设计页修前截图用的同一份：每个字几笔折线，照 iPad 钢笔的点列写进笔迹文件，由软件自己画出来）。
 */
import { encodePoints } from '@cn/format'

export const BOARD_PATH = '物理复习.md'
export const INK_PATH = '附件/物理复习/笔迹.ink'
export const BOARD = `---
type: board
---
# 物理复习

## 牛顿定律

第一定律：物体不受力时，保持静止或匀速直线运动。

第二定律：加速度和合外力成正比，和质量成反比。

第三定律：作用力和反作用力大小相等、方向相反。

## 这周

- [ ] 做完第 3 章习题
- [ ] 周五小测
`

type P = [number, number]
// 自己画的示意手写：每个字是几笔折线（单位方格 0..1），转成像手写的点列
const G: Record<string, P[][]> = {
  '牛': [[[0.32,0.06],[0.22,0.22],[0.12,0.34]], [[0.22,0.3],[0.55,0.29],[0.84,0.27]], [[0.04,0.6],[0.5,0.59],[0.96,0.56]], [[0.52,0.04],[0.51,0.5],[0.5,1.0]]],
  '二': [[[0.2,0.3],[0.5,0.29],[0.78,0.27]], [[0.04,0.76],[0.5,0.74],[0.96,0.71]]],
  'F': [[[0.24,0.08],[0.22,0.55],[0.2,0.98]], [[0.24,0.1],[0.5,0.09],[0.82,0.07]], [[0.22,0.5],[0.45,0.5],[0.66,0.49]]],
  '=': [[[0.1,0.42],[0.5,0.41],[0.9,0.4]], [[0.1,0.66],[0.5,0.65],[0.9,0.63]]],
  'm': [[[0.06,0.44],[0.06,0.7],[0.06,0.98]], [[0.06,0.56],[0.16,0.44],[0.3,0.42],[0.42,0.5],[0.44,0.7],[0.44,0.98]], [[0.44,0.56],[0.55,0.44],[0.7,0.42],[0.82,0.5],[0.84,0.7],[0.86,0.98]]],
  'a': [[[0.72,0.52],[0.6,0.42],[0.4,0.42],[0.22,0.56],[0.2,0.8],[0.32,0.96],[0.52,0.96],[0.7,0.8],[0.74,0.6]], [[0.74,0.44],[0.74,0.75],[0.8,0.98]]],
  '力': [[[0.1,0.32],[0.5,0.31],[0.84,0.3],[0.83,0.62],[0.78,0.94],[0.64,0.9]], [[0.5,0.04],[0.48,0.42],[0.34,0.72],[0.08,0.98]]],
  '大': [[[0.06,0.36],[0.5,0.35],[0.94,0.33]], [[0.5,0.04],[0.49,0.4],[0.36,0.7],[0.1,0.98]], [[0.52,0.44],[0.72,0.72],[0.96,0.96]]],
  '→': [[[0.04,0.6],[0.5,0.59],[0.94,0.58]], [[0.7,0.42],[0.94,0.58],[0.7,0.76]]],
}

/** 一组手写：原点在白板 (24, 330)，两行 */
export const GROUP = { id: 'hw01', x: 24, y: 330 }
const ROWS = [
  { y: 0, size: 40, text: ['牛', '二', ' ', 'F', '=', 'm', 'a'] },
  { y: 62, size: 40, text: ['力', '大', '→', 'a', '大'] },
]

/** 小随机：固定种子 */
function rng(seed: number) {
  let s = seed >>> 0
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
}
function catmull(pts: P[], n = 8): P[] {
  if (pts.length < 3) {
    const out: P[] = []
    for (let i = 0; i <= n * 2; i++) {
      const t = i / (n * 2)
      out.push([pts[0]![0] + (pts[1]![0] - pts[0]![0]) * t, pts[0]![1] + (pts[1]![1] - pts[0]![1]) * t])
    }
    return out
  }
  const Q = [pts[0]!, ...pts, pts[pts.length - 1]!]
  const out: P[] = []
  for (let i = 1; i < Q.length - 2; i++)
    for (let k = 0; k < n; k++) {
      const t = k / n
      const [p0, p1, p2, p3] = [Q[i - 1]!, Q[i]!, Q[i + 1]!, Q[i + 2]!]
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  out.push(pts[pts.length - 1]!)
  return out
}

/** 每一笔：相对组原点的点，带轻微倾斜和抖动 */
export function strokes(seed = 7): { x: number; y: number }[][] {
  const r = rng(seed)
  const out: { x: number; y: number }[][] = []
  for (const row of ROWS) {
    let x = 0
    for (const ch of row.text) {
      const w = ch === ' ' ? 0.35 : /[A-Za-z=→]/.test(ch) ? 0.72 : 1
      if (ch !== ' ') {
        const s = row.size * (/[a-z]/.test(ch) ? 0.9 : 1)
        const jx = (r() - 0.5) * 4
        const jy = (r() - 0.5) * 5
        for (const st of G[ch]!) {
          const pts = catmull(st.map(([u, v]) => [u + (r() - 0.5) * 0.04, v + (r() - 0.5) * 0.04] as P))
          out.push(pts.map(([u, v]) => ({ x: x + jx + u * s * w - v * s * 0.08, y: row.y + jy + v * s })))
        }
      }
      x += row.size * w * 0.98
    }
  }
  return out
}

/** 笔迹文件：一组，钢笔中档，墨水黑 */
export function inkFile(): string {
  const lines = ['{"ink":1}', `{"g":"${GROUP.id}","x":${GROUP.x},"y":${GROUP.y}}`]
  strokes().forEach((s, i) => {
    const n = s.length
    const pts = s.map((p, k) => {
      const w = 3.4 * (0.85 + 0.25 * Math.sin((Math.PI * k) / n))
      return { x: p.x, y: p.y, w, f: 0.3 + 0.7 * Math.sin((Math.PI * (k + 1)) / (n + 1)), t: k / 240, az: 0, al: Math.PI / 2, h: w, o: 1 }
    })
    lines.push(`{"id":"s${String(i).padStart(7, '0')}","g":"${GROUP.id}","pen":"pen","c":"#1d2421","seed":${i + 3},"p":"${encodePoints(pts)}"}`)
  })
  return lines.join('\n') + '\n'
}
