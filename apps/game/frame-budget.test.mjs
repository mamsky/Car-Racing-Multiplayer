import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameBudget } from './src/frame-budget.ts'

for (const interval of [250, 500, 1100]) {
  test(`reduces scale for sustained ${interval}ms frames`, () => {
    const budget = frameBudget()
    const changes = []
    for (let now = 0; now <= 6000; now += interval) {
      if (budget.frame(now, false)) changes.push(budget.scale)
    }
    assert.equal(changes[0], .9)
    assert.equal(changes[1], .8)
    assert.equal(budget.fps, 1000 / interval)
  })
}

test('isolated stalls, hidden frames and backwards clocks break slow streaks', () => {
  for (const interruption of ['stall', 'hidden', 'backwards']) {
    const budget = frameBudget()
    for (let now = 0; now <= 1000; now += 50) budget.frame(now, false)
    const resume = interruption === 'backwards' ? 0 : 1500
    budget.frame(resume, interruption === 'hidden')
    for (let now = resume; now <= resume + 1000; now += 50) budget.frame(now, false)
    assert.equal(budget.scale, 1, interruption)
  }
})

test('hidden frames break consecutive stalls even after a long pause', () => {
  const budget = frameBudget()
  budget.frame(0, false)
  budget.frame(1000, false)
  budget.frame(2000, true)
  budget.frame(6000, false)
  budget.frame(7000, false)
  budget.frame(8000, false)
  assert.equal(budget.scale, 1)
})
