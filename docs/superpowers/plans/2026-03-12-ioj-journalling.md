# IOJ Visualization Journalling App — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a two-column browser app for psychocybernetics visualization journalling with Claude-powered chat and nudges, version-controlled writing, and IndexedDB persistence.

**Architecture:** Static files (no build, no server). Alpine.js for reactivity, direct Anthropic API calls from browser. IndexedDB for all session data, keyed by a random session ID in the URL hash.

**Tech Stack:** Alpine.js (CDN), idb-keyval (CDN), Anthropic Messages API, vanilla CSS.

---

## File Structure

| File | Responsibility |
|------|---------------|
| `index.html` | HTML skeleton, CDN imports (Alpine, idb-keyval), Alpine component mount |
| `style.css` | Two-column layout, collapsible panels, chat styling, nudge fade-in |
| `storage.js` | IndexedDB operations: load/save session, API key in localStorage |
| `claude.js` | Anthropic API client: build system prompt, send messages, stream responses |
| `app.js` | Alpine component: all UI state, timer management, glue between storage/claude/UI |

---

## Chunk 1: Foundation — Storage, HTML Shell, Layout

### Task 0: Initialize git repo

**Files:**
- Create: `.gitignore`

- [ ] **Step 1: Initialize git repo**

```bash
cd /Users/malcolm/dev/ioj
git init
```

- [ ] **Step 2: Create `.gitignore`**

```
.DS_Store
```

- [ ] **Step 3: Commit**

```bash
git add .gitignore
git commit -m "chore: initialize repo with gitignore"
```

### Task 1: Storage module

**Files:**
- Create: `storage.js`

- [ ] **Step 1: Create `storage.js` with session CRUD**

```js
// storage.js — IndexedDB wrapper using idb-keyval
// Exports: loadSession(id), saveSession(session), getApiKey(), setApiKey(key), generateId()

import { get, set } from 'https://cdn.jsdelivr.net/npm/idb-keyval@6/+esm';

export function generateId() {
  return Math.random().toString(36).substring(2, 8);
}

export async function loadSession(id) {
  const session = await get(`ioj-${id}`);
  if (session) return session;
  return {
    id,
    context: '',
    conversation: [],
    vizVersions: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
}

export async function saveSession(session) {
  session.updatedAt = Date.now();
  await set(`ioj-${session.id}`, session);
}

export function getApiKey() {
  return localStorage.getItem('ioj-api-key') || '';
}

export function setApiKey(key) {
  localStorage.setItem('ioj-api-key', key);
}
```

- [ ] **Step 2: Verify the module loads in a browser**

Create a minimal `index.html` that imports `storage.js` as a module and calls `generateId()` in the console. Open in browser, check no errors.

- [ ] **Step 3: Commit**

```bash
git add storage.js
git commit -m "feat: add storage module with IndexedDB session CRUD"
```

### Task 2: HTML shell and CSS layout

**Files:**
- Create: `index.html`
- Create: `style.css`

- [ ] **Step 1: Create `index.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>IOJ — Visualization Journal</title>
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
            placeholder="Context about me (persistent across sessions)..."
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
                    Viz snapshot v<span x-text="msg.version"></span>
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

          <!-- Streaming response -->
          <div x-show="streaming" class="chat-msg assistant">
            <div class="msg-content" x-text="streamingText"></div>
          </div>
        </div>

        <!-- Chat Input -->
        <div class="chat-input">
          <textarea
            x-model="chatInput"
            @keydown.enter.meta="sendChat()"
            @keydown.enter.ctrl="sendChat()"
            placeholder="Type a message... (Cmd+Enter to send)"
            rows="2"
          ></textarea>
          <button @click="sendChat()" :disabled="streaming">Send</button>
        </div>
      </div>

      <!-- Collapsed chat indicator -->
      <div x-show="chatCollapsed" class="collapsed-indicator">
        <button @click="chatCollapsed = false">&rarr; Chat</button>
      </div>

      <!-- Viz Column -->
      <div class="column viz-column" x-show="!vizCollapsed">
        <div class="column-header">
          <span>Viz</span>
          <button @click="vizCollapsed = true" class="collapse-btn">&rarr;</button>
        </div>

        <!-- Viz Textarea -->
        <div class="viz-area">
          <textarea
            x-model="vizText"
            @input="onVizInput()"
            placeholder="Start writing your visualization..."
            class="viz-textarea"
          ></textarea>
        </div>

        <!-- Version Nav -->
        <div class="version-nav">
          <button @click="prevVersion()" :disabled="vizVersionIndex <= 0">&lt;</button>
          <span x-text="session.vizVersions.length === 0 ? 'no versions' : (vizVersionIndex + 1) + '/' + session.vizVersions.length"></span>
          <button @click="nextVersion()" :disabled="vizVersionIndex >= session.vizVersions.length - 1">&gt;</button>
          <button @click="saveVizVersion()" class="save-btn">Save</button>
        </div>

        <!-- Nudge Area -->
        <div class="nudge-area">
          <div x-show="latestNudge" x-text="latestNudge" class="nudge-text" x-transition.opacity></div>
        </div>
      </div>

      <!-- Collapsed viz indicator -->
      <div x-show="vizCollapsed" class="collapsed-indicator">
        <button @click="vizCollapsed = false">Viz &larr;</button>
      </div>

      <!-- Export -->
      <div class="export-bar">
        <button @click="exportSession()">Export All</button>
      </div>
    </div>

  </div>

  <script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3/dist/cdn.min.js"></script>
  <script type="module" src="app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create `style.css`**

```css
* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  height: 100vh;
  overflow: hidden;
  background: #fafaf8;
  color: #2a2a2a;
}

.setup {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100vh;
  gap: 12px;
}
.setup h1 { font-size: 2rem; font-weight: 300; }
.setup input {
  width: 320px;
  padding: 8px 12px;
  border: 1px solid #ccc;
  border-radius: 4px;
  font-size: 14px;
}
.setup button {
  padding: 8px 24px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: white;
  cursor: pointer;
}

.app-container {
  display: flex;
  height: 100vh;
  position: relative;
}

.column {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  height: 100vh;
}

.column-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid #e0e0e0;
  font-size: 13px;
  color: #888;
  flex-shrink: 0;
}

.collapse-btn {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 14px;
  color: #888;
  padding: 2px 6px;
}
.collapse-btn:hover { color: #333; }

.collapsed-indicator {
  display: flex;
  align-items: flex-start;
  padding: 8px 4px;
}
.collapsed-indicator button {
  writing-mode: vertical-lr;
  background: none;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  cursor: pointer;
  padding: 8px 4px;
  font-size: 12px;
  color: #888;
}
.collapsed-indicator button:hover { color: #333; }

/* Chat Column */
.chat-column {
  border-right: 1px solid #e0e0e0;
}

.context-box {
  padding: 8px;
  border-bottom: 1px solid #e0e0e0;
  flex-shrink: 0;
}
.context-box textarea {
  width: 100%;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  padding: 8px;
  font-size: 13px;
  resize: vertical;
  font-family: inherit;
  background: #f8f8f5;
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chat-msg {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 14px;
  line-height: 1.5;
  max-width: 90%;
}
.chat-msg.user {
  background: #e8f0fe;
  align-self: flex-end;
}
.chat-msg.assistant {
  background: #f0f0ec;
  align-self: flex-start;
}
.chat-msg.system {
  background: #f8f8f5;
  align-self: center;
  font-size: 12px;
  color: #888;
}

.collapsed-msg .expand-toggle {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 12px;
  color: #888;
  padding: 0;
}
.collapsed-msg .expand-toggle:hover { color: #333; }
.collapsed-msg .msg-content {
  margin-top: 6px;
  font-size: 12px;
  white-space: pre-wrap;
}

.chat-input {
  padding: 8px;
  border-top: 1px solid #e0e0e0;
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.chat-input textarea {
  flex: 1;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 8px;
  font-size: 14px;
  resize: none;
  font-family: inherit;
}
.chat-input button {
  padding: 8px 16px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: white;
  cursor: pointer;
}
.chat-input button:disabled { opacity: 0.5; cursor: default; }

/* Viz Column */
.viz-area {
  flex: 1;
  padding: 12px;
  display: flex;
  min-height: 0;
}
.viz-textarea {
  width: 100%;
  border: 1px solid #e8e8e8;
  border-radius: 4px;
  padding: 16px;
  font-size: 16px;
  line-height: 1.7;
  resize: none;
  font-family: inherit;
  background: white;
}

.version-nav {
  padding: 6px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #888;
  border-top: 1px solid #e0e0e0;
  flex-shrink: 0;
}
.version-nav button {
  background: none;
  border: 1px solid #ddd;
  border-radius: 3px;
  cursor: pointer;
  padding: 2px 8px;
  font-size: 13px;
  color: #666;
}
.version-nav button:disabled { opacity: 0.3; cursor: default; }
.save-btn { margin-left: auto; }

.nudge-area {
  padding: 12px;
  min-height: 60px;
  border-top: 1px solid #e0e0e0;
  flex-shrink: 0;
}
.nudge-text {
  font-size: 14px;
  color: #666;
  font-style: italic;
  line-height: 1.5;
}

.export-bar {
  position: fixed;
  bottom: 12px;
  right: 12px;
}
.export-bar button {
  padding: 6px 16px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: white;
  cursor: pointer;
  font-size: 12px;
  color: #666;
}
```

- [ ] **Step 3: Open in browser to verify layout renders**

Serve with `python3 -m http.server 8080` and open `http://localhost:8080`. Verify two-column layout appears (will be non-functional — just checking structure and styles).

- [ ] **Step 4: Commit**

```bash
git add index.html style.css
git commit -m "feat: add HTML shell and CSS layout for two-column journalling UI"
```

---

## Chunk 2: Claude API Client and App Logic

### Task 3: Claude API client

**Files:**
- Create: `claude.js`

- [ ] **Step 1: Create `claude.js`**

```js
// claude.js — Anthropic API client for chat and nudge messages

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';

const SYSTEM_PROMPT = `You are a gentle journalling companion helping with psychocybernetics visualization practice.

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

CURRENT VISUALIZATION TEXT:
{{VIZ_TEXT}}`;

export function buildSystemPrompt(context, vizText) {
  return SYSTEM_PROMPT
    .replace('{{CONTEXT}}', context || '(none provided)')
    .replace('{{VIZ_TEXT}}', vizText || '(empty)');
}

export function conversationToApiMessages(conversation) {
  // Convert our internal message format to Anthropic API format.
  // Snapshots become user messages. Nudge requests become user messages.
  // We need to merge consecutive same-role messages.
  const apiMessages = [];

  for (const msg of conversation) {
    const role = (msg.role === 'system' || msg.role === 'user') ? 'user' : 'assistant';
    const content = msg.type === 'snapshot'
      ? `[Visualization snapshot v${msg.version}]:\n${msg.content}`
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
git commit -m "feat: add Claude API client with streaming and conversation formatting"
```

### Task 4: Main app component

**Files:**
- Create: `app.js`

- [ ] **Step 1: Create `app.js`**

```js
// app.js — Alpine.js component for IOJ journalling app

import { loadSession, saveSession, getApiKey, setApiKey, generateId } from './storage.js';
import { buildSystemPrompt, sendMessage } from './claude.js';

// Ensure session ID is in URL hash
if (!window.location.hash || window.location.hash.length < 2) {
  window.location.hash = generateId();
}
const SESSION_ID = window.location.hash.slice(1);

document.addEventListener('alpine:init', () => {
  Alpine.data('journal', () => ({
    // State
    session: {
      id: SESSION_ID,
      context: '',
      conversation: [],
      vizVersions: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    apiKey: '',
    apiKeyInput: '',
    chatInput: '',
    vizText: '',
    vizVersionIndex: -1,
    chatCollapsed: false,
    vizCollapsed: false,
    streaming: false,
    streamingText: '',
    latestNudge: '',

    // Timers
    _vizAutoSaveTimer: null,
    _nudgeTimer: null,
    _saveDebounceTimer: null,

    async init() {
      this.apiKey = getApiKey();
      this.session = await loadSession(SESSION_ID);

      // Restore viz text from latest version
      if (this.session.vizVersions.length > 0) {
        this.vizVersionIndex = this.session.vizVersions.length - 1;
        this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
      }

      // Restore latest nudge
      const nudges = this.session.conversation.filter(m => m.type === 'nudge');
      if (nudges.length > 0) {
        this.latestNudge = nudges[nudges.length - 1].content;
      }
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
      this._saveDebounceTimer = setTimeout(() => saveSession(this.session), 1000);
    },

    // --- Chat ---

    async sendChat() {
      const text = this.chatInput.trim();
      if (!text || this.streaming) return;

      this.chatInput = '';
      this.session.conversation.push({ role: 'user', type: 'chat', content: text });
      this.streaming = true;
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(this.session.context, this.vizText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, 1024,
          (partial) => { this.streamingText = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'chat', content: fullText });
        await saveSession(this.session);
      } catch (e) {
        this.session.conversation.push({ role: 'assistant', type: 'chat', content: `Error: ${e.message}` });
      }

      this.streaming = false;
      this.streamingText = '';
      this.$nextTick(() => {
        if (this.$refs.chatMessages) {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        }
      });
    },

    // --- Viz Input & Timers ---

    onVizInput() {
      // Reset auto-save timer (2 min)
      clearTimeout(this._vizAutoSaveTimer);
      this._vizAutoSaveTimer = setTimeout(() => this.saveVizVersion(), 120000);

      // Reset nudge timer (20-40s random)
      this.resetNudgeTimer();
    },

    resetNudgeTimer() {
      clearTimeout(this._nudgeTimer);
      const delay = 20000 + Math.random() * 20000; // 20-40s
      this._nudgeTimer = setTimeout(() => this.triggerNudge(), delay);
    },

    async triggerNudge() {
      if (this.streaming || !this.vizText.trim()) return;

      const nudgeRequest = {
        role: 'user',
        type: 'nudge-request',
        content: `The user has paused writing. Their current visualization text is:\n\n${this.vizText}\n\nBased on where they are in the process, ask a single short question to help deepen or refine their visualization.`
      };

      this.session.conversation.push(nudgeRequest);
      this.streaming = true;
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(this.session.context, this.vizText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, 300,
          (partial) => { this.latestNudge = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'nudge', content: fullText });
        this.latestNudge = fullText;
        await saveSession(this.session);
      } catch (e) {
        this.latestNudge = `(nudge error: ${e.message})`;
      }

      this.streaming = false;
      this.streamingText = '';
    },

    // --- Viz Version Control ---

    saveVizVersion() {
      const text = this.vizText.trim();
      if (!text) return;

      // Deduplicate
      const versions = this.session.vizVersions;
      if (versions.length > 0 && versions[versions.length - 1].text === text) return;

      const version = { text, timestamp: Date.now() };
      versions.push(version);
      this.vizVersionIndex = versions.length - 1;

      // Inject snapshot into conversation
      this.session.conversation.push({
        role: 'system',
        type: 'snapshot',
        version: versions.length,
        content: text
      });

      saveSession(this.session);
    },

    prevVersion() {
      if (this.vizVersionIndex <= 0) return;
      // Auto-save current text before navigating away
      this.saveVizVersion();
      this.vizVersionIndex--;
      this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
    },

    nextVersion() {
      if (this.vizVersionIndex >= this.session.vizVersions.length - 1) return;
      this.saveVizVersion();
      this.vizVersionIndex++;
      this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
    },

    // --- Export ---

    exportSession() {
      const data = {
        context: this.session.context,
        conversation: this.session.conversation,
        vizVersions: this.session.vizVersions,
        metadata: {
          id: this.session.id,
          createdAt: this.session.createdAt,
          updatedAt: this.session.updatedAt
        }
      };

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const date = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `ioj-${this.session.id}-${date}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }));
});
```

- [ ] **Step 2: Verify full app works end-to-end**

Serve with `python3 -m http.server 8080`. Open `http://localhost:8080`.
1. Should see API key input screen
2. Enter API key → should see two-column layout
3. Type in viz textarea → wait 20-40s → nudge should appear
4. Type in chat → send → response should stream in
5. Click Save on viz → version counter should update
6. Navigate versions with `<` `>` buttons
7. Click Export All → JSON file downloads

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: add main app component with chat, nudges, version control, and export"
```

