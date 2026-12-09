"""로컬 CPU에서 두 prior의 endpoint 표본을 생성한다.

data/prior_comparison/에 전체 표본(samples.npz)과
산점도에 사용할 400쌍(setup.json)을 보관한다.
"""

import argparse
import hashlib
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
        "means": [[-0.9, 0.0], [0.9, 0.0]],
        "covariances": [[[0.19, 0.0], [0.0, 1.0]],
                        [[0.19, 0.0], [0.0, 1.0]]],
    },
}
def centered_scaled_target(weights, means, eigenvalues, angles):
    """Center and scale every component equally; preserve anisotropy and rotation."""
    weights = np.asarray(weights, dtype=np.float64)
    means = np.asarray(means, dtype=np.float64)
    means = means - (weights[:, None] * means).sum(axis=0)
    covariances = []
    for (major, minor), angle in zip(eigenvalues, angles):
        radians = np.deg2rad(angle)
        c, s = np.cos(radians), np.sin(radians)
        cross = (major - minor) * c * s
        covariances.append([[major * c*c + minor * s*s, cross],
                            [cross, major * s*s + minor * c*c]])
    covariances = np.asarray(covariances)
    trace = (weights * (np.trace(covariances, axis1=1, axis2=2) + np.square(means).sum(axis=1))).sum()
    scale = np.sqrt(4.5 / trace)
    return {"weights": weights.tolist(), "means": (means * scale).tolist(),
            "covariances": (covariances * scale**2).tolist()}


# Unequal weights, irregular locations and heterogeneous rotated ellipses.
# A common scalar fixes total covariance trace at 4.5; no whitening is applied.
TARGET = centered_scaled_target(
    [.65, .35], [[-1.15, -.55], [1.35, .95]],
    [[.65, .22], [.32, .11]], [25, -40])
TARGETS = {
    "bimodal": TARGET,
    "asymmetric3": centered_scaled_target(
        [.55, .30, .15], [[-1.3, -.3], [1.25, .8], [.2, -1.9]],
        [[.70, .18], [.28, .08], [.15, .05]], [25, -35, 65]),
    "asymmetric4": centered_scaled_target(
        [.45, .25, .20, .10], [[-1.15, .45], [.85, 1.2], [1.45, -.9], [-.15, -1.65]],
        [[.42, .055], [.62, .20], [.22, .065], [.33, .11]], [-20, 65, -45, 10]),
}


def validate_distribution(distribution):
    weights = np.asarray(distribution["weights"], dtype=np.float64)
    means = np.asarray(distribution["means"], dtype=np.float64)
    covariances = np.asarray(distribution["covariances"], dtype=np.float64)
    n = len(weights)
    if (weights.shape != (n,) or means.shape != (n, 2) or covariances.shape != (n, 2, 2)
            or not all(np.isfinite(a).all() for a in (weights, means, covariances))
            or np.any(weights <= 0) or not np.isclose(weights.sum(), 1, rtol=0, atol=1e-12)
            or not np.allclose(covariances, covariances.swapaxes(1, 2), rtol=0, atol=1e-12)):
        raise ValueError("유효한 2D Gaussian mixture가 필요하다.")
    np.linalg.cholesky(covariances)


def problem_from_setup(data_dir, target_name=None):
    """Read the experiment's own setup instead of changing module globals."""
    contents = json.loads((Path(data_dir) / "prior_comparison/setup.json").read_text())
    priors, target = contents["priors"], contents["target"]
    if priors != PRIORS:
        raise ValueError("수평 GMM prior 설계와 setup.json이 일치하지 않는다.")
    for distribution in [*priors.values(), target]:
        validate_distribution(distribution)
    inferred = next((name for name, definition in TARGETS.items() if target == definition), None)
    identity = contents.get("target_id", inferred)
    if inferred is None or identity != inferred or (target_name is not None and target_name != identity):
        raise ValueError("--target과 setup.json의 target 정의가 일치하지 않는다.")
    return priors, target, identity


def sample_mixture(rng, distribution, size):
    """각 component의 혼합 비율과 covariance에 따라 2차원 표본을 추출한다."""
    component = rng.choice(len(distribution["weights"]), size=size, p=distribution["weights"])
    points = np.empty((size, 2), dtype=np.float32)
    components = zip(distribution["means"], distribution["covariances"])
    for i, (mean, covariance) in enumerate(components):
        selected = component == i
        points[selected] = rng.multivariate_normal(mean, covariance, size=selected.sum())
    return points


def main(output=DATA_DIR / "retrained/bimodal/prior_comparison", target_name="bimodal", source_samples=None):
    # 두 prior에 같은 target 표본과 시간을 배정한다. 각 출발점은 도착점과 독립이다.
    target = TARGETS[target_name]
    # Independent RNG streams: every target shares exactly the same source
    # samples and sampled times, even when its number of components changes.
    rng_target = np.random.default_rng(np.random.SeedSequence([SEED, 1]))
    x1 = sample_mixture(rng_target, target, N_PAIRS)
    t = np.random.default_rng(np.random.SeedSequence([SEED, 2])).random(N_PAIRS).astype(np.float32)
    source_points = {name: sample_mixture(np.random.default_rng(np.random.SeedSequence([SEED, 3+i])), prior, N_PAIRS)
                     for i, (name, prior) in enumerate(PRIORS.items())}
    training_samples = {}
    displayed_samples = {}
    for name, prior in PRIORS.items():
        x0 = source_points[name]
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
        "target": target,
        "samples": displayed_samples,
    }
    setup.update({"target_id": target_name, "design": "horizontal-prior-v2",
                  "target_sampling_seed": [SEED, 1], "time_sampling_seed": [SEED, 2],
                  "source_sampling_seeds": {"gaussian": [SEED, 3], "gmm": [SEED, 4]}})
    (output / "setup.json").write_text(json.dumps(setup, separators=(",", ":")), encoding="utf-8")
    print(f"{output}: {N_PAIRS:,} endpoint pairs and {N_DISPLAY} display pairs per prior")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=TARGETS, default="bimodal")
    parser.add_argument("--data-dir", type=Path, default=None)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--source-samples", type=Path, default=None)
    args = parser.parse_args()
    directory = args.data_dir or DATA_DIR / "retrained" / args.target
    main(args.output_dir or directory / "prior_comparison", args.target, args.source_samples)
