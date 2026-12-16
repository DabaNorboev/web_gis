"""Bounded transfers for explicit offline preparation, never called during HTTP analysis."""
import hashlib
import os
from pathlib import Path
import tempfile

import requests


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def download(url, path, limit, *, digest=None, form=None, validate=None):
    if path.exists():
        if not digest or sha256(path) != digest:
            raise ValueError(f'Unexpected existing input: {path.name}')
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as target:
        temp = Path(target.name)
    try:
        # Only public, fixed Overpass queries are sent.
        with requests.get(url, params=form, timeout=(35, 180), stream=True,
                              allow_redirects=False, headers={'User-Agent': 'PlaceLens-local-setup/1'}) as response:
            if response.status_code != 200:
                raise ValueError(f'HTTP {response.status_code}')
            with temp.open('wb') as stream:
                for chunk in response.iter_content(1024 * 1024):
                    if stream.tell() + len(chunk) > limit:
                        raise ValueError('Input size limit exceeded')
                    stream.write(chunk)
        if not temp.stat().st_size or (digest and sha256(temp) != digest):
            raise ValueError('Missing data or SHA-256 mismatch')
        if validate:
            validate(temp)
        # Another process must not replace a completed download.
        os.link(temp, path)
    finally:
        temp.unlink(missing_ok=True)
