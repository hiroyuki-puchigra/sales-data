import Link from "next/link";
import { Suspense } from "react";
import { AssignForm } from "@/components/forms";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import { yen } from "@/lib/aggregate";
import { hrefWith, loadView, type SearchParams } from "@/lib/view";
import { isUnassigned, loadExpenseWork, type ExpenseItem } from "@/lib/workbench";
import type { Allocation, VendorRule } from "@/lib/vendors";

export default function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Expenses searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

const CATEGORY_STYLE: Record<string, string> = {
  原価: "bg-orange-50 text-orange-700 ring-orange-200",
  共通費: "bg-sky-50 text-sky-700 ring-sky-200",
  未分類: "bg-slate-100 text-slate-600 ring-slate-200",
};

function Badge({ children, className }: { children: React.ReactNode; className: string }) {
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs ring-1 ring-inset ${className}`}>{children}</span>;
}

/** 経費の今の振り分け（または取引先ルールの既定値）を、フォームの初期値の形にする */
function defaultsOf(e: { category: string; clientId: string; allocation: Allocation | null }) {
  return {
    category: e.category,
    allocation: e.allocation ?? (e.clientId ? [{ clientId: e.clientId, ratio: 1 }] : []),
  };
}

const ruleDefaults = (rule: VendorRule | undefined) =>
  rule?.category ? defaultsOf({ category: rule.category, clientId: rule.clientId, allocation: rule.allocation }) : { category: "未分類", allocation: [] };

async function Expenses({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [view, work] = await Promise.all([loadView(searchParams), loadExpenseWork()]);
  const showAll = view.params.show === "all";
  const amountOf = (e: ExpenseItem) => (view.tax === "in" ? e.amountInTax : e.amountExTax);
  const clientName = new Map(work.clients.map((c) => [c.id, c.name]));
  const clientOptions = work.clients.map((c) => ({ id: c.id, name: `${c.name}（${c.id}）` }));
  const ruleOf = new Map(work.rules.map((r) => [r.vendor, r]));

  const inEntity = work.expenses.filter(
    (e) => view.entity === "all" || e.entity === (view.entity === "kojin" ? "個人" : "法人"),
  );
  const unassigned = inEntity.filter(isUnassigned);
  const sum = (list: ExpenseItem[]) => list.reduce((s, e) => s + amountOf(e), 0);
  const byCategory = (c: string) => inEntity.filter((e) => !isUnassigned(e) && e.category === c);

  // 取引先ごとにまとめる（名寄せ済みの表記で）
  const groups = new Map<string, ExpenseItem[]>();
  for (const e of showAll ? inEntity : unassigned) groups.set(e.vendor, [...(groups.get(e.vendor) ?? []), e]);
  const sorted = [...groups].sort(
    ([, a], [, b]) => sum(b.filter(isUnassigned)) - sum(a.filter(isUnassigned)) || sum(b) - sum(a),
  );

  const describe = (e: { category: string; clientId: string; allocation: Allocation | null }) => {
    if (e.category !== "原価") return e.category;
    if (e.allocation)
      return `原価：${e.allocation.map((a) => `${clientName.get(a.clientId) ?? a.clientId} ${Math.round(a.ratio * 100)}%`).join("・")}`;
    return `原価：${e.clientId ? (clientName.get(e.clientId) ?? e.clientId) : "クライアント未設定"}`;
  };

  return (
    <Shell view={view} path="/expenses" active="/expenses" title="経費の振り分け" hidePeriod>
      <dl className="tabular grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["未振り分け", unassigned.length, sum(unassigned)],
          ["原価", byCategory("原価").length, sum(byCategory("原価"))],
          ["共通費", byCategory("共通費").length, sum(byCategory("共通費"))],
          ["すべての経費", inEntity.length, sum(inEntity)],
        ].map(([label, count, amount]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-1 text-xl font-bold">{count}件</dd>
            <dd className="text-xs text-slate-500">
              {yen(amount as number)}（{view.taxLabel}）
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="inline-flex rounded-lg bg-slate-100 p-1 text-sm" aria-label="表示">
          {[
            { key: undefined, label: "未振り分けだけ" },
            { key: "all", label: "すべて" },
          ].map((t) => {
            const active = (t.key === "all") === showAll;
            return (
              <Link
                key={t.label}
                href={hrefWith("/expenses", view.params, { show: t.key })}
                className={`rounded-md px-4 py-1.5 ${active ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>
        <p className="text-xs text-slate-500">
          取引先の表記ゆれは
          <Link href={hrefWith("/admin", view.params)} className="mx-1 text-blue-600 hover:underline">
            データ管理
          </Link>
          でまとめられます
        </p>
      </div>

      {sorted.length === 0 && (
        <Card>
          <p className="py-6 text-center text-sm text-slate-500">振り分けが済んでいない経費はありません</p>
        </Card>
      )}

      {sorted.map(([vendor, items]) => {
        const rule = ruleOf.get(vendor);
        const todo = items.filter(isUnassigned);
        const raw = [...new Set(items.map((e) => e.vendorRaw))].filter((n) => n !== vendor);
        return (
          <Card key={vendor} title={vendor} note={`${items.length}件・${yen(sum(items))}（${view.taxLabel}）`}>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>既定：{rule?.category ? describe({ category: rule.category, clientId: rule.clientId, allocation: rule.allocation }) : "まだない"}</span>
                {raw.length > 0 && <span>別の表記：{raw.join("、")}</span>}
              </div>

              {todo.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="mb-2 text-sm font-medium text-slate-700">
                    未振り分けの{todo.length}件をまとめて設定
                  </p>
                  <AssignForm
                    ids={todo.map((e) => e.id)}
                    clients={clientOptions}
                    defaults={ruleDefaults(rule)}
                    needsReview={todo.some((e) => e.needsReview)}
                    submitLabel={`${todo.length}件に保存`}
                  />
                </div>
              )}

              <ul className="tabular divide-y divide-slate-100 border-t border-slate-100 text-sm">
                {items
                  .toSorted((a, b) => b.issueDate.localeCompare(a.issueDate))
                  .map((e) => (
                    <li key={e.id} className="py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="whitespace-nowrap text-slate-600">{e.issueDate || e.month}</span>
                          <span className="whitespace-nowrap text-xs text-slate-500">
                            {e.entity}
                            {e.isInternal && <span title="合算では除外します">・内部取引</span>}
                          </span>
                          <span className="min-w-0 break-all">{e.project || "—"}</span>
                        </div>
                        <span className="whitespace-nowrap font-medium">{yen(amountOf(e))}</span>
                      </div>
                      {e.needsReview && <p className="mt-1 text-xs text-amber-700">要確認：{e.reviewReason}</p>}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <Badge className={CATEGORY_STYLE[e.category] ?? CATEGORY_STYLE["未分類"]}>{describe(e)}</Badge>
                        {e.fileUrl && (
                          <a href={e.fileUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                            元ファイル
                          </a>
                        )}
                      </div>
                      <details className="mt-1.5 text-xs">
                        <summary className="cursor-pointer text-slate-600 hover:text-slate-900">個別に設定</summary>
                        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
                          <AssignForm
                            ids={[e.id]}
                            clients={clientOptions}
                            defaults={isUnassigned(e) && e.category === "未分類" ? ruleDefaults(rule) : defaultsOf(e)}
                            needsReview={e.needsReview}
                          />
                        </div>
                      </details>
                    </li>
                  ))}
              </ul>
            </div>
          </Card>
        );
      })}
    </Shell>
  );
}
