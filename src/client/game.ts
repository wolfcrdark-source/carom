import type {DailyRsp} from '../shared/api.ts'
import {formatUtcLabel, utcDateKey} from '../shared/daily.ts'
import {
  bumperOk,
  EASY_FIXTURE_KEY,
  generateLayout,
  type Layout,
  MODIFIERS,
  makeWorld,
  simulateBumper,
  THEMES,
  type ThemeId,
  TUTORIAL_KEY,
  themeFor,
} from '../shared/generate.ts'
import {
  BALL_R,
  type Ball,
  BUMPER_R,
  beginShot,
  type Circle,
  launchBall,
  moverPos,
  nearPocket,
  POCKET_R,
  SIM_DT,
  SIM_MAX_TIME,
  type StepEvent,
  stepWorldInfo,
  TABLE_H,
  TABLE_W,
  type World,
} from '../shared/physics.ts'
import {isMuted, setMuted, sfx, startMusic, unlockAudio} from './audio.ts'
import {fetchDaily, fetchPostScore} from './fetch.ts'
import {
  golfWord,
  type RunResult,
  type ShotLog,
  shareText,
  starsFor,
} from './share.ts'
import {SKINS, type SkinStats, skinById} from './skins.ts'

const SAVE_KEY = 'carom.v2'
const VIEW_W = 390
const VIEW_H = 760
const TABLE_Y = 60
const BAR_Y = TABLE_Y + TABLE_H
const HERO_S = 0.56
const HERO_X = (VIEW_W - TABLE_W * HERO_S) / 2
const HERO_Y = 124

type Mode =
  | 'title'
  | 'place'
  | 'rolling'
  | 'celebrate'
  | 'result'
  | 'case'
  | 'replay'
  | 'heat'
type Pt = {x: number; y: number}

type BestEntry = {shots: number; stars: number; score: number; path: Pt[]}

type Save = {
  mute: boolean
  seenTutorial: boolean
  streak: number
  bestStreak: number
  lastCompleted: string | null
  best: Record<string, BestEntry>
  practiceStars: number
  practiceTables: number
  aces: number
  threeStars: number
  seenThemes: string[]
  skin: string
  unlocked: string[]
}

function defaultSave(): Save {
  return {
    mute: false,
    seenTutorial: false,
    streak: 0,
    bestStreak: 0,
    lastCompleted: null,
    best: {},
    practiceStars: 0,
    practiceTables: 0,
    aces: 0,
    threeStars: 0,
    seenThemes: [],
    skin: 'ivory',
    unlocked: ['ivory'],
  }
}

function loadSave(): Save {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (raw) return {...defaultSave(), ...(JSON.parse(raw) as Partial<Save>)}
    const v1 = localStorage.getItem('carom.v1')
    if (v1) {
      const old = JSON.parse(v1) as Partial<Save>
      return {
        ...defaultSave(),
        seenTutorial: !!old.seenTutorial,
        streak: old.streak ?? 0,
        bestStreak: old.streak ?? 0,
        lastCompleted: old.lastCompleted ?? null,
      }
    }
  } catch {
    // fall through
  }
  return defaultSave()
}

function persist(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save))
  } catch {
    // ignore quota / private mode
  }
}

function queryParam(name: string): string | null {
  return new URLSearchParams(location.search).get(name)
}

const isDailyKey = (k: string) => /^\d{4}-\d{2}-\d{2}$/.test(k)

function nextStreak(dateKey: string): number {
  if (!isDailyKey(dateKey)) return save.streak
  if (save.lastCompleted === dateKey) return save.streak
  if (!save.lastCompleted) return 1
  const parts = save.lastCompleted.split('-').map(Number)
  const prev = new Date(
    Date.UTC(parts[0] ?? 0, (parts[1] ?? 1) - 1, parts[2] ?? 1),
  )
  prev.setUTCDate(prev.getUTCDate() + 1)
  return utcDateKey(prev) === dateKey ? save.streak + 1 : 1
}

function stats(): SkinStats {
  let stars = save.practiceStars
  let tables = save.practiceTables
  for (const b of Object.values(save.best)) {
    stars += b.stars
    tables++
  }
  return {
    stars,
    tables,
    bestStreak: Math.max(save.bestStreak, save.streak),
    threeStars: save.threeStars,
    aces: save.aces,
  }
}

const canvas = document.querySelector('#table') as HTMLCanvasElement
const maybeCtx = canvas.getContext('2d')
if (!maybeCtx) throw new Error('canvas')
let ctx: CanvasRenderingContext2D = maybeCtx

const save = loadSave()
setMuted(save.mute)

// ---------- run state ----------
let layout: Layout
let world: World
let ball: Ball
let bumper: Circle
let mode: Mode = 'title'
let prevMode: Mode = 'place'
let shots = 0
let path: Pt[] = []
let lastShot: Pt[] = []
let bestGhost: Pt[] = []
let closest = Infinity
let nearMiss = false
let result: RunResult | null = null
let board: DailyRsp | null = null
let tutorial = false
let gemHit: boolean[] = []
let shotLog: ShotLog[] = []
let hintUsed = false
let hintShown = false
let chips = 0
let mult = 1
let combo = 0
let shotT = 0
let simSteps = 0
let willPocket = false
let pocketStep = 0
let slowmo = 1
let zoom = 0
let heartT = 0
let celebrateT = 0
let resultT = 0
let introT = 0
let labelsT = 0
let coachSnapped = false
let aim: Pt[] = []
let aimHitsBumper = false
let unlockedNow: string[] = []
let copyMsg = ''
let copyUntil = 0
let resetT = 0
let missText = ''
let replaying: {username: string; shots: number} | null = null
let replayT = 0
let savedBumper: Circle | null = null
let winBumper: Circle | null = null

// ---------- fx state ----------
type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: string
  g: number
  drag: number
  shape: 'dot' | 'shard' | 'ring' | 'star'
  rot: number
}
type Popup = {
  x: number
  y: number
  text: string
  color: string
  life: number
  max: number
  size: number
  rot: number
}
let particles: Particle[] = []
let popups: Popup[] = []
let shake = 0
let hitStop = 0
let flash = 0
let flashColor = '255,236,190'
let bumperPulse = 0
const hitGlow = new Map<string, number>()
let wipe = 0
let wipeAction: (() => void) | null = null
let time = 0

const buttons: {id: string; x: number; y: number; w: number; h: number}[] = []

// ---------- table setup ----------
function defaultBumper(): Circle {
  const tries: Circle[] =
    tutorial && layout.witness
      ? [{x: layout.witness.x + 60, y: layout.witness.y + 40, r: BUMPER_R}]
      : []
  tries.push(
    {x: layout.cue.x, y: layout.cue.y - 100, r: BUMPER_R},
    {x: layout.cue.x + 50, y: layout.cue.y - 80, r: BUMPER_R},
    {x: layout.cue.x - 50, y: layout.cue.y - 80, r: BUMPER_R},
    {x: 80, y: 500, r: BUMPER_R},
    {x: 310, y: 500, r: BUMPER_R},
  )
  for (const t of tries) if (bumperOk(layout, t)) return t
  return tries[tries.length - 1]!
}

function loadTable(dateKey: string, isTutorial: boolean): void {
  tutorial = isTutorial
  layout = generateLayout(dateKey)
  world = makeWorld(layout, null)
  ball = world.ball
  bumper = defaultBumper()
  world.bumper = bumper
  gemHit = layout.gems.map(() => false)
  mode = 'place'
  shots = 0
  path = []
  lastShot = []
  shotLog = []
  closest = Infinity
  nearMiss = false
  hintUsed = false
  hintShown = false
  result = null
  coachSnapped = false
  particles = []
  popups = []
  unlockedNow = []
  resetT = 0
  missText = ''
  bestGhost = save.best[dateKey]?.path ?? []
  board = null
  introT = isTutorial ? 0 : 2.6
  labelsT = 6
  computeAim()
  if (isDailyKey(dateKey)) refreshBoard(dateKey)
}

function startDemo(): void {
  tutorial = false
  layout = generateLayout(TUTORIAL_KEY)
  world = makeWorld(layout, null)
  ball = world.ball
  bumper = {...(layout.witness ?? {x: 132, y: 445, r: BUMPER_R})}
  world.bumper = bumper
  gemHit = layout.gems.map(() => false)
  path = []
  demoT = 0.8
  mode = 'title'
}
let demoT = 0
let demoRound = 0

function wantDirectPlay(): boolean {
  return (
    queryParam('title') !== '1' &&
    (queryParam('date') !== null ||
      queryParam('tutorial') === '1' ||
      queryParam('skipTutorial') === '1')
  )
}

function playToday(): void {
  const forced = queryParam('date')
  const wantTutorial =
    queryParam('tutorial') === '1' ||
    (!forced && !save.seenTutorial && queryParam('skipTutorial') !== '1')
  if (wantTutorial) loadTable(TUTORIAL_KEY, true)
  else loadTable(forced || utcDateKey(), false)
}

function transition(action: () => void): void {
  if (wipe > 0) return
  sfx.whoosh()
  wipe = 0.0001
  wipeAction = action
}

// ---------- aim preview (Peggle-style: only to first contact) ----------
function computeAim(): void {
  aim = []
  aimHitsBumper = false
  if (!layout || !bumperOk(layout, bumper)) return
  const w = makeWorld(layout, bumper)
  launchBall(w.ball, layout.cue, w.phys?.launchSpeed)
  aim.push({x: w.ball.x, y: w.ball.y})
  let after = -1
  for (let i = 0; i < 400; i++) {
    const info = stepWorldInfo(w, SIM_DT)
    if (i % 3 === 0) aim.push({x: w.ball.x, y: w.ball.y})
    const solid = info.events.filter(e => e !== 'gem' && e !== 'stop')
    if (after < 0 && solid.length) {
      aimHitsBumper = solid.includes('bumper')
      after = aimHitsBumper ? 13 : 0
    }
    if (after >= 0) {
      if (after-- <= 0) break
    }
    if (info.events.includes('pocket') || info.events.includes('stop')) break
  }
  aim.push({x: w.ball.x, y: w.ball.y})
}

// ---------- shots ----------
function doLaunch(): boolean {
  if (mode !== 'place' || resetT > 0) return false
  if (!bumperOk(layout, bumper)) return false
  unlockAudio()
  introT = 0
  shots += 1
  world = makeWorld(layout, bumper)
  world.gemHit = gemHit.slice()
  ball = world.ball
  beginShot(world)
  launchBall(ball, layout.cue, world.phys?.launchSpeed)
  const pre = simulateBumper(layout, bumper)
  willPocket = pre.pocketed
  pocketStep = pre.steps
  simSteps = 0
  path = [{x: ball.x, y: ball.y}]
  closest = Math.hypot(ball.x - layout.pocket.x, ball.y - layout.pocket.y)
  nearMiss = false
  chips = 0
  mult = 1
  combo = 0
  shotT = 0
  slowmo = 1
  heartT = 0
  labelsT = Math.min(labelsT, 0.4)
  mode = 'rolling'
  sfx.launch()
  shake = Math.max(shake, 3)
  burst(ball.x, ball.y + 8, 14, '#ffe7a8', 120, 'dot')
  return true
}

function placeBumperAt(x: number, y: number): boolean {
  if (mode !== 'place' || resetT > 0) return false
  const next = {x, y, r: BUMPER_R}
  if (!bumperOk(layout, next)) return false
  bumper = next
  world.bumper = bumper
  if (tutorial && layout.witness && !coachSnapped) {
    if (Math.hypot(x - layout.witness.x, y - layout.witness.y) < 18) {
      bumper = {...layout.witness}
      world.bumper = bumper
      coachSnapped = true
      sfx.star(1)
      burst(bumper.x, bumper.y, 18, '#ffe7a8', 140, 'star')
      popup(bumper.x, bumper.y - 34, 'PERFECT', '#ffe7a8', 20)
    }
  }
  computeAim()
  return true
}

const POINTS: Partial<Record<StepEvent, [number, number, string]>> = {
  rail: [10, 0, ''],
  wall: [10, 0, ''],
  pin: [25, 0.5, ''],
  bumper: [50, 1, 'KISS'],
  pop: [40, 0.5, 'POP!'],
  mover: [60, 0.5, 'DODGE'],
  portal: [75, 1, 'WARP'],
  boost: [30, 0.5, 'ZOOM'],
  gem: [150, 1, 'GEM!'],
}

function step(): void {
  const info = stepWorldInfo(world, SIM_DT)
  simSteps++
  shotT += SIM_DT
  path.push({x: ball.x, y: ball.y})
  if (path.length > 900) path.shift()
  const d = Math.hypot(ball.x - layout.pocket.x, ball.y - layout.pocket.y)
  if (d < closest) closest = d
  if (nearPocket(ball, layout.pocket)) nearMiss = true
  const skin = skinById(save.skin)
  if (simSteps % 2 === 0) {
    const c =
      skin.trail === 'rainbow'
        ? `hsl(${(time * 300) % 360},90%,65%)`
        : skin.trail
    particles.push({
      x: ball.x + (Math.random() - 0.5) * 4,
      y: ball.y + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 20,
      vy: (Math.random() - 0.5) * 20,
      life: 0.45,
      max: 0.45,
      size: 3 + Math.random() * 2,
      color: c,
      g: 0,
      drag: 2,
      shape: 'dot',
      rot: 0,
    })
  }
  for (const ev of new Set(info.events)) {
    const pts = POINTS[ev]
    if (!pts) continue
    chips += pts[0]
    mult += pts[1]
    if (ev !== 'rail' && ev !== 'wall') combo++
    const label = pts[2] ? `${pts[2]} +${pts[0]}` : `+${pts[0]}`
    if (ev === 'bumper') {
      sfx.bumper(combo)
      buzz(12)
      bumperPulse = 1
      hitStop = 0.045
      shake = Math.max(shake, 5)
      burst(ball.x, ball.y, 12, skin.spark, 150, 'shard')
      popup(ball.x, ball.y - 22, label, '#ffd36b', 18)
    } else if (ev === 'pin' || ev === 'mover') {
      sfx.hit(combo)
      burst(ball.x, ball.y, 7, '#f3d989', 100, 'dot')
      popup(ball.x, ball.y - 20, label, '#f3ead6', 14)
      markGlow(ev, ball)
    } else if (ev === 'pop') {
      sfx.pop(combo)
      shake = Math.max(shake, 6)
      hitStop = 0.03
      burst(ball.x, ball.y, 16, '#ff5fd2', 190, 'ring')
      popup(ball.x, ball.y - 22, label, '#ff7be0', 18)
      markGlow('pop', ball)
    } else if (ev === 'portal') {
      sfx.portal()
      flash = 0.25
      flashColor = '170,120,255'
      burst(ball.x, ball.y, 22, '#b48cff', 170, 'ring')
      popup(ball.x, ball.y - 24, label, '#c9a8ff', 18)
    } else if (ev === 'boost') {
      sfx.boost()
      shake = Math.max(shake, 4)
      burst(ball.x, ball.y, 14, '#ffd84a', 200, 'shard')
      popup(ball.x, ball.y - 22, label, '#ffe066', 18)
    } else if (ev === 'gem' && info.gem >= 0) {
      if (!replaying) gemHit[info.gem] = true
      const got = gemHit.filter(Boolean).length
      sfx.gem(got)
      hitStop = 0.06
      shake = Math.max(shake, 5)
      burst(ball.x, ball.y, 26, '#7ff6ff', 220, 'shard')
      burst(ball.x, ball.y, 10, '#ffffff', 90, 'star')
      popup(ball.x, ball.y - 26, label, '#8ff8ff', 22)
    } else {
      sfx.rail()
    }
  }
  if (
    replaying &&
    (info.events.includes('pocket') ||
      info.events.includes('stop') ||
      shotT > SIM_MAX_TIME)
  ) {
    endReplay(info.events.includes('pocket'))
    return
  }
  if (info.events.includes('pocket')) {
    finishPocket()
    return
  }
  if (info.events.includes('stop') || shotT > SIM_MAX_TIME) missShot()
}

function startReplay(): void {
  const top = board?.topShot
  if (!top || mode !== 'result') return
  savedBumper = {...bumper}
  replaying = {username: top.username, shots: top.shots}
  bumper = {x: top.x, y: top.y, r: BUMPER_R}
  world = makeWorld(layout, bumper)
  world.gemHit = layout.gems.map(() => false)
  ball = world.ball
  beginShot(world)
  launchBall(ball, layout.cue, world.phys?.launchSpeed)
  const pre = simulateBumper(layout, bumper)
  willPocket = pre.pocketed
  pocketStep = pre.steps
  simSteps = 0
  shotT = 0
  chips = 0
  mult = 1
  combo = 0
  slowmo = 1
  path = [{x: ball.x, y: ball.y}]
  mode = 'rolling'
  sfx.launch()
}

function endReplay(pocketed: boolean): void {
  if (pocketed) {
    sfx.pocket()
    burst(layout.pocket.x, layout.pocket.y, 34, '#ffe7a8', 240, 'star')
    shake = 10
    flash = 0.4
  }
  slowmo = 1
  mode = 'replay'
  replayT = 1.6
}

function markGlow(kind: string, near: Pt): void {
  const list: Circle[] =
    kind === 'pop'
      ? layout.pops
      : kind === 'pin'
        ? layout.pins
        : layout.movers.map(m => ({...moverPos(m, world.t ?? 0), r: m.r}))
  let best = -1
  let bd = Infinity
  list.forEach((c, i) => {
    const d = Math.hypot(c.x - near.x, c.y - near.y)
    if (d < bd) {
      bd = d
      best = i
    }
  })
  if (best >= 0) hitGlow.set(kind + best, 1)
}

function missShot(): void {
  const lip = Math.max(0, closest - POCKET_R - BALL_R)
  shotLog.push({pocketed: false, lip})
  lastShot = path.slice()
  missText =
    nearMiss || lip < 30
      ? `SO CLOSE  ${lip.toFixed(0)}px`
      : `${lip.toFixed(0)}px from the lip`
  if (nearMiss || lip < 30) sfx.near()
  else sfx.miss()
  popup(
    195,
    300,
    nearMiss || lip < 30 ? 'SO CLOSE!' : 'MISS',
    nearMiss || lip < 30 ? '#ffd36b' : '#ff8a7a',
    40,
  )
  shake = Math.max(shake, 6)
  flash = 0.18
  flashColor = '120,20,20'
  mode = 'place'
  resetT = 0.7
  slowmo = 1
}

function finishPocket(): void {
  const lip = 0
  shotLog.push({pocketed: true, lip})
  winBumper = {...bumper}
  lastShot = path.slice()
  mode = 'celebrate'
  celebrateT = 0
  slowmo = 0.2
  hitStop = 0.14
  shake = 14
  flash = 0.6
  flashColor = '255,236,190'
  sfx.pocket()
  buzz([30, 40, 60])
  const p = layout.pocket
  burst(p.x, p.y, 40, '#ffe7a8', 260, 'star')
  burst(
    p.x,
    p.y,
    30,
    skinById(save.skin).trail === 'rainbow'
      ? '#ffffff'
      : skinById(save.skin).trail,
    320,
    'shard',
  )
  for (let i = 0; i < 4; i++) {
    setTimeout(
      () => firework(60 + Math.random() * 270, 120 + Math.random() * 300),
      250 + i * 220,
    )
  }
  popup(p.x, p.y - 40, golfWord(shots, layout.par), '#ffe7a8', 34)
  finish()
}

function finish(): void {
  const dateKey = layout.dateKey
  const daily = isDailyKey(dateKey)
  const gems = gemHit.filter(Boolean).length
  const shotScore = Math.round(chips * mult)
  const parBonus = shots <= layout.par ? (layout.par - shots + 1) * 250 : 0
  const gemBonus = gems * 100
  const stars = starsFor({
    pocketed: true,
    shots,
    par: layout.par,
    gems,
    gemTotal: layout.gems.length,
    hint: hintUsed,
  })
  const score = shotScore + parBonus + gemBonus
  const before = new Set(SKINS.filter(s => s.test(stats())).map(s => s.id))
  let newBest = false
  if (daily) {
    const prev = save.best[dateKey]
    if (
      !prev ||
      shots < prev.shots ||
      (shots === prev.shots && score > prev.score)
    ) {
      save.best[dateKey] = {
        shots: prev ? Math.min(prev.shots, shots) : shots,
        stars: Math.max(prev?.stars ?? 0, stars),
        score: Math.max(prev?.score ?? 0, score),
        path: lastShot.filter((_, i) => i % 3 === 0),
      }
      newBest = true
    } else if (stars > prev.stars) {
      prev.stars = stars
    }
    if (save.lastCompleted !== dateKey) {
      save.streak = nextStreak(dateKey)
      save.lastCompleted = dateKey
      save.bestStreak = Math.max(save.bestStreak, save.streak)
    }
  } else if (!tutorial && dateKey !== EASY_FIXTURE_KEY) {
    save.practiceStars += stars
    save.practiceTables++
  }
  if (shots === 1) save.aces++
  if (stars === 3) save.threeStars++
  if (tutorial) save.seenTutorial = true
  if (!save.seenThemes.includes(layout.theme))
    save.seenThemes.push(layout.theme)
  unlockedNow = SKINS.filter(
    s => s.test(stats()) && !before.has(s.id) && !save.unlocked.includes(s.id),
  ).map(s => s.id)
  for (const id of unlockedNow) save.unlocked.push(id)
  persist()
  result = {
    pocketed: true,
    shots,
    par: layout.par,
    stars,
    score,
    chips,
    mult,
    parBonus,
    gemBonus,
    gems,
    gemTotal: layout.gems.length,
    hint: hintUsed,
    log: shotLog.slice(),
    dateKey,
    newBest,
  }
  if (daily) submitBoard(dateKey, shots, stars, score)
}

function refreshBoard(dateKey: string): void {
  void fetchDaily(dateKey).then(data => {
    if (!data || layout.dateKey !== dateKey) return
    board = data
    if (data.me && data.me.streak > save.streak) {
      save.streak = data.me.streak
      persist()
    }
  })
}

function submitBoard(
  dateKey: string,
  n: number,
  stars: number,
  score: number,
): void {
  void fetchPostScore({
    dateKey,
    shots: n,
    pocketed: true,
    closest,
    stars,
    score,
    bumper: winBumper ? {x: winBumper.x, y: winBumper.y} : undefined,
  }).then(data => {
    if (!data || layout.dateKey !== dateKey) return
    board = data
    if (data.me && data.me.streak > 0) {
      save.streak = data.me.streak
      persist()
    }
  })
}

// ---------- fx helpers ----------
function buzz(ms: number | number[]): void {
  try {
    if (!isMuted()) navigator.vibrate?.(ms)
  } catch {
    // not supported
  }
}

function burst(
  x: number,
  y: number,
  n: number,
  color: string,
  spd: number,
  shape: Particle['shape'],
): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2
    const s = spd * (0.35 + Math.random() * 0.75)
    const life = 0.35 + Math.random() * 0.45
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life,
      max: life,
      size: shape === 'ring' ? 2 : 2 + Math.random() * 2.5,
      color,
      g: shape === 'shard' ? 260 : 0,
      drag: 2.2,
      shape,
      rot: Math.random() * 6,
    })
  }
  if (particles.length > 700) particles.splice(0, particles.length - 700)
}

function firework(x: number, y: number): void {
  const hues = [45, 320, 190, 140, 265]
  const h = hues[Math.floor(Math.random() * hues.length)]!
  burst(x, y, 34, `hsl(${h},95%,68%)`, 230, 'star')
  burst(x, y, 12, '#ffffff', 80, 'dot')
  sfx.tick()
}

function popup(
  x: number,
  y: number,
  text: string,
  color: string,
  size: number,
): void {
  // stack instead of overlapping when several things happen at once
  for (let guard = 0; guard < 6; guard++) {
    const clash = popups.some(
      q =>
        q.life > q.max * 0.45 &&
        Math.abs(q.y - y) < (q.size + size) * 0.55 &&
        Math.abs(q.x - x) < 90,
    )
    if (!clash) break
    y -= size + 6
  }
  popups.push({
    x,
    y,
    text,
    color,
    life: 1.1,
    max: 1.1,
    size,
    rot: (Math.random() - 0.5) * 0.25,
  })
}

function confetti(): void {
  for (let i = 0; i < 90; i++) {
    const life = 2 + Math.random() * 1.5
    particles.push({
      x: Math.random() * VIEW_W,
      y: -20 - Math.random() * 200 - TABLE_Y,
      vx: (Math.random() - 0.5) * 60,
      vy: 60 + Math.random() * 120,
      life,
      max: life,
      size: 3 + Math.random() * 3,
      color: `hsl(${Math.floor(Math.random() * 360)},90%,65%)`,
      g: 40,
      drag: 0.4,
      shape: 'shard',
      rot: Math.random() * 6,
    })
  }
}

// ---------- loop ----------
let acc = 0
let last = performance.now()
let starsPlayed = 0
const fast = queryParam('fast') === '1'

function tick(now: number): void {
  const raw = Math.min(0.05, (now - last) / 1000)
  last = now
  time += raw
  if (wipe > 0) {
    wipe += raw * 2.6
    if (wipe >= 0.5 && wipeAction) {
      const a = wipeAction
      wipeAction = null
      a()
    }
    if (wipe >= 1) wipe = 0
  }
  if (mode === 'title') demoTick(raw)
  if (mode === 'rolling') {
    const remain = pocketStep - simSteps
    const d = Math.hypot(ball.x - layout.pocket.x, ball.y - layout.pocket.y)
    const target =
      willPocket && remain < 0.55 / SIM_DT && d < 150 && !fast ? 0.25 : 1
    slowmo += (target - slowmo) * Math.min(1, raw * 9)
    if (slowmo < 0.6) {
      heartT -= raw
      if (heartT <= 0) {
        sfx.heartbeat()
        heartT = 0.55
      }
    }
  }
  if (hitStop > 0) {
    hitStop = Math.max(0, hitStop - raw)
  } else if (mode === 'rolling') {
    acc += raw * slowmo * (fast ? 4 : 1)
    while (acc >= SIM_DT && mode === 'rolling') {
      step()
      acc -= SIM_DT
    }
  } else acc = 0
  const zoomTarget =
    (mode === 'rolling' && slowmo < 0.7) ||
    (mode === 'celebrate' && celebrateT < 0.7)
      ? 1
      : 0
  zoom += (zoomTarget - zoom) * Math.min(1, raw * 3.2)
  if (mode === 'celebrate') {
    celebrateT += raw
    slowmo = Math.min(1, slowmo + raw)
    if (celebrateT > (fast ? 0.3 : 1.5)) {
      mode = 'result'
      resultT = 0
      starsPlayed = 0
      confetti()
      sfx.fanfare()
      if (unlockedNow.length) setTimeout(() => sfx.unlock(), 1300)
    }
  }
  if (mode === 'replay') {
    replayT -= raw
    if (replayT <= 0) {
      if (savedBumper) bumper = savedBumper
      world = makeWorld(layout, bumper)
      world.gemHit = gemHit.slice()
      ball = world.ball
      ball.x = layout.pocket.x
      ball.y = layout.pocket.y
      replaying = null
      path = lastShot.slice()
      mode = 'result'
      resultT = 3
    }
  }
  if (mode === 'result' && result) {
    resultT += raw
    while (starsPlayed < result.stars && resultT > 0.45 + starsPlayed * 0.28) {
      sfx.star(starsPlayed)
      starsPlayed++
    }
  }
  if (resetT > 0) {
    resetT -= raw
    if (resetT <= 0) {
      world = makeWorld(layout, bumper)
      world.gemHit = gemHit.slice()
      ball = world.ball
      path = []
      burst(ball.x, ball.y, 10, '#ffe7a8', 80, 'dot')
      computeAim()
    }
  }
  if (mode === 'place' && resetT <= 0) {
    if (introT > 0) introT -= raw
    else if (labelsT > 0) labelsT -= raw
  }
  shake = Math.max(0, shake - raw * 30)
  flash = Math.max(0, flash - raw * 1.5)
  bumperPulse = Math.max(0, bumperPulse - raw * 3)
  for (const [k, v] of hitGlow) {
    if (v - raw * 2.5 <= 0) hitGlow.delete(k)
    else hitGlow.set(k, v - raw * 2.5)
  }
  const pdt =
    raw *
    (mode === 'rolling' || mode === 'celebrate' ? Math.max(0.35, slowmo) : 1)
  for (const p of particles) {
    p.vx *= Math.exp(-p.drag * pdt)
    p.vy = p.vy * Math.exp(-p.drag * pdt) + p.g * pdt
    p.x += p.vx * pdt
    p.y += p.vy * pdt
    p.life -= pdt
    p.rot += pdt * 6
  }
  particles = particles.filter(p => p.life > 0)
  for (const p of popups) {
    p.life -= raw
    p.y -= raw * 34
  }
  popups = popups.filter(p => p.life > 0)
  draw()
  requestAnimationFrame(tick)
}

function demoTick(raw: number): void {
  if (demoT > 0) {
    demoT -= raw
    if (demoT <= 0) {
      demoRound++
      const w = layout.witness ?? {x: 132, y: 445, r: BUMPER_R}
      const offs = [0, 26, -18, 0, 40]
      const o = offs[demoRound % offs.length] ?? 0
      bumper = {x: w.x + o, y: w.y - o * 0.4, r: BUMPER_R}
      world = makeWorld(layout, bumper)
      ball = world.ball
      beginShot(world)
      launchBall(ball, layout.cue, world.phys?.launchSpeed)
      path = []
      demoActive = true
      sfx.launch()
    }
    return
  }
  if (!demoActive) return
  acc += raw
  while (acc >= SIM_DT && demoActive) {
    acc -= SIM_DT
    const info = stepWorldInfo(world, SIM_DT)
    path.push({x: ball.x, y: ball.y})
    if (path.length > 120) path.shift()
    if (info.events.includes('bumper')) {
      sfx.bumper(2)
      burst(ball.x, ball.y, 10, '#ffe7a8', 140, 'shard')
      bumperPulse = 1
    } else if (info.events.includes('pin')) {
      sfx.hit(4)
      burst(ball.x, ball.y, 6, '#f3d989', 100, 'dot')
    }
    if (info.events.includes('gem'))
      burst(ball.x, ball.y, 16, '#7ff6ff', 160, 'shard')
    if (info.events.includes('pocket')) {
      sfx.pocket()
      burst(layout.pocket.x, layout.pocket.y, 30, '#ffe7a8', 220, 'star')
      demoActive = false
      demoT = 1.4
    } else if (info.events.includes('stop') || (world.t ?? 0) > 5) {
      demoActive = false
      demoT = 0.8
    }
  }
}
let demoActive = false

// ---------- input ----------
let drag = false
let dragOff: Pt = {x: 0, y: 0}
let dragMoved = false
let viewScale = 1
let viewOx = 0
let viewOy = 0

function toView(clientX: number, clientY: number): Pt {
  const rect = canvas.getBoundingClientRect()
  return {
    x: (clientX - rect.left - viewOx) / viewScale,
    y: (clientY - rect.top - viewOy) / viewScale,
  }
}

function hitButton(p: Pt): string | null {
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i]!
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h)
      return b.id
  }
  return null
}

function onPointerDown(ev: PointerEvent): void {
  ev.preventDefault()
  unlockAudio()
  startMusic()
  const p = toView(ev.clientX, ev.clientY)
  const id = hitButton(p)
  if (id) {
    handleButton(id)
    return
  }
  if (mode === 'title') {
    return
  }
  if (mode !== 'place' || resetT > 0) return
  if (introT > 0) {
    introT = 0
    sfx.ui()
    return
  }
  const tp = {x: p.x, y: p.y - TABLE_Y}
  if (tp.y < 0 || tp.y > TABLE_H) return
  drag = true
  dragMoved = false
  if (Math.hypot(tp.x - bumper.x, tp.y - bumper.y) > 46)
    placeBumperAt(tp.x, tp.y)
  dragOff = {x: bumper.x - tp.x, y: bumper.y - tp.y}
  canvas.setPointerCapture(ev.pointerId)
}

function onPointerMove(ev: PointerEvent): void {
  if (!drag || mode !== 'place') return
  const p = toView(ev.clientX, ev.clientY)
  const tx = p.x + dragOff.x
  const ty = p.y - TABLE_Y + dragOff.y
  if (!placeBumperAt(tx, ty)) {
    if (!placeBumperAt(tx, bumper.y)) placeBumperAt(bumper.x, ty)
  }
  dragMoved = true
}

function onPointerUp(ev: PointerEvent): void {
  if (drag) sfx.place()
  drag = false
  void dragMoved
  try {
    canvas.releasePointerCapture(ev.pointerId)
  } catch {
    // already released
  }
}

function handleButton(id: string): void {
  sfx.ui()
  if (id === 'launch') {
    doLaunch()
    return
  }
  if (id === 'mute') {
    setMuted(!isMuted())
    save.mute = isMuted()
    persist()
    return
  }
  if (id === 'play') {
    transition(playToday)
    return
  }
  if (id === 'practice') {
    transition(() =>
      loadTable(`practice-${Math.floor(Math.random() * 1e9)}`, false),
    )
    return
  }
  if (id === 'case') {
    prevMode = mode
    transition(() => {
      if (prevMode === 'title') startDemo()
      mode = 'case'
    })
    return
  }
  if (id === 'back') {
    transition(() => {
      if (result && prevMode === 'result') mode = 'result'
      else startDemo()
    })
    return
  }
  if (id === 'menu') {
    transition(startDemo)
    return
  }
  if (id === 'howto') {
    transition(() => loadTable(TUTORIAL_KEY, true))
    return
  }
  if (id === 'heat') {
    if (board?.heat) mode = 'heat'
    return
  }
  if (id === 'heatback') {
    mode = 'result'
    resultT = 3
    return
  }
  if (id === 'replay') {
    startReplay()
    return
  }
  if (id === 'hint') {
    if (!hintUsed && layout.witness) {
      hintUsed = true
      hintShown = true
      sfx.star(0)
    }
    return
  }
  if (id.startsWith('skin:')) {
    const sid = id.slice(5)
    if (
      save.unlocked.includes(sid) ||
      SKINS.find(s => s.id === sid)?.test(stats())
    ) {
      if (!save.unlocked.includes(sid)) save.unlocked.push(sid)
      save.skin = sid
      persist()
      sfx.unlock()
    }
    return
  }
  if (id === 'copy' && result) {
    const text = shareText(result, layout, save.streak)
    const done = (msg: string) => {
      copyMsg = msg
      copyUntil = performance.now() + 1800
    }
    const fallback = () => {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        ta.remove()
        done(ok ? 'Copied! Paste it in the comments' : 'Copy failed')
      } catch {
        done('Copy failed')
      }
    }
    try {
      if (!navigator.clipboard) fallback()
      else
        void navigator.clipboard
          .writeText(text)
          .then(() => done('Copied! Paste it in the comments'), fallback)
    } catch {
      fallback()
    }
    return
  }
  if (id === 'again') {
    if (tutorial) {
      save.seenTutorial = true
      persist()
      transition(() => loadTable(queryParam('date') || utcDateKey(), false))
    } else {
      const key = layout.dateKey
      transition(() => loadTable(key, false))
    }
    return
  }
  if (id === 'today') {
    transition(() => loadTable(utcDateKey(), false))
  }
}

window.addEventListener('keydown', ev => {
  unlockAudio()
  startMusic()
  if (ev.code === 'Space' || ev.code === 'Enter') {
    ev.preventDefault()
    if (mode === 'title') handleButton('play')
    else if (mode === 'place') {
      if (introT > 0) introT = 0
      else doLaunch()
    } else if (mode === 'result') handleButton('again')
  }
  if (mode === 'place' && ev.code.startsWith('Arrow')) {
    ev.preventDefault()
    const n = ev.shiftKey ? 6 : 1
    const dx = ev.code === 'ArrowLeft' ? -n : ev.code === 'ArrowRight' ? n : 0
    const dy = ev.code === 'ArrowUp' ? -n : ev.code === 'ArrowDown' ? n : 0
    placeBumperAt(bumper.x + dx, bumper.y + dy)
  }
  if (ev.code === 'KeyM') handleButton('mute')
  if (ev.code === 'Escape' && mode !== 'title') handleButton('menu')
})

canvas.addEventListener('pointerdown', onPointerDown)
canvas.addEventListener('pointermove', onPointerMove)
canvas.addEventListener('pointerup', onPointerUp)
canvas.addEventListener('pointercancel', onPointerUp)

function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.style.width = `${w}px`
  canvas.style.height = `${h}px`
  canvas.width = Math.floor(w * dpr)
  canvas.height = Math.floor(h * dpr)
}

// ---------- drawing helpers ----------
const SERIF = 'Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif'
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const glowCache = new Map<string, HTMLCanvasElement>()

function glowSprite(color: string): HTMLCanvasElement {
  let c = glowCache.get(color)
  if (c) return c
  c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, color)
  grad.addColorStop(0.35, `${color}88`)
  grad.addColorStop(1, `${color}00`)
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  glowCache.set(color, c)
  return c
}

function glow(x: number, y: number, r: number, color: string, alpha = 1): void {
  if (!color.startsWith('#') || color.length !== 7) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2)
  ctx.restore()
}

let feltTex: {hue: number; res: number; canvas: HTMLCanvasElement} | null = null
let RES = 2
function felt(hue: number): HTMLCanvasElement {
  if (feltTex && feltTex.hue === hue && feltTex.res === RES)
    return feltTex.canvas
  const c = document.createElement('canvas')
  c.width = TABLE_W * RES
  c.height = TABLE_H * RES
  const g = c.getContext('2d')!
  g.scale(RES, RES)
  const grad = g.createRadialGradient(195, 300, 30, 195, 320, 380)
  grad.addColorStop(0, `hsl(${hue},42%,24%)`)
  grad.addColorStop(0.6, `hsl(${hue},45%,14%)`)
  grad.addColorStop(1, `hsl(${hue},50%,7%)`)
  g.fillStyle = grad
  g.fillRect(0, 0, TABLE_W, TABLE_H)
  // speckle
  let s = 1234567
  const rnd = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)'
    g.fillRect(rnd() * TABLE_W, rnd() * TABLE_H, 1.2, 1.2)
  }
  // art deco sunburst from the pocket side
  g.strokeStyle = 'rgba(232,200,130,0.045)'
  g.lineWidth = 1
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2
    g.beginPath()
    g.moveTo(195, 320)
    g.lineTo(195 + Math.cos(a) * 500, 320 + Math.sin(a) * 500)
    g.stroke()
  }
  for (const r of [60, 120, 180, 240]) {
    g.beginPath()
    g.arc(195, 320, r, 0, Math.PI * 2)
    g.stroke()
  }
  feltTex = {hue, res: RES, canvas: c}
  return c
}

function text(
  str: string,
  x: number,
  y: number,
  size: number,
  color: string,
  opts: {
    font?: string
    weight?: string
    align?: CanvasTextAlign
    base?: CanvasTextBaseline
    alpha?: number
    shadow?: string
  } = {},
): void {
  ctx.save()
  ctx.font = `${opts.weight ?? '600'} ${size}px ${opts.font ?? SANS}`
  ctx.textAlign = opts.align ?? 'center'
  ctx.textBaseline = opts.base ?? 'middle'
  ctx.globalAlpha = opts.alpha ?? 1
  if (opts.shadow) {
    ctx.fillStyle = opts.shadow
    ctx.fillText(str, x + 1.5, y + 2)
  }
  ctx.fillStyle = color
  ctx.fillText(str, x, y)
  ctx.restore()
}

function brassGrad(y0: number, y1: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1)
  g.addColorStop(0, '#fff1c4')
  g.addColorStop(0.45, '#e2b45c')
  g.addColorStop(0.55, '#b8822f')
  g.addColorStop(1, '#f0cf7e')
  return g
}

function button(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  style: 'brass' | 'dark' | 'ghost' | 'red' = 'brass',
  size = 15,
): void {
  buttons.push({id, x, y, w, h})
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y + 3, w, h, h / 2)
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h / 2)
  if (style === 'brass') ctx.fillStyle = brassGrad(y, y + h)
  else if (style === 'red') ctx.fillStyle = '#e2493b'
  else if (style === 'dark') ctx.fillStyle = 'rgba(30,24,20,0.92)'
  else ctx.fillStyle = 'rgba(255,255,255,0.06)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = style === 'brass' ? '#fff3cf' : 'rgba(226,180,92,0.6)'
  ctx.stroke()
  ctx.restore()
  text(
    label,
    x + w / 2,
    y + h / 2 + 1,
    size,
    style === 'brass' ? '#2a1708' : '#f3ead6',
    {weight: '800'},
  )
}

function star(
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke?: string,
): void {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = 2
    ctx.stroke()
  }
}

function countdown(): string {
  const now = new Date()
  const next = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  )
  const s = Math.max(0, Math.floor((next - now.getTime()) / 1000))
  const h = String(Math.floor(s / 3600)).padStart(2, '0')
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const sec = String(s % 60).padStart(2, '0')
  return `${h}:${m}:${sec}`
}

const motes = Array.from({length: 46}, (_, i) => ({
  x: (i * 97.3) % 1,
  y: (i * 61.7) % 1,
  s: 0.5 + ((i * 13) % 7) / 4,
  v: 0.004 + ((i * 7) % 5) / 900,
}))

let bgTex: {key: string; canvas: HTMLCanvasElement} | null = null
function paintBg(cssW: number, cssH: number, hue: number): void {
  const bg = ctx.createRadialGradient(
    cssW / 2,
    cssH * 0.4,
    20,
    cssW / 2,
    cssH / 2,
    Math.max(cssW, cssH),
  )
  bg.addColorStop(0, `hsl(${hue},35%,13%)`)
  bg.addColorStop(1, '#07060a')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, cssW, cssH)
}

// ---------- main draw ----------
function draw(): void {
  buttons.length = 0
  const dpr =
    canvas.width / (parseFloat(canvas.style.width) || window.innerWidth || 1)
  const cssW = parseFloat(canvas.style.width) || window.innerWidth
  const cssH = parseFloat(canvas.style.height) || window.innerHeight
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const hue = THEMES[layout.theme].hue
  RES = Math.min(
    3,
    Math.max(1, Math.ceil(dpr * Math.min(cssW / VIEW_W, cssH / VIEW_H))),
  )
  const bgKey = `${canvas.width}x${canvas.height}:${hue}`
  if (!bgTex || bgTex.key !== bgKey) {
    const c = document.createElement('canvas')
    c.width = canvas.width
    c.height = canvas.height
    const real = ctx
    ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintBg(cssW, cssH, hue)
    ctx = real
    bgTex = {key: bgKey, canvas: c}
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(bgTex.canvas, 0, 0)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  for (const m of motes) {
    const y = ((m.y - time * m.v + 10) % 1) * cssH
    ctx.fillStyle = `rgba(240,210,150,${0.08 + 0.06 * Math.sin(time + m.x * 9)})`
    ctx.fillRect(m.x * cssW, y, m.s * 1.5, m.s * 1.5)
  }

  viewScale = Math.min(cssW / VIEW_W, cssH / VIEW_H)
  viewOx = (cssW - VIEW_W * viewScale) / 2
  viewOy = (cssH - VIEW_H * viewScale) / 2
  const sx = shake ? (Math.random() - 0.5) * shake : 0
  const sy = shake ? (Math.random() - 0.5) * shake : 0
  ctx.setTransform(
    dpr * viewScale,
    0,
    0,
    dpr * viewScale,
    dpr * (viewOx + sx),
    dpr * (viewOy + sy),
  )

  if (mode !== 'title' && mode !== 'case') drawTopHud()

  // table layer (shrunk into a hero card on the title screen)
  ctx.save()
  const hero = mode === 'title' || (mode === 'case' && prevMode === 'title')
  if (hero) {
    ctx.translate(HERO_X, HERO_Y)
    ctx.scale(HERO_S, HERO_S)
  } else ctx.translate(0, TABLE_Y)
  drawFrame()
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(22, 22, TABLE_W - 44, TABLE_H - 44, 14)
  ctx.clip()
  const focus = mode === 'celebrate' ? layout.pocket : {x: ball.x, y: ball.y}
  const z = 1 + zoom * 0.3
  ctx.translate(focus.x, focus.y)
  ctx.scale(z, z)
  ctx.translate(-focus.x, -focus.y)
  ctx.drawImage(felt(hue), 0, 0, TABLE_W, TABLE_H)
  drawTable()
  ctx.restore()
  drawPopups()
  if (mode === 'place' && tutorial) drawCoach()
  if (
    mode === 'place' &&
    introT <= 0 &&
    labelsT > 0 &&
    shots === 0 &&
    !tutorial
  )
    drawLabels()
  ctx.restore()

  if (slowmo < 0.95 && (mode === 'rolling' || mode === 'celebrate')) {
    const v = ctx.createRadialGradient(195, 380, 120, 195, 380, 460)
    v.addColorStop(0, 'rgba(0,0,0,0)')
    v.addColorStop(1, `rgba(0,0,0,${(1 - slowmo) * 0.75})`)
    ctx.fillStyle = v
    ctx.fillRect(-200, -200, VIEW_W + 400, VIEW_H + 400)
    if (mode === 'rolling') {
      text('SLOW-MO', 195, TABLE_Y + 50, 13, '#ffe7a8', {
        weight: '900',
        alpha: (1 - slowmo) * 1.2,
      })
    }
  }

  if (mode === 'place' || mode === 'rolling') drawBottomBar()
  if (mode === 'heat' && board?.heat) {
    const total = board.heat.counts.reduce((a, c) => a + c[2], 0)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(40, TABLE_Y + 30, 310, 46, 14)
    ctx.fillStyle = 'rgba(10,8,6,0.88)'
    ctx.fill()
    ctx.strokeStyle = '#ff8a5a'
    ctx.stroke()
    ctx.restore()
    text('WHERE PLAYERS PUT THE BUMPER', 195, TABLE_Y + 46, 12, '#ffd2b8', {
      weight: '900',
    })
    text(
      `${total} winning first clears today`,
      195,
      TABLE_Y + 63,
      10,
      '#d7c9a6',
      {weight: '600'},
    )
    button('heatback', 105, BAR_Y + 10, 180, 42, '◀  BACK', 'brass', 15)
  }
  if (replaying) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(70, TABLE_Y + 34, 250, 30, 15)
    ctx.fillStyle = 'rgba(10,8,6,0.85)'
    ctx.fill()
    ctx.strokeStyle = '#ffd54a'
    ctx.stroke()
    ctx.restore()
    text(`REPLAY · u/${replaying.username}`, 195, TABLE_Y + 50, 13, '#ffe7a8', {
      weight: '900',
    })
  }
  if (mode === 'place' && introT > 0) drawIntro()
  if (mode === 'title') drawTitle()
  if (mode === 'result' && result) drawResult(result)
  if (mode === 'case') drawCase()

  if (flash > 0) {
    ctx.fillStyle = `rgba(${flashColor},${flash * 0.4})`
    ctx.fillRect(-200, -200, VIEW_W + 400, VIEW_H + 400)
  }
  if (wipe > 0) {
    const a = 1 - Math.abs(wipe * 2 - 1)
    ctx.fillStyle = `rgba(8,6,10,${Math.min(1, a * 1.4)})`
    ctx.fillRect(-400, -400, VIEW_W + 800, VIEW_H + 800)
    ctx.strokeStyle = `rgba(226,180,92,${a})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(195, 380, 40 + wipe * 500, 0, Math.PI * 2)
    ctx.stroke()
  }
}

let frameTex: {res: number; canvas: HTMLCanvasElement} | null = null
function drawFrame(): void {
  if (!frameTex || frameTex.res !== RES) {
    const c = document.createElement('canvas')
    c.width = (TABLE_W + 40) * RES
    c.height = (TABLE_H + 40) * RES
    const g = c.getContext('2d')!
    g.scale(RES, RES)
    g.translate(20, 20)
    const real = ctx
    ctx = g
    paintFrame()
    ctx = real
    frameTex = {res: RES, canvas: c}
  }
  ctx.drawImage(frameTex.canvas, -20, -20, TABLE_W + 40, TABLE_H + 40)
}

function paintFrame(): void {
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(4, 4, TABLE_W - 8, TABLE_H - 8, 26)
  const wood = ctx.createLinearGradient(0, 0, TABLE_W, TABLE_H)
  wood.addColorStop(0, '#3b1e0f')
  wood.addColorStop(0.5, '#5a2f17')
  wood.addColorStop(1, '#2a140a')
  ctx.fillStyle = wood
  ctx.shadowColor = 'rgba(0,0,0,0.6)'
  ctx.shadowBlur = 24
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.lineWidth = 2
  ctx.strokeStyle = brassGrad(0, TABLE_H)
  ctx.stroke()
  ctx.beginPath()
  ctx.roundRect(19, 19, TABLE_W - 38, TABLE_H - 38, 16)
  ctx.lineWidth = 3
  ctx.stroke()
  // sights
  ctx.fillStyle = '#f0cf7e'
  for (let i = 1; i < 4; i++) diamond(TABLE_W * (i / 4), 11.5, 3)
  for (let i = 1; i < 4; i++) diamond(TABLE_W * (i / 4), TABLE_H - 11.5, 3)
  for (let i = 1; i < 8; i++) diamond(11.5, TABLE_H * (i / 8), 3)
  for (let i = 1; i < 8; i++) diamond(TABLE_W - 11.5, TABLE_H * (i / 8), 3)
  ctx.restore()
}

function diamond(x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fill()
}

function drawTable(): void {
  const t =
    mode === 'rolling' || mode === 'celebrate' || mode === 'title'
      ? (world.t ?? 0)
      : 0
  drawPath(bestGhost, 'rgba(240,200,110,0.28)', [6, 7], 2)
  if (mode === 'place') drawPath(lastShot, 'rgba(120,220,255,0.38)', [2, 6], 2)
  if (mode === 'place' && resetT <= 0) drawAim()
  drawPocket()
  for (const w of layout.walls) drawWall(w)
  layout.boosters.forEach(drawBooster)
  layout.portals.forEach(drawPortal)
  for (const [i, m] of layout.movers.entries()) drawMover(m, i, t)
  for (const [i, p] of layout.pins.entries()) drawPin(p, i)
  for (const [i, p] of layout.pops.entries()) drawPop(p, i)
  layout.gems.forEach((g, i) => {
    if (!gemHit[i]) drawGem(g, i)
  })
  if (hintShown && layout.witness) drawHint(layout.witness)
  if (mode === 'heat') drawHeat()
  if (tutorial && mode === 'place' && layout.witness && !coachSnapped)
    drawTarget(layout.witness)
  drawTrail()
  drawParticles(false)
  drawBumper()
  drawBall()
  drawParticles(true)
}

function drawPath(
  pts: Pt[],
  color: string,
  dash: number[],
  width: number,
): void {
  if (pts.length < 2) return
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash)
  ctx.beginPath()
  ctx.moveTo(pts[0]?.x ?? 0, pts[0]?.y ?? 0)
  for (const p of pts) ctx.lineTo(p.x, p.y)
  ctx.stroke()
  ctx.restore()
}

function drawAim(): void {
  if (aim.length < 2) return
  ctx.save()
  const n = aim.length
  for (let i = 0; i < n; i++) {
    const p = aim[i]!
    const k = i / n
    const pulse = (Math.sin(time * 6 - i * 0.5) + 1) / 2
    ctx.globalAlpha = 0.25 + 0.5 * (1 - k) * (0.6 + 0.4 * pulse)
    ctx.fillStyle = aimHitsBumper && k > 0.55 ? '#ffd36b' : '#f3ead6'
    ctx.beginPath()
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawPocket(): void {
  const p = layout.pocket
  const pulse = (Math.sin(time * 3) + 1) / 2
  glow(p.x, p.y, p.r * 2.6, '#ffcf6b', 0.18 + pulse * 0.12)
  if (layout.modifier === 'magnet') {
    ctx.save()
    ctx.strokeStyle = 'rgba(255,120,120,0.35)'
    ctx.setLineDash([4, 8])
    ctx.lineWidth = 2
    for (const r of [46, 62]) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, r - ((time * 20) % 16), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
  const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r)
  g.addColorStop(0, '#000')
  g.addColorStop(0.8, '#06070a')
  g.addColorStop(1, '#1a1410')
  ctx.beginPath()
  ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
  ctx.fillStyle = g
  ctx.fill()
  ctx.beginPath()
  ctx.arc(p.x, p.y, p.r + 3, 0, Math.PI * 2)
  ctx.strokeStyle = brassGrad(p.y - p.r, p.y + p.r)
  ctx.lineWidth = 4
  ctx.stroke()
}

function drawWall(w: {x1: number; y1: number; x2: number; y2: number}): void {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'
  ctx.lineWidth = 11
  ctx.beginPath()
  ctx.moveTo(w.x1 + 2, w.y1 + 3)
  ctx.lineTo(w.x2 + 2, w.y2 + 3)
  ctx.stroke()
  ctx.strokeStyle = brassGrad(
    Math.min(w.y1, w.y2) - 5,
    Math.max(w.y1, w.y2) + 5,
  )
  ctx.lineWidth = 8
  ctx.beginPath()
  ctx.moveTo(w.x1, w.y1)
  ctx.lineTo(w.x2, w.y2)
  ctx.stroke()
  ctx.restore()
}

function inkPeg(x: number, y: number, r: number, rim: string): void {
  ctx.beginPath()
  ctx.arc(x + 2, y + 3, r, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0,0,0,0.4)'
  ctx.fill()
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r)
  g.addColorStop(0, '#4a3826')
  g.addColorStop(1, '#140d08')
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = rim
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,240,210,0.25)'
  ctx.fill()
}

function drawPin(p: Circle, i: number): void {
  const h = hitGlow.get(`pin${i}`) ?? 0
  if (h) glow(p.x, p.y, p.r * 3, '#ffd36b', h)
  inkPeg(p.x, p.y, p.r, '#c9a15a')
}

function drawPop(p: Circle, i: number): void {
  const h = hitGlow.get(`pop${i}`) ?? 0
  const pulse = (Math.sin(time * 4 + i) + 1) / 2
  glow(
    p.x,
    p.y,
    p.r * (2.4 + h * 1.5),
    '#ff4fd8',
    0.35 + pulse * 0.15 + h * 0.6,
  )
  const r = p.r * (1 + h * 0.18)
  ctx.beginPath()
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
  ctx.fillStyle = '#2a0b26'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = h > 0.1 ? '#ffffff' : '#ff4fd8'
  ctx.stroke()
  star(p.x, p.y, r * 0.55, h > 0.1 ? '#ffffff' : '#ff9cf0')
}

function drawPortal(pair: {a: Circle; b: Circle}): void {
  ctx.save()
  ctx.setLineDash([2, 7])
  ctx.strokeStyle = 'rgba(190,150,255,0.18)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(pair.a.x, pair.a.y)
  ctx.lineTo(pair.b.x, pair.b.y)
  ctx.stroke()
  ctx.restore()
  for (const [c, col, dir] of [
    [pair.a, '#b07cff', 1],
    [pair.b, '#36e0ff', -1],
  ] as const) {
    glow(c.x, c.y, c.r * 2.8, col, 0.45)
    const g = ctx.createRadialGradient(c.x, c.y, 1, c.x, c.y, c.r)
    g.addColorStop(0, '#000')
    g.addColorStop(1, `${col}66`)
    ctx.beginPath()
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
    ctx.save()
    ctx.lineWidth = 2.5
    ctx.strokeStyle = col
    for (let k = 0; k < 3; k++) {
      const a0 = time * 3 * dir + (k * Math.PI * 2) / 3
      ctx.beginPath()
      ctx.arc(c.x, c.y, c.r - 1 - k * 3.5, a0, a0 + 1.9)
      ctx.stroke()
    }
    ctx.restore()
  }
}

function drawBooster(b: {
  x: number
  y: number
  r: number
  angle: number
}): void {
  glow(b.x, b.y, b.r * 2.2, '#ffd84a', 0.25)
  ctx.save()
  ctx.translate(b.x, b.y)
  ctx.beginPath()
  ctx.arc(0, 0, b.r, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(60,44,6,0.85)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#ffd84a'
  ctx.stroke()
  ctx.rotate(b.angle)
  ctx.beginPath()
  ctx.arc(0, 0, b.r - 1, 0, Math.PI * 2)
  ctx.clip()
  const off = (time * 30) % 12
  ctx.strokeStyle = '#ffe680'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  for (let k = -2; k <= 2; k++) {
    const x = k * 12 + off - 6
    ctx.globalAlpha = 1 - Math.abs(x) / 26
    ctx.beginPath()
    ctx.moveTo(x - 5, -7)
    ctx.lineTo(x + 2, 0)
    ctx.lineTo(x - 5, 7)
    ctx.stroke()
  }
  ctx.restore()
}

function drawMover(
  m: {
    x: number
    y: number
    r: number
    dx: number
    dy: number
    period: number
    phase: number
  },
  i: number,
  t: number,
): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(120,255,200,0.25)'
  ctx.lineWidth = 3
  ctx.setLineDash([3, 5])
  ctx.beginPath()
  ctx.moveTo(m.x - m.dx, m.y - m.dy)
  ctx.lineTo(m.x + m.dx, m.y + m.dy)
  ctx.stroke()
  ctx.restore()
  if (mode === 'place') {
    // a ghost shows the motion; the solid peg is where it sits at launch
    const g = moverPos(m, time % (m.period * 4))
    ctx.globalAlpha = 0.25
    inkPeg(g.x, g.y, m.r, '#7dffc8')
    ctx.globalAlpha = 1
  }
  const p = moverPos(m, t)
  const h = hitGlow.get(`mover${i}`) ?? 0
  glow(p.x, p.y, m.r * 2.6, '#3ee0a6', 0.25 + h)
  inkPeg(p.x, p.y, m.r, '#7dffc8')
}

function drawGem(g: {x: number; y: number; r: number}, i: number): void {
  const bob = Math.sin(time * 3 + i) * 1.5
  glow(g.x, g.y + bob, g.r * 3.2, '#5ff2ff', 0.5)
  ctx.save()
  ctx.translate(g.x, g.y + bob)
  ctx.scale(Math.cos(time * 2 + i) * 0.35 + 0.85, 1)
  ctx.beginPath()
  ctx.moveTo(0, -g.r * 1.2)
  ctx.lineTo(g.r, -g.r * 0.2)
  ctx.lineTo(0, g.r * 1.2)
  ctx.lineTo(-g.r, -g.r * 0.2)
  ctx.closePath()
  const gr = ctx.createLinearGradient(0, -g.r, 0, g.r)
  gr.addColorStop(0, '#e8ffff')
  gr.addColorStop(0.5, '#5ff2ff')
  gr.addColorStop(1, '#1a8fb0')
  ctx.fillStyle = gr
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
}

function drawHeat(): void {
  const heat = board?.heat
  if (!heat) return
  const max = Math.max(1, ...heat.counts.map(c => c[2]))
  ctx.save()
  ctx.fillStyle = 'rgba(5,4,8,0.45)'
  ctx.fillRect(0, 0, TABLE_W, TABLE_H)
  ctx.restore()
  for (const [gx, gy, n] of heat.counts) {
    const k = n / max
    const x = (gx + 0.5) * heat.cell
    const y = (gy + 0.5) * heat.cell
    const pulse = (Math.sin(time * 3 + gx + gy) + 1) / 2
    glow(
      x,
      y,
      22 + k * 30,
      k > 0.6 ? '#ffd24a' : '#ff6a3d',
      0.35 + k * 0.6 + pulse * 0.1,
    )
    ctx.beginPath()
    ctx.arc(x, y, 3 + k * 5, 0, Math.PI * 2)
    ctx.fillStyle = k > 0.6 ? '#fff3c4' : '#ffb08a'
    ctx.fill()
    if (n > 1)
      text(String(n), x, y - 12 - k * 6, 10, '#fff3c4', {weight: '900'})
  }
}

function drawHint(w: Circle): void {
  const pulse = (Math.sin(time * 4) + 1) / 2
  const cx = w.x + 9
  const cy = w.y - 7
  glow(cx, cy, 70, '#fff3a0', 0.25 + pulse * 0.15)
  ctx.save()
  ctx.setLineDash([5, 6])
  ctx.strokeStyle = 'rgba(255,243,160,0.6)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, 38, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function drawTarget(w: Circle): void {
  const pulse = (Math.sin(time * 5) + 1) / 2
  glow(w.x, w.y, w.r * 3, '#ffe7a8', 0.35 + pulse * 0.3)
  ctx.save()
  ctx.setLineDash([4, 4])
  ctx.strokeStyle = 'rgba(255,240,200,0.9)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(w.x, w.y, w.r + pulse * 4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function drawTrail(): void {
  if (path.length < 2) return
  const skin = skinById(save.skin)
  ctx.save()
  ctx.lineCap = 'round'
  const n = path.length
  const start = Math.max(1, n - 90)
  for (let i = start; i < n; i++) {
    const a = path[i - 1]!
    const b = path[i]!
    const k = (i - start) / (n - start)
    ctx.globalAlpha = k * 0.8
    ctx.strokeStyle =
      skin.trail === 'rainbow'
        ? `hsl(${(i * 6 + time * 200) % 360},90%,65%)`
        : skin.trail
    ctx.lineWidth = 1 + k * 7
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.restore()
}

function drawParticles(additive: boolean): void {
  ctx.save()
  if (additive) ctx.globalCompositeOperation = 'lighter'
  for (const p of particles) {
    const isAdd = p.shape === 'star' || p.shape === 'ring' || p.shape === 'dot'
    if (isAdd !== additive) continue
    const k = Math.max(0, p.life / p.max)
    ctx.globalAlpha = Math.min(1, k * 1.5)
    ctx.fillStyle = p.color
    ctx.strokeStyle = p.color
    if (p.shape === 'dot') {
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * (0.4 + k * 0.6), 0, Math.PI * 2)
      ctx.fill()
    } else if (p.shape === 'ring') {
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 + (1 - k) * 8, 0, Math.PI * 2)
      ctx.stroke()
    } else if (p.shape === 'star') {
      star(p.x, p.y, p.size * 1.3 * (0.5 + k * 0.5), p.color)
    } else {
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillRect(-p.size, -p.size * 0.4, p.size * 2, p.size * 0.8)
      ctx.restore()
    }
  }
  ctx.restore()
}

function drawBumper(): void {
  if (mode === 'title' && !bumper) return
  const legal = mode !== 'place' || bumperOk(layout, bumper)
  const r = bumper.r * (1 + bumperPulse * 0.22)
  glow(
    bumper.x,
    bumper.y,
    r * 2.6,
    legal ? '#ffcf6b' : '#ff5a4a',
    0.35 + bumperPulse * 0.6,
  )
  if (mode === 'place' && resetT <= 0) {
    const pulse = (Math.sin(time * 4) + 1) / 2
    ctx.save()
    ctx.setLineDash([3, 5])
    ctx.lineDashOffset = -time * 12
    ctx.strokeStyle = `rgba(255,231,168,${0.35 + pulse * 0.35})`
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(bumper.x, bumper.y, r + 7 + pulse * 2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
  ctx.beginPath()
  ctx.arc(bumper.x + 2, bumper.y + 4, r, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fill()
  const g = ctx.createRadialGradient(
    bumper.x - r * 0.35,
    bumper.y - r * 0.4,
    2,
    bumper.x,
    bumper.y,
    r,
  )
  if (legal) {
    g.addColorStop(0, '#fff6d6')
    g.addColorStop(0.45, '#e9bd62')
    g.addColorStop(1, '#8a5a1c')
  } else {
    g.addColorStop(0, '#ffb3a8')
    g.addColorStop(1, '#7a2318')
  }
  ctx.beginPath()
  ctx.arc(bumper.x, bumper.y, r, 0, Math.PI * 2)
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#fff3cf'
  ctx.stroke()
  for (const k of [0.62, 0.32]) {
    ctx.beginPath()
    ctx.arc(bumper.x, bumper.y, r * k, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(70,40,10,0.45)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
}

function drawBall(): void {
  const skin = skinById(save.skin)
  const fading = resetT > 0 ? Math.max(0, resetT / 0.7) : 1
  ctx.save()
  ctx.globalAlpha = fading
  glow(
    ball.x,
    ball.y,
    ball.r * 2.6,
    skin.trail === 'rainbow' ? '#ffffff' : skin.trail,
    0.35,
  )
  ctx.beginPath()
  ctx.arc(ball.x + 2, ball.y + 3, ball.r, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0,0,0,0.4)'
  ctx.fill()
  const g = ctx.createRadialGradient(
    ball.x - 3,
    ball.y - 4,
    1,
    ball.x,
    ball.y,
    ball.r,
  )
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.35, skin.ball)
  g.addColorStop(1, shade(skin.ball))
  ctx.beginPath()
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2)
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = skin.rim
  ctx.stroke()
  ctx.restore()
  if (mode === 'place' && resetT <= 0 && shots === 0) {
    // launch arrow
    const bob = Math.sin(time * 5) * 3
    ctx.save()
    ctx.fillStyle = 'rgba(255,240,200,0.75)'
    ctx.beginPath()
    ctx.moveTo(ball.x, ball.y - 22 - bob)
    ctx.lineTo(ball.x + 6, ball.y - 14 - bob)
    ctx.lineTo(ball.x - 6, ball.y - 14 - bob)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
}

function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.floor(((n >> 16) & 255) * 0.45)
  const g = Math.floor(((n >> 8) & 255) * 0.45)
  const b = Math.floor((n & 255) * 0.45)
  return `rgb(${r},${g},${b})`
}

function drawPopups(): void {
  for (const p of popups) {
    const k = p.life / p.max
    const age = 1 - k
    const punch =
      age < 0.12
        ? 0.6 + (age / 0.12) * 0.7
        : 1.3 - Math.min(0.3, (age - 0.12) * 1.5)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.rot)
    ctx.scale(punch, punch)
    ctx.globalAlpha = Math.min(1, k * 2.2)
    ctx.font = `900 ${p.size}px ${SANS}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(20,10,4,0.85)'
    ctx.strokeText(p.text, 0, 0)
    ctx.fillStyle = p.color
    ctx.fillText(p.text, 0, 0)
    ctx.restore()
  }
}

function labelTag(x: number, y: number, str: string, col: string): void {
  ctx.save()
  ctx.font = `800 10px ${SANS}`
  const w = ctx.measureText(str).width + 12
  const yy = y + Math.sin(time * 3 + x) * 2
  ctx.beginPath()
  ctx.roundRect(x - w / 2, yy - 9, w, 18, 9)
  ctx.fillStyle = 'rgba(10,8,6,0.82)'
  ctx.fill()
  ctx.strokeStyle = col
  ctx.lineWidth = 1.2
  ctx.stroke()
  ctx.fillStyle = col
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(str, x, yy + 0.5)
  ctx.restore()
}

function drawLabels(): void {
  ctx.save()
  ctx.globalAlpha = Math.min(1, labelsT)
  for (const p of layout.pops)
    labelTag(p.x, p.y - p.r - 14, 'POP BUMPER', '#ff7be0')
  for (const pr of layout.portals) {
    labelTag(pr.a.x, pr.a.y - pr.a.r - 14, 'PORTAL', '#c9a8ff')
    labelTag(pr.b.x, pr.b.y - pr.b.r - 14, 'PORTAL', '#7fefff')
  }
  for (const b of layout.boosters)
    labelTag(b.x, b.y - b.r - 14, 'BOOST PAD', '#ffe066')
  for (const m of layout.movers)
    labelTag(m.x, m.y - m.r - Math.abs(m.dy) - 14, 'SLIDER', '#7dffc8')
  for (const g of layout.gems.slice(0, 1))
    labelTag(g.x, g.y - 22, 'GEM ★', '#8ff8ff')
  labelTag(bumper.x, bumper.y + bumper.r + 18, 'DRAG ME', '#ffe7a8')
  ctx.restore()
}

function drawCoach(): void {
  const w = layout.witness
  if (!w) return
  // banner
  ctx.save()
  ctx.fillStyle = 'rgba(10,8,6,0.82)'
  ctx.beginPath()
  ctx.roundRect(36, 186, TABLE_W - 72, 74, 14)
  ctx.fill()
  ctx.strokeStyle = 'rgba(226,180,92,0.7)'
  ctx.stroke()
  ctx.restore()
  if (!coachSnapped) {
    text('The ball only shoots UP ↑', 195, 210, 17, '#ffe7a8', {weight: '800'})
    text(
      'Drag the brass bumper onto the glowing ring',
      195,
      236,
      13,
      '#f3ead6',
      {weight: '500'},
    )
    // animated hand
    const k = (time % 1.8) / 1.8
    const e = k < 0.15 ? 0 : k > 0.75 ? 1 : (k - 0.15) / 0.6
    const ease = e * e * (3 - 2 * e)
    const hx = bumper.x + (w.x - bumper.x) * ease
    const hy = bumper.y + (w.y - bumper.y) * ease
    ctx.save()
    ctx.globalAlpha = k > 0.9 ? (1 - k) * 10 : 1
    ctx.beginPath()
    ctx.arc(hx, hy, 9, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(hx, hy, 15 + Math.sin(time * 8) * 2, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  } else {
    text('Perfect. The dots show the bounce.', 195, 210, 15, '#ffe7a8', {
      weight: '800',
    })
    text('Now tap LAUNCH ↓', 195, 236, 15, '#f3ead6', {weight: '700'})
  }
}

// ---------- HUD ----------
function drawTopHud(): void {
  const theme = THEMES[layout.theme]
  const mod = MODIFIERS[layout.modifier]
  ctx.save()
  ctx.font = `700 24px ${SERIF}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = brassGrad(10, 36)
  ctx.fillText('CAROM', 14, 22)
  ctx.restore()
  const label = tutorial
    ? 'First table'
    : layout.dateKey.startsWith('practice-')
      ? 'Practice'
      : layout.dateKey === EASY_FIXTURE_KEY
        ? 'Fixture'
        : `#${layout.puzzleNo} · ${formatUtcLabel(layout.dateKey)}`
  text(label, 15, 44, 11, '#d7c9a6', {align: 'left', weight: '600'})
  // par slots
  const slots = Math.max(layout.par, shots)
  const cx = 222
  for (let i = 0; i < slots; i++) {
    const x = cx - ((slots - 1) * 16) / 2 + i * 16
    const used = i < shots
    const over = i >= layout.par
    ctx.beginPath()
    ctx.arc(x, 18, 5.5, 0, Math.PI * 2)
    ctx.fillStyle = used
      ? over
        ? '#e2493b'
        : '#f0cf7e'
      : 'rgba(255,255,255,0.08)'
    ctx.fill()
    ctx.strokeStyle = over ? '#e2493b' : '#c9a15a'
    ctx.lineWidth = 1.2
    ctx.stroke()
  }
  text(
    `PAR ${layout.par}`,
    cx - ((slots - 1) * 16) / 2 - 12,
    18.5,
    10,
    '#c9a15a',
    {
      weight: '800',
      align: 'right',
    },
  )
  // gems
  if (layout.gems.length) {
    const got = gemHit.filter(Boolean).length
    for (let i = 0; i < layout.gems.length; i++) {
      ctx.save()
      ctx.translate(280 + i * 14, 18)
      ctx.beginPath()
      ctx.moveTo(0, -6)
      ctx.lineTo(5, -1)
      ctx.lineTo(0, 6)
      ctx.lineTo(-5, -1)
      ctx.closePath()
      ctx.fillStyle = i < got ? '#5ff2ff' : 'rgba(95,242,255,0.15)'
      ctx.fill()
      ctx.strokeStyle = '#5ff2ff'
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.restore()
    }
  }
  // mute
  buttons.push({id: 'mute', x: 340, y: 4, w: 42, h: 30})
  drawSpeaker(361, 19, !isMuted())
  // theme + twist pills
  const pillText = `${theme.emoji} ${theme.name.toUpperCase()}`
  const twist =
    layout.modifier !== 'none' ? `${mod.emoji} ${mod.name.toUpperCase()}` : ''
  ctx.save()
  ctx.font = `800 10px ${SANS}`
  const w1 = ctx.measureText(pillText).width + 14
  const w2 = twist ? ctx.measureText(twist).width + 14 : 0
  let x = 386 - w1 - (twist ? w2 + 6 : 0)
  for (const [str, w, col] of [
    [pillText, w1, `hsl(${theme.hue},70%,70%)`],
    [twist, w2, '#ff9b8a'],
  ] as const) {
    if (!str) continue
    ctx.beginPath()
    ctx.roundRect(x, 38, w, 17, 8.5)
    ctx.fillStyle = 'rgba(255,255,255,0.06)'
    ctx.fill()
    ctx.strokeStyle = col
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = col
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(str, x + 7, 47)
    x += w + 6
  }
  ctx.restore()
}

function drawSpeaker(x: number, y: number, on: boolean): void {
  ctx.save()
  ctx.fillStyle = '#e8dcc8'
  ctx.beginPath()
  ctx.moveTo(x - 9, y - 4)
  ctx.lineTo(x - 5, y - 4)
  ctx.lineTo(x, y - 9)
  ctx.lineTo(x, y + 9)
  ctx.lineTo(x - 5, y + 4)
  ctx.lineTo(x - 9, y + 4)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = on ? '#e8dcc8' : '#e2493b'
  ctx.lineWidth = 2
  if (on) {
    ctx.beginPath()
    ctx.arc(x + 2, y, 5, -0.9, 0.9)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x + 2, y, 9, -0.9, 0.9)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(x + 3, y - 5)
    ctx.lineTo(x + 11, y + 5)
    ctx.moveTo(x + 11, y - 5)
    ctx.lineTo(x + 3, y + 5)
    ctx.stroke()
  }
  ctx.restore()
}

function drawBottomBar(): void {
  const y = BAR_Y + 10
  buttons.push({id: 'menu', x: 6, y: y - 2, w: 56, h: 44})
  ctx.save()
  ctx.strokeStyle = '#d7c9a6'
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.moveTo(22, y + 12 + i * 8)
    ctx.lineTo(44, y + 12 + i * 8)
    ctx.stroke()
  }
  ctx.restore()
  if (mode === 'rolling') {
    // Balatro-style live chips x mult
    const sc = Math.round(chips * mult)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(100, y, 86, 38, 8)
    ctx.fillStyle = '#1f6fe0'
    ctx.fill()
    ctx.beginPath()
    ctx.roundRect(204, y, 86, 38, 8)
    ctx.fillStyle = '#e2493b'
    ctx.fill()
    ctx.restore()
    text(String(chips), 143, y + 20, 20, '#ffffff', {weight: '900'})
    text('×', 195, y + 20, 18, '#f3ead6', {weight: '900'})
    text(mult.toFixed(1), 247, y + 20, 20, '#ffffff', {weight: '900'})
    text(`= ${sc.toLocaleString('en-US')}`, 340, y + 20, 15, '#ffe7a8', {
      weight: '900',
    })
    return
  }
  const legal = bumperOk(layout, bumper)
  const pulse = (Math.sin(time * 5) + 1) / 2
  const ready = legal && resetT <= 0
  if (ready)
    glow(
      195,
      y + 21,
      110 + pulse * 12,
      '#ffcf6b',
      tutorial && coachSnapped ? 0.5 + pulse * 0.4 : 0.22,
    )
  button(
    'launch',
    115,
    y,
    160,
    42,
    ready
      ? 'LAUNCH  ↑'
      : resetT > 0
        ? missText.toUpperCase().slice(0, 22)
        : 'BLOCKED',
    ready ? 'brass' : 'dark',
    resetT > 0 ? 12 : 17,
  )
  if (!tutorial && shots >= 3 && !hintUsed && layout.witness) {
    button('hint', 300, y + 5, 80, 32, '💡 HINT', 'dark', 12)
  } else if (shots > 0) {
    text(`shot ${shots + 1}`, 340, y + 21, 12, '#d7c9a6', {weight: '700'})
  }
}

function drawIntro(): void {
  const theme = THEMES[layout.theme]
  const mod = MODIFIERS[layout.modifier]
  const k = Math.min(1, (2.6 - introT) / 0.35)
  const out = introT < 0.3 ? introT / 0.3 : 1
  const e = 1 - (1 - k) ** 3
  ctx.save()
  ctx.fillStyle = `rgba(5,4,8,${0.55 * out})`
  ctx.fillRect(0, TABLE_Y, VIEW_W, TABLE_H)
  ctx.globalAlpha = out
  ctx.translate(195, 330)
  ctx.rotate(-0.04)
  ctx.scale(0.6 + e * 0.4, 0.6 + e * 0.4)
  ctx.beginPath()
  ctx.roundRect(-150, -110, 300, 220, 18)
  ctx.fillStyle = '#17110c'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = brassGrad(-110, 110)
  ctx.stroke()
  ctx.restore()
  ctx.save()
  ctx.globalAlpha = out
  ctx.translate(195, 330)
  ctx.rotate(-0.04)
  ctx.scale(0.6 + e * 0.4, 0.6 + e * 0.4)
  const daily = isDailyKey(layout.dateKey)
  text(
    daily ? `TABLE #${layout.puzzleNo}` : 'PRACTICE TABLE',
    0,
    -84,
    13,
    '#c9a15a',
    {weight: '900'},
  )
  text(theme.emoji, 0, -48, 38, '#fff')
  text(theme.name.toUpperCase(), 0, -8, 24, '#f3ead6', {
    font: SERIF,
    weight: '700',
  })
  text(theme.blurb, 0, 18, 12, '#d7c9a6', {weight: '500'})
  if (layout.modifier !== 'none') {
    text(
      `TODAY\u2019S TWIST: ${mod.emoji} ${mod.name.toUpperCase()}`,
      0,
      48,
      12,
      '#ff9b8a',
      {weight: '900'},
    )
    text(mod.blurb, 0, 66, 11, '#d7c9a6', {weight: '500'})
  } else {
    text(
      'PAR ' +
        layout.par +
        (layout.gems.length ? `  ·  ${layout.gems.length} GEMS` : ''),
      0,
      52,
      13,
      '#ffe7a8',
      {weight: '900'},
    )
  }
  text(
    `★ pocket   ★ par or better   ★ ${layout.gems.length ? 'every gem' : 'ace it'}`,
    0,
    82,
    10,
    '#ffd54a',
    {
      weight: '800',
    },
  )
  text('tap to start', 0, 99, 10, 'rgba(243,234,214,0.6)', {weight: '600'})
  if (!save.seenThemes.includes(layout.theme) && layout.theme !== 'classic') {
    ctx.save()
    ctx.translate(118, -98)
    ctx.rotate(0.35)
    ctx.fillStyle = '#e2493b'
    ctx.fillRect(-34, -11, 68, 22)
    text('NEW!', 0, 1, 13, '#fff', {weight: '900'})
    ctx.restore()
  }
  ctx.restore()
}

function drawTitle(): void {
  // soft spotlight on the hero table
  glow(195, HERO_Y + 190, 230, '#ffcf6b', 0.12)
  // animated logo
  const letters = 'CAROM'.split('')
  ctx.save()
  ctx.font = `700 64px ${SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const total = letters.reduce((s, l) => s + ctx.measureText(l).width + 4, 0)
  let x = 195 - total / 2
  glow(195, 60, 160, '#ffb347', 0.22 + Math.sin(time * 2) * 0.06)
  for (const [i, l] of letters.entries()) {
    const w = ctx.measureText(l).width
    const bob = Math.sin(time * 2.4 + i * 0.7) * 4
    const rot = Math.sin(time * 1.7 + i) * 0.05
    ctx.save()
    ctx.translate(x + w / 2, 60 + bob)
    ctx.rotate(rot)
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.fillText(l, 3, 5)
    ctx.fillStyle = brassGrad(-30, 30)
    ctx.fillText(l, 0, 0)
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(255,248,220,0.7)'
    ctx.strokeText(l, 0, 0)
    ctx.restore()
    x += w + 4
  }
  ctx.restore()
  text('ONE BUMPER · ONE TABLE · EVERY DAY', 195, 106, 11, '#e8d5a8', {
    weight: '800',
  })
  // today card
  const key = utcDateKey()
  const today = generateLayout(key)
  drawWeekStrip(key)
  const theme = THEMES[today.theme]
  const mod = MODIFIERS[today.modifier]
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(30, 530, 330, 84, 16)
  ctx.fillStyle = 'rgba(20,15,11,0.92)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(226,180,92,0.7)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()
  text(
    `TODAY'S TABLE #${today.puzzleNo} · ${formatUtcLabel(key)}`,
    195,
    548,
    11,
    '#c9a15a',
    {weight: '900'},
  )
  text(`${theme.emoji}  ${theme.name}`, 195, 572, 20, '#f3ead6', {
    font: SERIF,
    weight: '700',
  })
  const done = save.best[key]
  const twist =
    today.modifier !== 'none' ? `Twist: ${mod.emoji} ${mod.name}  ·  ` : ''
  if (done) {
    for (let i = 0; i < 3; i++)
      star(
        150 + i * 22,
        597,
        8,
        i < done.stars ? '#ffd54a' : 'rgba(255,255,255,0.12)',
      )
    text(`next in ${countdown()}`, 250, 597, 10, '#d7c9a6', {weight: '600'})
  } else {
    text(`${twist}Par ${today.par}`, 195, 597, 12, '#ff9b8a', {weight: '700'})
  }
  const pulse = (Math.sin(time * 4) + 1) / 2
  glow(195, 648, 120 + pulse * 10, '#ffcf6b', 0.25)
  button(
    'play',
    85,
    624,
    220,
    48,
    done
      ? 'PLAY AGAIN  ▶'
      : !save.seenTutorial && !queryParam('skipTutorial')
        ? 'PLAY  ▶'
        : 'PLAY TODAY  ▶',
    'brass',
    19,
  )
  button('practice', 30, 682, 160, 36, 'PRACTICE', 'dark', 13)
  button('case', 200, 682, 160, 36, 'CUE CASE', 'dark', 13)
  const st = stats()
  const streak = save.streak
  text(
    `${streak > 0 ? `🔥 ${streak} day streak   ` : ''}★ ${st.stars} stars   ${skinById(save.skin).name} ball`,
    195,
    740,
    11,
    '#d7c9a6',
    {weight: '600'},
  )
  buttons.push({id: 'mute', x: 340, y: 4, w: 42, h: 30})
  drawSpeaker(361, 19, !isMuted())
  buttons.push({id: 'howto', x: 6, y: 4, w: 42, h: 30})
  ctx.save()
  ctx.beginPath()
  ctx.arc(26, 19, 11, 0, Math.PI * 2)
  ctx.strokeStyle = '#e8dcc8'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.restore()
  text('?', 26, 20, 14, '#e8dcc8', {weight: '900'})
}

function drawWeekStrip(key: string): void {
  const order: ThemeId[] = [
    'classic',
    'pop',
    'portal',
    'boost',
    'mover',
    'carnival',
    'drift',
  ]
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
  const cur = themeFor(key)
  const y = 506
  for (let i = 0; i < 7; i++) {
    const id = order[i]!
    const th = THEMES[id]
    const x = 195 + (i - 3) * 44
    const on = id === cur
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x - 19, y - 12, 38, 24, 12)
    ctx.fillStyle = on
      ? `hsla(${th.hue},70%,55%,0.35)`
      : 'rgba(255,255,255,0.05)'
    ctx.fill()
    ctx.strokeStyle = on ? '#ffd54a' : 'rgba(226,180,92,0.25)'
    ctx.lineWidth = on ? 1.5 : 1
    ctx.stroke()
    ctx.restore()
    text(
      `${days[i]} ${th.emoji}`,
      x,
      y + 1,
      11,
      on ? '#fff' : 'rgba(243,234,214,0.55)',
      {
        weight: '800',
      },
    )
  }
}

function drawResult(r: RunResult): void {
  const k = Math.min(1, resultT / 0.45)
  const e = 1 - (1 - k) ** 3
  ctx.save()
  ctx.fillStyle = `rgba(5,4,8,${0.7 * e})`
  ctx.fillRect(-200, -200, VIEW_W + 400, VIEW_H + 400)
  ctx.restore()
  ctx.save()
  ctx.translate(0, (1 - e) * 80)
  ctx.globalAlpha = e
  const top = 54
  ctx.beginPath()
  ctx.roundRect(20, top, 350, 670, 20)
  ctx.fillStyle = '#16100b'
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = brassGrad(top, top + 670)
  ctx.stroke()
  const theme = THEMES[layout.theme]
  const daily = isDailyKey(r.dateKey)
  text(
    tutorial
      ? 'FIRST TABLE'
      : daily
        ? 'TABLE #' +
          layout.puzzleNo +
          ' · ' +
          theme.emoji +
          ' ' +
          theme.name.toUpperCase()
        : `PRACTICE · ${theme.emoji} ${theme.name.toUpperCase()}`,
    195,
    top + 24,
    11,
    '#c9a15a',
    {weight: '900'},
  )
  const word = tutorial ? 'YOU GOT IT!' : golfWord(r.shots, r.par)
  const punch =
    resultT < 0.6
      ? 1 + Math.sin(Math.min(1, resultT / 0.6) * Math.PI) * 0.15
      : 1
  ctx.save()
  ctx.translate(195, top + 64)
  ctx.scale(punch, punch)
  ctx.font = `700 40px ${SERIF}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.fillText(word, 2, 3)
  ctx.fillStyle = brassGrad(-20, 20)
  ctx.fillText(word, 0, 0)
  ctx.restore()
  text(
    'Pocketed in ' +
      r.shots +
      ' · par ' +
      r.par +
      (r.newBest ? ' · new best' : ''),
    195,
    top + 98,
    13,
    '#d7c9a6',
    {weight: '600'},
  )
  // stars
  for (let i = 0; i < 3; i++) {
    const t0 = 0.45 + i * 0.28
    const sk = Math.max(0, Math.min(1, (resultT - t0) / 0.25))
    const earned = i < r.stars
    const sc = earned
      ? sk < 1
        ? 0.3 + sk * 1.0 + Math.sin(sk * Math.PI) * 0.4
        : 1
      : 1
    const x = 125 + i * 70
    const y = top + 146 - (i === 1 ? 8 : 0)
    if (earned && sk > 0) glow(x, y, 46, '#ffd54a', 0.5 * sk)
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(sc, sc)
    star(
      0,
      0,
      24,
      earned && sk > 0 ? '#ffd54a' : 'rgba(255,255,255,0.08)',
      earned && sk > 0 ? '#fff4c2' : 'rgba(255,255,255,0.2)',
    )
    ctx.restore()
  }
  const reasons = [
    'Pocket it',
    'Par or better',
    r.gemTotal > 0 ? `All ${r.gemTotal} gems` : 'Ace it (1 shot)',
  ]
  reasons.forEach(
    (s, i) =>
      void text(
        s,
        125 + i * 70,
        top + 182,
        9,
        i < r.stars ? '#ffe7a8' : '#7d6f5b',
        {
          weight: '700',
        },
      ),
  )
  // score panel
  const count = Math.min(1, Math.max(0, (resultT - 1.2) / 0.8))
  const shown = Math.round(r.score * count)
  if (count > 0 && count < 1 && Math.random() < 0.5) sfx.tick()
  const py = top + 202
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(40, py, 92, 40, 8)
  ctx.fillStyle = '#1f6fe0'
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(150, py, 80, 40, 8)
  ctx.fillStyle = '#e2493b'
  ctx.fill()
  ctx.restore()
  text(String(r.chips), 86, py + 15, 18, '#fff', {weight: '900'})
  text('CHIPS', 86, py + 32, 8, 'rgba(255,255,255,0.75)', {weight: '800'})
  text('×', 141, py + 20, 16, '#f3ead6', {weight: '900'})
  text(r.mult.toFixed(1), 190, py + 15, 18, '#fff', {weight: '900'})
  text('MULT', 190, py + 32, 8, 'rgba(255,255,255,0.75)', {weight: '800'})
  text(shown.toLocaleString('en-US'), 300, py + 15, 24, '#ffe7a8', {
    weight: '900',
  })
  text(`+${r.parBonus} par · +${r.gemBonus} gems`, 300, py + 33, 9, '#d7c9a6', {
    weight: '600',
  })
  let y = py + 64
  // emoji grid preview
  const squares = r.log.map(s =>
    s.pocketed
      ? '#3fbf5f'
      : s.lip < 30
        ? '#f0c419'
        : s.lip < 90
          ? '#f08a24'
          : '#e2493b',
  )
  squares.forEach((c, i) => {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.roundRect(
      195 - (squares.length * 22) / 2 + i * 22 + 2,
      y - 9,
      18,
      18,
      4,
    )
    ctx.fill()
  })
  y += 30
  if (unlockedNow.length && resultT > 1.3) {
    const sk = skinById(unlockedNow[0]!)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(50, y - 4, 290, 30, 15)
    ctx.fillStyle = 'rgba(255,213,74,0.14)'
    ctx.fill()
    ctx.strokeStyle = '#ffd54a'
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(70, y + 11, 8, 0, Math.PI * 2)
    ctx.fillStyle = sk.ball
    ctx.fill()
    ctx.restore()
    text(
      `UNLOCKED: ${sk.name.toUpperCase()} BALL`,
      205,
      y + 11,
      12,
      '#ffe7a8',
      {weight: '900'},
    )
    y += 38
  }
  if (tutorial) {
    text('Every day brings a new shared table.', 195, y + 10, 13, '#f3ead6', {
      weight: '600',
    })
    text(
      'Pop bumpers, portals, boost pads and sliders',
      195,
      y + 32,
      12,
      '#d7c9a6',
      {weight: '500'},
    )
    text('arrive as the week goes on.', 195, y + 50, 12, '#d7c9a6', {
      weight: '500',
    })
    button('again', 60, y + 84, 270, 50, "PLAY TODAY'S TABLE ▶", 'brass', 16)
    ctx.restore()
    return
  }
  if (daily) {
    const streak = board?.me?.streak ?? save.streak
    const rank = board?.me?.rank
    text(
      '🔥 ' +
        streak +
        ' day streak' +
        (rank ? `   ·   rank #${rank} today` : ''),
      195,
      y + 4,
      13,
      '#ffcf6b',
      {weight: '800'},
    )
    y += 22
  }
  const rows = board?.leaderboard.slice(0, 5) ?? []
  if (rows.length) {
    text("TODAY'S BOARD", 195, y + 4, 10, '#c9a15a', {weight: '900'})
    rows.forEach((row, i) => {
      const mine = board?.username && row.username === board.username
      const yy = y + 22 + i * 17
      text(
        `${i + 1}.  u/${row.username}`,
        70,
        yy,
        12,
        mine ? '#ffe7a8' : '#cbbba0',
        {align: 'left', weight: mine ? '800' : '500'},
      )
      text(
        row.shots + (row.shots === 1 ? ' shot' : ' shots'),
        320,
        yy,
        12,
        mine ? '#ffe7a8' : '#cbbba0',
        {align: 'right', weight: '600'},
      )
    })
    y += 22 + rows.length * 17
  }
  const ts = board?.topShot
  const heat = board?.heat?.counts.length ? board.heat : null
  if (daily && (ts || heat)) {
    const both = !!ts && !!heat
    if (ts) {
      button(
        'replay',
        40,
        y + 4,
        both ? 150 : 310,
        30,
        both
          ? '▶  WATCH #1 SHOT'
          : `▶  WATCH #1: u/${ts.username} (${ts.shots} ${ts.shots === 1 ? 'shot' : 'shots'})`,
        'ghost',
        11,
      )
    }
    if (heat) {
      button(
        'heat',
        both ? 200 : 40,
        y + 4,
        both ? 150 : 310,
        30,
        both ? '🔥  WHERE PEOPLE WON' : '🔥  WHERE EVERYONE PUT THEIR BUMPER',
        'ghost',
        11,
      )
    }
    y += 40
  }
  const by = Math.max(y + 10, top + 470)
  button(
    'copy',
    40,
    by,
    310,
    46,
    performance.now() < copyUntil ? copyMsg : 'SHARE RESULT',
    'brass',
    15,
  )
  button('again', 40, by + 56, 150, 38, 'RETRY', 'dark', 13)
  button('practice', 200, by + 56, 150, 38, 'PRACTICE', 'dark', 13)
  button('case', 40, by + 102, 150, 38, 'CUE CASE', 'dark', 13)
  button(
    daily ? 'menu' : 'today',
    200,
    by + 102,
    150,
    38,
    daily ? 'MENU' : 'TODAY',
    'dark',
    13,
  )
  text(
    daily
      ? `Next table in ${countdown()}`
      : 'Practice does not count toward your streak',
    195,
    by + 162,
    10,
    '#a89a80',
    {weight: '600'},
  )
  ctx.restore()
}

function drawCase(): void {
  ctx.save()
  ctx.fillStyle = 'rgba(6,5,9,0.92)'
  ctx.fillRect(-200, -200, VIEW_W + 400, VIEW_H + 400)
  ctx.restore()
  text('CUE CASE', 195, 54, 30, '#f0cf7e', {font: SERIF, weight: '700'})
  const st = stats()
  text(
    '★ ' +
      st.stars +
      ' stars  ·  🔥 best streak ' +
      st.bestStreak +
      '  ·  ' +
      st.tables +
      ' tables',
    195,
    86,
    11,
    '#d7c9a6',
    {weight: '600'},
  )
  SKINS.forEach((s, i) => {
    const col = i % 2
    const row = Math.floor(i / 2)
    const x = 24 + col * 176
    const y = 108 + row * 138
    const open = save.unlocked.includes(s.id) || s.test(st)
    const on = save.skin === s.id
    buttons.push({id: `skin:${s.id}`, x, y, w: 166, h: 128})
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, 166, 128, 14)
    ctx.fillStyle = on ? 'rgba(255,213,74,0.12)' : 'rgba(255,255,255,0.04)'
    ctx.fill()
    ctx.lineWidth = on ? 2.5 : 1
    ctx.strokeStyle = on ? '#ffd54a' : 'rgba(226,180,92,0.35)'
    ctx.stroke()
    ctx.restore()
    const cx = x + 83
    const cy = y + 48
    if (open) {
      for (let k = 0; k < 14; k++) {
        const a = time * 2.5 - k * 0.22 + i
        ctx.globalAlpha = (1 - k / 14) * 0.7
        ctx.fillStyle =
          s.trail === 'rainbow'
            ? `hsl(${(k * 25 + time * 120) % 360},90%,65%)`
            : s.trail
        ctx.beginPath()
        ctx.arc(
          cx + Math.cos(a) * 30,
          cy + Math.sin(a) * 16,
          4 - k * 0.2,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    const g = ctx.createRadialGradient(cx - 4, cy - 5, 1, cx, cy, 15)
    g.addColorStop(0, '#fff')
    g.addColorStop(0.35, open ? s.ball : '#3a3530')
    g.addColorStop(1, open ? shade(s.ball) : '#151210')
    ctx.beginPath()
    ctx.arc(cx, cy, 15, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
    ctx.strokeStyle = open ? s.rim : '#5a5048'
    ctx.lineWidth = 1.5
    ctx.stroke()
    if (!open) text('🔒', cx, cy + 1, 14, '#fff')
    text(s.name, cx, y + 88, 14, open ? '#f3ead6' : '#8a7d6a', {
      font: SERIF,
      weight: '700',
    })
    text(
      on ? 'EQUIPPED' : open ? 'TAP TO EQUIP' : s.need,
      cx,
      y + 110,
      9.5,
      on ? '#ffd54a' : open ? '#c9a15a' : '#8a7d6a',
      {weight: '800'},
    )
  })
  button('back', 120, 670, 150, 42, '◀  BACK', 'brass', 15)
}

// ---------- test API ----------
function settled(): boolean {
  return (mode === 'place' && resetT <= 0) || mode === 'result'
}

export type CaromApi = {
  placeBumper: (x: number, y: number) => boolean
  launch: () => boolean
  getState: () => {
    mode: Mode
    shots: number
    pocketed: boolean
    dateKey: string
    par: number
    bumper: Circle
    ball: Ball
    closest: number
    witness: Circle | null
    tutorial: boolean
    theme: string
    modifier: string
    stars: number
    score: number
    gems: number
    gemTotal: number
    share: string
  }
  waitUntilSettled: () => Promise<void>
  useWitness: () => boolean
  start: () => void
  openCase: () => void
  /** Button rectangles in CSS pixels, for tests and recordings. */
  buttons: () => {id: string; x: number; y: number}[]
}

function ensurePlaying(): void {
  if (mode === 'title' || mode === 'case') playToday()
}

function api(): CaromApi {
  return {
    placeBumper: (x, y) => {
      ensurePlaying()
      return placeBumperAt(x, y)
    },
    launch: () => {
      ensurePlaying()
      introT = 0
      return doLaunch()
    },
    getState: () => ({
      mode,
      shots,
      pocketed: result?.pocketed ?? false,
      dateKey: layout.dateKey,
      par: layout.par,
      bumper: {...bumper},
      ball: {...ball},
      closest,
      witness: layout.witness ? {...layout.witness} : null,
      tutorial,
      theme: layout.theme,
      modifier: layout.modifier,
      stars: result?.stars ?? 0,
      score: result?.score ?? 0,
      gems: gemHit.filter(Boolean).length,
      gemTotal: layout.gems.length,
      share: result ? shareText(result, layout, save.streak) : '',
    }),
    waitUntilSettled: () =>
      new Promise(resolve => {
        const start = performance.now()
        const poll = () => {
          if ((settled() && !drag) || performance.now() - start > 25000) {
            resolve()
            return
          }
          requestAnimationFrame(poll)
        }
        requestAnimationFrame(poll)
      }),
    useWitness: () => {
      ensurePlaying()
      if (!layout.witness) return false
      return placeBumperAt(layout.witness.x, layout.witness.y)
    },
    start: () => handleButton('play'),
    openCase: () => handleButton('case'),
    buttons: () => {
      const rect = canvas.getBoundingClientRect()
      return buttons.map(b => ({
        id: b.id,
        x: rect.left + viewOx + (b.x + b.w / 2) * viewScale,
        y: rect.top + viewOy + (b.y + b.h / 2) * viewScale,
      }))
    },
  }
}

declare global {
  interface Window {
    __carom: CaromApi
  }
}

function boot(): void {
  if (wantDirectPlay()) playToday()
  else startDemo()
  resize()
  window.addEventListener('resize', resize)
  window.__carom = api()
  last = performance.now()
  requestAnimationFrame(tick)
}

boot()
