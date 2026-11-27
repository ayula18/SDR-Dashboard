import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSnapshot, isNewOutreach, METRICS, snapshotTeams } from '../lib/metrics/snapshot.js';
import { segmentGroups } from '../lib/metrics/funnel.js';

// Snapshot View (Ayush, 2026-11-17): the 13 Nov SDR weekly report's layout, calls added.

test('no segments and no calls connected (Ayush, 2026-11-17)', () => {
  assert.deepEqual(METRICS, ['emails', 'invites', 'callsMade', 'conversations', 'positiveNew', 'positiveOld', 'meetingsNew', 'meetingsOld']);
});

test('new outreach only where the first touch is inside the dates; a call is its own touch', () => {
  const from = '2026-11-09';
  assert.ok(isNewOutreach({ channel: 'email', firstTouch: '2026-11-12T10:00:00Z', from }), 'Rama, Virtuozzo: first emailed 12 Nov');
  assert.ok(!isNewOutreach({ channel: 'email', firstTouch: '2026-09-24T10:00:00Z', from }), 'Akhil, Tenstorrent: first emailed 24 Sep');
  assert.ok(!isNewOutreach({ channel: 'linkedin', firstTouch: null, from }), 'no touch to show is not claimed as new');
  assert.ok(isNewOutreach({ channel: 'call', firstTouch: null, from }), 'a call positive or meeting is the call\'s own');
  assert.ok(!isNewOutreach({ channel: 'call', firstTouch: '2026-10-01T00:00:00Z', from }), 'unless the company was emailed before');
});

test('a row per person, then everyone together, results split by when the outreach began', () => {
  const rows = buildSnapshot({
    people: ['Akhil', 'Pranesh'],
    from: '2026-11-09',
    emails: [{ sdr: 'Akhil', n: 5 }, { sdr: 'Suman', n: 9 }],
    invites: [{ sdr: 'Akhil', n: 3 }],
    calls: [{ sdr: 'Pranesh', made: 10, conversations: 1 }],
    positives: [{ sdr: 'Akhil', domain: 'b.com', channel: 'email', n: 1 }, { sdr: 'Pranesh', domain: null, channel: 'call', n: 1 }],
    meetings: [{ sdr: 'Akhil', domain: 'b.com', outreachChannel: 'email', share: 1 }],
    firstTouch: new Map([['Akhil|b.com', '2026-09-24T00:00:00Z']]),
  });
  assert.deepEqual(rows.map(r => r.person), ['Akhil', 'Pranesh', 'All 2'], 'someone not shown (Suman) is left out');
  const [akhil, pranesh, all] = rows;
  assert.deepEqual([akhil.emails, akhil.invites, akhil.positiveOld, akhil.meetingsOld], [5, 3, 1, 1], 'reached in September: old outreach');
  assert.deepEqual([pranesh.callsMade, pranesh.conversations, pranesh.positiveNew], [10, 1, 1], 'a call positive is the call\'s own');
  assert.ok(all.total);
  assert.deepEqual([all.emails, all.invites, all.callsMade, all.positiveNew + all.positiveOld, all.meetingsNew + all.meetingsOld], [5, 3, 10, 2, 1]);
  assert.ok(!('segment' in all), 'no segment anywhere');
});

// Ayush, 2026-11-27: "give me this toggle at all the pages".
test('SMB & E&C: each team is the sum of its people, and the teams add up to everyone', () => {
  const people = ['Ahmed', 'Akhil', 'Dheeraj', 'Pranesh'];
  const rows = buildSnapshot({
    people,
    emails: [{ sdr: 'Ahmed', n: 10 }, { sdr: 'Akhil', n: 5 }, { sdr: 'Dheeraj', n: 7 }],
    calls: [{ sdr: 'Pranesh', made: 100, conversations: 3 }, { sdr: 'Ahmed', made: 20, conversations: 1 }],
    from: '2026-11-23',
  });
  const groups = segmentGroups([
    { name: 'Ahmed', segment: 'enc' }, { name: 'Akhil', segment: 'enc' }, { name: 'Dheeraj', segment: 'smb' }, { name: 'Pranesh', segment: 'smb' },
  ]);
  const teams = snapshotTeams(rows, groups);
  assert.deepEqual(teams.map(t => [t.label, t.emails, t.callsMade, t.conversations]), [['E&C', 15, 20, 1], ['SMB', 7, 100, 3]]);
  const all = rows.find(r => r.total);
  for (const k of METRICS) assert.equal(teams.reduce((a, t) => a + t[k], 0), all[k], k);
});

test('the By SDR | SMB & E&C toggle is in the controls every page shares', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const controls = read('components/views/periods.js');
  const bar = controls.slice(controls.indexOf('export function PageControls'), controls.indexOf('export function useScrollToLatest'));
  assert.match(bar, /settings\.setByTeam\(true\)/);
  assert.doesNotMatch(bar, /withTeams/, 'not one page only');
  for (const view of ['OverviewView', 'SdrMetricsView', 'SnapshotView']) {
    const source = read(`components/views/${view}.js`);
    assert.match(source, /<PageControls /, view);
    assert.match(source, /byTeam/, `${view} reads the toggle`);
  }
});
