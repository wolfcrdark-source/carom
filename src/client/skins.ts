export type Skin = {
  id: string
  name: string
  ball: string
  rim: string
  trail: string
  spark: string
  need: string
  test: (s: SkinStats) => boolean
}

export type SkinStats = {
  stars: number
  bestStreak: number
  threeStars: number
  aces: number
  tables: number
}

export const SKINS: Skin[] = [
  {
    id: 'ivory',
    name: 'Ivory',
    ball: '#f6f0e2',
    rim: '#c9a15a',
    trail: '#f3d989',
    spark: '#ffe7a8',
    need: 'Starter ball',
    test: () => true,
  },
  {
    id: 'ember',
    name: 'Ember',
    ball: '#ff8a3d',
    rim: '#ffd27a',
    trail: '#ff5a1f',
    spark: '#ffb347',
    need: 'Earn 3 stars total',
    test: s => s.stars >= 3,
  },
  {
    id: 'mint',
    name: 'Mint Julep',
    ball: '#8ff0c8',
    rim: '#e8fff4',
    trail: '#3ee0a6',
    spark: '#b8ffe2',
    need: 'Clear 3 tables',
    test: s => s.tables >= 3,
  },
  {
    id: 'neon',
    name: 'Neon',
    ball: '#ff4fd8',
    rim: '#ffffff',
    trail: '#29e3ff',
    spark: '#ff9cf0',
    need: 'Get 3 stars on one table',
    test: s => s.threeStars >= 1,
  },
  {
    id: 'comet',
    name: 'Comet',
    ball: '#bfe3ff',
    rim: '#ffffff',
    trail: '#6fb8ff',
    spark: '#e6f4ff',
    need: 'Ace a table (1 shot)',
    test: s => s.aces >= 1,
  },
  {
    id: 'nebula',
    name: 'Nebula',
    ball: '#8a6cff',
    rim: '#d7c8ff',
    trail: '#b14dff',
    spark: '#9fd0ff',
    need: 'Earn 12 stars total',
    test: s => s.stars >= 12,
  },
  {
    id: 'gold',
    name: 'Solid Gold',
    ball: '#ffd54a',
    rim: '#fff4c2',
    trail: '#ffc400',
    spark: '#fff1a8',
    need: 'Reach a 5-day streak',
    test: s => s.bestStreak >= 5,
  },
  {
    id: 'void',
    name: 'Void',
    ball: '#111018',
    rim: '#f6f0e2',
    trail: 'rainbow',
    spark: '#ffffff',
    need: 'Earn 30 stars total',
    test: s => s.stars >= 30,
  },
]

export function skinById(id: string): Skin {
  return SKINS.find(s => s.id === id) ?? SKINS[0]!
}
