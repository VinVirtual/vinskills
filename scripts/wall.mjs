#!/usr/bin/env node
// Draw docs/wall.jpg, the picture at the top of the README: one real result from every skill that has one.
// Pictures come from each skill's own repository at its pinned commit, so run this after --pin.
//   PLAYWRIGHT=/path/to/playwright-core/index.mjs node scripts/wall.mjs
import path from 'node:path'
import fs from 'node:fs'
import { ROOT, loadCatalog, shotUrl } from './build-marketplace.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core')
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const cat = loadCatalog()
const shots = cat.skills.filter((s) => s.shot)
const COLS = 6
const cols = Array.from({ length: COLS }, () => [])
// Spread each bundle over the columns, so neighbours look different.
shots.forEach((s, i) => cols[(i * 5 + Math.floor(i / COLS)) % COLS].push(s))
const tile = (s) => `<figure><img src="${esc(shotUrl(s))}"><figcaption>${esc(s.name)}</figcaption></figure>`
const html = `<!doctype html><style>
*{margin:0;box-sizing:border-box}body{width:1600px;height:760px;overflow:hidden;background:#0a0f22;font-family:'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif;color:#edf0fa}
.wall{position:absolute;left:470px;top:-190px;display:flex;gap:16px;transform:rotate(-7deg);transform-origin:0 0}
.col{width:222px;display:flex;flex-direction:column;gap:16px}.col:nth-child(odd){margin-top:-90px}
figure{position:relative;border-radius:10px;overflow:hidden;background:#121934;outline:1px solid #2b3563}
img{display:block;width:100%;height:172px;object-fit:cover;object-position:center top}
figcaption{padding:7px 10px 8px;font:600 13px 'JetBrains Mono',Menlo,Consolas,monospace;color:#c4cce4}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,#0a0f22 27%,#0a0f22e0 36%,#0a0f2200 58%)}
.text{position:absolute;left:64px;top:0;height:100%;width:560px;display:flex;flex-direction:column;justify-content:center}
h1{font-size:104px;line-height:.95;letter-spacing:-.05em}p{margin-top:26px;font-size:29px;line-height:1.35;color:#c4cce4;max-width:15.5em}
b{color:#ffb04a;font-weight:700}</style>
<div class="wall">${cols.map((c) => `<div class="col">${[...c, ...c, ...c].slice(0, 6).map(tile).join('')}</div>`).join('')}</div>
<div class="shade"></div><div class="text"><h1>VinSkills</h1><p><b>${cat.skills.length} skills</b> for Claude Code. Every picture here was made with one of them.</p></div>`
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 760 } })
await page.setContent(html, { waitUntil: 'networkidle' })
const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src))
if (broken.length) { console.error('pictures that did not load:\n  ' + broken.join('\n  ')); await browser.close(); process.exit(1) }
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true })
await page.screenshot({ path: path.join(ROOT, 'docs/wall.jpg'), type: 'jpeg', quality: 84 })
await browser.close()
console.log(`wrote docs/wall.jpg from ${shots.length} pictures`)
