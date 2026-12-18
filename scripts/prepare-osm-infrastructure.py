"""Stage regional OSM geometry once and publish independent category inputs."""
import argparse
import importlib.util
import json
from pathlib import Path

RULES = json.loads(Path('resources/gis/infrastructure.json').read_text())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pbf', type=Path)
    parser.add_argument('boundary', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--expected-pbf-sha256')
    parser.add_argument('--source-url')
    parser.add_argument('--only', action='append', choices=RULES)
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location('pipeline', Path(__file__).with_name('prepare-osm-grocery.py'))
    pipeline = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pipeline)
    pipeline.PRODUCER = Path(__file__)
    pipeline.DATASET_KEY = 'infrastructure'
    batch = {key: RULES[key] for key in args.only or RULES}
    results = pipeline.prepare(args.pbf, args.boundary, args.output, args.expected_pbf_sha256,
                               args.source_url, batch=batch)
    for key, result in results.items():
        print(key, result.get('counts', result.get('reason')), result.get('duration_seconds'), result.get('peak_rss_kib'))
    if any(result['status'] == 'rejected' for result in results.values()):
        raise SystemExit(1)


if __name__ == '__main__':
    main()
