"""로컬 CPU에서 두 prior의 endpoint 표본을 생성한다.

data/prior_comparison/에 전체 표본(samples.npz)과
산점도에 사용할 400쌍(setup.json)을 보관한다.
"""

import argparse
import json
from pathlib import Path

import numpy as np


# 실험 조건. 두 prior의 mean과 전체 covariance는 각각 0과 I이다.
DATA_DIR = Path(__file__).resolve().parents[1] / "data"
SEED = 2026
N_PAIRS = 50_000
N_DISPLAY = 400
PRIORS = {
    "gaussian": {
        "weights": [1.0],
        "means": [[0.0, 0.0]],
        "covariances": [[[1.0, 0.0], [0.0, 1.0]]],
    },
    "gmm": {
        "weights": [0.5, 0.5],
        # 중심을 ±m에 두고 각 성분의 covariance를 I − m mᵀ로 잡는다.
        "means": [[0.54, -0.72], [-0.54, 0.72]],
        "covariances": [[[0.7084, 0.3888], [0.3888, 0.4816]],
                        [[0.7084, 0.3888], [0.3888, 0.4816]]],
    },
}
# Target의 두 중심을 잇는 축은 source의 두 중심을 잇는 축과 직교한다.
# 서로 다른 두 성분 covariance를 주되 target 전체의 평균과 covariance는 기존 설계와 맞춘다.
TARGET = {
    "weights": [0.5, 0.5],
    "means": [[-1.36, -1.02], [1.36, 1.02]],
    "covariances": [[[1.0804, 0.5928], [0.5928, 0.6096]], [[0.8404, 0.4728], [0.4728, 0.6896]]],
}


def sample_mixture(rng, distribution, size):
    """각 component의 혼합 비율과 covariance에 따라 2차원 표본을 추출한다."""
    component = rng.choice(len(distribution["weights"]), size=size, p=distribution["weights"])
    points = np.empty((size, 2), dtype=np.float32)
    components = zip(distribution["means"], distribution["covariances"])
    for i, (mean, covariance) in enumerate(components):
        selected = component == i
        points[selected] = rng.multivariate_normal(mean, covariance, size=selected.sum())
    return points


def main(output=DATA_DIR / "prior_comparison"):
    # 두 prior에 같은 target 표본과 시간을 배정한다. 각 출발점은 도착점과 독립이다.
    rng = np.random.default_rng(SEED)
    x1 = sample_mixture(rng, TARGET, N_PAIRS)
    t = rng.random(N_PAIRS).astype(np.float32)
    training_samples = {}
    displayed_samples = {}
    for name, prior in PRIORS.items():
        x0 = sample_mixture(rng, prior, N_PAIRS)
        training_samples[f"{name}_x0"] = x0
        training_samples[f"{name}_x1"] = x1
        training_samples[f"{name}_t"] = t
        displayed_samples[name] = {
            "x0": x0[:N_DISPLAY].astype(float).round(6).tolist(),
            "x1": x1[:N_DISPLAY].astype(float).round(6).tolist(),
        }

    # 03은 전체 endpoint 쌍을 읽고, 산점도에는 같은 쌍 중 400개를 사용한다.
    output.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(output / "samples.npz", **training_samples)
    setup = {
        "producer": "experiments/01_compare_priors.py",
        "seed": SEED,
        "pairs_per_prior": N_PAIRS,
        "priors": PRIORS,
        "target": TARGET,
        "samples": displayed_samples,
    }
    (output / "setup.json").write_text(json.dumps(setup, separators=(",", ":")), encoding="utf-8")
    print(f"{output}: {N_PAIRS:,} endpoint pairs and {N_DISPLAY} display pairs per prior")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DATA_DIR / "prior_comparison")
    main(parser.parse_args().output_dir)
