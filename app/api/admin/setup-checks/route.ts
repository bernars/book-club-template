import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/route-auth'
import { runSetupChecks } from '@/lib/setup-checks'

/**
 * POST /api/admin/setup-checks
 * Runs the deployment health checks (database, email, scheduled jobs) and
 * returns their results. Admin only. Read-only — nothing here sends email or
 * changes data (#105).
 */
export async function POST() {
  const denied = await requireAdmin()
  if (denied) return denied
  return NextResponse.json(await runSetupChecks())
}
