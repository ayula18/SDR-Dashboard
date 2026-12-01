/**
 * GTM Hub usage tracking: the server half.
 *
 * CANONICAL COPY: A1_Master Dashboard/integration/hub-usage.js. Each dashboard
 * carries a copy at lib/hub-usage.js (D1: src/lib/hub-usage.ts). Only the two
 * marked ADAPT blocks differ between apps; change anything else here first,
 * then in every copy.
 *
 * Two writes, both append-only into tables GTM Hub owns (db/hub_usage.sql):
 *   recordUsage(email, body)   what the browser beacon sends to /api/usage:
 *                              active seconds and page views per page, plus
 *                              actions only the browser sees (a copy, a click)
 *   logActivity(email, action, { quantity, unit, account, detail })
 *                              something the person did, logged by the server
 *                              where it happens: "uploaded 50 accounts"
 *
 * The email always comes from the server session, never from the request
 * body. Raw URLs are never stored: a path becomes its route pattern plus, on
 * pages about one account, that account's domain.
 *
 * Explicit READ WRITE transaction because the transaction pooler can hand us
 * a connection another client left read-only.
 */

// ── ADAPT 1: this app's database pool and its id in the hub ────────────────
import { pool } from './db.js';
const APP = 'd4'; // 'd1' | 'd2' | 'd3' | 'd4'

// ── ADAPT 2: this app's dynamic pages ──────────────────────────────────────
// First match wins; the page name is what the hub shows and groups by.
// With a capture group, the captured segment is the account's domain: the
// page is about one account. Without one, the entry only names the page, for
// dynamic segments the generic rule below would keep (a name, a slug).
// The generic rule already turns numbers, uuids, emails and anything with a
// dot into [id].
// No page here is about one account: companies open in panels, not routes.
const PAGES = [
  // heyreach:<n> ids have no dot and would stay one page per campaign.
  { match: /^\/campaigns\/[^/]+$/, page: '/campaigns/[id]' },
  { match: /^\/programs\/[^/]+$/, page: '/programs/[slug]' },
  { match: /^\/sdrs\/[^/]+$/, page: '/sdrs/[name]' },
];

// ── Everything below is identical in every app ─────────────────────────────

const LIMITS = { items: 40, secondsPerRequest: 300, viewsPerItem: 50, events: 25, quantity: 1_000_000, detailChars: 1000 };
const ACTION_RE = /^[a-z][a-z0-9_]{1,47}$/;
const UNIT_RE = /^[a-z][a-z_]{0,23}$/;

/** acme.com from "https://www.Acme.com/pricing"; '' when it isn't a domain. */
export function cleanDomain(value) {
  const d = String(value ?? '').trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
  return d.length <= 253 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : '';
}

/** A path segment that is data rather than a route name. */
function looksLikeId(seg) {
  return /^\d+$/.test(seg) || /^[0-9a-f-]{16,}$/i.test(seg) || seg.includes('@') || seg.includes('.') || seg.length > 40;
}

/** "/calls/acme.com?x=1" -> { page: '/calls/[domain]', account: 'acme.com' }. */
export function normalizePath(raw) {
  let path = String(raw ?? '').split(/[?#]/)[0];
  try { path = decodeURIComponent(path); } catch { /* keep as sent */ }
  path = '/' + path.split('/').filter(Boolean).join('/');
  for (const { match, page } of PAGES) {
    const m = path.match(match);
    if (m) return { page, account: m[1] === undefined ? '' : cleanDomain(m[1]) };
  }
  const page = path.split('/').map(seg => (seg && looksLikeId(seg) ? '[id]' : seg)).join('/') || '/';
  return { page: page.slice(0, 120), account: '' };
}

const toInt = (v, max) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Math.round(Number(v)))) : 0);

/** Beacon items -> one entry per (page, account), merged, capped. The upsert
 *  cannot touch the same row twice in one statement, hence the merge. */
export function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  const merged = new Map();
  for (const it of items.slice(0, LIMITS.items)) {
    const { page, account } = normalizePath(it?.path);
    const key = `${page}\u0000${account}`;
    const row = merged.get(key) || { page, account, seconds: 0, views: 0 };
    row.seconds += toInt(it?.s, LIMITS.secondsPerRequest);
    row.views += toInt(it?.v, LIMITS.viewsPerItem);
    merged.set(key, row);
  }
  const rows = [...merged.values()].filter(r => r.seconds || r.views);
  // A healthy beacon sends at most ~60s a minute; scale anything wild down.
  const total = rows.reduce((n, r) => n + r.seconds, 0);
  if (total > LIMITS.secondsPerRequest) {
    for (const r of rows) r.seconds = Math.floor((r.seconds * LIMITS.secondsPerRequest) / total);
  }
  return rows;
}

/** Actions -> validated rows. A bad action name is dropped with a warning. */
export function cleanEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const e of events.slice(0, LIMITS.events)) {
    const action = String(e?.action ?? '');
    if (!ACTION_RE.test(action)) { console.warn(`hub-usage: dropped action "${action.slice(0, 60)}" (want snake_case)`); continue; }
    const unit = e?.unit == null ? null : String(e.unit);
    let detail = null;
    if (e?.detail && typeof e.detail === 'object' && !Array.isArray(e.detail)) {
      const json = JSON.stringify(e.detail);
      detail = json.length <= LIMITS.detailChars ? json : null;
    }
    out.push({
      action,
      quantity: e?.quantity == null ? 1 : toInt(e.quantity, LIMITS.quantity),
      unit: unit && UNIT_RE.test(unit) ? unit : null,
      account: cleanDomain(e?.account) || null,
      detail,
    });
  }
  return out;
}

const UPSERT_USAGE = `
  INSERT INTO hub_usage_daily (email, app, day, page, account, active_seconds, views)
  SELECT $1, $2, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, t.page, t.account, t.seconds, t.views
    FROM unnest($3::text[], $4::text[], $5::int[], $6::int[]) AS t(page, account, seconds, views)
  ON CONFLICT (email, app, day, page, account) DO UPDATE
     SET active_seconds = hub_usage_daily.active_seconds + EXCLUDED.active_seconds,
         views          = hub_usage_daily.views + EXCLUDED.views,
         last_at        = NOW()`;

const INSERT_ACTIVITY = `
  INSERT INTO hub_activity (email, app, action, quantity, unit, account, detail)
  SELECT $1, $2, t.action, t.quantity, t.unit, t.account, t.detail
    FROM unnest($3::text[], $4::int[], $5::text[], $6::text[], $7::jsonb[]) AS t(action, quantity, unit, account, detail)`;

/** Writes what /api/usage received. Throws on a database error; the route
 *  catches it so the browser never sees one. */
export async function recordUsage(email, body) {
  const who = String(email ?? '').trim().toLowerCase();
  if (!who) return;
  const items = cleanItems(body?.items);
  const events = cleanEvents(body?.events);
  if (!items.length && !events.length) return;

  const client = await pool().connect();
  try {
    await client.query('BEGIN READ WRITE');
    if (items.length) {
      await client.query({
        text: UPSERT_USAGE,
        values: [who, APP, items.map(r => r.page), items.map(r => r.account), items.map(r => r.seconds), items.map(r => r.views)],
      });
    }
    if (events.length) {
      await client.query({
        text: INSERT_ACTIVITY,
        values: [who, APP, events.map(e => e.action), events.map(e => e.quantity), events.map(e => e.unit), events.map(e => e.account), events.map(e => e.detail)],
      });
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Log one action from server code. Never throws, so it can sit next to real
 * work without guarding. Prefer running it after the response:
 *
 *   import { after } from 'next/server';
 *   after(() => logActivity(email, 'upload_accounts', { quantity: rows.length, unit: 'accounts', detail: { file: name } }));
 */
export async function logActivity(email, action, { quantity = 1, unit = null, account = null, detail = null } = {}) {
  try {
    await recordUsage(email, { events: [{ action, quantity, unit, account, detail }] });
  } catch (err) {
    console.error(`hub-usage: "${action}" not logged:`, err.message);
  }
}
