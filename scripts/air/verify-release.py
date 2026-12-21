"""Offline preflight for publishing a prepared air release to PostgreSQL."""
from pathlib import Path
import sys

from refresh import snapshot, verify_release


def verify(root, pin):
    manifest = verify_release(root, pin)
    source, files = snapshot.load_input(root / 'input')
    stations, observations, coverage, _ = snapshot.validate(source, files)
    snapshot.require(source['window_raw'] == manifest['window_raw'], 'Window mismatch')
    snapshot.require(snapshot.digest(files['manifest.json']) == manifest['input_manifest_sha256'],
                     'Source mismatch')
    for name, body in [('stations.json', snapshot.encode(stations)),
                       ('coverage.json', snapshot.encode(coverage)),
                       ('observations.jsonl', b''.join(map(snapshot.encode, observations)))]:
        snapshot.require((root / name).read_bytes() == body, 'Product mismatch')


if __name__ == '__main__':
    verify(Path(sys.argv[1]), sys.argv[2])
