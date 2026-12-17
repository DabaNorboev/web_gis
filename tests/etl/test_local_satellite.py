import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

scripts = Path(__file__).resolve().parents[2] / 'scripts'
with patch.object(sys, 'path', [str(scripts), *sys.path]):
    spec = importlib.util.spec_from_file_location('prepare_local_satellite', scripts / 'prepare-local-satellite.py')
    satellite = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(satellite)


class LocalSatelliteTest(unittest.TestCase):
    def test_pinned_scenes_match_config_and_band_sources(self):
        base = satellite.load_recipes(False)
        self.assertEqual(set(base), {'2024-08-15', '2025-06-23'})
        recipes = satellite.load_recipes(True)
        self.assertEqual(set(recipes), {*base, '2025-08-22'})
        for day in base:
            self.assertEqual(base[day], recipes[day])
        self.assertEqual(recipes['2025-08-22']['recipe_sha256'],
                         satellite.sha256(satellite.CONFIG / 'comparison-scene.json'))
        self.assertEqual(satellite.BOUNDARY_SHA, satellite.sha256(satellite.BOUNDARY))
        annotations = json.loads((satellite.CONFIG / 'catalog-metadata.json').read_text())
        for day, recipe in recipes.items():
            config = json.loads((satellite.CONFIG / (day + '-city.json')).read_text())
            self.assertEqual(config['observation_date'], day)
            self.assertIn(recipe['release'], annotations['releases'])
            self.assertTrue(recipe['tiles'])
            for tile in recipe['tiles']:
                self.assertEqual(tile['date'], day)
                self.assertEqual(tile['scene_id'], tile['stac_item']['id'])
                for key in ('red', 'nir', 'visual', 'scl'):
                    self.assertEqual(tile['inputs'][key]['source'], tile['stac_item']['assets'][key]['href'])
                for item in tile['inputs'].values():
                    self.assertRegex(item['sha256'], r'^[0-9a-f]{64}$')
                    self.assertGreater(item['bytes'], 0)

    def test_different_raster_cannot_inherit_release_annotations(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(satellite, 'run') as run:
            work = Path(folder)
            release = work / 'example'
            release.mkdir()
            (release / 'manifest.json').write_text('{"observation_date":"2025-06-23","assets":{"ndvi.tif":{}}}')
            (release / 'ndvi.tif').write_bytes(b'changed')
            recipe = {'release': release.name, 'rasters': {'ndvi.tif': '0' * 64}}
            with self.assertRaisesRegex(ValueError, 'output differs'):
                satellite.assemble({'2025-06-23': recipe}, work)
            run.assert_not_called()
            self.assertFalse((work / 'annotations.json').exists())
