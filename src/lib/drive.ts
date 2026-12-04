import { driveClient } from "./google";

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink: string;
  /** ルートフォルダからのフォルダ名の並び（例：["2025", "04"]） */
  path: string[];
};

const FOLDER = "application/vnd.google-apps.folder";
export const GOOGLE_SHEET = "application/vnd.google-apps.spreadsheet";
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * フォルダ配下のファイルを再帰的に取得する。
 * Drive API v3 の検索では `ancestors` を使えないため、フォルダを幅優先でたどる。
 */
export async function listFilesRecursive(rootId: string): Promise<DriveFile[]> {
  const drive = driveClient();
  const result: DriveFile[] = [];
  const queue: { id: string; path: string[] }[] = [{ id: rootId, path: [] }];

  while (queue.length > 0) {
    const folder = queue.shift()!;
    let pageToken: string | undefined;
    do {
      const res = await drive.files.list({
        q: `'${folder.id}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink)",
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      for (const f of res.data.files ?? []) {
        if (!f.id || !f.name || !f.mimeType) continue;
        if (f.mimeType === FOLDER) {
          queue.push({ id: f.id, path: [...folder.path, f.name] });
        } else {
          result.push({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            modifiedTime: f.modifiedTime ?? "",
            webViewLink: f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`,
            path: folder.path,
          });
        }
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
  }
  return result;
}

/** ファイル本体を取得する。Googleスプレッドシートはxlsxに書き出す */
export async function downloadFile(file: DriveFile): Promise<Buffer> {
  const drive = driveClient();
  if (file.mimeType === GOOGLE_SHEET) {
    const res = await drive.files.export(
      { fileId: file.id, mimeType: XLSX },
      { responseType: "arraybuffer" },
    );
    return Buffer.from(res.data as ArrayBuffer);
  }
  const res = await drive.files.get(
    { fileId: file.id, alt: "media", supportsAllDrives: true },
    { responseType: "arraybuffer" },
  );
  return Buffer.from(res.data as ArrayBuffer);
}

/** フォルダ名から年月を推定する（読み取り失敗時の参考用） */
/** フォルダ名から年を取り出す（{年}/{月}/ の構成を前提とする） */
export function yearFromPath(path: string[]): number | null {
  const year = path.find((p) => /^\d{4}/.test(p))?.match(/^(\d{4})/)?.[1];
  return year ? Number(year) : null;
}

export function monthFromPath(path: string[]): string | null {
  const year = path.find((p) => /^\d{4}/.test(p))?.match(/^(\d{4})/)?.[1];
  if (!year) return null;
  const after = path.slice(path.findIndex((p) => p.startsWith(year)) + 1);
  const m = after.map((p) => p.match(/^(\d{1,2})/)?.[1]).find(Boolean);
  if (!m || Number(m) < 1 || Number(m) > 12) return null;
  return `${year}-${m.padStart(2, "0")}`;
}
