# 進捗メモ

作業を再開するときは、まずこのファイルと [SPEC.md](SPEC.md) を読む。
最終更新：2026-12-03

## 現在地

- **Phase 1（取り込み基盤）：完了**
- **次は Phase 2（freee連携）**：まだ始めていない

GitHub：`hiroyuki-puchigra/sales-data`（非公開）の `main` に、ここまでの作業をすべてプッシュ済み。
このMacでは `gh auth login` でログイン済み。`git push` だけでプッシュできる。

## Phase 1 でできたこと

- Driveのフォルダを再帰的にたどり、PDF・xlsx・画像をClaude（`claude-sonnet-5-5`）で読み取って、スプレッドシートに書き込む。
- 同じファイルは `drive:{fileId}` で1行にまとめる。`modifiedTime` が変わったときだけ読み直す。
- Driveから消えたファイルの行は、次の取り込みで削除する（取込ログに「削除」と残す）。
- 「要確認」は、確信度0.8未満、小計＋税≠合計、請求日が読めない、のどれかで立つ。
- 未登録の宛名はクライアントマスタに `C###`（確認待ち）として自動で追加する。
- 日本語版Excelの日付形式（numFmtId 27〜36・50〜58）は、読み込む前に日付として扱える形に直している。

### 取り込み結果（2026-12-03 時点）

| シート | 行数 | 要確認 |
|---|---|---|
| 売上（法人のxlsx） | 75 | 0 |
| 経費（法人・個人） | 87 | 0 |

- クライアント：C001 ナカヨシグラフィック / C002 テル / C003 toratsuba / C004 プチグラフィックス
- 要確認だった4件（`2025_11.xlsx` テル、`2025_09_toratsuba2.pdf`、`R7年分確定申告請求書加藤様.pdf` など）は、本人が確認して「確認済み」にした。
- `2025_07_www.pdf` は中身が誤りだったため、本人がDriveから削除し、シートからも消えた。ダブダブダブの請求書は 2025年6・7・10月分がない。

## コマンド

```bash
npm run ingest                              # 取り込み（法人の売上・法人の経費・個人の経費）
npm run ingest -- --targets kojin_expense   # 対象を絞る
npm run ingest -- --limit 3 --only pdf      # 件数・形式を絞って試す
npm run ingest -- --force                   # 読み取り済みも読み直す
npm run ingest -- --list                    # 読み取らず、ファイル数とDriveから消えた行だけ見る
npm run show -- sales 20                    # シートの中身を見る（sales / expense / clients / log など）
npm run inspect -- <fileId>                 # xlsxがClaudeにどう見えているか確認
npm run confirm -- sales 2025_11.xlsx       # 人が確認した行の「要確認」を外す
npm run typecheck
```

- 秘密情報は `.env.local` にだけ入っている（コミットしない）。ひな形は `.env.example`。
- 個人の売上（`kojin_sales`）は、Phase 2でfreeeと重複を除くまで、既定では取り込まない。

## 主なファイル

- `src/lib/drive.ts`：Driveの一覧とダウンロード
- `src/lib/extract.ts`：Claudeでの読み取り、xlsxのテキスト化
- `src/lib/sheets.ts`：シートの定義と読み書き
- `src/lib/clients.ts`：宛名の名寄せ、内部取引の判定
- `src/lib/ingest.ts`：取り込みの本体
- `src/app/api/sync/route.ts`：Cron・「今すぐ同期」用のAPI（`CRON_SECRET` で保護）
- `scripts/`：上のコマンドの中身

## 次にやること：Phase 2（freee連携）

1. 本人が `.env.local` に `FREEE_CLIENT_ID` / `FREEE_CLIENT_SECRET` / `FREEE_COMPANY_ID` を入れる（チャットには貼らない）。
2. OAuth2で初回認証し、リフレッシュトークンを保存・自動更新する仕組みを作る。
3. freee請求書APIで個人の売上を取得し、`freee:{id}` として売上シートに書く。
4. 個人の売上PDF（`kojin_sales`）のうち、freeeと同じ請求書番号のものはスキップして取り込む。
   - 注意：個人の売上PDFのファイル名は `529.pdf` のような形で、SPECにある「{宛名}御中_…_{請求書番号}.pdf」になっていない。
5. 実データで、月ごとの合計を手元の請求書と突き合わせる。

## 後回しにしていること

- 経費の取引先名の表記ゆれ（例：「ダブダブダブ」と「ダブダブダブ 稲葉恭平」）→ Phase 4で名寄せ
- 「同じ請求書番号が複数ある」ときに要確認にするルール（未実装）
- Vercel Hobbyプランの制約：商用利用の規約、Cronは1日1回、関数の実行時間の上限（`maxDuration = 300` が通るか）→ Phase 5で確認
- SPEC「11. 未確定事項」（法人の決算月、取り込む年数、ログインを許可するメールアドレスなど）
