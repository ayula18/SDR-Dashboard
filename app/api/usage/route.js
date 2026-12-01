/**
 * POST /api/usage — where the GTM Hub usage beacon reports.
 *
 * CANONICAL COPY: A1_Master Dashboard/integration/usage-route.js. Each
 * dashboard carries it at app/api/usage/route.js (D1: src/app/api/usage/route.ts).
 * Adapt only the two imports to the app's own paths.
 *
 * The email comes from the session. The proxy/middleware already turns away
 * signed-out API calls with 401; the check here is the second lock. Always
 * answers 204 once signed in, even if the write fails: usage tracking must
 * never surface an error to someone using the dashboard.
 */

import { auth } from '@/auth';
import { recordUsage } from '@/lib/hub-usage';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return new Response(null, { status: 401 });

  let body = null;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new Response(null, { status: 400 });
  }

  try {
    await recordUsage(email, body);
  } catch (err) {
    console.error('usage: record failed:', err.message);
  }
  return new Response(null, { status: 204 });
}
