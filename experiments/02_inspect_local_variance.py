"""로컬 CPU에서 두 prior의 conditional variance 차이와 component pair별 기여를 계산한다.

data/local_variance/에 공통 격자(index.json)와
시점별 필드(frames/)를 보관한다. 03은 이 격자에서 MLP의 오차를 평가한다.
"""

import argparse
import json
from importlib import import_module
from pathlib import Path

import numpy as np

# 번호로 시작하는 모듈 이름은 문자열로 불러온다.
setup_module = f"{__package__}.01_compare_priors" if __package__ else "01_compare_priors"
setup = import_module(setup_module)
DATA_DIR, PRIORS, TARGET = setup.DATA_DIR, setup.PRIORS, setup.TARGET


def pair_order(prior, priors=None, target=None):
    """배열의 pair 축은 source component, target component 순서로 정렬한다."""
    priors = PRIORS if priors is None else priors
    target = TARGET if target is None else target
    return [
        (i, j)
        for i in range(len(priors[prior]["weights"]))
        for j in range(len(target["weights"]))
    ]


def exact_field(x, t, prior, *, priors=None, target=None):
    """위치 (N, 2)와 시각 t에서 density, velocity, variance와 pair별 상세값을 구한다."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim != 2 or x.shape[1] != 2 or not np.isfinite(x).all():
        raise ValueError("x는 유한한 (N, 2) 배열이어야 한다.")
    t = np.asarray(t, dtype=np.float64)
    if t.ndim == 0:
        t = np.full(len(x), t)
    elif t.shape == (len(x), 1):
        t = t[:, 0]
    if t.shape != (len(x),) or not np.isfinite(t).all() or np.any((t < 0) | (t > 1)):
        raise ValueError("t는 [0, 1] 범위의 스칼라 또는 표본별 시각이어야 한다.")

    # 각 component pair 안에서 (X_t, U)는 jointly Gaussian이다.
    priors = PRIORS if priors is None else priors
    target = TARGET if target is None else target
    source = priors[prior]
    i, j = np.array(pair_order(prior, priors, target)).T
    start = np.asarray(source["means"])[i]
    end = np.asarray(target["means"])[j]
    source_cov = np.asarray(source["covariances"])[i]
    target_cov = np.asarray(target["covariances"])[j]
    pair_mass = np.asarray(source["weights"])[i] * np.asarray(target["weights"])[j]

    t = t[:, None, None]
    a = 1.0 - t
    offset = x[:, None, :] - (a * start + t * end)
    position_cov = a[..., None]**2 * source_cov + t[..., None]**2 * target_cov
    cross_cov = t[..., None] * target_cov - a[..., None] * source_cov

    # Bayes rule로 pair posterior를 구하고 Gaussian conditioning으로 각 속도를 구한다.
    # Cholesky factor를 재사용해 Mahalanobis 거리와 conditional covariance를 계산한다.
    chol = np.linalg.cholesky(position_cov)
    whitened_offset = np.linalg.solve(chol, offset[..., None])
    whitened_cross = np.linalg.solve(chol, cross_cov)
    log_det_half = np.log(np.diagonal(chol, axis1=-2, axis2=-1)).sum(axis=-1)
    mahalanobis = np.square(whitened_offset).sum(axis=(-2, -1))
    log_joint = np.log(pair_mass) - np.log(2 * np.pi) - log_det_half - 0.5 * mahalanobis
    log_peak = log_joint.max(axis=1, keepdims=True)
    relative = np.exp(log_joint - log_peak)
    normalizer = relative.sum(axis=1, keepdims=True)
    weights = relative / normalizer
    density = np.exp((log_peak + np.log(normalizer))[:, 0])

    # 같은 target에 연결된 source들의 posterior를 합산해 target entropy를 구한다.
    pair_grid = weights.reshape(len(x), len(source["weights"]), len(target["weights"]))
    target_posterior = pair_grid.sum(axis=1)
    log_posterior = np.zeros_like(target_posterior)
    np.log(target_posterior, out=log_posterior, where=target_posterior > 0)
    target_entropy = np.maximum(0.0, -(target_posterior * log_posterior).sum(axis=1))

    correction = whitened_cross.swapaxes(-2, -1) @ whitened_offset
    pair_velocity = end - start + correction[..., 0]
    velocity = (weights[..., None] * pair_velocity).sum(axis=1)

    # Total variance를 pair 내부의 분산과 pair 평균 사이의 분산으로 분해한다.
    velocity_trace = np.trace(source_cov + target_cov, axis1=-2, axis2=-1)
    pair_trace = velocity_trace - np.square(whitened_cross).sum(axis=(-2, -1))
    within = (weights * pair_trace).sum(axis=1)
    squared_gap = np.square(pair_velocity - velocity[:, None, :]).sum(axis=2)
    between = (weights * squared_gap).sum(axis=1)
    return {
        "density": density, "velocity": velocity, "variance": within + between,
        "within": within, "between": between, "weights": weights, "pair_velocity": pair_velocity,
        "target_entropy": target_entropy,
    }


def web_array(values):
    """Web 배열은 [y, x, pair, 좌표] 순서로 펴고 유효 숫자 7자리를 유지한다."""
    return [float(format(value, ".7g")) for value in values.ravel()]


def write_json(path, contents):
    with path.open("w", encoding="utf-8") as stream:
        json.dump(contents, stream, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        stream.write("\n")


def export_grid(output_dir, *, priors=None, target=None, target_id="bimodal"):
    priors = PRIORS if priors is None else priors
    target = TARGET if target is None else target
    # 모든 장면이 같은 21개 시각과 65 × 65 격자 좌표를 사용한다.
    axis = np.linspace(-4, 4, 65)
    times = np.linspace(0, 1, 21)
    xx, yy = np.meshgrid(axis, axis, indexing="xy")
    positions = np.column_stack((xx.ravel(), yy.ravel()))
    (output_dir / "frames").mkdir(parents=True, exist_ok=True)
    frame_paths = []
    supported_deltas = []

    for time_index, t in enumerate(times):
        fields = {prior: exact_field(positions, t, prior, priors=priors, target=target) for prior in priors}
        delta = fields["gmm"]["variance"] - fields["gaussian"]["variance"]
        delta[np.abs(delta) < 1e-12] = 0.0
        frame = {"time_index": time_index, "t": float(t), "delta": web_array(delta)}
        for prior, field in fields.items():
            frame[prior] = {key: web_array(values) for key, values in field.items()}

        # 두 density가 각각 최댓값의 1% 이상인 영역에서 공통 색상 범위를 정한다.
        supported = np.ones(len(positions), dtype=bool)
        for field in fields.values():
            density = field["density"]
            supported &= density >= 0.01 * density.max()
        supported_deltas.append(np.abs(delta[supported]))
        frame_path = f"frames/{time_index:02d}.json"
        write_json(output_dir / frame_path, frame)
        frame_paths.append(frame_path)

    def selection(t, x, y):
        return {"time_index": int(np.abs(times - t).argmin()),
                "ix": int(np.abs(axis - x).argmin()), "iy": int(np.abs(axis - y).argmin())}

    # 같은 시각에 네 방향이 모두 기여하는 위치와 한 pair가 우세한 위치를 비교한다.
    opposition_examples = {"opposed": selection(0.60, 0.0, -0.125),
                           "dominant": selection(0.60, -1.375, -0.375)}
    # ΔV의 부호를 비교하는 두 지점은 같은 시각과 높이에 둔다.
    examples = [selection(0.60, x, -0.125) for x in (0.875, -0.125)]
    index = {
        "producer": "experiments/02_inspect_local_variance.py",
        "axis": axis.tolist(), "times": times.tolist(), "frames": frame_paths,
        "pair_order": {prior: pair_order(prior, priors, target) for prior in priors},
        "target_entropy_unit": "nats",
        "opposition_examples": opposition_examples, "examples": examples,
        "delta_limit": float(np.quantile(np.concatenate(supported_deltas), 0.99)),
    }
    if target_id != "bimodal":
        index["target_id"] = target_id
    write_json(output_dir / "index.json", index)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--data-dir", type=Path, default=None)
    parser.add_argument("--target", choices=setup.TARGETS, default=None)
    args = parser.parse_args()
    data_dir = args.data_dir or (DATA_DIR if args.target in (None, "bimodal") else DATA_DIR / "targets" / args.target)
    priors, target, identity = setup.problem_from_setup(data_dir, args.target)
    output = args.output_dir or data_dir / "local_variance"
    export_grid(output, priors=priors, target=target, target_id=identity)
    print(f"Local variance · {output / 'index.json'}")
