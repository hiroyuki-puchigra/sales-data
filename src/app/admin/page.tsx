import { Suspense } from "react";
import { ClientForm, ClientMergeForm, SyncButton, VendorMergeForm } from "@/components/forms";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import { loadView, type SearchParams } from "@/lib/view";
import { loadAdmin } from "@/lib/workbench";

/** 「今すぐ同期」の Server Action もこのページの上限に従う */
export const maxDuration = 300;

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Admin searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

/** ISO の日時を日本時間の「2026/12/07 14:05」にする */
const jst = (iso: string) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso || "—";
  const d = new Date(t + 9 * 3600 * 1000).toISOString();
  return `${d.slice(0, 10).replaceAll("-", "/")} ${d.slice(11, 16)}`;
};

const RESULT_STYLE: Record<string, string> = {
  エラー: "text-rose-700",
  警告: "text-amber-700",
  要確認: "text-amber-700",
  明細の合計が違う: "text-amber-700",
  削除: "text-slate-500",
};

async function Admin({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [view, data] = await Promise.all([loadView(searchParams), loadAdmin()]);
  const clientOptions = data.clients.map((c) => ({ id: c.id, name: c.name }));
  const clients = [...data.clients].sort(
    (a, b) => Number(b.note.includes("確認待ち")) - Number(a.note.includes("確認待ち")) || a.id.localeCompare(b.id),
  );
  const waiting = clients.filter((c) => c.note.includes("確認待ち")).length;
  const vendorNames = [...new Set(data.vendors.map((v) => v.canonical))].sort((a, b) => a.localeCompare(b, "ja"));
  const logs = data.logs.slice(0, 100);

  return (
    <Shell view={view} path="/admin" active="/admin" title="データ管理" hideToolbar>
      <Card title="同期">
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            最終同期：<span className="tabular font-medium text-slate-900">{jst(data.lastSync)}</span>
          </p>
          <p className="text-xs text-slate-500">
            freee と Drive から、新しいファイル・変わったファイルだけを読み取ります（毎日深夜にも自動で同期する予定です。Phase 5）。
          </p>
          <SyncButton />
        </div>
      </Card>

      <Card title="クライアントマスタ" note={`${clients.length}社${waiting ? `（確認待ち ${waiting}社）` : ""}`}>
        <p className="mb-3 text-xs text-slate-500">
          宛名の表記ゆれは「名寄せキー」に足します。同じ会社が2つ登録されているときは「ほかのクライアントにまとめる」で1つにします。
        </p>
        <ul className="divide-y divide-slate-100">
          {clients.map((c) => (
            <li key={c.id} className="space-y-2 py-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: c.color }} />
                <span className="tabular text-slate-500">{c.id}</span>
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-slate-500">売上 {data.salesCountByClient[c.id] ?? 0}行</span>
                {c.note.includes("確認待ち") && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-700 ring-1 ring-inset ring-amber-200">
                    確認待ち
                  </span>
                )}
              </div>
              <ClientForm client={c} />
              <details>
                <summary className="cursor-pointer text-xs text-slate-600 hover:text-slate-900">ほかのクライアントにまとめる</summary>
                <div className="mt-2">
                  <ClientMergeForm from={c.id} options={clientOptions} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="取引先の名寄せ（経費）" note={`表記 ${data.vendors.length}件`}>
        <p className="mb-3 text-xs text-slate-500">
          同じ取引先の別の表記を、1つにまとめます。まとめると、経費の振り分けで同じ取引先として扱い、既定値も共通になります。
        </p>
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">経費に出てくる表記</th>
                <th className="px-3 py-2 text-right font-medium">件数</th>
                <th className="px-3 py-2 text-left font-medium">名寄せ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.vendors.map((v) => (
                <tr key={v.name} className="align-top">
                  <td className="px-3 py-2">
                    {v.name}
                    {v.canonical !== v.name && <span className="block text-xs text-slate-500">→ {v.canonical}</span>}
                  </td>
                  <td className="tabular px-3 py-2 text-right">{v.count}</td>
                  <td className="px-3 py-2">
                    <VendorMergeForm alias={v.name} current={v.canonical} options={vendorNames} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="取込ログ" note={`新しい順に${logs.length}件`}>
        <div className="-mx-4 max-h-[32rem] overflow-auto sm:-mx-5">
          <table className="w-full min-w-[720px] text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-white text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">日時</th>
                <th className="px-3 py-2 text-left font-medium">種別</th>
                <th className="px-3 py-2 text-left font-medium">ファイル</th>
                <th className="px-3 py-2 text-left font-medium">結果</th>
                <th className="px-3 py-2 text-left font-medium">内容</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l, i) => (
                <tr key={i} className="align-top">
                  <td className="tabular whitespace-nowrap px-3 py-1.5 text-slate-500">{jst(l.at)}</td>
                  <td className="whitespace-nowrap px-3 py-1.5">{l.kind}</td>
                  <td className="max-w-48 truncate px-3 py-1.5" title={l.file}>
                    {l.file}
                  </td>
                  <td className={`whitespace-nowrap px-3 py-1.5 ${RESULT_STYLE[l.result] ?? ""}`}>{l.result}</td>
                  <td className="px-3 py-1.5 text-slate-600">{l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Shell>
  );
}
