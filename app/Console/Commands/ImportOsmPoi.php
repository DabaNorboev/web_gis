<?php

namespace App\Console\Commands;

use App\Services\Osm\Import\OsmGroceryImporter;
use Illuminate\Console\Command;
use Throwable;

abstract class ImportOsmPoi extends Command
{
    protected const INPUT = '{file} {--boundary= : Service boundary GeoJSON} {--buffer-m=0} {--expected-sha256=} {--allow-large-drop}';

    protected function importSnapshot(OsmGroceryImporter $importer): int
    {
        $boundary = $this->option('boundary');
        if (! $boundary) {
            $this->error('Provide --boundary for the explicitly selected target environment.');

            return self::FAILURE;
        }

        try {
            $options = ['buffer_m' => $this->option('buffer-m'), 'allow_large_drop' => $this->option('allow-large-drop')];
            if ($this->option('expected-sha256') !== null) {
                $options['expected_sha256'] = $this->option('expected-sha256');
            }
            $result = $importer->import($this->argument('file'), $boundary, $options);
            $this->line(json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));

            return self::SUCCESS;
        } catch (Throwable $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        }
    }
}
