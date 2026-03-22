import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { wordWrap, computeDiff } from '../diff.js';
import { conversationToApiMessages } from '../claude.js';
import { config } from '../config.js';

describe('wordWrap', () => {
  it('leaves short lines unchanged', () => {
    assert.equal(wordWrap('hello world', 80), 'hello world');
  });

  it('wraps at word boundary before column 80', () => {
    const long = 'word '.repeat(20).trim(); // 99 chars
    const wrapped = wordWrap(long, 80);
    for (const line of wrapped.split('\n')) {
      assert.ok(line.length <= 80, `line too long: ${line.length}`);
    }
  });

  it('preserves existing newlines', () => {
    assert.equal(wordWrap('line1\nline2', 80), 'line1\nline2');
  });

  it('hard-breaks words longer than width', () => {
    const long = 'a'.repeat(100);
    const wrapped = wordWrap(long, 80);
    assert.equal(wrapped.split('\n').length, 2);
  });
});

describe('computeDiff', () => {
  it('returns null for identical texts', () => {
    assert.equal(computeDiff('hello', 'hello'), null);
  });

  it('returns unified diff hunks for changed text', () => {
    const diff = computeDiff('I feel nervous.', 'I feel calm.');
    assert.ok(diff.includes('-I feel nervous.'));
    assert.ok(diff.includes('+I feel calm.'));
    assert.ok(diff.includes('@@'));
  });

  it('produces granular diffs for long prose', () => {
    const para = 'The quick brown fox jumps over the lazy dog. '.repeat(10);
    const changed = para.replace('quick brown', 'slow red');
    const diff = computeDiff(para, changed);
    assert.ok(diff.length < para.length, 'diff should be shorter than full text');
  });
});

describe('conversationToApiMessages with diffs', () => {
  const longText = 'word '.repeat(1200).trim(); // ~1200 words, above threshold
  const longTextEdited = longText.replace('word word word', 'changed changed changed');

  it('sends full text for first snapshot regardless of length', () => {
    const conversation = [
      { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText }
    ];
    const msgs = conversationToApiMessages(conversation);
    assert.ok(msgs[0].content.includes('[Viz snapshot v1]:'));
    assert.ok(msgs[0].content.includes(longText));
    assert.ok(!msgs[0].content.includes('diff from'));
  });

  it('sends diff for second long snapshot', () => {
    const conversation = [
      { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText },
      { role: 'user', type: 'chat', content: 'looks good' },
      { role: 'system', type: 'snapshot', version: 2, snapshotLabel: 'Viz snapshot', content: longTextEdited },
    ];
    const msgs = conversationToApiMessages(conversation);
    const combined = msgs.map(m => m.content).join('\n');
    assert.ok(combined.includes('diff from v1'));
    assert.ok(combined.includes('@@'));
  });

  it('sends full text for short snapshots even after long ones', () => {
    const shortText = 'just a few words';
    const conversation = [
      { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText },
      { role: 'system', type: 'snapshot', version: 2, snapshotLabel: 'Viz snapshot', content: shortText },
    ];
    const msgs = conversationToApiMessages(conversation);
    const combined = msgs.map(m => m.content).join('\n');
    assert.ok(combined.includes('[Viz snapshot v2]:'));
    assert.ok(!combined.includes('diff from'));
  });

  it('re-anchors after diffReanchorInterval consecutive diffs', () => {
    const snapshots = [];
    for (let i = 0; i < config.diffReanchorInterval + 2; i++) {
      const text = longText + ' extra'.repeat(i);
      snapshots.push({
        role: 'system', type: 'snapshot', version: i + 1,
        snapshotLabel: 'Viz snapshot', content: text
      });
    }
    const msgs = conversationToApiMessages(snapshots);
    const combined = msgs.map(m => m.content).join('\n');
    const reanchorLabel = `[Viz snapshot v${config.diffReanchorInterval + 2}]:`;
    assert.ok(combined.includes(reanchorLabel), 'should re-anchor with full text');
  });

  it('falls back to full text when diff is larger than original', () => {
    const completelyDifferent = 'entirely new content '.repeat(600).trim();
    const conversation = [
      { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText },
      { role: 'system', type: 'snapshot', version: 2, snapshotLabel: 'Viz snapshot', content: completelyDifferent },
    ];
    const msgs = conversationToApiMessages(conversation);
    const combined = msgs.map(m => m.content).join('\n');
    assert.ok(combined.includes('[Viz snapshot v2]:'));
  });

  it('sends full text when consecutive snapshots are identical', () => {
    const conversation = [
      { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText },
      { role: 'user', type: 'chat', content: 'nice' },
      { role: 'system', type: 'snapshot', version: 2, snapshotLabel: 'Viz snapshot', content: longText },
    ];
    const msgs = conversationToApiMessages(conversation);
    const combined = msgs.map(m => m.content).join('\n');
    // computeDiff returns null for identical texts, so falls back to full text
    assert.ok(combined.includes('[Viz snapshot v2]:'));
    assert.ok(!combined.includes('diff from'));
  });

  it('disables diffs when threshold is Infinity', () => {
    const origThreshold = config.diffWordThreshold;
    config.diffWordThreshold = Infinity;
    try {
      const conversation = [
        { role: 'system', type: 'snapshot', version: 1, snapshotLabel: 'Viz snapshot', content: longText },
        { role: 'system', type: 'snapshot', version: 2, snapshotLabel: 'Viz snapshot', content: longTextEdited },
      ];
      const msgs = conversationToApiMessages(conversation);
      const combined = msgs.map(m => m.content).join('\n');
      assert.ok(!combined.includes('diff from'), 'should not use diffs with Infinity threshold');
    } finally {
      config.diffWordThreshold = origThreshold;
    }
  });
});
