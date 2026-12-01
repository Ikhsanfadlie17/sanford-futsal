"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { BrandMark, brandName } from "../brand-mark";
import { api, deadlineLabel, errorMessage, formattedDate, hourRange, rupiah, statusLabels, type BookingRecord } from "../shared";

function findBooking(code: string, signal?: AbortSignal) {
  return api<BookingRecord>("/bookings/track", { method: "POST", body: JSON.stringify({ code }), signal });
}

export function Tracker() {
  const [booking, setBooking] = useState<BookingRecord>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fragmentCode = new URLSearchParams(url.hash.slice(1)).get("kode");
    const queryCode = url.searchParams.get("kode");
    const code = fragmentCode ?? queryCode;
    if (code === null) return;
    if (codeInput.current && /^[A-Za-z0-9]{12}$/.test(code)) {
      codeInput.current.value = code.toUpperCase();
    }
    url.searchParams.delete("kode");
    if (fragmentCode !== null) url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }, []);

  useEffect(() => {
    if (booking?.status !== "pending" || !booking.confirmation_deadline) return;
    const controller = new AbortController();
    const delay = Math.max(5000, Date.parse(booking.confirmation_deadline) - Date.now() + 250);
    const timer = window.setTimeout(() => {
      findBooking(booking.code, controller.signal)
        .then((updated) => setBooking((current) => current === booking ? updated : current))
        .catch((problem: unknown) => {
          if (!controller.signal.aborted) setError(errorMessage(problem));
        });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [booking]);

  async function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).trim().toUpperCase();
    setBooking(undefined);
    setError("");
    setBusy(true);
    try {
      setBooking(await findBooking(code));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell main-content tracker-page" id="konten" tabIndex={-1}>
      <div className="tracker-intro">
        <BrandMark alt={brandName} />
        <h1>Cek booking</h1>
        <p>Masukkan kode yang kamu dapat setelah memesan lapangan.</p>
      </div>
      <div className="tracker-content">
        <form className="panel stack tracker-form" onSubmit={track}>
          <label>Kode booking<input ref={codeInput} name="code" pattern="[A-Za-z0-9]{12}" maxLength={12} autoCapitalize="characters" spellCheck={false} required /></label>
          <button className="primary" disabled={busy} aria-busy={busy}>{busy ? "Mengecek…" : "Lihat status"}</button>
        </form>
        {error && <p className="panel error rise-in" role="alert">{error}</p>}
        {booking && (
          <section className="panel stack tracker-result rise-in" aria-label="Hasil pencarian" aria-live="polite">
            <div className="tracker-result-head">
              <h2>{booking.court}</h2>
              <span className="status value-in" key={booking.status} data-state={booking.status}>{statusLabels[booking.status]}</span>
            </div>
            <p>{formattedDate(booking.starts_at.slice(0, 10))} · {hourRange(booking.starts_at, booking.ends_at)}</p>
            {booking.status === "pending" && booking.confirmation_deadline && (
              <p className="tracker-deadline">Batas konfirmasi <time dateTime={booking.confirmation_deadline}>{deadlineLabel(booking.confirmation_deadline)}</time>.</p>
            )}
            {booking.status === "expired" && (
              <div className="stack">
                <p>Waktu konfirmasi habis. Kamu bisa memilih jadwal dan mengajukan booking baru.</p>
                <Link className="secondary" href="/#jadwal">Pilih jadwal baru</Link>
              </div>
            )}
            <div className="total"><span>{booking.paid ? "Sudah dibayar" : "Belum dibayar"}</span><strong>{rupiah(booking.total)}</strong></div>
          </section>
        )}
      </div>
    </main>
  );
}
