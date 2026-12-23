import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

// Every page must render fresh on every request (#235). With `revalidate = 60`
// pages served a cached copy for up to a minute after any change, so actions
// looked like they had failed. Pages Next.js prerendered as static were worse:
// the root layout reads club settings on the server, so those kept their
// build-time settings until the next deploy. The root layout opts every page in
// to dynamic rendering, and no page may opt back into caching.

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'mockup' || name === 'api' ? [] : pageFiles(path)
    return name === 'page.tsx' || name === 'layout.tsx' ? [path] : []
  })
}

const files = pageFiles('app')

describe('page freshness', () => {
  it('renders every page dynamically from the root layout', () => {
    expect(readFileSync('app/layout.tsx', 'utf8')).toMatch(/^export const dynamic = 'force-dynamic'$/m)
  })

  it('finds the pages (guards against this test silently checking nothing)', () => {
    expect(files.length).toBeGreaterThanOrEqual(10)
  })

  it.each(files)('%s does not opt back into caching', path => {
    const source = readFileSync(path, 'utf8')
    expect(source).not.toMatch(/export const revalidate/)
    expect(source).not.toMatch(/export const dynamic = '(force-static|error)'/)
  })
})
