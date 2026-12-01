<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dateTime('confirmation_deadline')->nullable();
            $table->index(['status', 'confirmation_deadline']);
        });

        $graceDeadline = now('Asia/Jakarta')->addHour()->toDateTimeString();
        DB::update(
            'UPDATE bookings SET confirmation_deadline = CASE WHEN starts_at < ? THEN starts_at ELSE ? END WHERE status = ? AND confirmation_deadline IS NULL',
            [$graceDeadline, $graceDeadline, 'pending'],
        );
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropIndex(['status', 'confirmation_deadline']);
            $table->dropColumn('confirmation_deadline');
        });
    }
};
