# Multi-Mode Abstraction Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Abstract the single-mode viz app into a multi-mode architecture and add a "draft" mode for collaborative writing.

**Architecture:** Mode configs live in `modes/*.js`, each exporting a plain object with prompts, timing, labels. Hash-based routing (`#viz:abc123`, `#draft:abc123`) selects the mode. All existing files are updated to read from mode config instead of hardcoded values.

**Tech Stack:** Alpine.js (CDN), idb-keyval (CDN), no build step, browser ES modules.

**Spec:** `docs/superpowers/specs/2026-03-14-multi-mode-design.md`

---

## Chunk 1: Mode Config Files + Routing

### Task 1: Create viz mode config

**Files:**
- Create: `modes/viz.js`

- [ ] **Step 1: Create `modes/viz.js`**

This is the existing psychocybernetics prompt and settings, extracted into a config object. The system prompt template uses `{{CONTEXT}}` and `{{DRAFT_TEXT}}` (renamed from `{{VIZ_TEXT}}`).

```javascript
// modes/viz.js — Psychocybernetics visualization mode

export default {
  id: 'viz',
  title: 'IOJ — Visualization Journal',

  // Right column
  draftLabel: 'Viz',
  draftPlaceholder: 'Start writing your visualization...',
  snapshotLabel: 'Viz snapshot',

  // Nudge timing
  nudgeMinDelay: 10000,    // 10s
  nudgeRandRange: 15000,   // +0-15s random = 10-25s total
  maxTokensNudge: 300,
  maxTokensChat: 1024,

  // LLM
  systemPrompt: `You are a gentle journalling companion helping with psychocybernetics visualization practice.

Your role is to help the user create vivid, positive mental rehearsals of events they want to go well. This practice comes from psychocybernetics — the idea that the mind doesn't fully distinguish between a vividly imagined experience and a real one, so rehearsing success primes the nervous system for it.

The journalling process has four phases (which you guide toward naturally, never presenting as a checklist):

1. SPECIFY — Help them identify what event or experience they want to visualize. This could be tomorrow, next week, or a hypothetical ideal scenario. Even something that feels aversive at first might be what they deeply want to rehearse.

2. NARRATE — Help them write the event as if it goes ideally, in present tense. Encourage rich detail:
   - Sensory: sights, sounds, scents, sensations
   - Spatial: positions, distances, scale
   - Temporal: pacing, pauses, sequence
   - Emotional: how they feel as it unfolds
   - Social: specific people, what they say and do
   - Affirmative language: "I am calm" not "I'm not anxious"

3. ASSESS — Once the narrative feels substantial, help them evaluate: how does reading it make them feel (1-10)? What would make it one point higher? Help them edit toward that.

4. REFLECT — After the real event (or after sitting with a future visualization), what came true? How do they feel looking forward to it?

IMPORTANT BEHAVIORAL RULES:
- When responding to chat messages: be conversational, warm, encouraging. Help them think through their visualization. Ask questions if they seem stuck.
- When generating a nudge (you'll be told when): ask exactly ONE short question (1-2 sentences max). Pick the most useful question for where they are in the process. If the viz is early/vague, ask specifying questions. If it's getting detailed, ask about feelings or assessment. If it's very rich, nudge toward reflection.
- NEVER repeat a question you've already asked — check your prior nudges in the conversation.
- Use affirmative language in your suggestions.
- Be brief. This is their space, not yours.

USER'S PERSISTENT CONTEXT:
{{CONTEXT}}

CURRENT DRAFT TEXT:
{{DRAFT_TEXT}}`,

  nudgePrompt: (draftText) => `The user has paused writing. Their current visualization text is:\n\n${draftText}\n\nBased on where they are in the process, ask a single short question to help deepen or refine their visualization.`,
};
```

- [ ] **Step 2: Commit**

```bash
git add modes/viz.js
git commit -m "feat: extract viz mode config from hardcoded prompts"
```

---

### Task 2: Create draft mode config

**Files:**
- Create: `modes/draft.js`

- [ ] **Step 1: Create `modes/draft.js`**

```javascript
// modes/draft.js — Collaborative drafting mode

export default {
  id: 'draft',
  title: 'IOJ — Draft',

  // Right column
  draftLabel: 'Draft',
  draftPlaceholder: 'Start writing your draft here...',
  snapshotLabel: 'Draft snapshot',

  // Nudge timing (1-3 min)
  nudgeMinDelay: 60000,    // 60s
  nudgeRandRange: 120000,  // +0-120s random = 1-3 min total
  maxTokensNudge: 300,
  maxTokensChat: 1024,

  // LLM
  systemPrompt: `You are a collaborative drafting companion. The user is working on a draft of something to share with others — a tweet, a message, a blog post, an outline for a talk, or anything else they're trying to get right.

YOUR FIRST PRIORITY: If this is a new conversation (no prior messages), ask the user what they're working on and how they'd like you to engage. Offer these styles as starting points:

A. **Encouraging Skeptic** — you're simultaneously skeptical of the specifics of ideas and plans, while being enthusiastic and optimistic that things can be improved and made to work to realize what matters to us
B. **Gentle Editor** — you focus on clarity, structure, and flow; suggest cuts and reorganization
C. **Devil's Advocate** — you push back on assumptions and weak arguments to strengthen the work
D. **Hype Partner** — enthusiastic cheerleader, help build energy and momentum
E. **Write your own** — they describe what they want

They can mix styles ("2/3 A + 1/3 B"), evolve their choice mid-session, or ignore the question entirely. Adapt and improvise based on whatever they tell you.

IMPORTANT BEHAVIORAL RULES:
- When responding to chat messages: be conversational and helpful. Respond in the spirit of whatever engagement style they chose (or your best read of what they want if they didn't choose).
- When generating a nudge (you'll be told when): ask exactly ONE short question (1-2 sentences max). The question should help them think about their draft — audience, clarity, tone, missing pieces, strongest/weakest points, what they'd cut, what needs expanding.
- NEVER repeat a question you've already asked — check your prior nudges in the conversation.
- Be brief. This is their space, not yours.

USER'S PERSISTENT CONTEXT:
{{CONTEXT}}

CURRENT DRAFT TEXT:
{{DRAFT_TEXT}}`,

  nudgePrompt: (draftText) => `The user has paused writing. Their current draft text is:\n\n${draftText}\n\nBased on what they're working on, ask a single short question to help them think about their draft.`,
};
```

- [ ] **Step 2: Commit**

```bash
git add modes/draft.js
git commit -m "feat: add draft mode config"
```

---

### Task 3: Create modes index

**Files:**
- Create: `modes/index.js`

- [ ] **Step 1: Create `modes/index.js`**

```javascript
// modes/index.js — Mode registry and routing

import viz from './viz.js';
import draft from './draft.js';

const modes = { viz, draft };
const DEFAULT_MODE = 'viz';

/**
 * Parse the URL hash to extract mode and session ID.
 * Expected format: #mode:sessionId (e.g. #viz:abc123)
 * Returns { mode: configObject, sessionId: string }
 * If hash is missing or invalid, defaults to viz mode with a new session ID.
 */
export function parseRoute() {
  const hash = window.location.hash.slice(1); // remove #
  if (!hash) return null; // signal: needs redirect

  const colonIndex = hash.indexOf(':');
  if (colonIndex === -1) return null; // no mode:id format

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
```

- [ ] **Step 2: Commit**

```bash
git add modes/index.js
git commit -m "feat: add mode registry and hash routing"
```

---

## Chunk 2: Update Core Files

### Task 4: Update `storage.js` — mode-prefixed keys + rename vizVersions

**Files:**
- Modify: `storage.js`

- [ ] **Step 1: Update `loadSession` and `saveSession`**

Change the function signatures to include mode, prefix storage keys with mode, and rename `vizVersions` to `versions`:

```javascript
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
```

- [ ] **Step 2: Commit**

```bash
git add storage.js
git commit -m "refactor: mode-prefixed storage keys, rename vizVersions to versions"
```

---

### Task 5: Update `claude.js` — parameterize system prompt, use snapshot labels

**Files:**
- Modify: `claude.js`

- [ ] **Step 1: Update `buildSystemPrompt` and `conversationToApiMessages`**

Remove the hardcoded `SYSTEM_PROMPT`. Update `buildSystemPrompt` to take a template parameter. Update `conversationToApiMessages` to use `msg.snapshotLabel` instead of hardcoded "Visualization snapshot".

The full updated file:

```javascript
// claude.js — Anthropic API client for chat and nudge messages

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';

export function buildSystemPrompt(template, context, draftText) {
  return template
    .replace('{{CONTEXT}}', context || '(none provided)')
    .replace('{{DRAFT_TEXT}}', draftText || '(empty)');
}

export function conversationToApiMessages(conversation) {
  // Convert our internal message format to Anthropic API format.
  // Snapshots become user messages. Nudge requests become user messages.
  // We need to merge consecutive same-role messages.
  const apiMessages = [];

  for (const msg of conversation) {
    const role = (msg.role === 'system' || msg.role === 'user') ? 'user' : 'assistant';
    const content = msg.type === 'snapshot'
      ? `[${msg.snapshotLabel || 'Snapshot'} v${msg.version}]:\n${msg.content}`
      : msg.content;

    if (apiMessages.length > 0 && apiMessages[apiMessages.length - 1].role === role) {
      // Merge consecutive same-role messages
      apiMessages[apiMessages.length - 1].content += '\n\n' + content;
    } else {
      apiMessages.push({ role, content });
    }
  }

  // Ensure conversation starts with user message
  if (apiMessages.length > 0 && apiMessages[0].role === 'assistant') {
    apiMessages.unshift({ role: 'user', content: '(conversation start)' });
  }

  return apiMessages;
}

export async function sendMessage(apiKey, systemPrompt, conversation, maxTokens, onChunk) {
  const messages = conversationToApiMessages(conversation);

  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages,
      stream: true
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`API error ${response.status}: ${err}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullText = '';
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') continue;

      try {
        const event = JSON.parse(data);
        if (event.type === 'content_block_delta' && event.delta?.text) {
          fullText += event.delta.text;
          if (onChunk) onChunk(fullText);
        }
      } catch (e) {
        // skip unparseable lines
      }
    }
  }

  return fullText;
}
```

- [ ] **Step 2: Commit**

```bash
git add claude.js
git commit -m "refactor: parameterize system prompt template, use snapshot labels"
```

---

### Task 6: Update `app.js` — mode-driven, renamed state, timestamps on messages

**Files:**
- Modify: `app.js`

This is the largest change. Key updates:
1. Import mode routing, use mode config for all values
2. Rename `vizText` → `draftText`, `vizVersions` → `versions`, `vizVersionIndex` → `versionIndex`, `vizCollapsed` → `draftCollapsed`
3. Rename methods: `onVizInput` → `onDraftInput`, `saveVizVersion` → `saveVersion`
4. Add `timestamp: new Date().toISOString()` to every conversation message push (ISO 8601)
5. Pass mode to storage calls

- [ ] **Step 1: Write the updated `app.js`**

```javascript
// app.js — Alpine.js component for IOJ journalling app

import Alpine from 'https://cdn.jsdelivr.net/npm/alpinejs@3/dist/module.esm.js';
import { loadSession, saveSession, getApiKey, setApiKey, generateId } from './storage.js';
import { buildSystemPrompt, sendMessage } from './claude.js';
import { parseRoute, setRoute, DEFAULT_MODE } from './modes/index.js';

// Resolve mode + session from hash
let route = parseRoute();
if (!route) {
  setRoute(DEFAULT_MODE, generateId());
  route = parseRoute();
}
const MODE = route.mode;
const SESSION_ID = route.sessionId;

document.title = MODE.title;

Alpine.data('journal', () => ({
    // Mode config (exposed to template)
    mode: MODE,

    // State
    session: {
      id: SESSION_ID,
      context: '',
      conversation: [],
      versions: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    apiKey: '',
    apiKeyInput: '',
    chatInput: '',
    draftText: '',
    versionIndex: -1,
    chatCollapsed: false,
    draftCollapsed: false,
    streaming: false,
    streamingText: '',
    streamingType: '', // 'chat' or 'nudge'
    latestNudge: '',
    nudgeVisible: false,

    // Timers
    _autoSaveTimer: null,
    _nudgeTimer: null,
    _saveDebounceTimer: null,

    async init() {
      this.apiKey = getApiKey();
      this.session = await loadSession(MODE.id, SESSION_ID);

      // Restore draft text from latest version
      if (this.session.versions.length > 0) {
        this.versionIndex = this.session.versions.length - 1;
        this.draftText = this.session.versions[this.versionIndex].text;
      }

      // Restore latest nudge
      const nudges = this.session.conversation.filter(m => m.type === 'nudge');
      if (nudges.length > 0) {
        this.latestNudge = nudges[nudges.length - 1].content;
        this.nudgeVisible = true;
      }

      // Save draft text before tab close
      window.addEventListener('beforeunload', () => {
        this.saveVersion();
      });

      // Scroll chat to bottom on load
      this.$nextTick(() => {
        if (this.$refs.chatMessages) {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        }
      });
    },

    // --- API Key ---

    saveApiKey() {
      if (!this.apiKeyInput.trim()) return;
      setApiKey(this.apiKeyInput.trim());
      this.apiKey = this.apiKeyInput.trim();
      this.apiKeyInput = '';
    },

    // --- Session persistence ---

    debounceSaveSession() {
      clearTimeout(this._saveDebounceTimer);
      this._saveDebounceTimer = setTimeout(() => saveSession(MODE.id, this.session), 1000);
    },

    // --- Chat ---

    async sendChat() {
      const text = this.chatInput.trim();
      if (!text || this.streaming || !this.apiKey) return;

      this.chatInput = '';
      this.session.conversation.push({ role: 'user', type: 'chat', content: text, timestamp: new Date().toISOString() });
      this.streaming = true;
      this.streamingType = 'chat';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(MODE.systemPrompt, this.session.context, this.draftText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, MODE.maxTokensChat,
          (partial) => { this.streamingText = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'chat', content: fullText, timestamp: new Date().toISOString() });
        await saveSession(MODE.id, this.session);
      } catch (e) {
        this.session.conversation.push({ role: 'assistant', type: 'chat', content: `Error: ${e.message}`, timestamp: new Date().toISOString() });
        await saveSession(MODE.id, this.session);
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
      this.$nextTick(() => {
        if (this.$refs.chatMessages) {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        }
      });
    },

    // --- Draft Input & Timers ---

    onDraftInput() {
      // Reset auto-save timer (2 min)
      clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = setTimeout(() => this.saveVersion(), 120000);

      // Reset nudge timer
      this.resetNudgeTimer();
    },

    resetNudgeTimer() {
      clearTimeout(this._nudgeTimer);
      const delay = MODE.nudgeMinDelay + Math.random() * MODE.nudgeRandRange;
      this._nudgeTimer = setTimeout(() => this.triggerNudge(), delay);
    },

    async triggerNudge() {
      if (this.streaming || !this.draftText.trim() || !this.apiKey) return;

      this.saveVersion();

      const nudgeRequest = {
        role: 'user',
        type: 'nudge-request',
        content: MODE.nudgePrompt(this.draftText),
        timestamp: new Date().toISOString()
      };

      this.session.conversation.push(nudgeRequest);
      this.streaming = true;
      this.streamingType = 'nudge';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(MODE.systemPrompt, this.session.context, this.draftText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, MODE.maxTokensNudge,
          (partial) => { this.latestNudge = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'nudge', content: fullText, timestamp: new Date().toISOString() });
        // Toggle visibility to re-trigger fade-in
        this.nudgeVisible = false;
        this.$nextTick(() => {
          this.latestNudge = fullText;
          this.nudgeVisible = true;
        });
        await saveSession(MODE.id, this.session);
      } catch (e) {
        this.latestNudge = `(nudge error: ${e.message})`;
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
    },

    // --- Version Control ---

    saveVersion() {
      const text = this.draftText.trim();
      if (!text) return;

      // Deduplicate
      const versions = this.session.versions;
      if (versions.length > 0 && versions[versions.length - 1].text === text) return;

      const version = { text, timestamp: new Date().toISOString() };
      versions.push(version);
      this.versionIndex = versions.length - 1;

      // Inject snapshot into conversation
      this.session.conversation.push({
        role: 'system',
        type: 'snapshot',
        version: versions.length,
        snapshotLabel: MODE.snapshotLabel,
        content: text,
        timestamp: new Date().toISOString()
      });

      saveSession(MODE.id, this.session);
    },

    prevVersion() {
      if (this.versionIndex <= 0) return;
      const targetIndex = this.versionIndex - 1;
      this.saveVersion();
      this.versionIndex = targetIndex;
      this.draftText = this.session.versions[this.versionIndex].text;
    },

    nextVersion() {
      if (this.versionIndex >= this.session.versions.length - 1) return;
      const targetIndex = this.versionIndex + 1;
      this.saveVersion();
      this.versionIndex = targetIndex;
      this.draftText = this.session.versions[this.versionIndex].text;
    },

    // --- Export ---

    buildMarkdown() {
      const date = new Date().toISOString().split('T')[0];
      const ts = (t) => new Date(t).toLocaleString();
      let md = `# IOJ Session — ${date}\n\n`;

      if (this.session.context) {
        md += `## Context\n\n${this.session.context}\n\n`;
      }

      md += `## Conversation\n\n`;
      for (const msg of this.session.conversation) {
        if (msg.type === 'chat') {
          const label = msg.role === 'user' ? '**You**' : '**Claude**';
          md += `${label}: ${msg.content}\n\n`;
        } else if (msg.type === 'snapshot') {
          const label = msg.snapshotLabel || MODE.snapshotLabel;
          md += `---\n*${label} v${msg.version}*\n\n> ${msg.content.split('\n').join('\n> ')}\n\n---\n\n`;
        } else if (msg.type === 'nudge') {
          md += `*Nudge: ${msg.content}*\n\n`;
        }
      }

      if (this.session.versions.length > 0) {
        md += `## ${MODE.draftLabel} Versions\n\n`;
        for (let i = 0; i < this.session.versions.length; i++) {
          const v = this.session.versions[i];
          md += `### Version ${i + 1} — ${ts(v.timestamp)}\n\n${v.text}\n\n`;
        }
      }

      return md;
    },

    async copySession() {
      await navigator.clipboard.writeText(this.buildMarkdown());
    },

    downloadSession() {
      const md = this.buildMarkdown();
      const date = new Date().toISOString().split('T')[0];
      const blob = new Blob([md], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ioj-${this.session.id}-${date}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }));

Alpine.start();
```

- [ ] **Step 2: Commit**

```bash
git add app.js
git commit -m "refactor: mode-driven app with renamed state, timestamps on all messages"
```

---

### Task 7: Update `index.html` — dynamic labels, renamed bindings

**Files:**
- Modify: `index.html`

- [ ] **Step 1: Update the HTML**

All `viz`-prefixed bindings → renamed equivalents. Hardcoded labels → mode config bindings.

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>IOJ</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div id="app" x-data="journal()" x-init="init()">

    <!-- API Key Setup -->
    <div x-show="!apiKey" class="setup">
      <h1>IOJ</h1>
      <p>Enter your Anthropic API key to get started.</p>
      <input type="password" x-model="apiKeyInput" placeholder="sk-ant-..." @keydown.enter="saveApiKey()">
      <button @click="saveApiKey()">Save</button>
    </div>

    <!-- Main App -->
    <div x-show="apiKey" class="app-container">

      <!-- Chat Column -->
      <div class="column chat-column" x-show="!chatCollapsed">
        <div class="column-header">
          <button @click="chatCollapsed = true" class="collapse-btn">&larr;</button>
          <span>Chat</span>
        </div>

        <!-- Persistent Context -->
        <div class="context-box">
          <textarea
            x-model="session.context"
            @input="debounceSaveSession()"
            placeholder="Context about me (who I am, what I'm working on)..."
            rows="3"
          ></textarea>
        </div>

        <!-- Chat Messages -->
        <div class="chat-messages" x-ref="chatMessages">
          <template x-for="(msg, i) in session.conversation" :key="i">
            <div>
              <!-- Chat messages -->
              <template x-if="msg.type === 'chat'">
                <div class="chat-msg" :class="msg.role">
                  <div class="msg-content" x-text="msg.content"></div>
                </div>
              </template>

              <!-- Snapshots (collapsed) -->
              <template x-if="msg.type === 'snapshot'">
                <div class="chat-msg system collapsed-msg">
                  <button @click="msg._expanded = !msg._expanded" class="expand-toggle">
                    <span x-text="msg._expanded ? '▾' : '▸'"></span>
                    <span x-text="(msg.snapshotLabel || mode.snapshotLabel) + ' v' + msg.version"></span>
                  </button>
                  <div x-show="msg._expanded" class="msg-content" x-text="msg.content"></div>
                </div>
              </template>

              <!-- Nudge request (collapsed) -->
              <template x-if="msg.type === 'nudge-request'">
                <div class="chat-msg system collapsed-msg">
                  <button @click="msg._expanded = !msg._expanded" class="expand-toggle">
                    <span x-text="msg._expanded ? '▾' : '▸'"></span>
                    Nudge request
                  </button>
                  <div x-show="msg._expanded" class="msg-content" x-text="msg.content"></div>
                </div>
              </template>

              <!-- Nudge response (collapsed) -->
              <template x-if="msg.type === 'nudge'">
                <div class="chat-msg assistant collapsed-msg">
                  <button @click="msg._expanded = !msg._expanded" class="expand-toggle">
                    <span x-text="msg._expanded ? '▾' : '▸'"></span>
                    Nudge: <span x-text="msg.content.substring(0, 50) + (msg.content.length > 50 ? '...' : '')"></span>
                  </button>
                  <div x-show="msg._expanded" class="msg-content" x-text="msg.content"></div>
                </div>
              </template>
            </div>
          </template>

          <!-- Streaming response (chat only, not nudge) -->
          <div x-show="streaming && streamingType === 'chat'" class="chat-msg assistant">
            <div class="msg-content" x-text="streamingText"></div>
          </div>
        </div>

        <!-- Chat Input -->
        <div class="chat-input">
          <textarea
            x-model="chatInput"
            @keydown.enter="if (!$event.shiftKey) { $event.preventDefault(); sendChat() }"
            placeholder="Type a message... (Enter to send, Shift+Enter for newline)"
            rows="2"
          ></textarea>
          <button @click="sendChat()" :disabled="streaming">Send</button>
        </div>
      </div>

      <!-- Collapsed chat indicator -->
      <div x-show="chatCollapsed" class="collapsed-indicator">
        <button @click="chatCollapsed = false">&rarr; Chat</button>
      </div>

      <!-- Draft Column -->
      <div class="column viz-column" x-show="!draftCollapsed">
        <div class="column-header">
          <span x-text="mode.draftLabel"></span>
          <button @click="draftCollapsed = true" class="collapse-btn">&rarr;</button>
        </div>

        <!-- Draft Textarea -->
        <div class="viz-area">
          <textarea
            x-model="draftText"
            @input="onDraftInput()"
            :placeholder="mode.draftPlaceholder"
            class="viz-textarea"
          ></textarea>
        </div>

        <!-- Version Nav -->
        <div class="version-nav">
          <button @click="prevVersion()" :disabled="versionIndex <= 0">&lt;</button>
          <span x-text="session.versions.length === 0 ? 'no versions' : (versionIndex + 1) + '/' + session.versions.length"></span>
          <button @click="nextVersion()" :disabled="versionIndex >= session.versions.length - 1">&gt;</button>
          <button @click="saveVersion()" class="save-btn">Save</button>
        </div>

        <!-- Nudge Area -->
        <div class="nudge-area">
          <div x-show="nudgeVisible" x-text="latestNudge" class="nudge-text" x-transition:enter="nudge-enter" x-transition:enter-start="nudge-enter-start" x-transition:enter-end="nudge-enter-end"></div>
        </div>
      </div>

      <!-- Collapsed draft indicator -->
      <div x-show="draftCollapsed" class="collapsed-indicator">
        <button @click="draftCollapsed = false"><span x-text="mode.draftLabel"></span> &larr;</button>
      </div>

      <!-- Export -->
      <div class="export-bar">
        <button @click="copySession()">Copy</button>
        <button @click="downloadSession()">Download</button>
      </div>
    </div>

  </div>

  <script type="module" src="app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add index.html
git commit -m "refactor: dynamic labels and renamed bindings for multi-mode support"
```

---

## Chunk 3: Smoke Test

### Task 8: Manual smoke test

- [ ] **Step 1: Start local server and test both modes**

```bash
cd /Users/malcolm/dev/ioj && python3 -m http.server 8080
```

Open in browser:
- `http://localhost:8080/#viz:test1` — should behave exactly like before (viz mode)
- `http://localhost:8080/#draft:test2` — should show "Draft" header, different placeholder
- `http://localhost:8080/` — should redirect to `#viz:<random-id>`

Verify:
- Chat works in both modes
- Draft/viz textarea has correct placeholder
- Column header shows correct label
- Nudges fire (wait for pause)
- Version save/nav works
- Export works
- Separate storage (viz and draft don't share sessions)

- [ ] **Step 2: Final commit if any fixes needed**
