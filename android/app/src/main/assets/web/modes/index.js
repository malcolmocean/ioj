// modes/index.js — Mode registry and routing

import viz from './viz.js';
import draft from './draft.js';

const modes = { viz, draft };
const DEFAULT_MODE = 'viz';

/**
 * Parse the URL hash to extract mode and session ID.
 * Expected format: #mode:sessionId (e.g. #viz:abc123)
 * Returns { mode: configObject, sessionId: string }
 * If hash is missing or invalid, returns null (signal: needs redirect).
 */
export function parseRoute() {
  const hash = window.location.hash.slice(1); // remove #
  if (!hash) return null;

  const colonIndex = hash.indexOf(':');
  if (colonIndex === -1) {
    // Just a mode name with no session ID (e.g. #draft)
    if (modes[hash]) return { mode: modes[hash], sessionId: null };
    return null;
  }

  const modeId = hash.substring(0, colonIndex);
  const sessionId = hash.substring(colonIndex + 1);

  if (!modes[modeId] || !sessionId) return null;

  return { mode: modes[modeId], sessionId };
}

/**
 * Set the hash to mode:sessionId format.
 */
export function setRoute(modeId, sessionId) {
  window.location.hash = `${modeId}:${sessionId}`;
}

export { DEFAULT_MODE, modes };
