import {hashString, mulberry32} from '../shared/daily.ts'
import {
  BALL_R,
  BOOST_R,
  type Booster,
  BUMPER_R,
  beginShot,
  bumperLegal,
  type Circle,
  GEM_R,
  type Gem,
  launchBall,
  type ModifierId,
  type Mover,
  PIN_R,
  POCKET_R,
  PORTAL_R,
  type PortalPair,
  physicsFor,
  type Segment,
  type ShotSim,
  simulateShot,
  TABLE_W,
  type World,
} from './physics.ts'

export const TUTORIAL_KEY = 'tutorial'
export const EASY_FIXTURE_KEY = 'fixture-easy'
export const LAUNCH_DAY = '2026-11-18'

export type ThemeId =
  | 'classic'
  | 'pop'
  | 'portal'
  | 'boost'
  | 'mover'
  | 'carnival'
  | 'drift'

export type Theme = {
  id: ThemeId
  name: string
  emoji: string
  blurb: string
  hue: number
}

export const THEMES: Record<ThemeId, Theme> = {
  classic: {
    id: 'classic',
    name: 'Classic Felt',
    emoji: '🎱',
    blurb: 'Pins, rails and your one brass bumper.',
    hue: 210,
  },
  pop: {
    id: 'pop',
    name: 'Pop Bumpers',
    emoji: '💥',
    blurb: 'Pink pop bumpers kick the ball away faster.',
    hue: 320,
  },
  portal: {
    id: 'portal',
    name: 'Portal Day',
    emoji: '🌀',
    blurb: 'Roll into one ring, fly out of its twin.',
    hue: 265,
  },
  boost: {
    id: 'boost',
    name: 'Boost Pads',
    emoji: '⚡',
    blurb: 'Arrow pads fling the ball the way they point.',
    hue: 45,
  },
  mover: {
    id: 'mover',
    name: 'Moving Parts',
    emoji: '🔁',
    blurb: 'Sliding pins, timed from the moment you launch.',
    hue: 160,
  },
  carnival: {
    id: 'carnival',
    name: 'Carnival',
    emoji: '🎪',
    blurb: 'Portals, pops and pads, all on one table.',
    hue: 15,
  },
  drift: {
    id: 'drift',
    name: 'Sunday Drift',
    emoji: '🌙',
    blurb: 'Sliders and pads on a slow, moonlit table.',
    hue: 235,
  },
}

/** UTC weekday (0 = Sunday) to theme: mechanics arrive gradually through the week. */
const WEEK: ThemeId[] = [
  'drift',
  'classic',
  'pop',
  'portal',
  'boost',
  'mover',
  'carnival',
]

export type Modifier = {
  id: ModifierId
  name: string
  emoji: string
  blurb: string
}

export const MODIFIERS: Record<ModifierId, Modifier> = {
  none: {id: 'none', name: 'No twist', emoji: '·', blurb: 'A clean table.'},
  slick: {
    id: 'slick',
    name: 'Slick Felt',
    emoji: '🧊',
    blurb: 'Low friction. The ball rolls much farther.',
  },
  rubber: {
    id: 'rubber',
    name: 'Rubber Rails',
    emoji: '🟣',
    blurb: 'Rails bounce back almost everything.',
  },
  overdrive: {
    id: 'overdrive',
    name: 'Overdrive',
    emoji: '🚀',
    blurb: 'The launch is 20% faster.',
  },
  magnet: {
    id: 'magnet',
    name: 'Magnet Pocket',
    emoji: '🧲',
    blurb: 'The pocket pulls in anything that rolls close.',
  },
  heavy: {
    id: 'heavy',
    name: 'Heavy Ball',
    emoji: '🪨',
    blurb: 'A slower launch that dies quicker.',
  },
}

export type Layout = {
  dateKey: string
  puzzleNo: number
  theme: ThemeId
  modifier: ModifierId
  cue: {x: number; y: number}
  pocket: Circle
  pins: Circle[]
  walls: Segment[]
  pops: Circle[]
  movers: Mover[]
  portals: PortalPair[]
  boosters: Booster[]
  gems: Gem[]
  par: number
  witness: Circle | null
  /** Share of bumper spots on the grid that pocket the ball in one shot. */
  solutionRate: number
}

export function makeWorld(layout: Layout, bumper: Circle | null): World {
  const world: World = {
    ball: {x: layout.cue.x, y: layout.cue.y, vx: 0, vy: 0, r: BALL_R},
    bumper: bumper ? {...bumper} : null,
    pins: layout.pins.map(p => ({...p})),
    walls: layout.walls.map(w => ({...w})),
    pocket: {...layout.pocket},
    pops: layout.pops.map(p => ({...p})),
    movers: layout.movers.map(m => ({...m})),
    portals: layout.portals.map(p => ({a: {...p.a}, b: {...p.b}})),
    boosters: layout.boosters.map(b => ({...b})),
    gems: layout.gems.map(g => ({...g})),
    phys: physicsFor(layout.modifier),
  }
  beginShot(world)
  return world
}

export function bumperOk(layout: Layout, bumper: Circle): boolean {
  return bumperLegal(
    bumper,
    layout.cue,
    layout.pocket,
    layout.pins,
    layout.walls,
    {
      pops: layout.pops,
      movers: layout.movers,
      portals: layout.portals,
      boosters: layout.boosters,
    },
  )
}

export function simulateBumper(layout: Layout, bumper: Circle | null): ShotSim {
  const world = makeWorld(layout, bumper)
  launchBall(world.ball, layout.cue, world.phys?.launchSpeed)
  return simulateShot(world)
}

export function tryBumper(layout: Layout, bumper: Circle): boolean {
  if (!bumperOk(layout, bumper)) return false
  return simulateBumper(layout, bumper).pocketed
}

function gridCandidates(): Circle[] {
  const out: Circle[] = []
  for (let y = 80; y <= 560; y += 14) {
    for (let x = 58; x <= 332; x += 14) out.push({x, y, r: BUMPER_R})
  }
  return out
}

export function findWitness(layout: Layout, rng?: () => number): Circle | null {
  const candidates: Circle[] = []
  if (rng) {
    for (let i = 0; i < 40; i++) {
      candidates.push({
        x: layout.cue.x + (rng() - 0.5) * 160,
        y: 90 + rng() * 430,
        r: BUMPER_R,
      })
    }
  }
  candidates.push(...gridCandidates())
  for (const bumper of candidates) {
    if (tryBumper(layout, bumper)) return bumper
  }
  return null
}

export function solutionRate(layout: Layout): number {
  let legal = 0
  let wins = 0
  for (const c of gridCandidates()) {
    if (!bumperOk(layout, c)) continue
    legal++
    if (simulateBumper(layout, c).pocketed) wins++
  }
  return legal ? wins / legal : 0
}

function puzzleNumber(dateKey: string): number {
  const a = Date.parse(`${dateKey}T00:00:00Z`)
  const b = Date.parse(`${LAUNCH_DAY}T00:00:00Z`)
  if (Number.isNaN(a)) return 0
  return Math.max(1, Math.round((a - b) / 86400000) + 1)
}

export function themeFor(dateKey: string): ThemeId {
  const a = Date.parse(`${dateKey}T00:00:00Z`)
  if (Number.isNaN(a)) return 'classic'
  return WEEK[new Date(a).getUTCDay()] ?? 'classic'
}

function blank(dateKey: string): Layout {
  return {
    dateKey,
    puzzleNo: puzzleNumber(dateKey),
    theme: 'classic',
    modifier: 'none',
    cue: {x: 175, y: 555},
    pocket: {x: 250, y: 100, r: POCKET_R},
    pins: [],
    walls: [],
    pops: [],
    movers: [],
    portals: [],
    boosters: [],
    gems: [],
    par: 2,
    witness: null,
    solutionRate: 0,
  }
}

/** Put gems on the witness path, away from the launch column, so 3 stars is always possible. */
function placeGems(layout: Layout, count: number): void {
  if (!layout.witness) return
  const sim = simulateBumper(layout, layout.witness)
  const gems: Gem[] = []
  for (const sideGap of [26, 12]) {
    const pts = sim.path.filter(
      p =>
        Math.abs(p.x - layout.cue.x) > sideGap &&
        Math.hypot(p.x - layout.pocket.x, p.y - layout.pocket.y) > 46 &&
        Math.hypot(p.x - layout.cue.x, p.y - layout.cue.y) > 60,
    )
    if (pts.length < 2) continue
    const order = [0.5, 0.2, 0.8, 0.35, 0.65, 0.92, 0.08]
    for (const f of order) {
      if (gems.length >= count) break
      const p = pts[Math.min(pts.length - 1, Math.floor(f * pts.length))]!
      if (gems.some(g => Math.hypot(g.x - p.x, g.y - p.y) < 44)) continue
      gems.push({x: p.x, y: p.y, r: GEM_R})
    }
    if (gems.length >= count) break
  }
  // Order gems along the path so the HUD fills left to right.
  layout.gems = gems
  const check = simulateBumper(layout, layout.witness)
  if (!check.pocketed || check.gems.length !== gems.length) {
    layout.gems = []
    return
  }
  layout.gems = check.gems.map(i => gems[i]!)
}

function finishFixed(layout: Layout): Layout {
  if (!layout.witness || !tryBumper(layout, layout.witness)) {
    layout.witness = findWitness(layout)
  }
  placeGems(layout, 3)
  return layout
}

function tutorialLayout(): Layout {
  const layout = blank(TUTORIAL_KEY)
  layout.pins = [{x: 175, y: 315, r: PIN_R + 5}]
  layout.witness = {x: 132, y: 445, r: BUMPER_R}
  layout.solutionRate = 0.1
  return finishFixed(layout)
}

function easyFixtureLayout(): Layout {
  const layout = blank(EASY_FIXTURE_KEY)
  layout.pins = [{x: 175, y: 315, r: PIN_R + 5}]
  layout.witness = {x: 132, y: 445, r: BUMPER_R}
  layout.solutionRate = 0.1
  return finishFixed(layout)
}

function pickModifier(rng: () => number): ModifierId {
  const roll = rng()
  if (roll < 0.4) return 'none'
  const list: ModifierId[] = ['slick', 'rubber', 'overdrive', 'magnet', 'heavy']
  return list[Math.floor(((roll - 0.4) / 0.6) * list.length)] ?? 'none'
}

type Occupied = {x: number; y: number; r: number}[]

function free(occ: Occupied, x: number, y: number, r: number, pad: number) {
  return occ.every(o => Math.hypot(o.x - x, o.y - y) >= o.r + r + pad)
}

function spot(
  rng: () => number,
  occ: Occupied,
  r: number,
  y0: number,
  y1: number,
  pad = 14,
): {x: number; y: number} | null {
  for (let i = 0; i < 40; i++) {
    const x = 60 + rng() * (TABLE_W - 120)
    const y = y0 + rng() * (y1 - y0)
    if (free(occ, x, y, r, pad)) return {x, y}
  }
  return null
}

function randomLayout(
  dateKey: string,
  rng: () => number,
  theme: ThemeId,
): Layout {
  const layout = blank(dateKey)
  layout.theme = theme
  layout.modifier = theme === 'drift' ? 'slick' : pickModifier(rng)
  const cueX = 80 + rng() * (TABLE_W - 160)
  const cueY = 540 + rng() * 20
  layout.cue = {x: cueX, y: cueY}
  layout.pocket = {
    x: 70 + rng() * (TABLE_W - 140),
    y: 78 + rng() * 50,
    r: POCKET_R,
  }
  const occ: Occupied = [
    {x: cueX, y: cueY, r: BALL_R + 30},
    {...layout.pocket, r: POCKET_R + 6},
  ]
  const want = {
    pins: 3 + Math.floor(rng() * 3),
    pops: 0,
    movers: 0,
    portals: 0,
    boosters: 0,
  }
  if (theme === 'pop') want.pops = 2 + Math.floor(rng() * 2)
  if (theme === 'portal') want.portals = 1
  if (theme === 'boost') want.boosters = 1 + Math.floor(rng() * 2)
  if (theme === 'mover') want.movers = 1 + Math.floor(rng() * 2)
  if (theme === 'carnival') {
    want.portals = 1
    want.pops = 1
    want.boosters = 1
    want.pins = 2 + Math.floor(rng() * 2)
  }
  if (theme === 'drift') {
    want.movers = 1
    want.boosters = 1
    want.pins = 2 + Math.floor(rng() * 2)
  }
  if (theme !== 'classic' && theme !== 'carnival')
    want.pins = Math.max(2, want.pins - 1)

  for (let i = 0; i < want.portals; i++) {
    const a = spot(rng, occ, PORTAL_R, 200, 470, 30)
    if (!a) continue
    occ.push({...a, r: PORTAL_R})
    const b = spot(rng, occ, PORTAL_R, 140, 420, 60)
    if (!b) {
      occ.pop()
      continue
    }
    occ.push({...b, r: PORTAL_R})
    layout.portals.push({a: {...a, r: PORTAL_R}, b: {...b, r: PORTAL_R}})
  }
  for (let i = 0; i < want.movers; i++) {
    const horiz = rng() < 0.7
    const amp = 40 + rng() * 30
    const s = spot(rng, occ, PIN_R + amp, 170, 430, 6)
    if (!s) continue
    occ.push({...s, r: PIN_R + amp})
    layout.movers.push({
      x: s.x,
      y: s.y,
      r: PIN_R + 2,
      dx: horiz ? amp : 0,
      dy: horiz ? 0 : amp,
      period: 1.6 + rng() * 1.2,
      phase: rng() * Math.PI * 2,
    })
  }
  for (let i = 0; i < want.boosters; i++) {
    const s = spot(rng, occ, BOOST_R, 170, 470, 16)
    if (!s) continue
    occ.push({...s, r: BOOST_R})
    const angle = -Math.PI / 2 + (Math.floor(rng() * 5) - 2) * (Math.PI / 4)
    layout.boosters.push({...s, r: BOOST_R, angle})
  }
  for (let i = 0; i < want.pops; i++) {
    const s = spot(rng, occ, PIN_R + 3, 170, 460, 18)
    if (!s) continue
    occ.push({...s, r: PIN_R + 3})
    layout.pops.push({...s, r: PIN_R + 3})
  }
  for (let i = 0; i < want.pins; i++) {
    const r = PIN_R + (rng() < 0.3 ? 3 : 0)
    const s = spot(rng, occ, r, 160, 460, 10)
    if (!s) continue
    occ.push({...s, r})
    layout.pins.push({...s, r})
  }
  if (theme === 'classic' ? rng() < 0.6 : rng() < 0.3) {
    const x = 80 + rng() * (TABLE_W - 160)
    const y = 200 + rng() * 200
    const w = 40 + rng() * 70
    const horiz = rng() < 0.5
    const wall: Segment = horiz
      ? {x1: x - w / 2, y1: y, x2: x + w / 2, y2: y}
      : {x1: x, y1: y - w / 2, x2: x, y2: y + w / 2}
    const clear = occ.every(o => {
      const mx = (wall.x1 + wall.x2) / 2
      const my = (wall.y1 + wall.y2) / 2
      return Math.hypot(o.x - mx, o.y - my) > o.r + w / 2 + 8
    })
    if (clear) layout.walls.push(wall)
  }
  layout.par = 3
  return layout
}

function fallbackLayout(dateKey: string): Layout {
  const layout = blank(dateKey)
  layout.cue = {x: 140, y: 555}
  layout.pocket = {x: 258, y: 100, r: POCKET_R}
  layout.pins = [
    {x: 140, y: 300, r: PIN_R + 5},
    {x: 200, y: 230, r: PIN_R},
  ]
  layout.par = 3
  layout.witness = {x: 230, y: 450, r: BUMPER_R}
  layout.solutionRate = 0.05
  return finishFixed(layout)
}

const cache = new Map<string, Layout>()

export function generateLayout(dateKey: string): Layout {
  const hit = cache.get(dateKey)
  if (hit) return structuredClone(hit)
  const layout = buildLayout(dateKey)
  cache.set(dateKey, layout)
  return structuredClone(layout)
}

function buildLayout(dateKey: string): Layout {
  if (dateKey === TUTORIAL_KEY) return tutorialLayout()
  if (dateKey === EASY_FIXTURE_KEY) return easyFixtureLayout()

  const rng = mulberry32(hashString(`carom2:${dateKey}`))
  const isDaily = /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
  const practiceThemes: ThemeId[] = [
    'classic',
    'pop',
    'portal',
    'boost',
    'mover',
    'carnival',
  ]
  const theme = isDaily
    ? themeFor(dateKey)
    : (practiceThemes[Math.floor(rng() * practiceThemes.length)] ?? 'classic')
  for (let attempt = 0; attempt < 40; attempt++) {
    // Later attempts drop the twist and simplify the theme.
    const layout = randomLayout(dateKey, rng, attempt < 28 ? theme : 'classic')
    if (attempt >= 20) layout.modifier = 'none'
    const free = simulateBumper(layout, null).pocketed
    if (free && attempt < 30) continue
    const witness = findWitness(layout, rng)
    if (!witness) continue
    layout.witness = witness
    layout.solutionRate = solutionRate(layout)
    layout.par = free ? 1 : layout.solutionRate > 0.03 ? 2 : 3
    placeGems(layout, 3)
    return layout
  }
  return fallbackLayout(dateKey)
}
