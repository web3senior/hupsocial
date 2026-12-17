/**
 * @file api/v1/admin/email/route.js
 * @description Email to users, for the admin, behind the admin pass (lib/adminPassServer.js).
 * Only users who verified an email and kept email notifications on (settings → Email
 * notifications) are ever written to, and every mail says where to turn them off.
 * GET: how many users would get an announcement, and whether SMTP is set up.
 * POST `{ subject, body, testTo? }`: with `testTo`, sends one copy there only; without it,
 * sends to every opted-in user, a few at a time, and answers `{ total, sent, failed }`.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { sendAnnouncementEmail, smtpConfigured } from '@/lib/mailer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'private, no-store' }
const SUBJECT_MAX = 150
const BODY_MAX = 10000
// Mails in flight at once: gentle on the SMTP provider's rate limits
const BATCH = 5
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const RECIPIENTS = `SELECT DISTINCT email FROM users WHERE email IS NOT NULL AND email_verified_at IS NOT NULL AND email_notifications = 1`

const fail = (error, status) => NextResponse.json({ success: false, error }, { status, headers })

export async function GET(request) {
  if (!(await hasAdminPass(request))) return fail('Unauthorized', 401)
  try {
    const [[row]] = await pool.execute(`SELECT COUNT(*) AS n FROM (${RECIPIENTS}) AS recipients`)
    return NextResponse.json({ success: true, data: { recipients: Number(row.n), smtp: smtpConfigured() } }, { headers })
  } catch (error) {
    console.error('[ADMIN_EMAIL_READ_ERROR]:', error?.message)
    return fail('Could not count recipients', 500)
  }
}

export async function POST(request) {
  if (!(await hasAdminPass(request))) return fail('Unauthorized', 401)
  try {
    const { subject, body, testTo } = await request.json()
    const cleanSubject = String(subject || '').trim()
    const cleanBody = String(body || '').trim()
    if (!cleanSubject || cleanSubject.length > SUBJECT_MAX) return fail(`A subject of up to ${SUBJECT_MAX} characters is required`, 400)
    if (!cleanBody || cleanBody.length > BODY_MAX) return fail(`A message of up to ${BODY_MAX} characters is required`, 400)
    if (process.env.NODE_ENV === 'production' && !smtpConfigured()) return fail('SMTP is not configured on the server', 503)

    const message = { subject: cleanSubject, body: cleanBody }

    if (testTo !== undefined && testTo !== null && testTo !== '') {
      const to = String(testTo).trim().toLowerCase()
      if (!EMAIL_RE.test(to)) return fail('The test address is not a valid email', 400)
      await sendAnnouncementEmail(to, message)
      return NextResponse.json({ success: true, data: { total: 1, sent: 1, failed: 0, test: true } }, { headers })
    }

    const [rows] = await pool.execute(RECIPIENTS)
    let sent = 0
    let failed = 0
    for (let i = 0; i < rows.length; i += BATCH) {
      const results = await Promise.allSettled(rows.slice(i, i + BATCH).map((row) => sendAnnouncementEmail(row.email, message)))
      for (const result of results) {
        if (result.status === 'fulfilled') sent++
        else {
          failed++
          console.error('[ADMIN_EMAIL_SEND_FAILED]:', result.reason?.message)
        }
      }
    }
    return NextResponse.json({ success: true, data: { total: rows.length, sent, failed } }, { headers })
  } catch (error) {
    console.error('[ADMIN_EMAIL_SEND_ERROR]:', error?.message)
    return fail('Sending failed', 500)
  }
}
