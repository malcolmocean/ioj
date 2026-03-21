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
