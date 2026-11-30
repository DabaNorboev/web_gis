<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Requests\WindStationRequest;
use App\Services\Weather\WindStationSide;
use Illuminate\Http\JsonResponse;

class WindStationController
{
    public function __invoke(WindStationRequest $request, WindStationSide $station): JsonResponse
    {
        $input = $request->validated();
        $side = $station->relativeTo($input['place'], $input['station'], $input['direction_from_deg']);

        return response()->json(['side' => $side])
            ->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
