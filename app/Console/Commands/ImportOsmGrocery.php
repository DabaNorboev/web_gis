<?php

namespace App\Console\Commands;

use App\Services\Osm\Import\OsmGroceryImporter;

class ImportOsmGrocery extends ImportOsmPoi
{
    protected $signature = 'osm:import-grocery '.self::INPUT;

    protected $description = 'Activate an offline grocery snapshot atomically in the explicitly configured target database';

    public function handle(OsmGroceryImporter $importer): int
    {
        return $this->importSnapshot($importer);
    }
}
