const { createClient } = require('@supabase/supabase-js');
const env = require('./env');

let supabaseAdmin = null;
let supabaseChannelCache = new Map();

function getSupabaseAdmin() {
  if (!env.SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY)) {
    return null;
  }
  if (!supabaseAdmin) {
    supabaseAdmin = createClient(
      env.SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
  }
  return supabaseAdmin;
}

/**
 * Optionally mirrors authoritative auction events to Supabase Realtime Broadcast
 * when Supabase credentials are configured in environment variables.
 */
async function broadcastSupabaseEvent(roomCode, eventName, payload) {
  const client = getSupabaseAdmin();
  if (!client) return;
  try {
    let channel = supabaseChannelCache.get(roomCode);
    if (!channel) {
      channel = client.channel(`auction:${roomCode}`);
      supabaseChannelCache.set(roomCode, channel);
    }
    await channel.send({
      type: 'broadcast',
      event: eventName,
      payload,
    });
  } catch {
    // Non-fatal: Socket.IO remains primary real-time transport
  }
}

module.exports = {
  getSupabaseAdmin,
  broadcastSupabaseEvent,
};
