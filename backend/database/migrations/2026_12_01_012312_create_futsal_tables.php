<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('courts', function (Blueprint $table) {
            $table->id();
            $table->string('name', 80)->unique();
            $table->unsignedInteger('rate');
            $table->char('opens_at', 5);
            $table->char('closes_at', 5);
        });
        Schema::create('bookings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('court_id')->constrained()->restrictOnDelete();
            $table->string('code', 12)->unique();
            $table->string('name', 100);
            $table->string('whatsapp', 17);
            $table->dateTime('starts_at')->index();
            $table->dateTime('ends_at');
            $table->unsignedInteger('rate');
            $table->unsignedInteger('total');
            $table->string('status', 12)->default('pending');
            $table->boolean('paid')->default(false);
            $table->timestamp('created_at')->useCurrent();
        });
        Schema::create('slot_blocks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('court_id')->constrained()->restrictOnDelete();
            $table->dateTime('starts_at')->index();
            $table->dateTime('ends_at');
        });
        Schema::create('court_slot_allocations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('court_id')->constrained()->restrictOnDelete();
            $table->dateTime('starts_at');
            $table->foreignId('booking_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('slot_block_id')->nullable()->constrained()->cascadeOnDelete();
            $table->unique(['court_id', 'starts_at']);
            $table->index('starts_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('court_slot_allocations');
        Schema::dropIfExists('slot_blocks');
        Schema::dropIfExists('bookings');
        Schema::dropIfExists('courts');
    }
};
