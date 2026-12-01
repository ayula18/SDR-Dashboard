import { after } from 'next/server';
import { handle } from '@/lib/api';
import { addManualMeeting, deleteManualMeeting, setMeetingCampaign } from '@/lib/admin';
import { logActivity } from '@/lib/hub-usage';

// Each change re-decides every meeting's credit (about 10 seconds), so it counts at once.
export const maxDuration = 60;

/**
 * Meetings an SDR records or attributes themselves.
 *
 * Any signed-in person, not admins only: the person who booked the meeting is
 * the one who knows which campaign earned it, and 28 recent bookings have no
 * recorded outreach for the dashboard to infer it from. Every row keeps
 * created_by, so the entry is attributable.
 *
 * Each change is logged to GTM Hub's activity feed once it has succeeded.
 */

/** Body: { domain, meetingDate, campaignId?, sdrName?, channel?, direction?, company?, note? } */
export async function POST(request) {
  return handle(async user => {
    const saved = await addManualMeeting(await request.json().catch(() => ({})), user);
    after(() => logActivity(user.email, 'add_meeting', {
      account: saved.domain,
      detail: saved.alreadyTracked ? { alreadyTracked: true } : null,
    }));
    return saved;
  });
}

/** Body: { id, campaignId, sdrName?, note? } — works on a booking from any source. */
export async function PATCH(request) {
  return handle(async user => {
    const body = await request.json().catch(() => ({}));
    const saved = await setMeetingCampaign(body.id, body, user);
    after(() => logActivity(user.email, 'attribute_meeting', {
      account: saved.domain,
      detail: saved.notSdr ? { answer: 'not_sdr' } : { answer: 'credited', channel: saved.channel },
    }));
    return saved;
  });
}

/** Query param: id. Manual rows only. */
export async function DELETE(request) {
  return handle(async user => {
    const removed = await deleteManualMeeting(request.nextUrl.searchParams.get('id'));
    after(() => logActivity(user.email, 'delete_meeting', { account: removed.domain }));
    return removed;
  });
}
