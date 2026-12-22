<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::statement(<<<'SQL'
            CREATE TABLE dining_places (
                dataset_import_id bigint NOT NULL REFERENCES dataset_imports(id),
                record integer NOT NULL CHECK (record > 0),
                name text NOT NULL CHECK (btrim(name) <> ''),
                kind text NOT NULL CHECK (btrim(kind) <> ''),
                cuisine text NOT NULL CHECK (btrim(cuisine) <> ''),
                price numeric(10,2) NOT NULL CHECK (price > 0),
                geom geometry(Point,4326) NOT NULL CHECK (NOT ST_IsEmpty(geom)),
                PRIMARY KEY (dataset_import_id, record)
            )
            SQL);
        DB::statement('CREATE INDEX dining_places_location ON dining_places USING gist ((geom::geography))');
    }

    public function down(): void
    {
        DB::statement('DROP TABLE dining_places');
    }
};
