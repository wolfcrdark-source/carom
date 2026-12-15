import {formatUtcLabel} from '../shared/daily.ts'
import {
  type Layout,
  MODIFIERS,
  THEMES,
  TUTORIAL_KEY,
} from '../shared/generate.ts'

export type ShotLog = {pocketed: boolean; lip: number}

export type RunResult = {
  pocketed: boolean
  shots: number
  par: number
  stars: number
  score: number
  chips: number
  mult: number
  parBonus: number
  gemBonus: number
  gems: number
  gemTotal: number
  hint: boolean
  log: ShotLog[]
  dateKey: string
  newBest: boolean
}

export function starsFor(r: {
  pocketed: boolean
  shots: number
  par: number
  gems: number
  gemTotal: number
  hint: boolean
}): number {
  if (!r.pocketed) return 0
  let s = 1
  if (r.shots <= r.par) s++
  const third = r.gemTotal > 0 ? r.gems >= r.gemTotal : r.shots === 1
  if (third) s++
  if (r.hint) s = Math.min(s, 2)
  return s
}

export function golfWord(shots: number, par: number): string {
  if (shots === 1) return 'ACE!'
  const d = shots - par
  if (d <= -2) return 'EAGLE!'
  if (d === -1) return 'BIRDIE!'
  if (d === 0) return 'PAR'
  if (d === 1) return 'BOGEY'
  return 'POCKETED'
}

export function shotSquare(s: ShotLog): string {
  if (s.pocketed) return '🟩'
  if (s.lip < 30) return '🟨'
  if (s.lip < 90) return '🟧'
  return '🟥'
}

export function shareText(
  r: RunResult,
  layout: Layout,
  streak: number,
): string {
  const theme = THEMES[layout.theme]
  const mod = MODIFIERS[layout.modifier]
  const daily = /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
  const label = daily
    ? '#' +
      layout.puzzleNo +
      ' · ' +
      formatUtcLabel(r.dateKey).replace(' · UTC', '')
    : r.dateKey === TUTORIAL_KEY
      ? 'first table'
      : 'practice'
  const stars = '⭐'.repeat(r.stars) + '☆'.repeat(3 - r.stars)
  const lines = [
    `CAROM ${label} ${theme.emoji}`,
    stars +
      '  ' +
      r.shots +
      '/' +
      r.par +
      ' · ' +
      r.score.toLocaleString('en-US') +
      ' pts',
    r.log.map(shotSquare).join(''),
  ]
  if (r.gemTotal > 0) {
    lines.push(
      '💎'.repeat(r.gems) + '▫️'.repeat(Math.max(0, r.gemTotal - r.gems)),
    )
  }
  const tail: string[] = []
  if (layout.modifier !== 'none') tail.push(`${mod.emoji} ${mod.name}`)
  if (daily && streak > 0) tail.push(`🔥${streak}`)
  if (r.hint) tail.push('💡')
  if (tail.length) lines.push(tail.join(' · '))
  return lines.join('\n')
}
