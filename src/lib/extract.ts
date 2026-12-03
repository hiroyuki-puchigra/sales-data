import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { z } from "zod";
import { GOOGLE_SHEET, XLSX, type DriveFile } from "./drive";

const MODEL = "claude-sonnet-5-5";

export const InvoiceSchema = z.object({
  doc_type: z.enum(["sales", "expense"]),
  issuer: z.string(),
  recipient: z.string(),
  invoice_no: z.string().nullable(),
  issue_date: z.string().nullable().describe("YYYY-MM-DD。読み取れなければnull"),
  subject: z.string(),
  lines: z.array(
    z.object({
      description: z.string(),
      qty: z.number(),
      unit_price: z.number(),
      amount_ex_tax: z.number(),
    }),
  ),
  subtotal_ex_tax: z.number(),
  tax: z.number(),
  total_in_tax: z.number(),
  confidence: z.number().describe("0.0〜1.0。読み取り結果全体への確信度"),
});

export type Invoice = z.infer<typeof InvoiceSchema>;

const SYSTEM = `あなたは日本の請求書を読み取り、構造化データにする担当者です。
- 金額はすべて円の整数で、カンマや「円」は付けない。
- subtotal_ex_tax は税抜の小計、tax は消費税額、total_in_tax は税込の合計（請求金額）。
- 税込の金額しか書かれていない場合は、税率（通常10%、軽減税率8%）から税抜と消費税を計算し、confidence を下げる。
- 源泉徴収税が差し引かれている場合も、total_in_tax は源泉徴収前の税込合計にする。
- issue_date は請求日（発行日）。支払期日と取り違えない。和暦は西暦に直す。
- issuer は請求書の発行元、recipient は宛名（「御中」「様」は除く）。
- subject は件名・案件名。なければ明細から短くまとめる。
- invoice_no は請求書番号。なければ null。
- 読めない・推測した項目がある場合は confidence を 0.8 未満にする。`;

let client: Anthropic | undefined;
const anthropic = () => (client ??= new Anthropic());

/** 表示形式が日付か（引用符の中の文字や [$-411] のような指定は除いて、年月日の記号があるか見る） */
export function isDateFormat(numFmt: string | undefined): boolean {
  if (!numFmt) return false;
  const bare = numFmt
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "")
    .replace(/general/gi, "")
    .replace(/E[+-]/g, "");
  // m は「月」と「分」の両方に使われるので、時刻の記号（h・s）がなければ月とみなす
  return /[ydge]/i.test(bare) || (/m/i.test(bare) && !/[hs]/i.test(bare));
}

/** Excelの日付の通し番号を YYYY-MM-DD にする */
export function serialToDate(serial: number, date1904 = false): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.round(serial * 86400000)).toISOString().slice(0, 10);
}

/**
 * セルの値を文字にする（exceljsの cell.text は結果が空の数式などで例外になるため自前で変換する）。
 * 日付の表示形式のセルが通し番号（46265 など）のまま入っていることがあるので、日付に直す。
 */
function cellText(cell: ExcelJS.Cell, date1904: boolean): string {
  const v = cell.value as unknown;
  const dateCell = isDateFormat(cell.numFmt);
  const fmt = (x: unknown): string => {
    if (x == null) return "";
    if (x instanceof Date) return x.toISOString().slice(0, 10);
    if (typeof x === "number" && dateCell && x > 0 && x < 2958466) return serialToDate(x, date1904);
    if (typeof x !== "object") return String(x);
    const o = x as Record<string, unknown>;
    if (Array.isArray(o.richText)) return o.richText.map((r: { text?: string }) => r.text ?? "").join("");
    if ("result" in o) return fmt(o.result);
    if ("formula" in o || "sharedFormula" in o) return "";
    if ("text" in o) return fmt(o.text);
    if ("error" in o) return String(o.error);
    return "";
  };
  return fmt(v);
}

/**
 * 日本語版Excelの組み込み日付形式（numFmtId 27〜36・50〜58。例：31 = yyyy"年"m"月"d"日"）を、
 * exceljsが日付と認識できる 14 に置き換える。exceljsはこれらの番号を知らず、表示形式を空として扱うため。
 */
async function normalizeJapaneseDateFormats(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  const styles = zip.file("xl/styles.xml");
  if (!styles) return buf;
  const xml = await styles.async("string");
  const fixed = xml.replace(/numFmtId="(\d+)"/g, (m, id) => {
    const n = Number(id);
    return (n >= 27 && n <= 36) || (n >= 50 && n <= 58) ? 'numFmtId="14"' : m;
  });
  if (fixed === xml) return buf;
  zip.file("xl/styles.xml", fixed);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** xlsxをシートごとのタブ区切りテキストにする */
export async function xlsxToText(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await normalizeJapaneseDateFormats(buf)) as unknown as ArrayBuffer);
  const date1904 = Boolean((wb.properties as { date1904?: boolean }).date1904);
  const parts: string[] = [];
  wb.eachSheet((ws) => {
    const lines: string[] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell) => cells.push(cellText(cell, date1904).replace(/\s+/g, " ").trim()));
      const line = cells.join("\t").replace(/\t+$/, "");
      if (line.trim()) lines.push(line);
    });
    if (lines.length > 0) parts.push(`## シート: ${ws.name}\n${lines.join("\n")}`);
  });
  return parts.join("\n\n");
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

export const SOURCE_KINDS = ["pdf", "xlsx", "image"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export function sourceKind(file: DriveFile): SourceKind | null {
  if (file.mimeType === "application/pdf") return "pdf";
  if (file.mimeType === XLSX || file.mimeType === GOOGLE_SHEET) return "xlsx";
  if ((IMAGE_TYPES as readonly string[]).includes(file.mimeType)) return "image";
  return null;
}

export async function extractInvoice(
  file: DriveFile,
  body: Buffer,
  hint: { entityName: string; docType: "sales" | "expense" },
): Promise<Invoice> {
  const kind = sourceKind(file);
  if (!kind) throw new Error(`未対応のファイル形式です: ${file.mimeType}`);

  const docTypeLabel = hint.docType === "sales" ? "売上請求書（当社が発行したもの）" : "経費請求書（当社が受け取ったもの）";
  const instruction = `ファイル名：${file.name}
このファイルは「${hint.entityName}」の${docTypeLabel}のフォルダに入っていました。
請求書の内容を読み取ってください。`;

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (kind === "pdf") {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: body.toString("base64") },
    });
  } else if (kind === "image") {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: file.mimeType as (typeof IMAGE_TYPES)[number],
        data: body.toString("base64"),
      },
    });
  } else {
    content.push({ type: "text", text: `<xlsx>\n${await xlsxToText(body)}\n</xlsx>` });
  }
  content.push({ type: "text", text: instruction });

  const response = await anthropic().beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(InvoiceSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error(`読み取りを断られました（${response.stop_details?.category ?? "理由不明"}）`);
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("出力が上限に達しました");
  }
  if (!response.parsed_output) throw new Error("読み取り結果をJSONとして解釈できませんでした");
  return response.parsed_output;
}
