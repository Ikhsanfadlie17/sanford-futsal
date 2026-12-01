<?php

namespace App;

use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use stdClass;

class FutsalSchedule
{
    public const ZONE = 'Asia/Jakarta';

    public const HOUR_RULE = 'regex:/^(?:[01][0-9]|2[0-3]):00$/D';

    private const PUBLIC_BOOKING_DAYS = 60;

    private const PENDING_PER_CONTACT = 2;

    private const PENDING_PER_ORIGIN = 3;

    public function availability(string $date): array
    {
        $day = CarbonImmutable::parse($date, self::ZONE);
        $now = CarbonImmutable::now(self::ZONE);
        $this->expirePending($this->bookingsOn($day), $now);
        $allocated = DB::table('court_slot_allocations')
            ->where('starts_at', '>=', $day->toDateTimeString())
            ->where('starts_at', '<', $day->addDay()->toDateTimeString())
            ->get()
            ->groupBy('court_id')
            ->map(fn ($slots) => $slots->keyBy('starts_at'));

        return DB::table('courts')->orderBy('id')->get()->map(function (stdClass $court) use ($date, $now, $allocated) {
            $start = CarbonImmutable::parse("$date {$court->opens_at}", self::ZONE);
            $close = CarbonImmutable::parse("$date {$court->closes_at}", self::ZONE);
            $slots = [];

            for ($slot = $start; $slot < $close; $slot = $slot->addHour()) {
                $status = 'available';
                if (isset($allocated[$court->id][$slot->toDateTimeString()])) {
                    $status = 'unavailable';
                } elseif ($slot <= $now) {
                    $status = 'past';
                }
                $slots[] = ['start' => $slot->format('H:i'), 'status' => $status];
            }

            return [...(array) $court, 'slots' => $slots];
        })->all();
    }

    public function reserve(array $data, bool $isBlock = false): stdClass
    {
        $start = CarbonImmutable::parse($data['date'].' '.$data['start'], self::ZONE);
        $end = $start->addHours((int) $data['duration']);
        $requestId = isset($data['request_id']) ? strtolower($data['request_id']) : null;
        $times = [
            'court_id' => (int) $data['court_id'],
            'starts_at' => $start->toDateTimeString(),
            'ends_at' => $end->toDateTimeString(),
        ];

        try {
            return DB::transaction(function () use ($data, $isBlock, $requestId, $times, $start, $end) {
                $courts = DB::table('courts')->lockForUpdate();
                // Public requests share the contact quota across all courts.
                $court = $isBlock
                    ? $courts->find($data['court_id'])
                    : $courts->orderBy('id')->get()->firstWhere('id', $data['court_id']);
                abort_unless($court, 404, 'Lapangan tidak ditemukan.');
                $now = CarbonImmutable::now(self::ZONE);
                $this->expirePending($this->bookingsOn($start)->where('court_id', $court->id), $now);

                if ($previous = $this->previousRequest($requestId, $times, $data)) {
                    return $previous;
                }

                $closes = CarbonImmutable::parse($data['date'].' '.$court->closes_at, self::ZONE);

                if ($start <= $now) {
                    throw ValidationException::withMessages(['start' => 'Pilih jam yang belum lewat.']);
                }
                if (! $isBlock && $start->startOfDay() > $now->startOfDay()->addDays(self::PUBLIC_BOOKING_DAYS)) {
                    throw ValidationException::withMessages(['date' => 'Booking dibuka sampai 60 hari ke depan.']);
                }
                if ($data['start'] < $court->opens_at || $end > $closes) {
                    throw ValidationException::withMessages(['start' => 'Rentang waktu berada di luar jam operasional.']);
                }
                if (isset($data['expected_rate']) && (int) $data['expected_rate'] !== (int) $court->rate) {
                    abort(409, 'Tarif lapangan berubah. Cek harga terbaru sebelum memesan.');
                }

                $record = $times;
                $table = 'slot_blocks';
                if (! $isBlock) {
                    $pending = DB::table('bookings')->where('status', 'pending')
                        ->where('confirmation_deadline', '>', $now->toDateTimeString());
                    if ((clone $pending)->whereIn('whatsapp', $this->contactVariants($data['whatsapp']))->count() >= self::PENDING_PER_CONTACT) {
                        throw ValidationException::withMessages(['whatsapp' => 'Nomor ini sudah memiliki dua booking yang menunggu konfirmasi.']);
                    }
                    abort_if(
                        $pending->where('hold_origin', $data['hold_origin'])->count() >= self::PENDING_PER_ORIGIN,
                        429,
                        'Sudah ada tiga booking yang menunggu dari koneksi ini. Tunggu salah satunya selesai.',
                    );
                    $table = 'bookings';
                    $record += [
                        'request_id' => $requestId,
                        'code' => Str::upper(Str::random(12)),
                        'name' => $data['name'],
                        'whatsapp' => $data['whatsapp'],
                        'hold_origin' => $data['hold_origin'],
                        'rate' => $court->rate,
                        'total' => $court->rate * $data['duration'],
                        'confirmation_deadline' => $start->min($now->addHour())->toDateTimeString(),
                    ];
                }
                $id = DB::table($table)->insertGetId($record);
                $allocations = [];

                for ($slot = $start; $slot < $end; $slot = $slot->addHour()) {
                    $allocations[] = [
                        'court_id' => $court->id,
                        'starts_at' => $slot->toDateTimeString(),
                        'booking_id' => $isBlock ? null : $id,
                        'slot_block_id' => $isBlock ? $id : null,
                    ];
                }

                DB::table('court_slot_allocations')->insert($allocations);
                $saved = DB::table($table)->find($id);
                $saved->court = $court->name;

                return $saved;
            }, 3);
        } catch (UniqueConstraintViolationException $exception) {
            if ($previous = $this->previousRequest($requestId, $times, $data)) {
                return $this->findBooking($previous->code);
            }
            if (! str_contains($exception->getSql(), 'court_slot_allocations')) {
                throw $exception;
            }

            abort(409, 'Slot sudah terisi. Pilih jam lain.');
        }
    }

    private function contactVariants(string $whatsapp): array
    {
        $digits = ltrim($whatsapp, '+');
        $numbers = [$digits];
        if (str_starts_with($digits, '08')) {
            $numbers[] = '62'.substr($digits, 1);
        } elseif (str_starts_with($digits, '628')) {
            $numbers[] = '0'.substr($digits, 2);
        }

        return [...$numbers, ...array_map(fn (string $number) => '+'.$number, $numbers)];
    }

    private function previousRequest(?string $requestId, array $times, array $data): ?stdClass
    {
        if ($requestId === null) {
            return null;
        }

        $booking = DB::table('bookings')
            ->join('courts', 'courts.id', '=', 'bookings.court_id')
            ->where('bookings.request_id', $requestId)
            ->first(['bookings.*', 'courts.name as court']);
        if (! $booking) {
            return null;
        }
        abort_unless(
            (int) $booking->court_id === $times['court_id']
                && $booking->starts_at === $times['starts_at']
                && $booking->ends_at === $times['ends_at']
                && $booking->name === $data['name']
                && $booking->whatsapp === $data['whatsapp'],
            409,
            'Permintaan booking sudah dipakai untuk pilihan lain.',
        );

        $current = DB::table('bookings')->lockForUpdate()->find($booking->id);
        if ($current) {
            $current->court = $booking->court;
        }

        return $current;
    }

    public function changeBooking(string $code, array $changes): stdClass
    {
        $booking = DB::transaction(function () use ($code, $changes) {
            $booking = DB::table('bookings')->where('code', $code)->lockForUpdate()->first();
            abort_unless($booking, 404, 'Kode booking tidak ditemukan.');
            abort_if($booking->status === 'cancelled', 409, 'Booking sudah dibatalkan.');

            if ($booking->status === 'expired') {
                return $booking;
            }
            if ($this->pastDeadline($booking, CarbonImmutable::now(self::ZONE)->toDateTimeString())) {
                $this->markExpired([$booking->id]);
                $booking->status = 'expired';

                return $booking;
            }

            if (isset($changes['status'])) {
                $changes['hold_origin'] = null;
            }
            DB::table('bookings')->where('id', $booking->id)->update($changes);
            if (($changes['status'] ?? null) === 'cancelled') {
                DB::table('court_slot_allocations')->where('booking_id', $booking->id)->delete();
            }

            return $this->bookingByCode($code);
        }, 3);

        abort_if($booking->status === 'expired', 409, 'Batas konfirmasi sudah lewat. Booking kedaluwarsa.');

        return $booking;
    }

    public function findBooking(string $code): stdClass
    {
        $code = Str::upper($code);
        $this->expirePending(DB::table('bookings')->where('code', $code), CarbonImmutable::now(self::ZONE));

        return $this->bookingByCode($code);
    }

    public function expireForDate(CarbonImmutable $day): void
    {
        $this->expireForPeriod($day->startOfDay(), $day->startOfDay()->addDay());
    }

    public function expireForPeriod(CarbonImmutable $start, CarbonImmutable $endExclusive): void
    {
        $this->expirePending($this->bookingsBetween($start, $endExclusive), CarbonImmutable::now(self::ZONE));
    }

    public function pendingBookings(): Collection
    {
        $this->expirePending(DB::table('bookings'), CarbonImmutable::now(self::ZONE));

        return DB::table('bookings')
            ->join('courts', 'courts.id', '=', 'bookings.court_id')
            ->where('bookings.status', 'pending')
            ->orderBy('bookings.confirmation_deadline')
            ->orderBy('bookings.starts_at')
            ->orderBy('bookings.id')
            ->get([
                'bookings.code', 'bookings.starts_at', 'bookings.ends_at',
                'bookings.confirmation_deadline', 'courts.name as court',
            ]);
    }

    private function bookingsOn(CarbonImmutable $day): Builder
    {
        return $this->bookingsBetween($day->startOfDay(), $day->startOfDay()->addDay());
    }

    private function bookingsBetween(CarbonImmutable $start, CarbonImmutable $endExclusive): Builder
    {
        return DB::table('bookings')
            ->where('starts_at', '>=', $start->toDateTimeString())
            ->where('starts_at', '<', $endExclusive->toDateTimeString());
    }

    private function expirePending(Builder $bookings, CarbonImmutable $now): void
    {
        $time = $now->toDateTimeString();
        $candidates = $bookings->where('status', 'pending')->where('confirmation_deadline', '<=', $time)
            ->pluck('id');
        if ($candidates->isEmpty()) {
            return;
        }

        DB::transaction(function () use ($candidates, $time) {
            $bookings = DB::table('bookings')->whereIn('id', $candidates)->orderBy('id')->lockForUpdate()
                ->get(['id', 'status', 'confirmation_deadline']);
            $expired = $bookings->filter(fn (stdClass $booking) => $this->pastDeadline($booking, $time))->pluck('id')->all();
            $this->markExpired($expired);
        }, 3);
    }

    private function pastDeadline(stdClass $booking, string $time): bool
    {
        return $booking->status === 'pending' && $booking->confirmation_deadline !== null
            && $booking->confirmation_deadline <= $time;
    }

    private function markExpired(array $ids): void
    {
        if ($ids === []) {
            return;
        }
        DB::table('bookings')->whereIn('id', $ids)->update(['status' => 'expired', 'hold_origin' => null]);
        DB::table('court_slot_allocations')->whereIn('booking_id', $ids)->delete();
    }

    private function bookingByCode(string $code): stdClass
    {
        $booking = DB::table('bookings')
            ->join('courts', 'courts.id', '=', 'bookings.court_id')
            ->where('bookings.code', $code)
            ->first(['bookings.*', 'courts.name as court']);

        abort_unless($booking, 404, 'Kode booking tidak ditemukan.');

        return $booking;
    }
}
