// The chat: conversations in the sidebar, messages with Markdown and a fold-out thought, the composer with
// model and thinking choice, and the key screen. Requests go through window.umay; the page never holds the key.
(() => {
  const $ = id => document.getElementById(id);
  const messagesEl = $('messages');
  const emptyEl = $('empty');
  const input = $('input');
  const sendButton = $('send');
  const modelSelect = $('model');
  const thinkingSelect = $('thinking');
  const chatList = $('chat-list');
  const keyPanel = $('key-panel');
  const chatSection = $('chat');

  const store = {
    get: (name, fallback) => { try { return localStorage.getItem(name) ?? fallback; } catch { return fallback; } },
    set: (name, value) => { try { localStorage.setItem(name, value); } catch { /* not important */ } },
  };
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const seconds = value => `${value.toFixed(1).replace('.', ',')} sn`;

  let chats = [];
  let current = { id: newId(), title: 'Yeni sohbet', messages: [] };
  let busy = null;
  let modelNames = {};

  // ---------- Markdown ----------

  marked.use({ gfm: true, breaks: false });
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer'); }
  });

  function markdown(target, text) {
    target.innerHTML = DOMPurify.sanitize(marked.parse(text ?? ''), { FORBID_TAGS: ['style', 'img'], FORBID_ATTR: ['style'] });
    for (const pre of target.querySelectorAll('pre')) {
      const code = pre.querySelector('code');
      const language = /language-([\w+#.-]+)/.exec(code?.className ?? '')?.[1];
      const head = document.createElement('div');
      head.className = 'code-head';
      const label = document.createElement('span');
      label.textContent = language ?? 'kod';
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'link';
      copy.textContent = 'Kopyala';
      copy.addEventListener('click', () => copyText(code?.textContent ?? '', copy));
      head.append(label, copy);
      pre.before(head);
      const wrap = document.createElement('div');
      wrap.className = 'code';
      head.before(wrap);
      wrap.append(head, pre);
    }
  }

  async function copyText(text, button) {
    try { await navigator.clipboard.writeText(text); button.textContent = 'Kopyalandı'; }
    catch { button.textContent = 'Kopyalanamadı'; }
    setTimeout(() => { button.textContent = 'Kopyala'; }, 1500);
  }

  // ---------- Messages ----------

  function messageView(message) {
    const box = document.createElement('article');
    box.className = `message ${message.role}`;
    if (message.role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = message.content;
      box.append(bubble);
      return { box, update() {} };
    }
    const thought = document.createElement('details');
    thought.className = 'thought';
    const summary = document.createElement('summary');
    const thoughtText = document.createElement('div');
    thoughtText.className = 'thought-text';
    thought.append(summary, thoughtText);
    const body = document.createElement('div');
    body.className = 'md';
    const meta = document.createElement('div');
    meta.className = 'meta';
    box.append(thought, body, meta);

    let scheduled = false;
    const update = () => {
      thought.hidden = !message.reasoning;
      summary.textContent = message.pending && !message.content ? 'Düşünüyor…' : 'Düşündü';
      thoughtText.textContent = message.reasoning ?? '';
      if (message.error) {
        body.className = 'md error';
        body.textContent = message.error;
      } else if (message.pending && !message.content && !message.reasoning) {
        body.className = 'md waiting';
        body.textContent = 'Umay yanıtlıyor…';
      } else {
        body.className = 'md';
        markdown(body, message.content + (message.pending ? ' ▍' : ''));
      }
      meta.replaceChildren();
      if (!message.pending && !message.error) {
        const parts = [modelNames[message.model] ?? message.model, message.seconds ? seconds(message.seconds) : '', message.stopped ? 'durduruldu' : ''].filter(Boolean);
        const info = document.createElement('span');
        info.textContent = parts.join(' · ');
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'link';
        copy.textContent = 'Kopyala';
        copy.addEventListener('click', () => copyText(message.content, copy));
        meta.append(info, copy);
      }
    };
    update();
    // Pieces arrive many times a second; drawing once a frame is enough.
    return {
      box,
      update: () => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => { scheduled = false; update(); stickToBottom(); });
      },
    };
  }

  let pinned = true;
  messagesEl.addEventListener('scroll', () => {
    pinned = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 40;
  });
  const stickToBottom = () => { if (pinned) messagesEl.scrollTop = messagesEl.scrollHeight; };

  function renderMessages() {
    for (const node of [...messagesEl.children]) if (node !== emptyEl) node.remove();
    emptyEl.hidden = current.messages.length > 0;
    for (const message of current.messages) messagesEl.append(messageView(message).box);
    pinned = true;
    stickToBottom();
  }

  // ---------- Sending ----------

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    const user = { role: 'user', content: text };
    // Failed and empty replies are shown but not sent back to Umay.
    const history = current.messages.filter(item => !item.error && item.content.trim());
    const reply = { role: 'assistant', content: '', reasoning: '', pending: true, model: modelSelect.value };
    current.messages.push(user, reply);
    if (current.messages.length === 2) current.title = text.replace(/\s+/g, ' ').slice(0, 48);
    emptyEl.hidden = true;
    messagesEl.append(messageView(user).box);
    const view = messageView(reply);
    messagesEl.append(view.box);
    pinned = true;
    stickToBottom();
    input.value = '';
    resize();

    const requestId = newId();
    busy = { id: requestId, reply, view };
    setBusy(true);
    const thinking = { on: true, off: false }[thinkingSelect.value] ?? null;
    await window.umay.chat.send({ id: requestId, model: modelSelect.value, thinking, messages: [...history, user].map(({ role, content }) => ({ role, content })) });
  }

  window.umay.chat.onEvent(event => {
    if (!busy || event.id !== busy.id) return;
    const { reply, view } = busy;
    if (event.type === 'text') reply.content += event.text;
    else if (event.type === 'reasoning') reply.reasoning += event.text;
    else {
      reply.pending = false;
      if (event.type === 'done') Object.assign(reply, { model: event.model, seconds: event.seconds });
      if (event.type === 'stopped') reply.stopped = true;
      if (event.type === 'error') reply.error = event.message;
      busy = null;
      setBusy(false);
      if (event.type === 'error' && /anahtar/i.test(event.message)) openKeyPanel(true);
      saveCurrent();
    }
    view.update();
  });

  function setBusy(on) {
    sendButton.textContent = on ? 'Durdur' : 'Gönder';
    sendButton.classList.toggle('stop', on);
    modelSelect.disabled = on;
    thinkingSelect.disabled = on;
  }

  async function saveCurrent() {
    const saved = await window.umay.chats.save({ ...current, messages: current.messages.map(({ pending, ...rest }) => rest) });
    chats = [saved, ...chats.filter(chat => chat.id !== saved.id)];
    renderList();
  }

  $('composer').addEventListener('submit', event => {
    event.preventDefault();
    if (busy) window.umay.chat.stop(busy.id);
    else send(input.value);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!busy) send(input.value);
    }
  });
  const resize = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 220)}px`; };
  input.addEventListener('input', resize);
  for (const idea of $('ideas').querySelectorAll('button')) idea.addEventListener('click', () => send(idea.textContent));

  // ---------- Conversations ----------

  function renderList() {
    chatList.replaceChildren();
    if (!chats.length) {
      const none = document.createElement('div');
      none.className = 'side-empty';
      none.textContent = 'Henüz sohbet yok';
      chatList.append(none);
    }
    for (const chat of chats) {
      const row = document.createElement('div');
      row.className = `chat-item${chat.id === current.id ? ' active' : ''}`;
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'chat-open';
      open.textContent = chat.title;
      open.title = chat.title;
      open.addEventListener('click', () => openChat(chat.id));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chat-remove';
      remove.textContent = '×';
      remove.title = 'Sil';
      remove.addEventListener('click', async () => {
        await window.umay.chats.remove(chat.id);
        chats = chats.filter(item => item.id !== chat.id);
        if (current.id === chat.id) newChat(); else renderList();
      });
      row.append(open, remove);
      chatList.append(row);
    }
  }

  function openChat(id) {
    if (busy) return;
    const chat = chats.find(item => item.id === id);
    if (!chat) return;
    current = structuredClone(chat);
    renderMessages();
    renderList();
    input.focus();
  }

  function newChat() {
    if (busy) return;
    current = { id: newId(), title: 'Yeni sohbet', messages: [] };
    renderMessages();
    renderList();
    input.focus();
  }
  $('new-chat').addEventListener('click', newChat);

  // ---------- Models ----------

  async function loadModels() {
    const models = await window.umay.models();
    modelNames = Object.fromEntries(models.map(model => [model.id, model.name]));
    modelSelect.replaceChildren(...models.map(model => new Option(model.name, model.id)));
    const saved = store.get('model', 'umay-akilli');
    modelSelect.value = models.some(model => model.id === saved) ? saved : models[0].id;
    thinkingSelect.value = store.get('thinking', 'auto');
  }
  modelSelect.addEventListener('change', () => store.set('model', modelSelect.value));
  thinkingSelect.addEventListener('change', () => store.set('thinking', thinkingSelect.value));

  // ---------- Key ----------

  const keyMessage = $('key-message');
  const keyInput = $('key-input');

  async function openKeyPanel(fromSettings) {
    const status = await window.umay.key.status();
    keyPanel.hidden = false;
    chatSection.hidden = true;
    $('key-actions').hidden = !status.saved && !fromSettings;
    $('key-delete').hidden = !status.saved;
    $('key-cli').hidden = !status.cli;
    keyMessage.textContent = status.saved ? 'Kayıtlı bir anahtar var. Yenisini girersen onun yerine geçer.' : '';
    keyMessage.className = 'key-message';
    keyInput.value = '';
    keyInput.focus();
  }
  function closeKeyPanel() {
    keyPanel.hidden = true;
    chatSection.hidden = false;
    input.focus();
  }
  const keyResult = (result, saved) => {
    keyMessage.textContent = result.ok ? saved : result.message;
    keyMessage.className = `key-message ${result.ok ? 'good' : 'bad'}`;
    if (result.ok) setTimeout(closeKeyPanel, 900);
  };

  $('key-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!keyInput.value.trim()) return;
    $('key-save').disabled = true;
    keyMessage.textContent = 'Anahtar Umay\'a soruluyor…';
    keyMessage.className = 'key-message';
    try {
      keyResult(await window.umay.key.save(keyInput.value), 'Anahtar doğrulandı ve kaydedildi.');
    } catch (error) {
      keyResult({ ok: false, message: String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    } finally { $('key-save').disabled = false; keyInput.value = ''; }
  });
  $('key-cli').addEventListener('click', async () => {
    keyMessage.textContent = 'Umay CLI\'deki anahtar okunuyor…';
    keyResult(await window.umay.key.importCli(), 'Umay CLI\'deki anahtar alındı ve kaydedildi.');
  });
  $('key-delete').addEventListener('click', async () => {
    await window.umay.key.remove();
    openKeyPanel(false);
    keyMessage.textContent = 'Anahtar silindi.';
  });
  $('key-close').addEventListener('click', closeKeyPanel);
  $('settings-button').addEventListener('click', () => (keyPanel.hidden ? openKeyPanel(true) : closeKeyPanel()));

  // ---------- Start ----------

  (async () => {
    await loadModels();
    chats = await window.umay.chats.list();
    renderList();
    renderMessages();
    const status = await window.umay.key.status();
    if (!status.saved) openKeyPanel(false);
    else input.focus();
  })();
})();
