"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function PeriodSelect({ options, value }: { options: { key: string; label: string }[]; value: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-slate-500">期間</span>
      <select
        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm"
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams(searchParams.toString());
          q.set("period", e.target.value);
          router.push(`${pathname}?${q.toString()}`);
        }}
      >
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
