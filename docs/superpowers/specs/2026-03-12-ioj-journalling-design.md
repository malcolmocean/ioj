# IOJ — Visualization Journalling App

## Overview

A browser-based journalling tool for psychocybernetics-style visualization practice. Two-column layout: a Claude-powered chat on the left for open conversation, and a large visualization textarea on the right with version history and AI-generated nudge questions. No server required — static files, IndexedDB storage, direct Anthropic API calls from the browser.

## Problem

The existing journalling template presents all steps at once, which feels constraining. The user wants empty space to write freely, room to preamble, and gentle guidance that arrives only when they pause — not a wall of prompts staring back at them.

## Architecture

### Files

- `index.html` — Alpine.js app, CDN imports (Alpine, idb-keyval or similar)
- `app.js` — main Alpine component: state, UI logic, timer management
- `claude.js` — Anthropic API client, conversation history, message construction
- `storage.js` — IndexedDB wrapper: sessions, viz versions, conversation history
- `style.css` — two-column layout, collapsible panels, minimal styling

### No build step, no server

Alpine.js and any dependencies loaded from CDN. Anthropic API called directly from browser with `anthropic-dangerous-direct-browser-access: true` header. Prompt caching is automatic.

### Session identity

- Short random ID generated on first visit (e.g., `x7k9m2`)
- Stored in URL hash: `/#x7k9m2`
- Landing on `/` with no hash → generate ID, update hash
- All data in IndexedDB keyed by this ID

## Layout

```
┌──────────────────────────┬──────────────────────────────┐
│ [←] CHAT                 │               VIZ [→]        │
├──────────────────────────┤──────────────────────────────┤
│ ┌──────────────────────┐ │ ┌────────────────────────────┐│
│ │ Context about me     │ │ │                            ││
│ │ (editable textarea)  │ │ │                            ││
│ └──────────────────────┘ │ │   Visualization textarea   ││
│                          │ │   (large, dominant)        ││
│  Chat messages           │ │                            ││
│  (snapshots & nudges     │ │                            ││
│   collapsed inline)      │ │                            ││
│                          │ ├────────────────────────────┤│
│                          │ │ [<] 2/3 [>]    [Save]     ││
│ ┌──────────────────────┐ │ ├────────────────────────────┤│
│ │ Type a message...    │ │ │ Nudge question appears     ││
│ └──────────────────────┘ │ │ here (fades in)            ││
└──────────────────────────┴──────────────────────────────┘
                           [ Export All ]
```

### Collapsible columns

- `[←]` hides the chat column; viz expands to full width
- `[→]` hides the viz column; chat expands to full width
- Collapsed state is in-memory Alpine component state only (resets on page reload)

## Conversation Mechanics

### Unified conversation

One Claude conversation serves both the chat and the nudges. The conversation history is a single linear timeline containing:

- **User chat messages** — typed in the left panel
- **Assistant chat responses** — displayed in the left panel
- **Viz snapshots** — injected as system/user messages when a version is saved: "Visualization snapshot (v3): [text]"
- **Nudge requests** — injected when the user pauses typing in the viz textarea for 20-40 seconds (random interval per pause): "The user has paused writing. Their current visualization text is: [text]. Based on where they are in the process, ask a short question."
- **Nudge responses** — displayed in the right panel's nudge area, and also visible (collapsed) in the left panel's chat history

### Display in chat panel

- Chat messages: shown normally
- Viz snapshots: collapsed by default, shown as "Viz snapshot v3" with expand toggle
- Nudge exchanges: collapsed by default, shown as "Nudge: [first ~50 chars]" with expand toggle

### System prompt

The system prompt includes:

1. **Role:** You are a gentle journalling companion helping with psychocybernetics visualization practice.
2. **Template context:** The full template structure (Specify, Narrate, Assess, Reflect) and the purpose of each step — but explained as guidance for the AI, not shown to the user.
3. **Behavioral rules:**
   - In chat mode (left panel): respond conversationally, help the user think through their visualization, offer encouragement, ask questions if they seem stuck
   - In nudge mode (right panel): ask ONE short question (1-2 sentences max) to deepen the narrative
   - Nudge progression: if the viz text is vague or early-stage, ask opening/specifying questions. If it's getting rich and detailed, shift toward assessment and reflection questions. If it's very explicit and grounded, ask Step 3-4 style questions (how does it feel, what would make it better)
   - Never repeat a question you've already asked — you can see your prior nudges in the history
   - Use affirmative language in suggestions (model "I am happy" not "I'm not upset")
4. **User's persistent context** (from the editable box at top of chat)
5. **Current viz text** (latest version)

### API calls

- **Chat:** user sends message → append to history → call API → stream response into chat
- **Nudge:** pause timer fires → append nudge-request to history → call API → display response in nudge area
- Model: `claude-sonnet-4-6` (fast, cheap, good enough for journalling prompts)
- `max_tokens`: 300 for nudges, 1024 for chat responses
- API key stored in localStorage (entered once via a settings/setup flow)

## Viz Version Control

### Snapshots

Each version: `{ text: string, timestamp: number }`

Stored as an array in IndexedDB, per session.

### Triggers

- **Auto-save:** 2 minutes of no typing in the viz textarea (only if text changed since last snapshot)
- **Manual save:** click the Save button
- **Deduplication:** skip if text matches the latest version

### Navigation

`[<] 2/3 [>]` — simple prev/next through versions.

- Selecting an old version loads it into the textarea as the working copy
- Editing an old version and saving creates a new version (append, don't branch) — nothing is ever lost
- Current (latest) version is always editable; older versions become editable when selected

### Timeline integration

When a snapshot is created, it's also injected into the conversation history so Claude can see the evolution of the visualization.

## Storage

### IndexedDB structure

One object store, keyed by session ID. Each session record:

```js
{
  id: "x7k9m2",
  context: "persistent context text",
  conversation: [
    // Chat messages:
    { role: "user", type: "chat", content: "..." },
    { role: "assistant", type: "chat", content: "..." },
    // Viz snapshots:
    { role: "system", type: "snapshot", version: 3, content: "viz text..." },
    // Nudge exchanges:
    { role: "user", type: "nudge-request", content: "The user has paused..." },
    { role: "assistant", type: "nudge", content: "What does the room smell like?" }
  ],
  vizVersions: [ { text: "...", timestamp: 1710000000000 }, ... ],
  createdAt: timestamp,
  updatedAt: timestamp
}
```

### API key

Stored in localStorage (shared across all sessions, not per-session).

### Version navigation edge case

When the user navigates to an older version, the current text is auto-saved as a snapshot first (if changed since last snapshot). This ensures no work is lost before loading the older version.

## Export

Single button. Downloads a JSON file named `ioj-{sessionId}-{date}.json` containing:

- `context` — persistent context text
- `conversation` — full conversation history
- `vizVersions` — all visualization snapshots
- `metadata` — session ID, created/updated timestamps

One click, no configuration. Uses `URL.createObjectURL` + hidden anchor click.

## Tech Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Framework | Alpine.js (CDN) | Reactive without build step, lightweight |
| Storage | IndexedDB via idb-keyval | Simple key-value, good for larger blobs |
| API calls | Direct browser fetch | No server needed, CORS supported with header |
| Styling | Vanilla CSS | Simple layout, no need for a framework |
| Model | claude-sonnet-4-6 | Fast, affordable, sufficient quality for journalling |
| Build | None | Static files, open in browser or serve with `python -m http.server` |

## Out of Scope (for now)

- Multi-device sync
- User authentication
- Rich text editing
- Mobile-optimized layout
- Conversation summarization for long sessions
- Multiple sessions list/management UI
