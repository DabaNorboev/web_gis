<?php

return [
    // Separate activation from code delivery: the legacy transport API is unaffected.
    'infrastructure_enabled' => env('PLACE_ANALYSIS_INFRASTRUCTURE_ENABLED', env('APP_ENV') === 'local'),
    'education_enabled' => env('PLACE_ANALYSIS_EDUCATION_ENABLED', false),
    'parks_enabled' => env('PLACE_ANALYSIS_PARKS_ENABLED', false),
    'official_stops_enabled' => env('PLACE_ANALYSIS_OFFICIAL_STOPS_ENABLED', false),
];
