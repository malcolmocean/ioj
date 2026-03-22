// claude.js — Anthropic API client for chat and nudge messages

import { computeDiff } from './diff.js';
import { config } from './config.js';

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const NAMING_MODEL = 'claude-haiku-4-5-20251001';

export function buildSystemPrompt(template, context, draftText) {
  return template
    .replace('{{CONTEXT}}', context || '(none provided)')
    .replace('{{DRAFT_TEXT}}', draftText || '(empty)');
}

export function conversationToApiMessages(conversation) {
  const apiMessages = [];
  let previousSnapshotText = null;
  let consecutiveDiffs = 0;

  for (const msg of conversation) {
    const role = (msg.role === 'system' || msg.role === 'user') ? 'user' : 'assistant';
    let content;

    if (msg.type === 'snapshot') {
      const label = msg.snapshotLabel || 'Snapshot';
      const wordCount = msg.content.split(/\s+/).filter(Boolean).length;
      let useDiff = false;

      if (
        previousSnapshotText !== null &&
        wordCount >= config.diffWordThreshold &&
        consecutiveDiffs < config.diffReanchorInterval
      ) {
        const diff = computeDiff(previousSnapshotText, msg.content);
        if (diff !== null && diff.length < msg.content.length) {
          content = `[${label} v${msg.version} — diff from v${msg.version - 1}]:\n${diff}`;
          useDiff = true;
        }
      }

      if (!useDiff) {
        content = `[${label} v${msg.version}]:\n${msg.content}`;
        consecutiveDiffs = 0;
      } else {
        consecutiveDiffs++;
      }

      previousSnapshotText = msg.content;
    } else {
      content = msg.content;
    }

    if (apiMessages.length > 0 && apiMessages[apiMessages.length - 1].role === role) {
      apiMessages[apiMessages.length - 1].content += '\n\n' + content;
    } else {
      apiMessages.push({ role, content });
    }
  }

  if (apiMessages.length > 0 && apiMessages[0].role === 'assistant') {
    apiMessages.unshift({ role: 'user', content: '(conversation start)' });
  }

  return apiMessages;
}

/**
 * Generate a short name for a session based on its content.
 * Uses Haiku for speed/cost. Returns a 2-5 word name string.
 */
export async function generateSessionName(apiKey, session) {
  // Build a summary of session content to name from
  let summary = '';
  if (session.context) summary += `Context: ${session.context}\n`;

  const chatMsgs = (session.conversation || []).filter(m => m.type === 'chat');
  if (chatMsgs.length > 0) {
    if (chatMsgs.length <= 6) {
      const sample = chatMsgs.map(m => `${m.role}: ${m.content}`).join('\n');
      summary += `Chat:\n${sample}\n`;
    } else {
      const first = chatMsgs.slice(0, 3).map(m => `${m.role}: ${m.content}`).join('\n');
      const last = chatMsgs.slice(-3).map(m => `${m.role}: ${m.content}`).join('\n');
      const truncated = chatMsgs.length - 6;
      summary += `Chat:\n${first}\n...${truncated} messages truncated...\n${last}\n`;
    }
  }

  const versions = session.versions || [];
  if (versions.length > 0) {
    summary += `Draft:\n${versions[versions.length - 1].text}\n`;
  }

  if (!summary.trim()) return null;

  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: NAMING_MODEL,
      max_tokens: 20,
      system: 'Give this journalling session a short name (2-5 words). Focus on the concrete topic — for drafts, name it like a post title; for visualizations, mention a vivid detail from the content. Reply with ONLY the name, no quotes or punctuation.',
      messages: [{ role: 'user', content: summary }]
    })
  });

  if (!response.ok) return null;

  const data = await response.json();
  const name = data.content?.[0]?.text?.trim();
  return name || null;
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
