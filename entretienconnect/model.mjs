// EntretienConnect (web) · modèle et logique sans interface.
// Le format des données est celui de la version Flutter (schemaVersion 5) : un fichier
// enregistré par l’une s’ouvre dans l’autre. Les textes restent en « delta » (Quill).

export const SCHEMA_VERSION = 5;
export const LANGUAGES = ['fr', 'de', 'en', 'lb'];
export const LANGUAGE_LABELS = {fr: 'Français', de: 'Deutsch', en: 'English', lb: 'Lëtzebuergesch'};
export const LANGUAGE_SHORT = {fr: 'FR', de: 'DE', en: 'EN', lb: 'LU'};
export const KINDS = ['confirmation', 'reminder', 'eb'];
export const KIND_LABELS = {confirmation: 'Confirmation', reminder: 'Rappel', eb: 'e-Bichelchen'};
export const CLOSINGS = {fr: 'Bien cordialement,', de: 'Mit freundlichen Grüßen,', en: 'Kind regards,', lb: 'Mat beschte Gréiss,'};
export const CLOSING_PLACEHOLDER = '[FORMULE]';
export const SLOT = 5; // minutes

export const PLACEHOLDERS = [
  ['[ENFANT]', 'Prénom de l’enfant'],
  ['[ENFANT_COMPLET]', 'Nom complet'],
  ['[DE_ENFANT]', '« de Léa » / « d’Emma »'],
  ['[DATE]', 'Date du rendez-vous'],
  ['[TIME]', 'Heure'],
  ['[DUREE]', 'Durée en minutes'],
  ['[TRIMESTRE]', 'Trimestre'],
  ['[RAPPEL_DELAI]', '« demain », « dans deux jours »…'],
];

export function normalizeLanguage(value) {
  const raw = String(value ?? 'fr').trim().toLowerCase();
  if (raw.startsWith('de')) return 'de';
  if (raw.startsWith('en')) return 'en';
  if (raw.startsWith('lb') || raw.startsWith('lu')) return 'lb';
  return 'fr';
}
export function parseTime(value, fallback = 14 * 60) {
  const m = /^(\d{1,2})[:h.](\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return fallback;
  return Math.min(23, +m[1]) * 60 + Math.min(59, +m[2]);
}
export function formatTime(minutes) {
  const safe = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return String(Math.floor(safe / 60)).padStart(2, '0') + ':' + String(safe % 60).padStart(2, '0');
}
let seq = 0;
export function newId(prefix) { seq = (seq + 1) & 0x7fffffff; return `${prefix}_${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}_${seq}`; }
const asInt = v => { const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10); return Number.isFinite(n) ? Math.trunc(n) : null; };
const str = v => (v ?? '').toString();

// ---------- Textes (delta) ----------
export function plainDelta(text) { return JSON.stringify([{insert: text.endsWith('\n') ? text : text + '\n'}]); }
export function normalizeDelta(value) {
  if (typeof value === 'string') {
    const t = value.trim();
    if (t.startsWith('[') || t.startsWith('{')) {
      try { const d = JSON.parse(t); if (Array.isArray(d)) return JSON.stringify(d); if (d && Array.isArray(d.ops)) return JSON.stringify(d.ops); } catch {}
    }
    return plainDelta(value);
  }
  if (Array.isArray(value)) return JSON.stringify(value);
  if (value && Array.isArray(value.ops)) return JSON.stringify(value.ops);
  return JSON.stringify([{insert: '\n'}]);
}
export function decodeOps(deltaJson) {
  try { const d = JSON.parse(deltaJson); if (Array.isArray(d)) return d.filter(o => o && typeof o === 'object'); } catch {}
  return [{insert: '\n'}];
}
export function plainFromOps(ops) { return ops.map(o => typeof o.insert === 'string' ? o.insert : '').join(''); }
export function plainFromDelta(deltaJson) { return plainFromOps(decodeOps(deltaJson)).replace(/\s+$/, ''); }
export function escapeHtml(v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i;
const SAFE_FONT = /^[\w\s,'"-]+$/;
// Delta → HTML (comme la version Flutter), avec des styles prudents.
// Les attributs de bloc (listes, retrait, alignement) sont portés par le « \n » qui termine la ligne, comme dans Quill.
function inlineHtml(text, a) {
  let t = escapeHtml(text);
  if (!t) return '';
  if (a.bold === true) t = `<strong>${t}</strong>`;
  if (a.italic === true) t = `<em>${t}</em>`;
  if (a.underline === true) t = `<u>${t}</u>`;
  if (a.strike === true) t = `<s>${t}</s>`;
  const style = [];
  if (a.color && SAFE_COLOR.test(a.color)) style.push(`color:${a.color}`);
  if (a.background && SAFE_COLOR.test(a.background)) style.push(`background-color:${a.background}`);
  if (a.font && SAFE_FONT.test(a.font)) style.push(`font-family:${a.font}`);
  if (a.size != null) { const sz = String(a.size); if (/^[0-9.]+$/.test(sz)) style.push(`font-size:${sz}px`); else if (/^(small|large|huge)$/.test(sz)) style.push(`font-size:${({small: '.85em', large: '1.25em', huge: '1.6em'})[sz]}`); }
  if (style.length) t = `<span style="${style.join(';')}">${t}</span>`;
  const link = String(a.link ?? '').trim();
  if (link && /^(https?:|mailto:|tel:)/i.test(link)) t = `<a href="${escapeHtml(link)}">${t}</a>`;
  return t;
}
export function linesFromOps(ops) {
  const lines = []; let cur = [];
  for (const op of ops) {
    if (typeof op.insert !== 'string') continue;
    const a = op.attributes && typeof op.attributes === 'object' ? op.attributes : {};
    const pieces = op.insert.split('\n');
    pieces.forEach((piece, i) => {
      if (piece) cur.push({text: piece, attrs: a});
      if (i < pieces.length - 1) { lines.push({segments: cur, block: a}); cur = []; }
    });
  }
  if (cur.length) lines.push({segments: cur, block: {}});
  return lines;
}
const ALIGNS = new Set(['center', 'right', 'justify']);
export function htmlFromOps(ops, {wrap = true, blocks = false} = {}) {
  let out = '', list = null;
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const line of linesFromOps(ops)) {
    const content = line.segments.map(sg => inlineHtml(sg.text, sg.attrs)).join('');
    const b = line.block, indent = Math.max(0, Math.min(8, parseInt(b.indent, 10) || 0)), align = ALIGNS.has(b.align) ? b.align : '';
    const st = [align && `text-align:${align}`, indent && `margin-left:${indent * 2}em`].filter(Boolean).join(';');
    if (b.list === 'bullet' || b.list === 'ordered') {
      const tag = b.list === 'ordered' ? 'ol' : 'ul';
      if (list !== tag) { close(); out += `<${tag} style="margin:0;padding-left:1.6em">`; list = tag; }
      out += `<li${st ? ` style="${st}"` : ''}>${content || '<br>'}</li>`;
      continue;
    }
    close();
    // blocks : une ligne = un bloc (éditeur), pour pouvoir régler l’espace entre les paragraphes
    out += st ? `<div style="${st}">${content || '<br>'}</div>` : blocks ? `<div>${content || '<br>'}</div>` : content + '<br>';
  }
  close();
  return wrap ? `<div style="font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11pt;line-height:1.45;color:#1d1d1f">${out}</div>` : out;
}
// Texte brut avec puces et numéros (Outlook par lien, e-Bichelchen).
export function plainTextFromOps(ops) {
  let n = 0, prev = null;
  return linesFromOps(ops).map(line => {
    const text = line.segments.map(sg => sg.text).join(''), b = line.block, pad = '   '.repeat(Math.max(0, parseInt(b.indent, 10) || 0));
    if (b.list === 'ordered') { n = prev === 'ordered' ? n + 1 : 1; prev = 'ordered'; return `${pad}${n}. ${text}`; }
    prev = b.list === 'bullet' ? 'bullet' : null;
    return b.list === 'bullet' ? `${pad}• ${text}` : pad + text;
  }).join('\n') + '\n';
}
export function htmlFromDelta(deltaJson, opts) { return htmlFromOps(decodeOps(deltaJson), opts); }

// ---------- Modèles par défaut (repris de la version Flutter) ----------
const DEFAULTS = [
  ['confirmation', 'fr', 'Confirmation de rendez-vous – bilan intermédiaire [DE_ENFANT]', 'Chers parents,\n\nJe vous confirme notre entretien individuel concernant le bilan intermédiaire du [TRIMESTRE] de votre enfant [ENFANT], prévu le [DATE] à [TIME].\n\nL’entretien durera environ [DUREE] minutes et se déroulera dans ma salle de classe.\n\nJe vous remercie d’avance pour votre présence.'],
  ['reminder', 'fr', 'Rappel de rendez-vous – bilan intermédiaire [DE_ENFANT]', 'Chers parents,\n\nJe me permets de vous rappeler notre entretien individuel prévu [RAPPEL_DELAI], le [DATE], à [TIME], concernant le bilan intermédiaire de votre enfant [ENFANT].\n\nL’entretien durera environ [DUREE] minutes et se déroulera dans ma salle de classe.\n\nJe vous remercie d’avance pour votre présence.'],
  ['eb', 'fr', 'Entretien parents – [ENFANT]', 'Entretien individuel avec les parents [DE_ENFANT] à [TIME], dans la salle de classe.\nDurée prévue : environ [DUREE] minutes.'],
  ['confirmation', 'de', 'Bestätigung des Elterngesprächs – Zwischenbilanz [ENFANT]', 'Liebe Eltern,\n\nHiermit bestätige ich unser individuelles Elterngespräch zur Zwischenbilanz im [TRIMESTRE] für Ihr Kind [ENFANT], am [DATE] um [TIME].\n\nDas Gespräch dauert etwa [DUREE] Minuten und findet in meinem Klassensaal statt.\n\nVielen Dank im Voraus für Ihr Kommen.'],
  ['reminder', 'de', 'Erinnerung an das Elterngespräch – Zwischenbilanz [ENFANT]', 'Liebe Eltern,\n\nIch möchte Sie an unser individuelles Elterngespräch [RAPPEL_DELAI], am [DATE] um [TIME], zur Zwischenbilanz Ihres Kindes [ENFANT] erinnern.\n\nDas Gespräch dauert etwa [DUREE] Minuten und findet in meinem Klassensaal statt.\n\nVielen Dank im Voraus für Ihr Kommen.'],
  ['eb', 'de', 'Elterngespräch – [ENFANT]', 'Individuelles Elterngespräch zur Zwischenbilanz von [ENFANT] um [TIME] im Klassensaal.\nVorgesehene Dauer: etwa [DUREE] Minuten.'],
  ['confirmation', 'en', 'Parent-teacher meeting confirmation – interim report for [ENFANT]', 'Dear parents,\n\nI confirm our individual parent-teacher meeting regarding the interim report for the [TRIMESTRE] for your child [ENFANT], scheduled for [DATE] at [TIME].\n\nThe meeting will last about [DUREE] minutes and will take place in my classroom.\n\nThank you in advance for attending.'],
  ['reminder', 'en', 'Parent-teacher meeting reminder – interim report for [ENFANT]', 'Dear parents,\n\nI would like to remind you of our individual parent-teacher meeting scheduled for [RAPPEL_DELAI], on [DATE] at [TIME], regarding the interim report for your child [ENFANT].\n\nThe meeting will last about [DUREE] minutes and will take place in my classroom.\n\nThank you in advance for attending.'],
  ['eb', 'en', 'Parent-teacher meeting – [ENFANT]', 'Individual parent-teacher meeting regarding the interim report for [ENFANT] at [TIME] in the classroom.\nExpected duration: about [DUREE] minutes.'],
  ['confirmation', 'lb', 'Confirmatioun vum Elteregespréich – Zwëschebilan fir [ENFANT]', 'Léif Elteren,\n\nEch confirméieren Iech eist individuellt Elteregespréich am Kader vun der Zwëschebilan vum [TRIMESTRE] fir Äert Kand [ENFANT], den [DATE] um [TIME].\n\nD’Gespréich dauert ongeféier [DUREE] Minutten a fënnt a mengem Klassesall statt.\n\nEch soen Iech am Viraus Merci fir Äert Kommen.'],
  ['reminder', 'lb', 'Erënnerung un d’Elteregespréich – Zwëschebilan fir [ENFANT]', 'Léif Elteren,\n\nEch erënneren Iech gär un eist individuellt Elteregespréich [RAPPEL_DELAI], den [DATE] um [TIME], am Kader vun der Zwëschebilan fir Äert Kand [ENFANT].\n\nD’Gespréich dauert ongeféier [DUREE] Minutten a fënnt a mengem Klassesall statt.\n\nEch soen Iech am Viraus Merci fir Äert Kommen.'],
  ['eb', 'lb', 'Elteregespréich – [ENFANT]', 'Individuellt Elteregespréich am Kader vun der Zwëschebilan fir [ENFANT] um [TIME] am Klassesall.\nGeplangten Dauer: ongeféier [DUREE] Minutten.'],
];
export function defaultTemplate(kind, language) {
  const d = DEFAULTS.find(x => x[0] === kind && x[1] === language) || DEFAULTS.find(x => x[0] === kind && x[1] === 'fr');
  return {kind, language, subject: d[2], deltaJson: JSON.stringify([{insert: d[3] + (kind === 'eb' ? '\n' : '\n\n\n')}])};
}
export function defaultTemplates() { const out = {}; for (const k of KINDS) for (const l of LANGUAGES) out[k + ':' + l] = defaultTemplate(k, l); return out; }
// Signature neutre : chacun y met son nom (la version Flutter contenait celle de son auteur).
export const DEFAULT_SIGNATURE_TEXT = `${CLOSING_PLACEHOLDER}\nPrénom Nom\nInstituteur·rice · École fondamentale\nadresse.email@education.lu`;
export function defaultSignatureDelta() {
  return JSON.stringify([
    {insert: `${CLOSING_PLACEHOLDER}\nPrénom Nom\n`},
    {insert: 'Instituteur·rice · École fondamentale', attributes: {italic: true, color: '#1f4e79'}},
    {insert: '\n'},
    {insert: 'adresse.email@education.lu', attributes: {color: '#1f4e79'}},
    {insert: '\n'},
  ]);
}

// ---------- Données ----------
export function emptySettings() {
  return {defaultLanguage: 'fr', trimester: '1', startMinutes: 14 * 60, endMinutes: 18 * 60, defaultDuration: 20, gapMinutes: 5, reminderDays: 1, reminderTime: '15:00', signatureDeltaJson: defaultSignatureDelta(), useLogo: false, logoDataUrl: '', allowWeekends: false, mailClient: 'outlook', ebGroupName: ''};
}
export function emptySnapshot() {
  return {schemaVersion: SCHEMA_VERSION, students: [], appointments: [], selectedDates: [], templates: defaultTemplates(), messageOverrides: {}, sentMessageIds: [], settings: emptySettings()};
}
function readStudent(j) {
  return {id: str(j.id) || newId('student'), name: str(j.name ?? j.fullName), email1: str(j.email1 ?? j.email), email2: str(j.email2), lang1: normalizeLanguage(j.lang1 ?? j.language ?? 'fr'), lang2: normalizeLanguage(j.lang2 ?? j.language2 ?? 'fr'), ...(asInt(j.ebId ?? j.ebichelchenId) != null ? {ebId: asInt(j.ebId ?? j.ebichelchenId)} : {})};
}
function readAppointment(j) {
  return {id: str(j.id) || newId('appointment'), date: str(j.date), startMinutes: asInt(j.startMinutes) ?? parseTime(j.time ?? '14:00'), durationMinutes: asInt(j.durationMinutes ?? j.duration) ?? 20, studentId: j.studentId == null ? null : str(j.studentId), sentEmail: j.sentEmail === true, sentReminder: j.sentReminder === true, sentEb: j.sentEb === true};
}
function readTemplates(raw) {
  const out = defaultTemplates();
  const put = t => { const kind = str(t.kind ?? t.mode ?? 'confirmation'), language = normalizeLanguage(t.language ?? t.lang); if (!KINDS.includes(kind)) return; out[kind + ':' + language] = {kind, language, subject: str(t.subject), deltaJson: normalizeDelta(t.deltaJson ?? t.delta ?? t.body ?? '')}; };
  if (Array.isArray(raw)) raw.filter(x => x && typeof x === 'object').forEach(put);
  else if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (v && typeof v === 'object') { const [kind, language] = k.split(':'); put({kind, language, ...v}); }
  return out;
}
// Lit un fichier de la version web ou de la version Flutter ; renvoie null si ce n’en est pas un.
export function readSnapshot(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  if (!('students' in json) && !('appointments' in json) && !('templates' in json) && !('settings' in json)) return null;
  const s = json.settings && typeof json.settings === 'object' ? json.settings : {};
  const base = emptySettings();
  const settings = {
    defaultLanguage: normalizeLanguage(s.defaultLanguage ?? base.defaultLanguage),
    trimester: ['1', '2', '3'].includes(str(s.trimester)) ? str(s.trimester) : '1',
    startMinutes: asInt(s.startMinutes) ?? parseTime(s.start ?? '14:00'),
    endMinutes: asInt(s.endMinutes) ?? parseTime(s.end ?? '18:00', 18 * 60),
    defaultDuration: asInt(s.defaultDuration ?? s.durationMin) ?? 20,
    gapMinutes: asInt(s.gapMinutes ?? s.pauseMin) ?? 5,
    reminderDays: asInt(s.reminderDays) ?? 1,
    reminderTime: /^\d{1,2}:\d{2}$/.test(str(s.reminderTime)) ? str(s.reminderTime) : '15:00',
    signatureDeltaJson: s.signatureDeltaJson ? normalizeDelta(s.signatureDeltaJson) : (s.signatureText ? plainDelta(str(s.signatureText)) : base.signatureDeltaJson),
    useLogo: s.useLogo === true && typeof s.logoDataUrl === 'string' && s.logoDataUrl.startsWith('data:image/'),
    logoDataUrl: typeof s.logoDataUrl === 'string' && s.logoDataUrl.startsWith('data:image/') ? s.logoDataUrl : '',
    allowWeekends: s.allowWeekends === true,
    mailClient: s.mailClient === 'mailto' ? 'mailto' : 'outlook',
    ebGroupName: str(s.ebGroupName),
  };
  if (settings.endMinutes <= settings.startMinutes) settings.endMinutes = Math.min(24 * 60 - 5, settings.startMinutes + 60);
  settings.defaultDuration = Math.max(5, Math.min(240, Math.round(settings.defaultDuration / SLOT) * SLOT || 20));
  settings.gapMinutes = Math.max(0, Math.min(120, Math.round(settings.gapMinutes / SLOT) * SLOT));
  settings.reminderDays = Math.max(0, Math.min(14, settings.reminderDays));
  const overrides = {};
  if (json.messageOverrides && typeof json.messageOverrides === 'object') for (const [k, v] of Object.entries(json.messageOverrides)) if (v && typeof v === 'object') overrides[k] = {subject: str(v.subject), deltaJson: normalizeDelta(v.deltaJson ?? v.delta ?? v.body ?? ''), ...(v.at ? {at: str(v.at)} : {})};
  const students = (Array.isArray(json.students) ? json.students : []).filter(x => x && typeof x === 'object').map(readStudent);
  const ids = new Set(); for (const st of students) { while (ids.has(st.id)) st.id = newId('student'); ids.add(st.id); }
  const appointments = (Array.isArray(json.appointments) ? json.appointments : []).filter(x => x && typeof x === 'object').map(readAppointment).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.date));
  return {
    schemaVersion: SCHEMA_VERSION,
    students,
    appointments,
    selectedDates: [...new Set((Array.isArray(json.selectedDates) ? json.selectedDates : []).map(str).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort(),
    templates: readTemplates(json.templates),
    messageOverrides: overrides,
    sentMessageIds: [...new Set((Array.isArray(json.sentMessageIds) ? json.sentMessageIds : []).map(str).filter(Boolean))].sort(),
    settings,
  };
}
// Le fichier enregistré garde les clés de la version Flutter (templates en liste, etc.).
export function writeSnapshot(snap) {
  return {
    schemaVersion: SCHEMA_VERSION,
    app: 'EntretienConnect web',
    students: snap.students.map(s => ({...s})),
    appointments: snap.appointments.map(a => ({...a})),
    selectedDates: [...snap.selectedDates].sort(),
    templates: Object.values(snap.templates).map(t => ({...t})),
    userDefaultTemplates: Object.values(snap.templates).map(t => ({...t})),
    attachmentPaths: {},
    messageOverrides: Object.fromEntries(Object.entries(snap.messageOverrides).map(([k, v]) => [k, {...v}])),
    sentMessageIds: [...snap.sentMessageIds].sort(),
    settings: {...snap.settings, userDefaultSignatureDeltaJson: snap.settings.signatureDeltaJson},
  };
}
export function clone(v) { return JSON.parse(JSON.stringify(v)); }

// ---------- Noms ----------
const EXTRA = {'ł': 'l', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ħ': 'h', 'ı': 'i', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'þ': 'th'};
export function fold(value) { return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđðħıßæœþ]/g, c => EXTRA[c]).replace(/\s+/g, ' ').trim(); }
export function matchKey(value) { const f = fold(value).replace(/[^a-z0-9]+/g, ' ').trim(); return f || fold(value); }
export function namesMatch(a, b) {
  const l = matchKey(a), r = matchKey(b);
  if (!l || !r) return false;
  if (l === r) return true;
  const kl = l.split(' ').sort().join(' '), kr = r.split(' ').sort().join(' ');
  return kl.includes(' ') && kl === kr;
}
export function firstNameKey(name) { const f = fold(name); if (!f) return ''; if (f.includes(',')) { const a = f.split(',').slice(1).join(',').trim(); if (a) return a.split(' ')[0]; } return f.split(' ')[0]; }
export function lastNameKey(name) { const f = fold(name); if (!f) return ''; if (f.includes(',')) { const b = f.split(',')[0].trim(); if (b) return b; } return f.split(' ').at(-1); }
const collator = new Intl.Collator('fr', {sensitivity: 'base', numeric: true});
export function sortStudents(students, by = 'first') {
  const key = by === 'last' ? lastNameKey : firstNameKey;
  return [...students].sort((a, b) => (!a.name.trim()) - (!b.name.trim()) || collator.compare(key(a.name), key(b.name)) || collator.compare(fold(a.name), fold(b.name)) || String(a.id).localeCompare(String(b.id)));
}
export function firstName(full) { const n = String(full ?? '').replace(/\s+/g, ' ').trim(); if (!n) return ''; if (n.includes(',')) { const after = n.split(',').slice(1).join(',').trim(); if (after) return after.split(' ')[0]; } return n.split(' ')[0]; }
export function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v ?? '').trim()); }

// ---------- CSV ----------
const LANGUAGE_WORDS = new Set(['fr', 'de', 'en', 'lb', 'lu', 'francais', 'français', 'deutsch', 'allemand', 'english', 'anglais', 'letzebuergesch', 'lëtzebuergesch', 'luxembourgeois']);
function parseCsvLine(line, delimiter) {
  const out = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (c === delimiter && !quoted) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur); return out;
}
const header = h => fold(h).replace(/[^a-z0-9]/g, '');
export function parseCsv(text) {
  let t = String(text ?? ''); if (t.startsWith('﻿')) t = t.slice(1);
  const lines = t.split(/\r\n|\n|\r/).filter(l => l.trim());
  if (!lines.length) return [];
  const counts = [';', ',', '\t'].map(d => [d, lines[0].split(d).length - 1]);
  const delimiter = counts.reduce((a, b) => b[1] > a[1] ? b : a)[0];
  const rows = lines.map(l => parseCsvLine(l, delimiter));
  const heads = rows[0].map(header);
  const hasHeader = heads.some(h => ['nom', 'name', 'eleve', 'email', 'email1', 'prenom'].includes(h));
  const col = (aliases, fb) => { for (const a of aliases) { const i = heads.indexOf(a); if (i >= 0) return i; } return fb; };
  const iName = col(['nom', 'name', 'eleve', 'student', 'fullname', 'nomcomplet'], 0), iE1 = col(['email', 'email1', 'mail', 'contact1', 'courriel'], 1), iL1 = col(['langue', 'language', 'lang1', 'language1', 'langue1'], 2), iE2 = col(['email2', 'mail2', 'contact2', 'courriel2'], 3), iL2 = col(['lang2', 'language2', 'langue2'], 4);
  const iFirst = hasHeader ? heads.indexOf('prenom') : -1;
  const cell = (r, i) => i >= 0 && i < r.length ? r[i].trim() : '';
  const out = [];
  for (const r of hasHeader ? rows.slice(1) : rows) {
    let name = cell(r, iName);
    if (iFirst >= 0 && cell(r, iFirst) && iFirst !== iName) name = `${cell(r, iFirst)} ${name}`.trim();
    if (!name) continue;
    let e1 = cell(r, iE1), l1 = cell(r, iL1), e2 = cell(r, iE2), l2 = cell(r, iL2);
    if (!hasHeader) {
      const looksLang = r.length >= 5 || LANGUAGE_WORDS.has(cell(r, 2).toLowerCase());
      e1 = cell(r, 1); l1 = looksLang ? cell(r, 2) : ''; e2 = looksLang ? cell(r, 3) : cell(r, 2); l2 = looksLang ? cell(r, 4) : '';
    }
    out.push({name, email1: e1, email2: e2, lang1: l1 ? normalizeLanguage(l1) : '', lang2: l2 ? normalizeLanguage(l2) : ''});
  }
  return out;
}
// Fusion comme dans la version Flutter : un nom connu reçoit les nouvelles adresses, un nouveau nom est ajouté.
export function mergeStudents(students, incoming, defaultLanguage = 'fr') {
  const list = students.map(s => ({...s}));
  let added = 0, updated = 0;
  for (const item of incoming) {
    const existing = list.find(s => namesMatch(s.name, item.name));
    if (existing) {
      let changed = false;
      for (const k of ['email1', 'email2', 'lang1', 'lang2']) { const v = String(item[k] ?? '').trim(); if (v && v !== String(existing[k] ?? '').trim()) { existing[k] = v; changed = true; } }
      if (changed) updated++;
    } else {
      list.push({id: newId('student'), name: item.name, email1: item.email1 || '', email2: item.email2 || '', lang1: item.lang1 || normalizeLanguage(defaultLanguage), lang2: item.lang2 || normalizeLanguage(defaultLanguage)});
      added++;
    }
  }
  return {students: list, added, updated, known: incoming.filter(i => students.some(s => namesMatch(s.name, i.name))).length};
}

// ---------- Dates ----------
const DAYS = {fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], de: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], lb: ['Sonndeg', 'Méindeg', 'Dënschdeg', 'Mëttwoch', 'Donneschdeg', 'Freideg', 'Samschdeg']};
const MONTHS = {fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], lb: ['Januar', 'Februar', 'Mäerz', 'Abrëll', 'Mee', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']};
export const MONTHS_FR = MONTHS.fr;
export function parseDate(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
export function isoDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export function formatDateLong(iso, language = 'fr') {
  const d = parseDate(iso); if (!d) return String(iso ?? '');
  const l = normalizeLanguage(language), day = DAYS[l][d.getDay()], month = MONTHS[l][d.getMonth()], n = d.getDate();
  if (l === 'fr') return `${day} ${n === 1 ? '1er' : n} ${month}`;
  if (l === 'en') return `${day} ${n} ${month}`;
  return `${day}, ${n}. ${month}`;
}
export function formatDateShort(iso) { const d = parseDate(iso); if (!d) return ''; return `${['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`; }
export function formatDayTitle(iso) { const d = parseDate(iso); if (!d) return ''; return `${['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getDay()]} ${d.getDate() === 1 ? '1er' : d.getDate()} ${MONTHS.fr[d.getMonth()]}`; }
export function localizedTime(minutes, language = 'fr') {
  const hhmm = formatTime(minutes), [h, m] = hhmm.split(':');
  switch (normalizeLanguage(language)) { case 'fr': return `${+h}h${m}`; case 'de': return `${hhmm} Uhr`; case 'lb': return `${hhmm} Auer`; default: return hhmm; }
}
function trimesterText(t, l) {
  const n = parseInt(t, 10) || 1;
  switch (l) {
    case 'de': return `${n}. Trimester`;
    case 'en': return ['first', 'second', 'third'][Math.min(n, 3) - 1] + ' trimester';
    case 'lb': return ['éischten', 'zweeten', 'drëtten'][Math.min(n, 3) - 1] + ' Trimester';
    default: return ['premier', 'deuxième', 'troisième'][Math.min(n, 3) - 1] + ' trimestre';
  }
}
function reminderLead(days, l) {
  const W = {fr: ['aujourd’hui', 'demain', 'dans deux jours', 'dans trois jours', n => `dans ${n} jours`], de: ['heute', 'morgen', 'in zwei Tagen', 'in drei Tagen', n => `in ${n} Tagen`], en: ['today', 'tomorrow', 'in two days', 'in three days', n => `in ${n} days`], lb: ['haut', 'muer', 'an zwee Deeg', 'an dräi Deeg', n => `an ${n} Deeg`]}[l];
  return days <= 0 ? W[0] : days <= 3 ? W[days] : W[4](days);
}
const deEnfant = name => !name ? '' : ('aeiouyhâàäéèêëîïôöûüœæ'.includes(name[0].toLowerCase()) ? `d’${name}` : `de ${name}`);
export function placeholderValues(student, appointment, settings, language) {
  const l = normalizeLanguage(language), full = String(student?.name ?? '').trim(), first = firstName(full), time = localizedTime(appointment?.startMinutes ?? 0, l);
  return {'[ENFANT]': first, '[ENFANT_COMPLET]': full, '[DE_ENFANT]': deEnfant(first), '[DE_ENFANT_COMPLET]': deEnfant(full), '[de_enfant]': deEnfant(first), '[de_enfant_complet]': deEnfant(full), '[DATE]': formatDateLong(appointment?.date, l), '[TIME]': time, '[HEURE]': time, '[DUREE]': String(appointment?.durationMinutes ?? ''), '[TRIMESTRE]': trimesterText(settings.trimester, l), '[TRIMESTER]': trimesterText(settings.trimester, l), '[TRIMESTRE_NUM]': String(settings.trimester), '[RAPPEL_DELAI]': reminderLead(settings.reminderDays, l), '[RAPPEL_JOURS]': String(settings.reminderDays), '[NAME]': ''};
}
export function fillPlaceholders(text, values) {
  let out = String(text ?? '');
  for (const [k, v] of Object.entries(values)) { out = out.split(k).join(v); out = out.split('{' + k.slice(1, -1) + '}').join(v); }
  return out;
}

// ---------- Messages ----------
export function overrideKey(channel, studentId, appointmentId, language) { return `${channel}:${studentId}:${appointmentId}:${normalizeLanguage(language)}`; }
export function signatureOps(snap, language) {
  const closing = CLOSINGS[normalizeLanguage(language)] || CLOSINGS.fr;
  return decodeOps(snap.settings.signatureDeltaJson).map(o => typeof o.insert === 'string' && o.insert.includes(CLOSING_PLACEHOLDER) ? {...o, insert: o.insert.split(CLOSING_PLACEHOLDER).join(closing)} : o);
}
// Rend un message : modèle (ou texte modifié pour cet élève) + signature pour l’e-mail.
export function renderMessage(snap, {kind, student, appointment, language}) {
  const l = normalizeLanguage(language);
  const channel = kind === 'confirmation' ? 'email' : kind;
  const ov = snap.messageOverrides[overrideKey(channel, student.id, appointment.id, l)];
  let subject, ops;
  if (ov) { subject = ov.subject; ops = decodeOps(ov.deltaJson); }
  else {
    const t = snap.templates[kind + ':' + l] || defaultTemplate(kind, l), values = placeholderValues(student, appointment, snap.settings, l);
    subject = fillPlaceholders(t.subject, values);
    ops = decodeOps(t.deltaJson).map(o => typeof o.insert === 'string' ? {...o, insert: fillPlaceholders(o.insert, values)} : o);
  }
  const bodyText = plainTextFromOps(ops).replace(/\s+$/, '');
  const withSig = kind !== 'eb';
  const sigOps = withSig ? signatureOps(snap, l) : [];
  const sigText = plainTextFromOps(sigOps).replace(/\s+$/, '');
  const plain = withSig && sigText ? `${bodyText}\n\n${sigText}` : bodyText;
  const logo = withSig && snap.settings.useLogo && snap.settings.logoDataUrl ? `<br><img src="${escapeHtml(snap.settings.logoDataUrl)}" alt="" style="max-height:60px;max-width:220px">` : '';
  const html = `<div style="font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11pt;line-height:1.45;color:#1d1d1f">${htmlFromOps(ops, {wrap: false}).replace(/(<br>)+$/, '')}${withSig && sigOps.length ? '<br><br>' + htmlFromOps(sigOps, {wrap: false}).replace(/(<br>)+$/, '') + logo : ''}</div>`;
  return {subject, plain, html, bodyText, overridden: Boolean(ov), key: overrideKey(channel, student.id, appointment.id, l)};
}

// ---------- Rendez-vous ----------
export function appointmentFor(snap, studentId) { return snap.appointments.find(a => a.studentId === studentId) || null; }
export function canPlace(snap, {date, startMinutes, durationMinutes, ignoreId = null}) {
  const s = snap.settings;
  if (startMinutes < s.startMinutes || startMinutes + durationMinutes > s.endMinutes) return false;
  for (const a of snap.appointments) {
    if (a.date !== date || a.id === ignoreId) continue;
    if (startMinutes < a.startMinutes + a.durationMinutes && startMinutes + durationMinutes > a.startMinutes) return false;
  }
  return true;
}
// Place (ou déplace) le rendez-vous d’un élève. Renvoie false si le créneau est pris.
export function placeStudent(snap, studentId, date, startMinutes, durationMinutes) {
  const existing = appointmentFor(snap, studentId);
  const duration = durationMinutes ?? existing?.durationMinutes ?? snap.settings.defaultDuration;
  if (!canPlace(snap, {date, startMinutes, durationMinutes: duration, ignoreId: existing?.id})) return false;
  if (existing) {
    const moved = existing.date !== date || existing.startMinutes !== startMinutes || existing.durationMinutes !== duration;
    Object.assign(existing, {date, startMinutes, durationMinutes: duration});
    if (moved) dropOverrides(snap, existing.id);
  } else snap.appointments.push({id: newId('appointment'), date, startMinutes, durationMinutes: duration, studentId, sentEmail: false, sentReminder: false, sentEb: false});
  return true;
}
// « at » remembers the appointment (date + start) the personal text was written for.
export const appointmentStamp = a => `${a.date} ${a.startMinutes}`;
export function dropOverrides(snap, appointmentId) { for (const k of Object.keys(snap.messageOverrides)) if (k.includes(`:${appointmentId}:`)) delete snap.messageOverrides[k]; }
export function removeAppointment(snap, appointmentId) {
  snap.appointments = snap.appointments.filter(a => a.id !== appointmentId);
  dropOverrides(snap, appointmentId);
  snap.sentMessageIds = snap.sentMessageIds.filter(id => !id.includes(`:${appointmentId}:`));
}
export function removeDate(snap, date) {
  for (const a of snap.appointments.filter(a => a.date === date)) removeAppointment(snap, a.id);
  snap.selectedDates = snap.selectedDates.filter(d => d !== date);
}
export function removeStudent(snap, studentId) {
  const a = appointmentFor(snap, studentId); if (a) removeAppointment(snap, a.id);
  snap.students = snap.students.filter(s => s.id !== studentId);
  for (const k of Object.keys(snap.messageOverrides)) if (k.split(':')[1] === studentId) delete snap.messageOverrides[k];
  snap.sentMessageIds = snap.sentMessageIds.filter(id => id.split(':')[1] !== studentId);
}
// Remplit les premiers créneaux libres, jour après jour, dans l’ordre de la liste (pause comprise).
export function autoPlace(snap) {
  const s = snap.settings, waiting = snap.students.filter(st => st.name.trim() && !appointmentFor(snap, st.id));
  let placed = 0;
  for (const st of waiting) {
    let done = false;
    for (const date of [...snap.selectedDates].sort()) {
      for (let t = s.startMinutes; t + s.defaultDuration <= s.endMinutes; t += SLOT) {
        // une pause avant et après les autres rendez-vous de la journée
        const clash = snap.appointments.some(a => a.date === date && t < a.startMinutes + a.durationMinutes + s.gapMinutes && t + s.defaultDuration + s.gapMinutes > a.startMinutes);
        if (!clash && canPlace(snap, {date, startMinutes: t, durationMinutes: s.defaultDuration})) { placeStudent(snap, st.id, date, t, s.defaultDuration); placed++; done = true; break; }
      }
      if (done) break;
    }
    if (!done) break;
  }
  return {placed, missing: waiting.length - placed};
}
export function appointmentEnd(a) { const d = parseDate(a.date); return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, a.startMinutes + a.durationMinutes) : null; }
export function isPast(a, now = new Date()) { const e = appointmentEnd(a); return e ? e <= now : false; }
export function reminderDueAt(a, settings) {
  const d = parseDate(a.date), m = /^(\d{1,2}):(\d{2})$/.exec(String(settings.reminderTime ?? '').trim());
  if (!d || !m) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - settings.reminderDays, +m[1], +m[2]);
}
export function formatDateTimeFr(date) { if (!date) return ''; return `${formatDayTitle(isoDate(date))} à ${date.getHours()}h${String(date.getMinutes()).padStart(2, '0')}`; }

// ---------- Envoi ----------
// Mêmes identifiants que la version Flutter : un état « envoyé » se retrouve d’une version à l’autre.
export function sendEntries(snap, channel, now = new Date()) {
  const out = [];
  for (const student of snap.students) {
    const appointment = appointmentFor(snap, student.id);
    if (!appointment || isPast(appointment, now)) continue;
    if (channel === 'eb') {
      const id = `eb:${student.id}:${appointment.id}:eb`;
      out.push({id, channel, student, appointment, language: normalizeLanguage(student.lang1), recipients: [], contactLabel: 'e-Bichelchen', kind: 'eb'});
      continue;
    }
    const seen = new Set();
    const add = (raw, language, label, key) => {
      const email = String(raw ?? '').trim(); if (!email) return;
      const low = email.toLowerCase(); if (seen.has(low)) return; seen.add(low);
      out.push({id: `${channel}:${student.id}:${appointment.id}:${key}:${low}`, channel, student, appointment, language: normalizeLanguage(language), recipients: [email], contactLabel: label, kind: channel === 'email' ? 'confirmation' : 'reminder'});
    };
    add(student.email1, student.lang1, 'Contact 1', 'contact1');
    add(student.email2, student.lang2, 'Contact 2', 'contact2');
  }
  return out;
}
export function isSent(snap, entry) {
  if (snap.sentMessageIds.includes(entry.id)) return true;
  const prefix = `${entry.channel}:${entry.student.id}:${entry.appointment.id}:`;
  if (snap.sentMessageIds.some(id => id.startsWith(prefix))) return false;
  return entry.channel === 'email' ? entry.appointment.sentEmail : entry.channel === 'reminder' ? entry.appointment.sentReminder : entry.appointment.sentEb;
}
export function setSent(snap, entry, value) {
  // l’ancien drapeau global du rendez-vous ne vaut plus dès qu’un état par contact existe
  const flag = entry.channel === 'email' ? 'sentEmail' : entry.channel === 'reminder' ? 'sentReminder' : 'sentEb';
  const prefix = `${entry.channel}:${entry.student.id}:${entry.appointment.id}:`;
  if (entry.appointment[flag] && !snap.sentMessageIds.some(id => id.startsWith(prefix))) {
    for (const other of sendEntries(snap, entry.channel, new Date(0))) if (other.appointment.id === entry.appointment.id && other.id !== entry.id) snap.sentMessageIds.push(other.id);
    entry.appointment[flag] = false;
  }
  snap.sentMessageIds = snap.sentMessageIds.filter(id => id !== entry.id);
  if (value) snap.sentMessageIds.push(entry.id);
  snap.sentMessageIds.sort();
}
// Envoi groupé par Power Automate : un seul texte JSON avec tous les messages pas encore envoyés.
// Le flux attend « sendAt » (heure UTC) avant chaque message ; les confirmations partent tout de suite.
export const BATCH_GAP = 3000;
// A personal text written for an earlier time must be checked before it goes out with the others.
export function staleOverrideAt(snap, e) {
  const ov = snap.messageOverrides[overrideKey(e.channel, e.student.id, e.appointment.id, e.language)];
  return ov && ov.at && ov.at !== appointmentStamp(e.appointment) ? ov.at : null;
}
export function batchEntries(snap, channel, now = new Date()) {
  if (channel === 'eb') return [];
  return sendEntries(snap, channel, now).filter(e => !isSent(snap, e) && e.recipients.length && e.recipients.every(validEmail) && !staleOverrideAt(snap, e));
}
export function batchPayload(snap, channel, now = new Date()) {
  const messages = batchEntries(snap, channel, now).map(e => {
    const m = renderMessage(snap, {kind: e.kind, student: e.student, appointment: e.appointment, language: e.language});
    const due = channel === 'reminder' ? reminderDueAt(e.appointment, snap.settings) : null;
    const at = due && due > now ? due : now;
    // une image intégrée (data:) est bloquée par la plupart des messageries : le logo reste pour « Copier »
    return {to: e.recipients.join(';'), subject: m.subject, html: m.html.replace(/<br><img src="data:[^>]*>/g, ''), at: +at, student: e.student.name};
  }).sort((a, b) => a.at - b.at);
  // Exchange accepte environ 30 messages par minute : 3 secondes d’écart entre deux envois
  let last = -Infinity;
  for (const m of messages) { m.at = Math.max(m.at, last + BATCH_GAP); last = m.at; m.sendAt = new Date(m.at).toISOString().replace(/\.\d{3}Z$/, 'Z'); delete m.at; }
  return {app: 'EntretienConnect', format: 1, channel, created: now.toISOString(), count: messages.length, messages};
}
// Envoi direct par Microsoft Graph (/me/sendMail) : mise en forme complète, logo joint en image intégrée.
// Les rappels partent en différé : Exchange garde le message dans la boîte d’envoi jusqu’au moment prévu.
export const DEFERRED_SEND_TIME = 'SystemTime 0x3FEF';
export function graphMessage(snap, entry, now = new Date()) {
  const m = renderMessage(snap, {kind: entry.kind, student: entry.student, appointment: entry.appointment, language: entry.language});
  let html = m.html;
  const attachments = [];
  const logo = /<img src="data:image\/([a-z0-9.+-]+);base64,([^"]+)"/i.exec(html);
  if (logo) {
    const type = logo[1].toLowerCase(), ext = type === 'jpeg' ? 'jpg' : type.replace(/\+.*$/, '');
    html = html.replace(logo[0], '<img src="cid:logo"');
    attachments.push({'@odata.type': '#microsoft.graph.fileAttachment', name: `logo.${ext}`, contentType: `image/${type}`, contentBytes: logo[2], contentId: 'logo', isInline: true});
  }
  const message = {subject: m.subject, body: {contentType: 'HTML', content: html}, toRecipients: entry.recipients.map(address => ({emailAddress: {address}}))};
  if (attachments.length) message.attachments = attachments;
  let deferredUntil = null;
  if (entry.channel === 'reminder') {
    const due = reminderDueAt(entry.appointment, snap.settings);
    if (due && due - now > 2 * 60_000) { deferredUntil = due; message.singleValueExtendedProperties = [{id: DEFERRED_SEND_TIME, value: due.toISOString()}]; }
  }
  return {payload: {message, saveToSentItems: true}, deferredUntil};
}
// Outlook sur le web ou l’application de messagerie : le message s’ouvre prêt à envoyer.
export function outlookUrl({to, subject, body}) {
  const q = new URLSearchParams({to: to.join(';'), subject, body});
  return 'https://outlook.office.com/mail/deeplink/compose?' + q.toString().replace(/\+/g, '%20');
}
export function mailtoUrl({to, subject, body}) {
  return 'mailto:' + to.map(e => e.replace(/[,?&#%\s]/g, encodeURIComponent)).join(',') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body.replace(/\r?\n/g, '\r\n'));
}
