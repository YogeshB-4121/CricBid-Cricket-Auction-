-- CricBid Arena — PostgreSQL / Supabase Initial Schema Migration
-- Covers all 10 required relational tables with foreign keys, constraints, and indexes.

CREATE TABLE IF NOT EXISTS auction_rooms (
  id UUID PRIMARY KEY,
  room_code VARCHAR(16) UNIQUE NOT NULL,
  room_name VARCHAR(120) NOT NULL,
  host_name VARCHAR(100) NOT NULL,
  host_passcode_hash TEXT NOT NULL,
  auction_status VARCHAR(32) NOT NULL DEFAULT 'setup'
    CHECK (auction_status IN (
      'setup', 'teams_confirmed', 'registration_open',
      'registration_locked', 'lobby', 'live', 'paused', 'completed'
    )),
  number_of_teams INTEGER NOT NULL CHECK (number_of_teams BETWEEN 2 AND 20),
  starting_purse_lakhs BIGINT NOT NULL DEFAULT 10000 CHECK (starting_purse_lakhs > 0),
  bid_timer_seconds INTEGER NOT NULL DEFAULT 15 CHECK (bid_timer_seconds BETWEEN 5 AND 120),
  bid_increments_json JSONB NOT NULL DEFAULT '[20, 25, 30, 40, 50, 75, 100, 125, 150, 200]'::jsonb,
  auto_confirm_on_timer BOOLEAN NOT NULL DEFAULT true,
  registration_locked BOOLEAN NOT NULL DEFAULT false,
  teams_confirmed BOOLEAN NOT NULL DEFAULT false,
  spectator_link_token VARCHAR(64) UNIQUE NOT NULL,
  current_player_id UUID NULL,
  current_highest_bid_lakhs BIGINT NULL CHECK (current_highest_bid_lakhs IS NULL OR current_highest_bid_lakhs > 0),
  current_leading_team_id UUID NULL,
  current_leading_captain_id UUID NULL,
  timer_ends_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS teams (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  team_name VARCHAR(100) NOT NULL,
  team_short_code VARCHAR(12) NOT NULL,
  team_color VARCHAR(16) NOT NULL DEFAULT '#10b981',
  team_logo_url TEXT NULL,
  captain_id UUID NULL,
  starting_purse_lakhs BIGINT NOT NULL DEFAULT 10000 CHECK (starting_purse_lakhs > 0),
  remaining_purse_lakhs BIGINT NOT NULL DEFAULT 10000 CHECK (remaining_purse_lakhs >= 0),
  total_spending_lakhs BIGINT NOT NULL DEFAULT 0 CHECK (total_spending_lakhs >= 0),
  players_purchased_count INTEGER NOT NULL DEFAULT 0 CHECK (players_purchased_count >= 0),
  team_order INTEGER NOT NULL DEFAULT 1,
  share_token VARCHAR(64) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auction_room_id, team_name)
);

CREATE TABLE IF NOT EXISTS captains (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  team_id UUID NOT NULL UNIQUE REFERENCES teams(id) ON DELETE CASCADE,
  captain_name VARCHAR(100) NOT NULL,
  username VARCHAR(64) NOT NULL,
  credential_hash TEXT NOT NULL,
  credential_lookup_hash TEXT NULL,
  invite_token VARCHAR(64) UNIQUE NOT NULL,
  last_active_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auction_room_id, username)
);

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  player_name VARCHAR(120) NOT NULL,
  normalized_name VARCHAR(120) NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('Batter', 'Bowler', 'All-Rounder', 'Batter-Wicketkeeper')),
  base_price_lakhs BIGINT NOT NULL CHECK (base_price_lakhs >= 5 AND base_price_lakhs <= 10000),
  photo_url TEXT NULL,
  nationality VARCHAR(64) NULL,
  age INTEGER NULL CHECK (age IS NULL OR (age BETWEEN 14 AND 65)),
  description TEXT NULL,
  registered_by_captain_id UUID NULL REFERENCES captains(id) ON DELETE SET NULL,
  registered_for_team_id UUID NULL REFERENCES teams(id) ON DELETE SET NULL,
  auction_status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (auction_status IN ('pending', 'live', 'sold', 'unsold')),
  sold_price_lakhs BIGINT NULL CHECK (sold_price_lakhs IS NULL OR sold_price_lakhs >= 0),
  sold_to_team_id UUID NULL REFERENCES teams(id) ON DELETE SET NULL,
  sold_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auction_room_id, normalized_name)
);

CREATE TABLE IF NOT EXISTS auction_player_pool (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  player_id UUID NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  auction_order INTEGER NOT NULL,
  pool_status VARCHAR(24) NOT NULL DEFAULT 'queued'
    CHECK (pool_status IN ('queued', 'active', 'sold', 'unsold')),
  round_number INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bids (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  captain_id UUID NOT NULL REFERENCES captains(id) ON DELETE CASCADE,
  bid_amount_lakhs BIGINT NOT NULL CHECK (bid_amount_lakhs > 0),
  is_valid BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_squads (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id UUID NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
  purchase_price_lakhs BIGINT NOT NULL CHECK (purchase_price_lakhs > 0),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auction_results (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL UNIQUE REFERENCES auction_rooms(id) ON DELETE CASCADE,
  total_players INTEGER NOT NULL DEFAULT 0,
  total_sold INTEGER NOT NULL DEFAULT 0,
  total_unsold INTEGER NOT NULL DEFAULT 0,
  highest_priced_player_id UUID NULL REFERENCES players(id) ON DELETE SET NULL,
  highest_price_lakhs BIGINT NULL,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spectators (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  spectator_session_id VARCHAR(64) NOT NULL,
  display_label VARCHAR(64) NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auction_room_id, spectator_session_id)
);

CREATE TABLE IF NOT EXISTS auction_events (
  id UUID PRIMARY KEY,
  auction_room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  event_type VARCHAR(48) NOT NULL,
  actor_role VARCHAR(24) NOT NULL,
  actor_id UUID NULL,
  player_id UUID NULL REFERENCES players(id) ON DELETE SET NULL,
  team_id UUID NULL REFERENCES teams(id) ON DELETE SET NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent column updates for existing databases
ALTER TABLE teams ADD COLUMN IF NOT EXISTS team_order INTEGER NOT NULL DEFAULT 1;
ALTER TABLE players ALTER COLUMN registered_by_captain_id DROP NOT NULL;
ALTER TABLE players ALTER COLUMN registered_for_team_id DROP NOT NULL;
ALTER TABLE captains ADD COLUMN IF NOT EXISTS credential_lookup_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_captains_cred_lookup ON captains(credential_lookup_hash) WHERE credential_lookup_hash IS NOT NULL;

-- Indexes for fast lookups & real-time auction queries
CREATE INDEX IF NOT EXISTS idx_auction_rooms_code ON auction_rooms(room_code);
CREATE INDEX IF NOT EXISTS idx_teams_room ON teams(auction_room_id);
CREATE INDEX IF NOT EXISTS idx_captains_room ON captains(auction_room_id);
CREATE INDEX IF NOT EXISTS idx_captains_invite ON captains(invite_token);
CREATE INDEX IF NOT EXISTS idx_players_room_status ON players(auction_room_id, auction_status);
CREATE INDEX IF NOT EXISTS idx_players_team_reg ON players(registered_for_team_id);
CREATE INDEX IF NOT EXISTS idx_pool_room_order ON auction_player_pool(auction_room_id, auction_order);
CREATE INDEX IF NOT EXISTS idx_bids_room_player_time ON bids(auction_room_id, player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_squads_room_team ON team_squads(auction_room_id, team_id);
CREATE INDEX IF NOT EXISTS idx_events_room_time ON auction_events(auction_room_id, created_at DESC);
