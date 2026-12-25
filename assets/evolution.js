(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const KEY = 'jarvis-workspace-v1';
  let selectedId = null;
  let backend = '';
  let currentProposal = null;
  let statusReady = false;
  const state = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  function base() {
    const raw = state()?.settings?.apiEndpoint || '';
    return raw.trim().replace(/\/api\/chat\/?$/i, '').replace(/\/$/, '');
  }
  async function api(path, options = {}) {
    if (!backend) backend = base();
    if (!backend) throw new Error('Set your backend URL in JARVIS Settings first.');
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${backend}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  function toast(message) {
    const el = $('#toast'); if (!el) return;
    el.textContent = message; el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3200);
  }
  function make(tag, value, className) {
    const el = document.createElement(tag);
    if (value !== undefined && value !== null) el.textContent = String(value);
    if (className) el.className = className;
    return el;
  }
  function setMessage(id, message) { const el = $(`#${id}`); if (el) el.textContent = message || ''; }
  function statusLabel(value) {
    return ({ proposed:'AWAITING REVIEW', review_requested:'PULL REQUEST OPEN', installed:'INSTALLED', rejected:'REJECTED' })[value] || String(value || 'UNKNOWN').toUpperCase();
  }
  function statusTone(value) {
    return value === 'installed' ? 'evolution-ok' : ['rejected'].includes(value) ? 'evolution-bad' : 'evolution-warn';
  }
  async function loadStatus() {
    backend = base(); statusReady = false;
    const badge = $('#evolutionStatusBadge');
    if (!backend) {
      if (badge) badge.textContent = 'BACKEND REQUIRED';
      setMessage('evolutionStatus', 'Add your hosted backend URL in Settings. Then sign in through Connectors to unlock the Evolution Engine.');
      return;
    }
    try {
      const data = await api('/api/evolution/status');
      statusReady = Boolean(data.enabled && data.requiresSupabase);
      if (badge) { badge.textContent = statusReady ? 'READY FOR REVIEWED UPDATES' : 'SETUP REQUIRED'; badge.classList.toggle('coming-badge', !statusReady); }
      setMessage('evolutionStatus', data.message + (data.repository ? ` Repository: ${data.repository} · Base branch: ${data.baseBranch}.` : ''));
      if (!data.requiresSupabase) setMessage('evolutionStatus', 'Supabase/PostgreSQL is not connected. Configure DATABASE_URL before creating proposals.');
      if (!data.enabled) setMessage('evolutionStatus', 'GitHub is not configured. Add JARVIS_GITHUB_TOKEN and JARVIS_GITHUB_REPOSITORY to the backend environment.');
    } catch (error) {
      if (badge) badge.textContent = 'SIGN IN REQUIRED';
      setMessage('evolutionStatus', `${error.message} Open Connectors and sign in to your JARVIS workspace.`);
    }
  }
  async function loadList() {
    const container = $('#evolutionProposalList'); if (!container) return;
    container.replaceChildren(make('div', 'Loading proposals…', 'empty-state'));
    try {
      const data = await api('/api/evolution/proposals');
      container.replaceChildren();
      if (!data.proposals?.length) { container.append(make('div', 'No update proposals yet. Describe your first improvement above.', 'empty-state')); return; }
      data.proposals.forEach(item => {
        const row = make('article', undefined, 'integration-item evolution-item');
        const top = make('div', undefined, 'evolution-item-top');
        top.append(make('strong', item.summary || item.description));
        top.append(make('small', statusLabel(item.status), statusTone(item.status)));
        row.append(top);
        row.append(make('p', item.description));
        row.append(make('small', `${new Date(item.createdAt).toLocaleString()} · ${(item.changes || []).length} file(s) changed`));
        const button = make('button', 'Review proposal', 'outline-button small-outline');
        button.type = 'button'; button.dataset.evoReview = item.id;
        row.append(button); container.append(row);
      });
    } catch (error) { container.replaceChildren(make('div', error.message, 'empty-state')); }
  }
  function renderDetail(item) {
    currentProposal = item;
    const detail = $('#evolutionDetail'); detail.hidden = false;
    setMessage('evolutionDetailTitle', item.summary || 'JARVIS update proposal');
    setMessage('evolutionDetailState', statusLabel(item.status));
    $('#evolutionDetailState').className = `coming-badge ${statusTone(item.status)}`;
    setMessage('evolutionDescription', item.description);
    setMessage('evolutionRisk', item.risk || 'No risk assessment supplied. Review each file carefully.');
    const plan = $('#evolutionTestPlan'); plan.replaceChildren();
    (item.testPlan || []).forEach(line => plan.append(make('li', line)));
    if (!item.testPlan?.length) plan.append(make('li', 'Run the repository CI checks and manually test the changed workflow.'));
    const files = $('#evolutionFiles'); files.replaceChildren();
    (item.changes || []).forEach(change => {
      const row = make('article', undefined, 'evolution-file');
      const head = make('div', undefined, 'evolution-file-head');
      const code = make('code', change.path);
      const badge = make('small', change.action.toUpperCase(), 'evolution-warn');
      head.append(code, badge); row.append(head);
      row.append(make('p', change.reason));
      if (typeof change.content === 'string') {
        const preview = document.createElement('details');
        const summary = make('summary', 'Preview generated file content');
        const pre = make('pre'); pre.textContent = change.content;
        preview.append(summary, pre); row.append(preview);
      }
      files.append(row);
    });
    const prBox = $('#evolutionPullRequest'); prBox.hidden = true; prBox.replaceChildren();
    if (item.pullRequest?.url) {
      prBox.hidden = false;
      prBox.append(make('strong', `GitHub pull request #${item.pullRequest.number} · ${item.pullRequest.state}`));
      prBox.append(document.createTextNode(' '));
      const link = make('a', 'Open and inspect pull request'); link.href = item.pullRequest.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      prBox.append(link);
    }
    const checksBox = $('#evolutionChecks'); checksBox.hidden = !item.checks; checksBox.replaceChildren();
    if (item.checks) renderChecks(item.checks);
    renderActions(item);
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderChecks(checks) {
    const box = $('#evolutionChecks'); box.hidden = false; box.replaceChildren();
    box.append(make('strong', `GitHub validation: ${checks.state || 'unknown'}`));
    box.append(make('p', checks.message || 'Check status retrieved.'));
    (checks.checks || []).forEach(check => {
      const row = make('div', undefined, 'evolution-check-row');
      row.append(make('span', check.name)); row.append(make('span', check.conclusion || check.status, check.conclusion === 'success' ? 'evolution-ok' : check.conclusion && check.conclusion !== 'success' ? 'evolution-bad' : 'evolution-warn'));
      box.append(row);
    });
  }
  function addAction(container, label, action, className = 'outline-button') {
    const button = make('button', label, className); button.type = 'button'; button.dataset.evoAction = action; button.dataset.proposalId = currentProposal.id; container.append(button);
  }
  function renderActions(item) {
    const actions = $('#evolutionActions'); actions.replaceChildren();
    if (item.status === 'proposed') {
      addAction(actions, 'Approve proposal & create GitHub PR', 'prepare', 'primary-button');
      addAction(actions, 'Reject proposal', 'reject', 'danger-button');
    } else if (item.status === 'review_requested') {
      addAction(actions, 'Refresh GitHub checks', 'checks');
      if (item.checks?.ready) addAction(actions, 'Install update (merge PR)', 'install', 'primary-button');
      addAction(actions, 'Reject & close PR', 'reject', 'danger-button');
    } else if (item.status === 'installed') {
      actions.append(make('p', `Installed on ${item.installedAt ? new Date(item.installedAt).toLocaleString() : 'GitHub'}. Check your deployment workflow to confirm the live app is updated.`));
    } else if (item.status === 'rejected') actions.append(make('p', 'This proposal was rejected. It has not been installed.'));
  }
  async function openProposal(id) {
    try { const data = await api(`/api/evolution/proposals/${encodeURIComponent(id)}`); selectedId = id; renderDetail(data.proposal); }
    catch (error) { toast(error.message); }
  }
  async function submitProposal(event) {
    event.preventDefault();
    if (!statusReady) { await loadStatus(); if (!statusReady) return toast('Complete the GitHub, Supabase and sign-in setup shown above first.'); }
    const prompt = $('#evolutionPrompt').value.trim(); if (prompt.length < 10) return;
    const button = $('#evolutionPromptForm button[type="submit"]'); button.disabled = true;
    setMessage('evolutionCreateStatus', 'JARVIS is reading the configured GitHub source files and preparing a safe proposal…');
    try {
      const data = await api('/api/evolution/proposals', { method:'POST', body:JSON.stringify({ description:prompt }) });
      $('#evolutionPrompt').value = ''; setMessage('evolutionCreateStatus', 'Proposal created. Review the summary, risks and generated file content below.');
      await loadList(); selectedId = data.proposal.id; renderDetail(data.proposal); toast('Update proposal ready for review.');
    } catch (error) { setMessage('evolutionCreateStatus', error.message); }
    finally { button.disabled = false; }
  }
  async function handleAction(action, id) {
    if (!id) return;
    const confirmMessages = {
      prepare: 'Approve this proposal and allow JARVIS to create a separate GitHub branch and pull request? It will not merge or install the update yet.',
      install: 'INSTALL THIS UPDATE? This will merge the reviewed pull request into the configured base branch. Any connected GitHub deployment workflow may then publish it.',
      reject: 'Reject this proposal? Any open JARVIS review pull request will be closed. The code will not be installed.'
    };
    if (confirmMessages[action] && !window.confirm(confirmMessages[action])) return;
    const buttons = [...$('#evolutionActions').querySelectorAll('button')]; buttons.forEach(b => b.disabled = true);
    try {
      if (action === 'checks') {
        const data = await api(`/api/evolution/proposals/${encodeURIComponent(id)}/checks`);
        renderChecks(data.checks); await openProposal(id); toast(data.checks.message);
      } else if (action === 'prepare') {
        const data = await api(`/api/evolution/proposals/${encodeURIComponent(id)}/prepare`, { method:'POST', body:JSON.stringify({ confirmed:true }) });
        renderDetail(data.proposal); await loadList(); toast('GitHub review pull request created.');
      } else if (action === 'install') {
        const data = await api(`/api/evolution/proposals/${encodeURIComponent(id)}/install`, { method:'POST', body:JSON.stringify({ confirmed:true }) });
        renderDetail(data.proposal); await loadList(); toast(data.message || 'Update merged.');
      } else if (action === 'reject') {
        const data = await api(`/api/evolution/proposals/${encodeURIComponent(id)}/reject`, { method:'POST', body:JSON.stringify({ confirmed:true }) });
        renderDetail(data.proposal); await loadList(); toast('Proposal rejected.');
      }
    } catch (error) {
      toast(error.message);
      if (action === 'checks' || action === 'install') {
        try { await openProposal(id); } catch { /* the original message is already shown */ }
      }
    } finally { buttons.forEach(b => b.disabled = false); }
  }
  function wire() {
    $('#evolutionPromptForm')?.addEventListener('submit', submitProposal);
    $('#refreshEvolution')?.addEventListener('click', async () => { await loadStatus(); await loadList(); if (selectedId) await openProposal(selectedId); });
    document.addEventListener('click', event => {
      const review = event.target.closest('[data-evo-review]'); if (review) { openProposal(review.dataset.evoReview); return; }
      const action = event.target.closest('[data-evo-action]'); if (action) handleAction(action.dataset.evoAction, action.dataset.proposalId);
      const view = event.target.closest('[data-view]')?.dataset.view;
      if (view === 'evolution') { loadStatus(); loadList(); }
    });
    window.addEventListener('jarvis-authenticated', () => { loadStatus(); loadList(); });
    window.addEventListener('jarvis-settings-updated', () => { backend = base(); loadStatus(); loadList(); });
  }
  wire();
  if (location.hash === '#evolution') { loadStatus(); loadList(); }
})();
