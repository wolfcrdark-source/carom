export const TABLE_W = 390
export const TABLE_H = 640
export const MARGIN = 30
export const BALL_R = 11
export const BUMPER_R = 20
export const POCKET_R = 26
export const PIN_R = 13
export const FRICTION = 0.95
export const RAIL_RESTITUTION = 0.84
export const PIN_RESTITUTION = 0.86
export const BUMPER_RESTITUTION = 0.97
export const POP_RESTITUTION = 1.18
export const POP_MIN_SPEED = 520
export const PORTAL_R = 17
export const BOOST_R = 22
export const BOOST_KICK = 420
export const GEM_R = 9
export const STOP_SPEED = 14
export const LAUNCH_SPEED = 740
export const POCKET_ENTER = POCKET_R - 1
export const NEAR_MISS = POCKET_R + BALL_R + 8
export const MAGNET_RANGE = 72
export const MAGNET_PULL = 1100
/** Fixed simulation step. The game and the generator must use the same one. */
export const SIM_DT = 1 / 120
export const SIM_MAX_TIME = 7

export type Circle = {x: number; y: number; r: number}
export type Segment = {x1: number; y1: number; x2: number; y2: number}

export type Ball = {
  x: number
  y: number
  vx: number
  vy: number
  r: number
}

/** A pin that slides back and forth along a track, timed from launch. */
export type Mover = {
  x: number
  y: number
  r: number
  dx: number
  dy: number
  period: number
  phase: number
}
export type PortalPair = {a: Circle; b: Circle}
export type Booster = {x: number; y: number; r: number; angle: number}
export type Gem = {x: number; y: number; r: number}

export type ModifierId =
  | 'none'
  | 'slick'
  | 'rubber'
  | 'overdrive'
  | 'magnet'
  | 'heavy'

export type Physics = {
  friction: number
  railRestitution: number
  launchSpeed: number
  magnet: boolean
}

export function physicsFor(mod: ModifierId): Physics {
  const base: Physics = {
    friction: FRICTION,
    railRestitution: RAIL_RESTITUTION,
    launchSpeed: LAUNCH_SPEED,
    magnet: false,
  }
  if (mod === 'slick') base.friction = 0.6
  if (mod === 'rubber') base.railRestitution = 0.95
  if (mod === 'overdrive') base.launchSpeed = 900
  if (mod === 'heavy') {
    base.launchSpeed = 640
    base.friction = 1.15
  }
  if (mod === 'magnet') base.magnet = true
  return base
}

export type World = {
  ball: Ball
  bumper: Circle | null
  pins: Circle[]
  walls: Segment[]
  pocket: Circle
  pops?: Circle[]
  movers?: Mover[]
  portals?: PortalPair[]
  boosters?: Booster[]
  gems?: Gem[]
  phys?: Physics
  /** Runtime state, reset per shot. */
  t?: number
  inBoost?: boolean[]
  gemHit?: boolean[]
}

export function tableRails(): Segment[] {
  const l = MARGIN
  const r = TABLE_W - MARGIN
  const t = MARGIN
  const b = TABLE_H - MARGIN
  return [
    {x1: l, y1: t, x2: r, y2: t},
    {x1: r, y1: t, x2: r, y2: b},
    {x1: r, y1: b, x2: l, y2: b},
    {x1: l, y1: b, x2: l, y2: t},
  ]
}

const RAILS = tableRails()

export function innerRect(): {l: number; t: number; r: number; b: number} {
  return {l: MARGIN, t: MARGIN, r: TABLE_W - MARGIN, b: TABLE_H - MARGIN}
}

export function speed(ball: Ball): number {
  return Math.hypot(ball.vx, ball.vy)
}

export function isStopped(ball: Ball): boolean {
  return speed(ball) < STOP_SPEED
}

export function inPocket(ball: Ball, pocket: Circle): boolean {
  return Math.hypot(ball.x - pocket.x, ball.y - pocket.y) <= POCKET_ENTER
}

export function nearPocket(ball: Ball, pocket: Circle): boolean {
  const d = Math.hypot(ball.x - pocket.x, ball.y - pocket.y)
  return d <= NEAR_MISS && d > POCKET_ENTER
}

export function moverPos(m: Mover, t: number): {x: number; y: number} {
  const s = Math.sin((t / m.period) * Math.PI * 2 + m.phase)
  return {x: m.x + m.dx * s, y: m.y + m.dy * s}
}

function resolveCircle(
  ball: Ball,
  cx: number,
  cy: number,
  cr: number,
  restitution: number,
): boolean {
  const dx = ball.x - cx
  const dy = ball.y - cy
  const min = ball.r + cr
  const dist = Math.hypot(dx, dy)
  if (dist === 0) {
    ball.x += min
    return false
  }
  if (dist >= min) return false
  const nx = dx / dist
  const ny = dy / dist
  const overlap = min - dist
  ball.x += nx * overlap
  ball.y += ny * overlap
  const vn = ball.vx * nx + ball.vy * ny
  if (vn < 0) {
    ball.vx -= (1 + restitution) * vn * nx
    ball.vy -= (1 + restitution) * vn * ny
  }
  return true
}

function resolveSegment(
  ball: Ball,
  seg: Segment,
  restitution: number,
): boolean {
  const sx = seg.x2 - seg.x1
  const sy = seg.y2 - seg.y1
  const len2 = sx * sx + sy * sy
  if (len2 === 0) return false
  let t = ((ball.x - seg.x1) * sx + (ball.y - seg.y1) * sy) / len2
  t = Math.max(0, Math.min(1, t))
  const px = seg.x1 + t * sx
  const py = seg.y1 + t * sy
  return resolveCircle(ball, px, py, 0, restitution)
}

export type StepEvent =
  | 'bumper'
  | 'pin'
  | 'rail'
  | 'wall'
  | 'pocket'
  | 'stop'
  | 'pop'
  | 'mover'
  | 'portal'
  | 'boost'
  | 'gem'

export type StepInfo = {events: StepEvent[]; gem: number; portal: number}

/** Reset the per-shot runtime state (timer, booster edges). Gems persist. */
export function beginShot(world: World): void {
  world.t = 0
  world.inBoost = (world.boosters ?? []).map(() => false)
  if (!world.gemHit || world.gemHit.length !== (world.gems ?? []).length) {
    world.gemHit = (world.gems ?? []).map(() => false)
  }
}

export function stepWorldInfo(world: World, dt: number): StepInfo {
  const events: StepEvent[] = []
  let gemIndex = -1
  let portalIndex = -1
  const {ball} = world
  const phys = world.phys ?? physicsFor('none')
  const t = (world.t ?? 0) + dt
  world.t = t
  const damp = Math.exp(-phys.friction * dt)
  ball.vx *= damp
  ball.vy *= damp
  if (phys.magnet) {
    const dx = world.pocket.x - ball.x
    const dy = world.pocket.y - ball.y
    const d = Math.hypot(dx, dy)
    if (d < MAGNET_RANGE && d > 1) {
      const k = (1 - d / MAGNET_RANGE) * MAGNET_PULL * dt
      ball.vx += (dx / d) * k
      ball.vy += (dy / d) * k
    }
  }
  ball.x += ball.vx * dt
  ball.y += ball.vy * dt

  for (const rail of RAILS) {
    if (resolveSegment(ball, rail, phys.railRestitution)) events.push('rail')
  }
  for (const wall of world.walls) {
    if (resolveSegment(ball, wall, phys.railRestitution)) events.push('wall')
  }
  for (const pin of world.pins) {
    if (resolveCircle(ball, pin.x, pin.y, pin.r, PIN_RESTITUTION)) {
      events.push('pin')
    }
  }
  for (const pop of world.pops ?? []) {
    if (resolveCircle(ball, pop.x, pop.y, pop.r, POP_RESTITUTION)) {
      const s = speed(ball)
      if (s > 0 && s < POP_MIN_SPEED) {
        ball.vx *= POP_MIN_SPEED / s
        ball.vy *= POP_MIN_SPEED / s
      }
      events.push('pop')
    }
  }
  for (const m of world.movers ?? []) {
    const p = moverPos(m, t)
    if (resolveCircle(ball, p.x, p.y, m.r, PIN_RESTITUTION)) {
      events.push('mover')
    }
  }
  if (world.bumper) {
    if (
      resolveCircle(
        ball,
        world.bumper.x,
        world.bumper.y,
        world.bumper.r,
        BUMPER_RESTITUTION,
      )
    ) {
      events.push('bumper')
    }
  }
  const portals = world.portals ?? []
  for (let i = 0; i < portals.length; i++) {
    const pair = portals[i]!
    for (const [from, to] of [
      [pair.a, pair.b],
      [pair.b, pair.a],
    ] as const) {
      if (Math.hypot(ball.x - from.x, ball.y - from.y) < from.r - 2) {
        const s = speed(ball) || 1
        const off = to.r + ball.r + 2
        ball.x = to.x + (ball.vx / s) * off
        ball.y = to.y + (ball.vy / s) * off
        events.push('portal')
        portalIndex = i
        break
      }
    }
    if (portalIndex === i) break
  }
  const boosters = world.boosters ?? []
  if (!world.inBoost) world.inBoost = boosters.map(() => false)
  for (let i = 0; i < boosters.length; i++) {
    const b = boosters[i]!
    const inside = Math.hypot(ball.x - b.x, ball.y - b.y) < b.r
    if (inside && !world.inBoost[i]) {
      ball.vx += Math.cos(b.angle) * BOOST_KICK
      ball.vy += Math.sin(b.angle) * BOOST_KICK
      events.push('boost')
    }
    world.inBoost[i] = inside
  }
  const gems = world.gems ?? []
  if (gems.length) {
    if (!world.gemHit) world.gemHit = gems.map(() => false)
    for (let i = 0; i < gems.length; i++) {
      if (world.gemHit[i]) continue
      const g = gems[i]!
      if (Math.hypot(ball.x - g.x, ball.y - g.y) < g.r + ball.r) {
        world.gemHit[i] = true
        events.push('gem')
        gemIndex = i
      }
    }
  }

  // Keep the ball inside the rails if a multi-hit nudged it out.
  const box = innerRect()
  if (ball.x < box.l + ball.r) {
    ball.x = box.l + ball.r
    if (ball.vx < 0) ball.vx *= -phys.railRestitution
  }
  if (ball.x > box.r - ball.r) {
    ball.x = box.r - ball.r
    if (ball.vx > 0) ball.vx *= -phys.railRestitution
  }
  if (ball.y < box.t + ball.r) {
    ball.y = box.t + ball.r
    if (ball.vy < 0) ball.vy *= -phys.railRestitution
  }
  if (ball.y > box.b - ball.r) {
    ball.y = box.b - ball.r
    if (ball.vy > 0) ball.vy *= -phys.railRestitution
  }

  if (inPocket(ball, world.pocket)) events.push('pocket')
  else if (isStopped(ball)) {
    ball.vx = 0
    ball.vy = 0
    events.push('stop')
  }
  return {events, gem: gemIndex, portal: portalIndex}
}

export function stepWorld(world: World, dt: number): StepEvent[] {
  return stepWorldInfo(world, dt).events
}

export type ShotSim = {
  pocketed: boolean
  closest: number
  path: {x: number; y: number}[]
  /** Simulation steps until the pocket (or the stop). */
  steps: number
  gems: number[]
}

export function simulateShot(
  world: World,
  maxTime = SIM_MAX_TIME,
  dt = SIM_DT,
): ShotSim {
  const path: {x: number; y: number}[] = [{x: world.ball.x, y: world.ball.y}]
  let closest = Math.hypot(
    world.ball.x - world.pocket.x,
    world.ball.y - world.pocket.y,
  )
  const gems: number[] = []
  let t = 0
  let acc = 0
  let steps = 0
  while (t < maxTime) {
    const info = stepWorldInfo(world, dt)
    steps++
    if (info.gem >= 0) gems.push(info.gem)
    t += dt
    acc += dt
    const d = Math.hypot(
      world.ball.x - world.pocket.x,
      world.ball.y - world.pocket.y,
    )
    if (d < closest) closest = d
    if (acc >= 1 / 40 || info.events.includes('portal')) {
      path.push({x: world.ball.x, y: world.ball.y})
      acc = 0
    }
    if (info.events.includes('pocket')) {
      path.push({x: world.ball.x, y: world.ball.y})
      return {pocketed: true, closest, path, steps, gems}
    }
    if (info.events.includes('stop')) break
  }
  return {pocketed: false, closest, path, steps, gems}
}

export function launchBall(
  ball: Ball,
  cue: {x: number; y: number},
  launchSpeed = LAUNCH_SPEED,
): void {
  ball.x = cue.x
  ball.y = cue.y
  ball.vx = 0
  ball.vy = -launchSpeed
}

export function resetBall(ball: Ball, cue: {x: number; y: number}): void {
  ball.x = cue.x
  ball.y = cue.y
  ball.vx = 0
  ball.vy = 0
}

export function circlesOverlap(
  a: Circle,
  b: {x: number; y: number; r: number},
  pad = 0,
): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r + pad
}

export type Obstacles = {
  pins: Circle[]
  walls: Segment[]
  pops?: Circle[]
  movers?: Mover[]
  portals?: PortalPair[]
  boosters?: Booster[]
}

export function bumperLegal(
  bumper: Circle,
  cue: {x: number; y: number},
  pocket: Circle,
  pins: Circle[],
  walls: Segment[],
  extra?: Omit<Obstacles, 'pins' | 'walls'>,
): boolean {
  const box = innerRect()
  if (
    bumper.x - bumper.r < box.l + 2 ||
    bumper.x + bumper.r > box.r - 2 ||
    bumper.y - bumper.r < box.t + 2 ||
    bumper.y + bumper.r > box.b - 2
  ) {
    return false
  }
  if (circlesOverlap(bumper, {x: cue.x, y: cue.y, r: BALL_R}, 6)) return false
  if (circlesOverlap(bumper, pocket, 4)) return false
  for (const pin of pins) {
    if (circlesOverlap(bumper, pin, 2)) return false
  }
  for (const pop of extra?.pops ?? []) {
    if (circlesOverlap(bumper, pop, 2)) return false
  }
  for (const pair of extra?.portals ?? []) {
    if (circlesOverlap(bumper, pair.a, 4)) return false
    if (circlesOverlap(bumper, pair.b, 4)) return false
  }
  for (const b of extra?.boosters ?? []) {
    if (circlesOverlap(bumper, b, 2)) return false
  }
  for (const m of extra?.movers ?? []) {
    // Keep the whole track clear.
    const track: Segment = {
      x1: m.x - m.dx,
      y1: m.y - m.dy,
      x2: m.x + m.dx,
      y2: m.y + m.dy,
    }
    if (segDist(bumper, track) < bumper.r + m.r + 2) return false
  }
  for (const wall of walls) {
    if (segDist(bumper, wall) < bumper.r + 3) return false
  }
  return true
}

function segDist(p: {x: number; y: number}, seg: Segment): number {
  const sx = seg.x2 - seg.x1
  const sy = seg.y2 - seg.y1
  const len2 = sx * sx + sy * sy
  if (len2 === 0) return Math.hypot(p.x - seg.x1, p.y - seg.y1)
  let t = ((p.x - seg.x1) * sx + (p.y - seg.y1) * sy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (seg.x1 + t * sx), p.y - (seg.y1 + t * sy))
}
