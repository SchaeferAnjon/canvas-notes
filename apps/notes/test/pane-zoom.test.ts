import { describe, expect, it } from 'vitest'
import { nextStep, smartToggle } from '../src/shared/zoom-steps'

const PANE_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

describe('两指轻点两下（task-7wj77）', () => {
  it('第一次放到给的比例，还停在那里时再点回到放大前', () => {
    const mem = { from: null, to: null }
    expect(smartToggle(mem, 1, 1.1)).toBe(1.1)
    expect(smartToggle(mem, 1.1, 1.25)).toBe(1)
  })
  it('放大以后又按过 ⌘+（不停在轻点放到的比例）：再点两下是从现在再放大一档，不是回去', () => {
    const mem = { from: null, to: null }
    smartToggle(mem, 1, 1.1)
    expect(smartToggle(mem, 1.25, 1.5)).toBe(1.5)
    expect(smartToggle(mem, 1.5, 1.75)).toBe(1.25)
  })
  it('各栏的档位：100% 往上一档 110%、往下一档 90%，到头停住', () => {
    expect(nextStep(PANE_STEPS, 1, 1)).toBe(1.1)
    expect(nextStep(PANE_STEPS, 1, -1)).toBe(0.9)
    expect(nextStep(PANE_STEPS, 2, 1)).toBeNull()
    expect(nextStep(PANE_STEPS, 0.8, -1)).toBeNull()
  })
})
