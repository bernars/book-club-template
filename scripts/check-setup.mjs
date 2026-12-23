#!/usr/bin/env node
// scripts/check-setup.mjs
//
// Verifies a fresh deployment is wired up correctly, in three stages:
//   1. Environment — required variables are present and well-formed
//   2. Database    — Supabase is reachable and the schema has been applied
//   3. Email       — the Resend key is valid and the from-domain is verified
//
// Each check prints a clear pass / warn / fail line with what to fix, so the
// output is legible both to you and to an AI assistant coaching the setup.
// Nothing is written and no email is sent — this is safe to run anytime.
//
// Usage:
//   node scripts/check-setup.mjs
//
// Exit code is 0 when everything required passes, 1 when something is broken.

import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

// ── Output helpers ────────────────────────────────────────────────────────────

let failures = 0
let warnings = 0

const PASS = '  \x1b[32m✓\x1b[0m'
const WARN = '  \x1b[33m⚠\x1b[0m'
const FAIL = '  \x1b[31m✗\x1b[0m'

function pass(msg) {
  console.log(`${PASS} ${msg}`)
}
function warn(msg, hint) {
  warnings++
  console.log(`${WARN} ${msg}`)
  if (hint) console.log(`     ${hint}`)
}
function fail(msg, hint) {
  failures++
  console.log(`${FAIL} ${msg}`)
  if (hint) console.log(`     ${hint}`)
}
function heading(text) {
  console.log(`\n\x1b[1m${text}\x1b[0m`)
}

// ── Load .env.local ───────────────────────────────────────────────────────────
// Same lightweight parser the other scripts use, so there's no dotenv dependency.
// Values already in the real environment (e.g. on Vercel) win over the file.

function loadEnv() {
  try {
    const raw = readFileSync(join(ROOT, '.env.local'), 'utf-8')
    for (const line of raw.split('\n')) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const eq = t.indexOf('=')
      if (eq === -1) continue
      const key = t.slice(0, eq).trim()
      const val = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      if (!process.env[key]) process.env[key] = val
    }
    return true
  } catch {
    return false
  }
}

// A value that's blank, or still a leftover placeholder, counts as unset. This
// catches the common case of copying an example file and forgetting to fill
// something in. Placeholders come in a few house styles ("your-x-here",
// "PASTE_YOUR_X_HERE", the example defaults), so match the shared signals rather
// than an exact list.
function isPlaceholder(val) {
  if (!val) return true
  return (
    /paste/i.test(val) ||
    /your[_-]/i.test(val) ||
    /[_-]here$/i.test(val) ||
    /yourdomain\.com/i.test(val) ||
    /^you@example\.com$/i.test(val) ||
    /^choose-a-long-random-string$/i.test(val)
  )
}

// Supabase's older names for the two keys. The app still accepts them, and uses
// them first when both are set (lib/supabase-keys.ts), so this does too.
const OLDER_NAMES = {
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  SUPABASE_SECRET_KEY: 'SUPABASE_SERVICE_ROLE_KEY',
}

function get(name) {
  const val = process.env[OLDER_NAMES[name]] || process.env[name]
  return isPlaceholder(val) ? '' : val
}

// The address may be bare (a@b.com) or a display form (Name <a@b.com>).
function emailAddress(v) {
  const m = v.match(/<([^>]+)>/)
  return (m ? m[1] : v).trim()
}
const isUrl = v => /^https?:\/\/[^\s]+$/.test(v)
// Supabase API keys: new format is "sb_publishable_" / "sb_secret_"; legacy is a
// JWT starting "eyJ". Accept any of these here; the anon/service swap is caught
// separately below.
const isSupabaseKey = v => v.startsWith('sb_') || v.startsWith('eyJ')

// ── Stage 1: environment ──────────────────────────────────────────────────────

// name → { validate, badFormatHint }. A missing required var fails; a present
// but malformed one warns (it may still work, but it's the likely culprit).
const REQUIRED = [
  { name: 'NEXT_PUBLIC_SUPABASE_URL', ok: isUrl, hint: 'Should be your project URL, e.g. https://abcd.supabase.co' },
  { name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', ok: isSupabaseKey, hint: 'Should be the publishable/anon key: "sb_publishable_…" (new) or "eyJ…" (legacy)' },
  { name: 'SUPABASE_SECRET_KEY', ok: isSupabaseKey, hint: 'Should be the secret/service_role key: "sb_secret_…" (new) or "eyJ…" (legacy)' },
  { name: 'NEXT_PUBLIC_APP_URL', ok: isUrl, hint: 'Should be a URL — http://localhost:3000 in dev, your Vercel URL in prod' },
  { name: 'CRON_SECRET', ok: v => v.length >= 16, hint: 'Use at least 16 characters' },
]

// Optional vars that only make sense in pairs / groups.
const OPTIONAL_PAIRS = [
  { names: ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'RESEND_ADMIN_EMAIL'], feature: 'email from environment variables' },
  { names: ['GITHUB_TOKEN', 'GITHUB_REPO'], feature: 'sending problem reports to GitHub (without it, they go to admins by email)' },
]

function checkEnv() {
  heading('1. Environment')

  for (const { name, ok, hint } of REQUIRED) {
    const val = get(name)
    if (!val) {
      fail(`${name} is not set`, hint)
    } else if (!ok(val)) {
      warn(`${name} is set but looks malformed`, hint)
    } else {
      pass(`${name} is set`)
    }
  }

  // The service key and anon key must not be the same value, and the two must
  // not be swapped between slots (easy to do with the new sb_ key formats).
  const anon = get('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')
  const service = get('SUPABASE_SECRET_KEY')
  if (anon && service && anon === service) {
    fail(
      'SUPABASE_SECRET_KEY is the same as the publishable key',
      'Copy the secret key, not the publishable key, from your Supabase project settings',
    )
  }
  if (anon.startsWith('sb_secret_')) {
    fail(
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a secret key',
      'That looks like the sb_secret_ key. This setting needs the sb_publishable_ key — the keys are swapped.',
    )
  }
  if (service.startsWith('sb_publishable_')) {
    fail(
      'SUPABASE_SECRET_KEY holds a publishable key',
      'That looks like the sb_publishable_ key. This setting needs the sb_secret_ key — the keys are swapped.',
    )
  }

  // Partially-configured optional features are almost always a mistake.
  for (const { names, feature } of OPTIONAL_PAIRS) {
    const set = names.filter(n => get(n))
    if (set.length > 0 && set.length < names.length) {
      const missing = names.filter(n => !get(n))
      warn(
        `${feature} is half-configured`,
        `Set ${missing.join(' and ')} too, or clear ${set.join(' and ')} to turn the feature off`,
      )
    }
  }
}

// ── Stage 2: database ─────────────────────────────────────────────────────────

// Pull the expected table names straight from the authoritative schema, so this
// check can never drift from what a fresh install actually creates.
function expectedTables() {
  const sql = readFileSync(join(ROOT, 'supabase', 'schema.sql'), 'utf-8')
  const re = /create table (?:if not exists )?(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi
  const names = new Set()
  let m
  while ((m = re.exec(sql)) !== null) names.add(m[1])
  return [...names].sort()
}

async function tableExists(url, key, table) {
  // A HEAD with limit=0 reads no rows; service role bypasses RLS, so a 2xx means
  // the table is there and reachable. 404 / relation errors mean it's missing.
  try {
    const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=0`, {
      method: 'HEAD',
      // Supabase's newer keys go in `apikey` only; the older ones need both.
      headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
    })
    return { ok: res.ok, status: res.status }
  } catch (err) {
    return { ok: false, network: true, error: err.message }
  }
}

async function checkDatabase() {
  heading('2. Database')

  const url = get('NEXT_PUBLIC_SUPABASE_URL')
  const key = get('SUPABASE_SECRET_KEY')
  if (!url || !key) {
    warn(
      'Skipped — need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY first',
      'Fix the environment errors above, then re-run',
    )
    return
  }

  let tables
  try {
    tables = expectedTables()
  } catch {
    fail(
      'Could not read supabase/schema.sql to learn the expected tables',
      'Run this from the project root so supabase/schema.sql is reachable',
    )
    return
  }

  const missing = []
  let networkFailed = false
  for (const t of tables) {
    const r = await tableExists(url, key, t)
    if (r.network) {
      networkFailed = true
      break
    }
    if (!r.ok) missing.push(t)
  }

  if (networkFailed) {
    fail(
      `Could not reach Supabase at ${url}`,
      'Check that NEXT_PUBLIC_SUPABASE_URL is correct and the project is running',
    )
    return
  }

  pass(`Reached Supabase at ${url}`)

  if (missing.length === 0) {
    pass(`All ${tables.length} expected tables exist`)
  } else if (missing.length === tables.length) {
    fail(
      'None of the expected tables exist — the schema has not been applied',
      'Run supabase/schema.sql in your Supabase project (SQL editor), then re-run',
    )
  } else {
    fail(
      `${missing.length} of ${tables.length} tables are missing: ${missing.join(', ')}`,
      // schema.sql can't be re-run on a database that already has tables: its
      // first CREATE TABLE fails and nothing after it runs (#252).
      "Don't re-run supabase/schema.sql here: it stops at the first table that already exists. " +
        'Create only the missing tables, using their definitions in supabase/schema.sql, or run the migration that adds them',
    )
  }
}

// ── Stage 3: email ────────────────────────────────────────────────────────────

async function checkEmail() {
  heading('3. Email (Resend)')

  const key = get('RESEND_API_KEY')
  const from = get('RESEND_FROM_EMAIL')
  if (!key) {
    warn('Skipped — RESEND_API_KEY is not set', 'That’s fine if you set up email in the app’s setup wizard instead')
    return
  }

  let res
  try {
    res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${key}` },
    })
  } catch (err) {
    fail('Could not reach the Resend API', err.message)
    return
  }

  // Resend answers a bad key with 401/403, or a 400 whose body says the key is
  // invalid. A send-only (restricted) key is different: it's valid, it just
  // can't list domains — so it must not be reported as a bad key.
  if (!res.ok) {
    let name = ''
    let message = ''
    try {
      const body = (await res.json()) || {}
      name = body.name || ''
      message = body.message || ''
    } catch {
      /* no body */
    }
    if (name === 'restricted_api_key' || /restricted to only send/i.test(message)) {
      warn(
        'Resend key is valid, but it is send-only, so the from-domain can’t be verified here',
        'This is fine. To confirm delivery, send a test from the app’s admin Email tab.',
      )
      return
    }
    if (res.status === 401 || res.status === 403 || /api key/i.test(message)) {
      fail(
        `Resend rejected the API key${message ? ` (${message})` : ''}`,
        'Check RESEND_API_KEY at resend.com > API Keys',
      )
    } else {
      fail(`Resend returned an unexpected status (${res.status})`, 'Try again, or check the Resend dashboard')
    }
    return
  }

  pass('Resend API key is valid')

  if (!from) {
    warn('Cannot check the from-domain — RESEND_FROM_EMAIL is not set', 'Set it to an address on a verified domain')
    return
  }

  const domain = emailAddress(from).split('@')[1]?.toLowerCase()
  let body
  try {
    body = await res.json()
  } catch {
    warn('Could not read the Resend domains response', 'Check verification manually at resend.com > Domains')
    return
  }

  const domains = Array.isArray(body?.data) ? body.data : []
  const match = domains.find(d => (d.name || '').toLowerCase() === domain)

  if (!match) {
    fail(
      `The from-domain "${domain}" is not in your Resend account`,
      `Add and verify ${domain} at resend.com > Domains, or change RESEND_FROM_EMAIL`,
    )
  } else if (match.status !== 'verified') {
    fail(
      `The from-domain "${domain}" is not verified (status: ${match.status})`,
      `Finish verifying ${domain} at resend.com > Domains (add the DNS records it lists)`,
    )
  } else {
    pass(`The from-domain "${domain}" is verified`)
  }
}

// ── Run ───────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\x1b[1mBook club setup check\x1b[0m')

  const loaded = loadEnv()
  if (!loaded) {
    console.log(
      '\n  No .env.local found. Copy .env.local.example to .env.local and fill it in,\n' +
        '  then run this again. (Environment variables already set in your shell are\n' +
        '  still checked.)',
    )
  }

  checkEnv()
  await checkDatabase()
  await checkEmail()

  heading('Summary')
  if (failures === 0 && warnings === 0) {
    console.log('  Everything looks good. You\'re ready to go.')
  } else {
    const parts = []
    if (failures > 0) parts.push(`${failures} problem${failures === 1 ? '' : 's'} to fix`)
    if (warnings > 0) parts.push(`${warnings} warning${warnings === 1 ? '' : 's'} to review`)
    console.log(`  ${parts.join(', ')}. See the lines marked ✗ and ⚠ above.`)
  }
  console.log('')

  process.exit(failures > 0 ? 1 : 0)
}

main()
