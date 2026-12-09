"""Transport an unchanged gzip JSON bootstrap as small checksummed fragments."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import tempfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write_transport(directory, part_bytes=180_000):
    directory = Path(directory)
    if part_bytes < 1:
        raise ValueError("part_bytes는 양수여야 한다.")
    compressed = (directory / "index.json.gz").read_bytes()
    decoded = gzip.decompress(compressed)
    payload = json.loads(decoded)
    if payload.get("format") != 1:
        raise ValueError("재생 bootstrap 형식이 올바르지 않다.")
    destination = directory / "bootstrap"
    with tempfile.TemporaryDirectory(prefix=".bootstrap-", dir=directory) as temporary:
        stage = Path(temporary) / "new"
        stage.mkdir()
        parts = []
        for i, offset in enumerate(range(0, len(compressed), part_bytes)):
            data = compressed[offset:offset + part_bytes]
            sha = digest(data)
            name = f"{i:03d}-{sha[:12]}.part"
            (stage / name).write_bytes(data)
            parts.append({"path": f"bootstrap/{name}", "byte_length": len(data), "sha256": sha})
        descriptor = {"transport_format": 1, "encoding": "gzip-split",
                      "compressed_byte_length": len(compressed), "compressed_sha256": digest(compressed),
                      "uncompressed_byte_length": len(decoded), "uncompressed_sha256": digest(decoded),
                      "parts": parts}
        previous = Path(temporary) / "previous"
        if destination.exists():
            destination.rename(previous)
        try:
            stage.rename(destination)
            descriptor_file = Path(temporary) / "index.transport.json"
            descriptor_file.write_text(json.dumps(descriptor, separators=(",", ":")) + "\n")
            descriptor_file.replace(directory / "index.transport.json")
        except BaseException:
            if previous.exists() and not destination.exists():
                previous.rename(destination)
            raise
        if previous.exists():
            shutil.rmtree(previous)
    restored = b"".join((directory / part["path"]).read_bytes() for part in parts)
    if restored != compressed or gzip.decompress(restored) != decoded:
        raise AssertionError("bootstrap transport changed bytes")
    return descriptor


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="playback 폴더")
    parser.add_argument("--part-bytes", type=int, default=180_000)
    args = parser.parse_args()
    result = write_transport(args.directory, args.part_bytes)
    print(json.dumps({"parts": len(result["parts"]), "compressed_byte_length": result["compressed_byte_length"],
                      "compressed_sha256": result["compressed_sha256"]}))
