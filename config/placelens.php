<?php

use App\Services\Transport\Import\OfficialStopsImporter;

return [
    'inputs' => base_path('data/bootstrap'),
    'datasets' => [
        'addresses' => ['command' => 'osm:import-addresses'],
        'buildings' => ['command' => 'osm:import-buildings', 'options' => [
            '--source-url' => 'https://download.geofabrik.de/russia/siberian-fed-district/',
        ]],
        'grocery' => ['command' => 'osm:import-grocery'],
        'pharmacy' => ['command' => 'osm:import-pharmacy'],
        'park' => ['command' => 'osm:import-parks', 'flag' => 'parks_enabled'],
        'school' => ['command' => 'osm:import-education', 'options' => ['category' => 'school'], 'flag' => 'education_enabled'],
        'kindergarten' => ['command' => 'osm:import-education', 'options' => ['category' => 'kindergarten'], 'flag' => 'education_enabled'],
        'stops' => [
            'command' => 'transport:import-stops',
            'flag' => 'official_stops_enabled',
            'key' => OfficialStopsImporter::DATASET,
            'source' => OfficialStopsImporter::SOURCE,
            'options' => ['--buffer-m' => 1000, '--source-version' => '20250531T1612', '--source-updated-at' => '2025-05-31'],
        ],
    ],
];
