// EntretienConnect · connexion Microsoft et envoi par Microsoft Graph.
// OAuth 2.0 « code d’autorisation + PKCE » pour application monopage, sans bibliothèque ni serveur :
// les jetons restent dans le navigateur de l’enseignant.

// À remplir avec les identifiants reçus du CGIE (ID d’application et ID de locataire).
// Tant qu’ils sont vides, l’application garde l’envoi par Outlook / Power Automate.
export const MS_CONFIG = {clientId: '', tenantId: ''};

const SCOPES = 'openid profile offline_access User.Read Mail.Send';
const STORE = 'entretienconnect-ms';           // jetons + compte (localStorage)
const PENDING = 'entretienconnect-ms-pending'; // connexion en cours (sessionStorage)
const OVERRIDE = 'entretienconnect-ms-config'; // essais : identifiants posés à la main dans la console

function config() {
  try { const o = JSON.parse(localStorage.getItem(OVERRIDE) || 'null'); if (o?.clientId && o?.tenantId) return o; } catch {}
  return MS_CONFIG;
}
export const configured = () => Boolean(config().clientId && config().tenantId);
const authority = () => `https://login.microsoftonline.com/${encodeURIComponent(config().tenantId)}/oauth2/v2.0`;
// Doit correspondre exactement à l’URI de redirection inscrite : https://joelschartz.github.io/entretienconnect/
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

function read(storage, key) { try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; } }
function write(storage, key, value) { try { if (value == null) storage.removeItem(key); else storage.setItem(key, JSON.stringify(value)); } catch {} }
const store = () => read(localStorage, STORE) || {};
const save = patch => write(localStorage, STORE, {...store(), ...patch});

export function account() { const a = store().account; return a && store().refresh ? a : null; }
export const lastAccount = () => store().account || null;
export function logout() { const a = store().account; write(localStorage, STORE, a ? {account: a} : null); }

export class NeedLogin extends Error { constructor(m = 'Connexion Microsoft nécessaire.') { super(m); this.needLogin = true; } }

const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));

// Envoie vers la page de connexion Microsoft ; on revient ensuite sur l’application avec un code.
export async function login(back = '') {
  const verifier = random(48), state = random(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  write(sessionStorage, PENDING, {verifier, state, back});
  const q = new URLSearchParams({client_id: config().clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query', scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256'});
  const hint = lastAccount()?.mail; if (hint) q.set('login_hint', hint); else q.set('prompt', 'select_account');
  location.assign(`${authority()}/authorize?${q}`);
}

async function tokenRequest(params) {
  const res = await fetch(`${authority()}/token`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({client_id: config().clientId, scope: SCOPES, ...params})});
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) { const e = new Error(data.error_description?.split(/\r?\n/)[0] || data.error || `Erreur ${res.status}`); e.code = data.error; throw e; }
  save({access: data.access_token, refresh: data.refresh_token || store().refresh, expires: Date.now() + (Number(data.expires_in) || 3600) * 1000});
  return data.access_token;
}

// Au démarrage : termine une connexion qui revient de Microsoft. Renvoie null s’il n’y en avait pas.
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  const pending = read(sessionStorage, PENDING);
  write(sessionStorage, PENDING, null);
  const clean = new URLSearchParams(location.search);
  for (const k of ['code', 'state', 'error', 'error_description', 'error_uri', 'session_state', 'client_info']) clean.delete(k);
  history.replaceState(null, '', redirectUri() + (clean.toString() ? '?' + clean : '') + location.hash);
  if (!pending || q.get('state') !== pending.state) return {error: 'La connexion n’a pas pu être vérifiée. Réessayez.'};
  if (q.has('error')) return {error: q.get('error') === 'access_denied' ? 'Connexion annulée.' : (q.get('error_description') || q.get('error')).split(/\r?\n/)[0], back: pending.back};
  try {
    await tokenRequest({grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri(), code_verifier: pending.verifier});
    const me = await graph('/me?$select=displayName,mail,userPrincipalName');
    save({account: {name: me.displayName || '', mail: me.mail || me.userPrincipalName || ''}});
    return {ok: true, account: account(), back: pending.back};
  } catch (e) { return {error: e.message, back: pending.back}; }
}

// Jeton valable ; les applications monopage gardent leur connexion 24 h, ensuite il faut se reconnecter.
export async function token() {
  const s = store();
  if (s.access && s.expires > Date.now() + 60_000) return s.access;
  if (!s.refresh) throw new NeedLogin();
  try { return await tokenRequest({grant_type: 'refresh_token', refresh_token: s.refresh}); }
  catch (e) { if (e.code === 'invalid_grant' || e.code === 'interaction_required') { logout(); throw new NeedLogin('Votre connexion Microsoft a expiré. Reconnectez-vous.'); } throw e; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function graph(path, {method = 'GET', body} = {}, attempt = 0) {
  const res = await fetch('https://graph.microsoft.com/v1.0' + path, {method, headers: {Authorization: 'Bearer ' + await token(), ...(body ? {'Content-Type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined});
  if (res.status === 401 && attempt === 0) { save({access: '', expires: 0}); return graph(path, {method, body}, 1); }
  if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 4) { await sleep(Math.min(60, Number(res.headers.get('Retry-After')) || 5 * (attempt + 1)) * 1000); return graph(path, {method, body}, attempt + 1); }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { logout(); throw new NeedLogin('Votre connexion Microsoft a expiré. Reconnectez-vous.'); }
    throw new Error(data.error?.message || `Erreur Microsoft ${res.status}`);
  }
  return res.status === 202 || res.status === 204 ? null : res.json().catch(() => null);
}

// Envoie un message préparé par model.graphMessage depuis la boîte de l’enseignant connecté.
export const sendMail = payload => graph('/me/sendMail', {method: 'POST', body: payload});
