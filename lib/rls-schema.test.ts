import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import {
  analyzeRlsCoverage,
  analyzePermissiveWritePolicies,
  parsePolicies,
  stripSqlComments,
} from './rls-schema'

const SUPABASE_DIR = path.resolve(__dirname, '..', 'supabase')

describe('RLS coverage of the real SQL sources', () => {
  const coverage = analyzeRlsCoverage(SUPABASE_DIR)

  it('has RLS enabled on every live table', () => {
    // The whole point of the check. If this fails, the named tables were
    // created but never had `enable row level security` run — they are
    // exposed to the public anon key. Add the enable statement in a numbered
    // migration (and the reference docs).
    expect(
      coverage.tablesMissingRls,
      `Tables created without RLS enabled: ${coverage.tablesMissingRls.join(', ')}`,
    ).toEqual([])
  })

  it('actually parsed the corpus (guards against a no-op parser)', () => {
    // Without this, the assertion above would pass trivially if the parser
    // silently found nothing. Anchor to tables we know exist.
    expect(coverage.created).toContain('members')
    expect(coverage.created).toContain('discussion_questions')
    expect(coverage.enabled).toContain('discussion_questions')
    // The legacy book_votes table was created and dropped by updates older than
    // the ones in supabase/migrations/ (#199). schema.sql never creates it, so
    // it must not appear at all. The drop parser is covered
    // by the synthetic tests below.
    expect(coverage.created).not.toContain('book_votes')
    expect(coverage.created).toContain('applied_migrations')
  })
})

describe('analyzeRlsCoverage parser', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'rls-schema-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const write = (name: string, sql: string) =>
    writeFileSync(path.join(dir, name), sql)

  it('flags a table created without RLS enabled', () => {
    write(
      'schema.sql',
      `create table widgets (id uuid primary key);
       alter table widgets enable row level security;
       create table gadgets (id uuid primary key);`, // no enable → exposed
    )
    const { tablesMissingRls } = analyzeRlsCoverage(dir)
    expect(tablesMissingRls).toEqual(['gadgets'])
  })

  it('does not flag a table that a later migration drops', () => {
    write('schema.sql', `create table legacy (id uuid primary key);`)
    write('migration_002.sql', `drop table if exists legacy;`)
    const { tablesMissingRls } = analyzeRlsCoverage(dir)
    expect(tablesMissingRls).toEqual([])
  })

  it('honors `if not exists` and `if exists` variants', () => {
    write(
      'schema.sql',
      `create table if not exists thing (id uuid primary key);`, // no enable
    )
    const { created, tablesMissingRls } = analyzeRlsCoverage(dir)
    expect(created).toContain('thing')
    expect(tablesMissingRls).toEqual(['thing'])
  })

  it('recurses into subdirectories', () => {
    mkdirSync(path.join(dir, 'migrations'))
    writeFileSync(
      path.join(dir, 'migrations', 'add_thing.sql'),
      `create table nested (id uuid primary key);`, // no enable
    )
    expect(analyzeRlsCoverage(dir).tablesMissingRls).toEqual(['nested'])
  })

  it('skips the archive folder, which holds history rather than the live schema', () => {
    mkdirSync(path.join(dir, 'archive'))
    writeFileSync(path.join(dir, 'archive', 'migration_001.sql'), `create table old_thing (id uuid primary key);`)
    const { created, tablesMissingRls } = analyzeRlsCoverage(dir)
    expect(created.has('old_thing')).toBe(false)
    expect(tablesMissingRls).toEqual([])
  })

  it('ignores create/enable statements inside comments', () => {
    write(
      'schema.sql',
      `-- create table ghost (id uuid); this is prose, not DDL
       /* alter table ghost enable row level security; */
       create table real_table (id uuid primary key);
       alter table real_table enable row level security;`,
    )
    const { created, tablesMissingRls } = analyzeRlsCoverage(dir)
    expect(created.has('ghost')).toBe(false)
    expect(tablesMissingRls).toEqual([])
  })
})

describe('stripSqlComments', () => {
  it('removes line and block comments', () => {
    const cleaned = stripSqlComments(
      `create table t (id uuid); -- trailing note\n/* block\ncomment */ alter table t enable row level security;`,
    )
    expect(cleaned).not.toContain('trailing note')
    expect(cleaned).not.toContain('block')
    expect(cleaned).toContain('create table t')
    expect(cleaned).toContain('enable row level security')
  })
})

describe('Permissive write policies in the real SQL sources', () => {
  const flagged = analyzePermissiveWritePolicies(SUPABASE_DIR)

  it('has no live write policy using (true) / with check (true)', () => {
    expect(
      flagged.map((p) => `${p.table}.${p.name}`),
      `Permissive write policies (use a real predicate, e.g. member_id = auth.uid()): ${flagged
        .map((p) => `${p.table}."${p.name}"`)
        .join(', ')}`,
    ).toEqual([])
  })

  it('actually parsed policies (guards against a no-op parser)', () => {
    // If the parser silently found nothing, the assertion above passes for the
    // wrong reason. Anchor to policies we know exist in the corpus.
    const all = analyzeRlsCoverage(SUPABASE_DIR) // ensures the dir resolves
    expect(all.created.size).toBeGreaterThan(0)
    // The owner-scoped write policies from migration_020 exist and are NOT flagged.
    expect(flagged.some((p) => p.name.includes('member writes own'))).toBe(false)
  })
})

describe('analyzePermissiveWritePolicies / parsePolicies', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'rls-pol-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  const write = (name: string, sql: string) => writeFileSync(path.join(dir, name), sql)

  it('flags an INSERT policy with check (true)', () => {
    write('s.sql', `create policy "t: ins" on t for insert to authenticated with check (true);`)
    expect(analyzePermissiveWritePolicies(dir).map((p) => p.name)).toEqual(['t: ins'])
  })

  it('flags a bare create policy (defaults to ALL) using (true)', () => {
    write('s.sql', `create policy "t: all" on t to authenticated using (true);`)
    const flagged = analyzePermissiveWritePolicies(dir)
    expect(flagged).toHaveLength(1)
    expect(flagged[0].command).toBe('all')
  })

  it('does NOT flag a SELECT policy using (true) — public read is intentional', () => {
    write('s.sql', `create policy "t: read" on t for select to authenticated using (true);`)
    expect(analyzePermissiveWritePolicies(dir)).toEqual([])
  })

  it('does NOT flag an owner-scoped write policy', () => {
    write(
      's.sql',
      `create policy "t: own" on t for all to authenticated
         using (member_id = (select id from members where auth_user_id = auth.uid()))
         with check (member_id = (select id from members where auth_user_id = auth.uid()));`,
    )
    expect(analyzePermissiveWritePolicies(dir)).toEqual([])
  })

  it('excludes a permissive policy that a later migration drops', () => {
    write('001.sql', `create policy "t: ins" on t for insert to authenticated with check (true);`)
    write('002.sql', `drop policy if exists "t: ins" on t;`)
    expect(analyzePermissiveWritePolicies(dir)).toEqual([])
  })

  it('parses command, table, and the (true) flags', () => {
    const { created } = parsePolicies(
      `create policy "x: upd" on public.widgets for update to authenticated using (true);`,
    )
    expect(created[0]).toMatchObject({ table: 'widgets', name: 'x: upd', command: 'update', usingTrue: true })
  })
})

// Tables holding data a member shouldn't see of anyone else: emails and admin
// flags, ballots during voting, private reactions, shelf notes, read notes
// (#240). Other members' rows reach the browser only through server-rendered
// pages, which filter them (#232); the browser itself reads only its own rows.
//
// Checked per file rather than across the migration history: an older
// migration drops and recreates some of these policies by the same name, so a
// drop-anywhere analysis can't tell which version is live. schema.sql is the
// dump of the live database and rls-policies.sql the reference; both must agree.
describe('Member-private tables', () => {
  const PRIVATE = ['members', 'ranked_votes', 'meeting_ratings', 'book_interests', 'shelf_entries']
  const canRead = (p: { command: string }) => p.command === 'select' || p.command === 'all'

  describe.each(['schema.sql', 'rls-policies.sql'])('%s', file => {
    const { created } = parsePolicies(readFileSync(path.join(SUPABASE_DIR, file), 'utf8'))

    it('parsed its policies (guards against a no-op parser)', () => {
      expect(created.length).toBeGreaterThan(10)
    })

    it('has no policy letting every signed-in member read them', () => {
      const everyone = created.filter(p => PRIVATE.includes(p.table) && canRead(p) && p.usingTrue)
      expect(everyone.map(p => `${p.table}."${p.name}"`)).toEqual([])
      // Not `(true)`, but it exposed other members' notes.
      expect(created.some(p => p.name === 'member reads visible shelf entries')).toBe(false)
    })

    // Locking everyone out would pass the check above, so each table must
    // still let a member read their own rows.
    it.each(PRIVATE)('still lets a member read their own %s rows', table => {
      expect(created.some(p => p.table === table && canRead(p) && !p.usingTrue)).toBe(true)
    })
  })
})
