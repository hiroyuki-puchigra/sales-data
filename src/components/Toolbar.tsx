import Link from "next/link";
import { ENTITY_TABS, monthLabel } from "@/lib/aggregate";
import { hrefWith, type ViewContext } from "@/lib/view";
import { PeriodSelect } from "./PeriodSelect";

const TAX_TABS = [
  { key: "ex", label: "税抜" },
  { key: "in", label: "税込" },
] as const;

const tabClass = (active: boolean) =>
  `rounded-md px-4 py-1.5 ${active ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;

/** 事業タブ・税抜/税込・期間の選択。すべての画面の上部に置く */
export function Toolbar({ view, path, hidePeriod = false }: { view: ViewContext; path: string; hidePeriod?: boolean }) {
  const { entity, period, periods, params, tax } = view;
  const range = period.months.length ? `${monthLabel(period.months[0])}〜${monthLabel(period.months.at(-1)!)}` : "";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <nav className="inline-flex rounded-lg bg-slate-100 p-1 text-sm" aria-label="事業">
          {ENTITY_TABS.map((t) => (
            <Link
              key={t.key}
              href={hrefWith(path, params, { entity: t.key === "all" ? undefined : t.key })}
              className={tabClass(entity === t.key)}
              aria-current={entity === t.key ? "page" : undefined}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <nav className="inline-flex rounded-lg bg-slate-100 p-1 text-sm" aria-label="金額の基準">
          {TAX_TABS.map((t) => (
            <Link
              key={t.key}
              href={hrefWith(path, params, { tax: t.key === "ex" ? undefined : t.key })}
              className={tabClass(tax === t.key)}
              aria-current={tax === t.key ? "true" : undefined}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      {!hidePeriod && (
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-slate-500 sm:inline">{range}</span>
          <PeriodSelect options={periods.map(({ key, label }) => ({ key, label }))} value={period.key} />
        </div>
      )}
    </div>
  );
}
