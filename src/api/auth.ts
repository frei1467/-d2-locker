import { API_KEY, BUNGIE, CLIENT_ID } from '../config';

const TOKEN_KEY = 'd2l.token';
const STATE_KEY = 'd2l.oauthState';

interface Token { access: string; expiresAt: number; membershipId: string }

export function getToken(): Token | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as Token | null;
    if (t && t.expiresAt > Date.now() + 60_000) return t;
  } catch { /* ignore */ }
  return null;
}

export function logout() { localStorage.removeItem(TOKEN_KEY); }

const RETURN_KEY = 'd2l.returnHash';
const AUTO_KEY = 'd2l.lastAutoLogin';

/** 以前ログインしていたか(期限切れのトークンが残っているか) */
export function hadToken() { return !!localStorage.getItem(TOKEN_KEY); }

/** トークンの残り時間(ミリ秒)。なければ0 */
export function tokenRemaining() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as Token | null;
    return t ? t.expiresAt - Date.now() : 0;
  } catch { return 0; }
}

/** 期限切れ時に自動でBungieへ再ログインする。直近に試していればループ防止で何もしない */
export function autoRelogin(): boolean {
  const last = Number(localStorage.getItem(AUTO_KEY) || 0);
  if (Date.now() - last < 3 * 60_000) return false;
  localStorage.setItem(AUTO_KEY, String(Date.now()));
  startLogin();
  return true;
}

export function startLogin() {
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  sessionStorage.setItem(RETURN_KEY, location.hash);
  const url = new URL(`${BUNGIE}/ja/OAuth/Authorize`);
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  location.href = url.toString();
}

/** OAuthのリダイレクトで戻ってきたときにトークンを取得する。処理したらtrue */
export async function handleRedirect(): Promise<boolean> {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return false;
  const state = params.get('state');
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  const back = sessionStorage.getItem(RETURN_KEY) ?? '';
  sessionStorage.removeItem(RETURN_KEY);
  history.replaceState(null, '', location.pathname + back);
  if (!expected || state !== expected) throw new Error('ログインの検証に失敗しました。もう一度ログインしてください。');

  const res = await fetch(`${BUNGIE}/Platform/App/OAuth/Token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-API-Key': API_KEY },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: CLIENT_ID }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) {
    throw new Error(`トークン取得に失敗しました (${res.status} ${j.error ?? ''} ${j.error_description ?? ''})`);
  }
  const token: Token = { access: j.access_token, expiresAt: Date.now() + j.expires_in * 1000, membershipId: j.membership_id };
  localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  return true;
}
