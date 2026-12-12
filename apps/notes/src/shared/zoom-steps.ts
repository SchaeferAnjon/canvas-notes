/**
 * 按档位放大、缩小一步：白板（renderer/board-zoom.ts）、PDF（renderer/reading/pdf-zoom.ts）、网页（shared/web-zoom.ts）共用。
 * 从当前比例往那边找下一档；不在档位上时先到那边最近的一档；到头了回 null（各自停在自己的上下限）
 */
export function nextStep(steps: readonly number[], cur: number, dir: 1 | -1): number | null {
  if (dir > 0) return steps.find((s) => s > cur + 0.001) ?? null
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i]! < cur - 0.001) return steps[i]!
  return null
}

/** 两指轻点两下记着的：放大前是多少、放大到了多少（白板、PDF、各栏共用） */
export interface SmartMem {
  from: number | null
  to: number | null
}

/**
 * 两指轻点两下（智能缩放，task-7wj77）：还停在上次放大到的比例就回到放大前（照 Chrome、Safari 再点两下回去），
 * 不然记下现在的比例、放到 up（调用的一方算好、夹好范围）。返回要缩到的比例
 */
export function smartToggle(mem: SmartMem, cur: number, up: number): number {
  if (mem.to !== null && mem.from !== null && Math.abs(cur - mem.to) < 0.001) {
    const back = mem.from
    mem.from = mem.to = null
    return back
  }
  mem.from = cur
  mem.to = up
  return up
}
