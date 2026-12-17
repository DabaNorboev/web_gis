"""Fetch service-area data and run the existing offline POI pipelines in the ETL image."""
import argparse
import hashlib
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile

import requests

from local_sources import download, sha256

ROOT = Path('data/bootstrap')
BOUNDARY = Path('resources/gis/krasnoyarsk-boundary.geojson')
PBF_ROOT = 'https://download.geofabrik.de/russia/siberian-fed-district/'
STOPS = 'https://24bpd.ru/files/opendata/2466231215-stoppingpoints/data-20250531T1612-structure-20240630T1152.csv'
STOPS_SHA = '7ef6db18c365078c9db8e8b5fdeffb7e654e9249012d8aa35d6d6e2900a12e2c'
OVERPASS = 'https://overpass-api.de/api/interpreter'
INFRASTRUCTURE = tuple(json.loads((Path(__file__).resolve().parents[1] / 'resources/gis/infrastructure.json').read_text()))
EXTRACTS = ('buildings', 'grocery', 'pharmacy', 'park', 'school', 'kindergarten')


def validate_overpass(path):
    body = json.loads(path.read_bytes())
    if (not isinstance(body, dict) or 'remark' in body or not isinstance(body.get('elements'), list)
            or not body['elements'] or not isinstance(body.get('osm3s'), dict)
            or not body['osm3s'].get('timestamp_osm_base')):
        raise ValueError('Incomplete Overpass response')


def acquire_pbf():
    # Resolve latest once. Never mix a new download with a cached set of categories.
    record = ROOT / 'siberia.json'
    if record.exists():
        info = json.loads(record.read_text())
        name = info['file']
        if not isinstance(name, str) or not re.fullmatch(r'siberian-fed-district-[0-9]{6}\.osm\.pbf', name):
            raise ValueError('Invalid PBF filename')
        path = ROOT / name
        if sha256(path) != info['sha256']:
            raise ValueError('Cached PBF checksum mismatch')
        return path, info['sha256']

    with requests.head(PBF_ROOT + 'siberian-fed-district-latest.osm.pbf', timeout=30) as reply:
        url = reply.headers.get('Location', '')
    if not re.fullmatch(re.escape(PBF_ROOT) + r'siberian-fed-district-[0-9]{6}\.osm\.pbf', url):
        raise ValueError('Unexpected Geofabrik latest redirect')
    path = ROOT / url.split('/')[-1]
    with requests.get(url + '.md5', timeout=30, allow_redirects=False) as reply:
        reply.raise_for_status()
        expected = reply.text.split()[0] if reply.text.strip() else ''

    def verify(file):
        # Provider MD5 checks transfer integrity. Pin SHA-256 for all local runs.
        with file.open('rb') as stream:
            if hashlib.file_digest(stream, 'md5').hexdigest() != expected:
                raise ValueError('Geofabrik checksum mismatch')

    if path.exists():
        verify(path)
    else:
        download(url, path, 1024**3, validate=verify)
    digest = sha256(path)
    with record.open('x') as stream:
        json.dump({'file': path.name, 'sha256': digest}, stream)
    return path, digest


def prepare_extract(name, pbf, digest):
    output = ROOT / (name + '.json')
    if output.exists():
        raise ValueError(f'Unexpected existing file: {output}')
    script = {'buildings': 'areas', 'park': 'parks', 'school': 'education', 'kindergarten': 'education'}.get(name, name)
    args = [name] if script == 'education' else []
    if name == 'buildings':
        args.append('--buildings')
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        result = Path(temp) / 'prepared'
        subprocess.run([sys.executable, f'scripts/prepare-osm-{script}.py', *args, pbf, BOUNDARY, result,
                        '--expected-pbf-sha256', digest, '--source-url', PBF_ROOT + pbf.name], check=True)
        source = result / output.name
        if sha256(source) != json.loads((result / 'manifest.json').read_text())['sha256']:
            raise ValueError('Prepared input checksum mismatch')
        output.hardlink_to(source)


def prepare_infrastructure(names, pbf, digest):
    failed = []
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        result = Path(temp) / 'prepared'
        options = [part for key in names for part in ('--only', key)]
        process = subprocess.run([sys.executable, 'scripts/prepare-osm-infrastructure.py', pbf, BOUNDARY, result,
                                  '--expected-pbf-sha256', digest, '--source-url', PBF_ROOT + pbf.name, *options])
        for key in names:
            try:
                source = result / key / (key + '.json')
                manifest = json.loads((source.parent / 'manifest.json').read_text())
                if sha256(source) != manifest['sha256'] or manifest['preparation']['pbf_sha256'] != digest:
                    raise ValueError('Prepared input checksum mismatch')
                (ROOT / source.name).hardlink_to(source)
            except (OSError, KeyError, ValueError):
                failed.append(key)
        if not failed:
            process.check_returncode()
    return failed


def main():
    datasets = ['addresses', 'stops', *EXTRACTS]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only', action='append', choices=[*datasets, *INFRASTRUCTURE])
    args = parser.parse_args()
    ROOT.mkdir(parents=True, exist_ok=True)
    requested = set(args.only or [*datasets, *INFRASTRUCTURE])
    failed = []
    pbf = None
    for name in datasets:
        if name not in requested:
            continue
        target = ROOT / (name + ('.csv' if name == 'stops' else '.json'))
        try:
            if target.is_file():
                if name == 'stops' and sha256(target) != STOPS_SHA:
                    raise ValueError('Unexpected official CSV version')
                if name == 'addresses':
                    validate_overpass(target)
                print(name, 'already present', flush=True)
                continue
            print(name, 'preparing', flush=True)
            if name == 'addresses':
                query = Path('scripts/osm', name + '.overpassql').read_text()
                download(OVERPASS, target, 128 * 1024**2, form={'data': query}, validate=validate_overpass)
            elif name == 'stops':
                download(STOPS, target, 4 * 1024**2, digest=STOPS_SHA)
            else:
                if pbf is None:
                    pbf, digest = acquire_pbf()
                prepare_extract(name, pbf, digest)
        except (OSError, KeyError, ValueError, subprocess.CalledProcessError) as error:
            failed.append(name)
            print(name, type(error).__name__, str(error) if isinstance(error, ValueError) else '', file=sys.stderr)
            if name in EXTRACTS and pbf is None:
                break
    pending = [key for key in INFRASTRUCTURE if key in requested and not (ROOT / (key + '.json')).is_file()]
    if pending:
        try:
            if pbf is None:
                pbf, digest = acquire_pbf()
            failed.extend(prepare_infrastructure(pending, pbf, digest))
        except (OSError, KeyError, ValueError, subprocess.CalledProcessError):
            failed.extend(pending)
    if failed:
        sys.exit('Preparation incomplete. Check sources and repeat: ' + ', '.join(failed))


if __name__ == '__main__':
    main()
