import { useEffect, useState } from 'preact/hooks';
import { autoRelogin, getToken, hadToken, handleRedirect, logout, startLogin, tokenRemaining } from './api/auth';
import { AuthError } from './api/bungie';
import { loadMembership, loadProfile } from './api/profile';
import { Loadouts } from './features/loadouts/Loadouts';
import { Weapons } from './features/Weapons';
import { Wishlist } from './features/Wishlist';
import { VaultCleanup } from './features/VaultCleanup';
import { loadManifest } from './manifest';
import { exportData, importData } from './store';
import type { Manifest, Profile } from './types';

type Tab = 'weapons' | 'wish' | 'loadouts' | 'vault' | 'settings';
const TABS: [Tab, string][] = [['weapons', '武器'], ['loadouts', 'ロードアウト'], ['vault', '保管庫整理'], ['wish', 'ウィッシュ'], ['settings', '設定']];

export function App() {
  const [loggedIn, setLoggedIn] = useState(!!getToken());
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mem, setMem] = useState<{ membershipType: number; membershipId: string } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState('');
  const [tab, setTab] = useState<Tab>((TABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) as Tab : 'weapons'));

  const refresh = async (m = manifest, ms = mem) => {
    if (!m) return;
    setLoading('インベントリを読み込み中…');
    try {
      const membership = ms ?? (await loadMembership());
      setMem(membership);
      setProfile(await loadProfile(m, membership));
      setError('');
    } catch (e: any) {
      if (e instanceof AuthError) { if (autoRelogin()) return; logout(); setLoggedIn(false); }
      setError(e.message);
    }
    setLoading('');
  };

  useEffect(() => {
    (async () => {
      try {
        if (await handleRedirect()) setLoggedIn(true);
      } catch (e: any) { setError(e.message); }
      if (!getToken()) { if (hadToken()) autoRelogin(); return; }
      setLoading('アイテム定義を読み込み中…');
      try {
        const m = await loadManifest('ja');
        setManifest(m);
        await refresh(m, null);
      } catch (e: any) { setError(e.message); setLoading(''); }
    })();
  }, [loggedIn]);

  useEffect(() => { location.hash = tab; }, [tab]);

  // 画面に戻ってきたとき、期限切れ間近なら先に再ログインしておく(操作中に切れないように)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && hadToken() && tokenRemaining() < 10 * 60_000) autoRelogin();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  if (!loggedIn) {
    return (
      <main class="center">
        <h1>D2 Locker</h1>
        <p>Destiny 2 の軽量アイテムマネージャー</p>
        <button class="primary" onClick={startLogin}>Bungie.netでログイン</button>
        {error && <p class="error">{error}</p>}
      </main>
    );
  }

  return (
    <>
      <header>
        <strong>D2 Locker</strong>
        <nav>{TABS.map(([k, l]) => <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <button class="ghost" onClick={() => refresh()} disabled={!!loading} title="再読み込み">↻</button>
      </header>
      <main>
        {loading && <p class="status">{loading}</p>}
        {error && <p class="error">{error}</p>}
        {profile && manifest && tab === 'weapons' && <Weapons profile={profile} manifest={manifest} />}
        {profile && manifest && tab === 'wish' && <Wishlist profile={profile} manifest={manifest} />}
        {profile && manifest && tab === 'loadouts' && <Loadouts profile={profile} manifest={manifest} onChanged={() => refresh()} />}
        {profile && manifest && tab === 'vault' && <VaultCleanup profile={profile} manifest={manifest} />}
        {tab === 'settings' && <Settings manifest={manifest} onLogout={() => { logout(); setLoggedIn(false); setProfile(null); }} />}
      </main>
    </>
  );
}

function Settings({ manifest, onLogout }: { manifest: Manifest | null; onLogout: () => void }) {
  const [msg, setMsg] = useState('');
  return (
    <section class="panel">
      <h2>データ</h2>
      <p class="muted">ロードアウトとタグはこのブラウザ内に保存されています。別の端末へ移すときは書き出し/読み込みを使ってください。</p>
      <div class="row">
        <button onClick={() => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }));
          a.download = `d2-locker-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
        }}>書き出し</button>
        <label class="button">読み込み
          <input type="file" accept="application/json" hidden onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            if (!f) return;
            try { importData(await f.text()); setMsg('読み込みました'); } catch (err: any) { setMsg(err.message); }
          }} />
        </label>
      </div>
      {msg && <p class="status">{msg}</p>}
      <h2>アカウント</h2>
      <button onClick={onLogout}>ログアウト</button>
      <p class="muted">アイテム定義: {manifest?.version ?? '未読み込み'}</p>
    </section>
  );
}
