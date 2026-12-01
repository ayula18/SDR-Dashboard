import { qp } from './db.js';
import { reparseCampaigns } from './sync/parse.js';
import { syncMeetingCredit } from './sync/meeting-credit.js';
import { badRequest, notFound } from './metrics/format.js';
import { normalizeDomain } from './outreach/domains.js';
import { companyKey } from './outreach/linkedin.js';
import { ROLES as ROLE_KEYS, SEGMENT_KEYS } from './outreach/roles.js';

const text = v => (v === undefined ? undefined : v === null ? null : String(v).trim());

/**
 * Corrects what the name parser decided for one campaign. Fields left out keep
 * their current override; null restores the parsed value; '' clears it.
 */
export async function setCampaignOverride(campaignId, input, user) {
  const [campaign] = await qp(`SELECT id FROM dash_campaigns WHERE id = $1`, [campaignId]);
  if (!campaign) throw notFound(`No campaign ${campaignId}`);

  const [existing = {}] = await qp(`SELECT sdr, program, theme, segment, excluded, note FROM dash_campaign_overrides WHERE campaign_id = $1`, [campaignId]);
  const next = {
    sdr: text(input.sdr) !== undefined ? text(input.sdr) : existing.sdr ?? null,
    program: text(input.program) !== undefined ? text(input.program) : existing.program ?? null,
    theme: text(input.theme) !== undefined ? text(input.theme) : existing.theme ?? null,
    segment: text(input.segment) !== undefined ? text(input.segment) : existing.segment ?? null,
    excluded: input.excluded !== undefined ? Boolean(input.excluded) : existing.excluded ?? false,
    note: text(input.note) !== undefined ? text(input.note) : existing.note ?? null,
  };

  if (next.sdr) {
    const [member] = await qp(`SELECT name FROM dash_team WHERE name = $1`, [next.sdr]);
    if (!member) throw badRequest(`"${next.sdr}" is not on the team roster`);
  }
  if (next.program) {
    const [program] = await qp(`SELECT slug FROM dash_programs WHERE slug = $1`, [next.program]);
    if (!program) throw badRequest(`"${next.program}" is not a program`);
  }

  await qp(
    `INSERT INTO dash_campaign_overrides (campaign_id, sdr, program, theme, segment, excluded, note, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (campaign_id) DO UPDATE
       SET sdr = EXCLUDED.sdr, program = EXCLUDED.program, theme = EXCLUDED.theme, segment = EXCLUDED.segment,
           excluded = EXCLUDED.excluded, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [campaignId, next.sdr, next.program, next.theme, next.segment, next.excluded, next.note, user.email]
  );
  return { campaignId, override: next };
}

export async function clearCampaignOverride(campaignId) {
  await qp(`DELETE FROM dash_campaign_overrides WHERE campaign_id = $1`, [campaignId]);
  return { campaignId, override: null };
}

// sdr | sdr_extra | other, defined once in lib/outreach/roles.js.
const ROLES = new Set(ROLE_KEYS);

/** Adds or updates a roster entry, then re-parses campaign names so attribution follows. */
export async function upsertTeamMember(input) {
  const name = text(input.name);
  if (!name) throw badRequest('name is required');
  const role = text(input.role) || 'sdr';
  if (!ROLES.has(role)) throw badRequest(`role must be one of ${[...ROLES].join(', ')}`);
  const aliases = Array.isArray(input.aliases) ? input.aliases.map(a => String(a).trim().toLowerCase()).filter(Boolean) : [];
  // The team (SEGMENT_KEYS: enc | smb), or '' for neither; left out, it stays as it is.
  const setsSegment = 'segment' in input;
  const segment = text(input.segment) || null;
  if (segment && !SEGMENT_KEYS.includes(segment)) throw badRequest(`segment must be one of ${SEGMENT_KEYS.join(', ')}, or empty`);

  await qp(
    `INSERT INTO dash_team (name, aliases, role, email, color, is_active, segment, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (name) DO UPDATE
       SET aliases = EXCLUDED.aliases, role = EXCLUDED.role, email = COALESCE(EXCLUDED.email, dash_team.email),
           color = COALESCE(EXCLUDED.color, dash_team.color), is_active = EXCLUDED.is_active,
           segment = CASE WHEN $8::boolean THEN EXCLUDED.segment ELSE dash_team.segment END, updated_at = NOW()`,
    [name, aliases, role, text(input.email) || null, text(input.color) || null, input.isActive !== false, segment, setsSegment]
  );
  return { member: { name, aliases, role, ...(setsSegment ? { segment } : {}) }, ...(await reparseCampaigns()) };
}

/**
 * Says which domain a LinkedIn company name belongs to, or that it is not a
 * company, for everyone at that company in every campaign, including people
 * synced later. dash_v_linkedin_leads applies it immediately.
 */
export async function setCompanyAlias(input, user) {
  const name = text(input.name);
  const key = companyKey(name);
  if (!key) throw badRequest('name is required');
  const notACompany = input.notACompany === true;
  const domain = notACompany ? null : normalizeDomain(input.domain);
  if (!notACompany && !domain) throw badRequest('Give a domain such as mistral.ai, or mark this as not a company');

  await qp(
    `INSERT INTO dash_company_aliases (company_key, company_name, domain, not_a_company, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (company_key) DO UPDATE
       SET company_name = EXCLUDED.company_name, domain = EXCLUDED.domain, not_a_company = EXCLUDED.not_a_company,
           updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [key, name, domain, notACompany, user.email]
  );
  await restampAlias(key);
  return { key, name, domain, notACompany };
}

/**
 * dash_linkedin_leads.canonical_domain is written by the company-identity job,
 * so that the meetings view can filter an indexed column instead of a CASE (019).
 * An alias is a human saying "this is the answer", and must not wait an hour for
 * the next sync — so the rows it covers are re-stamped here, in one statement.
 */
async function restampAlias(key) {
  await qp(
    `UPDATE dash_linkedin_leads l
        SET canonical_domain = CASE WHEN a.company_key IS NULL THEN l.company_domain
                                    WHEN a.not_a_company THEN NULL
                                    ELSE a.domain END,
            company_identity = CASE WHEN a.company_key IS NULL THEN 'person' ELSE 'admin' END
       FROM (SELECT $1::text AS company_key) k
       LEFT JOIN dash_company_aliases a ON a.company_key = k.company_key
      WHERE l.company_key = k.company_key`,
    [key]
  );
}

export async function clearCompanyAlias(key) {
  if (!key) throw badRequest('key is required');
  await qp(`DELETE FROM dash_company_aliases WHERE company_key = $1`, [key]);
  await restampAlias(key);
  return { key, cleared: true };
}

// ── Meetings an SDR states directly (016_dash_meetings_manual.sql) ──────────

const MEETING_SOURCE = 'manual';

/** The campaign must exist and not be excluded, or the attribution would vanish silently. */
async function checkCampaign(campaignId) {
  if (!campaignId) return null;
  const [row] = await qp(`SELECT id FROM dash_v_campaigns WHERE id = $1 AND NOT excluded`, [campaignId]);
  if (!row) throw badRequest(`"${campaignId}" is not a campaign, or it is excluded`);
  return row.id;
}

async function checkSdr(name) {
  if (!name) return null;
  const [member] = await qp(`SELECT name FROM dash_team WHERE name = $1`, [name]);
  if (!member) throw badRequest(`"${name}" is not on the team roster`);
  return member.name;
}

/**
 * Record a meeting the automated sources never saw, or that nobody could
 * attribute. Stored with source 'manual', which no sync job deletes.
 */
export async function addManualMeeting(input, user) {
  const domain = normalizeDomain(text(input.domain));
  if (!domain) throw badRequest('A company domain is required, for example "acme.com"');

  const day = text(input.meetingDate);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badRequest('meetingDate must be YYYY-MM-DD');
  const when = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(when.getTime())) throw badRequest(`"${day}" is not a date`);
  // A year out is a typo, not a booking.
  if (when.getTime() > Date.now() + 365 * 86_400_000) throw badRequest('That date is more than a year away');

  const campaignId = await checkCampaign(text(input.campaignId));
  const sdr = await checkSdr(text(input.sdrName));

  // One meeting per company per day, however many times the form is submitted.
  const id = `manual:${domain}:${day}`;
  const [existing] = await qp(
    `SELECT id FROM dash_meetings WHERE company_domain = $1 AND meeting_date = $2::date AND NOT (source = $3)`,
    [domain, day, MEETING_SOURCE]
  );

  await qp(
    `INSERT INTO dash_meetings
       (id, company_domain, company_raw, meeting_date, week_start, month_start,
        source_of_meeting, channel, direction, sdr_name, stated_sdr, source, campaign_id, created_by, entry_note, imported_at)
     VALUES ($1,$2,$3,$4::date,
             date_trunc('week', $4::date)::date, date_trunc('month', $4::date)::date,
             'Manual entry', $5, $6, $7, $7, $8, $9, $10, $11, NOW())
     ON CONFLICT (id) DO UPDATE
       SET channel = EXCLUDED.channel, direction = EXCLUDED.direction,
           sdr_name = EXCLUDED.sdr_name, stated_sdr = EXCLUDED.stated_sdr,
           campaign_id = EXCLUDED.campaign_id, entry_note = EXCLUDED.entry_note,
           created_by = EXCLUDED.created_by, imported_at = NOW()`,
    [id, domain, text(input.company) || domain, day,
      text(input.channel) || 'SDR', text(input.direction) || 'Outbound', sdr,
      MEETING_SOURCE, campaignId, user?.email || null, text(input.note)]
  );

  // What the SDR says counts now, not at the next sync: the credit decides who booked
  // every meeting (lib/outreach/meeting-credit.js), and their own word is its first rung.
  await syncMeetingCredit();

  return {
    id,
    domain,
    meetingDate: day,
    campaignId,
    sdrName: sdr,
    // Surfaced rather than refused: the meeting credit merges records of one company
    // within a week, so a duplicate here does not double-count, but the person should
    // know it was already in.
    alreadyTracked: Boolean(existing),
  };
}

const CHANNELS = new Set(['email', 'linkedin', 'call']);
const CHANNEL_OF_PLATFORM = { instantly: 'email', heyreach: 'linkedin' };

/**
 * Someone's answer about a meeting, for a booking from ANY source: who booked it, on
 * which channel, from which campaign, or that it is not an SDR meeting at all. From
 * Meeting checks and from claiming a booking on the Meetings page. It is the first
 * rung of the meeting credit, so it counts as soon as the credit is redone, here.
 * Body: { campaignId?, sdrName?, channel?: email | linkedin | call, notSdr?: true, note? }.
 */
export async function setMeetingCampaign(meetingId, input, user) {
  const [meeting] = await qp(`SELECT id, company_domain FROM dash_meetings WHERE id = $1`, [meetingId]);
  if (!meeting) throw notFound(`No meeting ${meetingId}`);
  // Returned so the route can log which account the answer was about.
  const domain = meeting.company_domain || null;

  if (input.notSdr === true) {
    await qp(
      `UPDATE dash_meetings
          SET stated_not_sdr = TRUE, stated_sdr = NULL, campaign_id = NULL, stated_channel = NULL,
              created_by = $2, entry_note = COALESCE($3, entry_note)
        WHERE id = $1`,
      [meetingId, user?.email || null, text(input.note)]
    );
    await syncMeetingCredit();
    return { id: meetingId, domain, notSdr: true };
  }

  const clearing = input.campaignId === null || text(input.campaignId) === '';
  const campaignId = clearing ? null : await checkCampaign(text(input.campaignId));
  const sdr = input.sdrName === undefined ? undefined : await checkSdr(text(input.sdrName));
  const channel = text(input.channel) ? text(input.channel).toLowerCase() : null;
  if (channel && !CHANNELS.has(channel)) throw badRequest('channel is email, linkedin or call');
  if (campaignId && channel) {
    const [c] = await qp(`SELECT platform FROM dash_campaigns WHERE id = $1`, [campaignId]);
    if (CHANNEL_OF_PLATFORM[c?.platform] !== channel) throw badRequest(`That campaign is not on ${channel}`);
  }

  await qp(
    `UPDATE dash_meetings
        SET campaign_id = $2,
            -- stated_sdr, not sdr_name: the next sync of this row's source rewrites sdr_name.
            stated_sdr = COALESCE($3, stated_sdr),
            stated_channel = $4,
            stated_not_sdr = FALSE,
            created_by = $5,
            entry_note = COALESCE($6, entry_note)
      WHERE id = $1`,
    [meetingId, campaignId, sdr ?? null, channel, user?.email || null, text(input.note)]
  );
  await syncMeetingCredit();
  return { id: meetingId, domain, campaignId, sdrName: sdr ?? null, channel };
}

/** Remove a manual row. Only manual rows: a synced booking comes back anyway. */
export async function deleteManualMeeting(meetingId) {
  const [row] = await qp(`SELECT id, source, company_domain FROM dash_meetings WHERE id = $1`, [meetingId]);
  if (!row) throw notFound(`No meeting ${meetingId}`);
  if (row.source !== MEETING_SOURCE) throw badRequest('Only a manually added meeting can be removed here');
  await qp(`DELETE FROM dash_meetings WHERE id = $1 AND source = $2`, [meetingId, MEETING_SOURCE]);
  await syncMeetingCredit();
  return { id: meetingId, domain: row.company_domain || null, deleted: true };
}
