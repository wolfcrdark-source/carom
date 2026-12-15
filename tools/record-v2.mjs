import {execFileSync} from 'node:child_process'
import {mkdir, readdir, readFile, rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname, join} from 'node:path'
import {chromium} from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs'

const root = new URL('../public/', import.meta.url).pathname
const rawDir = new URL('../shots/video-raw/', import.meta.url).pathname
const outMp4 = new URL('../shots/carom-v2-gameplay.mp4', import.meta.url)
  .pathname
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
    rsp.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
    })
    rsp.end(await readFile(join(root, file)))
  } catch {
    rsp.writeHead(404).end('not found')
  }
})
await new Promise(r => server.listen(4191, '127.0.0.1', r))
const origin = 'http://127.0.0.1:4191'
await rm(rawDir, {recursive: true, force: true})
await mkdir(rawDir, {recursive: true})
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const size = {width: 390, height: 760}
const context = await browser.newContext({viewport: size})
const page = await context.newPage()
// Record with a CDP screencast (frames + timestamps), then stitch with ffmpeg.
const cdp = await context.newCDPSession(page)
const frames = []
cdp.on('Page.screencastFrame', async f => {
  frames.push({t: f.metadata.timestamp, data: f.data})
  try {
    await cdp.send('Page.screencastFrameAck', {sessionId: f.sessionId})
  } catch {}
})
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 85,
  maxWidth: 780,
  maxHeight: 1520,
  everyNthFrame: 1,
})
const wait = ms => page.waitForTimeout(ms)
const TY = 60
async function dragBumper(to, steps = 30) {
  const s = await page.evaluate(() => window.__carom.getState())
  await page.mouse.move(s.bumper.x, s.bumper.y + TY)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y + TY, {steps})
  await page.mouse.up()
}
async function clickBtn(id) {
  await page.waitForFunction(
    id => window.__carom.buttons().some(b => b.id === id),
    id,
  )
  const b = (await page.evaluate(() => window.__carom.buttons())).find(
    b => b.id === id,
  )
  await page.mouse.move(b.x, b.y, {steps: 8})
  await page.mouse.click(b.x, b.y)
}
async function settle() {
  await page.evaluate(() => window.__carom.waitUntilSettled())
}

await page.goto(origin + '/splash.html', {waitUntil: 'networkidle'})
await wait(2200)
await page.click('#start-btn')
await page.waitForFunction(() => window.__carom)
await wait(3500)
// PLAY button on the title screen
await clickBtn('play')
await wait(2600)
let s = await page.evaluate(() => window.__carom.getState())
await dragBumper(s.witness, 40)
await wait(1300)
await clickBtn('launch')
await settle()
await wait(4200)
// Play today's table
await clickBtn('again')
await page.waitForFunction(() => window.__carom.getState().tutorial === false)
await wait(2400)
await page.mouse.click(195, 400)
await wait(800)
s = await page.evaluate(() => window.__carom.getState())
// a near miss first
await dragBumper({x: s.witness.x + 34, y: s.witness.y + 10}, 25)
await wait(900)
await clickBtn('launch')
await settle()
await wait(1200)
await dragBumper(s.witness, 25)
await wait(1000)
await clickBtn('launch')
await settle()
await wait(5200)
// Carnival day: portals, pops and boost pads
await page.goto(origin + '/game.html?date=2026-12-19', {
  waitUntil: 'networkidle',
})
await page.waitForFunction(() => window.__carom)
await wait(2400)
await page.mouse.click(195, 400)
await wait(1500)
s = await page.evaluate(() => window.__carom.getState())
await dragBumper(s.witness, 30)
await wait(900)
await clickBtn('launch')
await settle()
await wait(4500)
// Cue case
await clickBtn('case')
await wait(2500)
await cdp.send('Page.stopScreencast')
await context.close()
await browser.close()
server.close()
void readdir
const {writeFile} = await import('node:fs/promises')
let list = ''
for (let i = 0; i < frames.length; i++) {
  const name = join(rawDir, `f${String(i).padStart(5, '0')}.jpg`)
  await writeFile(name, Buffer.from(frames[i].data, 'base64'))
  const next = frames[i + 1]
  const dur = next ? Math.max(0.001, next.t - frames[i].t) : 0.5
  list += `file '${name}'\nduration ${dur.toFixed(4)}\n`
}
list += `file '${join(rawDir, `f${String(frames.length - 1).padStart(5, '0')}.jpg`)}'\n`
await writeFile(join(rawDir, 'list.txt'), list)
execFileSync('ffmpeg', [
  '-y',
  '-loglevel',
  'error',
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  join(rawDir, 'list.txt'),
  '-vf',
  'fps=30,scale=780:-2',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '21',
  '-movflags',
  '+faststart',
  outMp4,
])
console.log('frames', frames.length)
console.log('video', outMp4)
