<?php

use App\Services\Transport\Import\OfficialStopsImporter;

$infrastructure = json_decode(file_get_contents(resource_path('gis/infrastructure.json')), true, flags: JSON_THROW_ON_ERROR);
$inputs = [];
foreach (array_keys($infrastructure) as $category) {
    $inputs[$category] = ['command' => 'osm:import-poi', 'options' => ['category' => $category], 'flag' => 'infrastructure_enabled'];
}

return [
    'postgres_publications' => env('PLACELENS_POSTGRES_PUBLICATIONS', false),
    'infrastructure' => $infrastructure,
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
        ...$inputs,
        'stops' => [
            'command' => 'transport:import-stops',
            'flag' => 'official_stops_enabled',
            'key' => OfficialStopsImporter::DATASET,
            'source' => OfficialStopsImporter::SOURCE,
            'options' => ['--buffer-m' => 1000, '--source-version' => '20250531T1612', '--source-updated-at' => '2025-05-31'],
        ],
    ],
];
