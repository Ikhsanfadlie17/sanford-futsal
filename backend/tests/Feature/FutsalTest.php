<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class FutsalTest extends TestCase
{
    use RefreshDatabase;

    private int $syntheticCourt;

    private int $matCourt;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(now('Asia/Jakarta')->setDate(2027, 1, 10)->setTime(9, 30));
        $this->seed();
        $this->syntheticCourt = DB::table('courts')->where('name', 'Rumput Sintetis')->value('id');
        $this->matCourt = DB::table('courts')->where('name', 'Matras')->value('id');
    }

    public function test_schedule_lists_two_courts_with_local_hours_and_marks_past_slots(): void
    {
        $this->getJson('/api/courts')->assertOk()
            ->assertJsonPath('data.0.name', 'Rumput Sintetis')
            ->assertJsonPath('data.1.name', 'Matras');

        $this->getJson('/api/availability?date=2027-01-10')->assertOk()
            ->assertJsonPath('data.0.slots.0', ['start' => '08:00', 'status' => 'past'])
            ->assertJsonPath('data.0.slots.2', ['start' => '10:00', 'status' => 'available'])
            ->assertJsonPath('data.1.slots.13.start', '21:00');
        $this->getJson('/api/availability?date=2027-02-30')->assertUnprocessable();
    }

    public function test_reservation_totals_are_set_on_the_server_and_public_tracking_preserves_privacy(): void
    {
        $response = $this->postJson('/api/bookings', $this->booking(['rate' => 1, 'duration' => 2]))
            ->assertCreated()
            ->assertJsonPath('data.total', 300000)
            ->assertJsonPath('data.status', 'pending');

        $this->postJson('/api/bookings/track', ['code' => strtolower($response->json('data.code'))])->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.court', 'Rumput Sintetis')
            ->assertJsonMissingPath('data.name')
            ->assertJsonMissingPath('data.whatsapp');
        $this->getJson('/api/bookings/'.$response->json('data.code'))->assertNotFound();

        $this->postJson('/api/bookings', $this->booking(['court_id' => $this->matCourt]))->assertCreated();
    }

    public function test_public_bookings_have_a_sixty_day_horizon(): void
    {
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-03-12']))
            ->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-03-11']))->assertCreated();
    }

    public function test_only_two_pending_reservations_are_allowed_for_the_same_contact_across_courts(): void
    {
        $first = $this->booking(['request_id' => (string) Str::uuid()]);
        $this->postJson('/api/bookings', $first)->assertCreated();
        $this->postJson('/api/bookings', $this->booking(['court_id' => $this->matCourt, 'whatsapp' => '+6281234567890']))->assertCreated();
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-01-11', 'whatsapp' => '6281234567890']))
            ->assertUnprocessable()->assertJsonValidationErrors('whatsapp');
        $this->postJson('/api/bookings', $first)->assertCreated();
        $this->assertDatabaseCount('bookings', 2);

        $this->travel(31)->minutes();
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-01-11']))->assertCreated();
    }

    public function test_public_reservations_are_limited_to_four_hours(): void
    {
        $this->postJson('/api/bookings', $this->booking(['duration' => 5]))
            ->assertUnprocessable()->assertJsonValidationErrors('duration');
        $this->postJson('/api/bookings', $this->booking(['duration' => 4]))->assertCreated();
    }

    public function test_connection_quota_frees_a_place_when_a_reservation_is_confirmed(): void
    {
        $first = $this->postJson('/api/bookings', $this->booking())->assertCreated()->json('data.code');
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-01-11', 'whatsapp' => '081234567891']))->assertCreated();
        $this->postJson('/api/bookings', $this->booking(['date' => '2027-01-12', 'whatsapp' => '081234567892']))->assertCreated();
        $newBooking = $this->booking(['date' => '2027-01-13', 'whatsapp' => '081234567893']);
        $this->postJson('/api/bookings', $newBooking)->assertTooManyRequests();

        $this->actingAs(User::factory()->create())->patchJson('/api/admin/bookings', ['code' => $first, 'status' => 'confirmed'])->assertOk();
        $this->assertDatabaseHas('bookings', ['code' => $first, 'hold_origin' => null]);
        $this->postJson('/api/bookings', $newBooking)->assertCreated();
    }

    public function test_overlapping_request_leaves_the_other_hour_free(): void
    {
        $this->postJson('/api/bookings', $this->booking(['start' => '11:00']))->assertCreated();
        $this->postJson('/api/bookings', $this->booking(['duration' => 2]))->assertConflict();
        $this->postJson('/api/bookings', $this->booking())->assertCreated();
    }

    public function test_outside_hours_and_past_times_are_rejected(): void
    {
        $this->postJson('/api/bookings', $this->booking(['start' => '09:00']))->assertUnprocessable();
        $this->postJson('/api/bookings', $this->booking(['start' => '21:00', 'duration' => 2]))->assertUnprocessable();
    }

    public function test_a_changed_checkout_rate_requires_player_review(): void
    {
        DB::table('courts')->where('id', $this->syntheticCourt)->update(['rate' => 175000]);

        $this->postJson('/api/bookings', $this->booking(['expected_rate' => 150000]))->assertConflict();
        $this->postJson('/api/bookings', $this->booking(['expected_rate' => 175000]))->assertCreated()
            ->assertJsonPath('data.total', 175000);
    }

    public function test_browsing_the_schedule_does_not_use_the_booking_rate_limit(): void
    {
        for ($request = 0; $request < 12; $request++) {
            $this->getJson('/api/availability?date=2027-01-10')->assertOk();
        }

        $this->postJson('/api/bookings', $this->booking())->assertCreated();
    }

    public function test_retry_returns_the_same_booking_without_allocating_another_slot(): void
    {
        $data = $this->booking(['request_id' => (string) Str::uuid()]);
        $code = $this->postJson('/api/bookings', $data)->assertCreated()->json('data.code');
        $this->travel(3)->hours();

        $this->postJson('/api/bookings', $data)->assertCreated()
            ->assertJsonPath('data.code', $code)->assertJsonPath('data.status', 'expired');
        $this->postJson('/api/bookings', array_replace($data, ['court_id' => $this->matCourt]))->assertConflict();
        $this->assertDatabaseCount('bookings', 1);
        $this->assertDatabaseCount('court_slot_allocations', 0);
    }

    public function test_expired_pending_booking_releases_all_slots_and_stays_in_history(): void
    {
        $booking = $this->postJson('/api/bookings', $this->booking(['start' => '11:00', 'duration' => 2]))
            ->assertCreated()->assertJsonPath('data.confirmation_deadline', '2027-01-10T10:30:00+07:00')->json('data');
        $availability = '/api/availability?date=2027-01-10';
        $this->travel(59)->minutes();
        $this->getJson($availability)->assertOk()->assertJsonPath('data.0.slots.3.status', 'unavailable');
        $this->travel(1)->minute();
        $this->getJson($availability)->assertOk()
            ->assertJsonPath('data.0.slots.3.status', 'available')
            ->assertJsonPath('data.0.slots.4.status', 'available');
        $this->assertDatabaseCount('court_slot_allocations', 0);
        $this->postJson('/api/bookings/track', ['code' => $booking['code']])->assertOk()->assertJsonPath('data.status', 'expired');
        $this->actingAs(User::factory()->create())
            ->getJson('/api/admin/bookings?date=2027-01-10')->assertOk()
            ->assertJsonPath('data.bookings.0.status', 'expired');
    }

    public function test_confirmation_is_rejected_when_play_starts_before_the_sixty_minute_limit(): void
    {
        $booking = $this->postJson('/api/bookings', $this->booking(['duration' => 2]))
            ->assertCreated()->assertJsonPath('data.confirmation_deadline', '2027-01-10T10:00:00+07:00')->json('data');
        $this->travel(30)->minutes();

        $this->actingAs(User::factory()->create())->patchJson('/api/admin/bookings', ['code' => $booking['code'], 'status' => 'confirmed'])
            ->assertConflict()->assertJsonPath('message', 'Batas konfirmasi sudah lewat. Booking kedaluwarsa.');
        $this->assertDatabaseHas('bookings', ['code' => $booking['code'], 'status' => 'expired']);
        $this->assertDatabaseCount('court_slot_allocations', 0);
    }

    public function test_new_booking_reclaims_an_expired_slot_but_cannot_replace_a_confirmed_one(): void
    {
        $this->postJson('/api/bookings', $this->booking(['start' => '12:00']))->assertCreated();
        $confirmed = $this->postJson('/api/bookings', $this->booking(['start' => '13:00']))->assertCreated()->json('data');
        $this->actingAs(User::factory()->create())
            ->patchJson('/api/admin/bookings', ['code' => $confirmed['code'], 'status' => 'confirmed'])->assertOk();

        $this->travel(60)->minutes();
        $this->postJson('/api/bookings', $this->booking(['start' => '12:00']))->assertCreated();
        $this->postJson('/api/bookings', $this->booking(['start' => '13:00']))->assertConflict();
        $this->postJson('/api/bookings/track', ['code' => $confirmed['code']])->assertOk()
            ->assertJsonPath('data.status', 'confirmed')->assertJsonPath('data.confirmation_deadline', null);
    }

    public function test_admin_can_change_rates_confirm_cancel_and_block_slots(): void
    {
        $booking = $this->postJson('/api/bookings', $this->booking())->assertCreated()->json('data');
        $url = '/api/admin/bookings';
        $this->patchJson($url, ['code' => $booking['code'], 'status' => 'confirmed'])->assertUnauthorized();
        $this->getJson('/api/admin/bookings?date=2027-01-10')->assertUnauthorized();
        $this->get('/api/admin/bookings?date=2027-01-10')->assertUnauthorized();

        $admin = User::factory()->create();
        $this->postJson('/api/admin/login', ['email' => $admin->email, 'password' => 'wrong'])->assertUnprocessable();
        $this->postJson('/api/admin/login', ['email' => $admin->email, 'password' => 'password'])->assertOk();
        $this->getJson('/api/admin/bookings?date=2027-01-10')->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')->assertJsonPath('data.bookings.0.whatsapp', '081234567890');
        $this->patchJson('/api/admin/courts/'.$this->syntheticCourt, ['rate' => 200000, 'opens_at' => '08:00', 'closes_at' => '22:00'])->assertOk();
        $this->patchJson($url, ['code' => $booking['code'], 'status' => 'confirmed', 'paid' => true])->assertOk()
            ->assertJsonPath('data.total', 150000)->assertJsonPath('data.paid', true);
        $this->patchJson($url, ['code' => $booking['code'], 'status' => 'cancelled'])->assertOk();

        $block = $this->postJson('/api/admin/blocks', $this->booking())->assertCreated()->json('data.id');
        $this->postJson('/api/bookings', $this->booking())->assertConflict();
        $this->deleteJson('/api/admin/blocks/'.$block)->assertNoContent();
        $this->postJson('/api/bookings', $this->booking())->assertCreated()->assertJsonPath('data.total', 200000);
        $this->postJson('/api/admin/logout')->assertNoContent();
        $this->getJson('/api/admin/bookings?date=2027-01-10')->assertUnauthorized();
    }

    public function test_analytics_aggregates_play_dates_statuses_confirmed_hours_and_recorded_payments(): void
    {
        $sevenDays = '/api/admin/analytics?days=7&end=2027-01-10';
        $this->getJson($sevenDays)->assertUnauthorized();
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/admin/analytics?days=14&end=2027-01-10')->assertUnprocessable();
        $this->getJson('/api/admin/analytics?days=7&end=2027-02-30')->assertUnprocessable();

        $this->analyticsBooking($this->syntheticCourt, '2027-01-04', '18', '20', 'confirmed', 300000, true);
        $this->analyticsBooking($this->matCourt, '2027-01-06', '18', '20', 'cancelled', 240000, true);
        $expired = $this->analyticsBooking($this->syntheticCourt, '2027-01-08', '18', '19', 'pending', 150000, false, '2027-01-08 17:00:00');
        $this->analyticsBooking($this->matCourt, '2027-01-10', '18', '19', 'confirmed', 120000, false);
        $this->analyticsBooking($this->matCourt, '2027-01-10', '21', '22', 'pending', 120000, false, '2027-01-10 10:00:00');
        $this->analyticsBooking($this->syntheticCourt, '2027-01-03', '19', '20', 'confirmed', 150000, true);
        $this->analyticsBooking($this->syntheticCourt, '2027-01-11', '19', '20', 'confirmed', 150000, true);

        $this->getJson($sevenDays)->assertOk()->assertJsonCount(7, 'data.daily')
            ->assertJsonPath('data.start', '2027-01-04')
            ->assertJsonPath('data.end', '2027-01-10')
            ->assertJsonPath('data.daily.0.confirmed', 1)
            ->assertJsonPath('data.daily.1.confirmed', 0)
            ->assertJsonPath('data.daily.2.cancelled', 1)
            ->assertJsonPath('data.daily.4.expired', 1)
            ->assertJsonPath('data.daily.4.pending', 0)
            ->assertJsonPath('data.daily.6.pending', 1)
            ->assertJsonPath('data.courts.0.confirmed_hours', 2)
            ->assertJsonPath('data.courts.0.paid_total', 300000)
            ->assertJsonPath('data.courts.1.confirmed_hours', 1)
            ->assertJsonPath('data.courts.1.paid_total', 240000)
            ->assertJsonPath('data.heatmap.10', ['hour' => '18:00', 'counts' => [1, 0, 0, 0, 0, 0, 1]])
            ->assertJsonPath('data.heatmap.11', ['hour' => '19:00', 'counts' => [1, 0, 0, 0, 0, 0, 0]])
            ->assertDontSee('081299998888');

        $this->assertDatabaseHas('bookings', ['code' => $expired, 'status' => 'expired']);
        $this->getJson('/api/admin/analytics?days=30&end=2027-01-10')->assertOk()
            ->assertJsonCount(30, 'data.daily')
            ->assertJsonPath('data.start', '2026-12-12')
            ->assertJsonPath('data.courts.0.confirmed_hours', 3)
            ->assertJsonPath('data.courts.0.paid_total', 450000);
    }

    public function test_admin_pending_queue_covers_other_play_dates_and_updates_after_expiry_and_confirmation(): void
    {
        $queue = '/api/admin/bookings/pending';
        $this->getJson($queue)->assertUnauthorized();

        $due = $this->postJson('/api/bookings', $this->booking(['whatsapp' => '081200000000']))->assertCreated()->json('data.code');
        $first = $this->postJson('/api/bookings', $this->booking(['date' => '2027-01-11']))
            ->assertCreated()->json('data.code');
        $second = $this->postJson('/api/bookings', $this->booking(['court_id' => $this->matCourt, 'date' => '2027-01-13']))
            ->assertCreated()->json('data.code');

        $this->travel(30)->minutes();
        $this->actingAs(User::factory()->create());
        $this->getJson($queue)->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0', [
                'code' => $first, 'court' => 'Rumput Sintetis',
                'starts_at' => '2027-01-11 10:00:00', 'ends_at' => '2027-01-11 11:00:00',
                'confirmation_deadline' => '2027-01-10T10:30:00+07:00',
            ])
            ->assertJsonPath('data.1.code', $second)
            ->assertJsonMissingPath('data.0.whatsapp');
        $this->assertDatabaseHas('bookings', ['code' => $due, 'status' => 'expired']);

        $this->patchJson('/api/admin/bookings', ['code' => $first, 'status' => 'confirmed'])->assertOk();
        $this->getJson($queue)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.code', $second);
    }

    private function analyticsBooking(
        int $court,
        string $date,
        string $start,
        string $end,
        string $status,
        int $total,
        bool $paid,
        ?string $deadline = null,
    ): string {
        $code = Str::upper(Str::random(12));
        DB::table('bookings')->insert([
            'court_id' => $court, 'code' => $code, 'name' => 'Data uji analitik', 'whatsapp' => '081299998888',
            'starts_at' => "$date $start:00:00", 'ends_at' => "$date $end:00:00",
            'status' => $status, 'rate' => 120000, 'total' => $total, 'paid' => $paid, 'confirmation_deadline' => $deadline,
        ]);

        return $code;
    }

    private function booking(array $overrides = []): array
    {
        return array_replace([
            'court_id' => $this->syntheticCourt, 'date' => '2027-01-10', 'start' => '10:00',
            'duration' => 1, 'name' => 'Pemain Futsal', 'whatsapp' => '081234567890',
        ], $overrides);
    }
}
