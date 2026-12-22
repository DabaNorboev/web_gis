<?php

namespace App\Services\Publication;

use Illuminate\Support\Facades\DB;

final class SourceReleases
{
    public static function active(string $source): ?array
    {
        // One statement pins metadata and version, even if a publisher commits during analysis.
        $row = DB::table('source_publications as p')
            ->join('source_releases as r', fn ($join) => $join->on('r.source', 'p.source')->on('r.version', 'p.version'))
            ->where('p.source', $source)->first(['r.version', 'r.metadata']);

        return $row ? ['version' => $row->version] + json_decode($row->metadata, true, 64, JSON_THROW_ON_ERROR) : null;
    }

    public static function version(string $source): ?string
    {
        return DB::table('source_publications')->where('source', $source)->value('version');
    }

    public static function publish(string $source, ?string $expected, string $version, array $metadata, callable $writeDetails): void
    {
        self::activate($source, $expected, $version, function () use ($source, $version, $metadata, $writeDetails) {
            $key = ['source' => $source, 'version' => $version];
            DB::table('source_releases')->updateOrInsert($key, [
                'metadata' => json_encode($metadata, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION),
            ]);
            $writeDetails();
        });
    }

    public static function activate(string $source, ?string $expected, string $version, callable $prepare): void
    {
        if (DB::getDriverName() !== 'pgsql' || ! preg_match('/^[a-f0-9]{64}$/D', $version)) {
            throw new PublicationFailure('Invalid publication target.');
        }
        DB::transaction(function () use ($source, $expected, $version, $prepare) {
            // Serialize the first publication too, when there is no pointer row to lock yet.
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['placelens:'.$source]);
            if (self::version($source) !== $expected) {
                throw new PublicationFailure('Concurrent publication.');
            }
            $prepare();
            DB::table('source_publications')->updateOrInsert(['source' => $source], [
                'version' => $version, 'published_at' => now(),
            ]);
        });
    }
}
