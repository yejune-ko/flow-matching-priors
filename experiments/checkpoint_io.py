"""Lossless, checksummed small-file storage for an existing PyTorch checkpoint."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import tempfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checkpoint_bytes(directory):
    directory = Path(directory)
    plain = directory / "models.pt"
    if plain.is_file():
        return plain.read_bytes()
    archive = directory / "checkpoint"
    manifest = json.loads((archive / "index.json").read_text())
    if manifest["format"] != 1 or manifest["encoding"] != "gzip-split":
        raise ValueError("지원하지 않는 checkpoint archive 형식이다.")
    parts = []
    for part in manifest["parts"]:
        path = (archive / part["path"]).resolve()
        if archive.resolve() not in path.parents:
            raise ValueError("checkpoint part 경로가 archive 밖을 가리킨다.")
        data = path.read_bytes()
        if len(data) != part["byte_length"] or digest(data) != part["sha256"]:
            raise ValueError(f"checkpoint part checksum 불일치: {path}")
        parts.append(data)
    compressed = b"".join(parts)
    if len(compressed) != manifest["compressed_byte_length"] or digest(compressed) != manifest["compressed_sha256"]:
        raise ValueError("checkpoint archive checksum 불일치")
    raw = gzip.decompress(compressed)
    if len(raw) != manifest["byte_length"] or digest(raw) != manifest["sha256"]:
        raise ValueError("복원한 checkpoint checksum 불일치")
    return raw


def pack_checkpoint(directory, part_bytes=180_000):
    directory = Path(directory)
    if part_bytes < 1:
        raise ValueError("part_bytes는 양수여야 한다.")
    raw = (directory / "models.pt").read_bytes()
    compressed = gzip.compress(raw, compresslevel=9, mtime=0)
    destination = directory / "checkpoint"
    with tempfile.TemporaryDirectory(prefix=".checkpoint-", dir=directory) as temporary:
        stage = Path(temporary) / "new"
        stage.mkdir()
        parts = []
        for i, offset in enumerate(range(0, len(compressed), part_bytes)):
            data = compressed[offset:offset + part_bytes]
            sha = digest(data)
            name = f"{i:03d}-{sha[:12]}.part"
            (stage / name).write_bytes(data)
            parts.append({"path": name, "byte_length": len(data), "sha256": sha})
        manifest = {"format": 1, "encoding": "gzip-split", "filename": "models.pt",
                    "byte_length": len(raw), "sha256": digest(raw),
                    "compressed_byte_length": len(compressed), "compressed_sha256": digest(compressed),
                    "parts": parts}
        (stage / "index.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
        backup = Path(temporary) / "previous"
        if destination.exists():
            destination.rename(backup)
        try:
            stage.rename(destination)
        except BaseException:
            if backup.exists():
                backup.rename(destination)
            raise
        if backup.exists():
            shutil.rmtree(backup)
    # Check the archive route independently of the preferred plain-file route.
    restored = gzip.decompress(b"".join((destination / p["path"]).read_bytes() for p in parts))
    if restored != raw:
        raise AssertionError("checkpoint archive changed bytes")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="learned_errors 폴더")
    parser.add_argument("--part-bytes", type=int, default=180_000)
    args = parser.parse_args()
    result = pack_checkpoint(args.directory, args.part_bytes)
    print(json.dumps({"parts": len(result["parts"]), "bytes": result["compressed_byte_length"],
                      "sha256": result["sha256"]}))
