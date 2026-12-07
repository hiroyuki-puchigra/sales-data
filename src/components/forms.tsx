"use client";

import { useActionState, useState, useTransition } from "react";
import {
  saveAssignment, saveClient, saveClientMerge, saveVendorMerge, syncNow,
  type ActionResult, type SyncResult,
} from "@/app/actions";

type ClientOption = { id: string; name: string };

const input = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";
const button =
  "rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-wait disabled:opacity-50";
const subtle = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";

function Message({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  return (
    <p role="status" className={`text-xs ${state.ok ? "text-emerald-700" : "text-rose-700"}`}>
      {state.message}
    </p>
  );
}

const CATEGORY_HELP: Record<string, string> = {
  原価: "クライアントにひも付く外注費など。クライアント別の粗利から引く",
  共通費: "加盟費・サブスクなど。クライアントには分けず、全体の「粗利−共通費」で引く",
  未分類: "あとで決める",
};

/**
 * 経費の振り分けフォーム。ids が複数なら、その全部に同じ設定を当てる（取引先ごとのまとめて設定）。
 * 原価なら、クライアントを1社、または割合を付けて複数社に分けられる。
 */
export function AssignForm({
  ids, clients, defaults, needsReview = false, submitLabel = "保存",
}: {
  ids: string[];
  clients: ClientOption[];
  defaults: { category: string; allocation: { clientId: string; ratio: number }[] };
  needsReview?: boolean;
  submitLabel?: string;
}) {
  const [state, action, pending] = useActionState(saveAssignment, null);
  const [category, setCategory] = useState(defaults.category === "未分類" ? "" : defaults.category);
  const [rows, setRows] = useState(
    defaults.allocation.length
      ? defaults.allocation.map((a) => ({ clientId: a.clientId, ratio: String(Math.round(a.ratio * 100)) }))
      : [{ clientId: "", ratio: "100" }],
  );
  const multi = rows.length > 1;
  const ratioTotal = rows.reduce((s, r) => s + (Number(r.ratio) || 0), 0);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="ids" value={ids.join(",")} />
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">区分</legend>
        {(["原価", "共通費", "未分類"] as const).map((c) => (
          <label
            key={c}
            className={`relative cursor-pointer rounded-md border px-3 py-1.5 text-sm ${
              category === c ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"
            }`}
            title={CATEGORY_HELP[c]}
          >
            <input type="radio" name="category" value={c} checked={category === c} onChange={() => setCategory(c)} className="sr-only" />
            {c}
          </label>
        ))}
      </fieldset>
      {category && <p className="text-xs text-slate-500">{CATEGORY_HELP[category]}</p>}

      {category === "原価" && (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select
                name="clientId"
                aria-label="クライアント"
                className={`${input} min-w-52`}
                value={r.clientId}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, clientId: e.target.value } : x)))}
              >
                <option value="">クライアント未設定</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {multi ? (
                <label className="flex items-center gap-1 text-sm">
                  <input
                    name="ratio"
                    inputMode="decimal"
                    aria-label="割合"
                    className={`${input} w-16 text-right`}
                    value={r.ratio}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, ratio: e.target.value } : x)))}
                  />
                  %
                </label>
              ) : (
                <input type="hidden" name="ratio" value="100" />
              )}
              {multi && (
                <button type="button" className="text-xs text-slate-500 hover:text-rose-600" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  外す
                </button>
              )}
            </div>
          ))}
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              className="text-slate-600 underline hover:text-slate-900"
              onClick={() => {
                const next = [...rows, { clientId: "", ratio: "0" }];
                const even = Math.floor(100 / next.length);
                setRows(next.map((x, j) => ({ ...x, ratio: String(j === 0 ? 100 - even * (next.length - 1) : even) })));
              }}
            >
              ＋ 複数のクライアントに分ける
            </button>
            {multi && (
              <span className={ratioTotal === 100 ? "text-slate-500" : "text-amber-700"}>
                合計 {ratioTotal}%{ratioTotal !== 100 && "（保存時に100%に直します）"}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" name="remember" defaultChecked />
          この取引先の次回の既定にする
        </label>
        {needsReview && (
          <label className="flex items-center gap-1.5 text-slate-600">
            <input type="checkbox" name="confirm" defaultChecked />
            読み取り内容も確認済みにする
          </label>
        )}
        <button className={button} disabled={pending || !category}>
          {pending ? "保存中…" : submitLabel}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}

/** 取引先の表記を、別の取引先と同じものにする（名寄せ） */
export function VendorMergeForm({ alias, current, options }: { alias: string; current: string; options: string[] }) {
  const [state, action, pending] = useActionState(saveVendorMerge, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="alias" value={alias} />
      <select name="target" defaultValue={current === alias ? "" : current} className={`${input} min-w-48`} aria-label={`${alias} の名寄せ先`}>
        <option value="">（この表記のまま）</option>
        {options
          .filter((o) => o !== alias)
          .map((o) => (
            <option key={o} value={o}>
              {o} と同じ
            </option>
          ))}
      </select>
      <button className={subtle} disabled={pending}>
        {pending ? "保存中…" : "保存"}
      </button>
      <Message state={state} />
    </form>
  );
}

/** クライアントマスタの1行を編集する */
export function ClientForm({
  client,
}: {
  client: { id: string; name: string; keys: string; color: string; note: string };
}) {
  const [state, action, pending] = useActionState(saveClient, null);
  const [note, setNote] = useState(client.note);
  const waiting = note.includes("確認待ち");
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1.5fr_auto] sm:items-start">
      <input type="hidden" name="id" value={client.id} />
      <label className="space-y-1 text-xs text-slate-500">
        表示名
        <input name="name" defaultValue={client.name} className={`${input} block w-full text-slate-900`} />
      </label>
      <label className="space-y-1 text-xs text-slate-500">
        名寄せキー（宛名の別の表記。カンマ区切り）
        <input name="keys" defaultValue={client.keys} className={`${input} block w-full text-slate-900`} />
      </label>
      <label className="space-y-1 text-xs text-slate-500">
        表示色
        <input name="color" type="color" defaultValue={client.color} className="block h-9 w-14 rounded border border-slate-300" />
      </label>
      <label className="space-y-1 text-xs text-slate-500 sm:col-span-2">
        備考
        <input name="note" value={note} onChange={(e) => setNote(e.target.value)} className={`${input} block w-full text-slate-900`} />
      </label>
      <div className="flex flex-wrap items-center gap-2 sm:pt-5">
        {waiting && (
          <button type="button" className={subtle} onClick={() => setNote(note.replace(/確認待ち（[^）]*）|確認待ち/, "").trim())}>
            確認待ちを外す
          </button>
        )}
        <button className={button} disabled={pending}>
          {pending ? "保存中…" : "保存"}
        </button>
      </div>
      <div className="sm:col-span-3">
        <Message state={state} />
      </div>
    </form>
  );
}

/** クライアントを別のクライアントにまとめる（重複して登録されたとき） */
export function ClientMergeForm({ from, options }: { from: string; options: ClientOption[] }) {
  const [state, action, pending] = useActionState(saveClientMerge, null);
  const [to, setTo] = useState("");
  const target = options.find((o) => o.id === to);
  return (
    <form
      action={action}
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        if (!confirm(`${from} を「${target?.name}」にまとめます。売上・経費の付け替えと、${from} の行の削除をします。よろしいですか？`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="from" value={from} />
      <select name="to" value={to} onChange={(e) => setTo(e.target.value)} className={`${input} min-w-48`} aria-label={`${from} のまとめ先`}>
        <option value="">まとめ先を選ぶ</option>
        {options
          .filter((o) => o.id !== from)
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.id} {o.name}
            </option>
          ))}
      </select>
      <button className={subtle} disabled={pending || !to}>
        {pending ? "まとめています…" : "このクライアントにまとめる"}
      </button>
      <Message state={state} />
    </form>
  );
}

/** 「今すぐ同期」ボタン */
export function SyncButton() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<SyncResult | null>(null);
  return (
    <div className="space-y-2">
      <button
        className={button}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setState(null);
            setState(await syncNow());
          })
        }
      >
        {pending ? "同期しています…（数分かかることがあります）" : "今すぐ同期"}
      </button>
      <Message state={state} />
      {state?.results && state.results.length > 0 && (
        <table className="text-xs text-slate-600">
          <tbody>
            {state.results.map((r) => (
              <tr key={r.target}>
                <td className="pr-3">{r.target}</td>
                <td className="pr-3">取込 {r.imported}</td>
                <td className="pr-3">スキップ {r.skipped}</td>
                <td className="pr-3">削除 {r.removed}</td>
                <td className={r.errors ? "text-rose-700" : ""}>エラー {r.errors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
