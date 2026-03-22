// config.js — App-wide tunable settings
//
// These are not exposed to the UI yet but are structured so they could be.
// See docs/diff-mode.md for reasoning behind the diff mode defaults.

export const config = {
  // Word count above which snapshots are sent as diffs instead of full text.
  // Set to Infinity to disable diff mode (always send full snapshots).
  diffWordThreshold: 1100,

  // After this many consecutive diffs, re-send full text to reset the chain.
  // Keeps diff chains short so the LLM doesn't have to mentally apply many
  // sequential patches to understand intermediate states.
  diffReanchorInterval: 5,
};
