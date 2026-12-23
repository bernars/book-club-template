import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

// A test file that no `include` pattern in vitest.config.ts matches never
// runs, and nothing says so: CI stays green. app/join/page.test.tsx was
// skipped that way from #214 until Knip flagged it, because only
// `app/**/*.test.ts` was listed for app/.

function testFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'mockup' ? [] : testFiles(path)
    return /\.test\.tsx?$/.test(name) ? [path] : []
  })
}

// The config's patterns all have the form '<dir>/**/*.test.<ext>'.
const config = readFileSync('vitest.config.ts', 'utf8')
const includeBlock = config.match(/include:\s*\[([\s\S]*?)\]/)?.[1] ?? ''
const patterns = [...includeBlock.matchAll(/'([a-z]+)\/\*\*\/\*\.test\.(tsx?)'/g)].map(m => ({ dir: m[1], ext: m[2] }))

const matched = (path: string) =>
  patterns.some(({ dir, ext }) => path.startsWith(`${dir}/`) && path.endsWith(`.test.${ext}`))

describe('vitest include patterns', () => {
  it('are parsed (guards against this test silently checking nothing)', () => {
    expect(patterns.length).toBeGreaterThanOrEqual(4)
  })

  it('match every test file in the project', () => {
    const files = ['app', 'components', 'lib'].flatMap(testFiles)
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter(f => !matched(f))).toEqual([])
  })
})
