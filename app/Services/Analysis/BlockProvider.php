<?php

namespace App\Services\Analysis;

interface BlockProvider
{
    /** Source configuration only. Availability and coverage belong to the result. */
    public function isConnected(): bool;

    /**
     * @param  array{date?: ?string, ndvi_pair?: array, stations?: array}  $request
     * @param  array{center: array{lon: float, lat: float}, radius_m: int}  $area
     * @return array{status: string, data: ?array, code?: ?string}
     */
    public function fetch(array $request, array $area): array;
}
