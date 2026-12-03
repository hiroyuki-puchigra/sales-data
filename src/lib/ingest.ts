import { ClientResolver, isInternal } from "./clients";
import { downloadFile, listFilesRecursive, monthFromPath, type DriveFile } from "./drive";
import { extractInvoice, sourceKind, type Invoice, type SourceKind } from "./extract";
import { appendRows, deleteRowsById, ensureSheets, readTable, upsertRows, type Row, type Table } from "./sheets";

export const TARGETS = {
  hojin_sales: { env: "DRIVE_HOJIN_SALES", entity: "法人", entityName: "プチグラ株式会社", docType: "sales" },
  hojin_expense: { env: "DRIVE_HOJIN_EXPENSE", entity: "法人", entityName: "プチグラ株式会社", docType: "expense" },
  kojin_sales: { env: "DRIVE_KOJIN_SALES", entity: "個人", entityName: "プチグラフィックス", docType: "sales" },
  kojin_expense: { env: "DRIVE_KOJIN_EXPENSE", entity: "個人", entityName: "プチグラフィックス", docType: "expense" },
} as const;

export type TargetKey = keyof typeof TARGETS;

/**
 * 個人の売上PDFは、Phase 2でfreee APIの請求書と突き合わせるまで既定では取り込まない
 * （同じ請求書を二重に数えないため）。
 */
export const DEFAULT_TARGETS: TargetKey[] = ["hojin_sales", "hojin_expense", "kojin_expense"];

export type IngestOptions = {
  targets?: TargetKey[];
  /** 1ターゲットあたりに読み取るファイル数の上限（精度確認用） */
  limit?: number;
  /** modifiedTime が変わっていなくても読み直す */
  force?: boolean;
  /** この形式のファイルだけを対象にする（精度確認用） */
  only?: SourceKind[];
  concurrency?: number;
};

export type IngestSummary = {
  target: TargetKey;
  found: number;
  skipped: number;
  imported: number;
  needsReview: number;
  /** Driveのフォルダからなくなったため、シートから消した行の数 */
  removed: number;
  errors: number;
  /** エラーになったファイルと内容 */
  errorDetails: { file: string; message: string }[];
};

const REVIEW_CONFIDENCE = 0.8;
const FLUSH_EVERY = 10;

const now = () => new Date().toISOString();

function reviewReasons(inv: Invoice, fallbackMonth: string | null): string[] {
  const reasons: string[] = [];
  if (inv.confidence < REVIEW_CONFIDENCE) reasons.push(`確信度${inv.confidence.toFixed(2)}`);
  if (Math.abs(inv.subtotal_ex_tax + inv.tax - inv.total_in_tax) > 1) {
    reasons.push(`小計${inv.subtotal_ex_tax}+税${inv.tax}≠合計${inv.total_in_tax}`);
  }
  if (!inv.issue_date || !/^\d{4}-\d{2}-\d{2}$/.test(inv.issue_date)) {
    reasons.push(fallbackMonth ? `請求日が読めずフォルダの年月(${fallbackMonth})を使用` : "請求日が読めない");
  }
  return reasons;
}

function toRow(
  file: DriveFile,
  inv: Invoice,
  target: (typeof TARGETS)[TargetKey],
  clientId: string,
): Row {
  const fallbackMonth = monthFromPath(file.path);
  const reasons = reviewReasons(inv, fallbackMonth);
  const validDate = inv.issue_date && /^\d{4}-\d{2}-\d{2}$/.test(inv.issue_date) ? inv.issue_date : "";
  const kind = sourceKind(file)!;

  const row: Row = {
    id: `drive:${file.id}`,
    entity: target.entity,
    source: kind === "xlsx" ? "xlsx" : "pdf",
    invoice_no: inv.invoice_no ?? "",
    issue_date: validDate,
    month: validDate ? validDate.slice(0, 7) : (fallbackMonth ?? ""),
    client_raw: inv.recipient,
    client_id: clientId,
    project: inv.subject,
    amount_ex_tax: inv.subtotal_ex_tax,
    tax: inv.tax,
    amount_in_tax: inv.total_in_tax,
    is_internal: isInternal(inv.issuer, inv.recipient),
    needs_review: reasons.length > 0,
    file_url: file.webViewLink,
    review_reason: reasons.join(" / "),
    confidence: inv.confidence,
    file_name: file.name,
    modified_time: file.modifiedTime,
    imported_at: now(),
  };
  if (target.docType === "expense") {
    row.vendor = inv.issuer;
    row.category = "未分類";
    row.allocation = "";
  }
  return row;
}

/** 人がシート上で振り分け・修正した列は、読み直しても上書きしない */
const PRESERVE = {
  sales: ["client_id"],
  expense: ["client_id", "category", "allocation"],
};

async function runPool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

async function ingestTarget(
  key: TargetKey,
  tables: { sales: Table; expense: Table },
  clients: ClientResolver,
  opts: IngestOptions,
): Promise<IngestSummary> {
  const target = TARGETS[key];
  const kindLabel = `${target.entity}/${target.docType === "sales" ? "売上" : "経費"}`;
  const summary: IngestSummary = {
    target: key, found: 0, skipped: 0, imported: 0, needsReview: 0, removed: 0, errors: 0, errorDetails: [],
  };
  const logs: Row[] = [];

  const folderId = process.env[target.env];
  if (!folderId) throw new Error(`${target.env} が設定されていません`);

  const table = tables[target.docType];
  const files = await listFilesRecursive(folderId);
  summary.found = files.length;

  // Driveのフォルダからなくなったファイル（削除・移動）の行をシートから消す。
  // フォルダが空に見えるとき（共有が外れた場合など）は、全部消してしまわないよう何もしない。
  const listed = new Set(files.map((f) => `drive:${f.id}`));
  const gone = table.rows.filter(
    (r) => r.entity === target.entity && String(r.id).startsWith("drive:") && !listed.has(String(r.id)),
  );
  if (gone.length > 0 && files.length === 0) {
    logs.push({
      実行日時: now(), 種別: kindLabel, ファイル: "", 結果: "警告",
      エラー内容: `フォルダが空のため、シートの${gone.length}行を消さずに残しました（共有設定を確認してください）`,
    });
  } else if (gone.length > 0) {
    await deleteRowsById(table, gone.map((r) => String(r.id)));
    summary.removed = gone.length;
    for (const r of gone) {
      logs.push({
        実行日時: now(), 種別: kindLabel, ファイル: String(r.file_name), 結果: "削除",
        エラー内容: `Driveのフォルダにないため行を削除（${r.month} 税抜¥${r.amount_ex_tax} ${r.file_url}）`,
      });
    }
  }

  const todo = files.filter((f) => {
    if (!sourceKind(f)) {
      summary.skipped++;
      logs.push({ 実行日時: now(), 種別: kindLabel, ファイル: f.name, 結果: "スキップ", エラー内容: `未対応の形式 ${f.mimeType}` });
      return false;
    }
    if (opts.only && !opts.only.includes(sourceKind(f)!)) return false;
    if (opts.force) return true;
    const row = table.rows[(table.rowNumberById.get(`drive:${f.id}`) ?? 0) - 2];
    if (row && row.modified_time === f.modifiedTime) {
      summary.skipped++;
      return false;
    }
    return true;
  });
  const batch = opts.limit ? todo.slice(0, opts.limit) : todo;

  // 書き込みは1本ずつ順番に行う（行番号の対応がずれないように）
  let pending: Row[] = [];
  let writing: Promise<void> = Promise.resolve();
  const flush = () => {
    const rows = pending;
    pending = [];
    writing = writing.then(async () => {
      await clients.flush();
      await upsertRows(table, rows, PRESERVE[target.docType]);
    });
    return writing;
  };

  await runPool(batch, opts.concurrency ?? 3, async (file) => {
    try {
      const body = await downloadFile(file);
      const inv = await extractInvoice(file, body, { entityName: target.entityName, docType: target.docType });
      const clientId = target.docType === "sales" ? clients.resolve(inv.recipient) : "";
      const row = toRow(file, inv, target, clientId);
      pending.push(row);
      summary.imported++;
      if (row.needs_review) summary.needsReview++;
      logs.push({
        実行日時: now(),
        種別: kindLabel,
        ファイル: file.name,
        結果: row.needs_review ? "要確認" : "成功",
        エラー内容: String(row.review_reason),
      });
      if (pending.length >= FLUSH_EVERY) await flush();
    } catch (e) {
      const message =
        e instanceof Error ? (process.env.INGEST_DEBUG ? (e.stack ?? e.message) : e.message) : String(e);
      summary.errors++;
      summary.errorDetails.push({ file: file.name, message });
      logs.push({ 実行日時: now(), 種別: kindLabel, ファイル: file.name, 結果: "エラー", エラー内容: message });
    }
  });

  await flush();
  logs.push({
    実行日時: now(),
    種別: kindLabel,
    ファイル: "（集計）",
    結果: "完了",
    エラー内容: `ファイル${summary.found}件 / 取込${summary.imported}件（要確認${summary.needsReview}） / スキップ${summary.skipped}件 / 削除${summary.removed}件 / エラー${summary.errors}件`,
  });
  await appendRows("log", logs);
  return summary;
}

export async function runIngest(opts: IngestOptions = {}): Promise<IngestSummary[]> {
  await ensureSheets();
  const [sales, expense, clientTable] = await Promise.all([
    readTable("sales"),
    readTable("expense"),
    readTable("clients"),
  ]);
  const clients = new ClientResolver(clientTable);

  const results: IngestSummary[] = [];
  for (const key of opts.targets ?? DEFAULT_TARGETS) {
    try {
      results.push(await ingestTarget(key, { sales, expense }, clients, opts));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await appendRows("log", [{ 実行日時: now(), 種別: key, ファイル: "", 結果: "エラー", エラー内容: message }]);
      results.push({
        target: key, found: 0, skipped: 0, imported: 0, needsReview: 0, removed: 0, errors: 1,
        errorDetails: [{ file: "", message }],
      });
    }
  }
  return results;
}
