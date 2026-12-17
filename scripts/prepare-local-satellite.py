"""Rebuild the pinned Sentinel-2 dates in the project's ETL container."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

from local_sources import download, sha256

CONFIG = Path('config/satellite')
ROOT = Path('data/satellite')
BOUNDARY = Path('resources/gis/krasnoyarsk-boundary.geojson')
BOUNDARY_SHA = '0a631518e68855b2eba44a72429b9a11fa95e0de075c013f523eafa4b84ef5f8'


def run(script, *args):
    subprocess.run([sys.executable, 'scripts/' + script + '.py', *args], check=True)


def save(path, data):
    with path.open('x') as stream:
        json.dump(data, stream, ensure_ascii=False, allow_nan=False)
    return path


def local_file(path):
    return {'path': str(path), 'bytes': path.stat().st_size, 'sha256': sha256(path)}


def load_recipes(comparison):
    recipes = {}
    files = [CONFIG / 'local-scenes.json']
    if comparison:
        files.append(CONFIG / 'comparison-scene.json')
    for path in files:
        for day, recipe in json.loads(path.read_text()).items():
            if day in recipes:
                raise ValueError(f'Duplicate satellite date: {day}')
            recipes[day] = {**recipe, 'recipe_sha256': sha256(path)}
    return recipes


def prepare_city(day, recipe, work):
    for tile in recipe['tiles']:
        for key, item in tile['inputs'].items():
            path = ROOT / 'sources' / day / tile['scene_id'] / key
            download(item['source'], path, item['bytes'], digest=item['sha256'])
            item['path'] = str(path)
    inputs = save(work / (day + '-inputs.json'), {
        'schema_version': 1, 'observation_date': day, 'tiles': recipe['tiles'],
        'boundary': local_file(BOUNDARY), 'target': local_file(work / 'target.geojson'),
        'acquisition': {'strategy': 'Pinned Sentinel-2 L2A JP2, COG and metadata',
                        'recipe_sha256': recipe['recipe_sha256']},
    })
    config = json.loads((CONFIG / (day + '-city.json')).read_text())
    config.update(inputs_manifest=str(inputs), inputs_sha256=sha256(inputs))
    path = save(work / (day + '-city.json'), config)
    run('prepare-satellite-city', '--stage', 'prepare', '--config', path, '--output', work / recipe['release'])


def assemble(recipes, work):
    # A new run changes paths and timings. Bind annotations only after comparing
    # every analytical and display raster to the accepted releases.
    annotations = json.loads((CONFIG / 'catalog-metadata.json').read_text())
    entries = {}
    manifests = []
    for day, recipe in recipes.items():
        name = recipe['release']
        folder = work / name
        path = folder / 'manifest.json'
        manifest = json.loads(path.read_text())
        rasters = {key for key in manifest['assets'] if key.endswith('.tif')}
        if manifest['observation_date'] != day or not rasters or rasters != recipe['rasters'].keys() or any(
                sha256(folder / filename) != digest for filename, digest in recipe['rasters'].items()):
            raise ValueError(f'{day}: output differs from accepted satellite data')
        entries[name] = {**annotations['releases'][name], 'manifest_sha256': sha256(path)}
        manifests.extend(['--manifest', path])
    metadata = save(work / 'annotations.json', {'schema_version': 1, 'releases': entries})
    index = work / 'index.json'
    run('index-satellite', *manifests, '--output', index)
    runtime, delivery = work / 'runtime', work / 'delivery'
    run('prepare-satellite-runtime', '--index', index, '--metadata', metadata, '--output', runtime)
    pin = sha256(runtime / 'catalog.json')
    run('prepare-satellite-runtime', '--verify', runtime, '--sha256', pin)
    run('prepare-satellite-delivery', '--index', index, '--runtime', runtime, '--sha256', pin, '--output', delivery)
    print(f'SATELLITE_RUNTIME_DIR=./{runtime}\nSATELLITE_RUNTIME_SHA256={pin}')
    print(f'SATELLITE_DELIVERY_DIR=./{delivery}\nSATELLITE_DELIVERY_SHA256={sha256(delivery / "catalog.json")}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--comparison', action='store_true', help='Include 2025-08-22 for both NDVI comparisons')
    recipes = load_recipes(parser.parse_args().comparison)
    if sha256(BOUNDARY) != BOUNDARY_SHA:
        raise ValueError('Unexpected city boundary')
    ROOT.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(dir=ROOT, prefix='local-')).resolve().relative_to(Path.cwd())
    save(work / 'config.json', {'boundary': str(BOUNDARY), 'boundary_sha256': BOUNDARY_SHA, 'buffer_m': 1000})
    run('select-satellite-city', '--stage', 'init', '--run', work)
    for day, recipe in recipes.items():
        prepare_city(day, recipe, work)
    assemble(recipes, work)


if __name__ == '__main__':
    main()
