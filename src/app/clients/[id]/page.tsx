import Link from "next/link";
import { Suspense } from "react";
import { ClientMonthlyChart } from "@/components/charts";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import {
  clientLookup, invoicesOf, monthLabel, monthlySummary, percent, projectBreakdown, totalOf, yen,
} from "@/lib/aggregate";
import { hrefWith, loadView, type SearchParams } from "@/lib/view";

export default function ClientDetailPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientDetail params={params} searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

const SOURCE_LABEL: Record<string, string> = { freee: "freee", pdf: "PDF", xlsx: "Excel" };

async function ClientDetail({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id: rawId }, view] = await Promise.all([params, loadView(searchParams)]);
  const id = decodeURIComponent(rawId);
  const { ds, entity, period } = view;
  const client = clientLookup(ds)(id);
  const monthly = monthlySummary(ds, entity, period.months, id);
  const total = totalOf(monthly);
  const projects = projectBreakdown(ds, entity, period.months, id);
  const invoices = invoicesOf(ds, entity, period.months, id);
  const path = `/clients/${encodeURIComponent(id)}`;

  return (
    <Shell
      view={view}
      path={path}
      active="/clients"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Link href={hrefWith("/clients", view.params)} className="text-sm font-normal text-slate-500 hover:underline">
            クライアント別
          </Link>
          <span className="text-slate-300">/</span>
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: client.color }} />
          {client.name}
        </span>
      }
    >
      <dl className="tabular grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["売上", yen(total.sales)],
          ["原価", yen(total.cost)],
          ["粗利", yen(total.gross)],
          ["粗利率", percent(total.rate)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <dt className="text-xs text-slate-500">{label}（{period.label}）</dt>
            <dd className="mt-1 text-xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>

      <Card title="月別の売上・粗利">
        <ClientMonthlyChart data={monthly} color={client.color} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-2">
          <Card title="案件別" note={`${projects.length}件`}>
            <ul className="tabular divide-y divide-slate-100 text-sm">
              {projects.map((p) => (
                <li key={p.project} className="flex items-baseline justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate">{p.project}</p>
                    <p className="text-xs text-slate-500">
                      {p.invoices}件 / 最終 {monthLabel(p.lastMonth)}
                    </p>
                  </div>
                  <span className="shrink-0 font-medium">{yen(p.sales)}</span>
                </li>
              ))}
              {projects.length === 0 && <li className="py-6 text-center text-slate-500">この期間の売上はありません</li>}
            </ul>
          </Card>
        </div>

        <div className="min-w-0 lg:col-span-3">
          <Card title="請求書" note={`${invoices.length}件`}>
            <div className="-mx-4 overflow-x-auto sm:-mx-5">
              <table className="tabular w-full min-w-[560px] text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">請求日</th>
                    <th className="px-3 py-2 text-left font-medium">番号</th>
                    <th className="px-3 py-2 text-left font-medium">案件</th>
                    <th className="px-3 py-2 text-right font-medium">{view.taxLabel}</th>
                    <th className="px-3 py-2 text-left font-medium">元ファイル</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((s) => (
                    <tr key={s.id}>
                      <td className="whitespace-nowrap px-3 py-2">{s.issueDate || s.month}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">{s.invoiceNo || "—"}</td>
                      <td className="max-w-64 truncate px-3 py-2" title={s.project}>{s.project}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {yen(s.amount)}
                        {s.passThroughExTax > 0 && (
                          <span className="block text-xs text-slate-500">
                            実費 {yen(view.tax === "in" ? s.passThroughInTax : s.passThroughExTax)} を除く
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {s.fileUrl ? (
                          <a href={s.fileUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                            {SOURCE_LABEL[s.source] ?? s.source}で開く
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {invoices.length === 0 && <p className="py-6 text-center text-sm text-slate-500">この期間の請求書はありません</p>}
          </Card>
        </div>
      </div>
    </Shell>
  );
}
