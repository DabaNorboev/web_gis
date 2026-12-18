import importlib.util
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

scripts = pathlib.Path(__file__).resolve().parents[2] / 'scripts'
with patch.object(sys, 'path', [str(scripts), *sys.path]):
    spec = importlib.util.spec_from_file_location('prepare_local', scripts / 'prepare-local.py')
    local = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(local)


class LocalSourcesTest(unittest.TestCase):
    def test_incomplete_overpass_response_cannot_be_published(self):
        with tempfile.TemporaryDirectory() as folder, patch('requests.get') as get:
            path = pathlib.Path(folder) / 'addresses.json'
            response = get.return_value.__enter__.return_value
            response.status_code = 200
            response.iter_content.return_value = [b'{"remark":"timeout","elements":[1],"osm3s":{"timestamp_osm_base":"date"}}']
            with self.assertRaisesRegex(ValueError, 'Incomplete'):
                local.download('https://example.test', path, 1024, validate=local.validate_overpass)
            self.assertEqual([], list(path.parent.iterdir()))
            with self.assertRaisesRegex(ValueError, 'size limit'):
                local.download('https://example.test', path, 2)
            self.assertFalse(path.exists())

    def test_cached_pbf_is_rechecked_before_extraction(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(local, 'ROOT', pathlib.Path(folder)):
            path = local.ROOT / 'siberian-fed-district-261018.osm.pbf'
            path.write_bytes(b'example')
            digest = local.sha256(path)
            (local.ROOT / 'siberia.json').write_text(local.json.dumps({'file': path.name, 'sha256': digest}))
            self.assertEqual((path, digest), local.acquire_pbf())
            path.write_bytes(b'different')
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                local.acquire_pbf()
