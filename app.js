// app.js — Alpine.js component for IOJ journalling app

import Alpine from 'https://cdn.jsdelivr.net/npm/alpinejs@3/dist/module.esm.js';
import { loadSession, saveSession, getApiKey, setApiKey, generateId } from './storage.js';
import { buildSystemPrompt, sendMessage } from './claude.js';

// Ensure session ID is in URL hash
if (!window.location.hash || window.location.hash.length < 2) {
  window.location.hash = generateId();
}
const SESSION_ID = window.location.hash.slice(1);

Alpine.data('journal', () => ({
    // State
    session: {
      id: SESSION_ID,
      context: '',
      conversation: [],
      vizVersions: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    apiKey: '',
    apiKeyInput: '',
    chatInput: '',
    vizText: '',
    vizVersionIndex: -1,
    chatCollapsed: false,
    vizCollapsed: false,
    streaming: false,
    streamingText: '',
    streamingType: '', // 'chat' or 'nudge'
    latestNudge: '',
    nudgeVisible: false,

    // Timers
    _vizAutoSaveTimer: null,
    _nudgeTimer: null,
    _saveDebounceTimer: null,

    async init() {
      this.apiKey = getApiKey();
      this.session = await loadSession(SESSION_ID);

      // Restore viz text from latest version
      if (this.session.vizVersions.length > 0) {
        this.vizVersionIndex = this.session.vizVersions.length - 1;
        this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
      }

      // Restore latest nudge
      const nudges = this.session.conversation.filter(m => m.type === 'nudge');
      if (nudges.length > 0) {
        this.latestNudge = nudges[nudges.length - 1].content;
        this.nudgeVisible = true;
      }

      // Save draft viz text before tab close
      window.addEventListener('beforeunload', () => {
        this.saveVizVersion();
      });

      // Scroll chat to bottom on load
      this.$nextTick(() => {
        if (this.$refs.chatMessages) {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        }
      });
    },

    // --- API Key ---

    saveApiKey() {
      if (!this.apiKeyInput.trim()) return;
      setApiKey(this.apiKeyInput.trim());
      this.apiKey = this.apiKeyInput.trim();
      this.apiKeyInput = '';
    },

    // --- Session persistence ---

    debounceSaveSession() {
      clearTimeout(this._saveDebounceTimer);
      this._saveDebounceTimer = setTimeout(() => saveSession(this.session), 1000);
    },

    // --- Chat ---

    async sendChat() {
      const text = this.chatInput.trim();
      if (!text || this.streaming || !this.apiKey) return;

      this.chatInput = '';
      this.session.conversation.push({ role: 'user', type: 'chat', content: text });
      this.streaming = true;
      this.streamingType = 'chat';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(this.session.context, this.vizText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, 1024,
          (partial) => { this.streamingText = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'chat', content: fullText });
        await saveSession(this.session);
      } catch (e) {
        this.session.conversation.push({ role: 'assistant', type: 'chat', content: `Error: ${e.message}` });
        await saveSession(this.session);
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
      this.$nextTick(() => {
        if (this.$refs.chatMessages) {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        }
      });
    },

    // --- Viz Input & Timers ---

    onVizInput() {
      // Reset auto-save timer (2 min)
      clearTimeout(this._vizAutoSaveTimer);
      this._vizAutoSaveTimer = setTimeout(() => this.saveVizVersion(), 120000);

      // Reset nudge timer (20-40s random)
      this.resetNudgeTimer();
    },

    resetNudgeTimer() {
      clearTimeout(this._nudgeTimer);
      const delay = 10000 + Math.random() * 15000; // 10-25s
      this._nudgeTimer = setTimeout(() => this.triggerNudge(), delay);
    },

    async triggerNudge() {
      if (this.streaming || !this.vizText.trim() || !this.apiKey) return;

      this.saveVizVersion();

      const nudgeRequest = {
        role: 'user',
        type: 'nudge-request',
        content: `The user has paused writing. Their current visualization text is:\n\n${this.vizText}\n\nBased on where they are in the process, ask a single short question to help deepen or refine their visualization.`
      };

      this.session.conversation.push(nudgeRequest);
      this.streaming = true;
      this.streamingType = 'nudge';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(this.session.context, this.vizText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, 300,
          (partial) => { this.latestNudge = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'nudge', content: fullText });
        // Toggle visibility to re-trigger fade-in
        this.nudgeVisible = false;
        this.$nextTick(() => {
          this.latestNudge = fullText;
          this.nudgeVisible = true;
        });
        await saveSession(this.session);
      } catch (e) {
        this.latestNudge = `(nudge error: ${e.message})`;
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
    },

    // --- Viz Version Control ---

    saveVizVersion() {
      const text = this.vizText.trim();
      if (!text) return;

      // Deduplicate
      const versions = this.session.vizVersions;
      if (versions.length > 0 && versions[versions.length - 1].text === text) return;

      const version = { text, timestamp: Date.now() };
      versions.push(version);
      this.vizVersionIndex = versions.length - 1;

      // Inject snapshot into conversation
      this.session.conversation.push({
        role: 'system',
        type: 'snapshot',
        version: versions.length,
        content: text
      });

      saveSession(this.session);
    },

    prevVersion() {
      if (this.vizVersionIndex <= 0) return;
      // Auto-save current text before navigating away
      const targetIndex = this.vizVersionIndex - 1;
      this.saveVizVersion();
      this.vizVersionIndex = targetIndex;
      this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
    },

    nextVersion() {
      if (this.vizVersionIndex >= this.session.vizVersions.length - 1) return;
      const targetIndex = this.vizVersionIndex + 1;
      this.saveVizVersion();
      this.vizVersionIndex = targetIndex;
      this.vizText = this.session.vizVersions[this.vizVersionIndex].text;
    },

    // --- Export ---

    buildMarkdown() {
      const date = new Date().toISOString().split('T')[0];
      const ts = (t) => new Date(t).toLocaleString();
      let md = `# IOJ Session — ${date}\n\n`;

      if (this.session.context) {
        md += `## Context\n\n${this.session.context}\n\n`;
      }

      md += `## Conversation\n\n`;
      for (const msg of this.session.conversation) {
        if (msg.type === 'chat') {
          const label = msg.role === 'user' ? '**You**' : '**Claude**';
          md += `${label}: ${msg.content}\n\n`;
        } else if (msg.type === 'snapshot') {
          md += `---\n*Viz snapshot v${msg.version}*\n\n> ${msg.content.split('\n').join('\n> ')}\n\n---\n\n`;
        } else if (msg.type === 'nudge') {
          md += `*Nudge: ${msg.content}*\n\n`;
        }
      }

      if (this.session.vizVersions.length > 0) {
        md += `## Visualization Versions\n\n`;
        for (let i = 0; i < this.session.vizVersions.length; i++) {
          const v = this.session.vizVersions[i];
          md += `### Version ${i + 1} — ${ts(v.timestamp)}\n\n${v.text}\n\n`;
        }
      }

      return md;
    },

    async copySession() {
      await navigator.clipboard.writeText(this.buildMarkdown());
    },

    downloadSession() {
      const md = this.buildMarkdown();
      const date = new Date().toISOString().split('T')[0];
      const blob = new Blob([md], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ioj-${this.session.id}-${date}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }));

Alpine.start();
