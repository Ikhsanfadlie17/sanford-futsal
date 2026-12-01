<?php

namespace App\Http\Controllers;

use App\FutsalAnalytics;
use App\FutsalSchedule;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use stdClass;

class FutsalController extends Controller
{
    private const BOOKING_CODE_RULE = 'regex:/^[A-Za-z0-9]{12}$/D';

    public function __construct(private FutsalSchedule $schedule) {}

    public function courts(): JsonResponse
    {
        return response()->json(['data' => DB::table('courts')->orderBy('id')->get()]);
    }

    public function availability(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->schedule->availability($this->date($request))]);
    }

    public function book(Request $request): JsonResponse
    {
        $data = $request->validate($this->slotRules(maxDuration: 4) + [
            'name' => ['required', 'string', 'max:100'],
            'whatsapp' => ['required', 'string', 'max:24', 'regex:/^\+?[0-9][0-9 -]*[0-9]$/D'],
            'expected_rate' => ['sometimes', 'integer', 'min:1', 'max:100000000'],
            'request_id' => ['sometimes', 'uuid'],
        ], [
            'name.required' => 'Isi nama pemesan.',
            'whatsapp.regex' => 'Nomor WhatsApp harus berisi angka dan boleh diawali tanda +.',
            'duration.max' => 'Durasi booking maksimal 4 jam.',
        ]);
        $digits = preg_replace('/\D/', '', $data['whatsapp']);
        if (strlen($digits) < 8 || strlen($digits) > 15) {
            throw ValidationException::withMessages(['whatsapp' => 'Nomor WhatsApp harus berisi 8 sampai 15 angka.']);
        }
        $data['whatsapp'] = str_starts_with($data['whatsapp'], '+') ? '+'.$digits : $digits;
        $data['hold_origin'] = hash_hmac('sha256', (string) $request->ip(), (string) config('app.key'));

        return response()->json(['data' => $this->bookingData($this->schedule->reserve($data))], 201);
    }

    public function track(Request $request): JsonResponse
    {
        $code = $request->validate(['code' => ['required', 'string', self::BOOKING_CODE_RULE]])['code'];

        return response()->json(['data' => $this->bookingData($this->schedule->findBooking($code))]);
    }

    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'password' => ['required', 'string', 'max:72'],
        ]);

        if (! Auth::attempt($credentials)) {
            throw ValidationException::withMessages(['email' => 'Email atau kata sandi salah.']);
        }
        $request->session()->regenerate();

        return response()->json(['data' => ['name' => $request->user()->name, 'csrf' => csrf_token()]]);
    }

    public function logout(Request $request): Response
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    public function day(Request $request): JsonResponse
    {
        $day = CarbonImmutable::parse($this->date($request), FutsalSchedule::ZONE);
        $this->schedule->expireForDate($day);
        $range = [$day->toDateTimeString(), $day->endOfDay()->toDateTimeString()];
        $bookings = DB::table('bookings')->join('courts', 'courts.id', '=', 'bookings.court_id')
            ->whereBetween('bookings.starts_at', $range)->orderBy('bookings.starts_at')
            ->get(['bookings.*', 'courts.name as court'])
            ->map(fn (stdClass $booking) => $this->bookingData($booking, includeContact: true));
        $blocks = DB::table('slot_blocks')->join('courts', 'courts.id', '=', 'slot_blocks.court_id')
            ->whereBetween('slot_blocks.starts_at', $range)->orderBy('slot_blocks.starts_at')
            ->get(['slot_blocks.*', 'courts.name as court']);

        return response()->json(['data' => ['bookings' => $bookings, 'blocks' => $blocks]]);
    }

    public function analytics(Request $request, FutsalAnalytics $analytics): JsonResponse
    {
        $filters = $request->validate([
            'days' => ['required', 'integer', Rule::in([7, 30])],
            'end' => $this->dateRules('1000-01-30'),
        ]);
        $end = CarbonImmutable::parse($filters['end'], FutsalSchedule::ZONE);

        return response()->json(['data' => $analytics->report($end, (int) $filters['days'])]);
    }

    public function pendingBookings(): JsonResponse
    {
        $bookings = $this->schedule->pendingBookings()->map(fn (stdClass $booking) => [
            'code' => $booking->code,
            'court' => $booking->court,
            'starts_at' => $booking->starts_at,
            'ends_at' => $booking->ends_at,
            'confirmation_deadline' => $this->confirmationDeadline($booking->confirmation_deadline),
        ]);

        return response()->json(['data' => $bookings]);
    }

    public function updateBooking(Request $request): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', self::BOOKING_CODE_RULE],
            'status' => ['required_without:paid', 'sometimes', Rule::in(['confirmed', 'cancelled'])],
            'paid' => ['required_without:status', 'sometimes', 'boolean'],
        ]);
        $code = $data['code'];
        unset($data['code']);
        abort_if($data === [], 422, 'Pilih perubahan status atau pembayaran.');
        $booking = $this->schedule->changeBooking(strtoupper($code), $data);

        return response()->json(['data' => $this->bookingData($booking, includeContact: true)]);
    }

    public function updateCourt(Request $request, int $id): JsonResponse
    {
        $data = $request->validate([
            'rate' => ['required', 'integer', 'min:1', 'max:100000000'],
            'opens_at' => ['required', FutsalSchedule::HOUR_RULE],
            'closes_at' => ['required', FutsalSchedule::HOUR_RULE, 'after:opens_at'],
        ], ['closes_at.after' => 'Jam tutup harus sesudah jam buka.']);

        abort_unless(DB::table('courts')->where('id', $id)->exists(), 404, 'Lapangan tidak ditemukan.');
        DB::table('courts')->where('id', $id)->update($data);

        return response()->json(['data' => DB::table('courts')->find($id)]);
    }

    public function block(Request $request): JsonResponse
    {
        $block = $this->schedule->reserve($request->validate($this->slotRules()), isBlock: true);

        return response()->json(['data' => $block], 201);
    }

    public function unblock(int $id): Response
    {
        abort_unless(DB::table('slot_blocks')->where('id', $id)->delete(), 404, 'Penutupan slot tidak ditemukan.');

        return response()->noContent();
    }

    private function slotRules(int $maxDuration = 23): array
    {
        return [
            'court_id' => ['required', 'integer', 'min:1'],
            'date' => $this->dateRules(),
            'start' => ['required', FutsalSchedule::HOUR_RULE],
            'duration' => ['required', 'integer', 'min:1', 'max:'.$maxDuration],
        ];
    }

    private function date(Request $request): string
    {
        return $request->validate(['date' => $this->dateRules()])['date'];
    }

    private function dateRules(string $earliest = '1000-01-01'): array
    {
        return ['required', 'date_format:Y-m-d', 'after_or_equal:'.$earliest, 'before_or_equal:9999-12-30'];
    }

    private function bookingData(stdClass $booking, bool $includeContact = false): array
    {
        $data = [
            'code' => $booking->code,
            'court' => $booking->court,
            'starts_at' => $booking->starts_at,
            'ends_at' => $booking->ends_at,
            'rate' => (int) $booking->rate,
            'total' => (int) $booking->total,
            'status' => $booking->status,
            'paid' => (bool) $booking->paid,
            'confirmation_deadline' => in_array($booking->status, ['pending', 'expired'], true)
                ? $this->confirmationDeadline($booking->confirmation_deadline)
                : null,
        ];

        return $includeContact
            ? $data + ['name' => $booking->name, 'whatsapp' => $booking->whatsapp]
            : $data;
    }

    private function confirmationDeadline(?string $value): ?string
    {
        return $value === null ? null : CarbonImmutable::parse($value, FutsalSchedule::ZONE)->toIso8601String();
    }
}
