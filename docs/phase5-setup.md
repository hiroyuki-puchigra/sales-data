# Phase 5：ログインと公開の準備（本人の作業）

秘密の値は、本人が入力します（チャットには貼らないでください）。

## 1. ログイン用のキーを作る（Google Cloud）

Sheets の読み書きに使っているのと同じ Google Cloud のプロジェクトで作業します。

1. Google Cloud コンソールで「API とサービス」→「OAuth 同意画面」（Google Auth Platform）を開く
   - ユーザーの種類：**外部**
   - アプリ名：売上・粗利ダッシュボード、サポートのメール：本人のアドレス
   - スコープは追加しなくてよい（メールアドレスとプロフィールだけ使う）
   - 公開ステータスが「テスト」のままなら、**テストユーザー**に puchigra.kato@gmail.com と i.173.pqt@gmail.com を追加する
2. 「認証情報」→「認証情報を作成」→「OAuth クライアント ID」
   - アプリケーションの種類：**ウェブ アプリケーション**
   - 承認済みのリダイレクト URI：
     - `http://localhost:3000/api/auth/callback/google`（手元用）
     - `https://（Vercel のドメイン）/api/auth/callback/google`（公開後に追加）
3. 表示される「クライアント ID」と「クライアント シークレット」を控える

## 2. `.env.local` に足す（手元で動かすため）

```
AUTH_SECRET=（下のコマンドで作ったランダムな文字列）
AUTH_GOOGLE_ID=（クライアント ID）
AUTH_GOOGLE_SECRET=（クライアント シークレット）
ALLOWED_EMAILS=puchigra.kato@gmail.com,i.173.pqt@gmail.com
CRON_SECRET=（AUTH_SECRET とは別の、ランダムな文字列）
```

ランダムな文字列は、ターミナルで次を実行すると作れます（実行するたびに別の値が出ます）。

```bash
openssl rand -base64 32
```

入れたら開発サーバーを再起動して、http://localhost:3000 で「Googleでログイン」を試します。

## 3. Vercel に公開する

1. Vercel で GitHub の `sales-data` リポジトリを取り込む（Import Project）
2. 「Environment Variables」に、`.env.local` と同じ項目を全部入れる
   - `GOOGLE_SERVICE_ACCOUNT_JSON`・`SHEET_ID`・`DRIVE_*`・`FREEE_*`・`ANTHROPIC_API_KEY` も必要
   - `FREEE_REFRESH_TOKEN` は、スプレッドシートの「設定」シートに新しいものがあれば不要
3. デプロイしたら、Vercel のドメインを Google Cloud のリダイレクト URI に追加する（1-2）
4. 本番の URL でログインし、ダッシュボードの数字が手元と同じかを確かめる

## 毎日の自動同期

- `vercel.json` で、毎日 日本時間 3:00 ごろに `/api/sync` を呼ぶ（Hobby プランでは、その1時間のうちのどこかで動く）
- Vercel は `CRON_SECRET` を付けて呼ぶ。`CRON_SECRET` がないと、同期は動かない（401）

## Vercel のプランで確かめること

- Hobby（無料）は、規約で個人の非商用利用に限られている。仕事で使うなら Pro が必要になる可能性が高い
- Cron の回数・時刻の精度、関数の実行時間の上限（同期は最大 300 秒を使う）
