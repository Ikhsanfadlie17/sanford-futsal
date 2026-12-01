export type Slot = { start: string; status: "available" | "unavailable" | "past" };

export type Court = {
  id: number;
  name: string;
  rate: number;
  opens_at: string;
  closes_at: string;
};

export type ScheduledCourt = Court & { slots: Slot[] };

export type BookingRecord = {
  code: string;
  court: string;
  starts_at: string;
  ends_at: string;
  total: number;
  status: "pending" | "confirmed" | "cancelled" | "expired";
  paid: boolean;
  confirmation_deadline: string | null;
};

const money = new Intl.NumberFormat("id-ID");
const dateLabel = new Intl.DateTimeFormat("id-ID", {
  weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
});

export const rupiah = (value: number) => "Rp" + money.format(value);
export const formattedDate = (date: string) => dateLabel.format(new Date(date + "T00:00:00Z"));
export const hourRange = (start: string, end: string) => start.slice(11, 16) + "–" + end.slice(11, 16) + " WIB";
export const deadlineLabel = (value: string) => formattedDate(value.slice(0, 10)) + " pukul " + value.slice(11, 19) + " WIB";
export const holdsSlots = (status: BookingRecord["status"]) => status === "pending" || status === "confirmed";
export const statusLabels = {
  pending: "Menunggu konfirmasi", confirmed: "Dikonfirmasi", cancelled: "Dibatalkan", expired: "Kedaluwarsa",
};
export const latestDate = "9999-12-30";

export function todayWib() {
  return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date());
}

export function nextHour(start: string) {
  return String(Number(start.slice(0, 2)) + 1).padStart(2, "0") + ":00";
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string[]>) {
    super(message);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body) headers.set("Content-Type", "application/json");

  const response = await fetch("/api" + path, { ...options, headers, cache: "no-store" });
  if (response.status === 204) return undefined as T;

  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    throw new ApiError(
      response.status < 500 && result?.message ? result.message : "Layanan belum bisa dihubungi. Coba lagi.",
      response.status,
      result?.errors,
    );
  }
  return result.data;
}

export function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : "Layanan belum bisa dihubungi. Coba lagi.";
}
