# D2 Locker

Destiny 2 の軽量アイテムマネージャー。サーバーなしの静的サイトとして動きます。

## 機能
- **パーク検索**: 指定したパークを同時に付けられる手持ち武器を一覧表示
- **ロードアウト**: 6ステータスの目標値・セット効果・エキゾチックを指定して防具の組み合わせを計算し、保存・装備
- **保管庫整理**: 重複武器や下位互換の防具を分解候補として表示し、マーク・ロック

## 軽さのための工夫
- Preact + Vite。JSは gzip で約15KB
- Bungieのマニフェストは GitHub Actions で必要な項目だけに絞った軽量版を毎日生成し、ブラウザの IndexedDB にキャッシュ
- 防具計算は Web Worker で実行し、支配される(全ステータスで劣る)防具を事前に除外して枝刈り

## 開発
```
npm install
BUNGIE_API_KEY=... node scripts/build-manifest.mjs ja   # public/manifest を生成
npm run dev
```
`.env` に `VITE_BUNGIE_API_KEY` と `VITE_BUNGIE_CLIENT_ID` を設定します(Bungieの「公開」OAuthクライアント用で、ブラウザに埋め込まれる前提の値です)。

Bungieのアプリ設定では、リダイレクトURLに公開URL、オリジンヘッダーに公開ドメインを登録してください。
