<?php

namespace App;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class FutsalAnalytics
{
    public function __construct(private FutsalSchedule $schedule) {}

    public function report(CarbonImmutable $end, int $days): array
    {
        $start = $end->subDays($days - 1);
        $endExclusive = $end->addDay();
        $this->schedule->expireForPeriod($start, $endExclusive);

        $daily = [];
        for ($day = $start; $day < $endExclusive; $day = $day->addDay()) {
            $date = $day->toDateString();
            $daily[$date] = ['date' => $date, 'pending' => 0, 'confirmed' => 0, 'cancelled' => 0, 'expired' => 0];
        }

        $courts = [];
        $firstHour = 24;
        $lastHour = 0;
        foreach (DB::table('courts')->orderBy('id')->get(['id', 'name', 'opens_at', 'closes_at']) as $court) {
            $courts[$court->id] = ['id' => $court->id, 'name' => $court->name, 'confirmed_hours' => 0, 'paid_total' => 0];
            $firstHour = min($firstHour, (int) substr($court->opens_at, 0, 2));
            $lastHour = max($lastHour, (int) substr($court->closes_at, 0, 2));
        }

        $counts = array_fill(0, 24, array_fill(0, 7, 0));
        $bookings = DB::table('bookings')
            ->where('starts_at', '>=', $start->toDateTimeString())
            ->where('starts_at', '<', $endExclusive->toDateTimeString())
            ->select(['court_id', 'starts_at', 'ends_at', 'status', 'paid', 'total'])
            ->cursor();

        foreach ($bookings as $booking) {
            $begins = CarbonImmutable::parse($booking->starts_at, FutsalSchedule::ZONE);
            $daily[$begins->toDateString()][$booking->status]++;
            if ($booking->paid) {
                $courts[$booking->court_id]['paid_total'] += $booking->total;
            }
            if ($booking->status !== 'confirmed') {
                continue;
            }

            $ends = CarbonImmutable::parse($booking->ends_at, FutsalSchedule::ZONE);
            for ($slot = $begins; $slot < $ends; $slot = $slot->addHour()) {
                $courts[$booking->court_id]['confirmed_hours']++;
                $counts[$slot->hour][$slot->dayOfWeekIso - 1]++;
                $firstHour = min($firstHour, $slot->hour);
                $lastHour = max($lastHour, $slot->hour + 1);
            }
        }

        $heatmap = [];
        for ($hour = $firstHour; $hour < $lastHour; $hour++) {
            $heatmap[] = ['hour' => sprintf('%02d:00', $hour), 'counts' => $counts[$hour]];
        }

        return [
            'start' => $start->toDateString(),
            'end' => $end->toDateString(),
            'daily' => array_values($daily),
            'heatmap' => $heatmap,
            'courts' => array_values($courts),
        ];
    }
}
