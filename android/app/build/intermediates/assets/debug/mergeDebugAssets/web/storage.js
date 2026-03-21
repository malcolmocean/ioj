// storage.js — IndexedDB wrapper using idb-keyval
// Exports: loadSession(mode, id), saveSession(mode, session), getApiKey(), setApiKey(key), generateId()

import { get, set } from 'https://cdn.jsdelivr.net/npm/idb-keyval@6/+esm';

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

export async function saveSession(mode, session) {
  // Deep-clone to strip Alpine reactive proxies before storing in IndexedDB
  const plain = JSON.parse(JSON.stringify(session));
  plain.updatedAt = Date.now();
  await set(`ioj-${mode}-${plain.id}`, plain);
}

export function getApiKey() {
  return localStorage.getItem('ioj-api-key') || '';
}

export function setApiKey(key) {
  localStorage.setItem('ioj-api-key', key);
}
