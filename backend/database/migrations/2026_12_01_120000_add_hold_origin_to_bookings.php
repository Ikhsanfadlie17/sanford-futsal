<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->char('hold_origin', 64)->nullable();
            $table->index(['hold_origin', 'confirmation_deadline']);
            $table->index(['whatsapp', 'status', 'confirmation_deadline']);
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropIndex(['hold_origin', 'confirmation_deadline']);
            $table->dropIndex(['whatsapp', 'status', 'confirmation_deadline']);
            $table->dropColumn('hold_origin');
        });
    }
};
