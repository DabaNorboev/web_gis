<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // Snapshot IDs are globally unique. Share geometry storage, not activation.
        DB::statement('CREATE TABLE osm_infrastructure (LIKE osm_grocery INCLUDING ALL,
            FOREIGN KEY (dataset_import_id) REFERENCES dataset_imports(id))');
    }

    public function down(): void
    {
        DB::statement('DROP TABLE osm_infrastructure');
    }
};
