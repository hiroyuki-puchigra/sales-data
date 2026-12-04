import Link from "next/link";
import { Suspense } from "react";
import { ClientPieChart } from "@/components/charts";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import { clientSummary, monthLabel, yearlyClientShares, percent, totalOf, monthlySummary, UNASSIGNED, yen, type ClientRow } from "@/lib/aggregate";
import { hrefWith, loadView, type SearchParams } from "@/lib/view";

export default function ClientsPage({ searchParams }: PageProps<"/clients">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Clients searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

const SORTS: { key: string; label: string; value: (c: ClientRow) => number }[] = [
  { key: "sales", label: "売上", value: (c) => c.sales },
  { key: "gross", label: "粗利", value: (c) => c.gross },
  { key: "rate", label: "粗利率", value: (c) => c.rate ?? -Infinity },
];

async function Clients({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const view = await loadView(searchParams);
  const { ds, entity, period, params } = view;
  const sortKey = SORTS.find((s) => s.key === params.sort)?.key ?? "sales";
  const sort = SORTS.find((s) => s.key === sortKey)!;

  const rows = clientSummary(ds, entity, period.months)
    .filter((c) => c.sales !== 0 || c.cost !== 0)
    .sort((a, b) => sort.value(b) - sort.value(a));
  const total = totalOf(monthlySummary(ds, entity, period.months));
  const years = yearlyClientShares(ds, entity, view.periods);
  // 円グラフで色を置き換えたクライアントは、表の色もそろえる
  const sliceColor = years[0]?.colorOf ?? new Map<string, string>();

  const sortHeader = (k: string, label: string) => (
    <th key={k} className="px-3 py-2 text-right font-medium">
      <Link
        href={hrefWith("/clients", params, { sort: k === "sales" ? undefined : k })}
        className={sortKey === k ? "text-slate-900" : "text-slate-500 hover:text-slate-900"}
      >
        {label}
        {sortKey === k ? " ↓" : ""}
      </Link>
    </th>
  );

  return (
    <Shell view={view} path="/clients" active="/clients" title="クライアント別">
      <Card title="年別のクライアント別売上" note={`${view.taxLabel}・各年の上位8社＋その他・同じ社は同じ色`}>
        {years.length > 0 ? (
          <div className="grid gap-8 md:grid-cols-2">
            {years.map((y) => {
              const sum = y.slices.reduce((s, d) => s + d.value, 0);
              return (
                <section key={y.key} className="min-w-0">
                  <h3 className="mb-1 text-center text-sm font-semibold text-slate-700">
                    {y.label}
                    {y.partialUntil && (
                      <span className="ml-1 text-xs font-normal text-slate-500">（{monthLabel(y.partialUntil)}まで）</span>
                    )}
                  </h3>
                  <ClientPieChart slices={y.slices} totalLabel="売上合計" />
                  <ul className="tabular mt-3 space-y-1.5 text-sm">
                    {y.slices.map((s) => (
                      <li key={s.key} className="flex items-center gap-2">
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
                        <span className="min-w-0 flex-1 truncate">{s.name}</span>
                        <span className="whitespace-nowrap">{yen(s.value)}</span>
                        <span className="w-14 whitespace-nowrap text-right text-slate-500">
                          {percent(sum > 0 ? s.value / sum : 0)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-slate-500">売上はまだありません</p>
        )}
      </Card>

      <Card title={`${period.label}のランキング`} note={`${view.taxLabel}・${rows.length}社 / 見出しをクリックで並び替え`}>
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="tabular w-full min-w-[760px] whitespace-nowrap text-sm">
            <thead className="border-b border-slate-200 text-xs">
              <tr>
                <th className="w-10 px-3 py-2 text-right font-medium text-slate-500">#</th>
                <th className="px-3 py-2 text-left font-medium text-slate-500">クライアント</th>
                {sortHeader("sales", "売上")}
                <th className="px-3 py-2 text-right font-medium text-slate-500">原価</th>
                {sortHeader("gross", "粗利")}
                {sortHeader("rate", "粗利率")}
                <th className="px-3 py-2 text-right font-medium text-slate-500">売上の割合</th>
                <th className="px-3 py-2 text-right font-medium text-slate-500">請求書</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((c, i) => {
                const share = total.sales > 0 ? c.sales / total.sales : 0;
                const linkable = c.clientId !== UNASSIGNED;
                return (
                  <tr key={c.clientId} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 text-right text-slate-400">{i + 1}</td>
                    <td className="px-3 py-2.5">
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: sliceColor.get(c.clientId) ?? c.color }} />
                      {linkable ? (
                        <Link href={hrefWith(`/clients/${encodeURIComponent(c.clientId)}`, params, { sort: undefined })}
                          className="font-medium text-slate-900 hover:underline">
                          {c.name}
                        </Link>
                      ) : (
                        <span className="text-slate-500">{c.name}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">{yen(c.sales)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{yen(c.cost)}</td>
                    <td className="px-3 py-2.5 text-right">{yen(c.gross)}</td>
                    <td className="px-3 py-2.5 text-right">{percent(c.rate)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: sliceColor.get(c.clientId) ?? c.color }} />
                        </div>
                        <span className="w-12 text-slate-600">{percent(share)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{c.invoices}件</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-200 font-semibold">
              <tr>
                <td />
                <td className="px-3 py-2.5">合計</td>
                <td className="px-3 py-2.5 text-right">{yen(total.sales)}</td>
                <td className="px-3 py-2.5 text-right">{yen(total.cost)}</td>
                <td className="px-3 py-2.5 text-right">{yen(total.gross)}</td>
                <td className="px-3 py-2.5 text-right">{percent(total.rate)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
        {rows.length === 0 && <p className="py-10 text-center text-sm text-slate-500">この期間の売上はありません</p>}
      </Card>
    </Shell>
  );
}
