/**
 * 一秒几十次的改动（AI 边答边出字）：数据当场改，界面一帧只通知一次（task-b1xpz）。
 * 对话这种模块里的数据用 useSyncExternalStore 接到 React，每通知一次 React 就同步重画一次所有用到它的地方。以前一段字通知一次：
 * 界面进程忙的时候（一帧几百毫秒）攒着的几十段字一起到，几十次同步重画连着来；提交后 effect 里排的更新一直轮不到，
 * React 把这一串当成套娃更新，数到 50 抛 #185（Maximum update depth exceeded，用户 12-14 的 main.log 每秒一次），界面也一直在重画。
 * now：马上通知（发问、停下、开旁支这种人点出来的），顺手取消还没到的那一次；soon：这一帧画之前通知，同一帧里叫几次只通知一次。
 */
export function frameNotify(notify: () => void): { now: () => void; soon: () => void } {
  let raf = 0
  const now = () => {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    notify()
  }
  return {
    now,
    soon: () => {
      if (!raf) raf = requestAnimationFrame(now)
    },
  }
}
