/**
 * 拦广告的引擎在单独的进程里合成（Electron utilityProcess，同生长图）：真的 EasyList + EasyPrivacy 十几万条规则，解析、建引擎、序列化、写盘
 * 在主进程里一次要占 250 毫秒上下，加上自定义规则再一两百毫秒，软件会卡（task-m73jf 量过）。这里做完，把序列化好的引擎交回主进程，
 * 主进程只 deserialize（十几毫秒）。规则文本、引擎文件都在主进程给的路径里，这里读写。
 */
import { ElectronBlocker, parseFilters } from '@ghostery/adblocker-electron'
import { atomicWrite } from '@cn/plugin-api/main'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setPriority } from 'node:os'
import type { BuildJob, BuildResult } from './build-job'

try {
  setPriority(10)
} catch {
  // 调不了优先级（权限）就照常跑
}

const CFG = { loadCosmeticFilters: true, loadNetworkFilters: true, enableMutationObserver: true }

async function build(job: BuildJob): Promise<BuildResult> {
  const texts: string[] = []
  for (const l of job.lists) {
    try {
      texts.push(await readFile(l.file, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true, missing: l.key }
      throw e
    }
  }
  const net: ReturnType<typeof parseFilters>['networkFilters'] = []
  const cos: ReturnType<typeof parseFilters>['cosmeticFilters'] = []
  const pre: ReturnType<typeof parseFilters>['preprocessors'] = []
  const track: number[] = []
  const rules: Record<string, number> = {}
  job.lists.forEach((l, i) => {
    const f = parseFilters(texts[i]!, CFG)
    net.push(...f.networkFilters)
    cos.push(...f.cosmeticFilters)
    pre.push(...f.preprocessors)
    if (l.kind === 'tracking') for (const n of f.networkFilters) track.push(n.getId())
    rules[l.key] = f.networkFilters.length + f.cosmeticFilters.length
  })
  // 自定义规则一起合进去（算广告）：主进程不再一条条往引擎上加
  const c = parseFilters(job.custom, CFG)
  net.push(...c.networkFilters)
  cos.push(...c.cosmeticFilters)
  const e = new ElectronBlocker({ networkFilters: net, cosmeticFilters: cos, preprocessors: pre, config: CFG })
  try {
    e.updateResources(await readFile(job.resources, 'utf8'), 'local')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[adblock] 重定向用的资源读不出来', (err as Error).message)
  }
  const bin = e.serialize()
  const ids = new Float64Array(track)
  await mkdir(dirname(job.engineFile), { recursive: true })
  await atomicWrite(job.engineFile, bin)
  await atomicWrite(job.trackFile, new Uint8Array(ids.buffer))
  return { ok: true, bin, track: ids, rules, customRules: c.networkFilters.length + c.cosmeticFilters.length }
}

process.parentPort.on('message', (m) => {
  void build(m.data as BuildJob).then(
    (r) => process.parentPort.postMessage(r),
    (err: unknown) => process.parentPort.postMessage({ ok: false, error: String((err as Error).message ?? err) } satisfies BuildResult),
  )
})
