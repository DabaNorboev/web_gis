<?php

namespace App\Services\Publication;

use PDOException;
use RuntimeException;
use Throwable;

final class PublicationFailure extends RuntimeException
{
    public static function diagnostic(Throwable $error): string
    {
        if ($error instanceof PDOException) {
            return 'DATABASE — проверьте доступ к PostgreSQL и миграции публикаций.';
        }

        return match ($error instanceof self ? $error->getMessage() : null) {
            'Concurrent publication.' => 'VERSION_CHANGED — перечитайте активную версию перед повтором.',
            'Invalid air release.', 'Air candidate changed.' => 'AIR_VERSION — сверьте active.json и SHA-256 выпуска.',
            'Older air release.' => 'AIR_WINDOW — проверьте конец окна или используйте air:rollback.',
            'Archive does not match the candidate.' => 'AIR_ARCHIVE — проверьте историю всех станций и её версию.',
            'Air verification failed.' => 'AIR_VERIFY — проверьте файлы выпуска и доступность Python.',
            'Invalid rollback.' => 'AIR_TARGET — выберите более ранний выпуск из air:rollback --list.',
            'Version already placed.' => 'SATELLITE_EXISTS — проверьте размещённую версию без --from.',
            'Invalid runtime.' => 'SATELLITE_RUNTIME — проверьте каталог runtime и --sha256.',
            'Invalid delivery.' => 'SATELLITE_DELIVERY — проверьте тайлы и --delivery-sha256.',
            'Cannot create release directory.', 'Invalid release directory.', 'Cannot place release.',
            'Invalid package path.', 'Changed catalog.', 'Cannot stage release.', 'Cannot copy release file.' => 'SATELLITE_FILES — проверьте пути, права и целостность комплекта.',
            default => 'PUBLICATION_FAILED — проверьте настройки хранилища и доступность файлов.',
        };
    }
}
