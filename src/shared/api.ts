/** Generic error detail for all responses. */
export type ErrorRsp = {error: string; status: number}

export type LeaderRow = {username: string; shots: number}

/** A pocketing bumper spot. The physics is deterministic, so this replays the whole shot. */
export type ShotSpot = {x: number; y: number}

export type TopShot = ShotSpot & {username: string; shots: number}

/** Where everyone's first winning bumper sat: [column, row, count] on a grid of `cell` px. */
export type Heat = {cell: number; counts: [number, number, number][]}

export type DailyRsp = {
  dateKey: string
  username?: string
  leaderboard: LeaderRow[]
  /** v2: the #1 player's pocketing bumper, for the replay button. */
  topShot?: TopShot
  /** v2: only sent to players who have already cleared the table, to avoid spoilers. */
  heat?: Heat
  me?: {shots?: number; rank?: number; streak: number}
}

export type PostScoreReq = {
  dateKey: string
  shots: number
  pocketed: boolean
  closest?: number
  /** v2: stars earned (0-3) and points. Optional and informational. */
  stars?: number
  score?: number
  /** v2: where the bumper sat on the pocketing shot. */
  bumper?: ShotSpot
}

export type PostScoreRsp = DailyRsp & {accepted: boolean}

export type Endpoint = (typeof Endpoint)[keyof typeof Endpoint]
export const Endpoint = {
  GetDaily: 'api/daily',
  PostScore: 'api/score',
  OnAppInstall: 'internal/on/app/install',
  OnMenuNewPost: 'internal/on/menu/new-post',
  OnDailyPost: 'internal/scheduler/daily-post',
} as const

export const EndpointMethod = {
  [Endpoint.GetDaily]: 'GET',
  [Endpoint.PostScore]: 'POST',
  [Endpoint.OnAppInstall]: 'POST',
  [Endpoint.OnMenuNewPost]: 'POST',
  [Endpoint.OnDailyPost]: 'POST',
} as const satisfies {[endpoint: string]: 'GET' | 'POST'}
