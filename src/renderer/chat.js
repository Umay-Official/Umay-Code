// The chat: conversations in the sidebar, messages with Markdown, a fold-out thought and tool cards, the
// composer with project folder, model and thinking choice, and the key screen. Requests go through
// window.umay; the page never holds the key.
(() => {
  const $ = id => document.getElementById(id);
  const messagesEl = $('messages');
  const emptyEl = $('empty');
  const input = $('input');
  const sendButton = $('send');
  const modelSelect = $('model');
  const thinkingSelect = $('thinking');
  const folderButton = $('folder');
  const folderClear = $('folder-clear');
  const chatList = $('chat-list');
  const keyPanel = $('key-panel');
  const chatSection = $('chat');

  const store = {
    get: (name, fallback) => { try { return localStorage.getItem(name) ?? fallback; } catch { return fallback; } },
    set: (name, value) => { try { localStorage.setItem(name, value); } catch { /* not important */ } },
  };
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const seconds = value => `${value.toFixed(1).replace('.', ',')} sn`;
  const size = chars => (chars < 1024 ? `${chars} karakter` : `${(chars / 1024).toFixed(1).replace('.', ',')} KB`);
  const baseName = folder => folder?.split(/[\\/]/).filter(Boolean).pop() ?? '';
  const sameFolder = (a, b) => Boolean(a && b) && a.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase() === b.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  // The folder followed by a separator, whichever slash and letter case a path uses.
  const folderPattern = folder => new RegExp(`${folder.split(/[\\/]+/).filter(Boolean).map(piece => piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]')}[\\\\/]`, 'gi');
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  let chats = [];
  let current = { id: newId(), title: 'Yeni sohbet', messages: [], folder: store.get('folder', '') || undefined };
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
      const head = el('div', 'code-head');
      const copy = el('button', 'link', 'Kopyala');
      copy.type = 'button';
      copy.addEventListener('click', () => copyText(code?.textContent ?? '', copy));
      head.append(el('span', '', language ?? 'kod'), copy);
      const wrap = el('div', 'code');
      pre.before(wrap);
      wrap.append(head, pre);
    }
  }

  async function copyText(text, button) {
    const label = button.textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = 'Kopyalandı'; }
    catch { button.textContent = 'Kopyalanamadı'; }
    setTimeout(() => { button.textContent = label; }, 1500);
  }

  // ---------- Tool cards ----------

  const LABELS = { read_file: 'Oku', list_dir: 'Listele', search_files: 'Ara', write_file: 'Yaz', append_file: 'Ekle', edit_file: 'Düzenle', run_command: 'Çalıştır', run_python: 'Python',
    start_process: 'Başlat', process_output: 'Süreç çıktısı', stop_process: 'Süreci durdur', check_url: 'Adresi kontrol et' };
  function summary(part) {
    const { name, args = {} } = part;
    if (name === 'run_command' || name === 'start_process') return String(args.command ?? '').split('\n')[0];
    if (name === 'check_url') return String(args.url ?? '');
    if (name === 'process_output' || name === 'stop_process') return String(args.id ?? '');
    if (name === 'run_python') return `${String(args.code ?? '').split('\n').length} satır kod`;
    if (name === 'search_files') return `"${args.pattern ?? ''}"${args.path && args.path !== '.' ? ` · ${args.path}` : ''}`;
    if (name === 'list_dir') return `${args.path ?? '.'}${args.pattern && args.pattern !== '*' ? ` · ${args.pattern}` : ''}${args.recursive ? ' · alt klasörler' : ''}`;
    return String(args.path ?? '');
  }

  function previewView(preview) {
    if (!preview) return el('div');
    const box = el('div', 'preview');
    if (preview.warning) box.append(el('div', 'preview-warning', preview.warning));
    const pre = el('pre');
    if (preview.kind === 'diff') {
      for (const line of preview.text.split('\n')) {
        if (/^(---|\+\+\+) [ab]\//.test(line)) continue;
        const kind = line.startsWith('@@') ? 'hunk' : line.startsWith('+++') ? 'file' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : '';
        pre.append(el('span', `line ${kind}`, `${line}\n`));
      }
    } else pre.textContent = preview.kind === 'command' ? `$ ${preview.text}` : preview.text;
    box.append(pre);
    return box;
  }

  function toolCard(part, requestId) {
    const card = el('div', `tool ${part.status}${part.status === 'done' ? (part.ok ? ' ok' : ' fail') : ''}`);
    const head = el('div', 'tool-head');
    const icon = { running: '◌', approval: '?', done: part.ok ? '✓' : '✗' }[part.status] ?? '•';
    head.append(el('span', 'tool-icon', icon), el('strong', '', LABELS[part.name] ?? part.name), el('span', 'tool-arg', summary(part)));
    card.append(head);
    if (part.status === 'approval') {
      card.append(previewView(part.preview));
      const actions = el('div', 'tool-actions');
      const answer = verdict => () => {
        for (const button of actions.querySelectorAll('button')) button.disabled = true;
        window.umay.chat.approve(requestId, part.callId, verdict);
      };
      const yes = el('button', 'primary small', 'Onayla');
      const no = el('button', 'secondary small', 'Reddet');
      const always = el('button', 'link', 'Bu sohbette hep onayla');
      for (const [button, verdict] of [[yes, 'yes'], [no, 'no'], [always, 'always']]) { button.type = 'button'; button.addEventListener('click', answer(verdict)); }
      actions.append(yes, no, always);
      card.append(actions);
      if (!requestId) for (const button of actions.querySelectorAll('button')) button.disabled = true;
    } else if (part.status === 'done' && part.result) {
      const details = el('details', 'tool-result');
      // Paths in results are absolute; inside the project folder its own name is enough.
      const short = current.folder ? part.result.replace(folderPattern(current.folder), '') : part.result;
      details.append(el('summary', '', short.split('\n')[0].slice(0, 160)), el('pre', '', part.result));
      card.append(details);
    }
    return card;
  }

  // ---------- Messages ----------

  function messageView(message, requestId) {
    const box = el('article', `message ${message.role}`);
    if (message.role === 'user') {
      box.append(el('div', 'bubble', message.content));
      return { box, update() {} };
    }
    const thought = el('details', 'thought');
    const thoughtTitle = el('summary');
    const thoughtText = el('div', 'thought-text');
    thought.append(thoughtTitle, thoughtText);
    const body = el('div', 'parts');
    const meta = el('div', 'meta');
    // While Umay works: what it is doing and for how long. Tool calls are hidden while they stream, so without
    // this line nothing on screen moves while a long file is being written.
    const activity = el('div', 'activity');
    box.append(thought, body, activity, meta);
    const drawActivity = () => {
      activity.hidden = !message.pending;
      if (!message.pending) return;
      const elapsed = Math.floor((Date.now() - (message.startedAt ?? Date.now())) / 1000);
      activity.replaceChildren(el('span', 'activity-dot'), el('span', 'activity-text', message.activity ?? 'Umay yanıtlıyor'), el('span', 'activity-time', `${elapsed} sn`));
    };

    const draw = () => {
      thought.hidden = !message.reasoning;
      thoughtTitle.textContent = message.pending && !message.content && !message.parts?.length ? 'Düşünüyor…' : 'Düşündü';
      thoughtText.textContent = message.reasoning ?? '';
      body.replaceChildren();
      const parts = message.parts ?? (message.content ? [{ type: 'text', text: message.content }] : []);
      parts.forEach((part, index) => {
        if (part.type === 'tool') body.append(toolCard(part, message.pending ? requestId() : null));
        else if (part.type === 'notice') body.append(el('div', 'notice', part.text));
        else {
          const text = el('div', 'md');
          const last = index === parts.length - 1;
          markdown(text, part.text + (message.pending && last && message.activity === 'Yazıyor' ? ' ▍' : ''));
          body.append(text);
        }
      });
      if (message.error) body.append(el('div', 'md error', message.error));
      drawActivity();
      meta.replaceChildren();
      if (!message.pending) {
        const info = [modelNames[message.model] ?? String(message.model ?? '').split('/').pop(), message.seconds ? seconds(message.seconds) : '', message.stopped ? 'durduruldu' : ''].filter(Boolean);
        meta.append(el('span', '', info.join(' · ')));
        if (message.content) {
          const copy = el('button', 'link', 'Kopyala');
          copy.type = 'button';
          copy.addEventListener('click', () => copyText(message.content, copy));
          meta.append(copy);
        }
        const changed = (message.parts ?? []).some(part => part.type === 'tool' && part.ok && ['write_file', 'append_file', 'edit_file'].includes(part.name));
        if (changed && current.folder) {
          const undo = el('button', 'link', 'Son dosya değişikliğini geri al');
          undo.type = 'button';
          undo.addEventListener('click', async () => {
            undo.disabled = true;
            undo.textContent = await window.umay.folder.undo(current.folder);
          });
          meta.append(undo);
        }
      }
    };
    draw();
    let scheduled = false;
    // Pieces arrive many times a second; drawing every 30 ms is enough. A timer, not requestAnimationFrame,
    // which stops while the window is hidden.
    return {
      box,
      update: () => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(() => { scheduled = false; draw(); stickToBottom(); }, 30);
      },
      tick: drawActivity,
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
    for (const message of current.messages) messagesEl.append(messageView(message, () => null).box);
    pinned = true;
    stickToBottom();
    showFolder();
  }

  // ---------- Sending ----------

  // What Umay sees of the conversation: the user's messages and, for each answer, everything the turn exchanged
  // (tool calls and results included), so a later turn knows which files were already read or changed.
  const apiHistory = messages => messages.flatMap(message => {
    if (message.role === 'user') return [{ role: 'user', content: message.content }];
    if (message.transcript?.length) return message.transcript;
    return !message.error && message.content.trim() ? [{ role: 'assistant', content: message.content }] : [];
  });

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    const user = { role: 'user', content: text };
    const history = apiHistory(current.messages);
    const reply = { role: 'assistant', content: '', reasoning: '', parts: [], pending: true, model: modelSelect.value, startedAt: Date.now(), activity: 'Umay yanıtlıyor' };
    current.messages.push(user, reply);
    if (current.messages.length === 2) current.title = text.replace(/\s+/g, ' ').slice(0, 48);
    emptyEl.hidden = true;
    messagesEl.append(messageView(user).box);
    const requestId = newId();
    const view = messageView(reply, () => requestId);
    messagesEl.append(view.box);
    pinned = true;
    stickToBottom();
    input.value = '';
    resize();

    busy = { id: requestId, reply, view, timer: setInterval(view.tick, 1000) };
    setBusy(true);
    // The conversation shows in the sidebar from its first message on.
    saveCurrent();
    const thinking = { on: true, off: false }[thinkingSelect.value] ?? null;
    await window.umay.chat.send({ id: requestId, chatId: current.id, folder: current.folder, model: modelSelect.value, thinking, messages: [...history, user] });
  }

  window.umay.chat.onEvent(event => {
    if (!busy || event.id !== busy.id) return;
    const { reply, view } = busy;
    const last = reply.parts.at(-1);
    switch (event.type) {
      case 'text':
        if (last?.type === 'text') last.text += event.text; else reply.parts.push({ type: 'text', text: event.text });
        reply.content += event.text;
        reply.activity = 'Yazıyor';
        break;
      case 'reasoning':
        reply.reasoning += event.text;
        reply.activity = 'Düşünüyor';
        break;
      case 'drafting': {
        // Only the status line changes, except when writing turns into drafting: then the typing cursor goes.
        const wasWriting = reply.activity === 'Yazıyor';
        reply.activity = event.done ? 'Yazıyor' : `${LABELS[event.name] ?? 'Araç çağrısı'} hazırlanıyor${event.path ? `: ${event.path}` : ''} · ${size(event.chars)}`;
        if (wasWriting !== (reply.activity === 'Yazıyor')) break;
        view.tick();
        return;
      }
      case 'step':
        if (reply.content && !reply.content.endsWith('\n')) reply.content += '\n\n';
        reply.activity = 'Sonraki adımı düşünüyor';
        break;
      case 'notice': reply.parts.push({ type: 'notice', text: event.text }); break;
      case 'tool': {
        const { type, id, ...tool } = event;
        const existing = reply.parts.find(part => part.type === 'tool' && part.callId === event.callId);
        if (existing) Object.assign(existing, tool); else reply.parts.push({ type: 'tool', ...tool });
        const label = LABELS[event.name] ?? event.name;
        reply.activity = { running: `${label} çalışıyor: ${summary(event).slice(0, 80)}`, approval: `${label} için onayını bekliyor`, done: 'Sonuç Umay\'a gönderiliyor' }[event.status] ?? reply.activity;
        break;
      }
      case 'done': case 'stopped': case 'error': {
        clearInterval(busy.timer);
        reply.pending = false;
        if (event.transcript?.length) reply.transcript = event.transcript;
        if (event.type === 'done') Object.assign(reply, { model: event.model, seconds: event.seconds });
        if (event.type === 'stopped') Object.assign(reply, { stopped: true, seconds: event.seconds });
        if (event.type === 'error') reply.error = event.message;
        // A card still waiting for an answer when the turn ended was never run.
        for (const part of reply.parts) if (part.type === 'tool' && part.status !== 'done') Object.assign(part, { status: 'done', ok: false, result: 'Çalıştırılmadı (yanıt durduruldu).' });
        busy = null;
        setBusy(false);
        if (event.type === 'error' && /anahtar/i.test(event.message)) openKeyPanel(true);
        saveCurrent();
        break;
      }
      default: return;
    }
    view.update();
  });

  function setBusy(on) {
    sendButton.textContent = on ? 'Durdur' : 'Gönder';
    sendButton.classList.toggle('stop', on);
    modelSelect.disabled = on;
    thinkingSelect.disabled = on;
    folderButton.disabled = on;
    folderClear.disabled = on;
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

  // ---------- Project folder ----------

  function showFolder() {
    if (typeof renderProcesses === 'function' && processList) renderProcesses();
    folderButton.textContent = current.folder ? `▸ ${baseName(current.folder)}` : 'Klasör seç';
    folderButton.title = current.folder ? `${current.folder}\nUmay bu klasördeki dosyaları okuyup düzenleyebilir. Değiştirmek için tıkla.` : 'Bir proje klasörü seç: Umay o klasördeki dosyaları okuyup düzenleyebilir';
    folderButton.classList.toggle('active', Boolean(current.folder));
    folderClear.hidden = !current.folder;
    input.placeholder = current.folder
      ? `${baseName(current.folder)} klasöründe ne yapalım?  (Enter gönderir, Shift+Enter yeni satır)`
      : 'Umay\'a yaz…  (Enter gönderir, Shift+Enter yeni satır)';
  }
  const setFolder = folder => {
    current.folder = folder || undefined;
    store.set('folder', folder ?? '');
    showFolder();
    if (current.messages.length) saveCurrent();
    input.focus();
  };
  folderButton.addEventListener('click', async () => { const folder = await window.umay.folder.pick(); if (folder) setFolder(folder); });
  folderClear.addEventListener('click', () => setFolder(null));

  // ---------- Background processes ----------

  // The servers and watchers Umay started, above the composer: what runs, where it answers, and a stop button.
  const procsEl = $('procs');
  let processList = [];
  function renderProcesses(list = processList) {
    processList = list;
    const running = list.filter(item => item.status === 'running');
    procsEl.hidden = !running.length;
    procsEl.replaceChildren(...running.map(item => {
      const row = el('div', 'proc');
      row.append(el('span', 'proc-dot'), el('span', 'proc-name', item.name), el('span', 'proc-id', item.id));
      if (!sameFolder(item.folder, current.folder)) row.append(el('span', 'proc-folder', baseName(item.folder)));
      if (item.url) {
        const open = el('button', 'link proc-url', item.url);
        open.type = 'button';
        open.title = 'Tarayıcıda aç';
        open.addEventListener('click', () => window.umay.processes.open(item.url));
        row.append(open);
      }
      const stop = el('button', 'secondary small', 'Durdur');
      stop.type = 'button';
      stop.addEventListener('click', () => { stop.disabled = true; window.umay.processes.stop(item.folder, item.id); });
      row.append(stop);
      return row;
    }));
  }
  window.umay.processes.onUpdate(renderProcesses);
  window.umay.processes.list().then(renderProcesses);

  // ---------- Conversations ----------

  function renderList() {
    chatList.replaceChildren();
    if (!chats.length) chatList.append(el('div', 'side-empty', 'Henüz sohbet yok'));
    for (const chat of chats) {
      const row = el('div', `chat-item${chat.id === current.id ? ' active' : ''}${busy && chat.id === current.id ? ' working' : ''}`);
      const open = el('button', 'chat-open');
      open.type = 'button';
      open.title = chat.folder ? `${chat.title}\n${chat.folder}` : chat.title;
      open.append(el('span', 'chat-title', chat.title));
      if (chat.folder) open.append(el('span', 'chat-folder', baseName(chat.folder)));
      open.addEventListener('click', () => openChat(chat.id));
      const remove = el('button', 'chat-remove', '×');
      remove.type = 'button';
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
    // A new conversation stays in the same project folder.
    current = { id: newId(), title: 'Yeni sohbet', messages: [], folder: current.folder };
    renderMessages();
    renderList();
    input.focus();
  }
  $('new-chat').addEventListener('click', newChat);

  // ---------- Models ----------

  async function loadModels() {
    const models = await window.umay.models();
    // The answering model may be a provider's name (deepseek-ai/...): the full table covers those too.
    modelNames = { ...(await window.umay.modelNames()), ...Object.fromEntries(models.map(model => [model.id, model.name])) };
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
