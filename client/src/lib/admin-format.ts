const intFormatter = new Intl.NumberFormat("en-US");
const takaNumberFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

export function formatWholeNumber(value: number): string {
  const rounded = Math.round(value);
  return intFormatter.format(rounded);
}

export function formatTaka(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? "-" : "";
  return `${sign}৳${takaNumberFormatter.format(Math.abs(rounded))}`;
}

export type CountFormat = "number" | "taka";

export const formatMetricCount: Record<CountFormat, (value: number) => string> =
  {
    number: formatWholeNumber,
    taka: formatTaka,
  };
