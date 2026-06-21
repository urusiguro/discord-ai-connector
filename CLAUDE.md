# discord-ai-connector

Valorant/LoL/EFT攻略と雑談用のDiscord bot。Anthropic APIでClaudeに接続し、メンション経由で応答する。

## 技術スタック

- TypeScript (Node.js)
- discord.js — Discord bot本体
- @anthropic-ai/sdk — Claude API (`claude-sonnet-4-6`, `max_tokens: 1024`)
- web_search / web_fetch ツールで攻略サイトを参照

## ファイル構成

- `src/index.ts` — bot本体。Discord接続、メッセージ処理、Claude API呼び出し
- `src/logger.ts` — チャットログを `logs/chat-YYYY-MM-DD.md` に記録
- `src/system-prompt.txt` — Claudeへのsystemプロンプト（ゲーム別URL構造、回答スタイル定義）

## コマンド

- `npm run dev` — ビルド+起動 (`tsc && node dist/index.js`)
- `npm run build` — ビルドのみ (`tsc`)
- `npm start` — ビルド済みのものを起動

## 開発ルール

- `.env`は読まない（設定で禁止済み）
- 機密情報（トークン、招待リンク、API鍵）をコミットしない
- `bot.pid`で多重起動を防止。起動できないときはプロセス確認
