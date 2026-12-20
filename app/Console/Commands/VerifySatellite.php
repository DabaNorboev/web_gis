<?php

namespace App\Console\Commands;

use App\Services\Satellite\SatelliteCatalogReader;
use App\Services\Satellite\SatelliteDelivery;
use Illuminate\Console\Command;
use Throwable;

class VerifySatellite extends Command
{
    protected $signature = 'satellite:verify {--runtime=} {--sha256=} {--delivery=} {--delivery-sha256=}';

    protected $description = 'Проверить подготовленные сцены и слои без публикации';

    public function handle(SatelliteDelivery $delivery): int
    {
        $inputs = [];
        foreach (['runtime', 'sha256', 'delivery', 'delivery-sha256'] as $name) {
            $inputs[] = $this->option($name);
        }
        if (array_filter($inputs, 'is_string') === []) {
            $inputs = array_map(fn ($key) => config('satellite.'.$key), ['runtime', 'sha256', 'delivery', 'delivery_sha256']);
        }
        if (count(array_filter($inputs, fn ($v) => is_string($v) && trim($v) !== '')) !== 4) {
            $this->error('Укажите оба каталога и обе доверенные суммы SHA-256.');

            return self::INVALID;
        }
        [$runtime, $hash, $root, $pin] = $inputs;
        try {
            $catalog = (new SatelliteCatalogReader($runtime, $hash))->verifyPackage();
            $tiles = $delivery->verifyPackage($root, $pin, $hash, $catalog);
        } catch (Throwable $error) {
            $this->error('Проверка не пройдена. Версия не опубликована.');
            $this->warn($error instanceof \RuntimeException ? $error->getMessage() : 'Некорректный комплект данных.');

            return self::FAILURE;
        }
        $this->info(sprintf('Проверено сцен по датам %d, блоков %d, тайлов %d. Публикация не выполнялась.',
            count($catalog['releases']), array_sum(array_map('count', array_column($catalog['releases'], 'tiles'))), $tiles));

        return self::SUCCESS;
    }
}
