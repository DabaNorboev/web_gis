<?php

use App\Http\Controllers\Api\V1\AddressProfileController;
use App\Http\Controllers\Api\V1\AddressResolverController;
use App\Http\Controllers\Api\V1\AddressSearchController;
use App\Http\Controllers\Api\V1\AirSnapshotHourController;
use App\Http\Controllers\Api\V1\AirStationHistoryController;
use App\Http\Controllers\Api\V1\BuildingMapController;
use App\Http\Controllers\Api\V1\CurrentWeatherController;
use App\Http\Controllers\Api\V1\GeocodingController;
use App\Http\Controllers\Api\V1\ImageryBasemapController;
use App\Http\Controllers\Api\V1\PlaceAnalysisController;
use App\Http\Controllers\Api\V1\PointAddressController;
use App\Http\Controllers\Api\V1\SatelliteTileController;
use App\Http\Controllers\Api\V1\TransportAnalysisController;
use App\Http\Controllers\Api\V1\WindStationController;
use App\Http\Middleware\LimitGeocodingRequest;
use App\Http\Middleware\LimitPlaceAnalysisRequest;
use App\Http\Middleware\LimitPointAddressRequest;
use Illuminate\Support\Facades\Route;

Route::post('v1/place-analysis', PlaceAnalysisController::class)
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:60,1,place-analysis']);

Route::post('v1/place-analysis/selection', [PlaceAnalysisController::class, 'selection'])
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:120,1,place-selection']);

Route::post('v1/place-analysis/wind-station', WindStationController::class)
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:60,1,wind-station']);

Route::post('v1/place-analysis/buildings', BuildingMapController::class)
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:60,1,building-map']);

Route::post('v1/place-analysis/comparison', [PlaceAnalysisController::class, 'comparison'])
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:60,1,place-comparison']);

Route::get('v1/air/snapshots/{snapshot}/hour', AirSnapshotHourController::class)
    ->where('snapshot', '[a-f0-9]{64}')
    ->middleware('throttle:60,1,air-hour');

Route::get('v1/air/snapshots/{snapshot}/stations/{station}/history', AirStationHistoryController::class)
    ->where(['snapshot' => '[a-f0-9]{64}', 'station' => '[1-9][0-9]{0,15}'])
    ->middleware('throttle:60,1,air-history');

Route::get('v1/weather/current', CurrentWeatherController::class)
    ->middleware('throttle:30,1,current-weather');

Route::get('v1/weather/wind-rose', [CurrentWeatherController::class, 'windRose'])
    ->middleware('throttle:30,1,wind-rose');

Route::get('v1/transport/analysis', TransportAnalysisController::class);

Route::post('v1/place-analysis/address-search', AddressSearchController::class)
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:120,1,local-address']);
Route::post('v1/place-analysis/address-resolve', [AddressResolverController::class, 'fromBody'])
    ->middleware([LimitPlaceAnalysisRequest::class, 'throttle:120,1,local-address']);

Route::get('v1/addresses/search', AddressSearchController::class)->middleware('throttle:120,1');
Route::get('v1/addresses/{id}', AddressResolverController::class)
    ->where('id', '(?!resolve-point(?:/|$))[^/]+')->middleware('throttle:120,1');
Route::get('v1/addresses/{id}/profile', AddressProfileController::class)->middleware('throttle:120,1');

Route::post('v1/addresses/resolve-point', PointAddressController::class)
    ->middleware([LimitPointAddressRequest::class, 'throttle:120,1,point-address']);

Route::get('v1/satellite/{pin}/{date}/{layer}/{z}/{x}/{y}.png', SatelliteTileController::class)
    ->where(['pin' => '[a-f0-9]{64}', 'date' => '[0-9]{4}-[0-9]{2}-[0-9]{2}', 'layer' => 'true-color|ndvi', 'z' => '[0-9]{1,2}', 'x' => '[0-9]{1,5}', 'y' => '[0-9]{1,5}']);

Route::post('v1/basemap/imagery/viewport', [ImageryBasemapController::class, 'viewport'])
    ->middleware('throttle:60,1,imagery-viewport');
Route::get('v1/basemap/imagery/{z}/{x}/{y}', [ImageryBasemapController::class, 'tile'])
    ->where(['z' => '[0-9]{1,2}', 'x' => '[0-9]{1,7}', 'y' => '[0-9]{1,7}'])
    ->middleware('throttle:360,1,imagery-tile');

Route::post('v1/geocoding/{operation}', GeocodingController::class)
    ->where('operation', 'search|reverse|confirm|reconfirm')
    ->middleware(LimitGeocodingRequest::class);
