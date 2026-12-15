import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname, join} from 'node:path'
import {chromium} from '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright/index.mjs'

const root = new URL('../public/', import.meta.url).pathname
const out = new URL('../shots/viewports/', import.meta.url).pathname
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
await new Promise(r => server.listen(4197, '127.0.0.1', r))
const {mkdir} = await import('node:fs/promises')
await mkdir(out, {recursive: true})
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
})
for (const [w, h] of [
  [360, 320],
  [512, 320],
  [700, 512],
]) {
  const page = await browser.newPage({viewport: {width: w, height: h}})
  await page.goto('http://127.0.0.1:4197/splash.html')
  await page.waitForTimeout(500)
  await page.screenshot({path: `${out}splash-${w}x${h}.png`})
  await page.close()
}
for (const [w, h] of [
  [360, 640],
  [412, 915],
  [900, 700],
]) {
  const page = await browser.newPage({viewport: {width: w, height: h}})
  await page.goto('http://127.0.0.1:4197/game.html?date=2026-12-20')
  await page.waitForTimeout(3200)
  await page.screenshot({path: `${out}game-${w}x${h}.png`})
  await page.close()
}
{
  const page = await browser.newPage({viewport: {width: 390, height: 760}})
  await page.goto('http://127.0.0.1:4197/game.html')
  await page.waitForTimeout(2500)
  await page.screenshot({path: `${out}title-390x760.png`})
  await page.close()
}
await browser.close()
server.close()
console.log('ok')
