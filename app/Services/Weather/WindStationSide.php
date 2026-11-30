<?php

namespace App\Services\Weather;

class WindStationSide
{
    public function relativeTo(array $place, array $station, float $directionFrom): ?string
    {
        $from = deg2rad($place['lat']);
        $to = deg2rad($station['lat']);
        $longitude = deg2rad($station['lon'] - $place['lon']);
        $east = sin($longitude) * cos($to);
        $north = cos($from) * sin($to) - sin($from) * cos($to) * cos($longitude);
        if (hypot($east, $north) <= 1e-12) {
            return null;
        }

        $bearing = rad2deg(atan2($east, $north));
        $difference = abs(fmod($bearing - $directionFrom + 900, 360) - 180);

        return match (true) {
            $difference <= 22.5 => 'from',
            $difference >= 157.5 => 'towards',
            default => null,
        };
    }
}
