<?php

use App\Http\Controllers\FutsalController;
use App\Http\Middleware\PrivateResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

Route::prefix('/api/admin')->middleware(PrivateResponse::class)->group(function () {
    Route::get('/session', fn (Request $request) => response()->json([
        'data' => ['name' => $request->user()?->name, 'csrf' => csrf_token()],
    ]));
    Route::post('/login', [FutsalController::class, 'login'])->middleware('throttle:8,1,futsal-login');

    Route::middleware('auth')->group(function () {
        Route::post('/logout', [FutsalController::class, 'logout']);
        Route::get('/bookings', [FutsalController::class, 'day']);
        Route::get('/bookings/pending', [FutsalController::class, 'pendingBookings']);
        Route::get('/analytics', [FutsalController::class, 'analytics']);
        Route::patch('/bookings', [FutsalController::class, 'updateBooking']);
        Route::patch('/courts/{id}', [FutsalController::class, 'updateCourt'])->whereNumber('id');
        Route::post('/blocks', [FutsalController::class, 'block']);
        Route::delete('/blocks/{id}', [FutsalController::class, 'unblock'])->whereNumber('id');
    });
});
