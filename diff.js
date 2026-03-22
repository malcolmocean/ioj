// diff.js — Compute unified diffs between draft snapshots
//
// Wraps jsdiff's structuredPatch with word-aware line wrapping so that
// prose diffs are granular (paragraph-length lines would make every small
// edit look like a full paragraph change). The LLM only reads these diffs,
// never edits them, so the wrapping is invisible to the user experience.

import { structuredPatch } from './vendor/diff.mjs';

/**
 * Word-wrap text at `width` characters, breaking at the last space before
 * the limit. Lines already shorter than `width` are unchanged.
 */
export function wordWrap(text, width = 80) {
  const lines = text.split('\n');
  const wrapped = [];
  for (const line of lines) {
    if (line.length <= width) {
      wrapped.push(line);
      continue;
    }
    let remaining = line;
    while (remaining.length > width) {
      let breakAt = remaining.lastIndexOf(' ', width);
      if (breakAt <= 0) breakAt = width; // no space found, hard break
      wrapped.push(remaining.slice(0, breakAt));
      remaining = remaining.slice(breakAt + (remaining[breakAt] === ' ' ? 1 : 0));
    }
    if (remaining) wrapped.push(remaining);
  }
  return wrapped.join('\n');
}

/**
 * Compute a unified diff between oldText and newText.
 * Returns a string of just the hunks (no file headers), or null if texts are identical.
 */
export function computeDiff(oldText, newText) {
  const wrappedOld = wordWrap(oldText);
  const wrappedNew = wordWrap(newText);

  const patch = structuredPatch('', '', wrappedOld, wrappedNew, '', '', { context: 3 });

  if (patch.hunks.length === 0) return null; // identical

  // Format hunks without the ---/+++ file headers
  const lines = [];
  for (const hunk of patch.hunks) {
    lines.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`);
    for (const l of hunk.lines) {
      lines.push(l);
    }
  }
  return lines.join('\n');
}
