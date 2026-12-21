<?php

namespace App\Services\Satellite;

use RuntimeException;

final class SatelliteCatalogMetadata
{
    private const VERSIONS = ['method_version' => 'placelens-s2-date-v1', 'mask_version' => 'scl456-dn-city-v1', 'legend_version' => 'ndvi-fixed-v2'];

    private const REASONS = ['valid', 'nodata', 'ambiguous_COG_DN1', 'saturated', 'cloud_shadow', 'cloud_or_cirrus', 'unclassified', 'SCL2_dark_or_shadow', 'snow', 'defective', 'numerical', 'unsupported_SCL', 'outside_target', 'outside_source_footprints'];

    public static function verifyScene(array $release): void
    {
        [$year, $month, $day] = array_map('intval', explode('-', $release['date']));
        self::check(checkdate($month, $day, $year) && trim($release['release_id']) !== '', 'Invalid release date or ID');
        self::check(array_is_list($release['scenes']) && array_is_list($release['warnings'])
            && array_is_list($release['limitations']), 'Invalid release lists');
        foreach ($release['scenes'] as $scene) {
            foreach (['scene_id', 'product_uri', 'tile', 'platform', 'baseline', 'datatake'] as $field) {
                self::check(is_string($scene[$field] ?? null) && trim($scene[$field]) !== '', 'Incomplete scene metadata');
            }
            foreach (['acquired_at_catalog', 'acquired_at_granule'] as $field) {
                self::check(preg_match('/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$/D',
                    $scene[$field] ?? '', $parts) === 1 && checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]), 'Invalid scene time');
            }
        }
        foreach ($release['warnings'] as $warning) {
            self::check(preg_match('/^[A-Z][A-Z0-9_]+$/D', $warning['code'] ?? '') === 1
                && is_string($warning['message'] ?? null) && trim($warning['message']) !== '', 'Invalid scene warning');
        }
        foreach ($release['limitations'] as $line) {
            self::check(is_string($line), 'Invalid scene limitation');
        }
    }

    public static function decode(string $raw): array
    {
        $c = json_decode($raw, true);
        self::check(is_array($c) && ($c['schema_version'] ?? null) === 1 && ($c['format'] ?? null) === 'placelens-satellite-cells-v1' &&
            ($c['status'] ?? null) === 'verified_offline_runtime', 'Unsupported runtime');
        foreach (self::VERSIONS as $key => $value) {
            self::check(($c[$key] ?? null) === $value, 'Incompatible method');
        }
        self::check(array_values($c['reason_codes'] ?? []) === self::REASONS && preg_match('/^[a-f0-9]{64}$/D', $c['source_index']['sha256'] ?? '') === 1, 'Incomplete runtime metadata');
        $g = $c['grid'] ?? [];
        $t = $g['transform'] ?? [];
        self::check(($g['crs'] ?? null) === 'EPSG:32646' && count($t) === 6 && $t[0] == 10 && $t[1] == 0 && $t[3] == 0 && $t[4] == -10 &&
            is_numeric($t[2]) && is_numeric($t[5]) && ($g['width'] ?? 0) > 0 && $g['width'] <= 10000 && ($g['height'] ?? 0) > 0 && $g['height'] <= 10000 &&
            ($c['tile_side'] ?? null) === 256 && ($c['record_bytes'] ?? null) === 8 && count($c['releases'] ?? []) >= 1 && count($c['releases']) <= 6, 'Unsupported grid');
        $dates = [];
        foreach ($c['releases'] as $r) {
            self::check(preg_match('/^\d{4}-\d{2}-\d{2}$/D', $r['date'] ?? '') === 1 && ! isset($dates[$r['date']]) &&
                count($r['scenes'] ?? []) >= 1 && count($r['scenes']) <= 8 && count($r['source_footprints'] ?? []) === count($r['scenes']), 'Incomplete release');
            self::check(is_array($r['warnings'] ?? null) && is_array($r['limitations'] ?? null) && is_string($r['release_id'] ?? null) && preg_match('/^[a-f0-9]{64}$/D', $r['manifest_sha256'] ?? '') === 1, 'Incomplete release metadata');
            $dates[$r['date']] = true;
            self::check(count($r['tiles'] ?? []) === (int) ceil($g['width'] / 256) * (int) ceil($g['height'] / 256), 'Missing runtime tiles');
            foreach ($r['source_footprints'] as $f) {
                self::check(in_array($f['type'] ?? null, ['Polygon', 'MultiPolygon'], true), 'Unsupported footprint');
                self::check(strlen(json_encode($f)) <= 65536, 'Footprint budget');
            }
            foreach ($r['tiles'] as $key => $tile) {
                self::check(preg_match('/^\d+-\d+$/D', (string) $key) === 1 && $tile['path'] === 'cells/'.$r['date'].'/'.$key.'.bin' &&
                    preg_match('/^[a-f0-9]{64}$/D', $tile['sha256']) === 1 && $tile['bytes'] > 0 && $tile['bytes'] <= 524288, 'Invalid tile descriptor');
            }
        }

        return $c;
    }

    private static function check(bool $condition, string $reason): void
    {
        if (! $condition) {
            throw new RuntimeException($reason);
        }
    }
}
