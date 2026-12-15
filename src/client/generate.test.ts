import assert from 'node:assert/strict'
import {test} from 'node:test'
import {utcDateKey} from '../shared/daily.ts'
import {
  EASY_FIXTURE_KEY,
  generateLayout,
  simulateBumper,
  type ThemeId,
  TUTORIAL_KEY,
  themeFor,
  tryBumper,
} from './generate.ts'

test('tutorial table is solvable with its witness', () => {
  const layout = generateLayout(TUTORIAL_KEY)
  assert.ok(layout.witness, 'tutorial needs a witness bumper')
  assert.equal(tryBumper(layout, layout.witness!), true)
})

test('easy fixture is solvable with its witness', () => {
  const layout = generateLayout(EASY_FIXTURE_KEY)
  assert.ok(layout.witness, 'fixture needs a witness bumper')
  assert.equal(tryBumper(layout, layout.witness!), true)
})

test('weekday themes rotate', () => {
  assert.equal(themeFor('2026-12-14'), 'classic')
  assert.equal(themeFor('2026-12-16'), 'portal')
  assert.equal(themeFor('2026-12-19'), 'carnival')
})

test('45 daily tables are solvable, 3 stars reachable, mechanics show up', () => {
  const keys = [
    utcDateKey(),
    ...Array.from({length: 45}, (_, i) =>
      utcDateKey(new Date(Date.UTC(2026, 11, 1 + i))),
    ),
  ]
  const seen = new Set<ThemeId>()
  let withMechanic = 0
  for (const key of keys) {
    const layout = generateLayout(key)
    assert.ok(layout.witness, `${key} has no witness`)
    assert.equal(
      tryBumper(layout, layout.witness!),
      true,
      `${key} witness failed`,
    )
    assert.ok(layout.par >= 1 && layout.par <= 3)
    const sim = simulateBumper(layout, layout.witness)
    assert.equal(
      sim.gems.length,
      layout.gems.length,
      `${key} gems not on witness path`,
    )
    seen.add(layout.theme)
    if (
      layout.pops.length +
        layout.portals.length +
        layout.boosters.length +
        layout.movers.length >
      0
    ) {
      withMechanic++
    }
  }
  assert.ok(seen.size >= 5, `expected most themes, saw ${[...seen].join(',')}`)
  assert.ok(withMechanic >= 25, `only ${withMechanic} tables had a mechanic`)
})

test('generation is deterministic', () => {
  const a = generateLayout('2027-01-03')
  const b = generateLayout('2027-01-03')
  assert.deepEqual(a, b)
})
