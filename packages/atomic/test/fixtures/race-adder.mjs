// 子进程：照 TaskVault.change 的做法往同一篇连着加 n 条（读、接一行、带 expect 原子写，外面改过就重读重做，最多 5 次），
// 两个这样的进程同时跑，看有没有悄悄丢的（task-d0gjb）。
// node race-adder.mjs <目标> <名字> <条数> <锁目录|->
// 最后在 stdout 写一行 JSON：{ ok: 加成的条数, failed: 明确报错的条数 }
const [target, tag, n, lock] = process.argv.slice(2)
const { atomicWrite, ChangedOutsideError, readStamped, setLockDir } = await import(new URL('../../src/index.ts', import.meta.url).href)
setLockDir(lock === '-' ? null : lock)

let ok = 0
let failed = 0
for (let i = 0; i < Number(n); i++) {
  let done = false
  for (let tries = 0; tries <= 5 && !done; tries++) {
    const cur = await readStamped(target)
    const text = (cur ? cur.bytes.toString('utf8') : '') + `- [ ] ${tag} ${i}\n`
    try {
      await atomicWrite(target, text, { expect: cur ? cur.stamp : null })
      done = true
    } catch (e) {
      if (!(e instanceof ChangedOutsideError) && e?.code !== 'ELOCKED') throw e
      // 同 TaskVault.change：撞上了隔一小会儿（随机，越往后越长）再重读重做，两个程序不再步调一致地一起撞
      await new Promise((r) => setTimeout(r, Math.random() * 10 * (tries + 1)))
    }
  }
  if (done) ok++
  else failed++
}
process.stdout.write(JSON.stringify({ ok, failed }) + '\n')
