<?php

namespace App\Console\Commands;

use App\Services\Local\LocalDatasets;
use Illuminate\Console\Command;
use Throwable;

class SetupPlaceLens extends Command
{
    protected $signature = 'placelens:setup {--database= : Confirm the target database name}
        {--only=* : Install selected datasets, or refresh air}';

    protected $description = 'Install missing local datasets from data/bootstrap without replacing active imports';

    public function handle(LocalDatasets $local): int
    {
        $datasets = config('placelens.datasets');
        $names = array_unique($this->option('only') ?: array_keys($datasets));
        if (! app()->environment(['local', 'testing']) || array_diff($names, [...array_keys($datasets), 'air'])) {
            $this->error('Only local setup with known datasets is supported.');

            return self::FAILURE;
        }
        try {
            $database = $local->database();
        } catch (Throwable) {
            $this->error('Check PostGIS and run migrations first.');

            return self::FAILURE;
        }
        if ($database !== $this->option('database') || (app()->environment('testing') && $database !== 'web_gis_test')) {
            $this->error('Confirm the connected database with --database=NAME.');

            return self::FAILURE;
        }

        $failed = false;
        foreach ($names as $name) {
            $this->info($name);
            try {
                if ($name === 'air') {
                    $result = $this->call('air:refresh');
                } else {
                    $dataset = $datasets[$name];
                    if ($local->active($name, $dataset)) {
                        $this->line('Already active. Use the individual importer for updates.');

                        continue;
                    }
                    $file = config('placelens.inputs').'/'.$name.($name === 'stops' ? '.csv' : '.json');
                    if (! is_file($file) || ! is_readable($file)) {
                        $this->error('Missing input. Run scripts/prepare-local.py first.');
                        $failed = true;

                        continue;
                    }
                    if ($name === 'stops' && hash_file('sha256', $file) !== '7ef6db18c365078c9db8e8b5fdeffb7e654e9249012d8aa35d6d6e2900a12e2c') {
                        $this->error('Unexpected official CSV version.');
                        $failed = true;

                        continue;
                    }
                    $result = $this->call($dataset['command'], [
                        'file' => $file, '--boundary' => resource_path('gis/krasnoyarsk-boundary.geojson'),
                    ] + ($dataset['options'] ?? []));
                    if (! $local->active($name, $dataset)) {
                        $this->error('The dataset is not active. Review the import journal.');
                        $failed = true;
                    }
                }
                if ($result !== self::SUCCESS) {
                    $failed = true;
                }
            } catch (Throwable) {
                $this->error('Source failed. Check its configuration and input.');
                $failed = true;
            }
        }

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
