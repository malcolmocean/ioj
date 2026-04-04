// app.js — Alpine.js component for IOJ journalling app

import Alpine from './vendor/alpine.esm.js';
import { loadSession, saveSession, deleteSession, getApiKey, setApiKey, generateId, listSessions } from './storage.js';
import { buildSystemPrompt, sendMessage, generateSessionName } from './claude.js';
import { parseRoute, setRoute, DEFAULT_MODE } from './modes/index.js';

// Resolve mode + session from hash
let route = parseRoute();
if (!route) {
  // No valid hash at all — default to viz with new session
  setRoute(DEFAULT_MODE, generateId());
  route = parseRoute();
} else if (!route.sessionId) {
  // Mode specified but no session ID (e.g. #draft) — generate one
  setRoute(route.mode.id, generateId());
  route = parseRoute();
}
const MODE = route.mode;
const SESSION_ID = route.sessionId;

document.title = MODE.title;

Alpine.data('journal', () => ({
    // Mode config (exposed to template)
    mode: MODE,

    // State
    session: {
      id: SESSION_ID,
      context: '',
      conversation: [],
      versions: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    apiKey: '',
    apiKeyInput: '',
    chatInput: '',
    draftText: '',
    versionIndex: -1,
    chatCollapsed: false,
    draftCollapsed: false,
    activeTab: 'viz',       // mobile: which tab is showing
    unreadChat: 0,          // mobile: unread chat message count
    isAtBottom: true,
    streaming: false,
    streamingText: '',
    streamingType: '', // 'chat' or 'nudge'
    latestNudge: '',
    nudgeVisible: false,
    sessionsList: [],
    sessionsCollapsed: true,

    // Timers
    _autoSaveTimer: null,
    _nudgeTimer: null,
    _saveDebounceTimer: null,
    _lastNormalizedDraft: '',

    async init() {
      this.apiKey = getApiKey();
      this.session = await loadSession(MODE.id, SESSION_ID);

      // Set title from session name if available
      if (this.session.name) {
        document.title = `${this.session.name} — ${MODE.title}`;
      }

      // Restore draft text from latest version
      if (this.session.versions.length > 0) {
        this.versionIndex = this.session.versions.length - 1;
        this.draftText = this.session.versions[this.versionIndex].text;
        this._lastNormalizedDraft = this.draftText.trim().replace(/\s+/g, ' ');
      }

      // Restore latest nudge
      const nudges = this.session.conversation.filter(m => m.type === 'nudge');
      if (nudges.length > 0) {
        this.latestNudge = nudges[nudges.length - 1].content;
        this.nudgeVisible = true;
      }

      // Save draft text before tab close
      window.addEventListener('beforeunload', () => {
        this.saveVersion();
      });

      // Autoscroll: track scroll position + observers to stay at bottom
      this.$nextTick(() => {
        const container = this.$refs.chatMessages;
        if (container) {
          container.scrollTop = container.scrollHeight;

          container.addEventListener('scroll', () => {
            const scrollBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
            this.isAtBottom = scrollBottom < 50;
          });

          // MutationObserver to catch new messages / streaming text changes
          const mo = new MutationObserver(() => this.stayAtBottom());
          mo.observe(container, { childList: true, subtree: true, characterData: true });
        }
      });

      // Name any unnamed sessions in the background
      this.nameUnnamedSessions();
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
      this._saveDebounceTimer = setTimeout(() => saveSession(MODE.id, this.session), 1000);
    },

    // --- Autoscroll & autoheight ---

    stayAtBottom() {
      if (this.isAtBottom && this.$refs.chatMessages) {
        requestAnimationFrame(() => {
          this.$refs.chatMessages.scrollTop = this.$refs.chatMessages.scrollHeight;
        });
      }
    },

    autoHeight(event) {
      const el = event.target;
      el.style.height = '0';
      const minHeight = 44;
      const maxHeight = 200;
      el.style.height = Math.min(maxHeight, Math.max(minHeight, el.scrollHeight + 2)) + 'px';
    },

    // --- Sessions ---

    async loadSessions() {
      this.sessionsList = await listSessions();
    },

    async removeSession(s) {
      if (!confirm(`Delete "${this.sessionLabel(s)}"?`)) return;
      await deleteSession(s.mode, s.sessionId);
      this.sessionsList = this.sessionsList.filter(
        x => !(x.mode === s.mode && x.sessionId === s.sessionId)
      );
    },

    sessionLabel(s) {
      if (s.name) return s.name;
      if (s.context) return s.context.substring(0, 60) + (s.context.length > 60 ? '...' : '');
      return `${s.mode} — ${s.sessionId}`;
    },

    navigateToSession(s) {
      window.location.hash = `${s.mode}:${s.sessionId}`;
      window.location.reload();
    },

    async nameCurrentSession() {
      if (!this.apiKey) return;
      const name = await generateSessionName(this.apiKey, this.session);
      if (name) {
        this.session.name = name;
        document.title = `${name} — ${MODE.title}`;
        await saveSession(MODE.id, this.session, { touch: false });
      }
    },

    async nameUnnamedSessions() {
      if (!this.apiKey) return;
      const allSessions = await listSessions();
      const unnamed = allSessions.filter(s =>
        !s.name && (s.messageCount > 0 || s.versionCount > 0)
      );
      for (const s of unnamed) {
        const full = await loadSession(s.mode, s.sessionId);
        const name = await generateSessionName(this.apiKey, full);
        if (name) {
          full.name = name;
          await saveSession(s.mode, full, { touch: false });
          // Update current session object if it's the one we just named
          if (s.sessionId === this.session.id && s.mode === MODE.id) {
            this.session.name = name;
          }
        }
      }
    },

    newSession(modeId) {
      window.location.hash = `${modeId}:${generateId()}`;
      window.location.reload();
    },

    // --- Chat ---

    async sendChat() {
      const text = this.chatInput.trim();
      if (!text || this.streaming || !this.apiKey) return;

      // Snapshot current draft so the LLM sees what the user was looking at
      this.saveVersion();

      this.chatInput = '';
      this.isAtBottom = true;
      // Reset textarea height after clearing
      this.$nextTick(() => {
        const ta = this.$refs.chatInputArea;
        if (ta) ta.style.height = '44px';
      });
      this.session.conversation.push({ role: 'user', type: 'chat', content: text, timestamp: new Date().toISOString() });
      this.streaming = true;
      this.streamingType = 'chat';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(MODE.systemPrompt, this.session.context, this.draftText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, MODE.maxTokensChat,
          (partial) => { this.streamingText = partial; }
        );

        this.session.conversation.push({ role: 'assistant', type: 'chat', content: fullText, timestamp: new Date().toISOString() });
        await saveSession(MODE.id, this.session);
      } catch (e) {
        this.session.conversation.push({ role: 'assistant', type: 'chat', content: `Error: ${e.message}`, timestamp: new Date().toISOString() });
        await saveSession(MODE.id, this.session);
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
    },

    // --- Draft Input & Timers ---

    onDraftInput() {
      const normalized = this.draftText.trim().replace(/\s+/g, ' ');
      if (normalized === this._lastNormalizedDraft) return;
      this._lastNormalizedDraft = normalized;

      // Reset auto-save timer (2 min)
      clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = setTimeout(() => this.saveVersion(), 120000);

      // Reset nudge timer
      this.resetNudgeTimer();
    },

    resetNudgeTimer() {
      clearTimeout(this._nudgeTimer);
      const delay = MODE.nudgeMinDelay + Math.random() * MODE.nudgeRandRange;
      this._nudgeTimer = setTimeout(() => this.triggerNudge(), delay);
    },

    async triggerNudge() {
      if (this.streaming || !this.draftText.trim() || !this.apiKey) return;

      // Snapshot before nudge so it appears in the log before the nudge request
      this.saveVersion();

      const nudgeRequest = {
        role: 'user',
        type: 'nudge-request',
        content: MODE.nudgePrompt(this.draftText),
        timestamp: new Date().toISOString()
      };

      this.session.conversation.push(nudgeRequest);
      this.streaming = true;
      this.streamingType = 'nudge';
      this.streamingText = '';

      try {
        const systemPrompt = buildSystemPrompt(MODE.systemPrompt, this.session.context, this.draftText);
        const fullText = await sendMessage(
          this.apiKey, systemPrompt, this.session.conversation, MODE.maxTokensNudge,
          (partial) => {
            if (partial.startsWith('[CHAT]')) {
              this.streamingType = 'chat';
              this.streamingText = partial.replace(/^\[CHAT\]\s*/, '');
            } else if ('[CHAT]'.startsWith(partial.trimStart())) {
              // Still ambiguous — could be [CHAT] prefix, don't show yet
            } else {
              this.latestNudge = partial;
            }
          }
        );

        // Route [CHAT]-prefixed nudges to chat panel instead of nudge area
        const isChat = fullText.startsWith('[CHAT]');
        const cleanText = isChat ? fullText.replace(/^\[CHAT\]\s*/, '') : fullText;

        if (isChat) {
          this.session.conversation.push({ role: 'assistant', type: 'chat', content: cleanText, timestamp: new Date().toISOString() });
          // Bump unread count if user is on viz tab (mobile)
          if (this.activeTab !== 'chat') this.unreadChat++;
        } else {
          this.session.conversation.push({ role: 'assistant', type: 'nudge', content: cleanText, timestamp: new Date().toISOString() });
          // Toggle visibility to re-trigger fade-in
          this.nudgeVisible = false;
          this.$nextTick(() => {
            this.latestNudge = cleanText;
            this.nudgeVisible = true;
          });
        }
        await saveSession(MODE.id, this.session);
      } catch (e) {
        this.latestNudge = `(nudge error: ${e.message})`;
      }

      this.streaming = false;
      this.streamingType = '';
      this.streamingText = '';
    },

    // --- Version Control ---

    saveVersion(requestNaming = false) {
      const text = this.draftText.trim();
      if (!text) return;

      // Deduplicate (normalize whitespace for comparison)
      const versions = this.session.versions;
      const normalized = text.replace(/\s+/g, ' ');
      const lastNormalized = versions.length > 0 ? versions[versions.length - 1].text.replace(/\s+/g, ' ') : '';
      if (versions.length > 0 && normalized === lastNormalized) {
        if (requestNaming) this.nameCurrentSession();
        return;
      }

      const version = { text, timestamp: new Date().toISOString() };
      versions.push(version);
      this.versionIndex = versions.length - 1;

      // Inject snapshot into conversation
      this.session.conversation.push({
        role: 'system',
        type: 'snapshot',
        version: versions.length,
        snapshotLabel: MODE.snapshotLabel,
        content: text,
        timestamp: new Date().toISOString()
      });

      saveSession(MODE.id, this.session);
      if (requestNaming) this.nameCurrentSession();
    },

    prevVersion() {
      if (this.versionIndex <= 0) return;
      const targetIndex = this.versionIndex - 1;
      this.saveVersion();
      this.versionIndex = targetIndex;
      this.draftText = this.session.versions[this.versionIndex].text;
    },

    nextVersion() {
      if (this.versionIndex >= this.session.versions.length - 1) return;
      const targetIndex = this.versionIndex + 1;
      this.saveVersion();
      this.versionIndex = targetIndex;
      this.draftText = this.session.versions[this.versionIndex].text;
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
          const label = msg.snapshotLabel || MODE.snapshotLabel;
          md += `---\n*${label} v${msg.version}*\n\n> ${msg.content.split('\n').join('\n> ')}\n\n---\n\n`;
        } else if (msg.type === 'nudge') {
          md += `*Nudge: ${msg.content}*\n\n`;
        }
      }

      if (this.session.versions.length > 0) {
        md += `## ${MODE.draftLabel} Versions\n\n`;
        for (let i = 0; i < this.session.versions.length; i++) {
          const v = this.session.versions[i];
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
