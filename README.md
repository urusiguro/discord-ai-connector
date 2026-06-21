# discord-ai-connector

Valorant / LoL / Escape from Tarkov の攻略と雑談に対応する Discord Bot。
メンションで話しかけると、Anthropic Claude が攻略サイトを参照しながら回答する。

## セットアップ

```bash
npm install
```

環境変数:
- `DISCORD_BOT_TOKEN` — Discord Bot トークン
- `ANTHROPIC_API_KEY` — Anthropic API キー

## コマンド

```bash
npm start      # ビルド済みを起動
```

## Claude API に渡すメッセージの構造

Bot はチャンネルの直近の会話を **コンテキスト** として、メンション内容を **リクエスト** として分離して Claude に渡す。

### パターン1: 履歴あり（2人の人間の会話を踏まえてリクエスト）

Discord チャンネルの状態:
```
Alice: ランクいこ
Bob:   バインドだわ
Alice: @Bot 誰使えばいい？
```

Alice のリクエスト単体では「何のゲームの」「どのマップで」誰を使うか不明だが、
コンテキストから「Valorant のバインド」と特定できる。

Claude に渡される messages:
```json
[
  {
    "role": "user",
    "content": "[直近の会話コンテキスト]\nAlice: ランクいこ\nBob: バインドだわ\n\n[リクエスト]\n誰使えばいい？"
  }
]
```

### パターン2: 履歴なし（直接リクエスト）

Discord チャンネルの状態:
```
Alice: @Bot タルコフのReserveの出口教えて
```

Claude に渡される messages:
```json
[
  {
    "role": "user",
    "content": "タルコフのReserveの出口教えて"
  }
]
```
