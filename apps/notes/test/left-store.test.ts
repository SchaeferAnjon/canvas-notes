// 左栏设置在界面这边的一份（renderer/files/left-store.ts）连着改几次、改的时候正好在重读：
// 回来的旧结果不能盖掉后改的，后一次改要在前一次改完的上面改（task-98vlt：step23 机器忙时「游记」那一格不见了、左栏.json 少一次改动）。
// 主进程是假的：每次 left / doLeft 都挂着，测试自己决定哪个先回来，把机器忙时会出现的先后顺序一个个摆出来；doLeft 回来时在假的盘上照做那个操作。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyLeft, defaultLeft, type LeftConfig, type LeftOp, putLeft } from '../src/shared/left'

type Pending<T> = { op?: LeftOp; resolve(v: T): void }
let gets: Pending<LeftConfig>[]
let sets: Pending<LeftConfig>[]
/** 假的「盘上的文件」：doLeft 回来时才算做好 */
let disk: LeftConfig

function fakeMain() {
  gets = []
  sets = []
  disk = defaultLeft()
  vi.stubGlobal('window', {
    cnFolder: {
      left: () => new Promise<LeftConfig>((resolve) => gets.push({ resolve })),
      doLeft: (op: LeftOp) =>
        new Promise<LeftConfig>((resolve) =>
          sets.push({
            op,
            resolve: (v) => {
              disk = v
              resolve(v)
            },
          }),
        ),
    },
  })
}

/** 主进程做完第 i 个挂着的操作：在假的盘上照做，回给界面 */
const done = (i = 0) => {
  const w = sets.splice(i, 1)[0]!
  w.resolve(applyLeft(disk, w.op!))
}

/** 让挂着的 promise 往下走几步 */
const settle = () => new Promise((r) => setTimeout(r, 0))

async function store() {
  vi.resetModules()
  return import('../src/renderer/files/left-store')
}

beforeEach(fakeMain)

describe('左栏设置：连着改、改的时候重读', () => {
  it('连点两下（换图标、再换颜色），第一下写回来时第二下还没写完：界面不退回第一下，第三下在第二下上面改，最后落盘三下都在', async () => {
    const s = await store()
    const A: LeftOp = { op: 'look', folder: '写作/游记', look: { icon: 'edit' } }
    const B: LeftOp = { op: 'look', folder: '写作/游记', look: { color: 'orange' } }
    const C: LeftOp = { op: 'put', folder: '写作/游记', before: null }
    const a = s.updateLeft(A)
    const b = s.updateLeft(B)
    expect(s.leftConfig().looks['写作/游记']).toEqual({ icon: 'edit', color: 'orange' })
    // 主进程按顺序一个个写：先回第一下
    await settle()
    done()
    await settle()
    // 第一下写回来了，界面上还是两下都在
    expect(s.leftConfig().looks['写作/游记']).toEqual({ icon: 'edit', color: 'orange' })
    // 第二下还没写完时点第三下
    const c = s.updateLeft(C)
    while (sets.length) {
      done()
      await settle()
    }
    await Promise.all([a, b, c])
    const want = { left: [...defaultLeft().left, '写作/游记'], looks: { '写作/游记': { icon: 'edit', color: 'orange' } } }
    expect(s.leftConfig()).toMatchObject(want)
    expect(disk).toMatchObject(want)
  })

  it('写一个接一个发：前一次写完才发下一次（主进程那边落盘顺序就是点的顺序）', async () => {
    const s = await store()
    void s.updateLeft({ op: 'put', folder: '写作/游记', before: null })
    void s.updateLeft({ op: 'put', folder: '生活/旅行', before: null })
    await settle()
    expect(sets).toHaveLength(1)
    done()
    await settle()
    expect(sets).toHaveLength(1)
    expect(sets[0]!.op).toEqual({ op: 'put', folder: '生活/旅行', before: null })
  })

  it('重读发出去以后才改（添加到图标栏），改的写完了旧的读才回来：不拿旧的盖掉，「游记」那一格还在', async () => {
    const s = await store()
    // 文件变了的通知（比如刚开的文件夹首页写了别的文件）让界面重读：这时盘上还没有游记
    const load = s.loadLeft()
    // 读还在路上，用户点了「添加到图标栏」
    const add = s.updateLeft({ op: 'put', folder: '写作/游记', before: null })
    await settle()
    done()
    await add
    // 机器忙：读（开文件在写之前）比写晚回来，带着没有游记的旧文件
    gets[0]!.resolve(defaultLeft())
    await load
    expect(s.leftConfig().left).toContain('写作/游记')
  })

  it('写的时候发出去的重读、在写完以后才回来：同样不用', async () => {
    const s = await store()
    const add = s.updateLeft({ op: 'put', folder: '写作/游记', before: null })
    const load = s.loadLeft()
    await settle()
    done()
    await add
    gets[0]!.resolve(defaultLeft())
    await load
    expect(s.leftConfig().left).toContain('写作/游记')
  })

  it('写的时候主进程也改了（文件夹改名跟着换路径），那次重读被丢了：都写完了再读一次，换过的路径跟上', async () => {
    const s = await store()
    const add = s.updateLeft({ op: 'put', folder: '生活/旅行', before: null })
    // 改名那边写完报了一声，界面去读：这时界面自己的还没写完，这次读不用
    const load = s.loadLeft()
    await settle()
    // 盘上：AI 刚把摘在图标栏的「写作/游记」改名成「写作/旅途」
    disk = putLeft(defaultLeft(), '写作/旅途')
    gets[0]!.resolve(disk)
    done()
    await Promise.all([add, load])
    // 都写完了自己再读一次：读到盘上两边都在的
    await settle()
    expect(gets).toHaveLength(2)
    gets[1]!.resolve(disk)
    await settle()
    expect(s.leftConfig().left).toEqual(expect.arrayContaining(['写作/旅途', '生活/旅行']))
  })

  it('没在改的时候重读：照读回来的（别的电脑改的、文件夹改名跟着换的）', async () => {
    const s = await store()
    const load = s.loadLeft()
    const other = putLeft(defaultLeft(), '项目/画布')
    gets[0]!.resolve(other)
    await load
    expect(s.leftConfig()).toEqual(other)
  })
})
