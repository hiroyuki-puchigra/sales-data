import { sheetsClient, sheetId } from "./google";

export type Cell = string | number | boolean;
export type Row = Record<string, Cell>;

/** 売上・経費で共通の列（仕様書の列＋取り込み管理用の列） */
const COMMON_COLUMNS = [
  "id",
  "entity",
  "source",
  "invoice_no",
  "issue_date",
  "month",
  "client_raw",
  "client_id",
  "project",
  "amount_ex_tax",
  "tax",
  "amount_in_tax",
  "is_internal",
  "needs_review",
  "file_url",
  // ここから下は取り込み管理用
  "review_reason",
  "confidence",
  "file_name",
  "modified_time",
  "imported_at",
] as const;

export const SHEETS = {
  /**
   * duplicate_of：個人の売上PDFが freee の請求書と同じものなら、その freee 側の id（例：freee:123）。
   * exclude_reason：集計から外す理由（例：請求日が対象の年より前）。
   * どちらかに値が入っている行は集計から除く。行自体は残しておき、次回同じPDFを読み直さないようにする。
   * lines：請求書の明細（JSON）。pass_through_ex_tax：明細のうち立て替えた実費の税抜合計（集計で売上から引く）。
   * pass_through_note：実費とみなした明細。どちらも「実費ルール」シートから付け直す（pass-through.ts）。
   */
  sales: {
    title: "売上",
    columns: [...COMMON_COLUMNS, "duplicate_of", "exclude_reason", "pass_through_ex_tax", "pass_through_note", "lines"],
  },
  expense: {
    title: "経費",
    columns: [...COMMON_COLUMNS, "vendor", "category", "allocation"],
  },
  clients: {
    title: "クライアントマスタ",
    columns: ["client_id", "表示名", "名寄せキー", "表示色", "備考"],
  },
  /**
   * 経費の振り分けの既定値（取引先ごと）。名寄せキー：同じ取引先の別の表記（カンマ区切り）。
   * 既定のallocation：複数のクライアントに分けるときの配分（経費シートの allocation と同じJSON）。
   */
  vendorRules: {
    title: "取引先ルール",
    columns: ["vendor", "既定のcategory", "既定のclient_id", "最終更新日", "名寄せキー", "既定のallocation"],
  },
  /** 売上から外す立て替え実費の見分け方。明細の内容にキーワードが含まれていれば実費とみなす */
  passThroughRules: {
    title: "実費ルール",
    columns: ["キーワード", "備考"],
  },
  log: {
    title: "取込ログ",
    columns: ["実行日時", "種別", "ファイル", "結果", "エラー内容"],
  },
  /** アプリの設定値（freeeのトークンなど）。key を先頭列にして upsertRows で更新する */
  settings: {
    title: "設定",
    columns: ["key", "value", "更新日時"],
  },
} as const;

export type SheetKey = keyof typeof SHEETS;

/**
 * Sheets API の呼び出しを、上限（429 Quota exceeded）や一時的なエラー（5xx）のときだけ待ってやり直す。
 * 読み取りの上限は「1分あたり」なので、最長で1分ほど待てば通る。
 */
export async function withRetry<T>(fn: () => Promise<T>, label = "Sheets API"): Promise<T> {
  const waits = [2, 4, 8, 16, 30]; // 秒（合計60秒）
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const err = e as { code?: number | string; status?: number; response?: { status?: number } };
      const status = Number(err.response?.status ?? err.status ?? err.code);
      const retryable = status === 429 || (status >= 500 && status < 600);
      if (!retryable || attempt >= waits.length) throw e;
      const wait = waits[attempt] * 1000 + Math.floor(Math.random() * 1000);
      console.warn(`${label}：${status} のため ${Math.round(wait / 1000)}秒待ってやり直します（${attempt + 1}回目）`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

const colLetter = (n: number) => {
  let s = "";
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** 足りないシートを作り、1行目に見出しを書く */
export async function ensureSheets(): Promise<void> {
  const api = sheetsClient();
  const spreadsheetId = sheetId();
  const meta = await withRetry(() => api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties.title" }));
  const existing = new Set(meta.data.sheets?.map((s) => s.properties?.title));

  const missing = Object.values(SHEETS).filter((s) => !existing.has(s.title));
  if (missing.length > 0) {
    await withRetry(() => api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: missing.map((s) => ({
          addSheet: { properties: { title: s.title, gridProperties: { frozenRowCount: 1 } } },
        })),
      },
    }));
  }

  // 見出しは毎回そろえる（列を足したときに既存シートにも反映される）
  await withRetry(() => api.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: Object.values(SHEETS).map((s) => ({
        range: `'${s.title}'!A1:${colLetter(s.columns.length - 1)}1`,
        values: [[...s.columns]],
      })),
    },
  }));
}

/** 1枚のシートの見出しだけをそろえる（書き込み1回。読み取りはしない） */
export async function ensureHeader(key: SheetKey): Promise<void> {
  const { title, columns } = SHEETS[key];
  await withRetry(() =>
    sheetsClient().spreadsheets.values.update({
      spreadsheetId: sheetId(),
      range: `'${title}'!A1:${colLetter(columns.length - 1)}1`,
      valueInputOption: "RAW",
      requestBody: { values: [[...columns]] },
    }),
  );
}

export type Table = {
  key: SheetKey;
  rows: Row[];
  /** 行データの id 列 → シート上の行番号（1始まり） */
  rowNumberById: Map<string, number>;
};

function toTable(key: SheetKey, values: unknown[][]): Table {
  const { columns } = SHEETS[key];
  const rows: Row[] = [];
  const rowNumberById = new Map<string, number>();
  values.forEach((values, i) => {
    const row: Row = {};
    columns.forEach((c, j) => (row[c] = (values[j] as Cell) ?? ""));
    rows.push(row);
    const id = String(row[columns[0]] ?? "");
    if (id) rowNumberById.set(id, i + 2);
  });
  return { key, rows, rowNumberById };
}

/**
 * 複数のシートを、1回のリクエスト（values.batchGet）で読む。
 * Sheets API の読み取りの上限（1分あたりの回数）は、シートの枚数ではなくリクエストの回数で数えられる。
 */
export async function readTables<K extends SheetKey>(keys: K[]): Promise<Record<K, Table>> {
  const unique = [...new Set(keys)];
  // 開発中だけ、読み取りの回数を確かめられるようにログを出す（上限は1分あたり60回ほど）
  if (process.env.NODE_ENV === "development") console.log(`[sheets] 読み取り：${unique.map((k) => SHEETS[k].title).join("・")}`);
  const res = await withRetry(() =>
    sheetsClient().spreadsheets.values.batchGet({
      spreadsheetId: sheetId(),
      ranges: unique.map((k) => `'${SHEETS[k].title}'!A2:${colLetter(SHEETS[k].columns.length - 1)}`),
      valueRenderOption: "UNFORMATTED_VALUE",
    }),
  );
  const ranges = res.data.valueRanges ?? [];
  const out = {} as Record<K, Table>;
  unique.forEach((k, i) => (out[k] = toTable(k, (ranges[i]?.values ?? []) as unknown[][])));
  return out;
}

export async function readTable(key: SheetKey): Promise<Table> {
  return (await readTables([key]))[key];
}

const toValues = (key: SheetKey, row: Row): Cell[] =>
  SHEETS[key].columns.map((c) => row[c] ?? "");

/**
 * 先頭列（id）をキーに上書きまたは追加する。
 * 既存行のうち updatePreserve に挙げた列は、シート上の値を残す（人が手で直した値を消さないため）。
 */
export async function upsertRows(
  table: Table,
  rows: Row[],
  updatePreserve: string[] = [],
): Promise<void> {
  if (rows.length === 0) return;
  const { title, columns } = SHEETS[table.key];
  const api = sheetsClient();
  const spreadsheetId = sheetId();
  const lastCol = colLetter(columns.length - 1);

  const updates: { range: string; values: Cell[][] }[] = [];
  const appends: Cell[][] = [];
  for (const row of rows) {
    const id = String(row[columns[0]]);
    const rowNumber = table.rowNumberById.get(id);
    if (rowNumber) {
      const current = table.rows[rowNumber - 2];
      const merged = { ...row };
      for (const c of updatePreserve) if (current[c] !== "" && current[c] != null) merged[c] = current[c];
      updates.push({ range: `'${title}'!A${rowNumber}:${lastCol}${rowNumber}`, values: [toValues(table.key, merged)] });
      table.rows[rowNumber - 2] = merged;
    } else {
      appends.push(toValues(table.key, row));
      table.rows.push(row);
      table.rowNumberById.set(id, table.rows.length + 1);
    }
  }

  if (updates.length > 0) {
    await withRetry(() => api.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "RAW", data: updates },
    }));
  }
  if (appends.length > 0) {
    await withRetry(() => api.spreadsheets.values.append({
      spreadsheetId,
      range: `'${title}'!A1`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: appends },
    }));
  }
}

export async function appendRows(key: SheetKey, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  await withRetry(() => sheetsClient().spreadsheets.values.append({
    spreadsheetId: sheetId(),
    range: `'${SHEETS[key].title}'!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows.map((r) => toValues(key, r)) },
  }));
}

/** id（先頭列）で指定した行をシートから削除し、table を読み直した状態に更新する */
export async function deleteRowsById(table: Table, ids: string[]): Promise<void> {
  const rowNumbers = ids
    .map((id) => table.rowNumberById.get(id))
    .filter((n): n is number => n !== undefined)
    .sort((a, b) => b - a); // 下の行から消して、上の行の番号がずれないようにする
  if (rowNumbers.length === 0) return;

  const api = sheetsClient();
  const spreadsheetId = sheetId();
  const { title } = SHEETS[table.key];
  const meta = await withRetry(() => api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties(sheetId,title)" }));
  const gid = meta.data.sheets?.find((s) => s.properties?.title === title)?.properties?.sheetId;
  if (gid == null) throw new Error(`シート「${title}」が見つかりません`);

  await withRetry(() => api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: rowNumbers.map((n) => ({
        deleteDimension: { range: { sheetId: gid, dimension: "ROWS", startIndex: n - 1, endIndex: n } },
      })),
    },
  }));

  const fresh = await readTable(table.key);
  table.rows = fresh.rows;
  table.rowNumberById = fresh.rowNumberById;
}
