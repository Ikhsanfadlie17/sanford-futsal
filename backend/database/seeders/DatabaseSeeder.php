<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        DB::table('courts')->insertOrIgnore([
            ['name' => 'Rumput Sintetis', 'rate' => 150000, 'opens_at' => '08:00', 'closes_at' => '22:00'],
            ['name' => 'Matras', 'rate' => 120000, 'opens_at' => '08:00', 'closes_at' => '22:00'],
        ]);
    }
}
