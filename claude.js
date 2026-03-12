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
