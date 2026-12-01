import { holdsSlots, hourRange, rupiah, statusLabels, type BookingRecord, type Court } from "../shared";

type Block = { id: number; court: string; starts_at: string; ends_at: string };
export type Day = { bookings: (BookingRecord & { name: string; whatsapp: string })[]; blocks: Block[] };

const hourOf = (time: string) => Number(time.slice(0, 2));
const scheduledHour = (timestamp: string) => hourOf(timestamp.slice(11));
const hourText = (hour: number) => String(hour).padStart(2, "0") + ":00";

export function AdminOverview({ day, courts }: { day: Day; courts: Court[] }) {
  const active = day.bookings.filter((booking) => holdsSlots(booking.status));
  const pending = active.filter((booking) => booking.status === "pending").length;
  const paid = day.bookings.reduce((amount, booking) => amount + (booking.paid ? booking.total : 0), 0);

  return (
    <section className="admin-overview" aria-labelledby="daily-summary-title">
      <h2 id="daily-summary-title">Ringkasan harian</h2>
      <dl className="admin-metrics">
        <div className="panel admin-metric" data-metric="queue">
          <dt>Menunggu konfirmasi</dt>
          <dd className="admin-metric-value value-in">{pending}</dd>
        </div>
        <div className="panel admin-metric" data-metric="paid">
          <dt>Pembayaran tercatat</dt>
          <dd className="admin-metric-value value-in">{rupiah(paid)}</dd>
          <dd className="muted">Booking bertanda sudah dibayar</dd>
        </div>
        <div className="panel admin-metric" data-metric="hours">
          <dt>Jam terpesan</dt>
          {courts.length === 0 && <dd>0 jam</dd>}
          {courts.map((court) => {
            const bookedHours = active.filter((booking) => booking.court === court.name)
              .reduce((hours, booking) => hours + scheduledHour(booking.ends_at) - scheduledHour(booking.starts_at), 0);
            return <dd className="admin-metric-court" key={court.id}>
              <span>{court.name}</span><strong>{bookedHours} jam</strong>
            </dd>;
          })}
        </div>
      </dl>
    </section>
  );
}

export function AdminCalendar({ day, courts, onOpenBlock }: { day: Day; courts: Court[]; onOpenBlock: (id: string) => void }) {
  const entries = [
    ...day.bookings.filter((booking) => holdsSlots(booking.status)).map((booking) => ({
      court: booking.court,
      start: scheduledHour(booking.starts_at),
      end: scheduledHour(booking.ends_at),
      state: booking.status,
      title: booking.name,
      detail: statusLabels[booking.status],
      href: "#booking-" + booking.code,
    })),
    ...day.blocks.map((block) => ({
      court: block.court,
      start: scheduledHour(block.starts_at),
      end: scheduledHour(block.ends_at),
      state: "blocked",
      title: "Ditutup",
      detail: hourRange(block.starts_at, block.ends_at),
      href: "#block-" + block.id,
    })),
  ];
  const columns = courts.map((court) => ({
    id: court.id,
    name: court.name,
    open: hourOf(court.opens_at),
    close: hourOf(court.closes_at),
    entries: entries.filter((entry) => entry.court === court.name),
  }));
  const first = Math.min(...columns.map((column) => column.open), ...entries.map((entry) => entry.start));
  const last = Math.max(...columns.map((column) => column.close), ...entries.map((entry) => entry.end));
  const hours = columns.length ? Array.from({ length: last - first }, (_, index) => first + index) : [];

  return (
    <section className="panel admin-calendar rise-in" aria-labelledby="daily-calendar-title">
      <header className="admin-calendar-heading">
        <h2 id="daily-calendar-title">Kalender harian</h2>
        <span>Waktu Indonesia Barat</span>
      </header>
      {hours.length === 0 ? <p className="muted">Jam lapangan belum tersedia.</p> : (
        <table className="admin-calendar-table" aria-labelledby="daily-calendar-title">
          <thead>
            <tr>
              <th className="calendar-time" scope="col">Jam</th>
              {columns.map((column) => <th key={column.id} scope="col">{column.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {hours.map((hour) => (
              <tr key={hour}>
                <th className="calendar-time" scope="row">{hourText(hour)}</th>
                {columns.map((column) => {
                  const entry = column.entries.find((item) => item.start <= hour && hour < item.end);
                  if (entry) {
                    return entry.start === hour && (
                      <td key={column.id} className="calendar-occupied" data-state={entry.state} rowSpan={entry.end - entry.start}>
                        <a href={entry.href} className="calendar-entry" onClick={entry.state === "blocked" ? () => onOpenBlock(entry.href.slice(1)) : undefined}>
                          <strong>{entry.title}</strong>
                          <span>{entry.detail}</span>
                        </a>
                      </td>
                    );
                  }
                  const open = column.open <= hour && hour < column.close;
                  return <td key={column.id} className="calendar-open" data-outside={!open}>
                    {open ? "Kosong" : "Di luar jam buka"}
                  </td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
