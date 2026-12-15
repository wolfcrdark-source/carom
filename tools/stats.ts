import {generateLayout} from '../src/client/generate.ts'
import {utcDateKey} from '../src/shared/daily.ts'

for (let i = 0; i < 21; i++) {
  const k = utcDateKey(new Date(Date.UTC(2026, 11, 10 + i)))
  const t0 = performance.now()
  const l = generateLayout(k)
  console.log(
    k,
    `#${l.puzzleNo}`,
    l.theme,
    l.modifier,
    'par',
    l.par,
    'rate',
    l.solutionRate.toFixed(3),
    'gems',
    l.gems.length,
    'pins',
    l.pins.length,
    'pop',
    l.pops.length,
    'portal',
    l.portals.length,
    'boost',
    l.boosters.length,
    'mover',
    l.movers.length,
    `${(performance.now() - t0).toFixed(0)}ms`,
  )
}
