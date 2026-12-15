import {mkdir, readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname, join} from 'node:path'
import {chromium} from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs'

const root = new URL('../public/', import.meta.url).pathname
const shots = new URL('../shots/', import.meta.url).pathname
await mkdir(shots, {recursive: true})
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json',
}
const topShots = {}
const heat = {}
const server = createServer(async (req, rsp) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  const file =
    url.pathname === '/' ? '/splash.html' : decodeURIComponent(url.pathname)
  if (file.includes('..')) return rsp.writeHead(400).end()
  if (file.startsWith('/api/')) {
    // Local stand-in for the Devvit server: same response shape, remembers the posted bumper.
    let body = ''
    for await (const chunk of req) body += chunk
    const dateKey =
      url.searchParams.get('date') ||
      (body ? JSON.parse(body).dateKey : '2026-12-15')
    if (body) {
      const posted = JSON.parse(body)
      if (posted.bumper) {
        // pretend a crowd also cleared it nearby
        const hx = Math.floor(posted.bumper.x / 26)
        const hy = Math.floor(posted.bumper.y / 26)
        heat[dateKey] = [
          [hx, hy, 9],
          [hx + 1, hy, 4],
          [hx, hy + 1, 3],
          [hx - 1, hy - 1, 2],
          [hx + 3, hy - 4, 5],
          [hx + 4, hy - 4, 2],
          [2, 12, 1],
        ]
      }
      if (posted.bumper)
        topShots[dateKey] = {
          username: 'banksy_shot',
          shots: 1,
          ...posted.bumper,
        }
    }
    rsp.writeHead(200, {'Content-Type': 'application/json'})
    return rsp.end(
      JSON.stringify({
        dateKey,
        username: 'CTDaRk_Wolf',
        leaderboard: [
          {username: 'banksy_shot', shots: 1},
          {username: 'CTDaRk_Wolf', shots: 2},
          {username: 'felt_tip', shots: 2},
          {username: 'pocket_rocket', shots: 3},
        ],
        me: {streak: 4, shots: 2, rank: 2},
        topShot: topShots[dateKey],
        heat: heat[dateKey] ? {cell: 26, counts: heat[dateKey]} : undefined,
        accepted: true,
      }),
    )
  }
  try {
    const body = await readFile(join(root, file))
    rsp.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
    })
    rsp.end(body)
  } catch {
    rsp.writeHead(404).end('not found')
  }
})
const PORT = Number(process.env.PORT || 4181)
await new Promise(r => server.listen(PORT, '127.0.0.1', r))
const origin = `http://127.0.0.1:${PORT}`
const MOCK = process.env.MOCK_API === '1'

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const errors = []
function watch(page, tag) {
  page.on('pageerror', err => errors.push(`${tag}: ${String(err)}`))
  page.on('console', msg => {
    const t = msg.text()
    if (
      msg.type() === 'error' &&
      !/favicon|\.map/.test(t) &&
      !(
        !MOCK &&
        /HTTP status 404|404 \(Not Found\)|Failed to load resource/.test(t)
      )
    )
      errors.push(`${tag}: ${t}`)
  })
}
const results = []
async function run(viewport, tag) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    hasTouch: viewport.width < 500,
  })
  const page = await ctx.newPage()
  watch(page, tag)
  // Splash
  await page.goto(`${origin}/splash.html`, {waitUntil: 'networkidle'})
  await page.waitForTimeout(700)
  await page.screenshot({path: `${shots + tag}-0-splash.png`})
  // Title screen
  await page.goto(`${origin}/game.html`, {waitUntil: 'networkidle'})
  await page.waitForFunction(() => window.__carom)
  await page.waitForTimeout(1800)
  await page.screenshot({path: `${shots + tag}-1-title.png`})
  // Tutorial via PLAY
  await page.evaluate(() => window.__carom.start())
  await page.waitForTimeout(900)
  let s = await page.evaluate(() => window.__carom.getState())
  if (!s.tutorial)
    throw new Error(`${tag} expected tutorial first, got ${JSON.stringify(s)}`)
  await page.screenshot({path: `${shots + tag}-2-tutorial-coach.png`})
  await page.evaluate(() => window.__carom.useWitness())
  await page.waitForTimeout(300)
  await page.screenshot({path: `${shots + tag}-3-tutorial-snapped.png`})
  await page.evaluate(() => window.__carom.launch())
  await page.evaluate(() => window.__carom.waitUntilSettled())
  s = await page.evaluate(() => window.__carom.getState())
  if (s.mode !== 'result' || !s.pocketed)
    throw new Error(`${tag} tutorial not pocketed ${JSON.stringify(s)}`)
  await page.waitForTimeout(2600)
  await page.screenshot({path: `${shots + tag}-4-tutorial-result.png`})
  results.push(`${tag} tutorial: ${s.stars} stars, ${s.score} pts`)

  // Several daily tables: miss once, then solve with the witness
  const days = (
    process.env.DAYS || '2026-12-15,2026-12-16,2026-12-17,2026-12-18,2026-12-19'
  ).split(',')
  for (const day of days) {
    await page.goto(`${origin}/game.html?date=${day}`, {
      waitUntil: 'networkidle',
    })
    await page.waitForFunction(() => window.__carom)
    await page.waitForTimeout(500)
    if (day === days[0])
      await page.screenshot({path: `${shots + tag}-5-intro-${day}.png`})
    await page.mouse.click(viewport.width / 2, viewport.height / 2)
    await page.waitForTimeout(400)
    if (day === days[0] || day === '2026-12-16')
      await page.screenshot({path: `${shots + tag}-6-table-${day}.png`})
    // a deliberate miss: bumper far off to one side
    const _w = await page.evaluate(() => window.__carom.getState().witness)
    let placed = false
    for (const [x, y] of [
      [70, 520],
      [320, 520],
      [70, 300],
      [320, 300],
    ]) {
      placed = await page.evaluate(
        ([x, y]) => window.__carom.placeBumper(x, y),
        [x, y],
      )
      if (placed) break
    }
    await page.evaluate(() => window.__carom.launch())
    if (day === '2026-12-16' || day === '2026-12-19') {
      await page.waitForTimeout(450)
      await page.screenshot({path: `${shots + tag}-7-midshot-${day}.png`})
    }
    await page.evaluate(() => window.__carom.waitUntilSettled())
    s = await page.evaluate(() => window.__carom.getState())
    const missed = s.mode !== 'result'
    if (missed) {
      if (day === days[0])
        await page.screenshot({path: `${shots + tag}-8-after-miss.png`})
      await page.evaluate(() => window.__carom.useWitness())
      await page.waitForTimeout(150)
      await page.evaluate(() => window.__carom.launch())
      // grab the slow-mo moment
      if (day === days[1]) {
        for (let i = 0; i < 40; i++) {
          await page.waitForTimeout(100)
          const m = await page.evaluate(() => window.__carom.getState().mode)
          if (m !== 'rolling') break
        }
        await page.screenshot({
          path: `${shots + tag}-9-pocket-moment-${day}.png`,
        })
      }
      await page.evaluate(() => window.__carom.waitUntilSettled())
      s = await page.evaluate(() => window.__carom.getState())
    }
    if (s.mode !== 'result' || !s.pocketed)
      throw new Error(
        tag +
          ' ' +
          day +
          ' not pocketed: ' +
          JSON.stringify({...s, ball: undefined}),
      )
    await page.waitForTimeout(2600)
    if (day === days[0] || day === days[2])
      await page.screenshot({path: `${shots + tag}-10-result-${day}.png`})
    results.push(
      tag +
        ' ' +
        day +
        ' ' +
        s.theme +
        '/' +
        s.modifier +
        ': ' +
        s.shots +
        ' shots (par ' +
        s.par +
        '), ' +
        s.stars +
        ' stars, gems ' +
        s.gems +
        '/' +
        s.gemTotal +
        ', ' +
        s.score +
        ' pts',
    )
    if (day === days[0]) results.push(`share text:\n${s.share}`)
    if (day === days[0]) {
      // Replay the #1 player's shot (the mock server echoes the posted bumper back as topShot).
      await page.evaluate(() => window.__carom.waitUntilSettled())
      const btn = (await page.evaluate(() => window.__carom.buttons())).find(
        b => b.id === 'replay',
      )
      if (!btn) throw new Error(`${tag} no replay button`)
      await page.mouse.click(btn.x, btn.y)
      await page.waitForTimeout(700)
      await page.screenshot({path: `${shots}${tag}-12-replay.png`})
      await page.waitForFunction(
        () => window.__carom.getState().mode === 'result',
        null,
        {timeout: 15000},
      )
      results.push(`${tag} replay of the top shot ok`)
      await page.waitForTimeout(400)
      const heatBtn = (
        await page.evaluate(() => window.__carom.buttons())
      ).find(b => b.id === 'heat')
      if (!heatBtn) throw new Error(`${tag} no heat button`)
      await page.mouse.click(heatBtn.x, heatBtn.y)
      await page.waitForTimeout(600)
      await page.screenshot({path: `${shots}${tag}-13-heatmap.png`})
      const back = (await page.evaluate(() => window.__carom.buttons())).find(
        b => b.id === 'heatback',
      )
      if (!back) throw new Error(`${tag} no heat back button`)
      await page.mouse.click(back.x, back.y)
      results.push(`${tag} heatmap ok`)
    }
  }
  await page.evaluate(() => window.__carom.openCase())
  await page.waitForTimeout(900)
  await page.screenshot({path: `${shots + tag}-11-cue-case.png`})
  await ctx.close()
}

await run({width: 390, height: 760}, 'mobile')
await run({width: 1280, height: 800}, 'desktop')
await browser.close()
server.close()
console.log(results.join('\n'))
if (errors.length) {
  console.error('ERRORS', errors)
  process.exit(1)
}
console.log('e2e v2 ok, no console errors')
