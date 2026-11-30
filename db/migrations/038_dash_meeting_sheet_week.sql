-- ═══════════════════════════════════════════════════════════════════════════
-- The week the meetings audit sheet gives each of its rows ("Week": "ws 23 Nov 2026").
--
-- WHY: Ayush, 2026-11-30: "believe hubspot form and the meetings sheets", and
-- "ws 23 nov means the previous dates to 23 so its 16-22 only". The sheet has no
-- booking date, so its meetings were dated by a booking time another source recorded
-- (a HubSpot meeting object's creation, which can be months old) or by the day they
-- happen. Teleport (sheet: ws 16 Nov) and Rewind (sheet: ws 23 Nov) landed in 23-29 Nov.
-- dash_v_meetings (900) now takes the week a meeting was booked from this column.
--
-- Filled by meetings-sheet on its next run (Monday of the label, as a date).
--
-- ┌─────────────────────────────────────────────────────────────────────────┐
-- │ ADDITIVE. Only adds a column to a dash_* table.                         │
-- └─────────────────────────────────────────────────────────────────────────┘
-- IDEMPOTENT — safe to run multiple times.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE dash_meetings ADD COLUMN IF NOT EXISTS sheet_week DATE;
