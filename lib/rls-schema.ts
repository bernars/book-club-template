// Static analysis of the SQL sources to enforce the invariant that every table
// has Row-Level Security enabled. A table with RLS disabled is readable and
// writable by the public anon key through default grants — it never throws a
// 403, so it is invisible both to the "silent failure" bug class and to any
// policy-migration sweep (those only touch tables that already have policies).
// This is what let discussion_questions and question_upvotes ship exposed to
// anon until migration_018 (#183).
//
// The check is deliberately about one thing: was `enable row level security`
// run for the table? It says nothing about policies — a service-role-only table
// with no browser access is still required to have RLS enabled (with no
// policies, which denies all non-service-role access). So there is no allowlist
// of "exempt" tables; the only tables that don't need RLS are ones that no
// longer exist because a later migration dropped them.

import { readdirSync, readFileSync, statSync } from 'fs'
import path from 'path'

/**
 * Folders whose SQL is history, not the live schema: the pre-#199 migrations
 * that built the original database. Everything they did is in schema.sql, so
 * reading them too would only re-add tables they created and later dropped.
 */
const SKIPPED_DIRS = new Set(['archive'])

/** Recursively collect every `.sql` file under `dir`, except in archived folders. */
function findSqlFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (SKIPPED_DIRS.has(entry)) continue
      out.push(...findSqlFiles(full))
    } else if (entry.endsWith('.sql')) {
      out.push(full)
    }
  }
  return out.sort()
}

/**
 * Strip SQL comments so prose like "-- Enable RLS on all tables" or a commented
 * example `create table` is never mistaken for a real statement.
 */
export function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ') // block comments
    .replace(/--[^\n]*/g, ' ') // line comments
}

const CREATE_RE =
  /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi
const DROP_RE =
  /\bdrop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/gi
const ENABLE_RE =
  /\balter\s+table\s+(?:only\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s+enable\s+row\s+level\s+security/gi

function matchAll(re: RegExp, text: string): Set<string> {
  const found = new Set<string>()
  for (const m of text.matchAll(re)) {
    found.add(m[1].toLowerCase())
  }
  return found
}

export interface RlsCoverage {
  /** Every table named in a `create table` across the SQL sources. */
  created: Set<string>
  /** Tables later removed by a `drop table` — not required to have RLS. */
  dropped: Set<string>
  /** Tables with an `enable row level security` statement somewhere. */
  enabled: Set<string>
  /** Live tables (created, not dropped) with no `enable row level security`. */
  tablesMissingRls: string[]
}

/**
 * Analyze the SQL corpus under `sqlDir` for RLS coverage.
 *
 * A table needs RLS if it is created and not later dropped. This treats the
 * corpus as an unordered set, which is correct for the check unless a table is
 * dropped and then recreated under the same name — no such case exists in this
 * repo. If one is ever introduced, this needs to become order-aware.
 */
export function analyzeRlsCoverage(sqlDir: string): RlsCoverage {
  const created = new Set<string>()
  const dropped = new Set<string>()
  const enabled = new Set<string>()

  for (const file of findSqlFiles(sqlDir)) {
    const sql = stripSqlComments(readFileSync(file, 'utf8'))
    for (const t of matchAll(CREATE_RE, sql)) created.add(t)
    for (const t of matchAll(DROP_RE, sql)) dropped.add(t)
    for (const t of matchAll(ENABLE_RE, sql)) enabled.add(t)
  }

  const tablesMissingRls = [...created]
    .filter((t) => !dropped.has(t) && !enabled.has(t))
    .sort()

  return { created, dropped, enabled, tablesMissingRls }
}

// ── Permissive write policies ──────────────────────────────────────────────────
// Mirror of Supabase's rls_policy_always_true advisor: a write policy
// (INSERT/UPDATE/DELETE/ALL) with `using (true)` / `with check (true)` is no
// boundary at all — any member of the granted role can write any row. SELECT
// policies with `using (true)` are intentionally allowed (public read). This
// caught 17 findings fixed in migration_020 (#188); the check keeps a permissive
// write policy from slipping back in.

export interface PolicyInfo {
  table: string
  name: string
  /** Command the policy applies to; a bare `create policy` with no `for` is ALL. */
  command: 'select' | 'insert' | 'update' | 'delete' | 'all'
  usingTrue: boolean
  withCheckTrue: boolean
}

const key = (table: string, name: string) => `${table}::${name}`

/**
 * Parse `create policy` / `drop policy` statements from one SQL string.
 *
 * Policy names in this repo are always double-quoted. Only the `(true)` form of
 * `using` / `with check` is detected — that's the exact permissive case the
 * advisor flags; any real predicate reads as not-permissive.
 */
export function parsePolicies(sql: string): { created: PolicyInfo[]; dropped: Set<string> } {
  const created: PolicyInfo[] = []
  const dropped = new Set<string>()

  // Statement-by-statement so `for`/`using`/`with check` bind to one policy.
  for (const stmt of stripSqlComments(sql).split(';')) {
    const createM = /\bcreate\s+policy\s+"([^"]+)"/i.exec(stmt)
    if (createM) {
      const tableM = /\bon\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/i.exec(stmt)
      if (!tableM) continue
      const cmdM = /\bfor\s+(all|select|insert|update|delete)\b/i.exec(stmt)
      created.push({
        table: tableM[1].toLowerCase(),
        name: createM[1].toLowerCase(),
        command: (cmdM ? cmdM[1].toLowerCase() : 'all') as PolicyInfo['command'],
        usingTrue: /\busing\s*\(\s*true\s*\)/i.test(stmt),
        withCheckTrue: /\bwith\s+check\s*\(\s*true\s*\)/i.test(stmt),
      })
      continue
    }
    const dropM = /\bdrop\s+policy\s+(?:if\s+exists\s+)?"([^"]+)"\s+on\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/i.exec(stmt)
    if (dropM) dropped.add(key(dropM[2].toLowerCase(), dropM[1].toLowerCase()))
  }

  return { created, dropped }
}

/**
 * Return the live write policies (by table + name) that use `(true)`.
 *
 * Drop-aware like the table check: a policy created and later dropped by name
 * doesn't count, so the historical permissive policies replaced in migration_020
 * are correctly excluded. Deduped, since a policy may be defined in both a
 * migration and the reference doc.
 */
export function analyzePermissiveWritePolicies(sqlDir: string): PolicyInfo[] {
  const created: PolicyInfo[] = []
  const dropped = new Set<string>()

  for (const file of findSqlFiles(sqlDir)) {
    const parsed = parsePolicies(readFileSync(file, 'utf8'))
    created.push(...parsed.created)
    for (const k of parsed.dropped) dropped.add(k)
  }

  const seen = new Set<string>()
  const flagged: PolicyInfo[] = []
  for (const p of created) {
    const k = key(p.table, p.name)
    if (dropped.has(k) || seen.has(k)) continue
    if (p.command === 'select') continue
    if (p.usingTrue || p.withCheckTrue) {
      seen.add(k)
      flagged.push(p)
    }
  }
  return flagged.sort((a, b) => key(a.table, a.name).localeCompare(key(b.table, b.name)))
}
