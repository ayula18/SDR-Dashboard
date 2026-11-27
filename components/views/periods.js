'use client';

import { useEffect, useRef } from 'react';
import { fmtDateRange, fmtDateTime, fmtInt, fmtPeriod } from '@/lib/client/format';
import { useDashboard } from '@/lib/client/dashboard-context';
import { useFilters } from '@/lib/client/use-filters';
import { MONTHS } from '@/lib/outreach/dates';
import { RangePicker } from '../ui/FilterBar';
import MultiSelect from '../ui/MultiSelect';
import { DEFS } from './definitions';
import { ComparisonButtons, FUNNEL, RATES, metricLabel } from './funnel';

/**
 * What the period pages share, the Overview and SDR Detailed - Metrics: a column per day,
 * week or month (`periodColumns` on the server, `/api/metrics/funnel`), one set of
 * controls above them all, and the same headings, shading and wording, so the two pages
 * read alike and cannot drift apart.
 */

/** Who every table's numbers add up: the SDRs, the same people on every channel (shownSdrs in lib/metrics/funnel.js). */
export const PEOPLE = { one: 'SDR', many: 'SDRs' };
const GRAINS = ['day', 'week', 'month'];
const UNIT = { day: 'day', week: 'week', month: 'month' };
// What the range menu calls "no dates picked": the server's last full periods (WINDOW in lib/metrics/funnel.js).
const LATEST = { day: 'Last 28 days', week: 'Last 12 full weeks', month: 'Last 12 full months' };
const RUNNING = ['today', 'wtd', 'mtd'];

// Lines between a table's blocks: a thick one above a number's Total, a thin one above each team.
export const BLOCK = 'inset 0 2px 0 var(--border)';
export const TEAM_LINE = 'inset 0 1px 0 var(--border)';
export const rowLine = r => (r.kind === 'total' ? BLOCK : r.kind === 'team' ? TEAM_LINE : null);

/**
 * One number's rows in a period table, from a `/api/metrics/funnel` answer: its Total, then
 * with SMB & E&C on (`byTeam`; Ayush, 2026-11-27: "show the data combined with these
 * people", then "give me this toggle at all the pages") each team's total, E&C then SMB
 * (`segments`, summed on the server so a team's rates come from its sums), and with
 * `people` each person, under their team when teams are on. `names` is who a count's list
 * opens for.
 */
export function periodRows(data, m, { byTeam = false, people = false } = {}) {
  const total = { id: m.key, metric: m, kind: 'total', label: 'Total', names: data.sdrs.map(p => p.name), numbers: data.team };
  const person = (p, depth) => ({ id: `${m.key}|${p.name}`, metric: m, kind: 'person', label: p.name, names: [p.name], numbers: p.rows, depth });
  if (!byTeam) return [total, ...(people ? data.sdrs.map(p => person(p, 1)) : [])];
  return [total, ...data.segments.flatMap(g => [
    { id: `${m.key}|team:${g.key}`, metric: m, kind: 'team', label: g.label, names: g.names, numbers: g.rows, depth: 1 },
    ...(people ? data.sdrs.filter(p => g.names.includes(p.name)).map(p => person(p, 2)) : []),
  ])];
}

/** A row's name: the number (with "· Total" where other rows sit under it), a team with its size, or a person, indented. */
export function rowLabel(r, { bare = false } = {}) {
  if (r.kind === 'total') {
    return bare
      ? <span className="dt-hint" title={r.metric.hint}>{metricLabel(r.metric)}</span>
      : <span className="dt-hint" title={r.metric.hint}><strong>{metricLabel(r.metric)}</strong> <span className="muted">· Total</span></span>;
  }
  if (r.kind === 'team') return <span style={{ paddingLeft: 16 }}><strong>{r.label}</strong> <span className="muted">· {fmtInt(r.names.length)} {r.names.length === 1 ? PEOPLE.one : PEOPLE.many}</span></span>;
  return <span style={{ paddingLeft: 16 * r.depth }}>{r.label}</span>;
}

/** Who a row's count is about, in words: everyone shown, a team with its people, or one person. */
export const rowWho = (r, everyone) => (r.kind === 'total' ? everyone : r.kind === 'team' ? `${r.label} (${andList(r.names)})` : r.label);

/** "by team: E&C (Ahmed, Akhil, Muni and Yashika) and SMB (…)", for a subtitle; nothing with teams off. */
export const teamsPhrase = (data, byTeam) => (byTeam && data?.segments?.length
  ? `, by team: ${andList(data.segments.map(g => `${g.label} (${andList(g.names)})`))}`
  : '');

/** A channel's rows: the counts, then the rates. */
export const channelMetrics = channel => [...FUNNEL[channel].filter(m => m.board), ...RATES[channel]];

export const andList = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** "8–12 Jul", "28 Jun – 3 Jul", "17 Nov". */
export function span(from, to) {
  const day = iso => `${Number(iso.slice(8, 10))}`;
  const month = iso => MONTHS[Number(iso.slice(5, 7)) - 1];
  if (from === to) return `${day(from)} ${month(from)}`;
  return month(from) === month(to) ? `${day(from)}–${day(to)} ${month(to)}` : `${day(from)} ${month(from)} – ${day(to)} ${month(to)}`;
}

/** A column's heading and what hovering it says; `readAt` is when the channel was last read. */
export function heading(grain, c, readAt) {
  if (c.kind === 'today') return { label: 'Today (so far)', hint: `${fmtPeriod('day', c.period, { long: true })} so far: what was read by ${fmtDateTime(readAt)}, your time. Days are UTC, so today ends at 05:30 IST.` };
  if (c.kind === 'wtd') return { label: `WTD (${span(c.from, c.to)})`, hint: 'Week to date: this week so far, still running' };
  if (c.kind === 'mtd') return { label: `MTD (${span(c.from, c.to)})`, hint: 'Month to date: this month so far, still running' };
  const name = fmtPeriod(grain, c.period, { long: true });
  if (c.kind === 'part') return { label: span(c.from, c.to), hint: `${name}, only the days inside the dates picked` };
  return { label: fmtPeriod(grain, c.period, { long: grain === 'day' }), hint: c.weekend ? `${name}: ${DEFS.weekend}` : name };
}

/** A column in words, for the list a count opens: "Week of 6 Jul, 8–12 Jul", "Month to date, 1–17 Nov". */
export function columnName(grain, c) {
  if (c.kind === 'today') return `Today so far, ${span(c.from, c.to)}`;
  if (c.kind === 'wtd' || c.kind === 'mtd') return `${c.kind === 'wtd' ? 'Week' : 'Month'} to date, ${span(c.from, c.to)}`;
  const name = fmtPeriod(grain, c.period, { long: true });
  return c.kind === 'part' ? `${name}, ${span(c.from, c.to)}` : name;
}

/**
 * Which columns are whole periods on the colour scale (not a Saturday or Sunday in DoD:
 * `weekend` from periodColumns), periods (whole or cut short) and the running one.
 */
export function columnKinds(columns) {
  const at = test => columns.flatMap((c, i) => (test(c) ? [i] : []));
  return {
    whole: at(c => c.kind === 'full' && !c.weekend),
    periods: at(c => c.kind === 'full' || c.kind === 'part'),
    running: columns.findIndex(c => RUNNING.includes(c.kind)),
  };
}

/**
 * One row's colour scale, as an Excel colour scale does it (Ayush, 2026-11-10: "a heatmap
 * sort of with soft pastel colors just like our excel"): its lowest value lightest, its
 * highest deepest. Rows never share a scale, since emails, counts and rates are different
 * sizes. Only whole periods are on the scale: a period the dates cut short, or today, WTD
 * or MTD still running, would read as a bad one, and so would a weekend day in DoD.
 * Nothing to tell apart, or a missing rate, stays unshaded.
 */
export function shadeScale(values) {
  const known = values.filter(v => v != null);
  const min = Math.min(...known);
  const max = Math.max(...known);
  return v => (v == null || !(max > min) ? undefined : { '--heat': ((v - min) / (max - min)).toFixed(3) });
}

/** "a column per week: the last 12 full weeks, oldest on the left. Then WTD, …", the columns in words. */
export function columnsPhrase({ grain, columns, picked, readAt }) {
  const unit = UNIT[grain];
  const { periods, running } = columnKinds(columns);
  const shown = periods.map(i => columns[i]);
  let text = `a column per ${unit}`;
  if (!picked) text += `: the last ${fmtInt(shown.length)} full ${unit}s, oldest on the left.`;
  else if (shown.length) text += `, ${fmtDateRange(shown[0].from, shown[shown.length - 1].to)}, oldest on the left.`;
  else text += '. No whole one has ended in these dates yet.';
  if (shown.some(c => c.kind === 'part')) text += ` A ${unit} the dates cut short counts only its days inside them.`;
  if (running >= 0) {
    const phrase = { today: 'today so far', wtd: 'WTD, this week so far', mtd: 'MTD, this month so far' }[columns[running].kind];
    text += ` Then ${phrase}, unshaded while it runs${readAt ? `, as read by ${fmtDateTime(readAt)}` : ''}.`;
  }
  if (grain === 'day') text += ` ${DEFS.days}`;
  return text;
}

/**
 * The page's one set of controls, shared by every table on it (Ayush, 2026-11-17: "i want
 * to see same data across all 3 cards so that i can compare. so give me a main buttons
 * only"), kept in the URL so a link opens the same view: `view`, and `sdr` and the dates
 * under the names every page uses. `defaultGrain` is the view with nothing in the URL.
 */
export function usePageSettings(defaultGrain = 'day') {
  const { get, setParams } = useFilters();
  const view = get('view');
  const grain = GRAINS.includes(view) ? view : defaultGrain;
  const sdr = get('sdr');
  const dates = { range: get('range') || null, from: get('from') || null, to: get('to') || null };
  return {
    grain,
    sdr,
    dates,
    picked: Boolean(dates.from || dates.range),
    // SMB & E&C: the people grouped by team, each team's total above its people (`by=team`).
    byTeam: get('by') === 'team',
    setGrain: next => setParams({ view: next === defaultGrain ? null : next }),
    setByTeam: on => setParams({ by: on ? 'team' : null }),
    setSdr: names => setParams({ sdr: names.join(',') }),
    setDates: ({ range, from, to }) => setParams({ range, from, to }),
  };
}

/** What `/api/metrics/funnel` is asked for one channel's table under these settings. */
export const funnelQuery = ({ grain, sdr, dates }, channel) => ({
  grain,
  channel,
  toDate: 1,
  ...(sdr ? { sdr } : {}),
  ...(dates.from ? { from: dates.from, to: dates.to } : dates.range ? { range: dates.range } : {}),
});

/**
 * DoD / WoW / MoM, who, and dates, once, above the tables ("DOD WOW MOM and then, sdr picking
 * option and then custom range and thats it"), and By SDR | SMB & E&C on every page that
 * has them (Ayush, 2026-11-27: "i need one more button as SMB & E&C here", then "give me
 * this toggle at all the pages"). Snapshot View has no periods: `withGrain` false, and
 * `emptyLabel` names its default dates.
 */
export function PageControls({ settings, withGrain = true, emptyLabel = null }) {
  const { meta } = useDashboard();
  return (
    <div className="filters" role="group" aria-label="What every table shows">
      {withGrain && <ComparisonButtons value={settings.grain} onChange={settings.setGrain} />}
      <div className="segmented" role="group" aria-label="Rows">
        <button type="button" aria-pressed={!settings.byTeam} title="The SDRs together, and one by one where the page lists them" onClick={() => settings.setByTeam(false)}>
          By SDR
        </button>
        <button type="button" aria-pressed={settings.byTeam} title="E&C and SMB added up, a row each, above their SDRs where the page lists them" onClick={() => settings.setByTeam(true)}>
          SMB &amp; E&amp;C
        </button>
      </div>
      <MultiSelect
        label="People"
        allLabel="All SDRs"
        options={(meta?.sdrs || []).map(s => s.name)}
        value={settings.sdr ? settings.sdr.split(',').filter(Boolean) : []}
        onChange={settings.setSdr}
      />
      <RangePicker value={settings.dates} onChange={settings.setDates} emptyLabel={emptyLabel || LATEST[settings.grain]} />
    </div>
  );
}

/** Many columns run wider than the card: open on the latest, the names column held in place. */
export function useScrollToLatest(data) {
  const scroller = useRef(null);
  useEffect(() => {
    const el = scroller.current?.querySelector('.dt-scroll');
    if (el) el.scrollLeft = el.scrollWidth;
  }, [data]);
  return scroller;
}
