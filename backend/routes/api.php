<?php

use App\Http\Controllers\FutsalController;
use App\Http\Middleware\PrivateResponse;
use Illuminate\Support\Facades\Route;

Route::get('/courts', [FutsalController::class, 'courts']);
Route::get('/availability', [FutsalController::class, 'availability'])->middleware('throttle:90,1,futsal-availability');
Route::middleware(PrivateResponse::class)->group(function () {
    Route::post('/bookings', [FutsalController::class, 'book'])->middleware('throttle:futsal-bookings');
    Route::post('/bookings/track', [FutsalController::class, 'track'])->middleware('throttle:40,1,futsal-tracking');
});
