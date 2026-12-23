#!/usr/bin/env node
// scripts/enrich-books.mjs
//
// Fetches Google Books data for past meeting books and generates a review report.
//
// Usage:
//   node scripts/enrich-books.mjs           # review mode — generates HTML report, no DB changes
//   node scripts/enrich-books.mjs --write   # write cover, description, and corrected authors to DB
//
// Output: scripts/book-enrichment-report.html (opens automatically in your browser)

import { readFileSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'
import { exec } from 'child_process'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const REPORT_PATH = join(__dirname, 'book-enrichment-report.html')
const WRITE_MODE = process.argv.includes('--write')
const DELAY_MS = 300 // polite delay between Google Books API calls

// ── Load .env.local ───────────────────────────────────────────────────────────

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
  } catch {
    console.error('❌  Could not read .env.local — make sure it exists with your Supabase credentials.')
    process.exit(1)
  }
}

// ── Supabase ──────────────────────────────────────────────────────────────────

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !key) {
    console.error('❌  Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local')
    process.exit(1)
  }
  return createClient(url, key)
}

// ── Google Books API ──────────────────────────────────────────────────────────

async function searchGoogleBooks(title, author) {
  const q = `intitle:${encodeURIComponent(title)}+inauthor:${encodeURIComponent(author)}`
  const url = `https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=5&langRestrict=en`
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    return data.items ?? null
  } catch {
    return null
  }
}

// ── String matching ───────────────────────────────────────────────────────────

function normalizeTitle(s) {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim()
}

// Strip all non-alpha characters so "V.E. Schwab" === "V. E. Schwab"
function normalizeAuthor(s) {
  return s.toLowerCase().replace(/[^a-z]/g, '')
}

function authorsMatch(a, b) {
  return normalizeAuthor(a) === normalizeAuthor(b)
}

function titleMatches(a, b) {
  const na = normalizeTitle(a)
  const nb = normalizeTitle(b)
  return na === nb || na.includes(nb) || nb.includes(na)
}

function pickBestMatch(items, dbTitle, dbAuthor) {
  // Prefer a result that matches both title and author
  for (const item of items) {
    const info = item.volumeInfo
    const googleTitle = info.title ?? ''
    const googleAuthor = (info.authors ?? []).join(', ')
    if (titleMatches(dbTitle, googleTitle) && authorsMatch(dbAuthor, googleAuthor)) {
      return { item, titleMatch: true, authorMatch: true }
    }
  }
  // Fall back to title-only match
  for (const item of items) {
    const info = item.volumeInfo
    const googleTitle = info.title ?? ''
    const googleAuthor = (info.authors ?? []).join(', ')
    if (titleMatches(dbTitle, googleTitle)) {
      return { item, titleMatch: true, authorMatch: authorsMatch(dbAuthor, googleAuthor) }
    }
  }
  // Nothing matched well — return first result as uncertain
  const info = items[0].volumeInfo
  const googleAuthor = (info.authors ?? []).join(', ')
  return { item: items[0], titleMatch: false, authorMatch: authorsMatch(dbAuthor, googleAuthor) }
}

function extractGoogleData(item) {
  const info = item.volumeInfo
  const raw = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null
  const coverUrl = raw
    ? raw.replace('http://', 'https://').replace('zoom=1', 'zoom=5')
    : null
  return {
    googleTitle: info.title ?? '',
    googleAuthor: (info.authors ?? []).join(', '),
    description: info.description ?? null,
    coverUrl,
  }
}

function getStatus(match, googleData) {
  if (!match || !match.titleMatch) return 'no-match'
  if (!match.authorMatch || !googleData.coverUrl) return 'review'
  return 'good'
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function escHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  loadEnv()
  const supabase = getSupabase()

  console.log('\n📚  Book Club Enrichment Script')
  console.log(`    Mode: ${WRITE_MODE ? '✍️  WRITE (will update database)' : '👁  REVIEW (dry run — no changes)'}`)
  console.log()

  // Fetch books from completed meetings
  const { data: meetings, error } = await supabase
    .from('meetings')
    .select('book:book_id(id, title, author, cover_url, description)')
    .eq('status', 'completed')
    .not('book_id', 'is', null)

  if (error) {
    console.error('❌  Error fetching meetings:', error.message)
    process.exit(1)
  }

  // Deduplicate (same book could theoretically appear in multiple meetings)
  const bookMap = new Map()
  for (const m of meetings) {
    if (m.book) bookMap.set(m.book.id, m.book)
  }
  const books = [...bookMap.values()]

  console.log(`    Found ${books.length} books from completed meetings\n`)

  // Look up each book on Google Books
  const results = []
  for (let i = 0; i < books.length; i++) {
    const book = books[i]
    process.stdout.write(`    [${i + 1}/${books.length}] ${book.title}... `)

    const items = await searchGoogleBooks(book.title, book.author)
    let googleData = null
    let match = null
    let status = 'no-match'

    if (items && items.length > 0) {
      match = pickBestMatch(items, book.title, book.author)
      if (match.titleMatch) {
        googleData = extractGoogleData(match.item)
        status = getStatus(match, googleData)
      }
    }

    const icon = status === 'good' ? '✓' : status === 'review' ? '⚠' : '✗'
    console.log(icon)

    results.push({ book, googleData, match, status })

    if (i < books.length - 1) await sleep(DELAY_MS)
  }

  // Write mode: update database
  if (WRITE_MODE) {
    console.log('\n    Writing to database...')
    let updated = 0
    let skipped = 0
    let failed = 0

    for (const { book, googleData, status } of results) {
      if (!googleData || status === 'no-match') {
        skipped++
        continue
      }

      const updates = {}

      // Only fill in missing cover / description — don't overwrite if already set
      if (googleData.coverUrl && !book.cover_url) updates.cover_url = googleData.coverUrl
      if (googleData.description && !book.description) updates.description = googleData.description

      // Correct author if Google Books disagrees
      if (googleData.googleAuthor && !authorsMatch(book.author, googleData.googleAuthor)) {
        updates.author = googleData.googleAuthor
      }

      if (Object.keys(updates).length === 0) {
        skipped++
        continue
      }

      const { error: updateError } = await supabase
        .from('books')
        .update(updates)
        .eq('id', book.id)

      if (updateError) {
        console.log(`    ❌  Failed to update "${book.title}": ${updateError.message}`)
        failed++
      } else {
        updated++
      }
    }

    console.log(`\n    ✅  Updated ${updated} books`)
    if (skipped > 0) console.log(`    ⏭  Skipped ${skipped} (no match or already complete)`)
    if (failed > 0) console.log(`    ❌  Failed: ${failed}`)
  }

  // Generate and open HTML report
  writeFileSync(REPORT_PATH, generateReport(results, WRITE_MODE), 'utf-8')
  console.log(`\n    Report saved → scripts/book-enrichment-report.html`)

  const openCmd = process.platform === 'darwin' ? `open "${REPORT_PATH}"` : `xdg-open "${REPORT_PATH}"`
  exec(openCmd)
  console.log('    Opening in browser...\n')
}

// ── HTML Report ───────────────────────────────────────────────────────────────

function generateReport(results, writeMode) {
  const good = results.filter(r => r.status === 'good').length
  const review = results.filter(r => r.status === 'review').length
  const noMatch = results.filter(r => r.status === 'no-match').length
  const now = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

  const modeBadge = writeMode
    ? `<span style="background:#059669;color:white;padding:3px 12px;border-radius:20px;font-size:12px;font-weight:600;letter-spacing:.3px;">WRITE MODE — database updated</span>`
    : `<span style="background:#6b7280;color:white;padding:3px 12px;border-radius:20px;font-size:12px;font-weight:600;letter-spacing:.3px;">REVIEW MODE — no changes made</span>`

  const reviewNote = writeMode ? '' : `
    <div style="background:white;border:1px solid #e5e7eb;border-radius:10px;padding:18px 22px;font-size:13px;color:#374151;line-height:1.7;">
      <strong style="color:#155e75;">This is a preview — nothing has been written to the database yet.</strong>
      Look through the cards below. When everything looks good, run:<br>
      <code style="background:#f3f4f6;padding:2px 8px;border-radius:4px;font-size:12px;">node scripts/enrich-books.mjs --write</code>
      <br><br>
      <strong style="color:#d97706;">⚠ Author corrections</strong> are shown with a strikethrough → new value.
      These will be applied automatically in write mode. If you want to keep the original, let me know before running <code>--write</code>.<br><br>
      <strong style="color:#dc2626;">✗ No match</strong> books will need to be handled separately — flag those for me.
    </div>`

  const cards = results.map(({ book, googleData, status }) => {
    const statusLabel = status === 'good' ? '✓ Good match' : status === 'review' ? '⚠ Needs review' : '✗ No match found'
    const statusColor = status === 'good' ? '#059669' : status === 'review' ? '#d97706' : '#dc2626'
    const borderColor = status === 'good' ? '#6ee7b7' : status === 'review' ? '#fcd34d' : '#fca5a5'
    const bgColor = status === 'good' ? '#f0fdf4' : status === 'review' ? '#fffbeb' : '#fff1f2'

    const coverHtml = googleData?.coverUrl
      ? `<img src="${googleData.coverUrl}" alt="Cover for ${escHtml(book.title)}" style="width:72px;height:auto;min-height:100px;object-fit:cover;border-radius:4px;box-shadow:0 1px 4px rgba(0,0,0,0.2);">`
      : `<div style="width:72px;height:108px;background:#e5e7eb;border-radius:4px;display:flex;align-items:center;justify-content:center;color:#9ca3af;font-size:11px;text-align:center;padding:6px;">No cover</div>`

    let authorHtml
    if (!googleData) {
      authorHtml = `<span style="color:#374151;">${escHtml(book.author)}</span>`
    } else if (authorsMatch(book.author, googleData.googleAuthor)) {
      authorHtml = `<span style="color:#374151;">${escHtml(book.author)}</span>`
    } else {
      authorHtml = `
        <span style="text-decoration:line-through;color:#9ca3af;">${escHtml(book.author)}</span>
        <span style="margin-left:6px;color:#d97706;font-weight:600;">→ ${escHtml(googleData.googleAuthor)}</span>`
    }

    const descHtml = googleData?.description
      ? `<p style="margin:10px 0 0;font-size:13px;color:#4b5563;line-height:1.6;">${escHtml(googleData.description.slice(0, 240))}${googleData.description.length > 240 ? '…' : ''}</p>`
      : status !== 'no-match'
        ? `<p style="margin:10px 0 0;font-size:13px;color:#9ca3af;font-style:italic;">No description available from Google Books.</p>`
        : `<p style="margin:10px 0 0;font-size:13px;color:#dc2626;">No match found — cover and description will need to be added manually.</p>`

    return `
    <div style="display:flex;gap:16px;padding:20px;background:${bgColor};border:1px solid ${borderColor};border-left:4px solid ${statusColor};border-radius:10px;">
      <div style="flex-shrink:0;">${coverHtml}</div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
          <h3 style="margin:0;font-size:15px;font-weight:600;color:#111827;">${escHtml(book.title)}</h3>
          <span style="flex-shrink:0;font-size:11px;font-weight:700;color:${statusColor};text-transform:uppercase;letter-spacing:.4px;">${statusLabel}</span>
        </div>
        <p style="margin:5px 0 0;font-size:13px;">
          <span style="color:#6b7280;font-weight:500;">Author: </span>${authorHtml}
        </p>
        ${descHtml}
      </div>
    </div>`
  }).join('\n')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Book Enrichment Report</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin: 0; background: #f3f4f6; color: #111827; }
    code { background: #f3f4f6; padding: 2px 7px; border-radius: 4px; font-size: 12px; }
  </style>
</head>
<body>
  <div style="background:#155e75;color:white;padding:28px 36px;">
    <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;">Book Enrichment Report</h1>
    <p style="margin:0;opacity:.8;font-size:14px;">Generated ${now} &nbsp;·&nbsp; ${results.length} books from completed meetings &nbsp;·&nbsp; ${modeBadge}</p>
  </div>

  <div style="display:flex;gap:0;background:white;border-bottom:1px solid #e5e7eb;padding:0 36px;">
    <div style="padding:18px 24px 18px 0;border-right:1px solid #e5e7eb;margin-right:24px;">
      <div style="font-size:30px;font-weight:700;color:#059669;">${good}</div>
      <div style="font-size:12px;color:#6b7280;margin-top:2px;">✓ Good matches</div>
    </div>
    <div style="padding:18px 24px 18px 0;border-right:1px solid #e5e7eb;margin-right:24px;">
      <div style="font-size:30px;font-weight:700;color:#d97706;">${review}</div>
      <div style="font-size:12px;color:#6b7280;margin-top:2px;">⚠ Needs review</div>
    </div>
    <div style="padding:18px 0;">
      <div style="font-size:30px;font-weight:700;color:#dc2626;">${noMatch}</div>
      <div style="font-size:12px;color:#6b7280;margin-top:2px;">✗ No match</div>
    </div>
  </div>

  <div style="max-width:860px;margin:32px auto;padding:0 24px;display:flex;flex-direction:column;gap:16px;">
    ${reviewNote}
    ${cards}
  </div>
</body>
</html>`
}

main().catch(err => {
  console.error('❌  Unexpected error:', err)
  process.exit(1)
})
