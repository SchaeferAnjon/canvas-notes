/**
 * 跟日子走的测试（待办分「今天 / 过期」、「今天 10:34」「昨天」这类写法、这周的周记、几点的问候）用的「今天」和「现在」（task-d5lwr）：
 * 测试进程载入时定一次今天，开软件时把 CLOCK 交给 launch，软件的钟（主进程和界面同一个，src/shared/test-clock.ts）从这一天的中午起走。
 * 全套跑过零点时，夹具里写的日子和时刻、断言里算的日子、软件认的今天还是同一天；中午离两头都远，一条测试跑不过零点。
 * 夹具里「几小时前问的」「三天前跑的」一律从 NOW 往前算，别用 Date.now()（那是真钟，半夜跑时几小时前就是昨天）。
 * 守门：test/e2e-clock-guard.test.ts 扫 e2e，断言今天 / 昨天、自己算日子的测试没用这里的钟就报错。
 */
const pad = (n: number) => String(n).padStart(2, '0')
/** 本机日期「2026-12-11」 */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const TODAY = new Date()
TODAY.setHours(12, 0, 0, 0)

/** 软件启动那一刻的「现在」（今天中午 12:00，毫秒）：夹具里的时刻从它往前、往后算 */
export const NOW = TODAY.getTime()

/** 今天往后（负数往前）n 天的日期「2026-12-11」 */
export function day(n: number): string {
  const d = new Date(TODAY)
  d.setDate(d.getDate() + n)
  return iso(d)
}

/** launch 的 env：软件的「现在」是今天的 hm（「09:00」），之后照常走。测「几点以前 / 以后」不一样的用它 */
export const clockAt = (hm: string) => ({ CN_E2E_NOW: `${day(0)}T${hm}:00` })

/** launch 的 env：软件的「现在」是今天中午 12:00，之后照常走 */
export const CLOCK = clockAt('12:00')
