(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const STORAGE_KEY = 'jarvis-workspace-v1';
  const defaultState = { tasks: [], notes: [], activity: [], settings: { apiEndpoint: '', speakReplies: false, compactTime: true, computerBridgeUrl: 'http://127.0.0.1:3210' } };
  let state = loadState();
  let recognition = null;
  let isListening = false;
  let continuousVoice = false;
  let voiceRequestPending = false;
  let selectedAgent = 'orchestrator';
  let backendAuthenticated = false;
  let toastTimer;

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!saved || typeof saved !== 'object') return structuredClone(defaultState);
      return { ...structuredClone(defaultState), ...saved, settings: { ...defaultState.settings, ...(saved.settings || {}) }, tasks: Array.isArray(saved.tasks) ? saved.tasks : [], notes: Array.isArray(saved.notes) ? saved.notes : [], activity: Array.isArray(saved.activity) ? saved.activity : [] };
    } catch { return structuredClone(defaultState); }
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { showToast('Could not save. Browser storage may be full.'); }
    renderAll();
  }
  function uid() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
  function relativeTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return 'Recently';
    return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function logActivity(message) {
    state.activity.unshift({ id: uid(), message, createdAt: new Date().toISOString() });
    state.activity = state.activity.slice(0, 8);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* state remains usable for this session */ }
  }
  function showToast(message) {
    const toast = $('#toast'); if (!toast) return;
    toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
  }
  function showModal(title, message) {
    $('#modalTitle').textContent = title; $('#modalText').textContent = message; $('#modalBackdrop').hidden = false;
  }
  function hideModal() { $('#modalBackdrop').hidden = true; }
  function navigate(view) {
    const valid = ['dashboard','assistant','tasks','notes','automations','research','agents','connectors','computer','settings','memory','documents','business','security','mobile','evolution'].includes(view) ? view : 'dashboard';
    $$('.view').forEach(section => section.classList.toggle('active', section.id === `view-${valid}`));
    $$('.nav-item[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === valid));
    $('#pageTitle').textContent = ({dashboard:'Dashboard',assistant:'AI Assistant',tasks:'Tasks',notes:'Knowledge & Notes',automations:'Automations',research:'Web Research',agents:'AI Agents',connectors:'Connectors',computer:'Computer Control',settings:'Settings',memory:'Long-term Memory',documents:'Document Studio',business:'Business & Creative',security:'Security Centre',mobile:'Mobile Companion',evolution:'Evolution Engine'})[valid];
    $('#sidebar').classList.remove('open');
    if (valid === 'settings') populateSettings();
    if (valid === 'assistant') setTimeout(() => $('#chatInput').focus(), 100);
    if (valid === 'connectors') { refreshAuthStatus(); }
    if (valid === 'computer') { $('#computerBridgeUrl').value = state.settings.computerBridgeUrl || 'http://127.0.0.1:3210'; }
    window.location.hash = valid;
  }
  function renderTasks() {
    const open = state.tasks.filter(t => !t.done), done = state.tasks.filter(t => t.done);
    $('#taskNavCount').textContent = open.length;
    $('#openTaskStat').textContent = open.length;
    $('#completedStat').textContent = done.length;
    $('#allTasksStat').textContent = state.tasks.length;
    $('#progressTasksStat').textContent = open.length;
    $('#doneTasksStat').textContent = done.length;
    $('#settingsTaskCount').textContent = state.tasks.length;
    const dashboard = $('#dashboardTasks');
    const topTasks = open.slice(0, 4);
    dashboard.innerHTML = topTasks.length ? topTasks.map(task => `<div class="compact-item"><button class="check-circle" data-toggle-task="${escapeHtml(task.id)}" aria-label="Complete ${escapeHtml(task.title)}">✓</button><span>${escapeHtml(task.title)}</span><i class="priority-dot ${escapeHtml(task.priority)}"></i></div>`).join('') : '<div class="empty-state">You are all caught up. Add a task to get started.</div>';
    const filter = $('#taskFilter')?.value || 'all';
    const visible = state.tasks.filter(t => filter === 'all' || (filter === 'open' && !t.done) || (filter === 'done' && t.done));
    $('#taskList').innerHTML = visible.length ? visible.map(task => `<div class="task-row ${task.done ? 'done' : ''}"><button class="check-circle ${task.done ? 'done' : ''}" data-toggle-task="${escapeHtml(task.id)}" aria-label="${task.done ? 'Mark active' : 'Complete task'}">✓</button><div class="task-row-main"><strong>${escapeHtml(task.title)}</strong><small>${task.due ? `Due ${escapeHtml(task.due)}` : 'No due date'} · Added ${relativeTime(task.createdAt)}</small></div><span class="priority-label ${escapeHtml(task.priority)}">${escapeHtml(task.priority.toUpperCase())}</span><button class="delete-button" data-delete-task="${escapeHtml(task.id)}" aria-label="Delete task">×</button></div>`).join('') : '<div class="empty-state">No tasks in this view. Add a task above to begin.</div>';
  }
  function renderNotes() {
    $('#notesStat').textContent = state.notes.length; $('#settingsNoteCount').textContent = state.notes.length; $('#noteCountLabel').textContent = `${state.notes.length} NOTE${state.notes.length === 1 ? '' : 'S'}`;
    $('#notesList').innerHTML = state.notes.length ? state.notes.slice().reverse().map(note => `<article class="note-card"><h4>${escapeHtml(note.title)}</h4><p>${escapeHtml(note.content)}</p><div class="note-card-foot"><span>${relativeTime(note.createdAt)}</span><button data-delete-note="${escapeHtml(note.id)}" aria-label="Delete note">Delete ×</button></div></article>`).join('') : '<div class="empty-state" style="grid-column:1/-1">Your notes will appear here. Capture your first idea using the form.</div>';
  }
  function renderActivity() {
    $('#activityList').innerHTML = state.activity.length ? state.activity.slice(0,5).map(item => `<div class="activity-row"><span class="activity-marker"></span><div><strong>${escapeHtml(item.message)}</strong><small>${relativeTime(item.createdAt)}</small></div></div>`).join('') : '<div class="empty-state">Your recent actions will appear here.</div>';
  }
  function renderAll() { renderTasks(); renderNotes(); renderActivity(); updateConnectionStatus(); }
  function updateConnectionStatus() {
    const connected = Boolean(state.settings.apiEndpoint);
    $('#connectionLabel').textContent = connected ? 'API ENDPOINT SET' : 'LOCAL MODE';
    $('#connectionDescription').textContent = connected ? 'A remote AI backend is configured.' : 'Your assistant is running in this browser.';
    $('#settingsAiMode').textContent = connected ? 'Remote backend' : 'Demo mode';
    $('#topStatus').textContent = connected ? 'BACKEND CONFIGURED' : 'SYSTEM ONLINE';
  }
  function updateClock() {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
    $('#dateLabel').textContent = now.toLocaleDateString([], {weekday:'short', month:'short', day:'numeric'}).toUpperCase();
  }
  function populateSettings() {
    $('#apiEndpoint').value = state.settings.apiEndpoint || '';
    $('#speakReplies').checked = Boolean(state.settings.speakReplies);
    $('#compactTime').checked = state.settings.compactTime !== false;
    $('#settingsFeedback').textContent = '';
  }
  function addTask(title, priority='normal', due='') {
    state.tasks.push({ id:uid(), title:title.trim(), priority, due, done:false, createdAt:new Date().toISOString() });
    logActivity(`Added task: ${title.trim()}`); saveState();
  }
  function toggleTask(id) {
    const task = state.tasks.find(item => item.id === id); if (!task) return;
    task.done = !task.done; logActivity(`${task.done ? 'Completed' : 'Reopened'} task: ${task.title}`); saveState();
  }
  function deleteTask(id) {
    const task = state.tasks.find(item => item.id === id); if (!task) return;
    state.tasks = state.tasks.filter(item => item.id !== id); logActivity(`Deleted task: ${task.title}`); saveState(); showToast('Task deleted.');
  }
  function addNote(title, content) {
    state.notes.push({ id:uid(), title:title.trim(), content:content.trim(), createdAt:new Date().toISOString() });
    logActivity(`Saved note: ${title.trim()}`); saveState();
  }
  function deleteNote(id) {
    const note = state.notes.find(item => item.id === id); if (!note) return;
    state.notes = state.notes.filter(item => item.id !== id); logActivity(`Deleted note: ${note.title}`); saveState(); showToast('Note deleted.');
  }

  const chatHistory = [];
  function addMessage(role, content) {
    const container = $('#chatMessages');
    const wrapper = document.createElement('div'); wrapper.className = `message ${role === 'user' ? 'user-message' : 'assistant-message'}`;
    const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.textContent = role === 'user' ? 'G' : 'J';
    const body = document.createElement('div'); body.className = 'message-body';
    const meta = document.createElement('div'); meta.className = 'message-meta'; meta.textContent = `${role === 'user' ? 'YOU' : 'JARVIS'} `;
    const time = document.createElement('span'); time.textContent = new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); meta.append(time);
    const bubble = document.createElement('div'); bubble.className = 'message-bubble'; bubble.textContent = content;
    body.append(meta,bubble); wrapper.append(avatar,body); container.append(wrapper); container.scrollTop = container.scrollHeight;
    return wrapper;
  }
  function demoReply(message) {
    const lower = message.toLowerCase();
    if (/\b(plan|organis|organize|schedule|day)\b/.test(lower)) {
      const open = state.tasks.filter(task => !task.done);
      return `Let's make the day manageable.\n\n${open.length ? `You currently have ${open.length} open task${open.length===1?'':'s'}: ${open.slice(0,3).map(t=>t.title).join('; ')}.\n\n` : 'You have no open tasks saved yet.\n\n'}Start with the most important outcome, reserve focused time for it, then handle smaller tasks. I can add tasks to your local workspace when you tell me what to capture.\n\nI'm in demo mode, so connect an AI backend in Settings for more capable, live answers.`;
    }
    if (/\b(task|todo|to-do)\b/.test(lower)) return 'I can keep a task list in this browser. Open the Tasks section to add priorities, due dates and mark work complete. Your local data stays in this browser unless you export it.';
    if (/\b(note|remember|save)\b/.test(lower)) return 'You can capture ideas in Knowledge & Notes. Notes are saved locally in this browser. For long-term or cross-device memory, connect a secure backend and storage service.';
    if (/\b(email|gmail)\b/.test(lower)) return 'Open Connectors to connect Gmail through Google OAuth. JARVIS can list inbox messages and save a draft for your review. This app does not expose an email-sending endpoint.';
    if (/\b(search|research|latest|current|internet|web)\b/.test(lower)) return 'Open Web Research to search current sources. First deploy the backend and configure TAVILY_API_KEY; add OPENAI_API_KEY for source-grounded research summaries.';
    if (/\bwho are you|your name|jarvis\b/.test(lower)) return 'I am JARVIS — your personal AI workspace. In this starter version I can manage local tasks and notes, and use browser voice features. Connect an AI backend in Settings to enable live model responses.';
    return `I received your message: “${message}”\n\nI'm currently running in local demo mode. I can demonstrate the workspace, manage tasks and notes, and use browser speech features. To enable intelligent AI responses, deploy the optional backend and add its endpoint in Settings. Keep API keys on the server, never in this page.`;
  }
  function addTyping() {
    const el = document.createElement('div'); el.className = 'message assistant-message'; el.id = 'typingIndicator';
    el.innerHTML = '<div class="message-avatar">J</div><div class="message-body"><div class="message-meta">JARVIS <span>THINKING</span></div><div class="message-bubble"><div class="typing-dots"><span></span><span></span><span></span></div></div></div>';
    $('#chatMessages').append(el); $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
  }
  function apiBase() { return (state.settings.apiEndpoint || '').trim().replace(/\/api\/chat\/?$/i, '').replace(/\/$/, ''); }
  function apiUrl(path) { const base = apiBase(); if (!base) throw new Error('Set your backend /api/chat URL in Settings first.'); return `${base}${path}`; }
  async function apiRequest(path, options = {}) {
    const response = await fetch(apiUrl(path), { ...options, credentials: 'include', headers: { ...(options.headers || {}), ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type':'application/json' } : {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Backend request failed (${response.status}).`);
    return data;
  }
  async function getAssistantReply(message) {
    const endpoint = state.settings.apiEndpoint.trim();
    if (!endpoint) return demoReply(message);
    if (/\b(research|latest|current|today|news|search the web|internet search)\b/i.test(message)) {
      const data = await apiRequest('/api/agents/run', { method:'POST', body:JSON.stringify({ agent:'research', prompt:message }) });
      const sources = (data.sources || []).map((item, index) => `[${index + 1}] ${item.title} — ${item.url}`).join('\n');
      return `${data.answer || data.reply || ''}${sources ? `\n\nSources:\n${sources}` : ''}`;
    }
    const history = chatHistory.slice(-16).map(item => ({ role:item.role, content:item.content }));
    const data = await apiRequest('/api/chat', { method:'POST', body:JSON.stringify({ messages:[...history, {role:'user',content:message}] }) });
    const reply = data.reply || data.message || data.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) throw new Error('The backend returned an empty response.');
    return reply.trim();
  }
  async function sendMessage(message) {
    const clean = message.trim(); if (!clean) return;
    $('#chatSuggestions').style.display = 'none'; $('#chatInput').value = ''; resizeChatInput();
    addMessage('user', clean); chatHistory.push({role:'user',content:clean});
    const typing = addTyping(); $('#assistantMode').textContent = 'PROCESSING REQUEST';
    try {
      const reply = await getAssistantReply(clean);
      typing.remove(); addMessage('assistant', reply); chatHistory.push({role:'assistant',content:reply});
      if (state.settings.speakReplies || continuousVoice || voiceRequestPending) speak(reply);
      logActivity('Completed an assistant conversation'); renderActivity();
    } catch (error) {
      typing.remove(); const messageText = `I couldn't reach the AI backend. ${error.message} Check the endpoint in Settings. You can still use local tasks and notes.`;
      addMessage('assistant', messageText); chatHistory.push({role:'assistant',content:messageText}); if (continuousVoice || voiceRequestPending) speak(messageText);
    } finally { voiceRequestPending = false; $('#assistantMode').textContent = 'READY TO ASSIST'; }
  }
  function resizeChatInput() { const input=$('#chatInput'); input.style.height='auto'; input.style.height=`${Math.min(input.scrollHeight,110)}px`; }
  function speak(text) {
    if (!('speechSynthesis' in window)) { showToast('Speech output is not supported in this browser.'); if (continuousVoice) setTimeout(() => { if (continuousVoice && !isListening) startListening(); }, 700); return; }
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text); utterance.rate = 1; utterance.pitch = 1.02; utterance.onend = () => { if (continuousVoice) setTimeout(() => { if (continuousVoice && !isListening) startListening(); }, 700); }; window.speechSynthesis.speak(utterance);
  }
  function stopListening() {
    if (recognition && isListening) recognition.stop();
    isListening = false; $('#micButton').classList.remove('listening'); $('#voiceVisual').classList.remove('active');
    $('#voiceTitle').textContent = 'Voice mode ready'; $('#voiceDescription').textContent = 'Use your microphone to speak to JARVIS. Browser support and microphone permission are required.';
    $('#voiceToggle').innerHTML = 'Start listening <span>⌁</span>';
  }
  function startListening() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { showModal('Voice input unavailable','Your browser does not expose speech recognition. Try a supported browser such as Chrome, and make sure the site is served over HTTPS. You can still type messages and use speech output where available.'); return; }
    if (isListening) { stopListening(); return; }
    recognition = new SpeechRecognition(); recognition.lang = navigator.language || 'en-US'; recognition.interimResults = true; recognition.continuous = false;
    recognition.onstart = () => { isListening = true; $('#micButton').classList.add('listening'); $('#voiceVisual').classList.add('active'); $('#voiceTitle').textContent = 'Listening...'; $('#voiceDescription').textContent = 'Speak clearly. JARVIS will process your words when you finish.'; $('#voiceToggle').textContent = 'Stop listening'; $('#assistantMode').textContent = 'LISTENING'; };
    recognition.onresult = event => { let transcript = ''; for (let i=event.resultIndex;i<event.results.length;i++) transcript += event.results[i][0].transcript; $('#chatInput').value = transcript; resizeChatInput(); if (event.results[event.results.length-1].isFinal) { voiceRequestPending = true; sendMessage(transcript); } };
    recognition.onerror = event => { if (event.error !== 'aborted') showToast(`Voice input: ${event.error}`); stopListening(); };
    recognition.onend = () => { stopListening(); if (!continuousVoice) $('#assistantMode').textContent = 'READY TO ASSIST'; };
    try { recognition.start(); } catch { showToast('Could not start microphone. Please try again.'); stopListening(); }
  }
  async function refreshAuthStatus() {
    const authPanel = $('#backendAuthPanel');
    const connectorWorkspace = $('#connectorWorkspace');
    const authStatus = $('#backendAuthStatus');

    // Keep the private-workspace sign-in panel discoverable before the
    // hosted backend URL is configured or while the backend is offline.
    authPanel.hidden = false;
    connectorWorkspace.hidden = true;
    backendAuthenticated = false;

    if (!apiBase()) {
      authStatus.textContent = 'Backend URL not configured. Open Settings → AI Connection and save your hosted backend URL ending in /api/chat. Then return here to sign in.';
      $('#googleConnectorMessage').textContent = 'Connect your hosted backend before connecting Google services.';
      return;
    }

    authStatus.textContent = 'Checking private backend connection…';
    try {
      const response = await fetch(apiUrl('/api/auth/status'), { credentials:'include' });
      if (!response.ok) throw new Error(`Backend returned HTTP ${response.status}`);
      const data = await response.json();
      backendAuthenticated = Boolean(data.authenticated) || !data.authRequired;
      authPanel.hidden = !data.authRequired || backendAuthenticated;
      connectorWorkspace.hidden = !backendAuthenticated;

      if (data.authRequired && !backendAuthenticated) {
        authStatus.textContent = 'Backend connected. Enter your private workspace password to sign in.';
      } else if (backendAuthenticated) {
        authStatus.textContent = 'Private workspace authenticated.';
        await refreshGoogleStatus();
      } else {
        authStatus.textContent = 'Backend connected. Authentication is not required by this backend.';
      }
    } catch (error) {
      backendAuthenticated = false;
      authPanel.hidden = false;
      connectorWorkspace.hidden = true;
      authStatus.textContent = `Cannot reach the private backend: ${error.message}. Check the backend URL and confirm that the hosted service is deployed and running.`;
      $('#googleConnectorMessage').textContent = 'Google services are unavailable until the private backend is reachable and authenticated.';
    }
  }
  async function refreshGoogleStatus() {
    try {
      const data = await apiRequest('/api/google/status');
      $('#googleStatusBadge').textContent = data.connected ? 'GOOGLE CONNECTED' : (data.configured ? 'NOT CONNECTED' : 'OAUTH NOT CONFIGURED');
      $('#googleStatusBadge').classList.toggle('coming-badge', !data.connected);
      $('#googleAccountLabel').textContent = data.connected ? `Connected as ${data.email || 'Google account'}` : 'Not connected';
      $('#googleConnect').hidden = !data.configured || data.connected;
      $('#googleDisconnect').hidden = !data.connected;
      ['#loadGmail','#loadCalendar','#createGmailDraft','#createCalendarEvent','#sendGmail'].forEach(selector => { $(selector).disabled = !data.connected; });
      if (!data.configured) $('#googleConnectorMessage').textContent = 'Google OAuth is not configured on the backend. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.';
      else $('#googleConnectorMessage').textContent = 'Permissions: read and compose Gmail, read/create calendar events. Email sending is exposed only through a separate confirmation step.';
    } catch (error) {
      $('#googleStatusBadge').textContent = 'CONNECTION CHECK FAILED'; $('#googleConnectorMessage').textContent = error.message;
    }
  }
  function renderResearch(data) {
    $('#researchAnswer').hidden = false; $('#researchAnswer').textContent = data.answer || 'No research summary was returned.';
    const results = data.sources || [];
    const container = $('#researchResults'); container.innerHTML = '';
    if (!results.length) { container.innerHTML = '<div class="empty-state">No web sources were returned.</div>'; return; }
    results.forEach((item, index) => {
      const card = document.createElement('article'); card.className = 'research-result';
      const title = document.createElement('a'); title.href = item.url; title.target = '_blank'; title.rel = 'noopener noreferrer'; title.textContent = `[${index + 1}] ${item.title || item.url}`;
      const meta = document.createElement('small'); meta.textContent = `${item.domain || ''}${item.publishedDate ? ` · ${item.publishedDate}` : ''}`;
      const excerpt = document.createElement('p'); excerpt.textContent = item.content || '';
      card.append(title, meta, excerpt); container.append(card);
    });
  }
  function setAgent(agent) {
    selectedAgent = agent;
    $$('[data-agent-card]').forEach(card => card.classList.toggle('selected', card.dataset.agentCard === agent));
    $('#selectedAgentLabel').textContent = agent.toUpperCase();
  }
  function renderAgentOutput(data) {
    const output = $('#agentResult'); output.hidden = false; output.innerHTML = '';
    const content = document.createElement('div'); content.className = 'agent-output-text'; content.textContent = data.answer || data.reply || 'The agent returned no text.'; output.append(content);
    if (Array.isArray(data.sources) && data.sources.length) {
      const heading = document.createElement('strong'); heading.textContent = 'Research sources'; output.append(heading);
      data.sources.forEach((source, i) => { const link = document.createElement('a'); link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = `[${i + 1}] ${source.title || source.url}`; output.append(link); });
    }
  }
  async function openGmailMessage(id) {
    try { const data=await apiRequest(`/api/integrations/gmail/messages/${encodeURIComponent(id)}`); const m=data.message; showModal(m.subject||'Gmail message',`${m.from}\n${m.date}\n\n${m.body||m.snippet||'No readable body was returned.'}`); }
    catch(error){showToast(error.message)}
  }
  async function loadGmail() {
    $('#gmailMessages').innerHTML = '<div class="empty-state">Loading Gmail messages…</div>';
    try {
      const data = await apiRequest('/api/integrations/gmail/messages?maxResults=10');
      const target = $('#gmailMessages'); target.innerHTML = '';
      if (!data.messages?.length) { target.innerHTML = '<div class="empty-state">No messages found.</div>'; return; }
      data.messages.forEach(message => {
        const row = document.createElement('article'); row.className = 'integration-item gmail-message-row'; row.dataset.messageId = message.id; row.tabIndex=0; row.setAttribute('role','button'); row.title='Open message details';
        const heading = document.createElement('strong'); heading.textContent = `${message.unread ? '● ' : ''}${message.subject}`;
        const from = document.createElement('small'); from.textContent = `${message.from} · ${message.date}`;
        const snippet = document.createElement('p'); snippet.textContent = message.snippet;
        row.append(heading, from, snippet); target.append(row);
      });
    } catch (error) { $('#gmailMessages').textContent = error.message; }
  }
  async function loadCalendar() {
    $('#calendarEvents').innerHTML = '<div class="empty-state">Loading calendar events…</div>';
    try {
      const data = await apiRequest('/api/integrations/calendar/events');
      const target = $('#calendarEvents'); target.innerHTML = '';
      if (!data.events?.length) { target.innerHTML = '<div class="empty-state">No upcoming events found.</div>'; return; }
      data.events.forEach(event => {
        const row = document.createElement('article'); row.className = 'integration-item';
        const title = document.createElement('strong'); title.textContent = event.summary;
        const date = document.createElement('small'); date.textContent = new Date(event.start).toLocaleString();
        row.append(title, date);
        if (event.htmlLink) { const link = document.createElement('a'); link.href = event.htmlLink; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Open in Google Calendar'; row.append(link); }
        const actions=document.createElement('div');actions.className='calendar-event-actions';
        const edit=document.createElement('button');edit.type='button';edit.className='outline-button small-outline';edit.textContent='Edit title';edit.addEventListener('click',async()=>{const next=window.prompt('Update calendar event title:',event.summary);if(!next||!next.trim())return;try{await apiRequest(`/api/integrations/calendar/events/${encodeURIComponent(event.id)}`,{method:'PATCH',body:JSON.stringify({summary:next.trim()})});await loadCalendar();showToast('Calendar event updated.')}catch(e){showToast(e.message)}});
        const remove=document.createElement('button');remove.type='button';remove.className='text-button';remove.textContent='Delete';remove.addEventListener('click',async()=>{if(!window.confirm(`Delete this Google Calendar event?\n\n${event.summary}`))return;try{await apiRequest(`/api/integrations/calendar/events/${encodeURIComponent(event.id)}`,{method:'DELETE',body:JSON.stringify({confirmed:true})});await loadCalendar();showToast('Calendar event deleted.')}catch(e){showToast(e.message)}});actions.append(edit,remove);row.append(actions);
        target.append(row);
      });
    } catch (error) { $('#calendarEvents').textContent = error.message; }
  }
  async function checkComputerBridge() {
    const base = ($('#computerBridgeUrl').value || state.settings.computerBridgeUrl || 'http://127.0.0.1:3210').trim().replace(/\/$/, '');
    try {
      const response = await fetch(`${base}/api/health`, { method:'GET' });
      const data = await response.json();
      if (!response.ok || data.status !== 'ok') throw new Error('Local browser bridge did not return an OK status.');
      $('#computerStatusBadge').textContent = 'LOCAL BRIDGE ONLINE'; $('#computerStatusBadge').classList.remove('coming-badge');
      $('#computerResult').textContent = `Bridge online. Approved hosts: ${(data.allowedHosts || []).join(', ')}. Browser open: ${data.browserOpen ? 'yes' : 'no'}.`;
    } catch (error) {
      $('#computerStatusBadge').textContent = 'LOCAL BRIDGE OFFLINE'; $('#computerStatusBadge').classList.add('coming-badge');
      $('#computerResult').textContent = `Could not reach local bridge: ${error.message}. Start local-control and check its URL and allowed origins.`;
    }
  }
  async function openComputerWebsite(url) {
    const base = ($('#computerBridgeUrl').value || state.settings.computerBridgeUrl || 'http://127.0.0.1:3210').trim().replace(/\/$/, '');
    const token = $('#computerBridgeToken').value.trim();
    if (!token) throw new Error('Enter the local control token first.');
    if (!/^https?:\/\//i.test(url)) throw new Error('Enter a complete HTTP or HTTPS URL.');
    if (!window.confirm(`Authorise JARVIS to open this website in the dedicated local browser?\n\n${url}\n\nThe local bridge can inspect the page and perform only the separately approved limited actions shown in Computer Control. It will not submit forms or perform blocked sensitive actions.`)) return;
    const response = await fetch(`${base}/api/open`, { method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`}, body:JSON.stringify({url}) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Local browser request failed (${response.status}).`);
    $('#computerResult').textContent = `Opened: ${data.title || data.url}. ${data.note || ''}`;
    showToast('Approved website opened in the local browser.');
  }

  function bindEvents() {
    document.addEventListener('click', event => {
      const viewButton = event.target.closest('[data-view]'); if (viewButton) { navigate(viewButton.dataset.view); return; }
      const quick = event.target.closest('[data-quick]'); if (quick) { navigate('assistant'); sendMessage(quick.dataset.quick); return; }
      const suggestion = event.target.closest('[data-suggestion]'); if (suggestion) { sendMessage(suggestion.dataset.suggestion); return; }
      const toggle = event.target.closest('[data-toggle-task]'); if (toggle) { toggleTask(toggle.dataset.toggleTask); return; }
      const delTask = event.target.closest('[data-delete-task]'); if (delTask) { deleteTask(delTask.dataset.deleteTask); return; }
      const delNote = event.target.closest('[data-delete-note]'); if (delNote) { deleteNote(delNote.dataset.deleteNote); return; }
      const automation = event.target.closest('[data-automation]'); if (automation) { showModal(automation.dataset.automation, 'This is a setup template only. To activate it, connect the relevant service through OAuth on a secure backend, configure its permissions and implement the workflow. No background action has been started.'); return; }
      const agentCard = event.target.closest('[data-agent-card]'); if (agentCard) { setAgent(agentCard.dataset.agentCard); return; }
      const gmailRow = event.target.closest('.gmail-message-row'); if (gmailRow) { openGmailMessage(gmailRow.dataset.messageId); return; }
    });
    $('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $('#topSettings').addEventListener('click', () => navigate('settings'));
    $('#taskForm').addEventListener('submit', event => { event.preventDefault(); const title=$('#taskInput').value.trim(); if (!title) return; addTask(title,$('#taskPriority').value,$('#taskDue').value); $('#taskForm').reset(); showToast('Task added to your workspace.'); });
    $('#addTaskTop').addEventListener('click', () => { $('#taskInput').focus(); $('#taskInput').scrollIntoView({behavior:'smooth',block:'center'}); });
    $('#taskFilter').addEventListener('change', renderTasks);
    $('#noteForm').addEventListener('submit', event => { event.preventDefault(); const title=$('#noteTitle').value.trim(), content=$('#noteContent').value.trim(); if (!title || !content) return; addNote(title,content); $('#noteForm').reset(); showToast('Note saved in this browser.'); });
    $('#chatForm').addEventListener('submit', event => { event.preventDefault(); sendMessage($('#chatInput').value); });
    $('#chatInput').addEventListener('input', resizeChatInput);
    $('#chatInput').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage($('#chatInput').value); } });
    $('#micButton').addEventListener('click', startListening); $('#voiceToggle').addEventListener('click', startListening);
    $('#continuousVoice').addEventListener('change', event => { continuousVoice = event.target.checked; if (continuousVoice) { state.settings.speakReplies = true; $('#speakReplies').checked = true; showToast('Continuous voice conversation enabled.'); } else { stopListening(); showToast('Continuous voice conversation paused.'); } });
    $('#stopSpeaking').addEventListener('click', () => { continuousVoice = false; $('#continuousVoice').checked = false; if ('speechSynthesis' in window) window.speechSynthesis.cancel(); stopListening(); showToast('Voice playback stopped.'); });
    $('#clearChat').addEventListener('click', () => { chatHistory.length = 0; $('#chatMessages').innerHTML = ''; addMessage('assistant', 'Conversation cleared. What would you like to work on next?'); $('#chatSuggestions').style.display='flex'; });
    $('#settingsForm').addEventListener('submit', event => { event.preventDefault(); const endpoint=$('#apiEndpoint').value.trim(); if (endpoint && !/^https:\/\//i.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\//i.test(endpoint)) { showToast('Use an HTTPS URL for a hosted backend.'); return; } state.settings.apiEndpoint=endpoint; state.settings.speakReplies=$('#speakReplies').checked; state.settings.compactTime=$('#compactTime').checked; saveState(); $('#settingsFeedback').textContent='Settings saved in this browser.'; showToast('JARVIS settings saved.'); refreshAuthStatus(); window.dispatchEvent(new Event('jarvis-settings-updated')); });
    $('#researchForm').addEventListener('submit', async event => {
      event.preventDefault(); const query = $('#researchQuery').value.trim(); if (!query) return;
      $('#researchStatus').textContent = 'Searching the live web and analysing the returned sources…'; $('#researchAnswer').hidden = true; $('#researchResults').innerHTML = '';
      try { const data = await apiRequest('/api/research', { method:'POST', body:JSON.stringify({ query, depth:$('#researchDepth').value }) }); renderResearch(data); $('#researchStatus').textContent = `Research complete · ${data.sources?.length || 0} sources retrieved.`; logActivity(`Researched: ${query}`); renderActivity(); }
      catch (error) { $('#researchStatus').textContent = error.message; }
    });
    $('#agentForm').addEventListener('submit', async event => {
      event.preventDefault(); const prompt = $('#agentPrompt').value.trim(); if (!prompt) return;
      $('#agentStatus').textContent = `${selectedAgent} agent is working…`; $('#agentResult').hidden = true;
      try { const data = await apiRequest('/api/agents/run', { method:'POST', body:JSON.stringify({ agent:selectedAgent, prompt }) }); renderAgentOutput(data); $('#agentStatus').textContent = `Completed by ${data.agent || selectedAgent}.`; logActivity(`Agent completed a task: ${data.agent || selectedAgent}`); renderActivity(); }
      catch (error) { $('#agentStatus').textContent = error.message; }
    });
    $('#backendLoginForm').addEventListener('submit', async event => {
      event.preventDefault(); $('#backendAuthStatus').textContent = 'Signing in…';
      try { await apiRequest('/api/auth/login', { method:'POST', body:JSON.stringify({ password:$('#backendPassword').value }) }); $('#backendPassword').value = ''; $('#backendAuthStatus').textContent = 'Signed in successfully.'; await refreshAuthStatus(); window.dispatchEvent(new Event('jarvis-authenticated')); showToast('JARVIS workspace unlocked.'); }
      catch (error) { $('#backendAuthStatus').textContent = error.message; }
    });
    $('#googleConnect').addEventListener('click', () => { if (!backendAuthenticated) { refreshAuthStatus(); return; } window.location.assign(apiUrl('/api/google/connect')); });
    $('#workspaceLogout').addEventListener('click', async () => { try { await apiRequest('/api/auth/logout', { method:'POST', body:'{}' }); backendAuthenticated=false; await refreshAuthStatus(); showToast('Signed out of JARVIS backend.'); } catch (error) { showToast(error.message); } });
    $('#googleDisconnect').addEventListener('click', async () => { if (!window.confirm('Disconnect Google from this JARVIS workspace?')) return; try { await apiRequest('/api/google/disconnect', { method:'POST', body:'{}' }); await refreshGoogleStatus(); $('#gmailMessages').innerHTML = '<div class="empty-state">Google is disconnected.</div>'; $('#calendarEvents').innerHTML = '<div class="empty-state">Google is disconnected.</div>'; showToast('Google disconnected.'); } catch (error) { showToast(error.message); } });
    $('#loadGmail').addEventListener('click', loadGmail); $('#loadCalendar').addEventListener('click', loadCalendar);
    $('#gmailDraftForm').addEventListener('submit', async event => {
      event.preventDefault(); const payload = { to:$('#draftTo').value.trim(), subject:$('#draftSubject').value.trim(), body:$('#draftBody').value.trim() };
      try { const data = await apiRequest('/api/integrations/gmail/drafts', { method:'POST', body:JSON.stringify(payload) }); $('#googleConnectorMessage').textContent = data.message; $('#gmailDraftForm').reset(); showToast('Gmail draft saved for review.'); }
      catch (error) { showToast(error.message); }
    });
    $('#calendarEventForm').addEventListener('submit', async event => {
      event.preventDefault(); const summary = $('#eventTitle').value.trim(), startValue = $('#eventStart').value, endValue = $('#eventEnd').value;
      if (!window.confirm(`Create this Google Calendar event?\n\n${summary}\n${new Date(startValue).toLocaleString()} – ${new Date(endValue).toLocaleString()}`)) return;
      try { const data = await apiRequest('/api/integrations/calendar/events', { method:'POST', body:JSON.stringify({ summary, description:$('#eventDescription').value.trim(), start:new Date(startValue).toISOString(), end:new Date(endValue).toISOString() }) }); $('#googleConnectorMessage').textContent = data.message; $('#calendarEventForm').reset(); await loadCalendar(); showToast('Calendar event created.'); }
      catch (error) { showToast(error.message); }
    });
    $('#computerSettingsForm').addEventListener('submit', event => { event.preventDefault(); const url=$('#computerBridgeUrl').value.trim(); if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(url)) { showToast('For safety, the bridge must use localhost or 127.0.0.1.'); return; } state.settings.computerBridgeUrl=url; saveState(); showToast('Local bridge address saved.'); checkComputerBridge(); });
    $('#checkComputerBridge').addEventListener('click', checkComputerBridge);
    $('#closeComputerBrowser').addEventListener('click', async () => {
      const base = ($('#computerBridgeUrl').value || state.settings.computerBridgeUrl || 'http://127.0.0.1:3210').trim().replace(/\/$/, '');
      const token = $('#computerBridgeToken').value.trim();
      if (!token) { showToast('Enter the local control token first.'); return; }
      try { const response = await fetch(`${base}/api/close`, { method:'POST', headers:{'Authorization':`Bearer ${token}`,'Content-Type':'application/json'}, body:'{}' }); const data=await response.json().catch(()=>({})); if (!response.ok) throw new Error(data.error || 'Could not close the local browser.'); $('#computerResult').textContent='The dedicated local browser has been closed.'; showToast('Local browser closed.'); }
      catch (error) { $('#computerResult').textContent=error.message; }
    });
    $('#computerOpenForm').addEventListener('submit', async event => { event.preventDefault(); try { await openComputerWebsite($('#computerTargetUrl').value.trim()); } catch (error) { $('#computerResult').textContent = error.message; } });
    $('#exportData').addEventListener('click', () => { const blob = new Blob([JSON.stringify(state,null,2)],{type:'application/json'}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='jarvis-workspace-export.json'; a.click(); URL.revokeObjectURL(url); showToast('Workspace export prepared.'); });
    $('#clearData').addEventListener('click', () => { showModal('Clear local workspace?', 'This permanently removes the tasks, notes, activity and settings saved in this browser. Export your data first if you need a backup. Choose Clear local data below to continue.'); $('#modalOk').textContent='Clear local data'; $('#modalOk').onclick=() => { state=structuredClone(defaultState); localStorage.removeItem(STORAGE_KEY); chatHistory.length=0; $('#chatMessages').innerHTML=''; addMessage('assistant','Hello. I am JARVIS. Your local workspace has been reset.'); populateSettings(); renderAll(); hideModal(); $('#modalOk').onclick=hideModal; $('#modalOk').textContent='Understood'; showToast('Local data cleared.'); }; });
    $('#modalClose').addEventListener('click', () => { hideModal(); $('#modalOk').onclick=hideModal; $('#modalOk').textContent='Understood'; });
    $('#modalOk').addEventListener('click', () => { hideModal(); $('#modalOk').onclick=hideModal; $('#modalOk').textContent='Understood'; });
    $('#modalBackdrop').addEventListener('click', event => { if (event.target === $('#modalBackdrop')) hideModal(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') { hideModal(); $('#sidebar').classList.remove('open'); } });
  }
  function init() {
    bindEvents(); renderAll(); updateClock(); setInterval(updateClock,30000); populateSettings();
    const hash = window.location.hash.replace('#',''); if (hash && $('#view-'+hash)) navigate(hash);
    const query = new URLSearchParams(window.location.search); if (query.get('google') === 'connected') { navigate('connectors'); showToast('Google account connected.'); history.replaceState({}, '', `${window.location.pathname}#connectors`); } else if (query.get('google') === 'denied') { navigate('connectors'); showToast('Google connection was cancelled.'); history.replaceState({}, '', `${window.location.pathname}#connectors`); }
    $('#computerBridgeUrl').value = state.settings.computerBridgeUrl || 'http://127.0.0.1:3210';
    logActivity('JARVIS workspace opened'); renderActivity(); refreshAuthStatus();
  }
  init();
})();
