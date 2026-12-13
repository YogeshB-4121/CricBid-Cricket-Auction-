-- CricBid Arena — Supabase Row Level Security (RLS) Policies
-- Apply this migration in Supabase SQL Editor or via migration pipeline.
-- Note: The backend uses the service_role / direct postgres connection for authoritative transactions,
-- while RLS prevents direct anon/public Supabase REST API access to sensitive credentials, hashes, or cross-team writes.

ALTER TABLE auction_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE captains ENABLE ROW LEVEL SECURITY;
ALTER TABLE players ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_player_pool ENABLE ROW LEVEL SECURITY;
ALTER TABLE bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_squads ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE spectators ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_events ENABLE ROW LEVEL SECURITY;

-- Deny direct anon access to captains (protects credential_hash & invite_token)
DROP POLICY IF EXISTS captains_no_anon_select ON captains;
CREATE POLICY captains_no_anon_select ON captains
  FOR SELECT TO anon USING (false);

-- Allow read-only public viewing of non-sensitive auction state only through authenticated/service paths;
-- Keep direct writes locked down to service_role only.
DROP POLICY IF EXISTS rooms_public_read ON auction_rooms;
CREATE POLICY rooms_public_read ON auction_rooms
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS teams_public_read ON teams;
CREATE POLICY teams_public_read ON teams
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS players_public_read ON players;
CREATE POLICY players_public_read ON players
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS pool_public_read ON auction_player_pool;
CREATE POLICY pool_public_read ON auction_player_pool
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS bids_public_read ON bids;
CREATE POLICY bids_public_read ON bids
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS squads_public_read ON team_squads;
CREATE POLICY squads_public_read ON team_squads
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS results_public_read ON auction_results;
CREATE POLICY results_public_read ON auction_results
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS events_public_read ON auction_events;
CREATE POLICY events_public_read ON auction_events
  FOR SELECT TO anon, authenticated USING (true);
