/**
 * Driveの1ファイルを、Claudeに渡すときと同じ形で表示する（読み取り結果の確認用）。
 *   npm run inspect -- <DriveのファイルID>
 *   npm run inspect -- <DriveのファイルID> --save <保存先>   （元のファイルも保存する）
 * xlsx・Googleスプレッドシートはテキストに変換した内容を、それ以外は情報だけを表示する。
 */
import { driveClient } from "../src/lib/google";
import { downloadFile, type DriveFile } from "../src/lib/drive";
import ExcelJS from "exceljs";
import { writeFileSync } from "node:fs";
import { sourceKind, xlsxToText } from "../src/lib/extract";

async function main() {
  const id = process.argv[2];
  if (!id) throw new Error("DriveのファイルIDを指定してください");
  const res = await driveClient().files.get({
    fileId: id,
    fields: "id, name, mimeType, modifiedTime, webViewLink, parents",
    supportsAllDrives: true,
  });
  const f = res.data;
  const file: DriveFile = {
    id: f.id!, name: f.name!, mimeType: f.mimeType!, modifiedTime: f.modifiedTime ?? "",
    webViewLink: f.webViewLink ?? "", path: [],
  };
  console.log(`名前: ${file.name}\n形式: ${file.mimeType}\n更新: ${file.modifiedTime}\nリンク: ${file.webViewLink}\n`);
  if (sourceKind(file) !== "xlsx") return;
  const body = await downloadFile(file);
  const saveAt = process.argv.indexOf("--save");
  if (saveAt > 0 && process.argv[saveAt + 1]) writeFileSync(process.argv[saveAt + 1], body);
  console.log(await xlsxToText(body));

  // 日付の通し番号らしい数値（1990〜2060年の範囲）のセルを、表示形式つきで一覧にする
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(body as unknown as ArrayBuffer);
  console.log("\n## 日付の通し番号らしいセル");
  wb.eachSheet((ws) =>
    ws.eachRow((row) =>
      row.eachCell((cell) => {
        const v = cell.value as unknown;
        const n = typeof v === "number" ? v : (v as { result?: unknown })?.result;
        if (typeof n === "number" && n >= 32874 && n <= 58441) {
          console.log(`${ws.name}!${cell.address} 値=${JSON.stringify(v)} 表示形式=${JSON.stringify(cell.numFmt ?? null)} 型=${cell.type}`);
        }
      }),
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
