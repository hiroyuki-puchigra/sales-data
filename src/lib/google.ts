import { GoogleAuth } from "google-auth-library";
import { drive, type drive_v3 } from "@googleapis/drive";
import { sheets, type sheets_v4 } from "@googleapis/sheets";

let auth: GoogleAuth | undefined;

function getAuth(): GoogleAuth {
  if (auth) return auth;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON が設定されていません");
  auth = new GoogleAuth({
    credentials: JSON.parse(raw),
    scopes: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/spreadsheets",
    ],
  });
  return auth;
}

export function driveClient(): drive_v3.Drive {
  return drive({ version: "v3", auth: getAuth() });
}

export function sheetsClient(): sheets_v4.Sheets {
  return sheets({ version: "v4", auth: getAuth() });
}

export function sheetId(): string {
  const id = process.env.SHEET_ID;
  if (!id) throw new Error("SHEET_ID が設定されていません");
  return id;
}
