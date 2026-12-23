import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

// Screens own their error wording (#247). A screen that shows a response's
// `.error` text puts unreviewed server strings, like "tagId is required", in
// front of people. Use failureMessage() from lib/shared-messages instead.

const ROOT = process.cwd()
const RAW_ERROR = /\b(?:data|body|json|result|payload)\.error\b|\)\.error\b/
// Reading the field to decide something isn't showing it: a code comparison
// (`body.error === 'last_admin'`), a check (`data.error?.includes(...)`), or a
// yes/no flag (`!!json.error`, the book lookup's failure flag).
const DECIDES_ONLY = /\.error\s*===|\.error\?\.includes\(|!!\s*\w+\.error\b/

function screenFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) return entry === 'api' || entry === 'mockup' ? [] : screenFiles(full)
    return full.endsWith('.tsx') && !full.endsWith('.test.tsx') ? [full] : []
  })
}

describe('screens never show server error text directly (#247)', () => {
  it('no component or page reads a response body .error', () => {
    const offenders = [...screenFiles(join(ROOT, 'components')), ...screenFiles(join(ROOT, 'app'))].flatMap(file =>
      readFileSync(file, 'utf-8')
        .split('\n')
        .map((line, i) => ({ line, n: i + 1 }))
        .filter(({ line }) => RAW_ERROR.test(line) && !DECIDES_ONLY.test(line) && !line.trim().startsWith('//'))
        .map(({ n }) => `${relative(ROOT, file)}:${n}`),
    )
    expect(offenders).toEqual([])
  })
})
