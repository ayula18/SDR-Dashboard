import { after } from 'next/server';
import { handle } from '@/lib/api';
import { upsertTeamMember } from '@/lib/admin';
import { qp } from '@/lib/db';
import { logActivity } from '@/lib/hub-usage';

/** The roster used to attribute campaigns to SDRs. */
export async function GET() {
  return handle(async () => ({
    team: await qp(`SELECT name, aliases, role, segment, email, color, is_active AS "isActive" FROM dash_team ORDER BY role, name`),
  }));
}

/**
 * Admins: add or update a roster entry, then re-parse every campaign name.
 * Body: { name, role?: 'sdr' | 'sdr_extra' | 'other', segment?: 'enc' | 'smb' | '', aliases?: string[], email?, color?, isActive? }
 */
export async function POST(request) {
  return handle(async user => {
    const saved = await upsertTeamMember(await request.json().catch(() => ({})));
    // Role and team only: the member's name stays out of GTM Hub's activity feed.
    after(() => logActivity(user.email, 'edit_team_member', {
      detail: { role: saved.member.role, segment: saved.member.segment },
    }));
    return saved;
  }, { admin: true });
}
