import assert from 'node:assert/strict'
import {test} from 'node:test'
import {generateLayout} from '../shared/generate.ts'
import {golfWord, type RunResult, shareText, starsFor} from './share.ts'

test('stars: pocket, par, gems; a hint caps at two', () => {
  const base = {
    pocketed: true,
    shots: 2,
    par: 3,
    gems: 3,
    gemTotal: 3,
    hint: false,
  }
  assert.equal(starsFor(base), 3)
  assert.equal(starsFor({...base, gems: 1}), 2)
  assert.equal(starsFor({...base, shots: 5, gems: 1}), 1)
  assert.equal(starsFor({...base, hint: true}), 2)
  assert.equal(starsFor({...base, pocketed: false}), 0)
  assert.equal(starsFor({...base, gemTotal: 0, gems: 0, shots: 1}), 3)
  assert.equal(starsFor({...base, gemTotal: 0, gems: 0, shots: 2}), 2)
})

test('golf words', () => {
  assert.equal(golfWord(1, 3), 'ACE!')
  assert.equal(golfWord(2, 3), 'BIRDIE!')
  assert.equal(golfWord(3, 3), 'PAR')
  assert.equal(golfWord(4, 3), 'BOGEY')
})

test('share text is a compact emoji grid', () => {
  const layout = generateLayout('2026-12-16')
  const r: RunResult = {
    pocketed: true,
    shots: 2,
    par: layout.par,
    stars: 3,
    score: 2700,
    chips: 300,
    mult: 6,
    parBonus: 500,
    gemBonus: 200,
    gems: 2,
    gemTotal: 2,
    hint: false,
    log: [
      {pocketed: false, lip: 12},
      {pocketed: true, lip: 0},
    ],
    dateKey: '2026-12-16',
    newBest: true,
  }
  const text = shareText(r, layout, 4)
  const lines = text.split('\n')
  assert.match(lines[0] ?? '', /^CAROM #29 · 16 Dec/)
  assert.match(lines[1] ?? '', /⭐⭐⭐ {2}2\/3 · 2,700 pts/)
  assert.equal(lines[2], '🟨🟩')
  assert.equal(lines[3], '💎💎')
  assert.ok(text.includes('🔥4'))
  assert.ok(lines.length <= 5)
})
