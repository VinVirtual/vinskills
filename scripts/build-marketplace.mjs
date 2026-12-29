#!/usr/bin/env node
// Generate .claude-plugin/marketplace.json, the bundle plugin manifests and the README skill
// table from catalog.json. Run after editing catalog.json. Every skill lives in its own public
// repository; this repository only lists them, pinned to a commit, and groups them in bundles.
//   node scripts/build-marketplace.mjs           write files
//   node scripts/build-marketplace.mjs --check   exit 1 if any generated file is out of date
//   node scripts/build-marketplace.mjs --pin     move every sha to the repo's current main (needs gh)
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const MARKETPLACE_NAME = 'vinskills'
const AUTHOR = { name: 'Lashvin Manimaran', url: 'https://github.com/VinVirtual' }
const VERSION = '2.1.0'

export function loadCatalog (root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'))
}

export function validateCatalog (cat) {
  const errors = []
  const names = new Set()
  for (const s of cat.skills || []) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(s.name)) errors.push(`bad name ${s.name}`)
    if (names.has(s.name)) errors.push(`duplicate ${s.name}`)
    names.add(s.name)
    if (!cat.themes[s.theme]) errors.push(`${s.name}: unknown theme ${s.theme}`)
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(s.repo)) errors.push(`${s.name}: repo must be owner/name`)
    if (!/^[0-9a-f]{40}$/.test(s.sha || '')) errors.push(`${s.name}: sha must be a full 40-character commit`)
    if (!s.description || s.description.length > 300) errors.push(`${s.name}: description missing or too long`)
    if (!s.goal || s.goal.length > 60) errors.push(`${s.name}: goal missing or longer than 60 characters`)
    if (!Array.isArray(s.keywords) || s.keywords.length < 4 || s.keywords.some(k => !/^[a-z0-9][a-z0-9.-]*$/.test(k))) errors.push(`${s.name}: at least four lower-case keywords`)
    if (s.shot !== undefined && !/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]*\.(png|jpe?g|gif|webp)$/.test(s.shot)) errors.push(`${s.name}: shot must be a picture inside the skill's repository`)
  }
  for (const [t, v] of Object.entries(cat.themes)) if (!v.heading) errors.push(`theme ${t}: heading missing`)
  for (const t of Object.keys(cat.themes)) if (names.has(t)) errors.push(`theme ${t} clashes with a skill name`)
  for (const t of Object.keys(cat.themes)) if (!(cat.skills || []).some(s => s.theme === t)) errors.push(`theme ${t} has no skills`)
  for (const [k, p] of Object.entries(cat.picks || {})) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(k) || names.has(k) || cat.themes[k]) errors.push(`pick ${k}: bad name, or it clashes`)
    if (!p.heading || !p.description || !p.displayName) errors.push(`pick ${k}: heading, displayName or description missing`)
    if (!(p.skills || []).length || new Set(p.skills).size !== p.skills.length) errors.push(`pick ${k}: skills missing or repeated`)
    for (const n of p.skills || []) if (!names.has(n)) errors.push(`pick ${k}: ${n} is not in the catalog`)
  }
  return errors
}

/** Every bundle by name with its members: a theme owns its skills, a pick borrows skills from the themes. */
export function bundles (cat) {
  return {
    ...Object.fromEntries(Object.entries(cat.themes).map(([k, t]) => [k, { ...t, skills: cat.skills.filter(s => s.theme === k).map(s => s.name) }])),
    ...(cat.picks || {})
  }
}

export function buildMarketplace (cat) {
  const plugins = []
  for (const [theme, t] of Object.entries(bundles(cat))) {
    plugins.push({
      name: theme,
      source: `./plugins/${theme}`,
      description: `${t.description} Installs: ${t.skills.join(', ')}.`,
      category: 'bundle',
      tags: ['bundle', theme.replace(/^vin-/, '')]
    })
  }
  for (const s of cat.skills) {
    plugins.push({
      name: s.name,
      source: { source: 'github', repo: s.repo, ref: s.ref || 'main', sha: s.sha },
      description: s.description,
      category: s.theme.replace(/^vin-/, ''),
      homepage: `https://github.com/${s.repo}`,
      license: 'MIT',
      author: AUTHOR,
      keywords: s.keywords
    })
  }
  return {
    $schema: 'https://anthropic.com/claude-code/marketplace.schema.json',
    name: MARKETPLACE_NAME,
    description: "Lashvin Manimaran's Claude Code skills, one public repository each: workflow and context tools (vin-core), media, robotics and AI evaluation.",
    owner: AUTHOR,
    metadata: { version: VERSION },
    plugins
  }
}

export function buildThemeManifest (cat, theme) {
  const t = bundles(cat)[theme]
  return {
    name: theme,
    displayName: t.displayName,
    version: VERSION,
    description: `${t.description} This bundle has no skills of its own: installing it installs its member plugins.`,
    author: AUTHOR,
    homepage: 'https://github.com/VinVirtual/vinskills',
    repository: 'https://github.com/VinVirtual/vinskills',
    license: 'MIT',
    keywords: ['bundle', theme.replace(/^vin-/, '')],
    dependencies: t.skills
  }
}

const cell = (text) => String(text).replace(/\|/g, '\\|')
export const installLine = (name) => `/plugin install ${name}@${MARKETPLACE_NAME}`
export const shotUrl = (s) => `https://raw.githubusercontent.com/${s.repo}/${s.sha}/${s.shot}`

/** One section per bundle. A skill with a picture shows a real result from its own repository, at the pinned commit. */
export function buildReadmeTable (cat) {
  const lines = [`**${cat.skills.length} skills in ${Object.keys(cat.themes).length} bundles.** Jump to: ${Object.entries(cat.themes).map(([k, t]) => `[${t.heading}](#${slug(t.heading)})`).join(' · ')}`, '']
  for (const [k, p] of Object.entries(cat.picks || {})) {
    lines.push(`### ${p.heading}`, '', p.description, '', '```', installLine(k), '```', '', '| Skill | Use it to |', '| --- | --- |')
    for (const n of p.skills) { const s = cat.skills.find(x => x.name === n); lines.push(`| [${n}](https://github.com/${s.repo}) | ${cell(s.goal)} |`) }
    lines.push('')
  }
  for (const [theme, t] of Object.entries(cat.themes)) {
    const mine = cat.skills.filter(s => s.theme === theme)
    lines.push(`### ${t.heading}`, '', `${mine.length} skills. Install them all: \`${installLine(theme)}\``, '')
    const row = (s) => `**${cell(s.goal)}**<br>[${s.name}](https://github.com/${s.repo}): ${cell(s.description)}<br>\`${installLine(s.name)}\``
    const shown = mine.filter(s => s.shot)
    const plain = mine.filter(s => !s.shot)
    if (shown.length) {
      lines.push('| Made with it | What it does |', '| --- | --- |')
      for (const s of shown) lines.push(`| <a href="https://github.com/${s.repo}"><img src="${shotUrl(s)}" width="260" alt="${cell(s.goal)}: an example made with ${s.name}"></a> | ${row(s)} |`)
      lines.push('')
    }
    if (plain.length) {
      lines.push(shown.length ? '| Also in this bundle |' : '| What it does |', '| --- |')
      for (const s of plain) lines.push(`| ${row(s)} |`)
      lines.push('')
    }
  }
  lines.push('### Projects that are not skills', '', 'There is no plugin to install. Clone them directly.', '')
  for (const p of cat.projects || []) lines.push(`- [${p.name}](https://github.com/${p.repo}): ${p.description}`)
  return lines.join('\n')
}

/** The anchor GitHub gives a heading. */
export function slug (heading) {
  return heading.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')
}

const BEGIN = '<!-- skills-table:begin (generated by scripts/build-marketplace.mjs) -->'
const END = '<!-- skills-table:end -->'

export function spliceReadme (readme, table) {
  const a = readme.indexOf(BEGIN)
  const b = readme.indexOf(END)
  if (a < 0 || b < a) throw new Error('README.md is missing the skills-table markers')
  return readme.slice(0, a + BEGIN.length) + '\n' + table + '\n' + readme.slice(b)
}

export function outputs (cat, root = ROOT) {
  const files = { '.claude-plugin/marketplace.json': JSON.stringify(buildMarketplace(cat), null, 2) + '\n' }
  for (const theme of Object.keys(bundles(cat))) files[`plugins/${theme}/.claude-plugin/plugin.json`] = JSON.stringify(buildThemeManifest(cat, theme), null, 2) + '\n'
  const readmePath = path.join(root, 'README.md')
  if (fs.existsSync(readmePath)) files['README.md'] = spliceReadme(fs.readFileSync(readmePath, 'utf8'), buildReadmeTable(cat))
  return files
}

function pin (cat) {
  for (const s of cat.skills) {
    const r = spawnSync('gh', ['api', `repos/${s.repo}/commits/${s.ref || 'main'}`, '--jq', '.sha'], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`could not read ${s.repo}: ${r.stderr.trim()}`)
    s.sha = r.stdout.trim()
  }
  const text = JSON.stringify(cat, null, 2).replace(/"keywords": \[[^\]]*\]/g, m => m.replace(/\s*\n\s*/g, ' ').replace('[ ', '[').replace(' ]', ']'))
  fs.writeFileSync(path.join(ROOT, 'catalog.json'), text + '\n')
}

function main () {
  const args = process.argv.slice(2)
  const cat = loadCatalog()
  if (args.includes('--pin')) pin(cat)
  const errs = validateCatalog(cat)
  if (errs.length) { console.error('catalog.json:\n  ' + errs.join('\n  ')); process.exit(1) }
  const files = outputs(cat)
  let stale = 0
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(ROOT, rel)
    const cur = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null
    if (cur === text) continue
    if (args.includes('--check')) { console.error(`out of date: ${rel}`); stale++ } else {
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, text)
      console.log(`wrote ${rel}`)
    }
  }
  if (stale) { console.error('run: node scripts/build-marketplace.mjs'); process.exit(1) }
}

if (process.argv[1] && process.argv[1].endsWith('build-marketplace.mjs')) main()
