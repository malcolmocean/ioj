// storage.js — IndexedDB wrapper using idb-keyval
// Exports: loadSession(mode, id), saveSession(mode, session), getApiKey(), setApiKey(key), generateId()

import { get, set, del, keys } from './vendor/idb-keyval.js';

export function generateId() {
  return Math.random().toString(36).substring(2, 8);
}

export async function loadSession(mode, id) {
  const session = await get(`ioj-${mode}-${id}`);
  if (session) return session;
  return {
    id,
    context: '',
    conversation: [],
    versions: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export async function saveSession(mode, session, { touch = true } = {}) {
  // Deep-clone to strip Alpine reactive proxies before storing in IndexedDB
  const plain = JSON.parse(JSON.stringify(session));
  if (touch) plain.updatedAt = Date.now();
  await set(`ioj-${mode}-${plain.id}`, plain);
}

export async function listSessions() {
  const allKeys = await keys();
  const sessions = [];
  for (const key of allKeys) {
    if (typeof key !== 'string') continue;
    let mode, sessionId, session;
    if (key.startsWith('ioj-')) {
      // New format: ioj-{mode}-{sessionId}
      const rest = key.slice(4);
      const dashIndex = rest.indexOf('-');
      if (dashIndex === -1) continue;
      mode = rest.substring(0, dashIndex);
      sessionId = rest.substring(dashIndex + 1);
      session = await get(key);
    } else {
      // Legacy format: bare sessionId (pre-mode era) — migrate to viz
      session = await get(key);
      if (!session || !session.conversation) continue;
      mode = 'viz';
      sessionId = session.id || key;
      await set(`ioj-${mode}-${sessionId}`, session);
    }
    sessions.push({
      mode,
      sessionId,
      name: session?.name || '',
      context: session?.context || '',
      updatedAt: session?.updatedAt || session?.createdAt || 0,
      createdAt: session?.createdAt || 0,
      versionCount: session?.versions?.length || 0,
      messageCount: session?.conversation?.filter(m => m.type === 'chat')?.length || 0
    });
  }
  // Sort by most recently updated
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  return sessions;
}

export async function deleteSession(mode, id) {
  await del(`ioj-${mode}-${id}`);
}

export function getApiKey() {
  return localStorage.getItem('ioj-api-key') || '';
}

export function setApiKey(key) {
  localStorage.setItem('ioj-api-key', key);
}
