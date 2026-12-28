import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { type CountFormat, formatMetricCount } from "./admin-sample-data";

export function MetricCounter({
  value,
  format = "number",
}: {
  value: number;
  format?: CountFormat;
}) {
  const text = formatMetricCount[format](value);
  return (
    <>
      <span aria-hidden="true" data-format={format} data-gd-count={value}>
        {text}
      </span>
      <span className="gd-sr">{text}</span>
    </>
  );
}

interface AdminMetricCardProps {
  title: string;
  icon: ReactNode;
  value: number;
  format?: CountFormat;
  change?: string;
  detail?: string;
  tone?: "teal" | "coral";
}

export default function AdminMetricCard({
  title,
  icon,
  value,
  format = "number",
  change,
  detail,
  tone,
}: AdminMetricCardProps) {
  return (
    <article className="gd-metric" data-gd-enter data-tone={tone}>
      <div className="gd-metric-head">
        <span>{title}</span>
        <span aria-hidden="true" className="gd-metric-icon">
          {icon}
        </span>
      </div>
      <strong className="gd-metric-value">
        <MetricCounter format={format} value={value} />
      </strong>
      <div className="gd-metric-caption">
        {change ? (
          <span className="gd-delta" data-attention={tone === "coral"}>
            {change.startsWith("−") || change.startsWith("-") ? (
              <ArrowDownRight aria-hidden="true" />
            ) : (
              <ArrowUpRight aria-hidden="true" />
            )}
            {change}
          </span>
        ) : null}
        <span>{detail ?? "vs prior period"}</span>
      </div>
    </article>
  );
}
