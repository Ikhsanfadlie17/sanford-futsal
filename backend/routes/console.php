<?php

use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Validator;

Artisan::command('futsal:admin {email}', function () {
    $data = [
        'email' => $this->argument('email'),
        'password' => $this->secret('Kata sandi admin (minimal 12 karakter)'),
    ];
    $validator = Validator::make($data, [
        'email' => ['required', 'email', 'max:255', 'unique:users,email'],
        'password' => ['required', 'string', 'min:12', 'max:72'],
    ]);
    if ($validator->fails()) {
        $this->error($validator->errors()->first());

        return 1;
    }

    User::create(['name' => 'Admin Futsal', ...$validator->validated()]);
    $this->info('Akun admin dibuat.');

    return 0;
})->purpose('Membuat akun pengelola booking futsal');
