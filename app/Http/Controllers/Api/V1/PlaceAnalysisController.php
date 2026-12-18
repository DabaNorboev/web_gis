<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\PlaceAnalysisRequest;
use App\Http\Requests\PlaceComparisonRequest;
use App\Http\Requests\PlaceSelectionRequest;
use App\Services\Analysis\PlaceAnalysisService;
use App\Services\Analysis\PlaceServiceArea;
use Illuminate\Http\JsonResponse;

class PlaceAnalysisController extends Controller
{
    public function comparison(PlaceComparisonRequest $request, PlaceServiceArea $serviceArea): JsonResponse
    {
        return response()->json($serviceArea->compare($request->validated('a'), $request->validated('b')))
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }

    public function selection(PlaceSelectionRequest $request, PlaceServiceArea $serviceArea): JsonResponse
    {
        $point = $request->safe()->only(['lon', 'lat']);
        $result = $serviceArea->selection($point, $request->validated('radius_m'));

        return response()->json($result)->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }

    public function __invoke(PlaceAnalysisRequest $request, PlaceAnalysisService $service): JsonResponse
    {
        return response()->json($service->analyze($request->validated()))
            ->header('Cache-Control', 'no-store')->header('Referrer-Policy', 'no-referrer');
    }
}
