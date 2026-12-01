"use client";

import { useEffect, useState } from "react";
import { api, ApiError, deadlineLabel, errorMessage, formattedDate, hourRange, type BookingRecord } from "../shared";

type PendingBooking = Pick<BookingRecord, "code" | "court" | "starts_at" | "ends_at" | "confirmation_deadline">;

export function BookingInbox({ revision, disabled, onOpen, onUnauthorized }: {
  revision: number;
  disabled: boolean;
  onOpen: (code: string, date: string) => void;
  onUnauthorized: () => void;
}) {
  const [bookings, setBookings] = useState<PendingBooking[]>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;

    async function update() {
      if (document.hidden || inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        const result = await api<PendingBooking[]>("/admin/bookings/pending", { signal: controller.signal });
        if (!controller.signal.aborted) {
          setBookings(result);
          setError("");
        }
      } catch (problem) {
        if (controller.signal.aborted) return;
        if (problem instanceof ApiError && problem.status === 401) {
          onUnauthorized();
        } else {
          setError(errorMessage(problem));
        }
      } finally {
        inFlight = false;
      }
    }

    void update();
    const timer = window.setInterval(update, 20000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      controller.abort();
    };
  }, [onUnauthorized, reload, revision]);

  return (
    <section className="panel booking-inbox" aria-labelledby="booking-inbox-title" data-has-bookings={Boolean(bookings?.length)}>
      <header className="booking-inbox-header">
        <div>
          <h2 id="booking-inbox-title">Booking masuk</h2>
          <p>Menunggu konfirmasi dari semua tanggal.</p>
        </div>
        <div className="actions">
          {bookings && <span className="status" role="status" data-state={bookings.length ? "pending" : "confirmed"}>
            {bookings.length} menunggu
          </span>}
          <button type="button" className="secondary" onClick={() => setReload((value) => value + 1)}>Segarkan</button>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!bookings && !error && <p className="muted" role="status">Memuat booking masuk…</p>}
      {bookings?.length === 0 && !error && <p className="muted">Belum ada booking yang menunggu konfirmasi.</p>}
      {bookings && bookings.length > 0 && (
        <ul className="booking-inbox-list">
          {bookings.map((booking) => {
            const date = booking.starts_at.slice(0, 10);
            return (
              <li key={booking.code}>
                <button type="button" className="booking-inbox-item" disabled={disabled} onClick={() => onOpen(booking.code, date)}>
                  <span>
                    <strong>{booking.court} · {hourRange(booking.starts_at, booking.ends_at)}</strong>
                    <span>{formattedDate(date)}</span>
                  </span>
                  {booking.confirmation_deadline && (
                    <span className="booking-inbox-deadline">Konfirmasi sebelum <time dateTime={booking.confirmation_deadline}>
                      {deadlineLabel(booking.confirmation_deadline)}
                    </time></span>
                  )}
                  <span className="booking-inbox-open">Lihat reservasi <span aria-hidden="true">↗</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
