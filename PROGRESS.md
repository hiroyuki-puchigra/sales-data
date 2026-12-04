# 進捗メモ

作業を再開するときは、まずこのファイルと [SPEC.md](SPEC.md) を読む。
最終更新：2026-12-04

## 現在地

- **Phase 1（取り込み基盤）：完了**
- **Phase 2（freee連携）：完了**（2026-12-04）。freeeと個人の売上PDF（2025年以降）を取り込み、重複を除き、月合計を本人が突き合わせた
- **次は Phase 3（集計とダッシュボード）**：まだ始めていない

GitHub：`hiroyuki-puchigra/sales-data`（非公開）の `main`。Phase 1 まではプッシュ済み。**2026-12-04 の Phase 2 の作業はまだコミットしていない**。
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
npm run ingest                              # 取り込み（freee→個人の売上PDF→法人の売上・経費→個人の経費の順）
npm run ingest -- --targets kojin_expense   # 対象を絞る
npm run ingest -- --limit 3 --only pdf      # 件数・形式を絞って試す
npm run ingest -- --force                   # 読み取り済みも読み直す
npm run ingest -- --list                    # 読み取らず、ファイル数とDriveから消えた行だけ見る
npm run show -- sales 20                    # シートの中身を見る（sales / expense / clients / log など）
npm run inspect -- <fileId>                 # xlsxがClaudeにどう見えているか確認
npm run confirm -- sales 2025_11.xlsx       # 人が確認した行の「要確認」を外す
npm run monthly                             # 売上の月ごとの合計（freeeと重複したPDFは除く）
npm run monthly -- 個人 2026-10             # その月の明細も出す
npm run freee:invoices                      # freeeの請求書を数件だけ見る
npm run freee:check                         # freeeとつながっているか確認（トークンが切れていれば更新）
npm run typecheck
```

- freeeを認証し直すとき：`npm run dev` で起動し、ブラウザで `http://localhost:3000/api/freee/auth` を開く（本番では使えないようにしてある）。

- 秘密情報は `.env.local` にだけ入っている（コミットしない）。ひな形は `.env.example`。
- ターゲットは `freee_sales` / `kojin_sales` / `hojin_sales` / `hojin_expense` / `kojin_expense`。既定ではすべて。
- `kojin_sales` は2025年以降のフォルダだけ読む（`TARGETS.kojin_sales.sinceYear`）。`--list` でフォルダの年ごとの件数が見られる。
- 請求日が2025年より前の行は、売上シートの `exclude_reason` に理由を入れて集計から外す。

## 主なファイル

- `src/lib/drive.ts`：Driveの一覧とダウンロード
- `src/lib/extract.ts`：Claudeでの読み取り、xlsxのテキスト化
- `src/lib/sheets.ts`：シートの定義と読み書き
- `src/lib/clients.ts`：宛名の名寄せ、内部取引の判定
- `src/lib/ingest.ts`：取り込みの本体
- `src/lib/freee.ts`：freeeのOAuth、トークンの保存と自動更新、API呼び出し（GETのみ）
- `src/lib/freee-ingest.ts`：freee請求書（`/iv/invoices`）の取り込み、請求書番号の対応表
- `src/app/api/freee/auth`・`callback`：freeeの初回認証・再認証用
- `src/app/api/sync/route.ts`：Cron・「今すぐ同期」用のAPI（`CRON_SECRET` で保護）
- `scripts/`：上のコマンドの中身

## freee連携の状態（2026-12-04）

- freeeアプリは作成済み。権限は参照のみ（[会計] 見積書・納品書・請求書…、[会計] 事業所、[請求書] 請求書）。コールバックURLは `http://localhost:3000/api/freee/callback`。
- 事業所：プチグラフィックス（12874549）。このfreeeアカウントに法人の事業所はない。
- トークンはスプレッドシートの「設定」シート（`freee_refresh_token` など）に保存している。freeeのリフレッシュトークンは使うたびに変わるので、更新のたびに保存し直す。シートを共有するときは注意。
- `FREEE_REFRESH_TOKEN`（.env）は、設定シートが空のときの予備としてだけ使う。
- 請求書は freee請求書（`/iv/invoices`）に入っている。freee会計側（`/api/1/invoices`）は0件。
- freeeの請求書は2026年10月から（番号 `INV-0000000001`〜）。29件のうち取り消し済み3件は取り込まない。
  - 取り込み結果：2026-10 14件 税抜¥1,184,600 / 2026-11 12件 税抜¥667,600
  - 取り消されたり削除されたりした請求書の行は、次の取り込みで消す。
- 個人の売上PDFは freee 導入前のもので、ファイル名の数字（例：`529.pdf`）がそのまま請求書番号。
- 重複の扱い：個人の売上PDFの請求書番号が freee と同じなら、売上シートの `duplicate_of` 列に freee 側の id を入れる。行は残す（次回同じPDFを読み直さないため）。**Phase 3の集計では `duplicate_of` か `exclude_reason` が入っている行を除くこと。**（`npm run monthly` も同じ規則）

## Phase 2 でやったこと

1. ~~`.env.local` に freee の接続情報を入れる~~（済）
2. ~~OAuth2で初回認証し、リフレッシュトークンを保存・自動更新する仕組みを作る~~（済）
3. ~~freee請求書APIで個人の売上を取得し、`freee:{id}` として売上シートに書く~~（済）
4. ~~個人の売上PDF（`kojin_sales`）を取り込む~~（済。2025年以降のフォルダの373件、要確認0、エラー0）
   - freeeで発行した請求書のPDF 26件はすべて freee 側と番号が一致し、`duplicate_of` が入った（金額も一致）。取り消し済み3件のPDFはDriveにない。
   - 2026年10月に、freee以外の番号のPDFが2件ある（`624` ゼロタス 丸総様サイト ¥23,000、`679` つなぐ リーベスト様 ¥5,000）。本人が確認し、二重計上ではないので問題なし（2026-12-04）。
   - 2025年1月のフォルダにあった請求日2024-12-31の7件（¥233,600）は、本人の判断で集計から外した（`exclude_reason`「請求日が2025年より前」）。
   - 売上シートは全474行（法人75 / freee 26 / 個人のPDF 373、うち重複26・対象外7）。
   - クライアントマスタは C005〜C020 が自動で追加された（確認待ち）。
5. ~~実データで、月ごとの合計を手元の請求書と突き合わせる~~（済。本人が `npm run monthly -- 個人` の月合計を確認し、問題なし）
   - 2025-07 だけ端数がある（¥1,295,188）のは、ネット回線費1年分を3社に4：1：1で分けた請求（442〜444、計¥45,588）のため。読み取りの誤りではない。

## 次にやること：Phase 3（集計とダッシュボード）

- SPEC 第7章の集計ロジック、第8章のダッシュボード・クライアント別一覧・クライアント詳細。
- 売上シートの `duplicate_of` か `exclude_reason` が入っている行は集計から除く。
- 決めること：ネット回線費のような立て替え分の請求（実費）を売上に含めるか（いまは含めている）。
- クライアントマスタの C005〜C020（自動追加・確認待ち）を本人に確認してもらう。表示色もここから取る。

## 後回しにしていること

- 経費の取引先名の表記ゆれ（例：「ダブダブダブ」と「ダブダブダブ 稲葉恭平」）→ Phase 4で名寄せ
- 「同じ請求書番号が複数ある」ときに要確認にするルール（未実装）
- Vercel Hobbyプランの制約：商用利用の規約、Cronは1日1回、関数の実行時間の上限（`maxDuration = 300` が通るか）→ Phase 5で確認
- SPEC「11. 未確定事項」（法人の決算月、取り込む年数、ログインを許可するメールアドレスなど）
