import type { Metadata } from "next";
import { latestDate, todayWib } from "../../shared";
import { Analytics } from "./analytics";
import "./analytics.css";

export const metadata: Metadata = {
  title: "Analitik operasional",
};

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analitik">) {
  const { end } = await searchParams;
  const requested = typeof end === "string" ? end : "";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? new Date(requested + "T00:00:00Z") : null;
  const initialEnd = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === requested
    && requested >= "1000-01-30" && requested <= latestDate ? requested : todayWib();

  return <Analytics initialEnd={initialEnd} />;
}
