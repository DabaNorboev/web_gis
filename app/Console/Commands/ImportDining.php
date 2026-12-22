<?php

namespace App\Console\Commands;

use App\Services\Dining\DiningImporter;
use Illuminate\Console\Command;

final class ImportDining extends Command
{
    protected $signature = 'dining:import {directory=data/raw/dining} {--dry-run}';

    protected $description = 'Validate or activate the Cafe_QGIS dining snapshot';

    public function handle(DiningImporter $importer): int
    {
        $result = $importer->import($this->argument('directory'), $this->option('dry-run'));
        $this->table(array_keys($result), [array_values($result)]);

        return self::SUCCESS;
    }
}
