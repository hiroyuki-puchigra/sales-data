"use client";

import {
  Bar,
  Cell,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;
const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ja-JP")}`;
const shortMonth = (m: string) => `${m.slice(2, 4)}/${Number(m.slice(5))}`;

const COLORS = { sales: "#2563eb", cost: "#f97316", gross: "#16a34a", rate: "#0f172a" };

const axis = { fontSize: 11, fill: "#64748b" };

/** 縦軸の単位をグラフの上に出す（軸の中に置くと目盛りの数字と重なるため） */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[11px] text-slate-500">単位：万円</p>
      {children}
    </div>
  );
}

type MonthlyPoint = { month: string; sales: number; cost: number; gross: number; rate: number | null };

/** 月別：売上・原価の棒と、粗利率の折れ線（右軸） */
export function MonthlyChart({ data }: { data: MonthlyPoint[] }) {
  const rows = data.map((d) => ({ ...d, ratePct: d.rate == null ? null : Math.round(d.rate * 1000) / 10 }));
  return (
    <Frame>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="month" tickFormatter={shortMonth} tick={axis} tickLine={false} axisLine={false} />
          <YAxis yAxisId="yen" tickFormatter={man} tick={axis} tickLine={false} axisLine={false} width={44} />
          <YAxis
            yAxisId="pct"
            orientation="right"
            domain={[0, 100]}
            tickFormatter={(v) => `${v}%`}
            tick={axis}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            labelFormatter={(m) => `${String(m).slice(0, 4)}年${Number(String(m).slice(5))}月`}
            formatter={(v, name) => (name === "粗利率" ? (v == null ? "—" : `${v}%`) : yen(Number(v)))}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="yen" dataKey="sales" name="売上" fill={COLORS.sales} radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Bar yAxisId="yen" dataKey="cost" name="原価" fill={COLORS.cost} radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Line
            yAxisId="pct"
            dataKey="ratePct"
            name="粗利率"
            stroke={COLORS.rate}
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </Frame>
  );
}

/**
 * 累計売上高・累計粗利益（期間の最初の月から足し上げた折れ線）。
 * 売上がある最後の月より後（今年のまだ来ていない月など）は線を引かない。
 */
export function CumulativeChart({ data }: { data: MonthlyPoint[] }) {
  const lastIdx = data.findLastIndex((d) => d.sales > 0 || d.cost > 0);
  const sumTo = (i: number, key: "sales" | "gross") => data.slice(0, i + 1).reduce((s, d) => s + d[key], 0);
  const rows = data.map((d, i) =>
    i <= lastIdx
      ? { month: d.month, sales: sumTo(i, "sales"), gross: sumTo(i, "gross") }
      : { month: d.month, sales: null, gross: null },
  );
  return (
    <Frame>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={rows} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="month" tickFormatter={shortMonth} tick={axis} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={man} tick={axis} tickLine={false} axisLine={false} width={52} />
          <Tooltip
            labelFormatter={(m) => `${String(m).slice(0, 4)}年${Number(String(m).slice(5))}月まで`}
            formatter={(v) => (v == null ? "—" : yen(Number(v)))}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="sales" name="累計売上高" stroke={COLORS.sales} strokeWidth={2} dot={{ r: 2 }} connectNulls={false} />
          <Line dataKey="gross" name="累計粗利益" stroke={COLORS.gross} strokeWidth={2} dot={{ r: 2 }} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

/** クライアント詳細：月別の売上・粗利 */
export function ClientMonthlyChart({ data, color }: { data: MonthlyPoint[]; color: string }) {
  return (
    <Frame>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <CartesianGrid stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="month" tickFormatter={shortMonth} tick={axis} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={man} tick={axis} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            labelFormatter={(m) => `${String(m).slice(0, 4)}年${Number(String(m).slice(5))}月`}
            formatter={(v) => yen(Number(v))}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="sales" name="売上" fill={color} radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Bar dataKey="gross" name="粗利" fill={COLORS.gross} radius={[3, 3, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

type Slice = { key: string; name: string; value: number; color: string };

/** クライアント別売上の割合（ドーナツ型の円グラフ）。中央に合計を出す */
export function ClientPieChart({ slices, totalLabel }: { slices: Slice[]; totalLabel: string }) {
  const total = slices.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <Pie
            data={slices}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="92%"
            startAngle={90}
            endAngle={-270}
            stroke="#fff"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {slices.map((d) => (
              <Cell key={d.key} fill={d.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={(v, name) => [`${yen(Number(v))}（${((Number(v) / total) * 100).toFixed(1)}%）`, name]}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[11px] text-slate-500">{totalLabel}</span>
        <span className="tabular text-base font-bold text-slate-900">{yen(total)}</span>
      </div>
    </div>
  );
}

type YearSeries = { key: string; label: string; color: string; values: (number | null)[] };

/** 年別比較：横軸は年度の何月目か。棒（月別）または折れ線（累計）で年を重ねる */
export function YearCompareChart({
  monthLabels, series, kind,
}: {
  monthLabels: string[];
  series: YearSeries[];
  kind: "bar" | "line";
}) {
  const rows = monthLabels.map((m, i) => {
    const row: Record<string, string | number | null> = { m };
    for (const s of series) row[s.key] = s.values[i];
    return row;
  });
  const common = [
    <CartesianGrid key="grid" stroke="#e2e8f0" vertical={false} />,
    <XAxis key="x" dataKey="m" tick={axis} tickLine={false} axisLine={false} />,
    <YAxis key="y" tickFormatter={man} tick={axis} tickLine={false} axisLine={false} width={52} />,
    <Tooltip key="tip" formatter={(v) => (v == null ? "—" : yen(Number(v)))} />,
    <Legend key="legend" wrapperStyle={{ fontSize: 12 }} />,
  ];
  return (
    <Frame>
      <ResponsiveContainer width="100%" height={300}>
        {kind === "bar" ? (
          <BarChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
            {common}
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[3, 3, 0, 0]} maxBarSize={18} />
            ))}
          </BarChart>
        ) : (
          <LineChart data={rows} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            {common}
            {series.map((s) => (
              <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={{ r: 2 }} connectNulls={false} />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </Frame>
  );
}
