import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { hrefWith, type ViewContext } from "@/lib/view";
import { Toolbar } from "./Toolbar";
import { UserMenu } from "./UserMenu";

const NAV = [
  { path: "/", label: "ダッシュボード" },
  { path: "/clients", label: "クライアント別" },
  { path: "/years", label: "年別比較" },
  { path: "/expenses", label: "経費の振り分け" },
  { path: "/admin", label: "データ管理" },
];

/** 画面の外枠：上部のナビゲーション・事業タブ・期間 */
export function Shell({
  view, path, active, title, children, hidePeriod = false, hideToolbar = false,
}: {
  view: ViewContext;
  path: string;
  active: string;
  title: React.ReactNode;
  children: React.ReactNode;
  /** 期間の選択を出さない（年別比較のように、期間に関係なく全年を出す画面） */
  hidePeriod?: boolean;
  /** 事業タブ・税抜/税込も出さない（データ管理のように、集計と関係ない画面） */
  hideToolbar?: boolean;
}) {
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <Link href={hrefWith("/", view.params)} className="flex shrink-0 items-end gap-3 text-sm font-bold leading-none text-slate-900">
            <Image src="/logo.svg" alt="プチグラフィックス" width={169} height={28} priority className="h-7 w-auto" />
            売上・粗利
          </Link>
          <nav className="flex flex-wrap gap-1.5 text-sm">
            {NAV.map((n) => (
              <Link
                key={n.path}
                href={hrefWith(n.path, view.params, { sort: undefined, metric: undefined, show: undefined })}
                aria-current={active === n.path ? "page" : undefined}
                className={
                  "whitespace-nowrap rounded-md border px-2.5 py-1.5 transition-colors " +
                  (active === n.path
                    ? "border-slate-900 bg-slate-900 font-semibold text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900")
                }
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <Suspense fallback={null}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6">
        <div className="space-y-4">
          <h1 className="text-lg font-bold text-slate-900">{title}</h1>
          {!hideToolbar && <Toolbar view={view} path={path} hidePeriod={hidePeriod} />}
        </div>
        {children}
      </main>
    </>
  );
}

export function Card({ title, children, note }: { title?: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      {title && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
          {note && <p className="text-xs text-slate-500">{note}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageSkeleton() {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6" aria-busy="true">
      <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
      <div className="h-9 w-72 animate-pulse rounded bg-slate-200" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-xl bg-slate-200" />
      <p className="text-sm text-slate-500">スプレッドシートを読み込んでいます…</p>
    </main>
  );
}
