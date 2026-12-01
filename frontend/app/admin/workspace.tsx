"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, deadlineLabel, errorMessage, formattedDate, holdsSlots, hourRange, latestDate, rupiah, statusLabels, type Court } from "../shared";
import { AdminCalendar, AdminOverview, type Day } from "./calendar";
import { BookingInbox } from "./booking-inbox";

type Session = { name: string | null; csrf: string };
const adminViews = [
  { id: "schedule", label: "Kalender" },
  { id: "blocks", label: "Penutupan slot" },
  { id: "rates", label: "Tarif dan jam buka" },
] as const;
type AdminView = (typeof adminViews)[number]["id"];

const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, "0") + ":00");

function HourOptions({ values = hours }: { values?: string[] }) {
  return values.map((hour) => <option key={hour}>{hour}</option>);
}

function focusRecord(id: string) {
  const record = document.getElementById(id);
  if (!record?.getClientRects().length) return false;
  record.focus({ preventScroll: true });
  record.scrollIntoView({ block: "start" });
  return true;
}

export function Admin({ today }: { today: string }) {
  const [session, setSession] = useState<Session>();
  const [sessionRequest, refreshSession] = useState(0);
  const [date, setDate] = useState(today);
  const [adminView, setAdminView] = useState<AdminView>("schedule");
  const [day, setDay] = useState<{ date: string; version: number; data?: Day; error?: string }>();
  const [courts, setCourts] = useState<Court[]>([]);
  const [version, refreshDay] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const requestedBooking = useRef<{ code: string; date: string }>(null);
  const adminName = session?.name;
  const visibleDay = day?.date === date ? day : undefined;
  const updatingDay = Boolean(visibleDay?.data && visibleDay.version !== version);
  const busyAction = busy || updatingDay;
  const nextDeadline = (!updatingDay ? visibleDay?.data?.bookings : undefined)?.flatMap((booking) => (
    booking.status === "pending" && booking.confirmation_deadline ? [booking.confirmation_deadline] : []
  )).sort()[0];

  const recheckSession = useCallback(() => {
    setSession(undefined);
    refreshSession((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api<Session>("/admin/session", { signal: controller.signal })
      .then(setSession)
      .catch((problem: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(problem));
      });
    return () => controller.abort();
  }, [sessionRequest]);

  useEffect(() => {
    if (!adminName) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([api<Day>("/admin/bookings?date=" + encodeURIComponent(date), options), api<Court[]>("/courts", options)])
      .then(([data, courtList]) => {
        setDay({ date, version, data });
        setCourts(courtList);
      })
      .catch((problem: unknown) => {
        if (controller.signal.aborted) return;
        if (problem instanceof ApiError && problem.status === 401) {
          recheckSession();
        } else {
          setDay({ date, version, error: errorMessage(problem) });
        }
      });
    return () => controller.abort();
  }, [adminName, date, recheckSession, version]);

  useEffect(() => {
    if (!nextDeadline || busy) return;
    const delay = Math.max(5000, Date.parse(nextDeadline) - Date.now() + 250);
    const timer = window.setTimeout(() => refreshDay((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [busy, nextDeadline, version]);

  useEffect(() => {
    const target = requestedBooking.current;
    if (!target || target.date !== date || !visibleDay?.data || updatingDay || adminView !== "schedule") return;
    requestedBooking.current = null;
    focusRecord("booking-" + target.code);
  }, [adminView, date, updatingDay, visibleDay?.data]);

  function openInboxBooking(code: string, playDate: string) {
    setError("");
    setMessage("");
    setAdminView("schedule");
    if (playDate === date && !updatingDay && focusRecord("booking-" + code)) {
      requestedBooking.current = null;
      return;
    }
    requestedBooking.current = { code, date: playDate };
    if (playDate !== date) {
      setDate(playDate);
    } else if (!updatingDay && !visibleDay?.data?.bookings.some((booking) => booking.code === code)) {
      refreshDay((value) => value + 1);
    }
  }

  function selectAdminView(view: AdminView) {
    setAdminView(view);
    const target = view === "schedule" ? "daily-summary-title" : "admin-" + view;
    requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: "start" }));
  }

  async function mutate(path: string, method: string, body?: Record<string, unknown>) {
    if (!session || busyAction) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await api<Session | undefined>(path, {
        method,
        headers: { "X-CSRF-TOKEN": session.csrf },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (path === "/admin/login") {
        setSession(result);
      } else if (path === "/admin/logout") {
        setSession(undefined);
        setAdminView("schedule");
        setDay(undefined);
        setCourts([]);
        refreshSession((value) => value + 1);
      } else {
        refreshDay((value) => value + 1);
        setMessage("Perubahan disimpan.");
      }
    } catch (problem) {
      setError(errorMessage(problem));
      if (problem instanceof ApiError && (problem.status === 401 || problem.status === 419)) {
        recheckSession();
      } else if (problem instanceof ApiError && problem.status === 409 && path === "/admin/bookings") {
        refreshDay((value) => value + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, path: string, method: string, fields: Record<string, unknown> = {}) {
    event.preventDefault();
    void mutate(path, method, { ...Object.fromEntries(new FormData(event.currentTarget)), ...fields });
  }

  return (
    <main className={"shell main-content admin-page" + (adminName ? "" : " narrow")} data-admin-view={adminView} id="konten" tabIndex={-1}>
      <div className="hero admin-hero" data-authenticated={Boolean(adminName)}>
        <div>
          <h1>{adminName ? "Kelola lapangan" : "Masuk admin"}</h1>
          {!adminName && <p>Gunakan akun pengelola untuk membuka jadwal admin.</p>}
        </div>
        {adminName && (
          <div className="admin-account">
            <span>{adminName}</span>
            <button className="secondary" disabled={busyAction} onClick={() => mutate("/admin/logout", "POST")}>Keluar</button>
          </div>
        )}
      </div>
      {error && <p className="panel error" role="alert">{error}</p>}
      {message && <p className="notice success" role="status">{message}</p>}
      {!session && !error && <p className="panel notice" role="status">Memuat sesi…</p>}
      {!session && error && <button className="secondary" onClick={() => {
        setError("");
        refreshSession((value) => value + 1);
      }}>Muat ulang sesi</button>}
      {session && !adminName && (
        <form className="panel stack admin-login rise-in" onSubmit={(event) => submit(event, "/admin/login", "POST")}>
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <label>Kata sandi<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="primary" disabled={busy} aria-busy={busy}>{busy ? "Masuk…" : "Masuk"}</button>
        </form>
      )}
      {adminName && (
        <>
          {visibleDay?.data && <div className="admin-view-switch" role="group" aria-label="Tampilan pengelolaan">
            {adminViews.map(({ id, label }) => (
              <button type="button" key={id} aria-controls={"admin-" + id} aria-pressed={adminView === id} onClick={() => selectAdminView(id)}>
                {label}
              </button>
            ))}
          </div>}
          <div className="admin-toolbar">
            <BookingInbox revision={version} disabled={busy} onOpen={openInboxBooking} onUnauthorized={recheckSession} />
            <div className="panel admin-date">
              <label className="date-field">
                Tanggal jadwal
                <input type="date" min="1000-01-01" max={latestDate} value={date} disabled={busy} required onChange={(event) => {
                  if (!event.target.value || !event.target.validity.valid) return;
                  requestedBooking.current = null;
                  setDate(event.target.value);
                  setError("");
                  setMessage("");
                }} />
              </label>
              <div className="admin-date-context">
                <strong>{formattedDate(date)}</strong>
                <nav aria-label="Bagian pengelolaan">
                  {visibleDay?.data && (
                    <>
                      <a className="admin-jump-schedule" href="#reservations-title">Reservasi</a>
                      <a className="admin-jump-settings" href="#blocks-title">Penutupan slot</a>
                      <a className="admin-jump-settings" href="#courts-title">Tarif dan jam buka</a>
                    </>
                  )}
                  <Link href={"/admin/analitik?end=" + encodeURIComponent(date)}>Analitik</Link>
                </nav>
              </div>
            </div>
          </div>
          {!visibleDay && (
            <div className="panel court-placeholder" role="status">
              <span className="muted">Memuat reservasi…</span>
              <span className="skeleton skeleton-slots" aria-hidden="true" />
            </div>
          )}
          {visibleDay?.error && <div className="panel notice">
            <p role="alert">{visibleDay.error}</p>
            <button className="secondary" onClick={() => refreshDay((value) => value + 1)}>Muat ulang</button>
          </div>}
          {visibleDay?.data && (
            <>
              {updatingDay && <span className="sr-only" role="status">Memperbarui jadwal…</span>}
              <AdminOverview day={visibleDay.data} courts={courts} />
              <div className="admin-layout">
                <div className="admin-column" id="admin-schedule">
                  <AdminCalendar day={visibleDay.data} courts={courts} onOpenBlock={(id) => {
                    if (document.getElementById(id)?.getClientRects().length) return;
                    setAdminView("blocks");
                    requestAnimationFrame(() => focusRecord(id));
                  }} />
                  <section className="panel stack" aria-labelledby="reservations-title">
                    <h2 id="reservations-title">Reservasi</h2>
                    {visibleDay.data.bookings.length === 0 && <p className="muted">Belum ada reservasi pada jadwal {formattedDate(date)}.</p>}
                    {visibleDay.data.bookings.map((booking) => (
                      <article className="record stack admin-record-target" key={booking.code} id={"booking-" + booking.code} tabIndex={-1}>
                        <div className="record-title">
                          <h3>{booking.name}</h3>
                          <span className="status" data-state={booking.status}>{statusLabels[booking.status]}</span>
                        </div>
                        <p>{booking.court} · {hourRange(booking.starts_at, booking.ends_at)}</p>
                        {booking.status === "pending" && booking.confirmation_deadline && (
                          <p className="muted">Batas konfirmasi <time dateTime={booking.confirmation_deadline}>{deadlineLabel(booking.confirmation_deadline)}</time>.</p>
                        )}
                        <p className="muted">{booking.whatsapp} · {booking.code}</p>
                        <p><strong>{rupiah(booking.total)}</strong> · {booking.paid ? "Sudah dibayar" : "Belum dibayar"}</p>
                        {holdsSlots(booking.status) && <div className="actions">
                          {booking.status === "pending" && <button className="primary" disabled={busyAction} onClick={() => mutate("/admin/bookings", "PATCH", { code: booking.code, status: "confirmed" })}>Konfirmasi</button>}
                          <button className="secondary" disabled={busyAction} onClick={() => mutate("/admin/bookings", "PATCH", { code: booking.code, paid: !booking.paid })}>{booking.paid ? "Tandai belum bayar" : "Catat pembayaran"}</button>
                          <button className="danger" disabled={busyAction} onClick={() => {
                            if (window.confirm("Batalkan booking ini dan buka kembali slotnya?")) {
                              void mutate("/admin/bookings", "PATCH", { code: booking.code, status: "cancelled" });
                            }
                          }}>Batalkan</button>
                        </div>}
                      </article>
                    ))}
                  </section>
                </div>
                <div className="admin-column admin-settings-column">
                  <section className="panel stack admin-settings" id="admin-blocks" aria-labelledby="blocks-title">
                    <div>
                      <h2 id="blocks-title">Penutupan slot</h2>
                      <p className="admin-settings-date muted">{formattedDate(date)}</p>
                    </div>
                    {date >= today && courts.length > 0 && (
                      <form className="stack" onSubmit={(event) => submit(event, "/admin/blocks", "POST", { date })}>
                        <label>Lapangan<select name="court_id">{courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}</select></label>
                        <div className="fields">
                          <label>Jam mulai<select name="start" defaultValue="18:00"><HourOptions /></select></label>
                          <label>Durasi (jam)<input type="number" name="duration" min={1} max={23} defaultValue={1} required /></label>
                        </div>
                        <button className="secondary" disabled={busyAction}>Tutup slot</button>
                      </form>
                    )}
                    {visibleDay.data.blocks.length === 0 && <p className="muted">Tidak ada slot yang ditutup.</p>}
                    {visibleDay.data.blocks.map((block) => <div className="record stack admin-record-target" key={block.id} id={"block-" + block.id} tabIndex={-1}>
                      <p><strong>{block.court}</strong> · {hourRange(block.starts_at, block.ends_at)}</p>
                      <button className="secondary" disabled={busyAction} onClick={() => mutate("/admin/blocks/" + block.id, "DELETE")}>Buka kembali</button>
                    </div>)}
                  </section>
                  <section className="panel stack admin-settings" id="admin-rates" aria-labelledby="courts-title">
                    <h2 id="courts-title">Tarif dan jam buka</h2>
                    {courts.map((court) => <form key={court.id} className="record stack" onSubmit={(event) => submit(event, "/admin/courts/" + court.id, "PATCH")}>
                      <h3>{court.name}</h3>
                      <label>Tarif (Rp/jam)<input type="number" name="rate" min={1} max={100000000} defaultValue={court.rate} required /></label>
                      <div className="fields">
                        <label>Buka<select name="opens_at" defaultValue={court.opens_at}><HourOptions values={hours.slice(0, -1)} /></select></label>
                        <label>Tutup<select name="closes_at" defaultValue={court.closes_at}><HourOptions values={hours.slice(1)} /></select></label>
                      </div>
                      <button className="secondary" disabled={busyAction}>Simpan {court.name}</button>
                    </form>)}
                  </section>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
