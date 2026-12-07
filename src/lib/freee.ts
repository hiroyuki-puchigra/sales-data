/**
 * freee API の OAuth2（認可コード方式）とトークン管理。
 *
 * - 初回：/api/freee/auth → freeeで許可 → /api/freee/callback でトークンを受け取り、「設定」シートに保存する
 * - 以降：アクセストークン（有効6時間）が切れたら、リフレッシュトークンで取り直す
 * - freeeのリフレッシュトークンは使うたびに新しいものに変わる（古いものは使えなくなる）ので、
 *   取り直したら必ず新しいリフレッシュトークンを保存する
 */
import { ensureSheets, readTable, upsertRows } from "./sheets";

const AUTHORIZE_URL = "https://accounts.secure.freee.co.jp/public_api/authorize";
const TOKEN_URL = "https://accounts.secure.freee.co.jp/public_api/token";
export const FREEE_API_BASE = "https://api.freee.co.jp";

/** 「設定」シートの key */
const KEYS = {
  refreshToken: "freee_refresh_token",
  accessToken: "freee_access_token",
  expiresAt: "freee_access_token_expires_at",
} as const;

/** 有効期限の何秒前から取り直すか */
const EXPIRY_MARGIN_SEC = 300;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} が設定されていません`);
  return v;
}

export function freeeCompanyId(): number {
  const id = Number(requireEnv("FREEE_COMPANY_ID"));
  if (!Number.isInteger(id)) throw new Error("FREEE_COMPANY_ID は数字で設定してください");
  return id;
}

/** freeeの許可画面のURL */
export function authorizeUrl(redirectUri: string, state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", requireEnv("FREEE_CLIENT_ID"));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_company");
  return url.toString();
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  company_id?: number;
};

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: requireEnv("FREEE_CLIENT_ID"),
      client_secret: requireEnv("FREEE_CLIENT_SECRET"),
      ...params,
    }),
  });
  if (!res.ok) {
    // 応答本文にトークンは含まれない（エラー時）が、念のためエラー名だけを出す
    const body = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
    throw new Error(`freeeのトークン取得に失敗しました（${res.status} ${body.error ?? ""} ${body.error_description ?? ""}）`);
  }
  return (await res.json()) as TokenResponse;
}

/**
 * 取り出したアクセストークンを、期限までプロセスの中で覚えておく。
 * freee API を呼ぶたびに「設定」シートを読むと、Sheets API の読み取りの上限（1分あたり）に当たるため。
 */
let memo: { token: string; expiresAt: number } | undefined;

async function saveTokens(token: TokenResponse): Promise<void> {
  const table = await readTable("settings");
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + token.expires_in * 1000).toISOString();
  memo = { token: token.access_token, expiresAt: Date.parse(expiresAt) };
  await upsertRows(table, [
    { key: KEYS.refreshToken, value: token.refresh_token, 更新日時: now },
    { key: KEYS.accessToken, value: token.access_token, 更新日時: now },
    { key: KEYS.expiresAt, value: expiresAt, 更新日時: now },
  ]);
}

/** 認可コードをトークンに替えて保存する（初回認証） */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ companyId?: number }> {
  const token = await requestToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  await ensureSheets();
  await saveTokens(token);
  return { companyId: token.company_id };
}

/** 有効なアクセストークンを返す。切れていればリフレッシュして保存する */
export async function getAccessToken(): Promise<string> {
  if (memo && memo.expiresAt - EXPIRY_MARGIN_SEC * 1000 > Date.now()) return memo.token;
  const table = await readTable("settings");
  const get = (k: string) => String(table.rows.find((r) => r.key === k)?.value ?? "");

  const access = get(KEYS.accessToken);
  const expiresAt = Date.parse(get(KEYS.expiresAt));
  if (access && Number.isFinite(expiresAt) && expiresAt - EXPIRY_MARGIN_SEC * 1000 > Date.now()) {
    memo = { token: access, expiresAt };
    return access;
  }

  // シートに無ければ .env の FREEE_REFRESH_TOKEN を使う（シートを作り直したときの予備）
  const refresh = get(KEYS.refreshToken) || process.env.FREEE_REFRESH_TOKEN;
  if (!refresh) {
    throw new Error("freeeの認証がまだです。npm run dev で起動し、/api/freee/auth を開いて認証してください");
  }
  const token = await requestToken({ grant_type: "refresh_token", refresh_token: refresh });
  await saveTokens(token);
  return token.access_token;
}

/** freee APIを呼ぶ（GETのみ。このアプリは読み取りだけ） */
export async function freeeGet<T>(path: string, query: Record<string, string | number> = {}): Promise<T> {
  const url = new URL(path, FREEE_API_BASE);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${await getAccessToken()}`, Accept: "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`freee API ${path} が失敗しました（${res.status}）${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}
