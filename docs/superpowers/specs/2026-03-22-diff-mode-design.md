# Diff Mode for Long Draft Snapshots

## Problem

Every time the user's draft is snapshotted (autosave, before chat, before nudge), the full text is injected into the conversation history. The LLM sees every snapshot when processing the next message. For a 3,000-word draft with 8 snapshots, that's ~32,000 tokens of near-identical text in the context window.

This causes three problems:

1. **Token waste** — repeated near-identical copies are expensive and eat context budget.
2. **Attention degradation** — LLMs struggle to spot small differences between large similar blocks. The "lost in the middle" effect means interior tokens get less attention. Ironically, full copies make it *harder* for the LLM to notice what changed.
3. **Context exhaustion** — long sessions with long drafts can approach context limits, forcing truncation of useful conversation history.

## Insight: Diffs Are Better for LLMs, Not Just Cheaper

A unified diff explicitly highlights what changed. For the LLM's task (understanding the progression of the draft and responding to the current state), diffs are arguably *more* informative than full copies once the text is long enough. The LLM doesn't need to reconstruct the full text from diffs because the system prompt always carries the current full text via `{{DRAFT_TEXT}}`.

## Design

### Per-Snapshot Decision Logic

The conversion happens in `conversationToApiMessages()` in `claude.js`, which already transforms internal message types into Anthropic API format. We add diff logic here.

The function walks the full conversation array (which interleaves snapshots with chat messages, nudge requests, and nudge responses). It tracks the "previous snapshot text" across all interleaved messages — diffs are always from the previous snapshot regardless of how many non-snapshot messages sit between them.

```
previousSnapshotText = null
consecutiveDiffs = 0

For each message in conversation:
  if not a snapshot → convert normally (unchanged)
  if snapshot:
    wordCount = count words in this snapshot's text
    if previousSnapshotText is null → emit full text
    else if wordCount < DIFF_WORD_THRESHOLD → emit full text
    else if consecutiveDiffs >= DIFF_REANCHOR_INTERVAL → emit full text (re-anchor)
    else → emit unified diff from previousSnapshotText

    if emitted full text: consecutiveDiffs = 0
    else: consecutiveDiffs++

    previousSnapshotText = this snapshot's text (always, regardless of emit mode)
```

The threshold is a word count on the *current* snapshot, not a one-time check. A draft that starts short and grows long will naturally transition from full snapshots to diffs as it crosses the threshold. Nudge-triggered snapshots participate in the diff chain like any other snapshot.

### Re-anchoring

After several sequential diffs, the LLM would need to mentally chain them to understand the full picture. Even though the system prompt has the current text, understanding *intermediate* states requires following the chain. Re-anchoring every ~5 diffs with a full snapshot keeps chains short.

### The 80-Character Wrap Trick

Prose typically has very long lines (an entire paragraph might be one line). Unified diffs work on lines, so a single-character edit in a 500-character paragraph shows the entire paragraph as changed.

Solution: before computing the diff, word-wrap both old and new text at 80 characters (breaking at the last space before column 80, not mid-word — naive character splits would cascade a single-word insertion into every subsequent line). The LLM isn't editing the diff — it's only reading it — so the wrapping is invisible to the user experience. This produces much more granular, readable diffs.

### Word Threshold

Default: **1,100 words** (~1,500 tokens, ~4,400 characters).

**Why 1,100:** Below this, full snapshots are cheap (under ~1,500 tokens each) and unambiguous. Above this, the savings compound quickly and the attention benefits of diffs kick in. At 5 snapshots of a 2,000-word draft, diffs save ~8,000 tokens. The threshold is conservative — it's better to send a few unnecessary full copies of medium-length text than to force the LLM to parse diffs of short text where full copies would be clearer.

**Math at the threshold:**
- 1,100 words ≈ 1,500 tokens per snapshot
- 5 snapshots full = 7,500 tokens
- 5 snapshots with diffs (assuming ~20% diff size) = 1,500 + 4×300 = 2,700 tokens
- Savings: ~4,800 tokens (64%)

**The setting can be `Infinity`** to disable diff mode entirely (current behavior). This could be exposed as a user preference in the future but is not wired to UI yet.

### Diff Format

Standard unified diff format. LLMs have seen millions of unified diffs in training data (code review, git patches, etc.) so comprehension is reliable. Example of what the LLM would see in the conversation:

```
[Viz snapshot v1]:
(full text of first version)

[Viz snapshot v2 — diff from v1]:
@@ -3,4 +3,5 @@
 I walk into the room and
-feel nervous about the presentation.
+feel a calm confidence about the presentation.
+My notes are organized and I know this material well.
 The audience looks engaged
```

### Library

**jsdiff** (`diff` npm package, v7). ~8KB gzipped, no dependencies, ESM build available. Vendored locally in `vendor/diff.esm.js` for offline/Android support. We use `structuredPatch()` to get the hunks, then format them ourselves (stripping the `---`/`+++` file headers that `createPatch()` adds, since those are meaningless in this context).

### Configuration

A `config.js` module exports tunable settings:

```js
export const config = {
  // Word count above which snapshots are sent as diffs instead of full text.
  // Set to Infinity to disable diff mode (always send full snapshots).
  diffWordThreshold: 1100,

  // After this many consecutive diffs, re-send full text to reset the chain.
  diffReanchorInterval: 5,
};
```

Not exposed to UI currently. Could be in the future as an advanced setting.

### What Changes

1. **New file: `vendor/diff.esm.js`** — vendored jsdiff ESM build
2. **New file: `config.js`** — app configuration with diff settings
3. **New file: `diff.js`** — thin wrapper: takes old text + new text, returns unified diff string (handles 80-char wrapping internally)
4. **Modified: `claude.js`** — `conversationToApiMessages()` gains diff logic: walks snapshots, decides per-snapshot whether to emit full text or diff, formats accordingly
5. **Modified: mode system prompts** — add a brief note explaining that historical snapshots may appear as unified diffs, and that the current full text is always available in CURRENT DRAFT TEXT above
6. **New file: `docs/diff-mode.md`** — reasoning documentation (the "why" behind this feature, for humans and LLMs reading the codebase later)

### What Doesn't Change

- **Stored data** — snapshots in conversation history always store full text. Diffs are computed on-the-fly during API message construction. No migration needed.
- **User experience** — the user sees no difference. Snapshots in the chat panel still show full text (they're collapsible anyway).
- **System prompt** — always carries full current text via `{{DRAFT_TEXT}}`. This is the LLM's reliable reference for current state.
- **Nudge prompts** — the nudge request message still includes full current text (it's the current state, not a historical snapshot).

### Edge Cases

- **Draft shrinks below threshold**: If a long draft is shortened, subsequent snapshots go back to full text. The logic is per-snapshot, so this handles itself.
- **Very large single edit**: If someone pastes 3,000 words at once, the diff from an empty/short previous version would be nearly all additions — effectively full text anyway. No special handling needed.
- **First snapshot is long**: Full text. There's nothing to diff against.
- **Massive rewrite (diff larger than full text)**: If the diff output exceeds the full text length, emit full text instead. This handles the pathological case of a near-total rewrite where the diff format adds overhead rather than saving tokens.
