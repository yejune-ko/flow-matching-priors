"""Export the Gaussian components of X_t for the configured independent endpoints."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def interpolate(source, target, t):
    return {
        "weight": source["weight"] * target["weight"],
        "mean": [(1 - t) * a + t * b for a, b in zip(source["mean"], target["mean"])],
        "variance": [
            (1 - t) ** 2 * a + t ** 2 * b
            for a, b in zip(source["variance"], target["variance"])
        ],
    }


def make_frames(config):
    frames = []
    for t in config["times"]:
        priors = {
            name: [interpolate(a, b, t) for a in sources for b in config["target"]]
            for name, sources in config["priors"].items()
        }
        frames.append({"t": t, "priors": priors})
    return frames


if __name__ == "__main__":
    config = json.loads((ROOT / "configs/experiment.json").read_text(encoding="utf-8"))
    output = ROOT / "docs/data/paths.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(make_frames(config), indent=2) + "\n", encoding="utf-8")
