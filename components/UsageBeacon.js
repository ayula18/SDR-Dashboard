'use client';

/**
 * GTM Hub usage tracking: the browser half.
 *
 * CANONICAL COPY: A1_Master Dashboard/integration/UsageBeacon.js. Each
 * dashboard carries an identical copy at components/UsageBeacon.js (D1:
 * src/components/UsageBeacon.tsx, same logic). Change it here first.
 *
 * Mount once, in the root layout: <UsageBeacon /> (calling dashboard:
 * <UsageBeacon idleMinutes={15} />, since people read a script on a call
 * without touching the page).
 *
 * Active time: every 15 seconds, the page you're on gets 15 seconds if this
 * tab is visible and you used it (mouse, keys, scroll, touch) within the idle
 * window. Several open tabs of the same dashboard share one 15-second slot
 * through localStorage, so two tabs never count double.
 *
 * Totals go to /api/usage every minute and when the tab is hidden or closed.
 * Nothing here identifies the person: the server reads the session.
 *
 * trackUsage(action, { quantity, unit, account, detail }) records something
 * only the browser sees, such as copying a phone number. Server-side actions
 * use logActivity() from lib/hub-usage.js instead.
 */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const ENDPOINT = '/api/usage';
const TICK_MS = 15_000;
const FLUSH_MS = 60_000;
const SLOT_KEY = 'gtm-hub-usage-slot';
const SKIP = /^\/(login|auth)(\/|$)/;

const pending = { pages: new Map(), events: [] };
let current = null;
let disabled = false;
let soon = null;

function bump(path, seconds, views) {
  if (!path) return;
  const p = pending.pages.get(path) || { s: 0, v: 0 };
  p.s += seconds;
  p.v += views;
  pending.pages.set(path, p);
}

function flush(leaving) {
  if (soon) { clearTimeout(soon); soon = null; }
  const items = [...pending.pages].map(([path, { s, v }]) => ({ path, s, v }));
  const events = pending.events.splice(0);
  pending.pages.clear();
  if (disabled || (!items.length && !events.length)) return;

  const json = JSON.stringify({ items, events });
  if (leaving && typeof navigator.sendBeacon === 'function') {
    navigator.sendBeacon(ENDPOINT, new Blob([json], { type: 'application/json' }));
    return;
  }
  fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: json, keepalive: true, credentials: 'same-origin' })
    // Signed out (401), not allowed (403) or no route (404): stop for this page load.
    .then(r => { if (r.status === 401 || r.status === 403 || r.status === 404) disabled = true; })
    .catch(() => {});
}

/** Record something the person did that the server never sees. */
export function trackUsage(action, { quantity = 1, unit = null, account = null, detail = null } = {}) {
  if (typeof window === 'undefined' || disabled) return;
  pending.events.push({ action, quantity, unit, account, detail });
  if (pending.events.length >= 20) flush(false);
  else if (!soon) soon = setTimeout(() => flush(false), 3000);
}

/** True if this tab gets the current 15-second slot (no other tab has it). */
function claimSlot() {
  const slot = String(Math.floor(Date.now() / TICK_MS));
  try {
    if (localStorage.getItem(SLOT_KEY) === slot) return false;
    localStorage.setItem(SLOT_KEY, slot);
  } catch { /* storage blocked: count this tab anyway */ }
  return true;
}

export default function UsageBeacon({ idleMinutes = 5 }) {
  const pathname = usePathname();

  useEffect(() => {
    current = pathname && !SKIP.test(pathname) ? pathname : null;
    if (current) bump(current, 0, 1);
  }, [pathname]);

  useEffect(() => {
    const idleMs = idleMinutes * 60_000;
    let lastInput = Date.now();
    const onInput = () => { lastInput = Date.now(); };
    const inputs = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'];
    for (const e of inputs) window.addEventListener(e, onInput, { passive: true, capture: true });

    const tick = setInterval(() => {
      if (!current || document.visibilityState !== 'visible') return;
      if (Date.now() - lastInput > idleMs) return;
      if (claimSlot()) bump(current, TICK_MS / 1000, 0);
    }, TICK_MS);
    const flusher = setInterval(() => flush(false), FLUSH_MS);
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(true); };
    const onLeave = () => flush(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);

    return () => {
      for (const e of inputs) window.removeEventListener(e, onInput, { capture: true });
      clearInterval(tick);
      clearInterval(flusher);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeave);
      flush(false);
    };
  }, [idleMinutes]);

  return null;
}
