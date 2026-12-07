/**
 * 手元から取り込みを実行する。
 *   npm run ingest -- --targets hojin_sales --limit 3
 *   npm run ingest -- --force          （読み取り済みのファイルも読み直す）
 *   npm run ingest -- --only pdf       （pdf / xlsx / image のうち指定した形式だけ）
 *   npm run ingest -- --list           （読み取らずに、ファイルの形式ごとの件数だけ表示）
 *   npm run ingest -- --lines-only     （売上の明細がまだない行だけ読み直し、明細だけ書き足す。金額は変えない）
 */
import { parseArgs } from "node:util";
import { SOURCE_KINDS, type SourceKind } from "../src/lib/extract";
import { listFilesRecursive, yearFromPath } from "../src/lib/drive";
import { readTable } from "../src/lib/sheets";
import { DEFAULT_TARGETS, inYearRange, isTargetKey, runIngest, TARGET_KEYS, TARGETS } from "../src/lib/ingest";

const { values } = parseArgs({
  options: {
    targets: { type: "string" },
    limit: { type: "string" },
    force: { type: "boolean", default: false },
    only: { type: "string" },
    list: { type: "boolean", default: false },
    "lines-only": { type: "boolean", default: false },
  },
});

const targets = values.targets
  ? values.targets.split(",").map((t) => {
      if (!isTargetKey(t)) throw new Error(`不明なターゲット: ${t}（${TARGET_KEYS.join(", ")}）`);
      return t;
    })
  : DEFAULT_TARGETS;

const only = values.only?.split(",").map((k) => {
  if (!(SOURCE_KINDS as readonly string[]).includes(k)) {
    throw new Error(`不明な形式: ${k}（${SOURCE_KINDS.join(", ")}）`);
  }
  return k as SourceKind;
});

async function list() {
  for (const t of targets) {
    if (t === "freee_sales") continue; // Driveではない
    const folderId = process.env[TARGETS[t].env];
    if (!folderId) throw new Error(`${TARGETS[t].env} が設定されていません`);
    const files = await listFilesRecursive(folderId);
    const byType = new Map<string, string[]>();
    for (const f of files) byType.set(f.mimeType, [...(byType.get(f.mimeType) ?? []), f.name]);
    console.log(`\n[${t}] ${files.length}件（読み取りの対象 ${files.filter((f) => inYearRange(t, f)).length}件）`);
    const byYear = new Map<string, number>();
    for (const f of files) byYear.set(String(yearFromPath(f.path) ?? "年なし"), (byYear.get(String(yearFromPath(f.path) ?? "年なし")) ?? 0) + 1);
    console.log(`  フォルダの年：${[...byYear].sort().map(([y, n]) => `${y} ${n}件`).join(" / ")}`);
    for (const [type, names] of byType) {
      console.log(`  ${type}: ${names.length}件（例：${names.slice(0, 3).join(" / ")}）`);
    }
    // シートに残っているが、Driveのフォルダにはもうないファイル
    const table = await readTable(TARGETS[t].docType);
    const ids = new Set(files.map((f) => `drive:${f.id}`));
    const gone = table.rows.filter((r) => r.entity === TARGETS[t].entity && String(r.id).startsWith("drive:") && !ids.has(String(r.id)));
    for (const r of gone) console.log(`  ⚠ Driveにないがシートに残っている行: ${r.file_name}（${r.month} ¥${r.amount_ex_tax}）`);
  }
}

if (values.list) {
  list().catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else runIngest({
  targets,
  limit: values.limit ? Number(values.limit) : undefined,
  force: values.force,
  only,
  linesOnly: values["lines-only"],
})
  .then((results) => {
    console.table(
      results.map((r) => ({
        target: r.target, found: r.found, skipped: r.skipped,
        imported: r.imported, needsReview: r.needsReview, removed: r.removed, errors: r.errors,
      })),
    );
    for (const r of results) {
      for (const e of r.errorDetails) console.error(`[${r.target}] ${e.file}: ${e.message}`);
    }
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
