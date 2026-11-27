/**
 * What a person on dash_team does, defined once (`dash_team.role`):
 *   sdr        one of the SDRs, on every SDR list and every channel: email, LinkedIn and calls
 *              (Ayush, 2026-11-27: "now everyone is calling and sending emails and linkeidns so
 *              we need to capture all for everyone"; Suman left the list on 2026-11-17, 035)
 *   sdr_extra  ran SDR campaigns, shown only when picked by name (030)
 *   other      not outreach: their meetings are not SDR meetings
 * A `caller` role (calls only, no campaigns; 034) existed from 17 to 27 Nov 2026. It went in
 * 037 when the callers started campaigns: it made every meeting a caller booked a call,
 * and Yashika's two were emails.
 *
 * Outreach roles are the people whose bookings the meeting credit counts, who appear in
 * the SDR filter and who can be named on Meeting checks. Anyone else booking a meeting
 * has not booked an outreach meeting.
 */
export const ROLE_LABELS = {
  sdr: 'SDR',
  sdr_extra: 'SDR, shown only when picked',
  other: 'Not an SDR',
};

export const ROLES = Object.keys(ROLE_LABELS);

/** In this order in the SDR filter: the SDRs, then the people a list shows only when picked. */
export const OUTREACH_ROLES = ['sdr', 'sdr_extra'];

export const isOutreachRole = role => OUTREACH_ROLES.includes(role);

/**
 * The team a person is assigned to (`dash_team.segment`, 037; Ayush, 2026-11-27), in the
 * order SDR Detailed - Metrics groups them. Everyone else is on neither.
 */
export const SEGMENTS = [
  { key: 'enc', label: 'E&C' },
  { key: 'smb', label: 'SMB' },
];
export const SEGMENT_KEYS = SEGMENTS.map(s => s.key);
