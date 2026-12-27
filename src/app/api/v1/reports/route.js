/**
 * @file api/v1/reports/route.js
 * @description Reports of what is not a post. POST { kind, subject, reporter_address, category_id,
 * reason } keeps one for the admin; nothing happens to the thing until the admin decides.
 */

import { NextResponse } from 'next/server'
import { isWalletAddress, normalizeAddress } from '@/lib/address'
import { ContentReportError, fileContentReport } from '@/lib/contentReportsServer'
import pool from '@/lib/db'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'

const CAPS = { perMinute: 5, perDay: 60 }

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!isWalletAddress(body?.reporter_address)) throw new ContentReportError('Connect your wallet to report this')
    if (secondsToWait(request, 'content-report', CAPS) > 0) throw new ContentReportError('Slow down a little', 429)
    await fileContentReport(pool, {
      kind: body.kind,
      subject: body.subject,
      reporter: normalizeAddress(body.reporter_address),
      categoryId: body.category_id,
      reason: body.reason,
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (!(error instanceof ContentReportError)) console.error('[CONTENT_REPORT_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: error instanceof ContentReportError ? error.message : 'Could not send your report' },
      { status: error instanceof ContentReportError ? error.status : 500 },
    )
  }
}
