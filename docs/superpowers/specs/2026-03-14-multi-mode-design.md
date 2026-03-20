# Multi-Mode Abstraction: Viz + Draft

## Goal

Abstract the app so multiple modes share the same chat+draft UI shell, each with its own LLM prompts, nudge timing, labels, and behavior. Currently only "viz" (psychocybernetics visualization) exists. Add "draft" (collaborative writing/editing). Make adding future modes trivial.

## Routing

Hash-based routing. The hash encodes both mode and session ID:
- `#viz:abc123` — visualization mode
- `#draft:abc123` — draft mode
- Bare page (no hash or just `#`) — defaults to `viz` mode with a new session ID

Parsing: `const [mode, sessionId] = window.location.hash.slice(1).split(':');`

No router library. No path-based routing (incompatible with static file servers).

## File Structure

```
modes/
  viz.js      — viz mode config
  draft.js    — draft mode config
  index.js    — imports all modes, exports lookup by mode id
```

Each mode file exports a single config object.

## Mode Config Shape

```javascript
export default {
  id: 'viz',                           // unique key, used in hash routing
  title: 'IOJ — Visualization Journal', // page title

  // Right column
  draftLabel: 'Viz',                    // column header
  draftPlaceholder: 'Start writing your visualization...',
  snapshotLabel: 'Viz snapshot',        // used in chat history + API messages

  // Nudge timing
  nudgeMinDelay: 10000,                 // ms
  nudgeRandRange: 15000,               // ms (total = min + rand * range)
  maxTokensNudge: 300,
  maxTokensChat: 1024,

  // LLM
  systemPrompt: `...template with {{CONTEXT}} and {{DRAFT_TEXT}}...`,
  nudgePrompt: (draftText) => `The user has paused writing...`,
}
```

### Viz Mode

System prompt: the existing psychocybernetics prompt moved from `claude.js`. Template slot `{{VIZ_TEXT}}` renamed to `{{DRAFT_TEXT}}` for uniformity across modes.

Nudge timing: 10-25s (unchanged).

Nudge prompt: existing nudge request text, lifted verbatim.

### Draft Mode

System prompt: A collaborative drafting companion. Underspecified on purpose — the LLM asks the user how to engage on first interaction. The prompt includes 4-5 named engagement styles as suggestions:

- **Encouraging Skeptic** — simultaneously skeptical of the specifics while enthusiastic and optimistic that things can be improved and made to work
- **Gentle Editor** — focuses on clarity, structure, and flow; suggests cuts and reorganization
- **Devil's Advocate** — pushes back on assumptions and weak arguments
- **Hype Partner** — enthusiastic cheerleader, helps build energy and momentum
- **E: Write your own** — user describes what they want

The user can mix ("2/3 A + 1/3 B") or evolve their choice. The prompt doesn't branch — it just tells the LLM to improvise based on what the user picked.

Nudge timing: 60-180s (1-3 min).

Labels: column header "Draft", placeholder "Start writing your draft here...", snapshot label "Draft snapshot".

## Changes to Existing Files

### `claude.js`

- Remove `SYSTEM_PROMPT` constant
- Update `buildSystemPrompt()` to take 3 params: `(template, context, draftText)`. Replaces `{{CONTEXT}}` and `{{DRAFT_TEXT}}` in the template.
- `sendMessage()` signature unchanged (already takes `systemPrompt` as param)
- `conversationToApiMessages()` — change hardcoded `[Visualization snapshot v${msg.version}]` to use `msg.snapshotLabel` (set when snapshot is created, from mode config)
- Keep API URL, model, and streaming logic

### `app.js`

- Import mode config: `import { getMode } from './modes/index.js'`
- **Routing:** Parse hash to extract mode + session ID. Set hash if missing (default to viz + new ID). Store resolved mode config as `this.mode`.
- **Rename internal state:** `vizText` → `draftText`, `vizVersions` → `versions`, `vizVersionIndex` → `versionIndex`, `vizCollapsed` → `draftCollapsed`. Method names: `onVizInput` → `onDraftInput`, `saveVizVersion` → `saveVersion`, etc.
- Replace all hardcoded values with `this.mode.xxx`:
  - Nudge delay: `this.mode.nudgeMinDelay + Math.random() * this.mode.nudgeRandRange`
  - Max tokens: `this.mode.maxTokensChat`, `this.mode.maxTokensNudge`
  - System prompt: `buildSystemPrompt(this.mode.systemPrompt, ...)`
  - Nudge request content: `this.mode.nudgePrompt(this.draftText)`
- Set `document.title = this.mode.title` in init
- Snapshot creation: store `snapshotLabel: this.mode.snapshotLabel` on the message object

### `index.html`

- Replace hardcoded labels with Alpine bindings:
  - Right column header: `x-text="mode.draftLabel"`
  - Draft textarea placeholder: `:placeholder="mode.draftPlaceholder"`
  - Snapshot labels in chat: use `msg.snapshotLabel`
  - Collapsed indicator: use `mode.draftLabel`
- Update all `viz`-prefixed references to match renamed state (`draftText`, `draftCollapsed`, etc.)
- Title tag stays static (overridden by JS on init)

### `storage.js`

- `loadSession(id)` and `saveSession(session)` — storage key includes mode: `ioj-${mode}-${id}`. This prevents collision if same session ID is used across modes.
- Rename `vizVersions` → `versions` in the default session object.
- `loadSession` takes `(mode, id)` instead of just `(id)`.

## Export

The markdown export adapts snapshot labels to use `msg.snapshotLabel`. The versions section header uses `this.mode.draftLabel + " Versions"`. Download filename stays `ioj-{sessionId}-{date}.md`.

## Adding a Future Mode

1. Create `modes/newmode.js` with the config object
2. Add import + entry in `modes/index.js`
3. Done — routing, UI, and LLM behavior all derive from the config

## What Does NOT Change

- Alpine.js architecture
- CSS / layout
- Streaming implementation
- Version control UI mechanics
- Chat message types and rendering logic
- No build step added
- No mode switcher UI (manual URL editing for now)
