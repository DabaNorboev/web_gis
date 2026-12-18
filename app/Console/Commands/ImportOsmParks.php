<?php

namespace App\Console\Commands;

use App\Services\Osm\Import\OsmParkImporter;

class ImportOsmParks extends ImportOsmPoi
{
    protected $signature = 'osm:import-parks '.self::INPUT;

    protected $description = 'Activate an offline park snapshot atomically in the explicitly configured target database';

    public function handle(OsmParkImporter $importer): int
    {
        return $this->importSnapshot($importer);
    }
}
