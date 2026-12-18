<?php

namespace App\Console\Commands;

use App\Services\Osm\Import\OsmPharmacyImporter;

class ImportOsmPharmacy extends ImportOsmPoi
{
    protected $signature = 'osm:import-pharmacy '.self::INPUT;

    protected $description = 'Activate an offline pharmacy snapshot atomically in the explicitly configured target database';

    public function handle(OsmPharmacyImporter $importer): int
    {
        return $this->importSnapshot($importer);
    }
}
