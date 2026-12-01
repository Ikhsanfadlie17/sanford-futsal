"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  api, ApiError, deadlineLabel, errorMessage, formattedDate, hourRange, nextHour, rupiah, statusLabels,
  type BookingRecord, type ScheduledCourt,
} from "./shared";

type Selection = { court: number; first: number; last: number };
type Schedule = { key: string; courts: ScheduledCourt[]; error?: string };

const slotLabel = { available: "Tersedia", unavailable: "Tidak tersedia", past: "Sudah lewat" };
const maxBookingHours = 4;
const dayName = new Intl.DateTimeFormat("id-ID", { weekday: "short", timeZone: "UTC" });
const monthDay = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });

function upcomingDays(today: string) {
  const first = Date.parse(today + "T00:00:00Z");
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(first + index * 86400000);
    return { key: day.toISOString().slice(0, 10), weekday: dayName.format(day), label: monthDay.format(day) };
  });
}

export function Booking({ today }: { today: string }) {
  const maxBookingDay = new Date(today + "T00:00:00Z");
  maxBookingDay.setUTCDate(maxBookingDay.getUTCDate() + 60);
  const lastBookingDate = maxBookingDay.toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [version, setVersion] = useState(0);
  const [schedule, setSchedule] = useState<Schedule>();
  const [selection, setSelection] = useState<Selection>();
  const [booking, setBooking] = useState<BookingRecord>();
  const [requestError, setRequestError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [copied, setCopied] = useState<{ code: string; success: boolean }>();
  const lastRequest = useRef<{ payload: string; id: string } | null>(null);
  const summary = useRef<HTMLElement>(null);
  const key = date + ":" + version;

  useEffect(() => {
    const controller = new AbortController();
    api<ScheduledCourt[]>("/availability?date=" + encodeURIComponent(date), { signal: controller.signal })
      .then((courts) => setSchedule({ key, courts }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setSchedule({ key, courts: [], error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [date, key]);

  useEffect(() => {
    if (!summary.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setSummaryVisible(entry.isIntersecting), {
      rootMargin: "0px 0px -76px 0px",
    });
    observer.observe(summary.current);
    return () => observer.disconnect();
  }, []);

  const current = schedule?.key === key ? schedule : undefined;
  const catalogDate = monthDay.format(new Date(date + "T00:00:00Z"));
  const court = current?.courts.find((item) => item.id === selection?.court);
  const range = selection && court && {
    start: court.slots[selection.first].start,
    end: nextHour(court.slots[selection.last].start),
    duration: selection.last - selection.first + 1,
  };

  function changeDate(value: string) {
    if (date === value) return;
    setDate(value);
    setSelection(undefined);
    setBooking(undefined);
    setRequestError("");
  }

  function chooseSlot(item: ScheduledCourt, index: number) {
    setBooking(undefined);
    setRequestError("");
    if (selection?.court === item.id && selection.first === index && selection.last === index) {
      setSelection(undefined);
      return;
    }
    const anchor = selection?.court === item.id ? selection.first : index;
    const first = Math.min(anchor, index);
    const last = Math.max(anchor, index);
    const canExtend = last - first + 1 <= maxBookingHours
      && item.slots.slice(first, last + 1).every(({ status }) => status === "available");
    setSelection(canExtend ? { court: item.id, first, last } : { court: item.id, first: index, last: index });
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied({ code, success: true });
    } catch {
      setCopied({ code, success: false });
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!court || !range || submitting) return;
    const fields = new FormData(event.currentTarget);
    setSubmitting(true);
    setRequestError("");
    try {
      const payload = { ...Object.fromEntries(fields), court_id: court.id, date, start: range.start, duration: range.duration, expected_rate: court.rate };
      const serialized = JSON.stringify(payload);
      if (lastRequest.current?.payload !== serialized) {
        lastRequest.current = { payload: serialized, id: crypto.randomUUID() };
      }
      const result = await api<BookingRecord>("/bookings", {
        method: "POST",
        body: JSON.stringify({ ...payload, request_id: lastRequest.current.id }),
      });
      lastRequest.current = null;
      setBooking(result);
      setSelection(undefined);
      setVersion((value) => value + 1);
    } catch (error) {
      setRequestError(errorMessage(error));
      if (error instanceof ApiError && (error.status === 409 || error.fields?.start)) {
        setSelection(undefined);
        setVersion((value) => value + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="shell booking-main" id="konten" tabIndex={-1} data-checkout={Boolean(court && range && !summaryVisible)}>
      <section className="venue-hero" aria-labelledby="venue-title">
        <Image src="/futsal/hero.webp" alt="" fill sizes="(max-width: 650px) 100vw, 1220px" fetchPriority="high" loading="eager" unoptimized />
        <div className="venue-hero-copy">
          <h1 id="venue-title">Booking<br /><span>lapangan futsal.</span></h1>
          <p>Pilih Rumput Sintetis atau Matras, atur jam main, dan bayar di lokasi.</p>
          <a href="#lapangan" className="venue-cta">Pilih lapangan <span aria-hidden="true">↘</span></a>
        </div>
        <span className="venue-photo-note">Ilustrasi lapangan</span>
      </section>

      <section className="venue-catalog" id="lapangan" aria-labelledby="lapangan-title">
        <header className="venue-catalog-heading">
          <h2 id="lapangan-title">Pilih lapangan</h2>
          <span>Foto ilustrasi</span>
        </header>
        {schedule?.courts.length ? (
          <div className="venue-grid">
            {schedule.courts.map((item) => {
              const count = current?.courts.find((court) => court.id === item.id)?.slots
                .filter((slot) => slot.status === "available").length;
              return (
                <a key={item.id} className="venue-card" href={"#court-" + item.id}>
                  <div className="venue-card-image">
                    <Image src={item.name === "Matras" ? "/futsal/mat.webp" : "/futsal/turf.webp"} alt="" fill sizes="(max-width: 640px) 50vw, 600px" unoptimized />
                  </div>
                  <div className="venue-card-caption">
                    <div>
                      <strong>{item.name}</strong>
                      <span>{rupiah(item.rate)} / jam</span>
                      <span className="court-availability" data-available={count !== undefined && count > 0}>
                        {count !== undefined ? count + " slot tersedia · " + catalogDate : current?.error ? "Jadwal belum terbaca" : "Memuat ketersediaan…"}
                      </span>
                    </div>
                    <span className="venue-card-link">Lihat jadwal <span aria-hidden="true">↗</span></span>
                  </div>
                </a>
              );
            })}
          </div>
        ) : !current && (
          <div role="status" className="venue-grid">
            <span className="sr-only">Memuat pilihan lapangan…</span>
            <div className="venue-card-placeholder skeleton" aria-hidden="true" />
            <div className="venue-card-placeholder skeleton" aria-hidden="true" />
          </div>
        )}
        {!schedule?.courts.length && current?.error && <a href="#jadwal">Lihat status jadwal</a>}
      </section>

      <section className="venue-booking" id="jadwal" aria-labelledby="jadwal-title">
        <div className="venue-section-heading">
          <h2 id="jadwal-title">Jadwal lapangan</h2>
          <div className="slot-legend" aria-label="Keterangan slot">
            <span data-kind="available">Tersedia</span>
            <span data-kind="selected">Dipilih</span>
            <span data-kind="closed">Tidak tersedia</span>
          </div>
        </div>
        <div className="booking-layout">
          <section aria-label="Jadwal dan pilihan jam" className="schedule-column">
            <div className="schedule-toolbar">
              <label className="date-field">
                Tanggal main
                <input type="date" min={today} max={lastBookingDate} value={date} disabled={submitting} required onChange={(event) => {
                  if (!event.target.value || !event.target.validity.valid) return;
                  changeDate(event.target.value);
                }} />
              </label>
              <div className="day-caption"><strong>{formattedDate(date)}</strong><span>Waktu Indonesia Barat</span></div>
            </div>
            <div className="quick-dates" role="group" aria-label="Pilih tanggal cepat">
              {upcomingDays(today).map((day, index) => (
                <button type="button" key={day.key} aria-pressed={date === day.key} disabled={submitting} onClick={() => changeDate(day.key)}>
                  <span>{index === 0 ? "Hari ini" : day.weekday}</span>
                  <strong>{day.label}</strong>
                </button>
              ))}
            </div>
            <div className="schedule-content" aria-busy={!current}>
              {!current && (
                <div className="schedule-placeholder" role="status">
                  <span className="sr-only">Memuat jadwal lapangan…</span>
                  {(schedule?.courts.length ? schedule.courts : [{ id: 1 }, { id: 2 }]).map((item) => (
                    <div className="panel court-placeholder" key={item.id} id={"court-" + item.id} aria-hidden="true">
                      <span className="skeleton skeleton-heading" />
                      <span className="skeleton skeleton-slots" />
                    </div>
                  ))}
                </div>
              )}
              {current?.error && (
                <div className="panel notice">
                  <p role="alert">{current.error}</p>
                  <button className="secondary" onClick={() => setVersion((value) => value + 1)}>Muat ulang</button>
                </div>
              )}
              {current && !current.error && current.courts.length === 0 &&
                <p className="panel notice">Jadwal lapangan belum tersedia.</p>}
              {current?.courts.map((item) => (
                <article className="panel court rise-in" id={"court-" + item.id} tabIndex={-1} key={item.id} aria-labelledby={"court-title-" + item.id}>
                  <header className="court-heading">
                    <div><h3 id={"court-title-" + item.id}>{item.name}</h3><p>{item.opens_at}–{item.closes_at} WIB</p></div>
                    <span className="rate"><strong>{rupiah(item.rate)}</strong> / jam</span>
                  </header>
                  {item.slots.every((slot) => slot.status !== "available") &&
                    <p className="muted">Tidak ada jam yang bisa dipesan untuk tanggal ini.</p>}
                  <div className="slots">
                    {item.slots.map((slot, index) => (
                      <button
                        key={slot.start}
                        type="button"
                        className="slot"
                        data-status={slot.status}
                        aria-label={item.name + ", " + slot.start + ", " + slotLabel[slot.status]}
                        aria-pressed={selection?.court === item.id && index >= selection.first && index <= selection.last}
                        disabled={slot.status !== "available" || submitting}
                        onClick={() => chooseSlot(item, index)}
                      >{slot.start}</button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
            <p className="slot-tip">Pilih jam pertama lalu jam terakhir untuk booking hingga {maxBookingHours} jam berurutan.</p>
          </section>
          <aside className="panel summary" ref={summary} id="ringkasan" tabIndex={-1} aria-labelledby="summary-title" data-ready={Boolean(court || booking)}>
            <h2 id="summary-title">{booking?.status === "expired" ? "Booking kedaluwarsa" : booking ? "Booking diterima" : "Ringkasan booking"}</h2>
            {requestError && <p className="error" role="alert">{requestError}</p>}
            {booking ? (
              <div role="status" className="receipt rise-in">
                <span className="status" data-state={booking.status}>{statusLabels[booking.status]}</span>
                <p>Simpan kode ini untuk mengecek status.</p>
                <div className="booking-code-ticket">
                  <strong className="booking-code">{booking.code}</strong>
                  <button type="button" className="secondary" onClick={() => copyCode(booking.code)}>
                    {copied?.code === booking.code && copied.success ? "Tersalin" : "Salin kode"}
                  </button>
                </div>
                {copied?.code === booking.code && !copied.success && <p className="muted">Pilih dan salin kode di atas.</p>}
                <p>{booking.court} · {hourRange(booking.starts_at, booking.ends_at)}</p>
                {booking.status === "pending" && booking.confirmation_deadline && (
                  <p>Batas konfirmasi <time dateTime={booking.confirmation_deadline}>{deadlineLabel(booking.confirmation_deadline)}</time>.</p>
                )}
                <div className="total"><span>Total</span><strong>{rupiah(booking.total)}</strong></div>
                <Link className="primary" href={"/cek#kode=" + booking.code}>Cek status booking</Link>
              </div>
            ) : court && range ? (
              <form className="stack rise-in" onSubmit={submit}>
                <div className="selection-detail">
                  <strong>{court.name}</strong><span>{range.start}–{range.end} WIB · {range.duration} jam</span>
                </div>
                <label>Nama pemesan<input name="name" autoComplete="name" maxLength={100} required /></label>
                <label>Nomor WhatsApp<input name="whatsapp" type="tel" autoComplete="tel" maxLength={24} required /></label>
                <div className="total" aria-live="polite"><span>Total</span><strong key={court.rate * range.duration} className="value-in">{rupiah(court.rate * range.duration)}</strong></div>
                <button className="primary" disabled={submitting} aria-busy={submitting}>{submitting ? "Mengirim…" : "Ajukan booking"}</button>
              </form>
            ) : (
              <p className="muted">Pilih jam yang tersedia untuk melihat total dan mengisi data pemesan.</p>
            )}
          </aside>
        </div>
      </section>
      {court && range && !summaryVisible && (
        <div className="mobile-checkout rise-in">
          <div><span>{range.duration} jam · {court.name}</span><strong>{rupiah(court.rate * range.duration)}</strong></div>
          <a className="primary" href="#ringkasan">Lanjut ke ringkasan</a>
        </div>
      )}
    </main>
  );
}
