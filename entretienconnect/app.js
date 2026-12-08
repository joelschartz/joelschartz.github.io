// EntretienConnect (web) · grande surface de travail : Élèves · Calendrier · Messages · Envoi.
import * as M from './model.mjs?v=E6.4';
import * as Auth from './auth.mjs?v=E6.4';

export const APP_VERSION = 'E6.4';
const root = document.getElementById('ec-app');
const $ = (s, el = root) => el.querySelector(s);
const $$ = (s, el = root) => [...el.querySelectorAll(s)];
const vp = $('[data-viewport]'), world = $('[data-world]'), stage = $('[data-stage]');
const panes = {students: $('[data-pane="students"]'), calendar: $('[data-pane="calendar"]'), messages: $('[data-pane="messages"]'), send: $('[data-pane="send"]')};
const dialog = $('[data-dialog]');
const esc = M.escapeHtml;
const TOUCH = Boolean(globalThis.matchMedia?.('(pointer: coarse)')?.matches);
// ?demo : présentation de la connexion Microsoft (simulée) avec une classe fictive, à part de la vraie session
const DEMO = new URLSearchParams(location.search).has('demo');
// Envoi direct (connexion Microsoft) : simulé en démonstration, réel dès que auth.mjs contient les identifiants du CGIE
const DIRECT = DEMO || Auth.configured();
const STORE_KEY = DEMO ? 'entretienconnect-web-demo3' : 'entretienconnect-web-session', UI_KEY = 'entretienconnect-web-ui';
const PPM = 2.2; // pixels par minute dans le calendrier

// ---------- État ----------
let S = loadSession() || M.emptySnapshot();
if (DEMO && !S.students.length) S = demoSnapshot();
let demoUser = null, demoBusy = false;
const sendErrors = new Map(); // id → raison de l’échec du dernier envoi direct
const msName = () => DEMO ? demoUser : (Auth.account()?.mail || Auth.account()?.name || null);
// sélection pour l’envoi groupé : les messages pas encore envoyés sont cochés d’office
const demoOff = new Set(), demoOn = new Set(), demoPreviewed = new Set();
const demoPicked = (e, sent) => sent ? demoOn.has(e.id) : !demoOff.has(e.id);
let undoStack = [], redoStack = [];
const ui = Object.assign({kind: 'confirmation', lang: 'fr', channel: 'email', month: null}, readJson(UI_KEY) || {});
if (DEMO) { if (ui.channel === 'eb') ui.channel = 'email'; if (ui.kind === 'eb') ui.kind = 'confirmation'; }
const expanded = new Set();
let fileHandle = null, savedSig = null, storageOk = true;
let view = {zoom: 1, ox: 0, oy: 0};

function demoSnapshot() {
  const s = M.emptySnapshot();
  const names = [['Emma Rossi', 'fr', 'de'], ['Ben Müller', 'de', 'fr'], ['Chloé Martins', 'fr', 'fr'], ['David Weber', 'lb', 'de'], ['Eva Schmit', 'lb', ''], ['Felix Hoffmann', 'de', 'de'], ['Gabriel Lopes', 'fr', 'fr'], ['Hanna Kieffer', 'lb', 'lb'], ['Iris Thill', 'en', 'fr'], ['Jonas Wagner', 'de', ''], ['Lara Ferreira', 'fr', 'fr'], ['Mia Reuter', 'lb', 'de']];
  s.students = names.map(([name, l1, l2], i) => { const key = M.fold(name.split(' ')[0]).toLowerCase(); return {id: M.newId('student'), name, email1: `${key}.parent1@example.lu`, email2: l2 ? `${key}.parent2@example.lu` : '', lang1: l1, lang2: l2 || l1, ebId: ''}; });
  // lundi, mardi et jeudi de la semaine qui commence dans au moins sept jours
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + 7 + (8 - d.getDay()) % 7);
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  s.selectedDates = [0, 1, 3].map(k => { const x = new Date(d); x.setDate(d.getDate() + k); return iso(x); });
  s.settings.endMinutes = 16 * 60; // cinq rendez-vous par jour : les trois jours sont utilisés
  M.autoPlace(s);
  return s;
}
function readJson(key) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; } }
function loadSession() { const j = readJson(STORE_KEY); return j ? M.readSnapshot(j) : null; }
const sig = () => JSON.stringify(M.writeSnapshot(S));
let persistTimer = 0;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, sig()); storageOk = true; }
    catch { storageOk = false; notice('Ce navigateur ne peut plus garder la session : enregistrez un fichier (⌘S).'); }
    syncSave();
  }, 250);
}
function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify({kind: ui.kind, lang: ui.lang, channel: ui.channel, month: ui.month})); } catch {} }
const hasData = () => S.students.length > 0 || S.selectedDates.length > 0 || S.appointments.length > 0;

// Toute modification passe ici : historique, sauvegarde, rendu.
function mutation(fn, message, {skip = []} = {}) {
  const before = JSON.stringify(S);
  fn(S);
  if (JSON.stringify(S) === before) return false;
  undoStack.push(before); if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
  persist(); render({skip});
  if (message) notice(message);
  return true;
}
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(S)); S = JSON.parse(undoStack.pop()); persist(); render(); notice('Modification annulée.'); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(S)); S = JSON.parse(redoStack.pop()); persist(); render(); notice('Modification rétablie.'); }

// ---------- Messages courts ----------
let noticeTimer = 0;
function notice(text, action) {
  const box = $('[data-message]');
  box.innerHTML = esc(text) + (action ? ` <button type="button" class="ec-notice-action">${esc(action.label)}</button>` : '');
  if (action) box.querySelector('button').onclick = () => { box.parentElement.classList.remove('ec-show'); action.run(); };
  box.parentElement.classList.add('ec-show');
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => box.parentElement.classList.remove('ec-show'), action ? 7000 : 3600);
}

// ---------- Fenêtres de dialogue ----------
function ask({title, body = '', actions = [{label: 'OK', value: true, kind: 'primary'}], onOpen, wide = false}) {
  return new Promise(resolve => {
    dialog.classList.toggle('ec-dialog-wide', wide);
    dialog.innerHTML = `<form method="dialog" class="ec-dialog-form"><h2 id="ec-dialog-title">${esc(title)}</h2><div class="ec-dialog-body">${body}</div><div class="ec-dialog-actions">${actions.map((a, i) => `<button type="submit" class="ec-button ${a.kind === 'primary' ? 'ec-primary' : a.kind === 'danger' ? 'ec-danger' : ''}" value="${i}">${esc(a.label)}</button>`).join('')}</div></form>`;
    const form = dialog.querySelector('form');
    let done = false;
    const finish = value => { if (done) return; done = true; if (dialog.open) dialog.close(); resolve(value); };
    form.addEventListener('submit', e => { e.preventDefault(); const i = +(e.submitter?.value ?? actions.findIndex(a => a.kind === 'primary')); const a = actions[i]; finish(typeof a?.value === 'function' ? a.value(form) : a?.value); });
    dialog.addEventListener('cancel', () => finish(undefined), {once: true});
    dialog.addEventListener('close', () => finish(undefined), {once: true});
    dialog.showModal();
    onOpen?.(form);
    (form.querySelector('[autofocus]') || form.querySelector('.ec-dialog-actions .ec-primary'))?.focus();
  });
}
function closeMenus(except) { for (const d of $$('details[open]')) if (d !== except && !d.matches('.ec-guide,.ec-signature,.ec-sig-fold')) d.open = false; }

// ---------- Rendu ----------
function render({skip = []} = {}) {
  const active = document.activeElement, key = active?.dataset?.focus, selStart = active?.selectionStart, selEnd = active?.selectionEnd;
  if (!skip.includes('students')) renderStudents();
  if (!skip.includes('calendar')) renderCalendar();
  if (!skip.includes('messages')) renderMessages();
  if (!skip.includes('send')) renderSend();
  renderFar();
  renderHeader();
  if (key) { const el = root.querySelector(`[data-focus="${CSS.escape(key)}"]`); if (el && el !== active) { el.focus({preventScroll: true}); try { if (selStart != null) el.setSelectionRange(selStart, selEnd); } catch {} } }
  requestAnimationFrame(applyZoom);
}
function renderHeader() {
  const placed = S.appointments.filter(a => S.students.some(s => s.id === a.studentId)).length;
  $('[data-document-meta]').textContent = `${['', '1er', '2e', '3e'][+S.settings.trimester] || '1er'} trimestre · ${S.students.length} élève${S.students.length === 1 ? '' : 's'} · ${placed} rendez-vous`;
  $('[data-action="undo"]').disabled = !undoStack.length;
  $('[data-action="redo"]').disabled = !redoStack.length;
  syncSave();
}
function syncSave() {
  const btn = $('[data-save]');
  if (!hasData()) { btn.hidden = true; return; }
  btn.hidden = false;
  const clean = savedSig === sig();
  btn.classList.toggle('ec-unsaved', !clean);
  btn.innerHTML = `<span class="ec-dot" aria-hidden="true"></span>${clean ? 'Enregistré' : 'Non enregistré'}`;
  btn.title = clean ? 'Le fichier contient toutes les modifications.' : (storageOk ? 'La session est gardée dans ce navigateur. Cliquer pour l’enregistrer aussi dans un fichier (⌘S).' : 'Ce navigateur ne garde pas la session : cliquer pour enregistrer un fichier (⌘S).');
}
const langSelect = (field, value, focus) => `<select data-field="${field}" data-focus="${focus}" aria-label="Langue">${M.LANGUAGES.map(l => `<option value="${l}"${l === value ? ' selected' : ''}>${M.LANGUAGE_SHORT[l]}</option>`).join('')}</select>`;
const paneHead = (name, title, count, sub, actions = '') => `<header class="ec-pane-head"><div><h2 id="ec-h-${name}"><button type="button" data-go="${name}" title="Aller à ce volet">${esc(title)}</button>${count != null ? ` <small>${count}</small>` : ''}</h2>${sub ? `<p>${sub}</p>` : ''}</div><div class="ec-pane-actions">${actions}</div></header>`;
const icon = name => ({
  plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>',
  import: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v9M6.5 9 10 12.5 13.5 9M4 13.5v3h12v-3"/></svg>',
  sort: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M3.5 10h9M3.5 14.5h5"/></svg>',
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
  back: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11.5 5.5 7 10l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  magic: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 16 8.5-8.5M11 4.5v2M15.5 8.5h-2M14.5 5.5l-1.3 1.3M8 3.5l.5 1.5M16.5 12l-1.5-.5"/></svg>',
  copy: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6a1.5 1.5 0 0 0 1.5 1.5H7"/></svg>',
  send: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 10 16.5 4l-4.5 12.5-2.5-5z"/><path d="m9.5 11.5 7-7.5"/></svg>',
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>',
  eye: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10s2.8-5.5 7.5-5.5 7.5 5.5 7.5 5.5-2.8 5.5-7.5 5.5S2.5 10 2.5 10z"/><circle cx="10" cy="10" r="2.3"/></svg>',
  pencil: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.5 4.5 3 3-8 8H4.5v-3z"/></svg>',
  clock: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M10 6.5V10l2.5 1.5"/></svg>',
})[name] || '';

// ---------- 1 · Élèves ----------
function renderStudents() {
  const n = S.students.length;
  const actions = `<button type="button" class="ec-button" data-action="csv">${icon('import')}Importer CSV</button><details class="ec-menu ec-sort"><summary class="ec-button ec-icon" title="Trier et réglages" aria-label="Trier et réglages">${icon('sort')}</summary><div class="ec-menu-panel">${n > 1 ? '<span class="ec-menu-label">Trier</span><button type="button" data-sort="first">Prénom (A–Z)</button><button type="button" data-sort="last">Nom de famille (A–Z)</button><hr>' : ''}<label class="ec-menu-field">Langue des nouveaux contacts ${langSelect('defaultLanguage', S.settings.defaultLanguage, 'defaultLanguage')}</label></div></details>`;
  if (!n) {
    panes.students.innerHTML = paneHead('students', 'Élèves', null, 'Les enfants et les adresses de leurs parents.', '') + `<div class="ec-empty"><h3>Commencez par la liste des élèves</h3><p>Un nom par élève, avec une ou deux adresses e-mail des parents et la langue de chaque contact.</p><div class="ec-empty-actions"><button type="button" class="ec-button ec-primary ec-large" data-action="csv">${icon('import')}Importer un fichier CSV</button><button type="button" class="ec-button ec-large" data-action="paste-names">Coller une liste de noms</button><button type="button" class="ec-button ec-large" data-action="add-student">${icon('plus')}Ajouter un élève</button></div><p class="ec-hint">Format CSV : <code>nom ; e-mail ; langue ; e-mail 2 ; langue 2</code> — la première ligne peut contenir les titres. Les langues : FR, DE, EN, LU.</p></div>`;
    return;
  }
  const rows = S.students.map((s, i) => {
    const a = M.appointmentFor(S, s.id);
    const bad1 = s.email1 && !M.validEmail(s.email1), bad2 = s.email2 && !M.validEmail(s.email2);
    return `<tr data-student="${esc(s.id)}"><td class="ec-num">${i + 1}</td><td><input class="ec-name" data-field="name" data-focus="name:${esc(s.id)}" value="${esc(s.name)}" placeholder="Nom de l’élève" aria-label="Nom de l’élève" autocomplete="off" spellcheck="false"></td><td><input type="email" class="${bad1 ? 'ec-invalid' : ''}" data-field="email1" data-focus="email1:${esc(s.id)}" value="${esc(s.email1)}" placeholder="Adresse e-mail" aria-label="E-mail du contact 1" autocomplete="off" autocapitalize="off" spellcheck="false"></td><td>${langSelect('lang1', s.lang1, 'lang1:' + s.id)}</td><td><input type="email" class="${bad2 ? 'ec-invalid' : ''}" data-field="email2" data-focus="email2:${esc(s.id)}" value="${esc(s.email2)}" placeholder="Ajouter un contact" aria-label="E-mail du contact 2" autocomplete="off" autocapitalize="off" spellcheck="false"></td><td>${s.email2.trim() ? langSelect('lang2', s.lang2, 'lang2:' + s.id) : '<span class="ec-dash">—</span>'}</td><td>${a ? `<button type="button" class="ec-appt-chip" data-goto-appt="${esc(a.id)}" title="Voir dans le calendrier">${esc(M.formatDateShort(a.date))} · ${M.formatTime(a.startMinutes)}</button>` : '<span class="ec-tag">à placer</span>'}</td><td><button type="button" class="ec-icon-quiet" data-remove-student="${esc(s.id)}" aria-label="Supprimer ${esc(s.name || 'cet élève')}" title="Supprimer">${icon('close')}</button></td></tr>`;
  }).join('');
  const missing = S.students.filter(s => !s.email1.trim() && !s.email2.trim()).length;
  panes.students.innerHTML = paneHead('students', 'Élèves', n, missing ? `${missing} élève${missing > 1 ? 's' : ''} sans adresse e-mail` : 'Les enfants et les adresses de leurs parents.', actions)
    + `<table class="ec-table ec-students"><thead><tr><th class="ec-num"></th><th>Élève</th><th>Contact 1</th><th>Langue</th><th>Contact 2</th><th>Langue</th><th>Rendez-vous</th><th></th></tr></thead><tbody>${rows}</tbody></table><div class="ec-pane-foot"><button type="button" class="ec-add-row" data-action="add-student">${icon('plus')}Ajouter un élève</button></div>`;
}
panes.students.addEventListener('change', e => {
  const f = e.target.dataset.field; if (!f) return;
  if (f === 'defaultLanguage') { mutation(s => { s.settings.defaultLanguage = M.normalizeLanguage(e.target.value); }); return; }
  const id = e.target.closest('[data-student]')?.dataset.student; if (!id) return;
  const value = f.startsWith('lang') ? M.normalizeLanguage(e.target.value) : e.target.value.trim();
  mutation(s => { const st = s.students.find(x => x.id === id); if (st) st[f] = value; });
});
panes.students.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('input[data-field]')) return;
  e.preventDefault();
  const tr = e.target.closest('tr'), f = e.target.dataset.field;
  e.target.dispatchEvent(new Event('change', {bubbles: true}));
  const next = (tr?.nextElementSibling || null)?.querySelector(`[data-field="${f}"]`);
  if (next) next.focus(); else if (f === 'name') addStudent();
});
function addStudent(name = '') {
  let id;
  mutation(s => { const st = {id: M.newId('student'), name, email1: '', email2: '', lang1: s.settings.defaultLanguage, lang2: s.settings.defaultLanguage}; id = st.id; s.students.push(st); });
  requestAnimationFrame(() => root.querySelector(`[data-focus="name:${CSS.escape(id)}"]`)?.focus());
}
async function removeStudent(id) {
  const st = S.students.find(s => s.id === id); if (!st) return;
  const a = M.appointmentFor(S, id);
  if (a || st.name.trim()) {
    const ok = await ask({title: `Supprimer ${st.name || 'cet élève'} ?`, body: `<p>${a ? 'Son rendez-vous et ses états d’envoi seront aussi supprimés. ' : ''}Vous pouvez annuler avec ⌘Z.</p>`, actions: [{label: 'Annuler', value: false}, {label: 'Supprimer', value: true, kind: 'danger'}]});
    if (!ok) return;
  }
  mutation(s => M.removeStudent(s, id), `${st.name || 'Élève'} supprimé.`);
}

// ---------- Import ----------
async function importStudents(incoming, source) {
  if (!incoming.length) { notice(`Aucun élève trouvé dans ${source}.`); return; }
  let replace = false;
  if (S.students.length) {
    const known = incoming.filter(i => S.students.some(s => M.namesMatch(s.name, i.name))).length;
    const choice = await ask({title: `${incoming.length} élève${incoming.length > 1 ? 's' : ''} à importer`, body: `<p>La liste contient déjà ${S.students.length} élève${S.students.length > 1 ? 's' : ''}${known ? ` ; ${known} nom${known > 1 ? 's' : ''} y figure${known > 1 ? 'nt' : ''} déjà (leurs adresses seront mises à jour)` : ''}.</p><p class="ec-muted">« Remplacer la liste » supprime aussi les rendez-vous et les états d’envoi.</p>`, actions: [{label: 'Annuler', value: 'cancel'}, {label: 'Remplacer la liste', value: 'replace', kind: 'danger'}, {label: 'Ajouter', value: 'add', kind: 'primary'}]});
    if (!choice || choice === 'cancel') return;
    replace = choice === 'replace';
  }
  let result;
  mutation(s => {
    if (replace) { s.students = []; s.appointments = []; s.messageOverrides = {}; s.sentMessageIds = []; }
    result = M.mergeStudents(s.students, incoming, s.settings.defaultLanguage);
    s.students = result.students;
  });
  notice(`${result.added} élève${result.added === 1 ? '' : 's'} ajouté${result.added === 1 ? '' : 's'}${result.updated ? ` · ${result.updated} mis à jour` : ''}.`);
  goTo('students');
}
$('[data-csv-file]').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
  let text = '';
  try { const buf = await file.arrayBuffer(); text = new TextDecoder('utf-8', {fatal: true}).decode(buf); }
  catch { try { text = new TextDecoder('windows-1252').decode(await file.arrayBuffer()); } catch { notice('Le fichier ne peut pas être lu.'); return; } }
  importStudents(M.parseCsv(text), 'ce fichier');
});
async function pasteNames() {
  const text = await ask({title: 'Coller une liste de noms', body: '<p>Un élève par ligne. Vous pouvez aussi coller depuis Excel : nom, e-mail, langue, e-mail 2, langue 2.</p><textarea name="names" rows="10" class="ec-textarea" autofocus placeholder="Emma Rossi&#10;Ben Müller&#10;…"></textarea>', actions: [{label: 'Annuler', value: null}, {label: 'Ajouter', value: f => f.elements.names.value, kind: 'primary'}]});
  if (!text || !text.trim()) return;
  const rows = /[;\t,].*@/.test(text) ? M.parseCsv(text) : text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(name => ({name, email1: '', email2: '', lang1: '', lang2: ''}));
  importStudents(rows, 'le texte collé');
}

// ---------- 2 · Calendrier ----------
const timeOptions = (from, to, step, value) => { let o = ''; for (let m = from; m <= to; m += step) o += `<option value="${m}"${m === value ? ' selected' : ''}>${M.formatTime(m)}</option>`; return o; };
const numOptions = (values, value, unit) => values.map(v => `<option value="${v}"${v === value ? ' selected' : ''}>${v} ${unit}</option>`).join('');
function monthGrid() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const first = ui.month ? M.parseDate(ui.month + '-01') : (S.selectedDates[0] ? M.parseDate(S.selectedDates[0].slice(0, 7) + '-01') : new Date(today.getFullYear(), today.getMonth(), 1));
  const y = first.getFullYear(), m = first.getMonth(), offset = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < offset; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) {
    const date = new Date(y, m, d), iso = M.isoDate(date), wd = date.getDay(), weekend = wd === 0 || wd === 6, past = date < today;
    const on = S.selectedDates.includes(iso), count = S.appointments.filter(a => a.date === iso).length;
    const disabled = (weekend && !S.settings.allowWeekends && !on) || (past && !on);
    cells += `<button type="button" class="ec-cal-day${on ? ' ec-on' : ''}${weekend ? ' ec-weekend' : ''}" data-toggle-date="${iso}"${disabled ? ' disabled' : ''} aria-pressed="${on}" title="${esc(M.formatDayTitle(iso))}${count ? ` · ${count} rendez-vous` : ''}">${d}${count ? '<i></i>' : ''}</button>`;
  }
  return `<div class="ec-month"><div class="ec-month-head"><button type="button" class="ec-icon-quiet" data-month="-1" aria-label="Mois précédent">‹</button><strong>${M.MONTHS_FR[m]} ${y}</strong><button type="button" class="ec-icon-quiet" data-month="1" aria-label="Mois suivant">›</button></div><div class="ec-month-grid"><b>Lu</b><b>Ma</b><b>Me</b><b>Je</b><b>Ve</b><b>Sa</b><b>Di</b>${cells}</div><p class="ec-muted">${S.selectedDates.length ? `${S.selectedDates.length} jour${S.selectedDates.length > 1 ? 's' : ''} choisi${S.selectedDates.length > 1 ? 's' : ''}` : 'Touchez les jours d’entretien.'}</p></div>`;
}
function apptBlock(a) {
  const st = S.students.find(s => s.id === a.studentId), top = (a.startMinutes - S.settings.startMinutes) * PPM, h = a.durationMinutes * PPM;
  const sentAll = ['email', 'reminder'].map(ch => { const list = M.sendEntries(S, ch, new Date(0)).filter(e => e.appointment.id === a.id); return list.length && list.every(e => M.isSent(S, e)); });
  return `<div class="ec-appt${h < 38 ? ' ec-short' : ''}" data-appt="${esc(a.id)}" style="top:${top}px;height:${h}px" tabindex="0" role="button" aria-label="${esc(st?.name || '?')}, ${M.formatTime(a.startMinutes)}, ${a.durationMinutes} minutes"><span class="ec-appt-time">${M.formatTime(a.startMinutes)}–${M.formatTime(a.startMinutes + a.durationMinutes)} <em${a.durationMinutes === S.settings.defaultDuration ? ' class="ec-default"' : ''}>${a.durationMinutes}′</em>${sentAll[0] ? '<i class="ec-sent" title="Confirmation envoyée">✓</i>' : ''}${sentAll[1] ? '<i class="ec-sent" title="Rappel envoyé">✓</i>' : ''}</span><strong>${esc(st?.name || 'Élève supprimé')}</strong><span class="ec-resize" data-resize="${esc(a.id)}" title="Tirer pour changer la durée" aria-hidden="true"></span></div>`;
}
function renderCalendar() {
  const s = S.settings, dates = [...S.selectedDates].sort();
  const waiting = S.students.filter(st => !M.appointmentFor(S, st.id));
  const planned = S.appointments.length;
  const hours = (s.endMinutes - s.startMinutes) * PPM;
  const axis = []; for (let m = Math.ceil(s.startMinutes / 15) * 15; m <= s.endMinutes; m += 15) axis.push(`<span class="${m % 60 ? 'ec-q' : 'ec-h'}" style="top:${(m - s.startMinutes) * PPM}px">${m % 60 ? '' : M.formatTime(m)}${m % 60 === 30 ? M.formatTime(m) : ''}</span>`);
  const days = dates.map(d => {
    const list = S.appointments.filter(a => a.date === d).sort((x, y) => x.startMinutes - y.startMinutes);
    const end = list.length ? Math.max(...list.map(a => a.startMinutes + a.durationMinutes)) : null;
    return `<div class="ec-day" data-day="${d}"><header><div><strong>${esc(M.formatDayTitle(d))}</strong><small>${list.length} rendez-vous${end != null ? ` · fin ${M.formatTime(end)}` : ''}</small></div><button type="button" class="ec-icon-quiet" data-remove-date="${d}" aria-label="Retirer ce jour" title="Retirer ce jour">${icon('close')}</button></header><div class="ec-day-grid" data-day-grid="${d}" style="height:${hours}px;--q:${15 * PPM}px;--h:${60 * PPM}px">${list.map(apptBlock).join('')}</div></div>`;
  }).join('');
  const tray = S.students.length ? (waiting.length ? `<div class="ec-chips">${waiting.map(st => `<button type="button" class="ec-chip" data-chip="${esc(st.id)}" title="Glisser dans une journée">${esc(st.name || 'Sans nom')}</button>`).join('')}</div><p class="ec-muted">${TOUCH ? 'Maintenez un nom, puis glissez-le dans une journée.' : 'Glissez un nom dans une journée.'}</p>` : '<p class="ec-done">✓ Chaque élève a un rendez-vous.</p>') : '<p class="ec-muted">Ajoutez d’abord des élèves.</p>';
  const actions = '';
  panes.calendar.innerHTML = paneHead('calendar', 'Calendrier', null, `${planned} rendez-vous${S.students.length ? ` · ${waiting.length} élève${waiting.length === 1 ? '' : 's'} à placer` : ''}`, actions)
    + `<div class="ec-cal-settings"><label>Début <select data-setting="startMinutes">${timeOptions(7 * 60, 20 * 60, 15, s.startMinutes)}</select></label><label>Fin <select data-setting="endMinutes">${timeOptions(8 * 60, 22 * 60, 15, s.endMinutes)}</select></label><label>Durée <select data-setting="defaultDuration">${numOptions([10, 15, 20, 25, 30, 40, 45, 60], s.defaultDuration, 'min')}</select></label><label>Pause <select data-setting="gapMinutes">${numOptions([0, 5, 10, 15], s.gapMinutes, 'min')}</select></label><label class="ec-check-label"><input type="checkbox" data-setting="allowWeekends"${s.allowWeekends ? ' checked' : ''}> Samedi et dimanche</label></div>`
    + `<div class="ec-cal-body"><aside class="ec-cal-side">${monthGrid()}<div class="ec-tray${waiting.length ? '' : ' ec-tray-done'}" data-tray>${waiting.length || !S.students.length ? `<h3>À placer ${waiting.length ? `<small>${waiting.length}</small>` : ''}</h3>` : ''}${tray}</div></aside>${dates.length ? `<div class="ec-days"><div class="ec-axis" style="height:${hours}px">${axis.join('')}</div>${days}</div>` : '<div class="ec-days-empty"><p>Choisissez les jours d’entretien dans le petit calendrier.</p></div>'}</div>`;
}
panes.calendar.addEventListener('change', e => {
  const k = e.target.dataset.setting; if (!k) return;
  if (k === 'allowWeekends') { mutation(s => { s.settings.allowWeekends = e.target.checked; }); return; }
  const v = +e.target.value;
  if (k === 'startMinutes' || k === 'endMinutes') {
    const start = k === 'startMinutes' ? v : S.settings.startMinutes, end = k === 'endMinutes' ? v : S.settings.endMinutes;
    if (end - start < 30) { notice('La plage doit durer au moins 30 minutes.'); renderCalendar(); return; }
    const outside = S.appointments.filter(a => a.startMinutes < start || a.startMinutes + a.durationMinutes > end);
    if (outside.length) { notice(`${outside.length} rendez-vous sortirai${outside.length > 1 ? 'ent' : 't'} de la plage : déplacez-le${outside.length > 1 ? 's' : ''} d’abord.`); renderCalendar(); return; }
  }
  mutation(s => { s.settings[k] = v; });
});
function toggleDate(iso) {
  if (S.selectedDates.includes(iso)) {
    const n = S.appointments.filter(a => a.date === iso).length;
    const go = () => mutation(s => M.removeDate(s, iso), `${M.formatDayTitle(iso)} retiré${n ? ` avec ${n} rendez-vous` : ''}.`);
    if (!n) return go();
    ask({title: `Retirer ${M.formatDayTitle(iso)} ?`, body: `<p>${n} rendez-vous de ce jour seront supprimés. Vous pouvez annuler avec ⌘Z.</p>`, actions: [{label: 'Annuler', value: false}, {label: 'Retirer le jour', value: true, kind: 'danger'}]}).then(ok => ok && go());
  } else mutation(s => { s.selectedDates = [...new Set([...s.selectedDates, iso])].sort(); });
}
async function editAppointment(id) {
  const a = S.appointments.find(x => x.id === id); if (!a) return;
  const st = S.students.find(s => s.id === a.studentId);
  const dates = [...S.selectedDates].sort();
  const res = await ask({title: st?.name || 'Rendez-vous', body: `<div class="ec-form-grid"><label>Jour <select name="date">${dates.map(d => `<option value="${d}"${d === a.date ? ' selected' : ''}>${esc(M.formatDayTitle(d))}</option>`).join('')}</select></label><label>Heure <select name="start">${timeOptions(S.settings.startMinutes, S.settings.endMinutes - 5, 5, a.startMinutes)}</select></label><label>Durée <select name="duration">${numOptions([5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90], a.durationMinutes, 'min')}</select></label></div>`, actions: [{label: 'Retirer le rendez-vous', value: 'remove', kind: 'danger'}, {label: 'Annuler', value: null}, {label: 'Enregistrer', value: f => ({date: f.elements.date.value, start: +f.elements.start.value, duration: +f.elements.duration.value}), kind: 'primary'}]});
  if (res === 'remove') { mutation(s => M.removeAppointment(s, id), 'Rendez-vous retiré.'); return; }
  if (!res || typeof res !== 'object') return;
  let ok = true;
  mutation(s => { ok = M.placeStudent(s, a.studentId, res.date, res.start, res.duration); });
  if (!ok) notice('Ce créneau chevauche un autre rendez-vous ou sort de la plage horaire.');
}

// Glisser-déposer dans le calendrier (souris : tout de suite ; doigt : après un appui long).
let drag = null, hold = null;
function startDrag(kind, el, x, y, pointerId, touch) {
  closeMenus();
  const a = kind === 'appt' ? S.appointments.find(v => v.id === el.dataset.appt) : null;
  const studentId = kind === 'appt' ? a?.studentId : el.dataset.chip;
  if (!studentId) return;
  const duration = a?.durationMinutes ?? S.settings.defaultDuration;
  const r = el.getBoundingClientRect();
  const z = view.zoom;
  const grabY = kind === 'appt' ? Math.max(0, Math.min(r.height, y - r.top)) : 10 * z;
  const ghost = document.createElement('div');
  ghost.className = 'ec-ghost';
  const st = S.students.find(s => s.id === studentId);
  ghost.innerHTML = `<span data-ghost-time></span><strong>${esc(st?.name || '')}</strong>`;
  root.append(ghost);
  const preview = document.createElement('div'); preview.className = 'ec-drop'; preview.hidden = true;
  drag = {kind, el, a, studentId, duration, grabY, ghost, preview, pointerId, touch, target: null, x, y};
  el.classList.add('ec-dragging'); root.classList.add('ec-is-dragging');
  moveDrag(x, y);
  drag.raf = requestAnimationFrame(dragTick);
}
function moveDrag(x, y) {
  const d = drag; if (!d) return; d.x = x; d.y = y;
  d.ghost.style.left = x + 12 + 'px'; d.ghost.style.top = y - d.grabY + 'px';
  d.ghost.hidden = true;
  const under = document.elementFromPoint(x, y);
  d.ghost.hidden = false;
  const grid = under?.closest?.('[data-day-grid]'), tray = under?.closest?.('[data-tray]');
  d.target = null;
  if (grid) {
    const gr = grid.getBoundingClientRect(), z = view.zoom;
    let start = S.settings.startMinutes + Math.round((y - d.grabY - gr.top) / (PPM * z) / M.SLOT) * M.SLOT;
    start = Math.max(S.settings.startMinutes, Math.min(S.settings.endMinutes - d.duration, start));
    const date = grid.dataset.dayGrid;
    const ok = M.canPlace(S, {date, startMinutes: start, durationMinutes: d.duration, ignoreId: d.a?.id});
    d.target = {type: 'grid', date, start, ok};
    if (d.preview.parentElement !== grid) grid.append(d.preview);
    d.preview.hidden = false; d.preview.style.top = (start - S.settings.startMinutes) * PPM + 'px'; d.preview.style.height = d.duration * PPM + 'px';
    d.preview.classList.toggle('ec-bad', !ok);
    d.ghost.querySelector('[data-ghost-time]').textContent = `${M.formatTime(start)} – ${M.formatTime(start + d.duration)}${ok ? '' : ' · occupé'}`;
    d.ghost.classList.toggle('ec-bad', !ok);
  } else {
    d.preview.hidden = true; d.ghost.classList.remove('ec-bad');
    if (tray && d.kind === 'appt') { d.target = {type: 'tray'}; d.ghost.querySelector('[data-ghost-time]').textContent = 'Retirer du calendrier'; }
    else d.ghost.querySelector('[data-ghost-time]').textContent = 'Déposer dans une journée';
  }
  $$('[data-tray]').forEach(t => t.classList.toggle('ec-drop-here', d.target?.type === 'tray'));
}
function dragTick() {
  const d = drag; if (!d) return;
  const r = vp.getBoundingClientRect(), E = 48; let dx = 0, dy = 0;
  if (d.x < r.left + E) dx = -(r.left + E - d.x) / 3; else if (d.x > r.right - E) dx = (d.x - (r.right - E)) / 3;
  if (d.y < r.top + E) dy = -(r.top + E - d.y) / 3; else if (d.y > r.bottom - E) dy = (d.y - (r.bottom - E)) / 3;
  if (dx || dy) { vp.scrollLeft += dx; vp.scrollTop += dy; moveDrag(d.x, d.y); }
  d.raf = requestAnimationFrame(dragTick);
}
function endDrag(apply) {
  const d = drag; if (!d) return; drag = null;
  cancelAnimationFrame(d.raf); d.ghost.remove(); d.preview.remove(); d.el.classList.remove('ec-dragging'); root.classList.remove('ec-is-dragging');
  $$('[data-tray]').forEach(t => t.classList.remove('ec-drop-here'));
  suppressClick = Date.now();
  if (!apply || !d.target) return;
  const st = S.students.find(s => s.id === d.studentId);
  if (d.target.type === 'tray' && d.a) { mutation(s => M.removeAppointment(s, d.a.id), `${st?.name || 'Élève'} : rendez-vous retiré.`); return; }
  if (d.target.type === 'grid') {
    if (!d.target.ok) { notice('Ce créneau est déjà pris ou sort de la plage horaire.'); return; }
    mutation(s => M.placeStudent(s, d.studentId, d.target.date, d.target.start, d.duration), `${st?.name || 'Élève'} · ${M.formatDayTitle(d.target.date)} à ${M.formatTime(d.target.start)}`);
  }
}
let resize = null, suppressClick = 0;
const HOLD_MS = 420;
panes.calendar.addEventListener('pointerdown', e => {
  if (e.button > 0 || drag || resize) return;
  const mouse = e.pointerType === 'mouse';
  const handle = e.target.closest('[data-resize]');
  if (handle) {
    // La poignée de durée se saisit en gardant appuyé un instant ; bouger avant déplace la surface.
    if (mouse) e.stopPropagation();
    const a = S.appointments.find(v => v.id === handle.dataset.resize), block = handle.closest('[data-appt]');
    block.classList.add('ec-resize-hold');
    hold = {kind: 'resize', el: block, x: e.clientX, y: e.clientY, pointerId: e.pointerId, mouse, timer: setTimeout(() => {
      const h = hold; hold = null; if (!h) return;
      block.classList.remove('ec-resize-hold'); block.classList.add('ec-resizing');
      resize = {a, block, top: block.getBoundingClientRect().top, duration: a.durationMinutes, pointerId: h.pointerId};
      navigator.vibrate?.(10);
    }, HOLD_MS)};
    return;
  }
  const el = e.target.closest('[data-chip],[data-appt]'); if (!el) return;
  const kind = el.dataset.appt ? 'appt' : 'chip';
  // Pastilles « À placer » : elles se saisissent tout de suite (souris et doigt).
  if (kind === 'chip') {
    if (mouse) { e.stopPropagation(); hold = {kind, el, x: e.clientX, y: e.clientY, pointerId: e.pointerId, mouse: true}; return; }
    e.preventDefault(); startDrag(kind, el, e.clientX, e.clientY, e.pointerId, true); return;
  }
  // Rendez-vous déjà dans le calendrier : appui long ; bouger avant déplace la surface.
  if (mouse) e.stopPropagation();
  el.classList.add('ec-holding');
  hold = {kind, el, x: e.clientX, y: e.clientY, pointerId: e.pointerId, mouse, timer: setTimeout(() => { const h = hold; hold = null; if (h) { h.el.classList.remove('ec-holding'); startDrag(h.kind, h.el, h.x, h.y, h.pointerId, !h.mouse); navigator.vibrate?.(10); } }, HOLD_MS)};
}, true);
document.addEventListener('pointermove', e => {
  if (resize && e.pointerId === resize.pointerId) {
    const z = view.zoom, minutes = Math.max(M.SLOT, Math.round((e.clientY - resize.top) / (PPM * z) / M.SLOT) * M.SLOT);
    const ok = M.canPlace(S, {date: resize.a.date, startMinutes: resize.a.startMinutes, durationMinutes: minutes, ignoreId: resize.a.id});
    resize.duration = minutes; resize.ok = ok;
    resize.block.style.height = minutes * PPM + 'px'; resize.block.classList.toggle('ec-bad', !ok);
    const em = resize.block.querySelector('.ec-appt-time em'); if (em) em.textContent = minutes + '′';
    return;
  }
  if (hold && e.pointerId === hold.pointerId) {
    const dist = Math.hypot(e.clientX - hold.x, e.clientY - hold.y);
    if (hold.mouse && hold.kind === 'chip') {
      if (dist > 4) { const h = hold; hold = null; startDrag(h.kind, h.el, h.x, h.y, h.pointerId, false); moveDrag(e.clientX, e.clientY); }
      return;
    }
    if (dist > (hold.mouse ? 5 : 8)) {
      const h = hold; clearTimeout(h.timer); hold = null; h.el.classList.remove('ec-holding', 'ec-resize-hold');
      if (h.mouse) pan = {x: h.x, y: h.y, l: vp.scrollLeft, t: vp.scrollTop, id: h.pointerId, moved: false};
    } else return;
  }
  if (drag && e.pointerId === drag.pointerId) { e.preventDefault(); moveDrag(e.clientX, e.clientY); }
}, {passive: false});
document.addEventListener('touchmove', e => { if (drag || resize) { if (e.cancelable) e.preventDefault(); const t = e.touches[0]; if (drag && t) moveDrag(t.clientX, t.clientY); } }, {passive: false, capture: true});
document.addEventListener('pointerup', e => {
  if (resize && e.pointerId === resize.pointerId) {
    const r = resize; resize = null; r.block.classList.remove('ec-resizing', 'ec-bad'); suppressClick = Date.now();
    if (r.duration !== r.a.durationMinutes) { if (r.ok) mutation(s => { const a = s.appointments.find(v => v.id === r.a.id); a.durationMinutes = r.duration; M.dropOverrides(s, a.id); }, `Durée : ${r.duration} minutes.`); else { notice('Ce rendez-vous chevaucherait le suivant ou dépasserait la fin.'); renderCalendar(); } }
    return;
  }
  if (hold && e.pointerId === hold.pointerId) { clearTimeout(hold.timer); hold.el.classList.remove('ec-holding', 'ec-resize-hold'); hold = null; }
  if (drag && e.pointerId === drag.pointerId) endDrag(true);
});
document.addEventListener('pointercancel', e => {
  if (hold && e.pointerId === hold.pointerId) { clearTimeout(hold.timer); hold.el.classList.remove('ec-holding', 'ec-resize-hold'); hold = null; }
  if (drag && e.pointerId === drag.pointerId && !drag.touch) endDrag(false);
});
document.addEventListener('touchend', e => { if (drag?.touch && !e.touches.length) endDrag(true); }, true);
document.addEventListener('contextmenu', e => { if (hold || drag || (TOUCH && e.target.closest?.('[data-chip],[data-appt]'))) e.preventDefault(); }, true);

// ---------- 3 · Messages ----------
// Éditeur simple (gras, italique, souligné, couleur, lien) ; le texte est gardé en delta.
// ---------- Éditeur de texte (comme la version de bureau) ----------
// Le contenu éditable est relu en delta Quill : attributs de caractère + attributs de ligne (liste, retrait, alignement).
const PX_PER_PT = 4 / 3;
function cssSize(v) {
  const m = /^([\d.]+)(px|pt|em|rem)?$/.exec(String(v || '').trim()); if (!m) return null;
  const n = +m[1], u = m[2] || 'px';
  const px = u === 'pt' ? n * PX_PER_PT : u === 'px' ? n : n * 16;
  return String(Math.round(px * 100) / 100);
}
function fontFamily(v) { const f = String(v || '').split(',')[0].replace(/["']/g, '').trim(); return f && /^[\w\s-]+$/.test(f) ? f : null; }
function isTransparent(c) { return !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c); }
function opsFromEditor(el) {
  const ops = [];
  const clean = o => { const r = {}; for (const [k, v] of Object.entries(o || {})) if (v != null && v !== '' && v !== false) r[k] = v; return r; };
  const push = (insert, attrs) => { if (!insert) return; const at = clean(attrs), key = JSON.stringify(at), last = ops.at(-1); if (last && JSON.stringify(last.attributes || {}) === key) last.insert += insert; else ops.push(Object.keys(at).length ? {insert, attributes: at} : {insert}); };
  const lineAttrs = blk => clean({list: blk.list, indent: blk.indent > 0 ? Math.min(8, blk.indent) : null, align: ALIGNS_UI.has(blk.align) ? blk.align : null});
  let open = false;
  const endLine = blk => { push('\n', lineAttrs(blk)); open = false; };
  const inlineOf = (node, base) => {
    const a = {...base}, tag = node.tagName, st = node.style;
    if (tag === 'B' || tag === 'STRONG') a.bold = true;
    if (tag === 'I' || tag === 'EM') a.italic = true;
    if (tag === 'U') a.underline = true;
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') a.strike = true;
    if (tag === 'A' && node.getAttribute('href')) a.link = node.getAttribute('href');
    if (tag === 'FONT') { if (node.getAttribute('color')) a.color = toHex(node.getAttribute('color')); if (node.getAttribute('face')) a.font = fontFamily(node.getAttribute('face')); }
    if (st) {
      if (st.fontWeight === 'bold' || +st.fontWeight >= 600) a.bold = true; else if (st.fontWeight === 'normal' || (+st.fontWeight && +st.fontWeight < 600)) delete a.bold;
      if (st.fontStyle === 'italic') a.italic = true;
      const deco = `${st.textDecorationLine || ''} ${st.textDecoration || ''}`;
      if (deco.includes('underline')) a.underline = true;
      if (deco.includes('line-through')) a.strike = true;
      if (st.color) a.color = toHex(st.color);
      if (st.backgroundColor) { if (isTransparent(st.backgroundColor)) delete a.background; else a.background = toHex(st.backgroundColor); }
      if (st.fontFamily) { const f = fontFamily(st.fontFamily); if (f) a.font = f; }
      if (st.fontSize) { const sz = cssSize(st.fontSize); if (sz) a.size = sz; }
    }
    return a;
  };
  const blockOf = (node, base) => {
    const b = {...base}, tag = node.tagName, st = node.style;
    if (tag === 'UL' || tag === 'OL') { b.list = tag === 'OL' ? 'ordered' : 'bullet'; b.indent = base.listDepth != null ? (base.indent || 0) + 1 : (base.indent || 0); b.listDepth = (base.listDepth ?? -1) + 1; return b; }
    if (tag === 'BLOCKQUOTE') b.indent = (b.indent || 0) + 1;
    const ml = parseFloat(st?.marginLeft || st?.paddingLeft || '');
    if (tag !== 'LI' && tag !== 'UL' && tag !== 'OL' && ml > 0) b.indent = (base.indent || 0) + Math.max(1, Math.round(ml / (String(st.marginLeft || st.paddingLeft).endsWith('em') ? 2 : 32)));
    if (tag === 'LI' && ml > 0) b.indent = Math.max(b.indent || 0, Math.round(ml / (String(st.marginLeft).endsWith('em') ? 2 : 32)));
    const al = st?.textAlign || node.getAttribute('align');
    if (al) b.align = al === 'start' || al === 'left' ? null : al;
    return b;
  };
  const walk = (node, inl, blk) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { const t = child.nodeValue.replace(/\u00a0/g, ' ').replace(/\u200b/g, '').replace(/[\r\n]+/g, ' '); if (t) { push(t, inl); open = true; } continue; }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName;
      if (tag === 'BR') { endLine(blk); continue; }
      if (/^(DIV|P|LI|H\d|BLOCKQUOTE|UL|OL)$/.test(tag)) {
        if (open) endLine(blk);
        const nb = blockOf(child, blk);
        walk(child, inlineOf(child, inl), nb);
        const hasBlocks = [...child.children].some(c => /^(DIV|P|LI|H\d|BLOCKQUOTE|UL|OL)$/.test(c.tagName));
        const endsWithBr = child.lastChild?.nodeName === 'BR';
        if (open || (!hasBlocks && !endsWithBr && tag !== 'UL' && tag !== 'OL' && !child.textContent)) endLine(nb);
        continue;
      }
      walk(child, inlineOf(child, inl), blk);
    }
  };
  walk(el, {}, {});
  if (open || !ops.length) endLine({});
  return ops;
}
const ALIGNS_UI = new Set(['center', 'right', 'justify']);
function toHex(c) { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return m ? '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('') : c; }
// Barre d’outils : mêmes possibilités que la version de bureau.
const FONTS = ['Aptos', 'Calibri', 'Arial', 'Times New Roman', 'Tahoma', 'Cambria', 'Georgia', 'Verdana', 'Courier New', 'Century Gothic'];
const SIZES = [['8', '10.67'], ['9', '12'], ['10', '13.33'], ['11', '14.67'], ['12', '16'], ['14', '18.67'], ['16', '21.33'], ['18', '24'], ['20', '26.67'], ['24', '32'], ['28', '37.33'], ['36', '48']];
const TEXT_COLORS = [['Noir', '#000000'], ['Gris foncé', '#3a3a42'], ['Gris', '#6e6e76'], ['Rouge', '#d71e0f'], ['Orange', '#df6410'], ['Or', '#c99612'], ['Vert', '#0b7a48'], ['Turquoise', '#0798a5'], ['Bleu', '#246bce'], ['Indigo', '#4a55a2'], ['Violet', '#7a3ea1'], ['Rose', '#c72f72']];
const MARK_COLORS = [['Jaune', '#ffe96a'], ['Jaune pâle', '#fff0a8'], ['Orange pâle', '#ffd39b'], ['Rose pâle', '#f8c6d9'], ['Violet pâle', '#dccaf5'], ['Bleu pâle', '#c9dfff'], ['Turquoise pâle', '#bfe8e5'], ['Vert pâle', '#c9e7cb'], ['Gris pâle', '#dde0e7']];
const TB = {
  undo: '<path d="M8 6H4V2"/><path d="M4.5 6.2A7 7 0 1 1 4 13"/>',
  redo: '<path d="M12 6h4V2"/><path d="M15.5 6.2A7 7 0 1 0 16 13"/>',
  ul: '<circle cx="4" cy="5" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="15" r="1.2" fill="currentColor" stroke="none"/><path d="M8 5h9M8 10h9M8 15h9"/>',
  ol: '<path d="M3 3.5h1.3v4M3 7.5h2.6M3 12.2c.2-.8 2.4-.9 2.4.3 0 1-2.4 1.6-2.4 3h2.5"/><path d="M9 5h8M9 10h8M9 15h8"/>',
  outdent: '<path d="M8 5h9M8 10h9M8 15h9M3 4v12"/><path d="M6 8l-2 2 2 2"/>',
  indent: '<path d="M8 5h9M8 10h9M8 15h9"/><path d="M3 8l2 2-2 2"/>',
  left: '<path d="M3 4h14M3 8h9M3 12h14M3 16h9"/>',
  center: '<path d="M3 4h14M5.5 8h9M3 12h14M5.5 16h9"/>',
  right: '<path d="M3 4h14M8 8h9M3 12h14M8 16h9"/>',
  link: '<path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1"/><path d="M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1"/>',
  clear: '<path d="M4 4h10M9 4l-3 12"/><path d="M12 12l5 5M17 12l-5 5"/>',
  mark: '<path d="M5 13l6-9 4 3-6 9H5z"/><path d="M4 17h12"/>',
};
const tbIcon = k => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${TB[k]}</svg>`;
// Variables comme [ENFANT] : affichées en jetons, relues comme du texte ordinaire.
const TOKEN_LABELS = {ENFANT: 'Prénom', ENFANT_COMPLET: 'Nom complet', DE_ENFANT: 'de l’enfant', DE_ENFANT_COMPLET: 'du nom complet', de_enfant: 'de l’enfant', DATE: 'Date', TIME: 'Heure', DUREE: 'Durée', TRIMESTRE: 'Trimestre', RAPPEL_DELAI: 'Délai du rappel', FORMULE: 'Formule de politesse'};
const tokenHtml = name => `<span class="ec-token" contenteditable="false" data-label="${esc(TOKEN_LABELS[name] || name)}">[${name}]</span>`;
const tokens = html => html.replace(/(^|>)([^<]*)/g, (m, a, text) => a + text.replace(/(?:([^\s\[\]]+) )?\[([A-Z_a-z]+)\]([.,;:!?)…]*)/g, (t, w, n, punct) => w || punct ? `<span class="ec-nowrap">${w ? w + ' ' : ''}${tokenHtml(n)}${punct}</span>` : tokenHtml(n)));
const toolbar = target => {
  const btn = (cmd, title, inner, extra = '') => `<button type="button" data-cmd="${cmd}" title="${title}" aria-label="${title}"${extra}>${inner}</button>`;
  const palette = (kind, list, none) => `<div class="ec-palette" data-palette="${kind}" hidden>${none ? `<button type="button" class="ec-palette-none" data-${kind}="">${none}</button>` : ''}${list.map(([n, c]) => `<button type="button" class="ec-swatch" data-${kind}="${c}" style="--c:${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div>`;
  return `<div class="ec-toolbar" data-toolbar="${target}" role="toolbar" aria-label="Mise en forme">`
    + btn('undo', 'Annuler (⌘Z)', tbIcon('undo')) + btn('redo', 'Rétablir', tbIcon('redo')) + '<span class="ec-sep"></span>'
    + `<select data-font title="Police" aria-label="Police"><option value="">Police</option>${FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</select>`
    + `<select data-size title="Taille" aria-label="Taille"><option value="">Taille</option>${SIZES.map(([pt, px]) => `<option value="${px}">${pt}</option>`).join('')}</select><span class="ec-sep"></span>`
    + btn('bold', 'Gras (⌘B)', '<b>G</b>') + btn('italic', 'Italique (⌘I)', '<i>I</i>') + btn('underline', 'Souligné (⌘U)', '<u>S</u>') + btn('strikeThrough', 'Barré', '<s>ab</s>') + '<span class="ec-sep"></span>'
    + `<span class="ec-tb-pop"><button type="button" data-open-palette="color" title="Couleur du texte" aria-label="Couleur du texte" class="ec-tb-color"><span>A</span><i></i></button>${palette('color', TEXT_COLORS, '')}</span>`
    + `<span class="ec-tb-pop"><button type="button" data-open-palette="mark" title="Surligner" aria-label="Surligner" class="ec-tb-mark">${tbIcon('mark')}<i></i></button>${palette('mark', MARK_COLORS, 'Aucun')}</span>`
    + btn('removeFormat', 'Effacer la mise en forme', tbIcon('clear')) + '<span class="ec-sep"></span>'
    + btn('insertUnorderedList', 'Liste à puces', tbIcon('ul')) + btn('insertOrderedList', 'Liste numérotée', tbIcon('ol')) + btn('outdent', 'Diminuer le retrait', tbIcon('outdent')) + btn('indent', 'Augmenter le retrait', tbIcon('indent')) + '<span class="ec-sep"></span>'
    + btn('justifyLeft', 'Aligner à gauche', tbIcon('left')) + btn('justifyCenter', 'Centrer', tbIcon('center')) + btn('justifyRight', 'Aligner à droite', tbIcon('right')) + '<span class="ec-sep"></span>'
    + btn('link', 'Lien', tbIcon('link'))
    + '</div>';
};
// Mémorise la sélection de chaque éditeur : un menu déroulant prend le focus.
const savedRanges = new WeakMap();
document.addEventListener('selectionchange', () => { const sel = getSelection(); if (!sel.rangeCount) return; const r = sel.getRangeAt(0), host = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement; const ed = host?.closest?.('[contenteditable="true"]'); if (ed) { savedRanges.set(ed, r.cloneRange()); syncToolbar(ed); } });
function restoreRange(ed) { ed.focus(); const r = savedRanges.get(ed); if (r) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } }
function syncToolbar(ed) {
  const bar = ed.closest('.ec-editor')?.querySelector('.ec-toolbar'); if (!bar) return;
  for (const b of bar.querySelectorAll('[data-cmd]')) { const c = b.dataset.cmd; if (['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList', 'justifyCenter', 'justifyRight'].includes(c)) { let on = false; try { on = document.queryCommandState(c); } catch {} b.classList.toggle('ec-on', on); } }
  const sel = getSelection(); const node = sel.rangeCount ? sel.getRangeAt(0).startContainer : null; const elx = node && (node.nodeType === 1 ? node : node.parentElement);
  if (elx && ed.contains(elx)) {
    const cs = getComputedStyle(elx), f = fontFamily(cs.fontFamily), px = cssSize(cs.fontSize);
    const fs = bar.querySelector('[data-font]'), ss = bar.querySelector('[data-size]');
    if (fs && document.activeElement !== fs) fs.value = FONTS.includes(f) ? f : '';
    if (ss && document.activeElement !== ss) ss.value = SIZES.find(([, v]) => Math.abs(+v - +px) < .4)?.[1] || '';
  }
}
// Applique une commande de la barre à l’éditeur « ed ». Renvoie vrai si le contenu a pu changer.
async function runToolbar(control, ed) {
  const exec = (c, v = null) => { try { document.execCommand(c, false, v); } catch {} };
  restoreRange(ed);
  exec('styleWithCSS', true);
  if (control.dataset.openPalette) { const pal = control.parentElement.querySelector('.ec-palette'); const was = !pal.hidden; for (const p of document.querySelectorAll('.ec-palette')) p.hidden = true; pal.hidden = was; return false; }
  if ('color' in control.dataset) { exec('foreColor', control.dataset.color || '#000000'); control.closest('.ec-palette').hidden = true; control.closest('.ec-tb-pop').querySelector('i').style.background = control.dataset.color || ''; return true; }
  if ('mark' in control.dataset) { exec('hiliteColor', control.dataset.mark || 'transparent'); control.closest('.ec-palette').hidden = true; if (control.dataset.mark) control.closest('.ec-tb-pop').querySelector('i').style.background = control.dataset.mark; return true; }
  if (control.matches('[data-font]')) { if (control.value) exec('fontName', control.value); return true; }
  if (control.matches('[data-size]')) {
    if (!control.value) return false;
    exec('styleWithCSS', false); exec('fontSize', '7'); exec('styleWithCSS', true);
    for (const f of ed.querySelectorAll('font[size="7"]')) { const sp = document.createElement('span'); sp.style.fontSize = control.value + 'px'; while (f.firstChild) sp.appendChild(f.firstChild); f.replaceWith(sp); }
    for (const sp of ed.querySelectorAll('span[style*="xxx-large"]')) sp.style.fontSize = control.value + 'px';
    return true;
  }
  const cmd = control.dataset.cmd;
  if (cmd === 'link') {
    const sel = getSelection(), range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const url = await ask({title: 'Ajouter un lien', body: '<label class="ec-field">Adresse<input name="url" autofocus placeholder="https://… ou mailto:…"></label>', actions: [{label: 'Annuler', value: null}, {label: 'Ajouter', value: f => f.elements.url.value.trim(), kind: 'primary'}]});
    ed.focus(); if (range) { sel.removeAllRanges(); sel.addRange(range); }
    if (url && /^(https?:|mailto:|tel:)/i.test(url)) exec('createLink', url); else if (url) notice('Le lien doit commencer par https://, mailto: ou tel:.');
    return true;
  }
  if (cmd === 'indent' || cmd === 'outdent') exec('styleWithCSS', false);
  exec(cmd);
  if (cmd === 'removeFormat') exec('unlink');
  syncToolbar(ed);
  return true;
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('.ec-tb-pop')) for (const p of document.querySelectorAll('.ec-palette:not([hidden])')) p.hidden = true; }, true);
function renderMessages() {
  const s = S.settings, k = ui.kind, l = ui.lang, t = S.templates[k + ':' + l] || M.defaultTemplate(k, l);
  const isDefault = JSON.stringify(t) === JSON.stringify(M.defaultTemplate(k, l));
  const seg = (name, items, value) => `<div class="ec-seg" role="tablist">${items.map(([v, label]) => `<button type="button" role="tab" data-${name}="${v}" aria-selected="${v === value}">${label}</button>`).join('')}</div>`;
  panes.messages.innerHTML = paneHead('messages', 'Messages', null, 'Les modèles, remplis automatiquement pour chaque élève.', '')
    + `<div class="ec-msg-settings"><label>Trimestre <select data-msg-setting="trimester"><option value="1"${s.trimester === '1' ? ' selected' : ''}>1er trimestre</option><option value="2"${s.trimester === '2' ? ' selected' : ''}>2e trimestre</option><option value="3"${s.trimester === '3' ? ' selected' : ''}>3e trimestre</option></select></label><label>Rappel <select data-msg-setting="reminderDays">${[0, 1, 2, 3, 4, 5, 7].map(v => `<option value="${v}"${v === s.reminderDays ? ' selected' : ''}>${v === 0 ? 'le jour même' : v === 1 ? '1 jour avant' : v + ' jours avant'}</option>`).join('')}</select></label><label>à <select data-msg-setting="reminderTime">${timeOptions(6 * 60, 21 * 60, 15, M.parseTime(s.reminderTime, 15 * 60))}</select></label></div>`
    + `<div class="ec-msg-tabs">${seg('kind', M.KINDS.filter(x => !DEMO || x !== 'eb').map(x => [x, M.KIND_LABELS[x]]), k)}${seg('lang', M.LANGUAGES.map(x => [x, M.LANGUAGE_SHORT[x]]), l)}</div>`
    + (k === 'eb' ? '<p class="ec-note">Ce texte est à copier dans e-Bichelchen : la version web ne peut pas s’y connecter elle-même.</p>' : '')
    + `<div class="ec-field"><span>Objet</span><div class="ec-subject-input" contenteditable="true" data-template-subject data-focus="subject:${k}:${l}" role="textbox" aria-label="Objet" spellcheck="true">${tokens(esc(t.subject))}</div></div>`
    + `<div class="ec-editor">${toolbar('template')}<div class="ec-rich" contenteditable="true" data-rich="template" role="textbox" aria-multiline="true" aria-label="Texte du message" spellcheck="true">${tokens(M.htmlFromDelta(t.deltaJson, {wrap: false, blocks: true}))}</div></div>`
    + `<div class="ec-placeholders"><span>Insérer :</span>${M.PLACEHOLDERS.map(([p, label]) => `<button type="button" data-insert="${p}" title="${esc(label)}">${esc(TOKEN_LABELS[p.slice(1, -1)] || p.slice(1, -1))}</button>`).join('')}</div>`
    + `<div class="ec-msg-foot"><button type="button" class="ec-button ec-quiet" data-action="reset-template"${isDefault ? ' disabled' : ''}>Rétablir le texte d’origine</button><span class="ec-muted">${M.KIND_LABELS[k]} · ${M.LANGUAGE_LABELS[l]}</span></div>`
    + `<details class="ec-signature"${ui.sigOpen ? ' open' : ''}><summary><h3>Signature <small>ajoutée sous chaque e-mail</small></h3></summary><p class="ec-muted">« [FORMULE] » devient « Bien cordialement, », « Mit freundlichen Grüßen, »… selon la langue du contact.</p><div class="ec-editor">${toolbar('signature')}<div class="ec-rich ec-rich-small" contenteditable="true" data-rich="signature" role="textbox" aria-multiline="true" aria-label="Signature" spellcheck="false">${M.htmlFromDelta(s.signatureDeltaJson, {wrap: false, blocks: true})}</div></div><div class="ec-logo-row">${s.logoDataUrl ? `<img src="${esc(s.logoDataUrl)}" alt="Logo" class="ec-logo-preview"><label class="ec-check-label"><input type="checkbox" data-msg-setting="useLogo"${s.useLogo ? ' checked' : ''}> Logo sous la signature</label><button type="button" class="ec-button ec-quiet" data-action="remove-logo">Retirer</button>` : '<button type="button" class="ec-button" data-action="logo">Ajouter un logo…</button>'}<span class="ec-muted">${DIRECT ? 'Le logo apparaît sous la signature de chaque e-mail.' : 'Le logo n’apparaît qu’avec « Copier » (Outlook n’accepte pas d’image dans un lien).'}</span></div></details>`;
}
let richTimer = 0, subjectTimer = 0;
function commitRich(el) {
  clearTimeout(richTimer);
  const delta = JSON.stringify(opsFromEditor(el));
  if (el.dataset.rich === 'signature') mutation(s => { s.settings.signatureDeltaJson = delta; }, null, {skip: ['messages']});
  else { const key = ui.kind + ':' + ui.lang; mutation(s => { const t = s.templates[key] || M.defaultTemplate(ui.kind, ui.lang); s.templates[key] = {...t, deltaJson: delta}; }, null, {skip: ['messages']}); syncResetButton(); }
}
function syncResetButton() { const b = $('[data-action="reset-template"]', panes.messages); if (b) b.disabled = JSON.stringify(S.templates[ui.kind + ':' + ui.lang]) === JSON.stringify(M.defaultTemplate(ui.kind, ui.lang)); }
panes.messages.addEventListener('input', e => {
  if (e.target.matches('[data-rich]')) { clearTimeout(richTimer); const el = e.target; richTimer = setTimeout(() => commitRich(el), 500); }
  if (e.target.matches('[data-template-subject]')) { const key = ui.kind + ':' + ui.lang, v = e.target.textContent.replace(/\u00a0/g, ' ').replace(/\u200b/g, '').replace(/\s*\n\s*/g, ' '); clearTimeout(subjectTimer); subjectTimer = setTimeout(() => { mutation(s => { const t = s.templates[key] || M.defaultTemplate(ui.kind, ui.lang); s.templates[key] = {...t, subject: v}; }, null, {skip: ['messages']}); syncResetButton(); }, 400); }
});
panes.messages.addEventListener('focusout', e => { if (e.target.matches('[data-rich]')) commitRich(e.target); });
panes.messages.addEventListener('change', async e => { const c = e.target.closest('.ec-toolbar [data-font], .ec-toolbar [data-size]'); if (!c) return; const target = $(`[data-rich="${c.closest('[data-toolbar]').dataset.toolbar}"]`, panes.messages); if (await runToolbar(c, target)) commitRich(target); });
panes.messages.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-template-subject]')) e.preventDefault(); });
panes.messages.addEventListener('paste', e => {
  if (!e.target.closest('[data-rich],[data-template-subject]')) return;
  e.preventDefault();
  const text = e.clipboardData?.getData('text/plain') || '';
  document.execCommand('insertText', false, text);
});
panes.messages.addEventListener('change', e => {
  const k = e.target.dataset.msgSetting; if (!k) return;
  if (k === 'useLogo') { mutation(s => { s.settings.useLogo = e.target.checked; }); return; }
  if (k === 'reminderTime') { mutation(s => { s.settings.reminderTime = M.formatTime(+e.target.value); }); return; }
  mutation(s => { s.settings[k] = k === 'reminderDays' ? +e.target.value : e.target.value; });
});
let lastRich = null;
panes.messages.addEventListener('focusin', e => { const r = e.target.closest('[data-rich]'); if (r) lastRich = r; });
panes.messages.addEventListener('mousedown', e => { if (e.target.closest('.ec-toolbar,[data-insert]') && !e.target.closest('select')) e.preventDefault(); });
panes.messages.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.kind) { flushRich(); ui.kind = b.dataset.kind; saveUi(); renderMessages(); return; }
  if (b.dataset.lang) { flushRich(); ui.lang = b.dataset.lang; saveUi(); renderMessages(); return; }
  const bar = b.closest('[data-toolbar]');
  if (bar) {
    const target = $(`[data-rich="${bar.dataset.toolbar}"]`, panes.messages);
    if (await runToolbar(b, target)) commitRich(target); return;
  }
  if (b.dataset.insert) {
    const target = lastRich && lastRich.isConnected && lastRich.dataset.rich === 'template' ? lastRich : $('[data-rich="template"]', panes.messages);
    const subject = document.activeElement?.matches?.('[data-template-subject]') ? document.activeElement : null;
    const html = tokenHtml(b.dataset.insert.slice(1, -1)) + '\u200b';
    if (subject) { document.execCommand('insertHTML', false, html); subject.dispatchEvent(new Event('input', {bubbles: true})); return; }
    if (document.activeElement !== target) { target.focus(); const r = document.createRange(); r.selectNodeContents(target); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    document.execCommand('insertHTML', false, html); commitRich(target); return;
  }
});
panes.messages.addEventListener('focusin', e => { if (e.target.matches('[data-template-subject]')) lastRich = null; });
function flushRich() { const el = $('[data-rich]:focus', panes.messages) || (lastRich?.isConnected ? lastRich : null); if (el) commitRich(el); }

// ---------- 4 · Envoi ----------
const CHANNELS = [['email', 'Confirmations'], ['reminder', 'Rappels'], ['eb', 'e-Bichelchen']].filter(([c]) => !DEMO || c !== 'eb');
function reminderRule() { const d = S.settings.reminderDays; return `${d === 0 ? 'le jour même' : d === 1 ? 'la veille' : d + ' jours avant'} à ${S.settings.reminderTime}`; }
// Vue d’ensemble : une ligne par contact, une colonne par envoi (confirmation, rappel, e-Bichelchen).
function renderSend() {
  captureDrafts();
  const now = new Date();
  const lists = Object.fromEntries(CHANNELS.map(([c]) => [c, M.sendEntries(S, c, now)]));
  const count = c => [lists[c].filter(e => M.isSent(S, e)).length, lists[c].length];
  const notes = [];
  const unplaced = S.students.filter(s => s.name.trim() && !M.appointmentFor(S, s.id));
  if (unplaced.length) notes.push(`<p class="ec-note ec-warn">${unplaced.length} élève${unplaced.length > 1 ? 's n’ont' : ' n’a'} pas encore de rendez-vous : ${unplaced.slice(0, 4).map(s => esc(s.name)).join(', ')}${unplaced.length > 4 ? '…' : ''}.</p>`);
  if (DEMO) notes.push('<p class="ec-note"><strong>Démonstration</strong> · La connexion et l’envoi sont simulés : aucun e-mail ne part, la classe est fictive.</p>');
  else if (DIRECT && !ui.seenPreview) notes.push('<p class="ec-hint-line">Touchez une case pour l’aperçu. Les e-mails partent de votre boîte education.lu, avec la mise en forme et le logo. Un rappel attend dans votre « Boîte d’envoi » jusqu’au moment affiché ; pour l’annuler, supprimez-le là.</p>');
  else if (!ui.seenPreview) notes.push(`<p class="ec-hint-line">Touchez une case pour l’aperçu : vous pouvez modifier le message pour cet élève ou l’ouvrir dans ${S.settings.mailClient === 'outlook' ? 'Outlook' : 'votre messagerie'}.</p>`);
  if (sendFilter && !CHANNELS.some(([c]) => c === sendFilter)) sendFilter = null;
  const filterLabel = {email: 'les confirmations', reminder: 'les rappels', eb: 'les textes e-Bichelchen'}[sendFilter];
  if (DEMO || ui.seenPreview || sendFilter) notes.push(`<p class="ec-hint-line ec-hint-eye">${icon('chev')}<span>${sendFilter ? `Seulement ${filterLabel}.` : 'Un clic sur l’état d’un message le déplie juste en dessous ; plusieurs peuvent rester ouverts.'}</span>${expanded.size > 1 ? `<button type="button" class="ec-link" data-close-all>Tout refermer (${expanded.size})</button>` : ''}${sendFilter ? '<button type="button" class="ec-link ec-filter-off" data-filter-off>Tout afficher</button>' : ''}</p>`);
  if (copyTrail && (sendFilter === 'eb' || !sendFilter)) notes.push(`<p class="ec-copy-trail">${icon('copy')}<span>Dernier texte copié : <strong>${esc(copyTrail.last)}</strong></span>${copyTrail.next ? `<span>Texte suivant : <strong>${esc(copyTrail.next)}</strong></span>` : '<span>Tous les textes sont copiés.</span>'}</p>`);
  if (DEMO && lists.email.length && !demoPreviewed.has('all')) { demoPreviewed.add('all'); expanded.clear(); expanded.add(lists.email[0].id); }
  const byStudent = new Map();
  for (const [c] of CHANNELS) for (const e of lists[c]) { if (!byStudent.has(e.student.id)) byStudent.set(e.student.id, {student: e.student, appointment: e.appointment, contacts: new Map(), eb: null}); const g = byStudent.get(e.student.id); if (c === 'eb') g.eb = e; else { const key = e.id.split(':')[3]; if (!g.contacts.has(key)) g.contacts.set(key, {}); g.contacts.get(key)[c] = e; } }
  const groups = S.students.map(st => byStudent.get(st.id)).filter(Boolean);
  const hasEb = CHANNELS.some(([c]) => c === 'eb');
  const cols = hasEb ? 6 : 5;
  const cell = (e, c) => {
    if (!e) return '<td class="ec-cell ec-cell-none">—</td>';
    const sent = M.isSent(S, e), open = expanded.has(e.id), failed = !sent && sendErrors.has(e.id);
    const due = c === 'reminder' ? M.reminderDueAt(e.appointment, S.settings) : null, late = !sent && due && due < now;
    const bad = c !== 'eb' && !e.recipients.every(M.validEmail), stale = staleOverride(e);
    const label = sent ? `${icon('check')}${c === 'reminder' && DIRECT ? 'programmé' : c === 'eb' ? 'copié' : 'envoyé'}` : failed ? `${icon('close')}échec` : bad ? 'Corriger l’adresse' : stale ? 'à vérifier' : openedIds.has(e.id) && !DIRECT ? 'ouvert, à confirmer' : due ? `${icon('clock')}${late ? 'dépassé' : esc(M.formatDateShort(M.isoDate(due)).replace(/^\S+ /, '') + ' · ' + M.formatTime(due.getHours() * 60 + due.getMinutes()))}` : c === 'eb' ? 'à copier' : 'à envoyer';
    const pick = DIRECT && c !== 'eb' && !bad && !sent && !stale ? `<label class="ec-pick" title="Inclure dans l’envoi"><input type="checkbox" data-demo-pick${demoPicked(e, sent) ? ' checked' : ''}${demoBusy ? ' disabled' : ''}></label>` : '';
    return `<td class="ec-cell${sent ? ' ec-is-sent' : ''}${failed || bad ? ' ec-send-failed' : ''}${late ? ' ec-cell-late' : ''}" data-entry="${esc(e.id)}"${c === 'eb' ? ` rowspan="ROWS"` : ''}><div class="ec-cell-in">${pick}${bad && !sent ? `<button type="button" class="ec-status ec-fix" data-jump="email" data-sid="${esc(e.student.id)}" data-slot="${e.id.split(':')[3].replace('contact', '')}" title="Corriger l’adresse dans la liste des élèves">${label}</button>` : ''}<button type="button" class="ec-status${bad && !sent ? ' ec-hidden' : ''}${stale && !sent ? ' ec-status-check' : ''}" data-preview aria-expanded="${open}" title="${open ? 'Replier ce message' : 'Déplier ce message : aperçu et modification'}">${label}${stale ? `<span class="ec-status-stale" title="Le rendez-vous a changé depuis la modification">!</span>` : S.messageOverrides[M.overrideKey(e.channel, e.student.id, e.appointment.id, e.language)] ? `<span class="ec-status-own" title="Message personnalisé">${icon('pencil')}</span>` : ''}<span class="ec-status-chev">${icon('chev')}</span></button></div></td>`;
  };
  const preview = (e, grouped = false) => {
    if (editingIds.has(e.id)) return editorRow(e, grouped);
    const msg = M.renderMessage(S, {kind: e.kind, student: e.student, appointment: e.appointment, language: e.language});
    const sent = M.isSent(S, e), c = e.channel, kindLabel = c === 'email' ? 'Confirmation' : c === 'reminder' ? 'Rappel' : 'e-Bichelchen';
    const out = !DIRECT && c !== 'eb' ? `<button type="button" class="ec-button ec-primary" data-open-mail${e.recipients.every(M.validEmail) ? '' : ' disabled title="Adresse e-mail invalide"'}>${icon('send')}${S.settings.mailClient === 'outlook' ? 'Ouvrir dans Outlook' : 'Ouvrir dans la messagerie'}</button>`
      : c === 'eb' ? `<button type="button" class="ec-button ec-primary" data-copy-next>${icon('copy')}Copier et suivant</button><button type="button" class="ec-button" data-copy>Copier</button>` : '';
    const second = [!DIRECT && c !== 'eb' ? `<button type="button" class="ec-button" data-copy>${icon('copy')}Copier</button>` : '', `<button type="button" class="ec-button" data-edit-override>${icon('pencil')}Modifier</button>`, msg.overridden ? '<button type="button" class="ec-button ec-quiet" data-reset-override>Revenir au modèle</button>' : `<button type="button" class="ec-button ec-quiet" data-jump="template" data-kind="${e.kind}" data-lang="${e.language}">Voir le modèle</button>`].join('');
    const stale = staleOverride(e);
    const openedNote = !sent && openedIds.has(e.id) && c !== 'eb' ? `<div class="ec-opened-note" role="status"><strong>Ouvert dans ${S.settings.mailClient === 'mailto' ? 'votre messagerie' : 'Outlook'}</strong><span>Une fois le message envoyé là-bas, confirmez-le ici. Si la fenêtre d’Outlook est restée vide, connectez-vous d’abord à Outlook dans ce navigateur, puis rouvrez le message.</span><div><button type="button" class="ec-button ec-primary ec-small" data-confirm-sent>${icon('check')}C’est envoyé</button><button type="button" class="ec-button ec-small" data-open-mail>Rouvrir</button><button type="button" class="ec-button ec-small ec-quiet" data-copy>${icon('copy')}Copier le texte</button></div></div>` : '';
    const staleNote = stale ? `<div class="ec-stale-note" role="status"><strong>Le rendez-vous a changé</strong><span>${sent ? `Ce message personnalisé est parti avec l’ancien horaire (${esc(stampLabel(stale))}). Le rendez-vous est maintenant le ${esc(M.formatDateShort(e.appointment.date))} · ${M.formatTime(e.appointment.startMinutes)} : pensez à prévenir les parents.` : `Vous aviez personnalisé ce message pour le ${esc(stampLabel(stale))}. Le rendez-vous est maintenant le ${esc(M.formatDateShort(e.appointment.date))} · ${M.formatTime(e.appointment.startMinutes)}. Il ne partira pas avec les autres tant que vous ne l’avez pas vérifié.`}</span><div><button type="button" class="ec-button ec-small" data-edit-override>${icon('pencil')}Modifier</button><button type="button" class="ec-button ec-small ec-quiet" data-reset-override>Revenir au modèle</button><button type="button" class="ec-link" data-ack-override>Confirmer le texte actuel</button></div></div>` : '';
    const mark = !DIRECT || c === 'eb' || sent ? `<button type="button" class="ec-link ec-mark" data-toggle-sent>${icon('check')}${sent ? 'Marquer comme non envoyé' : c === 'eb' ? 'Marquer comme copié' : 'Marquer comme envoyé'}</button>` : '';
    const fail = sendErrors.has(e.id) && !sent ? `<p class="ec-fail-reason">${icon('close')}${esc(sendErrors.get(e.id))}</p>` : '';
    const lang = esc(M.LANGUAGE_LABELS[e.language] || M.LANGUAGE_SHORT[e.language]);
    const meta = grouped ? (c === 'eb' ? lang : `${lang} · ${esc(e.contactLabel)}`) : c === 'eb' ? `${kindLabel} · ${lang}` : `${kindLabel} · ${lang} · ${esc(e.contactLabel)}`;
    const to = c === 'eb' ? '' : `<span class="ec-detail-to">${esc(e.recipients.join(', ') || 'sans adresse')}</span>`;
    return `<div class="ec-detail" data-preview-of="${esc(e.id)}"><div class="ec-detail-head"><div class="ec-detail-what"><strong>${grouped ? kindLabel : esc(e.student.name)}</strong><span>${meta}${msg.overridden ? ' · <em>message personnalisé</em>' : ''}</span>${to}</div><button type="button" class="ec-icon-button" data-detail-close title="Refermer">${icon('close')}</button></div>${openedNote}${staleNote}<h3 class="ec-detail-subject">${esc(msg.subject)}</h3><div class="ec-detail-body ec-preview-body">${msg.html}</div>${fail}<div class="ec-detail-actions">${out}${second}<span class="ec-grow"></span>${mark}</div></div>`;
  };
  // Visible message columns: all of them, or only the one chosen in the progress strip.
  const show = c => !sendFilter || sendFilter === c;
  const ebOnly = sendFilter === 'eb';
  const visCols = 2 + (ebOnly ? 0 : 1) + ['email', 'reminder'].filter(show).length + (hasEb && show('eb') ? 1 : 0);
  const body = groups.map(g => {
    const contacts = [...g.contacts.values()];
    const n = ebOnly ? 1 : Math.max(1, contacts.length);
    const rows = [], sid = esc(g.student.id);
    for (let i = 0; i < n; i++) {
      const ct = contacts[i];
      const ref = ct?.email || ct?.reminder, slot = ref ? ref.id.split(':')[3].replace('contact', '') : '1';
      const head = i === 0 ? `<td class="ec-who" rowspan="${n}"><button type="button" class="ec-jump" data-jump="name" data-sid="${sid}" title="Voir l’élève dans la liste">${esc(g.student.name)}</button></td>` : '';
      const okMail = ref && ref.recipients.every(M.validEmail);
      const who = ebOnly ? '' : ref ? `<td class="ec-contact" title="${esc(ref.contactLabel)}"><button type="button" class="ec-jump ec-lang-tag" data-jump="lang" data-sid="${sid}" data-slot="${slot}" title="Changer la langue de ce contact">${M.LANGUAGE_SHORT[ref.language]}</button><button type="button" class="ec-jump${okMail ? '' : ' ec-jump-bad'}" data-jump="email" data-sid="${sid}" data-slot="${slot}" title="${okMail ? 'Modifier l’adresse dans la liste' : 'Adresse à corriger'}">${esc(ref.recipients[0] || '')}</button></td>` : `<td class="ec-contact"><button type="button" class="ec-jump ec-jump-bad" data-jump="email" data-sid="${sid}" data-slot="1">Ajouter une adresse e-mail</button></td>`;
      const when = i === 0 ? `<td class="ec-when" rowspan="${n}"><button type="button" class="ec-jump" data-jump="appt" data-appt-id="${esc(g.appointment.id)}" title="Voir le rendez-vous dans le calendrier">${esc(M.formatDateShort(g.appointment.date))} · ${M.formatTime(g.appointment.startMinutes)}</button></td>` : '';
      const eb = hasEb && show('eb') && i === 0 ? cell(g.eb, 'eb').replace('rowspan="ROWS"', `rowspan="${n}"`) : '';
      rows.push(`<tr class="${i === n - 1 ? 'ec-group-end' : ''}">${head}${who}${when}${show('email') ? cell(ct?.email, 'email') : ''}${show('reminder') ? cell(ct?.reminder, 'reminder') : ''}${eb}</tr>`);
    }
    // Opened messages unfold right under the student, in table order; several can stay open.
    const open = [...(show('email') ? contacts.map(ct => ct.email) : []), ...(show('reminder') ? contacts.map(ct => ct.reminder) : []), show('eb') ? g.eb : null].filter(e => e && expanded.has(e.id));
    if (open.length) for (let k = 0; k < rows.length; k++) rows[k] = rows[k].replace('<tr class="', '<tr class="ec-open-group ');
    if (open.length === 1) rows.push(`<tr class="ec-detail-row"><td colspan="${visCols}">${preview(open[0])}</td></tr>`);
    else if (open.length) rows.push(`<tr class="ec-detail-row"><td colspan="${visCols}"><div class="ec-detail-group"><div class="ec-detail-group-head"><strong>${esc(g.student.name)}</strong><span>${open.length} messages ouverts</span></div>${open.map(e => preview(e, true)).join('')}</div></td></tr>`);
    return rows.join('');
  }).join('');
  const stat = (c, title, verb) => {
    const [done, total] = count(c), left = lists[c].filter(e => !M.isSent(S, e) && (c === 'eb' || e.recipients.every(M.validEmail))).length;
    const picked = lists[c].filter(e => e.recipients.every(M.validEmail) && demoPicked(e, M.isSent(S, e))).length;
    let act = '';
    if (sendFilter && sendFilter !== c) return `<div class="ec-stat${done === total && total ? ' ec-stat-done' : ''}" data-filter="${c}" role="button" tabindex="0" aria-pressed="false" title="Afficher seulement cette colonne"><div class="ec-stat-num">${done}<span> / ${total}</span></div><div class="ec-stat-label">${title} ${verb}${c === 'reminder' ? ` · ${esc(reminderRule())}` : ''}</div><div class="ec-progress"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div></div>`;
    if (c !== 'eb' && !DIRECT && left) act = `<button type="button" class="ec-button ec-small${c === 'email' ? ' ec-primary' : ''}" data-batch="${c}" title="Avec Power Automate">${icon('send')}${c === 'reminder' ? 'Tout programmer…' : 'Tout envoyer…'}</button>`;
    if (c !== 'eb' && DIRECT) act = `<button type="button" class="ec-button ec-primary ec-small" data-batch="${c}"${picked && msName() && !demoBusy ? '' : ' disabled'}${msName() ? '' : ' title="Connectez-vous d’abord"'}>${icon('send')}${c === 'reminder' ? 'Programmer' : 'Envoyer'} ${picked || ''}</button>`;
    return `<div class="ec-stat${done === total && total ? ' ec-stat-done' : ''}${sendFilter === c ? ' ec-stat-on' : ''}" data-filter="${c}" role="button" tabindex="0" aria-pressed="${sendFilter === c}" title="${sendFilter === c ? 'Tout afficher' : 'Afficher seulement cette colonne'}"><div class="ec-stat-num">${done}<span> / ${total}</span></div><div class="ec-stat-label">${title} ${verb}${c === 'reminder' ? ` · ${esc(reminderRule())}` : ''}</div><div class="ec-progress"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div>${act}</div>`;
  };
  const colHead = (c, title) => {
    if (!DIRECT || c === 'eb') return `<th class="ec-col"><span>${title}</span></th>`;
    const all = lists[c].length && lists[c].every(e => !e.recipients.every(M.validEmail) || demoPicked(e, M.isSent(S, e)));
    return `<th class="ec-col"><label class="ec-col-pick"><input type="checkbox" data-demo-all="${c}"${all ? ' checked' : ''}${demoBusy ? ' disabled' : ''}><span>${title}</span></label></th>`;
  };
  const stats = groups.length ? `<div class="ec-stats">${stat('email', 'Confirmations', 'envoyées')}${stat('reminder', 'Rappels', DIRECT ? 'programmés' : 'envoyés')}${hasEb ? stat('eb', 'e-Bichelchen', 'copiés') : ''}</div>` : '';
  const table = groups.length ? `<div class="ec-matrix-wrap"><table class="ec-matrix${sendFilter ? ' ec-matrix-filtered' : ''}"><thead><tr><th>Élève</th>${ebOnly ? '' : '<th>Contact</th>'}<th>Rendez-vous</th>${show('email') ? colHead('email', 'Confirmation') : ''}${show('reminder') ? colHead('reminder', 'Rappel') : ''}${hasEb && show('eb') ? colHead('eb', 'e-Bichelchen') : ''}</tr></thead><tbody>${body}</tbody></table></div>`
    : `<div class="ec-empty ec-empty-small"><p>${S.appointments.length ? 'Aucun rendez-vous à venir.' : 'Placez d’abord les rendez-vous dans le calendrier.'}</p></div>`;
  const actions = DIRECT ? '' : `<label class="ec-inline">Messagerie <select data-mail-client><option value="outlook"${S.settings.mailClient !== 'mailto' ? ' selected' : ''}>Outlook sur le web</option><option value="mailto"${S.settings.mailClient === 'mailto' ? ' selected' : ''}>Application de messagerie</option></select></label>`;
  const sub = CHANNELS.map(([c, label]) => { const [d, t] = count(c); return `${label} ${d}/${t}`; }).join(' · ');
  panes.send.innerHTML = paneHead('send', 'Envoi', null, 'Chaque message, contact par contact.', actions) + (DIRECT ? accountCard() : '') + stats + notes.join('') + table;
}
panes.messages.addEventListener('toggle', e => { if (e.target.matches?.('.ec-signature')) { ui.sigOpen = e.target.open; saveUi(); } }, true);
// Vue lointaine : un résumé lisible par carte, à la place des détails.
function farSummary(name) {
  const now = new Date();
  if (name === 'students') {
    const n = S.students.length, c = S.students.reduce((k, st) => k + (st.email1.trim() ? 1 : 0) + (st.email2.trim() ? 1 : 0), 0);
    return `<div class="ec-far-line">${c} contact${c > 1 ? 's' : ''} · ${S.students.filter(st => M.appointmentFor(S, st.id)).length} avec rendez-vous</div><div class="ec-far-rows">${S.students.slice(0, 8).map(st => `<span>${esc(st.name || '—')}</span>`).join('')}${n > 8 ? `<span class="ec-far-more">+ ${n - 8} autres</span>` : ''}</div>`;
  }
  if (name === 'calendar') {
    const dates = [...new Set(S.appointments.map(a => a.date))].sort(), waiting = S.students.filter(st => st.name.trim() && !M.appointmentFor(S, st.id)).length;
    return `<div class="ec-far-big">${S.appointments.length} rendez-vous</div><div class="ec-far-line">${dates.length} jour${dates.length > 1 ? 's' : ''}${waiting ? ` · ${waiting} à placer` : ' · tout est placé'}</div><div class="ec-far-days">${dates.slice(0, 5).map(d => { const list = S.appointments.filter(a => a.date === d).sort((x, y) => x.startMinutes - y.startMinutes); return `<span><b>${esc(M.formatDateShort(d))}</b>${list.slice(0, 8).map(a => `<i title="${esc(S.students.find(st => st.id === a.studentId)?.name || '')}"></i>`).join('')}${list.length > 8 ? `<small>+ ${list.length - 8}</small>` : ''}</span>`; }).join('')}</div>`;
  }
  if (name === 'messages') {
    const custom = Object.keys(S.templates).length;
    const used = new Set(S.students.flatMap(st => [st.email1.trim() && st.lang1, st.email2.trim() && st.lang2]).filter(Boolean));
    const row = (kind, label) => `<div class="ec-far-msg"><b>${label}</b>${M.LANGUAGES.map(l => `<span class="${S.templates[kind + ':' + l] ? 'ec-far-custom' : ''}${used.has(l) ? '' : ' ec-far-unused'}">${M.LANGUAGE_SHORT[l]}</span>`).join('')}</div>`;
    return `<div class="ec-far-line">${custom ? `${custom} modèle${custom > 1 ? 's' : ''} personnalisé${custom > 1 ? 's' : ''}` : 'Modèles d’origine'} · ${used.size || 4} langue${(used.size || 4) > 1 ? 's' : ''} utilisée${(used.size || 4) > 1 ? 's' : ''}</div>${row('confirmation', 'Confirmation')}${row('reminder', 'Rappel')}${DEMO ? '' : row('eb', 'e-Bichelchen')}`;
  }
  const items = CHANNELS.map(([c, label]) => { const l = M.sendEntries(S, c, now), d = l.filter(e => M.isSent(S, e)).length; return `<div class="ec-far-stat"><b>${d} / ${l.length}</b><span>${label}</span><i><em style="width:${l.length ? Math.round(d / l.length * 100) : 0}%"></em></i></div>`; }).join('');
  return `<div class="ec-far-stats">${items}</div>`;
}
const farAfter = fn => function (...args) { const r = fn.apply(this, args); if (view.zoom < .55) renderFar(); return r; };
function renderFar() {
  for (const [name, el] of Object.entries(panes)) {
    let box = el.querySelector(':scope > .ec-far-summary');
    if (!box) { box = document.createElement('div'); box.className = 'ec-far-summary'; box.setAttribute('aria-hidden', 'true'); }
    el.appendChild(box);
    box.innerHTML = farSummary(name);
  }
}
renderStudents = farAfter(renderStudents); renderCalendar = farAfter(renderCalendar); renderMessages = farAfter(renderMessages); renderSend = farAfter(renderSend);
// Unsaved edits survive any re-render (opening another message, marking one as sent…).
const drafts = new Map(), dirtyIds = new Set();
function captureDrafts() {
  for (const d of panes.send.querySelectorAll('.ec-detail-editing')) {
    const id = d.dataset.previewOf, el = d.querySelector('[data-rich-ov]');
    if (el && editingIds.has(id)) drafts.set(id, {html: el.innerHTML, subject: d.querySelector('[data-ov-subject]')?.value ?? ''});
  }
}
// A personal text written for another time: the appointment moved afterwards.
function staleOverride(e) { return M.staleOverrideAt(S, e); }
function stampLabel(at) { const [d, m] = at.split(' '); return `${M.formatDateShort(d)} · ${M.formatTime(Number(m))}`; }
// Opening or closing never moves what you are looking at: the anchor keeps its place on screen.
function stableRender(anchorId) {
  const find = () => anchorId ? panes.send.querySelector(`[data-entry="${CSS.escape(anchorId)}"] .ec-status`) : null;
  let el = find();
  if (!el) { const v = vp.getBoundingClientRect(); el = [...panes.send.querySelectorAll('.ec-status[data-preview]')].find(x => x.getBoundingClientRect().top >= v.top); anchorId = el?.closest('[data-entry]')?.dataset.entry; }
  const before = el?.getBoundingClientRect().top;
  renderSend();
  const after = find()?.getBoundingClientRect().top;
  if (before != null && after != null && Math.abs(after - before) > .5) vp.scrollTop += after - before;
}
function detailOf(id) { return panes.send.querySelector(`.ec-detail[data-preview-of="${CSS.escape(id)}"]`); }
function closeDetail(id, {force = false} = {}) {
  if (!force && editingIds.has(id) && dirtyIds.has(id)) {
    const host = detailOf(id); if (!host) return;
    host.querySelector('.ec-unsaved-edit')?.remove();
    host.insertAdjacentHTML('afterbegin', `<div class="ec-unsaved-edit" role="alert"><strong>Modifications non enregistrées</strong><div><button type="button" class="ec-button ec-primary ec-small" data-unsaved-save>Enregistrer et refermer</button><button type="button" class="ec-button ec-small" data-unsaved-drop>Ignorer</button><button type="button" class="ec-button ec-small ec-quiet" data-unsaved-stay>Rester</button></div></div>`);
    return;
  }
  expanded.delete(id); editingIds.delete(id); drafts.delete(id); dirtyIds.delete(id);
  stableRender(id);
}
function closeAllDetails() {
  const dirty = [...expanded].filter(id => editingIds.has(id) && dirtyIds.has(id));
  for (const id of [...expanded]) if (!dirty.includes(id)) { expanded.delete(id); editingIds.delete(id); drafts.delete(id); }
  stableRender(null);
  for (const id of dirty) closeDetail(id);
}
function entryById(id) { for (const [c] of CHANNELS) { const e = M.sendEntries(S, c, new Date()).find(x => x.id === id); if (e) return e; } return null; }
async function copyMessage(e) {
  const m = M.renderMessage(S, {kind: e.kind, student: e.student, appointment: e.appointment, language: e.language});
  const plain = e.kind === 'eb' ? `${m.subject}\n\n${m.plain}` : m.plain;
  try {
    if (navigator.clipboard && globalThis.ClipboardItem && e.kind !== 'eb') await navigator.clipboard.write([new ClipboardItem({'text/html': new Blob([m.html], {type: 'text/html'}), 'text/plain': new Blob([plain], {type: 'text/plain'})})]);
    else await navigator.clipboard.writeText(plain);
    notice(e.kind === 'eb' ? 'Objet et texte copiés : collez-les dans e-Bichelchen.' : 'Message copié (avec mise en forme) : collez-le dans le corps du message.');
    return true;
  } catch { await ask({title: 'Copier le message', body: `<textarea class="ec-textarea" rows="12" readonly>${esc(plain)}</textarea>`, onOpen: f => { const t = f.querySelector('textarea'); t.focus(); t.select(); }}); }
}
function openMail(e) {
  const m = M.renderMessage(S, {kind: e.kind, student: e.student, appointment: e.appointment, language: e.language});
  const data = {to: e.recipients, subject: m.subject, body: m.plain};
  if (S.settings.mailClient === 'mailto') location.href = M.mailtoUrl(data);
  else window.open(M.outlookUrl(data), '_blank', 'noopener');
  // Opening is not sending: the teacher confirms once the mail really left Outlook.
  if (!M.isSent(S, e)) { openedIds.add(e.id); expanded.add(e.id); stableRender(e.id); }
}
const openedIds = new Set();
// ---------- Démonstration : connexion Microsoft simulée ----------
if (DEMO && !S.settings.logoDataUrl) fetch('assets/schullogo.png').then(r => r.ok ? r.blob() : null).then(blob => blob && new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(blob); })).then(url => { if (url) { S.settings.logoDataUrl = url; S.settings.useLogo = true; persist(); render(); } }).catch(() => {});
if (DEMO) $('.ec-document-title')?.insertAdjacentHTML('beforeend', '<span class="ec-demo-pill">Démo</span>');
const MS_LOGO = '<svg viewBox="0 0 20 20" aria-hidden="true" class="ec-ms"><rect x="1" y="1" width="8.5" height="8.5" fill="#f25022"/><rect x="10.5" y="1" width="8.5" height="8.5" fill="#7fba00"/><rect x="1" y="10.5" width="8.5" height="8.5" fill="#00a4ef"/><rect x="10.5" y="10.5" width="8.5" height="8.5" fill="#ffb900"/></svg>';
function accountCard() {
  const user = msName();
  if (!user) return `<div class="ec-batch"><span class="ec-batch-icon ec-ms-tile">${MS_LOGO}</span><div><strong>${demoBusy ? 'Connexion à Microsoft…' : 'Envoi direct depuis votre boîte education.lu'}</strong><small>${DEMO ? 'C’est ce que permet l’autorisation demandée : une seule connexion, puis chaque colonne part d’un clic.' : 'Connectez-vous avec votre compte education.lu, puis chaque colonne part d’un clic.'}</small></div><button type="button" class="ec-button ec-ms-button" data-demo-login${demoBusy ? ' disabled' : ''}>${MS_LOGO}Se connecter avec Microsoft</button></div>`;
  return `<div class="ec-batch"><span class="ec-batch-icon ec-ms-tile">${MS_LOGO}</span><div><strong>${esc(user)}</strong><small>Connecté · décochez les contacts à ne pas écrire, puis « Envoyer » en haut de la colonne · <button type="button" class="ec-link" data-demo-logout>Se déconnecter</button></small></div></div>`;
}
async function demoWelcome() {
  const res = await ask({wide: true, title: 'EntretienConnect · démonstration', body: `<div class="ec-welcome">
<p>Cette page montre ce que permettrait l’enregistrement de l’application dans Microsoft 365 education.lu.</p>
<div class="ec-compare"><div><h3>Aujourd’hui, sans autorisation</h3><p>Chaque e-mail doit être ouvert dans Outlook et envoyé à la main, <strong>un par parent</strong> : souvent 40 à 70 e-mails par classe, confirmations puis rappels.</p></div>
<div class="ec-compare-yes"><h3>Avec l’autorisation</h3><p>L’enseignant se connecte <strong>une seule fois</strong> avec son compte education.lu. Toutes les confirmations partent d’un clic depuis sa propre boîte, les rappels au moment prévu.</p></div></div>
<p class="ec-muted">Autorisations demandées, déléguées uniquement : <strong>User.Read</strong> (nom de l’enseignant connecté), <strong>Mail.Send</strong> (envoyer depuis sa propre boîte), <strong>offline_access</strong> (rester connecté). Aucun serveur, aucun accès à d’autres boîtes. Ici, la connexion et l’envoi sont simulés et la classe est fictive.</p></div>`,
    actions: [{label: 'Parcourir l’application', value: false}, {label: 'Voir l’envoi', value: true, kind: 'primary'}]});
  if (res) goTo('send');
}
function demoLogin() {
  demoBusy = true; renderSend();
  setTimeout(() => { demoBusy = false; demoUser = 'prenom.nom@education.lu'; renderSend(); notice('Connecté avec Microsoft : la connexion reste active.'); }, 1100);
}
function demoSend(ch) {
  const list = M.sendEntries(S, ch, new Date()).filter(e => demoPicked(e, M.isSent(S, e)) && !staleOverride(e)); if (!list.length || demoBusy) return;
  demoBusy = true;
  const n = list.length, step = Math.max(45, Math.min(160, 5000 / n));
  const btn = $(`[data-batch="${ch}"]`, panes.send); if (btn) btn.disabled = true;
  list.forEach((e, i) => setTimeout(() => {
    const row = panes.send.querySelector(`[data-entry="${CSS.escape(e.id)}"]`);
    if (row) { row.classList.add('ec-is-sent', 'ec-just-sent'); const box = row.querySelector('[data-demo-pick]'); if (box) box.checked = false; if (i % 4 === 0) row.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
    if (btn) btn.innerHTML = `${icon('send')}${i + 1} / ${n}`;
  }, (i + 1) * step));
  setTimeout(() => {
    demoBusy = false;
    for (const e of list) demoOn.delete(e.id);
    const plural = n > 1 ? 's' : '';
    mutation(s => { for (const e of list) { const fresh = entryById(e.id); if (fresh) M.setSent(s, fresh, true); } },
      ch === 'reminder' ? `${n} rappel${plural} programmé${plural} : ils partiront automatiquement.` : `${n} message${plural} envoyé${plural} depuis ${demoUser}.`);
  }, (n + 2) * step);
}

// ---------- Envoi direct par Microsoft Graph ----------
// Un message après l’autre, deux secondes d’écart : Exchange accepte environ 30 envois par minute et par boîte.
const DIRECT_GAP = 2000;
async function directSend(ch) {
  const now = new Date();
  const list = M.sendEntries(S, ch, now).filter(e => demoPicked(e, M.isSent(S, e)) && !staleOverride(e)); if (!list.length || demoBusy) return;
  const invalid = list.filter(e => !e.recipients.length || !e.recipients.every(M.validEmail));
  for (const e of invalid) sendErrors.set(e.id, 'Adresse e-mail invalide');
  const todo = list.filter(e => !invalid.includes(e));
  if (!todo.length) { renderSend(); notice('Adresse e-mail invalide : corrigez-la dans « Élèves ».'); return; }
  const n = todo.length, plural = n > 1 ? 's' : '';
  const ok = await ask({title: ch === 'reminder' ? `Programmer ${n} rappel${plural} ?` : `Envoyer ${n} e-mail${plural} ?`, body: `<p>Depuis <strong>${esc(msName())}</strong>. Comptez environ ${Math.max(1, Math.round(n * DIRECT_GAP / 60000))} minute${n * DIRECT_GAP > 90000 ? 's' : ''} ; gardez cette page ouverte pendant l’envoi.</p>${ch === 'reminder' ? '<p class="ec-muted">Chaque rappel part au moment affiché ; jusque-là il attend dans votre « Boîte d’envoi ».</p>' : ''}`,
    actions: [{label: 'Annuler', value: false}, {label: ch === 'reminder' ? 'Programmer' : 'Envoyer', value: true, kind: 'primary'}]});
  if (!ok) return;
  demoBusy = true; directSending = true; renderSend();
  let done = 0, stopped = null;
  for (const [i, e] of todo.entries()) {
    const btn = $(`[data-batch="${ch}"]`, panes.send); if (btn) btn.innerHTML = `${icon('send')}${i + 1} / ${n}`;
    const row = panes.send.querySelector(`[data-entry="${CSS.escape(e.id)}"]`);
    try {
      const fresh = entryById(e.id) || e;
      await Auth.sendMail(M.graphMessage(S, fresh, new Date()).payload);
      M.setSent(S, fresh, true); demoOn.delete(e.id); sendErrors.delete(e.id); persist(); done++;
      if (row) { row.classList.add('ec-is-sent', 'ec-just-sent'); const box = row.querySelector('[data-demo-pick]'); if (box) box.checked = false; if (i % 4 === 0) row.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
    } catch (err) {
      if (err.needLogin) { stopped = err.message; break; }
      sendErrors.set(e.id, err.message || 'Erreur inconnue');
      if (row) row.classList.add('ec-send-failed');
    }
    if (i < n - 1) await new Promise(r => setTimeout(r, DIRECT_GAP));
  }
  demoBusy = false; directSending = false;
  render();
  const failed = todo.filter(e => sendErrors.has(e.id)).length + invalid.length;
  const what = ch === 'reminder' ? `${done} rappel${done > 1 ? 's' : ''} programmé${done > 1 ? 's' : ''}` : `${done} e-mail${done > 1 ? 's' : ''} envoyé${done > 1 ? 's' : ''}`;
  notice(stopped ? `${what}. ${stopped}` : failed ? `${what} · ${failed} échec${failed > 1 ? 's' : ''} : touchez la case « échec » pour voir la raison, puis renvoyez.` : `${what} depuis ${msName()}.`);
}
let directSending = false;

// ---------- Envoi groupé (Power Automate) ----------
const FLOW_EXPR = {
  loop: "json(triggerBody()?['text'])?['messages']",
  wait: "item()?['sendAt']",
  to: "item()?['to']",
  subject: "item()?['subject']",
  body: "item()?['html']"
};
function flowGuide() {
  const code = k => `<button type="button" class="ec-code" data-copy-text="${esc(FLOW_EXPR[k])}" title="Copier">${esc(FLOW_EXPR[k])}${icon('copy')}</button>`;
  return `<details class="ec-guide"><summary>Première fois : créer le flux (5 minutes, une seule fois)</summary><ol>
<li>Ouvrez <a href="https://make.powerautomate.com" target="_blank" rel="noopener">make.powerautomate.com</a> avec votre compte education.lu.</li>
<li><strong>Créer</strong> → <strong>Flux de cloud instantané</strong>. Nom : <em>EntretienConnect</em>. Déclencheur : <strong>Déclencher manuellement un flux</strong>.</li>
<li>Dans ce déclencheur : <strong>Ajouter une entrée</strong> → <strong>Texte</strong>, nommée <em>Messages</em>.</li>
<li>Ajoutez l’action <strong>Appliquer à chacun</strong>. Dans son champ, insérez l’expression (bouton <em>fx</em>) : ${code('loop')}<br>Dans ses <strong>Paramètres</strong> : activez le <strong>contrôle d’accès concurrentiel</strong> avec un degré de <strong>1</strong>.</li>
<li>Dans la boucle, ajoutez <strong>Différer jusqu’à</strong> (« Delay until »), horodatage : ${code('wait')}</li>
<li>Puis <strong>Envoyer un e-mail (V2)</strong> (Office 365 Outlook) :<br>À : ${code('to')}<br>Objet : ${code('subject')}<br>Corps : ${code('body')}</li>
<li><strong>Enregistrer</strong>. Premier essai conseillé avec un élève fictif et votre propre adresse.</li></ol></details>`;
}
async function batchSend(channel) {
  const now = new Date();
  const payload = M.batchPayload(S, channel, now);
  if (!payload.count) return;
  const ids = M.batchEntries(S, channel, now).map(e => e.id);
  const text = JSON.stringify(payload);
  const n = payload.count, plural = n > 1 ? 's' : '';
  const reminder = channel === 'reminder';
  const body = `<ol class="ec-steps">
<li><button type="button" class="ec-button ec-primary" data-batch-copy>${icon('copy')}${n > 1 ? `Copier les ${n} messages` : 'Copier le message'}</button></li>
<li>Dans Power Automate, ouvrez le flux <em>EntretienConnect</em>, cliquez sur <strong>Exécuter</strong>, collez dans le champ <em>Messages</em> et lancez. <a class="ec-button ec-quiet" href="https://make.powerautomate.com/manage/flows" target="_blank" rel="noopener">${icon('send')}Ouvrir Power Automate</a></li>
<li>Revenez ici et marquez les messages comme envoyés.</li></ol>
${reminder ? '<p class="ec-note">Chaque rappel part au moment prévu : le flux attend jusque-là. Si un rendez-vous change entre-temps, annulez l’exécution dans Power Automate (Historique des exécutions → Annuler) et relancez.</p>' : ''}
<p class="ec-muted">Les messages gardent la mise en forme et la signature ; le logo n’est pas joint.</p>${flowGuide()}`;
  const res = await ask({wide: true, title: `Envoyer ${n} ${reminder ? 'rappel' : 'confirmation'}${plural} avec Power Automate`, body,
    actions: [{label: 'Fermer', value: false}, {label: `Marquer comme envoyé${plural}`, value: true, kind: 'primary'}],
    onOpen: f => {
      f.querySelector('[data-batch-copy]').addEventListener('click', async ev => {
        const btn = ev.currentTarget;
        try { await navigator.clipboard.writeText(text); btn.innerHTML = `${icon('check')}Copié`; notice(`${n} message${plural} copié${plural} : collez dans Power Automate.`); }
        catch { const t = document.createElement('textarea'); t.className = 'ec-textarea'; t.rows = 4; t.readOnly = true; t.value = text; btn.replaceWith(t); t.focus(); t.select(); }
      });
      for (const c of f.querySelectorAll('[data-copy-text]')) c.addEventListener('click', async () => { try { await navigator.clipboard.writeText(c.dataset.copyText); notice('Expression copiée.'); } catch {} });
    }});
  if (!res) return;
  mutation(s => { for (const id of ids) { const e = entryById(id); if (e) M.setSent(s, e, true); } }, `${n} message${plural} marqué${plural} comme envoyé${plural}.`);
}
// Modification pour un élève : directement dans l’aperçu, avec la même barre de mise en forme que les modèles.
const editingIds = new Set();
let sendFilter = null; // 'email' | 'reminder' | 'eb' | null
let copyTrail = null;   // {last, next} after « Copier et suivant »
function overrideHtml(e) {
  const key = M.overrideKey(e.channel, e.student.id, e.appointment.id, e.language), cur = S.messageOverrides[key];
  if (cur) return M.htmlFromDelta(cur.deltaJson, {wrap: false});
  const t = S.templates[e.kind + ':' + e.language] || M.defaultTemplate(e.kind, e.language);
  const values = M.placeholderValues(e.student, e.appointment, S.settings, e.language);
  return M.htmlFromOps(M.decodeOps(t.deltaJson).map(o => typeof o.insert === 'string' ? {...o, insert: M.fillPlaceholders(o.insert, values)} : o), {wrap: false});
}
function editorRow(e, grouped = false) {
  const msg = M.renderMessage(S, {kind: e.kind, student: e.student, appointment: e.appointment, language: e.language});
  const kindLabel = e.channel === 'email' ? 'Confirmation' : e.channel === 'reminder' ? 'Rappel' : 'e-Bichelchen';
  const sig = e.kind === 'eb' ? '' : M.htmlFromOps(M.signatureOps(S, e.language), {wrap: false}).replace(/(<br>)+$/, '');
  const logo = e.kind !== 'eb' && S.settings.useLogo && S.settings.logoDataUrl ? `<br><img src="${esc(S.settings.logoDataUrl)}" alt="" style="max-height:60px;max-width:220px">` : '';
  const d = drafts.get(e.id), lang = M.LANGUAGE_LABELS[e.language] || M.LANGUAGE_SHORT[e.language];
  return `<div class="ec-detail ec-detail-editing" data-preview-of="${esc(e.id)}"><div class="ec-detail-head"><div class="ec-detail-what"><strong>Modifier · ${grouped ? kindLabel : esc(e.student.name)}</strong><span>${grouped ? '' : kindLabel + ' · '}${esc(lang)}${e.channel === 'eb' ? '' : ' · ' + esc(e.contactLabel)} · seulement pour ce message</span></div><button type="button" class="ec-icon-button" data-detail-close title="Refermer">${icon('close')}</button></div>
<label class="ec-subject-edit"><span>Objet</span><input data-ov-subject value="${esc(d ? d.subject : msg.subject)}"></label>
<div class="ec-editor">${toolbar('override')}<div class="ec-rich ec-detail-body" contenteditable="true" data-rich-ov>${d ? d.html : overrideHtml(e)}</div></div>
${sig ? `<details class="ec-sig-fold"><summary>Signature · ajoutée automatiquement</summary><div class="ec-sig-preview"><div>${sig}${logo}</div></div></details>` : ''}
<div class="ec-detail-actions">${msg.overridden ? '<button type="button" class="ec-button ec-quiet" data-reset-override>Revenir au modèle</button>' : ''}<span class="ec-grow"></span><button type="button" class="ec-button" data-edit-cancel>Annuler</button><button type="button" class="ec-button ec-primary" data-edit-save>${icon('check')}Enregistrer</button></div></div>`;
}
function startEdit(e) {
  editingIds.add(e.id); drafts.delete(e.id); dirtyIds.delete(e.id); expanded.add(e.id); renderSend();
  const el = detailOf(e.id)?.querySelector('[data-rich-ov]'); if (!el) return;
  el.focus({preventScroll: true}); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
function saveEdit(e) {
  const host = detailOf(e.id), el = host?.querySelector('[data-rich-ov]'), subject = host?.querySelector('[data-ov-subject]')?.value ?? '';
  if (!el) return;
  const key = M.overrideKey(e.channel, e.student.id, e.appointment.id, e.language);
  const delta = JSON.stringify(opsFromEditor(el));
  editingIds.delete(e.id); drafts.delete(e.id); dirtyIds.delete(e.id);
  mutation(s => { s.messageOverrides[key] = {subject, deltaJson: delta, at: M.appointmentStamp(e.appointment)}; }, `Message modifié pour ${e.student.name}.`) || renderSend();
}
const sendMouseDown = e => { if (e.target.closest('.ec-toolbar') && !e.target.closest('select')) e.preventDefault(); };
panes.send.addEventListener('mousedown', sendMouseDown);
async function sendToolbar(b) { const target = b.closest('.ec-detail')?.querySelector('[data-rich-ov]'); if (target) await runToolbar(b, target); }
panes.send.addEventListener('change', e => { const c = e.target.closest('.ec-detail .ec-toolbar [data-font], .ec-detail .ec-toolbar [data-size]'); if (c) sendToolbar(c); });
panes.send.addEventListener('input', e => { const d = e.target.closest('.ec-detail-editing'); if (d && e.target.closest('[data-rich-ov],[data-ov-subject]')) dirtyIds.add(d.dataset.previewOf); });
// Keyboard: arrows move between message states like in a spreadsheet; Enter opens or closes.
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
  const a = document.activeElement;
  if (!a?.matches?.('.ec-status[data-preview]') || !panes.send.contains(a)) return;
  const next = neighbourCell(a, e.key); if (!next) return;
  e.preventDefault(); next.focus();
});
// ---------- Filter: the progress strip doubles as a column filter ----------
function setFilter(c) { sendFilter = c; if (c !== 'eb') copyTrail = null; stableRender(null); }
panes.send.addEventListener('click', e => {
  const st = e.target.closest('.ec-stat[data-filter]'); if (!st || e.target.closest('button,input,label')) return;
  setFilter(sendFilter === st.dataset.filter ? null : st.dataset.filter);
});
panes.send.addEventListener('keydown', e => { const st = e.target.closest?.('.ec-stat[data-filter]'); if (st && (e.key === 'Enter' || e.key === ' ') && e.target === st) { e.preventDefault(); setFilter(sendFilter === st.dataset.filter ? null : st.dataset.filter); } });
// ---------- e-Bichelchen: copy, mark, then the next child ----------
async function copyNext(entry) {
  if (!(await copyMessage(entry))) return;
  const all = M.sendEntries(S, 'eb', new Date()), order = new Map(S.students.map((st, i) => [st.id, i]));
  all.sort((a, b) => order.get(a.student.id) - order.get(b.student.id));
  const at = all.findIndex(x => x.id === entry.id);
  const next = [...all.slice(at + 1), ...all.slice(0, at)].find(x => x.id !== entry.id && !M.isSent(S, x));
  expanded.delete(entry.id); editingIds.delete(entry.id);
  if (next) expanded.add(next.id);
  copyTrail = {last: entry.student.name, next: next?.student.name || ''};
  const sent = M.isSent(S, entry);
  if (!sent) mutation(s => { const fresh = entryById(entry.id); if (fresh) M.setSent(s, fresh, true); }, next ? `Copié pour ${entry.student.name}. Suivant : ${next.student.name}.` : 'Tous les textes e-Bichelchen ont été copiés.');
  else { renderSend(); notice(next ? `Suivant : ${next.student.name}.` : 'Tous les textes e-Bichelchen ont été copiés.'); }
  const d = next && detailOf(next.id);
  if (d) { const b = stageBox(d); revealBox(b.x, b.y, b.w, Math.min(b.h, 360)); }
}
// ---------- Jumps across the surface, and the way back ----------
function stageBox(el) {
  const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect(), z = view.zoom;
  return {x: (r.left - s.left) / z, y: (r.top - s.top) / z, w: r.width / z, h: r.height / z};
}
// Minimal pan, same zoom; the bottom safe area keeps the zoom control off the target.
function revealBox(x, y, w, h, {center = false} = {}) {
  const v = vp.getBoundingClientRect(), z = view.zoom, m = 24 / z, mb = 76 / z;
  const vx = (vp.scrollLeft - view.ox) / z, vy = (vp.scrollTop - view.oy) / z, vw = v.width / z, vh = v.height / z;
  const visible = x >= vx + m && x + w <= vx + vw - m && y >= vy + m && y + h <= vy + vh - mb;
  if (visible) return false;
  let nx = vx, ny = vy;
  if (center) { nx = w + 2 * m > vw ? x - m : x + w / 2 - vw / 2; ny = h + m + mb > vh ? y - m : y - vh * .3; }
  else {
    if (w + 2 * m > vw || x - m < vx) nx = x - m; else if (x + w + m > vx + vw) nx = x + w + m - vw;
    if (h + m + mb > vh || y - m < vy) ny = y - m; else if (y + h + mb > vy + vh) ny = y + h + mb - vh;
  }
  camera(z, nx, ny); return true;
}
const trail = [];
const PANE_NAMES = {students: 'Élèves', calendar: 'Calendrier', messages: 'Messages', send: 'Envoi'};
function renderBack() {
  const b = $('[data-back]'), t = trail[trail.length - 1];
  if (!t) { b.hidden = true; return; }
  b.hidden = false; b.innerHTML = `${icon('back')}<span>Retour à ${esc(t.label)}</span>${t.who ? `<em>· ${esc(t.who)}</em>` : ''}`;
}
function flash(el) { el.classList.remove('ec-flash-target'); void el.offsetWidth; el.classList.add('ec-flash-target'); setTimeout(() => el.classList.remove('ec-flash-target'), 1500); }
// Arrive at a target: pan only if needed (zoom kept), light it up, optionally put the cursor in it.
function arrive(el, {focus = null, flashEl = el} = {}) {
  if (!el) return;
  if (view.zoom < .55) { const b = stageBox(el); camera(1, b.x + b.w / 2 - vp.clientWidth / 2, b.y + b.h / 2 - vp.clientHeight / 2); }
  else { const b = stageBox(el); revealBox(b.x, b.y, b.w, b.h, {center: true}); }
  setTimeout(() => { flash(flashEl); if (focus && !TOUCH) { focus.focus({preventScroll: true}); try { if (focus.type === 'text') { const n = focus.value.length; focus.setSelectionRange(n, n); } } catch {} } }, 300);
}
function jump(b) {
  const from = b.closest('[data-pane]')?.dataset.pane, kind = b.dataset.jump, sid = b.dataset.sid;
  const st = sid && S.students.find(x => x.id === sid);
  let sel = `[data-jump="${kind}"]` + (sid ? `[data-sid="${CSS.escape(sid)}"]` : '') + (b.dataset.slot ? `[data-slot="${b.dataset.slot}"]` : '') + (b.dataset.apptId ? `[data-appt-id="${CSS.escape(b.dataset.apptId)}"]` : '');
  const entry = b.closest('[data-preview-of]')?.dataset.previewOf; if (entry) sel = `[data-preview-of="${CSS.escape(entry)}"] ` + sel;
  const r = b.getBoundingClientRect();
  trail.push({label: PANE_NAMES[from] || 'la vue précédente', who: st?.name || (entry ? entryById(entry)?.student.name : '') || '', zoom: view.zoom, x: (vp.scrollLeft - view.ox) / view.zoom, y: (vp.scrollTop - view.oy) / view.zoom, pane: from, sel, top: r.top, left: r.left});
  if (trail.length > 12) trail.shift();
  renderBack();
  if (kind === 'name' || kind === 'email' || kind === 'lang') {
    const row = panes.students.querySelector(`tr[data-student="${CSS.escape(sid)}"]`); if (!row) return;
    const field = kind === 'name' ? null : row.querySelector(`[data-field="${kind === 'email' ? 'email' : 'lang'}${b.dataset.slot || 1}"]`);
    arrive(field || row, {focus: kind === 'email' ? field : null, flashEl: field || row});
  } else if (kind === 'appt') {
    arrive($(`[data-appt="${CSS.escape(b.dataset.apptId)}"]`, panes.calendar));
  } else if (kind === 'template') {
    if (typeof flushRich === 'function') flushRich();
    ui.kind = b.dataset.kind; ui.lang = b.dataset.lang; saveUi(); renderMessages();
    const ed = $('.ec-editor, [data-rich="template"]', panes.messages) || panes.messages;
    arrive(ed);
  }
}
function goBack() {
  const t = trail.pop(); renderBack(); if (!t) return;
  camera(t.zoom, t.x, t.y);
  // The layout may have changed meanwhile: bring the starting point back to where it was on screen.
  setTimeout(() => {
    const el = t.pane && panes[t.pane]?.querySelector(t.sel); if (!el) return;
    const r = el.getBoundingClientRect(), dy = r.top - t.top, dx = r.left - t.left;
    if (Math.abs(dy) > 1 || Math.abs(dx) > 1) vp.scrollBy({left: dx, top: dy});
    flash(el.closest('td') || el);
  }, 320);
}
$('[data-back]').addEventListener('click', goBack);
function neighbourCell(from, key) {
  const all = [...panes.send.querySelectorAll('.ec-status[data-preview]')], r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bestD = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const q = el.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
    const vert = key === 'ArrowUp' || key === 'ArrowDown';
    const same = vert ? Math.abs(x - cx) < Math.max(r.width, q.width) / 2 + 8 : (q.top < r.bottom + 2 && q.bottom > r.top - 2) || Math.abs(y - cy) < 4;
    const ahead = key === 'ArrowUp' ? y < cy - 2 : key === 'ArrowDown' ? y > cy + 2 : key === 'ArrowLeft' ? x < cx - 2 : x > cx + 2;
    if (!same || !ahead) continue;
    const d = vert ? Math.abs(y - cy) : Math.abs(x - cx) + Math.abs(y - cy) * .01;
    if (d < bestD) { bestD = d; best = el; }
  }
  if (!best && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    // e-Bichelchen spans the student’s rows: from there, go back to the nearest line.
    for (const el of all) { if (el === from) continue; const q = el.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2; if ((key === 'ArrowLeft' ? x < cx - 2 : x > cx + 2) && q.top >= r.top - 80 && q.bottom <= r.bottom + 80) { const d = Math.abs(x - cx) + Math.abs(y - cy); if (d < bestD) { bestD = d; best = el; } } }
  }
  return best;
}
panes.send.addEventListener('click', e => sendClick(e));
function sendClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.channel) { ui.channel = b.dataset.channel; saveUi(); renderSend(); return; }
  if (b.hasAttribute('data-demo-login')) { if (DEMO) demoLogin(); else { demoBusy = true; renderSend(); Auth.login('send').catch(err => { demoBusy = false; renderSend(); notice('Connexion impossible : ' + err.message); }); } return; }
  if (b.hasAttribute('data-demo-logout')) { if (DEMO) demoUser = null; else Auth.logout(); renderSend(); return; }
  if (b.hasAttribute('data-batch')) { const c = b.dataset.batch; if (DEMO) demoSend(c); else if (DIRECT) directSend(c); else batchSend(c); return; }
  if (b.hasAttribute('data-close-all')) { closeAllDetails(); return; }
  if (b.hasAttribute('data-filter-off')) { setFilter(null); return; }
  const row = b.closest('[data-entry]') || b.closest('[data-preview-of]');
  const id = row?.dataset.entry || row?.dataset.previewOf; if (!id) return;
  const entry = entryById(id); if (!entry) return;
  if (b.hasAttribute('data-toggle-sent')) { openedIds.delete(entry.id); const v = !M.isSent(S, entry); mutation(s => { const fresh = entryById(id); if (fresh) M.setSent(s, fresh, v); }); return; }
  if (b.hasAttribute('data-preview')) { if (expanded.has(id)) closeDetail(id); else { expanded.add(id); if (!ui.seenPreview) { ui.seenPreview = true; saveUi(); } stableRender(id); } return; }
  if (b.hasAttribute('data-detail-close')) { closeDetail(id); return; }
  if (b.hasAttribute('data-unsaved-stay')) { b.closest('.ec-unsaved-edit').remove(); return; }
  if (b.hasAttribute('data-unsaved-drop')) { closeDetail(id, {force: true}); return; }
  if (b.hasAttribute('data-unsaved-save')) { saveEdit(entry); closeDetail(id, {force: true}); return; }
  if (b.hasAttribute('data-copy')) { copyMessage(entry); return; }
  if (b.hasAttribute('data-copy-next')) { copyNext(entry); return; }
  if (b.hasAttribute('data-confirm-sent')) { openedIds.delete(entry.id); mutation(s => { const fresh = entryById(entry.id); if (fresh) M.setSent(s, fresh, true); }, `${entry.student.name} : envoyé.`); return; }
  if (b.hasAttribute('data-ack-override')) { const key = M.overrideKey(entry.channel, entry.student.id, entry.appointment.id, entry.language); mutation(s => { if (s.messageOverrides[key]) s.messageOverrides[key].at = M.appointmentStamp(entry.appointment); }, 'C’est noté : le texte reste tel quel.'); return; }
  if (b.hasAttribute('data-fail-reason')) { notice(`${entry.recipients.join(', ')} : ${sendErrors.get(entry.id) || 'échec'}`); return; }
  if (b.hasAttribute('data-open-mail')) { openMail(entry); return; }
  if (b.hasAttribute('data-edit-override')) { startEdit(entry); return; }
  if (b.hasAttribute('data-edit-cancel')) { editingIds.delete(id); drafts.delete(id); dirtyIds.delete(id); renderSend(); return; }
  if (b.hasAttribute('data-edit-save')) { saveEdit(entry); return; }
  const bar = b.closest('[data-toolbar]');
  if (bar) { sendToolbar(b); return; }
  if (b.hasAttribute('data-reset-override') && !b.dataset.armed) { b.dataset.armed = '1'; b.dataset.label = b.innerHTML; b.classList.add('ec-armed'); b.textContent = 'Effacer la personnalisation ?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.classList.remove('ec-armed'); b.innerHTML = b.dataset.label; } }, 4000); return; }
  if (b.hasAttribute('data-reset-override')) { editingIds.delete(id); drafts.delete(id); dirtyIds.delete(id); const key = M.overrideKey(entry.channel, entry.student.id, entry.appointment.id, entry.language); mutation(s => { delete s.messageOverrides[key]; }, 'Le modèle s’applique de nouveau.'); }
}
panes.send.addEventListener('change', e => {
  if (e.target.matches('[data-demo-pick]')) { const entry = entryById(e.target.closest('[data-entry]').dataset.entry); if (!entry) return; const sent = M.isSent(S, entry); if (sent) { if (e.target.checked) demoOn.add(entry.id); else demoOn.delete(entry.id); } else if (e.target.checked) demoOff.delete(entry.id); else demoOff.add(entry.id); renderSend(); return; }
  if (e.target.matches('[data-demo-all]')) { for (const entry of M.sendEntries(S, e.target.dataset.demoAll, new Date())) { const sent = M.isSent(S, entry); if (e.target.checked) { demoOff.delete(entry.id); if (sent) demoOn.add(entry.id); } else { demoOn.delete(entry.id); if (!sent) demoOff.add(entry.id); } } renderSend(); return; }
  if (e.target.matches('[data-mail-client]')) mutation(s => { s.settings.mailClient = e.target.value === 'mailto' ? 'mailto' : 'outlook'; }); });

// ---------- Clics communs ----------
root.addEventListener('click', async e => {
  if (Date.now() - suppressClick < 350 && e.target.closest('[data-appt],[data-chip]')) { e.preventDefault(); e.stopPropagation(); return; }
  const b = e.target.closest('button,[data-appt]'); if (!b) return;
  if (!b.closest('details')) closeMenus();
  if (b.dataset.go) { goTo(b.dataset.go); return; }
  if (b.dataset.jump) { jump(b); return; }
  if (b.dataset.removeStudent) { removeStudent(b.dataset.removeStudent); return; }
  if (b.dataset.gotoAppt) { const a = S.appointments.find(x => x.id === b.dataset.gotoAppt); if (a) { b.dataset.jump = 'appt'; b.dataset.apptId = a.id; jump(b); delete b.dataset.jump; } return; }
  if (b.dataset.sort) { b.closest('details').open = false; const by = b.dataset.sort; mutation(s => { s.students = M.sortStudents(s.students, by); }, by === 'last' ? 'Élèves triés par nom de famille.' : 'Élèves triés par prénom.'); return; }
  if (b.dataset.toggleDate) { toggleDate(b.dataset.toggleDate); return; }
  if (b.dataset.removeDate) { toggleDate(b.dataset.removeDate); return; }
  if (b.dataset.month) { const cur = ui.month ? M.parseDate(ui.month + '-01') : (S.selectedDates[0] ? M.parseDate(S.selectedDates[0].slice(0, 7) + '-01') : new Date()); const d = new Date(cur.getFullYear(), cur.getMonth() + +b.dataset.month, 1); ui.month = M.isoDate(d).slice(0, 7); saveUi(); renderCalendar(); return; }
  if (b.dataset.appt) { editAppointment(b.dataset.appt); return; }
  const a = b.dataset.action; if (!a) return;
  switch (a) {
    case 'home': home(true); break;
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'add-student': addStudent(); break;
    case 'csv': closeMenus(); $('[data-csv-file]').click(); break;
    case 'paste-names': closeMenus(); pasteNames(); break;
    case 'reset-template': { const key = ui.kind + ':' + ui.lang; mutation(s => { s.templates[key] = M.defaultTemplate(ui.kind, ui.lang); }, 'Texte d’origine rétabli.'); break; }
    case 'logo': $('[data-logo-file]').click(); break;
    case 'remove-logo': mutation(s => { s.settings.logoDataUrl = ''; s.settings.useLogo = false; }, 'Logo retiré.'); break;
    case 'zoom-in': zoomTo(view.zoom * 1.2); break;
    case 'zoom-out': zoomTo(view.zoom / 1.2); break;
    case 'zoom-reset': zoomTo(1); break;
    case 'fit': fitAll(); break;
    case 'fullscreen': toggleFullscreen(); break;
    case 'new': closeMenus(); newSession(); break;
    case 'open': closeMenus(); openFile(); break;
    case 'save': closeMenus(); saveFile(false); break;
    case 'save-as': closeMenus(); saveFile(true); break;
    case 'export-csv': closeMenus(); exportCsv(); break;
    case 'reset-templates': closeMenus(); resetTemplates(); break;
    case 'about': closeMenus(); about(); break;
  }
});
$('[data-save]').addEventListener('click', () => saveFile(false));
document.addEventListener('pointerdown', e => { if (!e.target.closest('details')) closeMenus(); }, true);
$('[data-logo-file]').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 360 / bmp.width, 140 / bmp.height), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/png');
    mutation(s => { s.settings.logoDataUrl = url; s.settings.useLogo = true; }, 'Logo ajouté.');
  } catch { notice('Cette image ne peut pas être lue.'); }
});

// ---------- Fichiers ----------
const FILE_TYPES = [{description: 'EntretienConnect', accept: {'application/json': ['.json']}}];
function fileName() { const t = S.settings.trimester; return `EntretienConnect ${t === '1' ? '1er' : t + 'e'} trimestre ${M.isoDate(new Date())}.json`; }
async function saveFile(as) {
  const text = JSON.stringify(M.writeSnapshot(S), null, 1);
  try {
    if (globalThis.showSaveFilePicker && window.top === window) {
      if (as || !fileHandle) fileHandle = await showSaveFilePicker({suggestedName: fileName(), types: FILE_TYPES});
      const w = await fileHandle.createWritable(); await w.write(text); await w.close();
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type: 'application/json'})); a.download = fileName(); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    savedSig = sig(); syncSave(); notice('Fichier enregistré.');
  } catch (err) { if (err?.name !== 'AbortError') notice('Le fichier n’a pas pu être enregistré.'); }
}
async function openFile() {
  if (globalThis.showOpenFilePicker && window.top === window) {
    try { const [h] = await showOpenFilePicker({types: FILE_TYPES}); const f = await h.getFile(); await loadFileText(await f.text(), h); } catch (err) { if (err?.name !== 'AbortError') notice('Le fichier ne peut pas être ouvert.'); }
  } else $('[data-open-file]').click();
}
$('[data-open-file]').addEventListener('change', async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) loadFileText(await f.text(), null); });
async function loadFileText(text, handle) {
  let snap = null; try { snap = M.readSnapshot(JSON.parse(text)); } catch {}
  if (!snap) { notice('Ce fichier n’est pas un fichier EntretienConnect.'); return; }
  if (hasData() && savedSig !== sig()) {
    const go = await ask({title: 'Ouvrir ce fichier ?', body: '<p>La session actuelle n’est pas enregistrée dans un fichier. Elle sera remplacée (vous pouvez annuler avec ⌘Z).</p>', actions: [{label: 'Annuler', value: false}, {label: 'Ouvrir', value: true, kind: 'primary'}]});
    if (!go) return;
  }
  undoStack.push(JSON.stringify(S)); redoStack = [];
  S = snap; fileHandle = handle; savedSig = sig(); expanded.clear(); ui.month = null;
  persist(); render(); home(false);
  notice(`Fichier ouvert : ${S.students.length} élève${S.students.length === 1 ? '' : 's'}, ${S.appointments.length} rendez-vous.`);
}
async function newSession() {
  if (!hasData()) { notice('La session est déjà vide.'); return; }
  const choice = await ask({title: 'Nouvelle session', body: '<p>Les élèves, les jours, les rendez-vous et les états d’envoi seront effacés. Les modèles, la signature et les réglages restent.</p>', actions: [{label: 'Annuler', value: null}, ...(savedSig !== sig() ? [{label: 'Enregistrer d’abord', value: 'save'}] : []), {label: 'Effacer', value: 'clear', kind: 'danger'}]});
  if (choice === 'save') { await saveFile(false); if (savedSig !== sig()) return; }
  if (choice !== 'save' && choice !== 'clear') return;
  mutation(s => { s.students = []; s.appointments = []; s.selectedDates = []; s.messageOverrides = {}; s.sentMessageIds = []; }, 'Nouvelle session : prête.');
  fileHandle = null; savedSig = null; expanded.clear(); ui.month = null; render(); home(false);
}
function exportCsv() {
  if (!S.appointments.length) { notice('Aucun rendez-vous à exporter.'); return; }
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Élève', 'Date', 'Heure', 'Durée (min)', 'Contact 1', 'Langue 1', 'Contact 2', 'Langue 2'].map(q).join(';')];
  for (const a of [...S.appointments].sort((x, y) => x.date.localeCompare(y.date) || x.startMinutes - y.startMinutes)) { const s = S.students.find(v => v.id === a.studentId); if (s) lines.push([s.name, a.date, M.formatTime(a.startMinutes), a.durationMinutes, s.email1, M.LANGUAGE_SHORT[s.lang1], s.email2, M.LANGUAGE_SHORT[s.lang2]].map(q).join(';')); }
  const blob = new Blob(['﻿' + lines.join('\r\n')], {type: 'text/csv'}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'Rendez-vous.csv'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function resetTemplates() {
  const ok = await ask({title: 'Rétablir tous les modèles ?', body: '<p>Les douze textes (confirmation, rappel, e-Bichelchen · quatre langues) reprennent leur version d’origine. La signature reste.</p>', actions: [{label: 'Annuler', value: false}, {label: 'Rétablir', value: true, kind: 'danger'}]});
  if (ok) mutation(s => { s.templates = M.defaultTemplates(); }, 'Modèles d’origine rétablis.');
}
function about() {
  ask({title: 'EntretienConnect', body: `<p>Version web ${APP_VERSION} · planifier les entretiens individuels avec les parents et préparer les messages.</p><p>Les données restent sur cet appareil : la session est gardée dans ce navigateur, et « Enregistrer » crée un fichier. Les fichiers de la version installée (Flutter) s’ouvrent aussi ici.</p><p class="ec-muted">Les messages partent depuis Outlook ou votre application de messagerie. La connexion directe à Microsoft et à e-Bichelchen n’est pas possible dans un navigateur.</p>`});
}

// ---------- Caméra (zoom et déplacement) ----------
function applyZoom() {
  const z = view.zoom, v = vp.getBoundingClientRect();
  // Assez de marge autour du contenu pour pouvoir centrer n’importe quelle carte, même en vue d’ensemble.
  view.ox = Math.round(v.width * .5); view.oy = Math.round(v.height * .5);
  stage.style.transform = `translate(${view.ox}px,${view.oy}px) scale(${z})`;
  // Vue lointaine : titres lisibles, détails estompés (zoom sémantique).
  const wasFar = stage.classList.contains('ec-far');
  stage.style.setProperty('--inv', (1 / z).toFixed(3)); stage.classList.toggle('ec-far', z < .55);
  if (z < .55 && (!wasFar || !stage.querySelector('.ec-far-summary'))) renderFar();
  world.style.width = Math.ceil(stage.offsetWidth * z + 2 * view.ox) + 'px';
  world.style.height = Math.ceil(stage.offsetHeight * z + 2 * view.oy) + 'px';
  $('[data-zoom-label]').textContent = Math.round(z * 100) + ' %';
}
function zoomTo(value, anchor) {
  const r = vp.getBoundingClientRect(), a = anchor || {x: r.width / 2, y: r.height / 2};
  const at = {x: (vp.scrollLeft + a.x - view.ox) / view.zoom, y: (vp.scrollTop + a.y - view.oy) / view.zoom};
  view.zoom = Math.max(.2, Math.min(2, value)); applyZoom();
  vp.scrollLeft = Math.max(0, at.x * view.zoom + view.ox - a.x); vp.scrollTop = Math.max(0, at.y * view.zoom + view.oy - a.y);
}
function paneRect(name) { const p = panes[name]; return {x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight}; }
function scrollToStage(x, y, smooth) { vp.scrollTo({left: Math.max(0, x * view.zoom + view.ox), top: Math.max(0, y * view.zoom + view.oy), behavior: smooth ? 'smooth' : 'auto'}); }
function goTo(name) {
  closeMenus();
  const r = paneRect(name), v = vp.getBoundingClientRect(), m = 24;
  const z = Math.max(.5, Math.min(1, (v.width - 2 * m) / r.w));
  const x = r.x - Math.max(m / z, (v.width / z - r.w) / 2), y = r.y - m / z;
  camera(z, x, y);
  $$('.ec-nav [data-go]').forEach(b => b.classList.toggle('ec-current', b.dataset.go === name));
}
// Caméra : zoom et position animés ensemble (280 ms, départ rapide, arrivée douce).
let camAnim = 0;
function camera(z, x, y, ms = 280) {
  cancelAnimationFrame(camAnim);
  const z0 = view.zoom, x0 = (vp.scrollLeft - view.ox) / z0, y0 = (vp.scrollTop - view.oy) / z0;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 0;
  const t0 = performance.now();
  const step = now => {
    const t = ms ? Math.min(1, (now - t0) / ms) : 1, k = 1 - Math.pow(1 - t, 4);
    view.zoom = z0 + (z - z0) * k; applyZoom();
    vp.scrollLeft = (x0 + (x - x0) * k) * view.zoom + view.ox; vp.scrollTop = (y0 + (y - y0) * k) * view.zoom + view.oy;
    if (t < 1) camAnim = requestAnimationFrame(step);
  };
  camAnim = requestAnimationFrame(step);
}
function fitAll(smooth = true) {
  const v = vp.getBoundingClientRect();
  const measure = () => { const b = ['students', 'calendar', 'messages', 'send'].map(paneRect); return {x0: Math.min(...b.map(r => r.x)), y0: Math.min(...b.map(r => r.y)), x1: Math.max(...b.map(r => r.x + r.w)), y1: Math.max(...b.map(r => r.y + r.h))}; };
  // Deux passes : en vue lointaine les titres grandissent, ce qui change la hauteur des cartes.
  let m = measure(), z = 1;
  for (let i = 0; i < 3; i++) {
    z = Math.max(.2, Math.min(1, (v.width - 64) / (m.x1 - m.x0), (v.height - 64) / (m.y1 - m.y0)));
    const far = stage.classList.contains('ec-far'), farNext = z < .55;
    stage.style.setProperty('--inv', (1 / z).toFixed(3)); stage.classList.toggle('ec-far', farNext);
    const n = measure(); if (far === farNext && n.y1 === m.y1) break; m = n;
  }
  $$('.ec-nav [data-go]').forEach(b => b.classList.remove('ec-current'));
  camera(z, m.x0 - ((v.width / z) - (m.x1 - m.x0)) / 2, m.y0 - ((v.height / z) - (m.y1 - m.y0)) / 2, smooth ? 280 : 0);
}
// Vue de départ : la première étape utile, à une taille lisible.
function home(smooth) {
  const step = !S.students.length ? 'students' : !S.appointments.length ? 'calendar' : 'students';
  const r = paneRect(step), v = vp.getBoundingClientRect(), m = 24;
  const z = Math.max(.5, Math.min(1, (v.width - 2 * m) / r.w));
  camera(z, r.x - Math.max(m / z, (v.width / z - r.w) / 2), r.y - m / z, smooth ? 280 : 0);
  $$('.ec-nav [data-go]').forEach(b => b.classList.toggle('ec-current', b.dataset.go === step));
}
function focusAppointment(id) {
  const el = $(`[data-appt="${CSS.escape(id)}"]`, panes.calendar); if (!el) return goTo('calendar');
  const v = vp.getBoundingClientRect(), r = el.getBoundingClientRect();
  vp.scrollBy({left: r.left - v.left - v.width / 2 + r.width / 2, top: r.top - v.top - v.height / 2 + r.height / 2, behavior: 'smooth'});
  el.classList.add('ec-flash'); setTimeout(() => el.classList.remove('ec-flash'), 1400);
}
// Déplacer la surface : glisser le fond à la souris ; molette + ⌘/Ctrl (ou pincer) pour zoomer.
let pan = null;
vp.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  if (e.target.closest('input,select,textarea,button,a,label,summary,[contenteditable],[data-appt],[data-chip],.ec-menu-panel,.ec-preview-body')) return;
  cancelAnimationFrame(camAnim);
  pan = {x: e.clientX, y: e.clientY, l: vp.scrollLeft, t: vp.scrollTop, id: e.pointerId, moved: false};
});
document.addEventListener('pointermove', e => {
  if (!pan || e.pointerId !== pan.id) return;
  const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
  if (!pan.moved && Math.hypot(dx, dy) < 4) return;
  if (!pan.moved) { pan.moved = true; root.classList.add('ec-panning'); getSelection()?.removeAllRanges(); }
  vp.scrollLeft = pan.l - dx; vp.scrollTop = pan.t - dy;
});
document.addEventListener('pointerup', e => { if (pan && e.pointerId === pan.id) { if (pan.moved) suppressClick = Date.now(); pan = null; root.classList.remove('ec-panning'); } });
vp.addEventListener('wheel', e => {
  cancelAnimationFrame(camAnim);
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const r = vp.getBoundingClientRect();
  zoomTo(view.zoom * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0025)), {x: e.clientX - r.left, y: e.clientY - r.top});
}, {passive: false});
let gestureZoom = 1;
vp.addEventListener('gesturestart', e => { e.preventDefault(); gestureZoom = view.zoom; });
vp.addEventListener('gesturechange', e => { e.preventDefault(); const r = vp.getBoundingClientRect(); zoomTo(gestureZoom * e.scale, {x: e.clientX - r.left, y: e.clientY - r.top}); });
let pinch = null;
vp.addEventListener('touchstart', e => { if (e.touches.length === 2 && !drag) { const [a, b] = e.touches; pinch = {d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: view.zoom}; } }, {passive: true});
vp.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const [a, b] = e.touches, r = vp.getBoundingClientRect();
  zoomTo(pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, {x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top});
}, {passive: false});
vp.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
new ResizeObserver(() => applyZoom()).observe(stage);
let navFrame = 0;
vp.addEventListener('scroll', () => {
  if (navFrame) return;
  navFrame = requestAnimationFrame(() => {
    navFrame = 0;
    const v = vp.getBoundingClientRect(), cx = v.left + v.width / 2, cy = v.top + v.height / 3;
    let best = null, bestD = Infinity;
    for (const [name, el] of Object.entries(panes)) { const r = el.getBoundingClientRect(); const dx = Math.max(r.left - cx, 0, cx - r.right), dy = Math.max(r.top - cy, 0, cy - r.bottom); const dist = Math.hypot(dx, dy); if (dist < bestD) { bestD = dist; best = name; } }
    const far = view.zoom < .55;
    $$('.ec-nav [data-go]').forEach(b => b.classList.toggle('ec-current', !far && b.dataset.go === best));
  });
}, {passive: true});

// ---------- Plein écran et clavier ----------
const fsBtn = $('[data-action="fullscreen"]');
fsBtn.hidden = !(document.fullscreenEnabled || document.webkitFullscreenEnabled) || window.top !== window;
function toggleFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
}
document.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey, typing = e.target.closest?.('input,textarea,select,[contenteditable]');
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); flushRich(); saveFile(e.shiftKey); return; }
  if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); openFile(); return; }
  if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
  if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomTo(view.zoom * 1.2); return; }
  if (mod && e.key === '-') { e.preventDefault(); zoomTo(view.zoom / 1.2); return; }
  if (mod && e.key === '0') { e.preventDefault(); fitAll(); return; }
  if (e.key === 'Escape' && drag) { endDrag(false); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-appt]')) { e.preventDefault(); editAppointment(e.target.dataset.appt); }
});
window.addEventListener('beforeunload', e => { if (directSending) { e.preventDefault(); e.returnValue = ''; return; } if (!storageOk && hasData() && savedSig !== sig()) { e.preventDefault(); e.returnValue = ''; } });
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.hostname.endsWith('github.io')) navigator.serviceWorker.register('sw.js?v=' + APP_VERSION).catch(() => {});

// ---------- Démarrage ----------
root.dataset.appVersion = APP_VERSION;
render();
requestAnimationFrame(() => { applyZoom(); home(false); });
if (DEMO) setTimeout(demoWelcome, 350);
else if (DIRECT) Auth.handleRedirect().then(r => {
  if (!r) return;
  if (r.ok) { renderSend(); goTo('send'); notice(`Connecté avec Microsoft : ${r.account?.mail || r.account?.name || ''}`); }
  else { if (r.back) goTo('send'); notice('Connexion Microsoft : ' + r.error); }
});
globalThis.__ec = {get S() { return S; }, M, render, view, goTo, home};
