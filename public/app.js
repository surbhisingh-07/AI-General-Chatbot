(() => {
  const chatContainer = document.getElementById('chat-container');
  const welcomeScreen = document.getElementById('welcome-screen');
  const messagesEl = document.getElementById('messages');
  const formEl = document.getElementById('chat-form');
  const inputEl = document.getElementById('prompt-input');
  const sendBtn = document.getElementById('send-btn');
  const stopBtn = document.getElementById('stop-btn');
  const newChatBtn = document.getElementById('new-chat-btn');
  const modelSelect = document.getElementById('model-select');
  const charCountEl = document.getElementById('char-count');
  const errorBanner = document.getElementById('error-banner');
  const errorTextEl = document.getElementById('error-text');
  const retryBtn = document.getElementById('retry-btn');
  const starterCards = Array.from(document.querySelectorAll('.starter-card'));

  let conversation = [];
  let activeController = null;
  let lastFailedPrompt = null;
  let modelLabels = {
    'google/gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  };

  function escapeHtml(raw) {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInline(escapedText) {
    return escapedText
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  }

  function renderMarkdown(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    const segments = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
      }
      segments.push({
        type: 'code',
        lang: match[1] || 'text',
        value: match[2].replace(/\n$/, ''),
      });
      lastIndex = fenceRegex.lastIndex;
    }

    if (lastIndex < text.length) {
      segments.push({ type: 'text', value: text.slice(lastIndex) });
    }

    const htmlParts = segments.map((seg) => {
      if (seg.type === 'code') {
        const lang = escapeHtml(seg.lang);
        const code = escapeHtml(seg.value);
        return (
          `<div class="code-block">` +
          `<div class="code-header"><span>${lang}</span>` +
          `<button type="button" class="code-copy" data-copy-code="1">Copy</button></div>` +
          `<pre><code>${code}</code></pre></div>`
        );
      }

      const lines = escapeHtml(seg.value).split('\n');
      const out = [];
      let listType = null;
      let paraLines = [];

      const flushPara = () => {
        if (paraLines.length > 0) {
          out.push(`<p>${paraLines.map(formatInline).join('<br />')}</p>`);
          paraLines = [];
        }
      };

      const closeList = () => {
        if (listType) {
          out.push(`</${listType}>`);
          listType = null;
        }
      };

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          flushPara();
          closeList();
          continue;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          flushPara();
          closeList();
          const level = headingMatch[1].length;
          out.push(`<h${level}>${formatInline(headingMatch[2])}</h${level}>`);
          continue;
        }

        const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
        if (ulMatch) {
          flushPara();
          if (listType !== 'ul') {
            closeList();
            out.push('<ul>');
            listType = 'ul';
          }
          out.push(`<li>${formatInline(ulMatch[1])}</li>`);
          continue;
        }

        const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
        if (olMatch) {
          flushPara();
          if (listType !== 'ol') {
            closeList();
            out.push('<ol>');
            listType = 'ol';
          }
          out.push(`<li>${formatInline(olMatch[1])}</li>`);
          continue;
        }

        closeList();
        paraLines.push(trimmed);
      }

      flushPara();
      closeList();
      return out.join('');
    });

    return htmlParts.join('');
  }

  function autoResize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 160)}px`;
    charCountEl.textContent = `${inputEl.value.length}/4000`;
  }

  function scrollToBottom() {
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  function setError(message, failedPrompt = null) {
    if (!message) {
      errorBanner.hidden = true;
      errorTextEl.textContent = '';
      lastFailedPrompt = null;
      return;
    }
    errorTextEl.textContent = message;
    lastFailedPrompt = failedPrompt;
    retryBtn.hidden = !failedPrompt;
    errorBanner.hidden = false;
  }

  function setStreamingState(isStreaming) {
    sendBtn.hidden = isStreaming;
    stopBtn.hidden = !isStreaming;
    sendBtn.disabled = isStreaming || inputEl.value.trim().length === 0;
    modelSelect.disabled = isStreaming;
  }

  function appendUserMessage(text) {
    welcomeScreen.hidden = true;
    const wrapper = document.createElement('div');
    wrapper.className = 'msg msg-user';

    const header = document.createElement('div');
    header.className = 'msg-header';
    header.textContent = 'You';

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = text;

    wrapper.append(header, bubble);
    messagesEl.appendChild(wrapper);
    scrollToBottom();
  }

  function createAssistantMessage(modelId) {
    const wrapper = document.createElement('div');
    wrapper.className = 'msg msg-assistant';

    const header = document.createElement('div');
    header.className = 'msg-header';
    header.textContent = `AskAnything AI · ${modelLabels[modelId] || modelId}`;

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble streaming-cursor';

    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    actions.hidden = true;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-msg-action';
    copyBtn.textContent = 'Copy';

    actions.appendChild(copyBtn);
    wrapper.append(header, bubble, actions);
    messagesEl.appendChild(wrapper);
    scrollToBottom();

    return { wrapper, bubble, actions, copyBtn };
  }

  async function sendPrompt(rawText) {
    const text = rawText.trim();
    if (!text || activeController) return;

    setError(null);
    inputEl.value = '';
    autoResize();

    const modelId = modelSelect.value;
    appendUserMessage(text);
    conversation.push({ role: 'user', content: text });

    const ui = createAssistantMessage(modelId);
    const controller = new AbortController();
    activeController = controller;
    setStreamingState(true);

    let fullReply = '';

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelId, messages: conversation }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Request failed (${response.status})`);
      }

      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        fullReply += decoder.decode(value, { stream: true });
        ui.bubble.innerHTML = renderMarkdown(fullReply);
        scrollToBottom();
      }
      fullReply += decoder.decode();
      ui.bubble.innerHTML = renderMarkdown(fullReply);

      if (fullReply.trim()) {
        conversation.push({ role: 'assistant', content: fullReply });
        ui.actions.hidden = false;
        ui.copyBtn.addEventListener('click', () => copyText(fullReply, ui.copyBtn));
      } else {
        ui.wrapper.remove();
        conversation.pop();
        setError('Received an empty response. Please try again.', text);
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        if (fullReply.trim()) {
          conversation.push({ role: 'assistant', content: fullReply });
          ui.actions.hidden = false;
          ui.copyBtn.addEventListener('click', () => copyText(fullReply, ui.copyBtn));
        } else {
          ui.wrapper.remove();
          conversation.pop();
        }
      } else {
        ui.wrapper.remove();
        conversation.pop();
        setError(err.message || 'Unable to reach the AI service.', text);
      }
    } finally {
      ui.bubble.classList.remove('streaming-cursor');
      activeController = null;
      setStreamingState(false);
      inputEl.focus();
      scrollToBottom();
    }
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      const prev = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1400);
    } catch {
      btn.textContent = 'Copy failed';
    }
  }

  function resetChat() {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    conversation = [];
    messagesEl.innerHTML = '';
    welcomeScreen.hidden = false;
    setError(null);
    inputEl.value = '';
    autoResize();
    setStreamingState(false);
    inputEl.focus();
  }

  async function loadModels() {
    try {
      const res = await fetch('/api/chat');
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.models) || data.models.length === 0) return;

      modelSelect.innerHTML = '';
      modelLabels = {};
      data.models.forEach((m) => {
        modelLabels[m.id] = m.label;
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.label} (${m.provider})`;
        if (m.id === data.defaultModel) opt.selected = true;
        modelSelect.appendChild(opt);
      });
    } catch {
      // Keep default model option if metadata request fails.
    }
  }

  messagesEl.addEventListener('click', (event) => {
    const copyBtn = event.target.closest('[data-copy-code]');
    if (!copyBtn) return;
    const codeEl = copyBtn.closest('.code-block')?.querySelector('code');
    if (codeEl) copyText(codeEl.textContent || '', copyBtn);
  });

  formEl.addEventListener('submit', (event) => {
    event.preventDefault();
    sendPrompt(inputEl.value);
  });

  inputEl.addEventListener('input', () => {
    autoResize();
    if (!activeController) {
      sendBtn.disabled = inputEl.value.trim().length === 0;
    }
  });

  inputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!activeController && inputEl.value.trim().length > 0) {
        sendPrompt(inputEl.value);
      }
    }
  });

  stopBtn.addEventListener('click', () => {
    if (activeController) activeController.abort();
  });

  newChatBtn.addEventListener('click', resetChat);

  retryBtn.addEventListener('click', () => {
    if (lastFailedPrompt) {
      const prompt = lastFailedPrompt;
      setError(null);
      sendPrompt(prompt);
    }
  });

  starterCards.forEach((card) => {
    card.addEventListener('click', () => {
      const prompt = card.getAttribute('data-prompt') || '';
      sendPrompt(prompt);
    });
  });

  autoResize();
  setStreamingState(false);
  loadModels();
})();
