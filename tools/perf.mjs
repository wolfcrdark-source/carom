import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname, join} from 'node:path'
import {chromium} from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs'

const root = new URL('../public/', import.meta.url).pathname
const types = {'.html': 'text/html', '.js': 'text/javascript'}
const server = createServer(async (req, rsp) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')
  let body
  try {
    body = await readFile(join(root, url.pathname))
  } catch {
    rsp.writeHead(404).end()
    return
  }
  rsp.writeHead(200, {
    'Content-Type': types[extname(url.pathname)] || 'text/plain',
  })
  rsp.end(body)
})
await new Promise(r => server.listen(4195, '127.0.0.1', r))
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
})
const ctx = await browser.newContext({
  viewport: {width: 390, height: 760},
  deviceScaleFactor: 2,
})
const page = await ctx.newPage()
const cdp = await ctx.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', {
  rate: Number(process.env.RATE || 4),
})
for (const date of ['2026-12-19', '2026-12-15']) {
  await page.goto(`http://127.0.0.1:4195/game.html?date=${date}`)
  await page.waitForFunction(() => window.__carom)
  await page.evaluate(() => {
    window.__carom.useWitness()
    window.__carom.launch()
  })
  const fps = await page.evaluate(
    () =>
      new Promise(resolve => {
        const times = []
        let last = performance.now()
        const f = now => {
          times.push(now - last)
          last = now
          if (times.length < 180) requestAnimationFrame(f)
          else {
            times.sort((a, b) => a - b)
            resolve({median: times[90], p95: times[171]})
          }
        }
        requestAnimationFrame(f)
      }),
  )
  console.log(date, `${process.env.RATE || 4}x CPU throttle frame ms`, fps)
}
await browser.close()
server.close()
