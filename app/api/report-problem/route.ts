import { NextResponse } from 'next/server'
import { emailProblemReport, reportsGoToGitHub } from '@/lib/problem-reports'
import { requireMember } from '@/lib/route-auth'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { description, reporterName, page } = body
  if (typeof description !== 'string' || !description.trim()) {
    return NextResponse.json({ error: 'Description is required' }, { status: 400 })
  }

  // Members only: a form anyone could send would let strangers fill admins'
  // inboxes and use up the emails that sign-in links need.
  if (!reportsGoToGitHub()) {
    const caller = await requireMember()
    if ('denied' in caller) return caller.denied
    const { error } = await emailProblemReport({ member: caller.member, description, page })
    if (error) {
      console.error('Problem report not sent:', error)
      return NextResponse.json({ error }, { status: 502 })
    }
    return NextResponse.json({ ok: true })
  }

  const token = process.env.GITHUB_TOKEN
  const repo = process.env.GITHUB_REPO // e.g. "your-username/book-club-app"

  const titlePreview = description.trim().slice(0, 60)
  const title = `[User report] ${titlePreview}${description.trim().length > 60 ? '…' : ''}`

  const lines = [
    reporterName ? `**Reported by:** ${reporterName}` : '**Reported by:** Anonymous',
    page ? `**Page:** ${page}` : null,
    `**Reported at:** ${new Date().toISOString()}`,
    '',
    '**Description:**',
    description.trim(),
  ].filter(l => l !== null)

  const issueBody = lines.join('\n')

  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({
      title,
      body: issueBody,
      labels: ['user-report'],
    }),
  })

  if (!res.ok) {
    return NextResponse.json({ error: 'Failed to create issue' }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
