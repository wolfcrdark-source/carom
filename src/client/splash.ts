import {requestExpandedMode} from '@devvit/web/client'
import {formatUtcLabel, utcDateKey} from '../shared/daily.ts'
import {generateLayout, MODIFIERS, THEMES} from '../shared/generate.ts'
import {TABLE_H, TABLE_W} from '../shared/physics.ts'
import {fetchDaily} from './fetch.ts'

const startBtn = document.getElementById('start-btn') as HTMLButtonElement
const dateLabel = document.getElementById('date-label')
const themeLabel = document.getElementById('theme-label')
const twistLabel = document.getElementById('twist-label')
const metaLabel = document.getElementById('meta-label')
const dateKey = utcDateKey()
const layout = generateLayout(dateKey)
const theme = THEMES[layout.theme]
const mod = MODIFIERS[layout.modifier]

if (dateLabel)
  dateLabel.textContent = `TABLE #${layout.puzzleNo} · ${formatUtcLabel(dateKey)}`
if (themeLabel) themeLabel.textContent = `${theme.emoji} ${theme.name}`
if (twistLabel) {
  twistLabel.textContent =
    (layout.modifier !== 'none' ? `Twist: ${mod.emoji} ${mod.name} · ` : '') +
    'Par ' +
    layout.par
}

let localStars = -1
try {
  const raw = localStorage.getItem('carom.v2')
  const save = raw
    ? (JSON.parse(raw) as {best?: Record<string, {stars: number}>})
    : null
  const best = save?.best?.[dateKey]
  if (best) {
    localStars = best.stars
    startBtn.textContent = 'PLAY AGAIN ▶'
  }
} catch {
  // ignore
}
if (metaLabel && localStars >= 0) {
  metaLabel.textContent = `Today: ${'★'.repeat(localStars)}${'☆'.repeat(3 - localStars)}`
}

void fetchDaily(dateKey).then(data => {
  if (!metaLabel || !data) return
  const parts: string[] = []
  if (localStars >= 0)
    parts.push(`Today: ${'★'.repeat(localStars)}${'☆'.repeat(3 - localStars)}`)
  if (data.me && data.me.streak > 0)
    parts.push(`🔥 ${data.me.streak} day streak`)
  if (data.leaderboard.length)
    parts.push(`${data.leaderboard.length} on the board`)
  metaLabel.textContent = parts.join(' · ')
})

// Mini preview of today's table (no solution shown).
const canvas = document.getElementById('preview') as HTMLCanvasElement | null
const ctx = canvas?.getContext('2d') ?? null
let t = 0
function draw(): void {
  if (!ctx) return
  t += 1 / 60
  const g = ctx.createRadialGradient(195, 300, 30, 195, 320, 380)
  g.addColorStop(0, `hsl(${theme.hue},42%,24%)`)
  g.addColorStop(1, `hsl(${theme.hue},50%,7%)`)
  ctx.fillStyle = '#3b1e0f'
  ctx.fillRect(0, 0, TABLE_W, TABLE_H)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.roundRect(20, 20, TABLE_W - 40, TABLE_H - 40, 16)
  ctx.fill()
  const p = layout.pocket
  ctx.fillStyle = `rgba(255,200,100,${0.12 + Math.sin(t * 3) * 0.05})`
  ctx.beginPath()
  ctx.arc(p.x, p.y, p.r * 2.2, 0, Math.PI * 2)
  ctx.fill()
  circle(p.x, p.y, p.r, '#050505', '#e2b45c', 5)
  for (const w of layout.walls) {
    ctx.strokeStyle = '#e2b45c'
    ctx.lineWidth = 8
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(w.x1, w.y1)
    ctx.lineTo(w.x2, w.y2)
    ctx.stroke()
  }
  for (const pin of layout.pins)
    circle(pin.x, pin.y, pin.r, '#20160e', '#c9a15a', 3)
  for (const pop of layout.pops)
    circle(pop.x, pop.y, pop.r, '#2a0b26', '#ff4fd8', 4)
  for (const pr of layout.portals) {
    circle(pr.a.x, pr.a.y, pr.a.r, '#000', '#b07cff', 4)
    circle(pr.b.x, pr.b.y, pr.b.r, '#000', '#36e0ff', 4)
  }
  for (const b of layout.boosters)
    circle(b.x, b.y, b.r, 'rgba(60,44,6,0.9)', '#ffd84a', 3)
  for (const m of layout.movers) {
    const s = Math.sin(t * 2)
    circle(m.x + m.dx * s, m.y + m.dy * s, m.r, '#20160e', '#7dffc8', 3)
  }
  for (const gem of layout.gems)
    circle(
      gem.x,
      gem.y + Math.sin(t * 3 + gem.x) * 2,
      gem.r,
      '#5ff2ff',
      '#ffffff',
      1.5,
    )
  circle(layout.cue.x, layout.cue.y, 11, '#f6f0e2', '#c9a15a', 2)
  // launch hint arrow
  const bob = Math.sin(t * 5) * 6
  ctx.fillStyle = 'rgba(255,240,200,0.8)'
  ctx.beginPath()
  ctx.moveTo(layout.cue.x, layout.cue.y - 34 - bob)
  ctx.lineTo(layout.cue.x + 10, layout.cue.y - 20 - bob)
  ctx.lineTo(layout.cue.x - 10, layout.cue.y - 20 - bob)
  ctx.closePath()
  ctx.fill()
  requestAnimationFrame(draw)
}
function circle(
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string,
  w: number,
): void {
  if (!ctx) return
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = stroke
  ctx.lineWidth = w
  ctx.stroke()
}
requestAnimationFrame(draw)

startBtn.addEventListener('click', ev => {
  const local =
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1' ||
    location.protocol === 'file:'
  if (local) {
    location.href = 'game.html'
    return
  }
  try {
    requestExpandedMode(ev, 'game')
  } catch {
    location.href = 'game.html'
  }
})
