<?php

namespace App\Services\Local;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

final class LocalDatasets
{
    public function database(): string
    {
        if (DB::connection()->getDriverName() !== 'pgsql' || ! Schema::hasTable('dataset_imports')) {
            throw new RuntimeException('PostGIS migrations required');
        }

        return DB::selectOne('SELECT current_database() AS name, postgis_version() AS version')->name;
    }

    public function active(string $name, array $dataset): ?object
    {
        return DB::table('dataset_imports')
            ->where('source', $dataset['source'] ?? 'OpenStreetMap')
            ->where('dataset_key', $dataset['key'] ?? $name)
            ->where('is_active', true)->where('status', 'succeeded')
            ->first(['checksum_sha256', 'source_version', 'row_count']);
    }
}
