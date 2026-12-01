"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError, errorMessage, latestDate, rupiah, statusLabels, type BookingRecord } from "../../shared";

type Status = BookingRecord["status"];
type Day = Record<Status, number> & { date: string };
type Report = {
  start: string;
  end: string;
  daily: Day[];
  heatmap: { hour: string; counts: number[] }[];
  courts: { id: number; name: string; confirmed_hours: number; paid_total: number }[];
};
type Result = { key: string; data?: Report; error?: string; denied?: boolean };

const statuses = ["confirmed", "pending", "cancelled", "expired"] as const;
const weekdays = [
  ["Sen", "Senin"], ["Sel", "Selasa"], ["Rab", "Rabu"], ["Kam", "Kamis"],
  ["Jum", "Jumat"], ["Sab", "Sabtu"], ["Min", "Minggu"],
];
const monthDay = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const number = new Intl.NumberFormat("id-ID");
const shortDate = (date: string) => monthDay.format(new Date(date + "T00:00:00Z"));
const longDate = (date: string) => fullDate.format(new Date(date + "T00:00:00Z"));

function Trend({ daily }: { daily: Day[] }) {
  const totals = statuses.map((status) => ({ status, total: daily.reduce((sum, day) => sum + day[status], 0) }));
  const peak = Math.max(0, ...daily.map((day) => statuses.reduce((sum, status) => sum + day[status], 0)));
  const divisions = Math.min(4, Math.max(1, peak));
  const step = Math.ceil(peak / divisions);

  return (
    <section className="panel analytics-panel" aria-labelledby="analytics-trend">
      <header><h2 id="analytics-trend">Tren booking</h2><p>Jumlah booking per tanggal main.</p></header>
      {peak === 0 ? <p className="analytics-empty">Belum ada booking pada periode ini.</p> : (
        <>
          <ul className="analytics-legend">
            {totals.map(({ status, total }) => (
              <li key={status} className="analytics-series" data-series={status}>{statusLabels[status]} <strong>{number.format(total)}</strong></li>
            ))}
          </ul>
          <div className="analytics-chart" aria-hidden="true">
            <div className="analytics-axis">
              {Array.from({ length: divisions + 1 }, (_, index) => (divisions - index) * step)
                .map((tick) => <span key={tick}>{number.format(tick)}</span>)}
            </div>
            <div className="analytics-plot" data-long={daily.length > 7} style={{
              gridTemplateColumns: "repeat(" + daily.length + ", minmax(0, 1fr))",
              backgroundSize: "100% " + (100 / divisions) + "%",
            }}>
              {daily.map((day, index) => (
                <div className="analytics-column" key={day.date}
                  title={longDate(day.date) + " · " + statuses.map((status) => statusLabels[status] + " " + day[status]).join(", ")}>
                  <div className="analytics-bar">
                    {statuses.map((status) => day[status] > 0 && (
                      <span key={status} className="analytics-series" data-series={status}
                        style={{ height: (day[status] / (step * divisions)) * 100 + "%" }} />
                    ))}
                  </div>
                  {(daily.length === 7 || (index < daily.length - 5 && index % 7 === 0) || index === daily.length - 1) &&
                    <span className="analytics-tick">{shortDate(day.date)}</span>}
                </div>
              ))}
            </div>
          </div>
          <details className="analytics-data">
            <summary>Lihat data per tanggal</summary>
            <div className="analytics-scroll" role="region" aria-label="Rincian tren booking" tabIndex={0}>
              <table className="analytics-table">
                <thead>
                  <tr><th scope="col">Tanggal main</th>{statuses.map((status) => <th scope="col" key={status}>{statusLabels[status]}</th>)}</tr>
                </thead>
                <tbody>
                  {daily.map((day) => (
                    <tr key={day.date}><th scope="row">{shortDate(day.date)}</th>{statuses.map((status) => <td key={status}>{number.format(day[status])}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function Heatmap({ rows }: { rows: Report["heatmap"] }) {
  const peak = Math.max(0, ...rows.flatMap((row) => row.counts));

  return (
    <section className="panel analytics-panel" aria-labelledby="analytics-heatmap">
      <header><h2 id="analytics-heatmap">Jam ramai</h2><p>Jumlah jam terkonfirmasi di kedua lapangan, dikelompokkan menurut hari dan jam WIB.</p></header>
      {peak === 0 ? <p className="analytics-empty">Belum ada jam terkonfirmasi pada periode ini.</p> : (
        <table className="analytics-heatmap" aria-labelledby="analytics-heatmap">
          <thead><tr>
            <th scope="col">Jam</th>
            {weekdays.map(([short, label]) => <th key={short} scope="col"><abbr title={label}>{short}</abbr></th>)}
          </tr></thead>
          <tbody>
            {rows.map(({ hour, counts }) => (
              <tr key={hour}>
                <th scope="row">{hour}</th>
                {counts.map((count, index) => (
                  <td key={weekdays[index][0]} data-level={count === 0 ? 0 : Math.ceil((count / peak) * 4)}>{number.format(count)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function CourtComparison({ courts }: { courts: Report["courts"] }) {
  const maxHours = Math.max(1, ...courts.map((court) => court.confirmed_hours));

  return (
    <section className="panel analytics-panel" aria-labelledby="analytics-courts">
      <header><h2 id="analytics-courts">Perbandingan lapangan</h2><p>Jam terkonfirmasi dan nilai booking bertanda sudah dibayar pada tanggal main di periode ini.</p></header>
      {courts.length === 0 ? <p className="analytics-empty">Belum ada lapangan.</p> : (
        <div className="analytics-courts">
          {courts.map((court) => (
            <article className="analytics-court" key={court.id}>
              <h3>{court.name}</h3>
              <dl>
                <div><dt>Jam terkonfirmasi</dt><dd>{number.format(court.confirmed_hours)} jam</dd></div>
                <div><dt>Pembayaran tercatat</dt><dd>{rupiah(court.paid_total)}</dd></div>
              </dl>
              <div className="analytics-track" aria-hidden="true"><span style={{ width: (court.confirmed_hours / maxHours) * 100 + "%" }} /></div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function Analytics({ initialEnd }: { initialEnd: string }) {
  const [days, setDays] = useState(7);
  const [end, setEnd] = useState(initialEnd);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();
  const key = days + ":" + end + ":" + retry;
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    const controller = new AbortController();
    api<Report>("/admin/analytics?days=" + days + "&end=" + encodeURIComponent(end), { signal: controller.signal })
      .then((data) => setResult({ key, data }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key, denied: error instanceof ApiError && error.status === 401, error: errorMessage(error) });
        }
      });
    return () => controller.abort();
  }, [days, end, key]);

  const report = current?.data;

  return (
    <main className="shell main-content admin-page analytics-page" id="konten" tabIndex={-1}>
      <header className="analytics-hero">
        <div>
          <h1>Analitik operasional</h1>
          <p>Pantau tren booking, jam ramai, dan pembayaran menurut tanggal main.</p>
        </div>
        <Link className="secondary" href="/admin">Kalender admin</Link>
      </header>
      {current?.denied ? (
        <section className="panel stack analytics-message" aria-label="Akses analitik">
          <p>Masuk sebagai admin untuk melihat analitik.</p>
          <Link className="primary" href="/admin">Masuk admin</Link>
        </section>
      ) : (
        <>
          <div className="panel analytics-filter">
            <div className="analytics-period">
              <strong>Periode</strong>
              <div className="analytics-segment" role="group" aria-label="Pilihan periode">
                {[7, 30].map((period) => (
                  <button type="button" key={period} aria-pressed={days === period} onClick={() => setDays(period)}>{period} hari</button>
                ))}
              </div>
            </div>
            <label className="date-field">
              Tanggal akhir
              <input type="date" min="1000-01-30" max={latestDate} value={end} required onChange={(event) => {
                if (event.target.value && event.target.validity.valid) setEnd(event.target.value);
              }} />
            </label>
            {report && <p className="analytics-range">{longDate(report.start)} – {longDate(report.end)}</p>}
          </div>
          {!current && (
            <div className="panel analytics-loading" role="status">
              <p className="muted">Memuat analitik…</p>
              <span className="skeleton skeleton-slots" aria-hidden="true" />
            </div>
          )}
          {current?.error && (
            <div className="panel notice">
              <p role="alert">{current.error}</p>
              <button type="button" className="secondary" onClick={() => setRetry((value) => value + 1)}>Muat ulang</button>
            </div>
          )}
          {report && (
            <div className="analytics-report rise-in">
              <Trend daily={report.daily} />
              <div className="analytics-grid">
                <Heatmap rows={report.heatmap} />
                <CourtComparison courts={report.courts} />
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
