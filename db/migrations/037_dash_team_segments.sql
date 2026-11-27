-- SMB and E&C (Ayush, 2026-11-27: "let me tell you who is assigned where and based on that you
-- need to show the data combined with these people"):
--   E&C  Muni, Ahmed, Akhil, Yashika
--   SMB  Garima, Dheeraj, Harshini, Pranesh, Rama
-- and "now everyone is calling and sending emails and linkeidns so we need to capture all for
-- everyone": the nine are SDRs on every channel. The caller role (034: calls only, no
-- campaigns) is gone. Pranesh runs an Instantly campaign since 24 Nov, and the two meetings
-- Yashika booked as a "caller" were email conversations from Ahmed's and Akhil's campaigns
-- (the HubSpot form shows them; rehearsed read-only on 2026-11-27: those two moved from call
-- to email, nothing else changed).
--
-- `segment` is the team a person is assigned to, enc | smb; NULL for everyone else. It only
-- groups people on SDR Detailed - Metrics; who counts where is unchanged.
ALTER TABLE dash_team ADD COLUMN IF NOT EXISTS segment TEXT CHECK (segment IN ('enc', 'smb'));

-- Garima was not on the team list, so her Nooks calls (garima@reo.dev, 104 in October)
-- counted for nobody and a meeting naming her would not be an SDR meeting.
INSERT INTO dash_team (name, role, email, color) VALUES ('Garima', 'sdr', 'garima@reo.dev', '#10b981')
ON CONFLICT (name) DO UPDATE SET role = 'sdr', email = COALESCE(dash_team.email, EXCLUDED.email), updated_at = NOW();

-- Three rows (Muni sdr_extra, Pranesh and Yashika caller); checked read-only before writing this.
UPDATE dash_team SET role = 'sdr', updated_at = NOW()
 WHERE name IN ('Muni', 'Pranesh', 'Yashika') AND role <> 'sdr';

UPDATE dash_team SET segment = 'enc', updated_at = NOW()
 WHERE name IN ('Muni', 'Ahmed', 'Akhil', 'Yashika') AND segment IS DISTINCT FROM 'enc';
UPDATE dash_team SET segment = 'smb', updated_at = NOW()
 WHERE name IN ('Garima', 'Dheeraj', 'Harshini', 'Pranesh', 'Rama') AND segment IS DISTINCT FROM 'smb';
