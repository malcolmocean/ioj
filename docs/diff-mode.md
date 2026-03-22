# Diff Mode: Why and How

## The Problem

IOJ sends snapshots of the user's draft as part of the conversation history to Claude.
For a 3,000-word draft with 8 snapshots, that's ~32,000 tokens of near-identical text. This
wastes tokens, exhausts context on long sessions, and — counterintuitively — makes it
*harder* for the LLM to notice what changed between versions, because attention across large
similar blocks is noisy.

## The Key Insight

Diffs aren't just cheaper — they're *better* for the LLM's task. The system prompt always
carries the full current text via `{{DRAFT_TEXT}}`, so the LLM doesn't need to reconstruct
state from diffs. The conversation snapshots exist to show what changed when, and a unified
diff does that explicitly.

## When Does It Kick In?

When a snapshot's word count exceeds `config.diffWordThreshold` (default: 1,100 words,
~1,500 tokens). Below that, full snapshots are cheap and clear. The threshold can be set
to `Infinity` to disable diffs entirely. These settings live in `config.js` and could be
exposed as user preferences in the future.

## The 80-Character Wrap Trick

Prose has very long lines (a paragraph = one line). Unified diffs work on lines, so a tiny
edit in a long paragraph shows the whole paragraph as changed. Before diffing, we word-wrap
both texts at 80 characters. The LLM only reads the diff (never edits it), so the wrapping
is invisible to the user. This produces granular, readable diffs.

## How It Works

Diffs are computed on-the-fly in `conversationToApiMessages()` in `claude.js`. Stored data
is unchanged — snapshots always contain full text. The diff logic:

1. Walks the conversation, tracking the previous snapshot's text
2. For each snapshot: if word count >= threshold and a previous snapshot exists, compute a diff
3. If the diff is shorter than full text, send the diff; otherwise send full text
4. Every 5 consecutive diffs, send a full text "re-anchor" to keep chains short

## Token Math

At the 1,100-word threshold with 5 snapshots:
- Full copies: ~7,500 tokens
- With diffs (~20% size): ~2,700 tokens
- Savings: ~64%

At 5,000 words with 8 snapshots the savings are dramatic: ~40,000 → ~7,100 tokens.

## LLM Attention Considerations

- **"Lost in the middle"**: LLMs attend less to tokens in the interior of long contexts.
  Repeated near-identical blocks exacerbate this.
- **Change detection**: Spotting a 5-word edit in two adjacent 2,000-word blocks requires
  cross-referencing attention across similar sequences — this is hard for transformers.
  A diff explicitly highlights the change.
- **Training data**: LLMs have seen millions of unified diffs (code review, git patches).
  The format is well-understood.
- **Diff chains**: After ~5 sequential diffs, comprehension of intermediate states degrades.
  Re-anchoring with full text keeps chains short.

## Files

- `config.js` — threshold and re-anchor interval settings
- `diff.js` — word-wrap + unified diff computation (wraps vendored jsdiff)
- `vendor/diff.mjs` — jsdiff v7 ESM build (vendored for offline/Android support)
- `claude.js` — `conversationToApiMessages()` contains the per-snapshot decision logic
