import { API_KEY, BUNGIE } from '../config';
import { autoRelogin, getToken } from './auth';

export class AuthError extends Error {}

export async function bungie<T = any>(path: string, body?: unknown): Promise<T> {
  const token = getToken();
  if (!token) { autoRelogin(); throw new AuthError('ログインの有効期限が切れました'); }
  // 通信が一瞬切れた(Safariの「Load failed」など)ときは、間隔を空けて最大3回まで再試行する
  let res: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(`${BUNGIE}/Platform${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'X-API-Key': API_KEY,
          Authorization: `Bearer ${token.access}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      break;
    } catch (e: any) {
      if (attempt >= 3) throw new Error(`通信に失敗しました (${e?.message ?? e})`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  if (res.status === 401) { autoRelogin(); throw new AuthError('ログインの有効期限が切れました'); }
  const j = await res.json().catch(() => null);
  if (!j || j.ErrorCode !== 1) throw new Error(j?.Message || `Bungie APIエラー (${res.status})`);
  return j.Response as T;
}
