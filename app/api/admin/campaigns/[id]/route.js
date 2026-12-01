import { after } from 'next/server';
import { handle } from '@/lib/api';
import { clearCampaignOverride, setCampaignOverride } from '@/lib/admin';
import { logActivity } from '@/lib/hub-usage';

// What GTM Hub's activity feed records of an override: which fields, never their values (names, notes).
const FIELDS = ['sdr', 'program', 'theme', 'segment', 'excluded', 'note'];

/**
 * Admins: correct a campaign's SDR, program, theme or segment, or exclude it.
 * Body: { sdr?, program?, theme?, segment?, excluded?, note? }. null restores
 * the value parsed from the name; '' clears it.
 */
export async function PATCH(request, { params }) {
  const { id } = await params;
  return handle(async user => {
    const campaignId = decodeURIComponent(id);
    const body = await request.json().catch(() => ({}));
    const saved = await setCampaignOverride(campaignId, body, user);
    after(() => logActivity(user.email, 'override_campaign', {
      detail: { campaign: campaignId, fields: FIELDS.filter(f => body?.[f] !== undefined) },
    }));
    return saved;
  }, { admin: true });
}

/** Admins: drop the override so the parsed values apply again. */
export async function DELETE(request, { params }) {
  const { id } = await params;
  return handle(async user => {
    const campaignId = decodeURIComponent(id);
    const cleared = await clearCampaignOverride(campaignId);
    after(() => logActivity(user.email, 'clear_campaign_override', { detail: { campaign: campaignId } }));
    return cleared;
  }, { admin: true });
}
