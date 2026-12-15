import {redis} from '@devvit/web/server'
import type {DailyRsp, Heat, LeaderRow, ShotSpot} from '../shared/api.ts'
import {nextUtcDateKey} from '../shared/daily.ts'

type UserState = {streak: number; lastCompleted: string | null}

function boardKey(dateKey: string): string {
  return `lb:${dateKey}`
}

function userKey(username: string): string {
  return `user:${username}`
}

function shotKey(dateKey: string, username: string): string {
  return `shot:${dateKey}:${username}`
}

export const HEAT_CELL = 26

function heatKey(dateKey: string): string {
  return `heat:${dateKey}`
}

function validSpot(spot: ShotSpot | undefined): spot is ShotSpot {
  return (
    !!spot &&
    Number.isFinite(spot.x) &&
    Number.isFinite(spot.y) &&
    spot.x >= 0 &&
    spot.x <= 390 &&
    spot.y >= 0 &&
    spot.y <= 640
  )
}

export function postKey(dateKey: string): string {
  return `daily-post:${dateKey}`
}

async function readUser(username: string): Promise<UserState> {
  const raw = await redis.get(userKey(username))
  if (!raw) return {streak: 0, lastCompleted: null}
  try {
    return {
      streak: 0,
      lastCompleted: null,
      ...(JSON.parse(raw) as Partial<UserState>),
    }
  } catch {
    return {streak: 0, lastCompleted: null}
  }
}

async function writeUser(username: string, state: UserState): Promise<void> {
  await redis.set(userKey(username), JSON.stringify(state))
}

function nextStreak(state: UserState, dateKey: string): UserState {
  if (state.lastCompleted === dateKey) return state
  if (!state.lastCompleted) return {streak: 1, lastCompleted: dateKey}
  return {
    streak:
      nextUtcDateKey(state.lastCompleted, 1) === dateKey ? state.streak + 1 : 1,
    lastCompleted: dateKey,
  }
}

export async function dbGetDaily(
  dateKey: string,
  username?: string,
): Promise<DailyRsp> {
  const rows = await redis.zRange(boardKey(dateKey), 0, 9, {by: 'rank'})
  const leaderboard: LeaderRow[] = rows.map(row => ({
    username: row.member,
    shots: row.score,
  }))
  const rsp: DailyRsp = {dateKey, leaderboard}
  const top = leaderboard[0]
  if (top) {
    const raw = await redis.get(shotKey(dateKey, top.username))
    if (raw) {
      try {
        const spot = JSON.parse(raw) as ShotSpot
        if (validSpot(spot)) {
          rsp.topShot = {
            username: top.username,
            shots: top.shots,
            x: spot.x,
            y: spot.y,
          }
        }
      } catch {
        // ignore a bad record
      }
    }
  }
  if (!username) return rsp
  rsp.username = username
  const user = await readUser(username)
  const shots = await redis.zScore(boardKey(dateKey), username)
  const rank = await redis.zRank(boardKey(dateKey), username)
  rsp.me = {
    streak: user.streak,
    shots: shots,
    rank: rank === undefined ? undefined : rank + 1,
  }
  if (shots !== undefined) {
    const raw = await redis.hGetAll(heatKey(dateKey))
    const counts: Heat['counts'] = []
    for (const [field, n] of Object.entries(raw ?? {})) {
      const [gx, gy] = field.split(',').map(Number)
      if (Number.isFinite(gx) && Number.isFinite(gy) && Number(n) > 0) {
        counts.push([gx ?? 0, gy ?? 0, Number(n)])
      }
    }
    if (counts.length) rsp.heat = {cell: HEAT_CELL, counts}
  }
  return rsp
}

export async function dbSubmitScore(
  dateKey: string,
  username: string,
  shots: number,
  pocketed: boolean,
  bumper?: ShotSpot,
): Promise<DailyRsp & {accepted: boolean}> {
  if (
    !pocketed ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
    shots < 1 ||
    shots > 99
  ) {
    return {...(await dbGetDaily(dateKey, username)), accepted: false}
  }
  const prev = await redis.zScore(boardKey(dateKey), username)
  let accepted = false
  if (prev === undefined || shots < prev) {
    await redis.zAdd(boardKey(dateKey), {member: username, score: shots})
    accepted = true
    if (validSpot(bumper) && prev === undefined) {
      await redis.hIncrBy(
        heatKey(dateKey),
        `${Math.floor(bumper.x / HEAT_CELL)},${Math.floor(bumper.y / HEAT_CELL)}`,
        1,
      )
    }
    if (validSpot(bumper)) {
      await redis.set(
        shotKey(dateKey, username),
        JSON.stringify({x: bumper.x, y: bumper.y}),
      )
    }
  }
  const user = await readUser(username)
  const updated = nextStreak(user, dateKey)
  if (
    updated.lastCompleted !== user.lastCompleted ||
    updated.streak !== user.streak
  ) {
    await writeUser(username, updated)
  }
  return {
    ...(await dbGetDaily(dateKey, username)),
    accepted: accepted || prev !== undefined,
  }
}

export async function dbGetDailyPost(
  dateKey: string,
): Promise<{id: string; url: string} | undefined> {
  const raw = await redis.get(postKey(dateKey))
  if (!raw) return
  try {
    return JSON.parse(raw) as {id: string; url: string}
  } catch {
    return
  }
}

export async function dbSetDailyPost(
  dateKey: string,
  post: {id: string; url: string},
): Promise<void> {
  await redis.set(postKey(dateKey), JSON.stringify(post))
}
