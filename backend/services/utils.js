const crypto = require('crypto');

const PLAYER_ROLES = ['Batter', 'Bowler', 'All-Rounder', 'Batter-Wicketkeeper'];
const STARTING_PURSE_LAKHS = 10000; // ₹100 Crore = 10,000 Lakhs
const DEFAULT_BID_PROGRESSION_LAKHS = [20, 25, 30, 40, 50, 75, 100, 125, 150, 175, 200];

function generateUuid() {
  return crypto.randomUUID();
}

function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'CB';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function generateToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashCredentialLookup(credential) {
  return crypto.createHash('sha256').update(String(credential || '').trim()).digest('hex');
}

function normalizePlayerName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function sanitizeText(value, maxLen = 500) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeColor(hex) {
  const clean = String(hex || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toLowerCase() : '#10b981';
}

function makeShortCode(teamName) {
  const words = String(teamName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'TM';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 4)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function formatLakhs(lakhs) {
  const n = Number(lakhs || 0);
  if (n >= 100) {
    const cr = n / 100;
    const formatted = Number.isInteger(cr) ? String(cr) : cr.toFixed(2).replace(/\.?0+$/, '');
    return `₹${formatted} Cr`;
  }
  return `₹${n} Lakhs`;
}

function parseBidProgression(raw) {
  let list = DEFAULT_BID_PROGRESSION_LAKHS;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(',').map((s) => Number(s.trim()));
    }
  }
  const cleaned = [...new Set(list.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= 5 && n <= 10000))]
    .sort((a, b) => a - b);
  return cleaned.length > 0 ? cleaned : DEFAULT_BID_PROGRESSION_LAKHS;
}

/**
 * Computes minimum valid next bid in Lakhs.
 * - First bid starts at player's basePriceLakhs.
 * - Subsequent bids step along the host-configured progression ladder,
 *   or increment by +25L (<= 500L) / +50L (> 500L) once past the top of the ladder.
 */
function computeMinNextBidLakhs(currentHighestLakhs, basePriceLakhs, progressionRaw) {
  if (currentHighestLakhs === null || currentHighestLakhs === undefined) {
    return Number(basePriceLakhs);
  }
  const current = Number(currentHighestLakhs);
  const ladder = parseBidProgression(progressionRaw);
  for (const step of ladder) {
    if (step > current) {
      return step;
    }
  }
  const topStep = current < 500 ? 25 : 50;
  return current + topStep;
}

module.exports = {
  PLAYER_ROLES,
  STARTING_PURSE_LAKHS,
  DEFAULT_BID_PROGRESSION_LAKHS,
  generateUuid,
  generateRoomCode,
  generateToken,
  hashCredentialLookup,
  normalizePlayerName,
  sanitizeText,
  sanitizeColor,
  makeShortCode,
  formatLakhs,
  parseBidProgression,
  computeMinNextBidLakhs,
};
