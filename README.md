# KagaBot Reborn

Spotify API を使って検索し、Discord 上で日本語案内付きで再生できる音楽 BOT です。  
Embed による案内、キュー管理、スキップ、シャッフル、ループ、Spotify エピソードのプレビュー音声送信に対応しています。
スラッシュコマンド `/play` などにも対応しています。

## 主な機能

- Spotify の `track` `album` `playlist` URL を読み取り、`yt-dlp` 優先で YouTube 候補を検索して再生キューへ追加
- 通常のキーワード検索から YouTube 音源を探して再生
- `skip` `pause` `resume` `stop` `queue` `shuffle` `loop` `remove` `clear` `np`
- すべて日本語 Embed で返信
- Discord の BOT ステータスに `アーティスト - 曲名` を表示し、複数サーバー再生時は件数も反映
- Spotify エピソードの `audio_preview_url` がある場合、音声ファイルをチャットへ送信

## 重要な注意

- Spotify の楽曲本体は API から直接取得しません。Spotify は検索・メタデータ取得に使い、再生は候補音源を検索して行います。
- Spotify のコンテンツはダウンロード不可のため、ポッドキャスト送信は `audio_preview_url` が提供されている場合のみ対応しています。

## セットアップ

1. Node.js 20 以上を用意します
2. 依存関係をインストールします

```powershell
npm install
```

3. `.env.example` を参考に `.env` を作成します

```env
DISCORD_TOKEN=...
DISCORD_PREFIX=!
DISCORD_GUILD_ID=
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
```

- `DISCORD_GUILD_ID` を設定すると、そのサーバーに即時でスラッシュコマンドを登録します
- 未設定の場合はグローバル登録になり、反映まで少し時間がかかることがあります

4. BOT を起動します

```powershell
npm start
```

## Discord Developer Portal 側で必要な設定

- Privileged Gateway Intents の `MESSAGE CONTENT INTENT` を有効化
- ボイス接続権限、メッセージ送信権限、添付ファイル送信権限を BOT に付与

## コマンド

- `/play <query>`
- `/podcast <query>`
- `/skip`
- `/pause`
- `/resume`
- `/stop`
- `/queue`
- `/shuffle`
- `/loop`
- `/remove <number>`
- `/clear`
- `/np`
- `/help`
- `!play <URL / 曲名>`
- `!podcast <Spotify episode URL / 検索語>`
- `!skip`
- `!pause`
- `!resume`
- `!stop`
- `!queue`
- `!shuffle`
- `!loop`
- `!remove <番号>`
- `!clear`
- `!np`
- `!help`

## 補足

- スラッシュコマンドと `!` コマンドは両方使えます。
- `!play` に Spotify プレイリストを渡すと、全曲を順番に追加します。
- Spotify プレイリストは100曲を超えていても順に読み込めます。
- `!podcast` は Spotify エピソードを検索し、プレビューがある場合だけ MP3 を送信します。
