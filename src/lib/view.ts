/** 画面の共通処理：URLのパラメータ（事業・期間）の読み取りとリンクの組み立て */
import { loadDataset, withTaxBasis, type Dataset, type TaxBasis } from "./data";
import { parseEntity, periodOptions, resolvePeriod, type EntityTab, type Period } from "./aggregate";

export type SearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export type ViewContext = {
  ds: Dataset;
  entity: EntityTab;
  period: Period;
  periods: Period[];
  params: SearchParams;
  tax: TaxBasis;
  /** 「税抜」か「税込」 */
  taxLabel: string;
};

export async function loadView(searchParams: Promise<SearchParams>): Promise<ViewContext> {
  const [params, raw] = await Promise.all([searchParams, loadDataset()]);
  const tax: TaxBasis = first(params.tax) === "in" ? "in" : "ex";
  const ds = withTaxBasis(raw, tax);
  const today = ds.thisMonth;
  const entity = parseEntity(first(params.entity));
  return {
    ds,
    tax,
    taxLabel: tax === "in" ? "税込" : "税抜",
    entity,
    // 年度の区切りは事業ごとに違う（法人は6月決算）
    period: resolvePeriod(ds, first(params.period), today, entity),
    periods: periodOptions(ds, today, entity),
    params,
  };
}

/** 事業・期間を引き継いだリンクを作る。overrides で値を差し替える（undefined なら外す） */
export function hrefWith(path: string, params: SearchParams, overrides: Record<string, string | undefined> = {}): string {
  const q = new URLSearchParams();
  for (const key of ["entity", "period", "tax", "sort", "metric", "show"]) {
    const v = key in overrides ? overrides[key] : first(params[key]);
    if (v) q.set(key, v);
  }
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
