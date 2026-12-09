"""저장된 모델을 재학습하지 않고 촘촘한 시각의 웹 재생 데이터를 만든다.

기본값은 400개 시간 구간(401개 시점, dt=0.0025)이다. 01~03의 연구 결과는
읽기만 하며 data/playback/에 Gaussian conditioning 계수와 새로 평가한 오차를
저장한다. 필요한 패키지는 NumPy, SciPy, PyTorch이다.
"""

import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import io
from importlib import import_module
import json
from pathlib import Path
import shutil
import tempfile
import time


DATA_DIR = Path(__file__).resolve().parents[1] / "data"
PRIORS = ("gaussian", "gmm")
OBJECTIVES = ("cfm", "oracle")
FIELDS = [f"{prior}.{objective}" for prior in PRIORS for objective in OBJECTIVES]
ERROR_ENCODING = "temporal-delta2-zigzag-byte-shuffle-gzip"
COEFFICIENT_FIELDS = [
    "meanX", "meanY", "invXX", "invXY", "invYY", "logNorm",
    "Axx", "Axy", "Ayx", "Ayy", "offsetX", "offsetY", "within",
]


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=None)
    parser.add_argument("--target", choices=["bimodal", "asymmetric3", "asymmetric4"], default=None)
    parser.add_argument("--output-dir", type=Path, default=None,
                        help="기본값: <data-dir>/playback; 기존 01~03 폴더는 덮어쓸 수 없다.")
    parser.add_argument("--time-steps", type=int, default=400,
                        help="[0,1] 시간 구간 수. 출력 시점 수는 이 값+1이다.")
    parser.add_argument("--chunk-size", type=int, default=5,
                        help="한 압축 파일에 담을 연속 시점 수")
    parser.add_argument("--max-chunk-bytes", type=int, default=205_000,
                        help="압축 크기 상한. 넘으면 시간 구간을 나누어 다시 무손실 압축한다.")
    parser.add_argument("--threads", type=int, default=4,
                        help="CPU PyTorch intra-op thread 수")
    args = parser.parse_args()
    for name in ("time_steps", "chunk_size", "max_chunk_bytes", "threads"):
        if getattr(args, name) < 1:
            parser.error(f"--{name.replace('_', '-')}는 양의 정수여야 한다.")
    return args


if __name__ == "__main__":
    args = parse_args()

import numpy as np
import torch

module_prefix = f"{__package__}." if __package__ else ""
local = import_module(module_prefix + "02_inspect_local_variance")
learned = import_module(module_prefix + "03_compare_learned_errors")
bootstrap = import_module(module_prefix + "bootstrap_io")


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False,
                      separators=(",", ":")).encode("utf-8")


def significant7(values):
    """01~03과 같은 decimal 7 significant figures. Float32 전환은 그 다음이다."""
    values = np.asarray(values)
    return np.fromiter((float(format(v, ".7g")) for v in values.ravel()),
                       dtype=np.float64, count=values.size).reshape(values.shape)


def pair_coefficients(t, prior, priors=None, target=None):
    """b_ij(x,t)=A_ij(t)x+c_ij(t)의 정확한 Gaussian conditioning 계수."""
    priors = local.PRIORS if priors is None else priors
    target = local.TARGET if target is None else target
    source = priors[prior]
    result = []
    for i, j in local.pair_order(prior, priors, target):
        mu0, mu1 = np.asarray(source["means"][i]), np.asarray(target["means"][j])
        cov0, cov1 = np.asarray(source["covariances"][i]), np.asarray(target["covariances"][j])
        mean = (1 - t) * mu0 + t * mu1
        position_cov = (1 - t)**2 * cov0 + t**2 * cov1
        cross_cov = t * cov1 - (1 - t) * cov0
        inv = np.linalg.inv(position_cov)
        # Store one off-diagonal entry of the symmetric inverse covariance.
        inv = (inv + inv.T) / 2
        matrix = cross_cov @ inv  # A is generally not symmetric.
        offset = mu1 - mu0 - matrix @ mean
        within = np.trace(cov0 + cov1 - cross_cov @ inv @ cross_cov.T)
        sign, logdet = np.linalg.slogdet(position_cov)
        if sign != 1 or within < -1e-12:
            raise FloatingPointError(f"유효하지 않은 conditional covariance: {prior}, t={t}")
        log_norm = (np.log(source["weights"][i] * target["weights"][j])
                    - np.log(2 * np.pi) - .5 * logdet)
        result.append([*mean, inv[0, 0], inv[0, 1], inv[1, 1], log_norm,
                       *matrix.ravel(), *offset, max(0., within)])
    return np.asarray(result, dtype=np.float64)


def reconstruct(points, coefficients):
    """Browser worker와 같은 13개 계수만으로 원시 Float64 필드를 복원한다."""
    c = np.asarray(coefficients)
    dx, dy = points[:, None, 0] - c[:, 0], points[:, None, 1] - c[:, 1]
    log_joint = c[:, 5] - .5 * (c[:, 2] * dx * dx + 2 * c[:, 3] * dx * dy + c[:, 4] * dy * dy)
    peak = log_joint.max(axis=1, keepdims=True)
    relative = np.exp(log_joint - peak)
    normalizer = relative.sum(axis=1, keepdims=True)
    weights = relative / normalizer
    density = np.exp((peak + np.log(normalizer))[:, 0])
    bx = points[:, None, 0] * c[:, 6] + points[:, None, 1] * c[:, 7] + c[:, 10]
    by = points[:, None, 0] * c[:, 8] + points[:, None, 1] * c[:, 9] + c[:, 11]
    pair_velocity = np.stack((bx, by), axis=-1)
    velocity = (weights[..., None] * pair_velocity).sum(axis=1)
    within = (weights * c[:, 12]).sum(axis=1)
    between = (weights * np.square(pair_velocity - velocity[:, None, :]).sum(axis=2)).sum(axis=1)
    return {"density": density, "variance": within + between, "velocity": velocity,
            "within": within, "between": between, "weights": weights, "pair_velocity": pair_velocity}


def spatial_masks(density, variance, errors):
    """web/model-scene.js의 finite-grid HDR95, strict upper20% 정의를 검증한다."""
    density, variance, errors = (np.asarray(a, dtype=np.float64) for a in (density, variance, errors))
    order = np.argsort(-density, kind="stable")
    total, cumulative, cutoff = sum(density[order]), 0., 0.
    for i in order:
        cumulative += density[i]
        cutoff = density[i]
        if cumulative >= .95 * total:
            break
    support = density >= cutoff

    def upper(values):
        ordered = np.sort(values[support])
        h = .8 * (len(ordered) - 1)
        lo, hi = int(np.floor(h)), int(np.ceil(h))
        threshold = ordered[lo] + (ordered[hi] - ordered[lo]) * (h - lo)
        return support & (values > threshold) if ordered[0] != ordered[-1] else np.zeros(len(values), bool)

    high_v, high_e = upper(variance), upper(errors)
    return {"support": support, "high_variance": high_v, "high_error": high_e, "overlap": high_v & high_e}


def load_inputs(data_dir, target_name=None):
    local_index = json.loads((data_dir / "local_variance/index.json").read_text())
    learned_index = json.loads((data_dir / "learned_errors/index.json").read_text())
    priors, target, target_id = local.setup.problem_from_setup(data_dir, target_name)
    if local_index.get("target_id", "bimodal") != target_id or learned_index.get("target_id", "bimodal") != target_id:
        raise ValueError("01~03의 target이 서로 다르다.")
    if local_index["axis"] != learned_index["axis"] or local_index["times"] != learned_index["times"]:
        raise ValueError("02와 03의 연구 격자/시각이 서로 다르다.")
    axis = np.asarray(local_index["axis"], dtype=np.float64)
    if axis.ndim != 1 or len(axis) < 2 or not np.isfinite(axis).all() or not np.all(np.diff(axis) > 0):
        raise ValueError("공간 격자는 유한한 증가 수열이어야 한다.")
    xx, yy = np.meshgrid(axis, axis, indexing="xy")
    points = np.column_stack((xx.ravel(), yy.ravel()))
    checkpoint = learned.checkpoints.checkpoint_bytes(data_dir / "learned_errors")
    states = torch.load(io.BytesIO(checkpoint), map_location="cpu", weights_only=True)
    expected = {f"{p}_{o}_{seed}" for p in PRIORS for o in OBJECTIVES for seed in learned.SEEDS}
    if set(states) != expected:
        raise ValueError("models.pt에 필요한 12개의 모델이 정확히 들어 있어야 한다.")
    models = {}
    for key, state in states.items():
        if not all(torch.isfinite(value).all().item() for value in state.values()):
            raise FloatingPointError(f"모델 {key}에 유한하지 않은 가중치가 있다.")
        model = learned.make_mlp().eval()
        model.load_state_dict(state, strict=True)
        models[key] = model
    # 03은 grid 뒤에 held-out samples를 붙여 4096행씩 평가했다. 마지막 grid
    # batch도 같은 행 수/내용으로 만들면 backend의 batch-shape 차이를 줄인다.
    padding = (-len(points)) % 4096
    with np.load(data_dir / "prior_comparison/samples.npz") as samples:
        tails = {prior: tuple(samples[f"{prior}_{key}"][-learned.HOLDOUT_SIZE:][:padding].astype(np.float64)
                              for key in ("x0", "x1")) for prior in PRIORS}
    if any(len(tails[p][0]) != padding for p in PRIORS):
        raise ValueError("기존 평가 batch를 복원할 held-out 표본이 부족하다.")
    problem = {"priors": priors, "target": target, "target_id": target_id,
               "model_sha256": hashlib.sha256(checkpoint).hexdigest()}
    return local_index, learned_index, axis, points, models, tails, problem


@torch.inference_mode()
def evaluate_time(t, points, models, tails, problem=None):
    problem = problem or {"priors": local.PRIORS, "target": local.TARGET}
    coefficients, analytic, errors = {}, {}, []
    for prior in PRIORS:
        coefficients[prior] = pair_coefficients(t, prior, problem["priors"], problem["target"])
        analytic[prior] = reconstruct(points, coefficients[prior])
        # Exact reference is evaluated anew at each time, never interpolated.
        truth = local.exact_field(points, t, prior, priors=problem["priors"], target=problem["target"])["velocity"]
        if not np.allclose(analytic[prior]["velocity"], truth, rtol=1e-12, atol=1e-12):
            raise FloatingPointError(f"affine 계수와 exact velocity 불일치: {prior}, t={t}")
        x0, x1 = tails[prior]
        padded = np.concatenate((points, (1 - t) * x0 + t * x1))
        inputs = learned.features(padded, t, "cpu")
        for objective in OBJECTIVES:
            seed_errors = []
            for seed in learned.SEEDS:
                model = models[f"{prior}_{objective}_{seed}"]
                prediction = torch.cat([model(batch) for batch in inputs.split(4096)])[:len(points)]
                residual = prediction.numpy().astype(np.float64) - truth
                seed_errors.append(np.square(residual).sum(axis=1))
            # Mean of three squared errors, not the squared error of a mean prediction.
            error = significant7(np.mean(seed_errors, axis=0)).astype("<f4")
            if not np.isfinite(error).all() or (error < 0).any():
                raise FloatingPointError(f"유효하지 않은 오차: {prior}, {objective}, t={t}")
            errors.append(error)
    return coefficients, analytic, np.stack(errors)


def validate_original_time(data_dir, old_index, time_value, analytic, errors, points, coefficients, local_index, learned_index, problem=None):
    problem = problem or {"priors": local.PRIORS, "target": local.TARGET}
    original_field = json.loads((data_dir / "local_variance" / local_index["frames"][old_index]).read_text())
    original_error = json.loads(gzip.decompress((data_dir / "learned_errors" / learned_index["frames"][old_index]).read_bytes()))
    record = {"time": float(time_value), "original_index": old_index, "fields": {}}
    for prior_i, prior in enumerate(PRIORS):
        exact = local.exact_field(points, time_value, prior, priors=problem["priors"], target=problem["target"])
        reconstructed = reconstruct(points, coefficients[prior])
        for name in reconstructed:
            if not np.allclose(reconstructed[name], exact[name], rtol=1e-11, atol=1e-11):
                raise FloatingPointError(f"계수 복원 불일치: {prior}.{name}, t={time_value}")
        density, variance = (significant7(analytic[prior][name]) for name in ("density", "variance"))
        old_density = np.asarray(original_field[prior]["density"])
        old_variance = np.asarray(original_field[prior]["variance"])
        # Same seven-digit exported fields are expected at original anchor times.
        if not np.array_equal(density, old_density) or not np.array_equal(variance, old_variance):
            raise FloatingPointError(f"원본 7자리 density/variance와 불일치: {prior}, t={time_value}")
        for objective_i, objective in enumerate(OBJECTIVES):
            current = errors[2 * prior_i + objective_i].astype(np.float64)
            old = np.asarray(original_error["errors"][prior][objective])
            difference = np.abs(current - old)
            # Different PyTorch/BLAS versions can change final float32 ulps.
            if not np.allclose(current, old, rtol=5e-4, atol=5e-5):
                raise FloatingPointError(f"저장 모델의 재평가 차이가 허용 범위를 넘었다: {prior}.{objective}, t={time_value}")
            previous_masks = spatial_masks(old_density, old_variance, old)
            current_masks = spatial_masks(density, variance, current)
            changed = {name: int(np.count_nonzero(mask != current_masks[name]))
                       for name, mask in previous_masks.items()}
            if any(changed.values()):
                raise FloatingPointError(f"원본 시각의 spatial masks가 달라졌다: {prior}.{objective}, t={time_value}, {changed}")
            record["fields"][f"{prior}.{objective}"] = {
                "max_absolute_error_difference": float(difference.max()),
                "max_relative_error_difference": float(np.max(difference / np.maximum(np.abs(old), 1e-30))),
                "mean_absolute_error_difference": float(difference.mean()),
                "counts": {name: int(mask.sum()) for name, mask in current_masks.items()},
                "changed_mask_cells": changed,
            }
    return record


def temporal_encode(values):
    """차분은 Float32 값이 아니라 Uint32 비트에 적용한다. 정확히 가역적이다."""
    words = np.asarray(values, dtype="<f4").view("<u4")
    encoded = np.empty_like(words)
    encoded[0] = words[0]
    if len(words) > 1:
        # NumPy Uint32 arithmetic wraps modulo 2**32.
        first_difference = words[1:] - words[:-1]
        residual = first_difference.copy()
        residual[1:] = first_difference[1:] - first_difference[:-1]
        # Zigzag of the signed Int32 interpretation, expressed in Uint32.
        sign_mask = np.uint32(0) - (residual >> np.uint32(31))
        encoded[1:] = (residual << np.uint32(1)) ^ sign_mask
    return encoded.astype("<u4", copy=False).tobytes(order="C")


def decode_chunk(compressed, shape):
    """Browser와 같은 unshuffle → zigzag → 시간 차분 복원. Float32 bytes 반환."""
    shuffled = np.frombuffer(gzip.decompress(compressed), dtype=np.uint8)
    raw_words = shuffled.reshape(4, -1).T.copy().tobytes()
    words = np.frombuffer(raw_words, dtype="<u4").reshape(shape)
    restored = np.empty_like(words)
    restored[0] = words[0]
    for frame in range(1, len(words)):
        z = words[frame]
        residual = (z >> np.uint32(1)) ^ (np.uint32(0) - (z & np.uint32(1)))
        prediction = restored[frame - 1] if frame == 1 else (
            np.uint32(2) * restored[frame - 1] - restored[frame - 2])
        restored[frame] = prediction + residual
    return restored.astype("<u4", copy=False).tobytes(order="C")


def write_chunk(output, start, frames, sequence):
    values = np.stack(frames).astype("<f4", copy=False)
    raw = values.tobytes(order="C")
    temporal = temporal_encode(values)
    shuffled = np.frombuffer(temporal, dtype=np.uint8).reshape(-1, 4).T.copy().tobytes()
    compressed = gzip.compress(shuffled, compresslevel=6, mtime=0)
    digest = hashlib.sha256(compressed).hexdigest()
    path = f"chunks/{sequence:03d}-{digest[:12]}.bin.gz"
    (output / path).write_bytes(compressed)
    # Verify the exact browser decode operation, including byte order.
    restored = decode_chunk(compressed, values.shape)
    if restored != raw:
        raise AssertionError("temporal/byte-shuffle round trip failed")
    return {"start": start, "count": len(frames), "path": path, "byte_length": len(raw),
            "compressed_byte_length": len(compressed), "sha256": digest}


def write_bounded_chunks(output, start, frames, sequence, max_bytes):
    chunk = write_chunk(output, start, frames, sequence)
    if chunk["compressed_byte_length"] <= max_bytes:
        return [chunk]
    (output / chunk["path"]).unlink()
    if len(frames) == 1:
        raise ValueError("한 시점의 오차 데이터가 --max-chunk-bytes보다 크다.")
    middle = len(frames) // 2
    left = write_bounded_chunks(output, start, frames[:middle], sequence, max_bytes)
    right = write_bounded_chunks(output, start + middle, frames[middle:], sequence + len(left), max_bytes)
    return left + right


README = """# Dense playback data

Generated by `python experiments/04_export_playback.py`. The default
`--time-steps 400` means 400 intervals and **401 evaluated times** from 0 to 1.
The original 21-time research exports, trained weights, held-out statistics and
training history remain in their original directories without modification.

No model is retrained. All 12 saved networks are evaluated at every exported
time on the same 65 × 65 spatial grid. Each error is the mean, across the three
training seeds, of squared Euclidean error against the exact velocity. Neither
predictions nor error maps are interpolated between times. CPU/BLAS versions can
produce small Float32 rounding differences from the original export; the
validation report records these and verifies every original-time support,
high-variance, high-error and intersection mask is unchanged.

## Bootstrap: `index.json.gz`

One gzip-compressed UTF-8 JSON document uses `format: 1` and contains `axis`,
`times`, `pair_order`, `coefficients`, `density_max`, `variance_max`, `initial_selection`,
`errors` and `provenance`. `density_max` is the maximum sampled marginal
density across every exported time, prior and grid point; `variance_max` gives
the corresponding maximum conditional velocity variance. `target_id` identifies
the target setup used for the complete experiment. The web scene rounds
this upward for its fixed density height range. `initial_selection.time_index`
is the time closest to 0.6; spatial indices keep the original selected point.

`coefficients[timeIndex][prior][pairIndex]` contains 13 Float64 JSON numbers:

```
[meanX, meanY, invXX, invXY, invYY, logNorm,
 Axx, Axy, Ayx, Ayy, offsetX, offsetY, within]
```

For each independently coupled source/target Gaussian pair,
`mean=(1-t)μ0+tμ1`, `S=(1-t)^2Σ0+t^2Σ1`, `C=tΣ1-(1-t)Σ0`,
`A=C S^-1`, and `offset=μ1-μ0-A mean`. `A` need not be symmetric.
The pair conditional velocity is `A x + offset`; `within` is
`tr(Σ0+Σ1-C S^-1 Cᵀ)`. `logNorm` includes both component weights and
the 2D Gaussian normalizer. Log-sum-exp of the pair densities gives the
marginal density and posterior pair weights. Total velocity variance equals
posterior mean within-pair variance plus variance of the pair mean velocities.
These are exact analytic coefficients, not time-interpolation coefficients.

Browser density and total-variance arrays are rounded to seven significant
decimal digits, matching the original export and its quantile-boundary ties.
Other conditional fields are computed in Float64. Original 21-time density
and variance arrays must agree exactly after this rounding.

## Error chunks

`errors.fields` orders the fields as `gaussian.cfm`, `gaussian.oracle`,
`gmm.cfm`, `gmm.oracle`. The payload is `float32-le` in
`frame-field-y-x` order. All four fields of a frame precede the next frame;
each field is row-major, with grid index `iy*axis.length+ix`.
Values are rounded to seven significant decimal digits before Float32 packing.
The default chunk contains five consecutive frames, keeping each compressed
request small while allowing adjacent frames to share temporal compression.
`--max-chunk-bytes` (default 205,000) splits any oversized chunk again without
changing the Float32 payload; chunk counts may therefore vary.

`encoding: "temporal-delta2-zigzag-byte-shuffle-gzip"` is lossless. Within each
chunk, interpret Float32 **bit patterns** as Uint32, keeping field/point order:

1. Frame 0 keeps the original Uint32 words.
2. Frame 1 stores `U1-U0`; later frames store `Ut-2*U(t-1)+U(t-2)`.
3. All differences use arithmetic modulo 2^32. Interpret each residual as a
   signed Int32 and zigzag-encode it; frame 0 is not zigzag-encoded.
4. Split the resulting little-endian bytes into four contiguous byte planes
   (byte 0 for every word, then byte 1, byte 2, byte 3), then gzip.

Decode by gunzipping, interleaving the byte planes, reversing zigzag and
reconstructing temporal differences in order. The stride between frames is
`errors.fields.length * axis.length**2` Uint32 words. Only after reconstruction
view the buffer as Float32. This restores every original Float32 bit; there is
no numeric quantization, model reevaluation or time interpolation in the codec.
The final one-frame chunk requires no temporal transform. Gzip uses `mtime=0`.

Each chunk descriptor has `start`, `count`, `path`, `byte_length`,
`compressed_byte_length` and `sha256`. Paths are relative to this directory.
`byte_length` is the uncompressed/shuffled byte length. The SHA-256 is of the
**compressed file bytes** and its first 12 hex characters appear in the filename,
so chunk URLs may be cached immutably. Fetch the bootstrap with revalidation.

`validation.json` records the original-time comparison and bit-exact packing
checks. Provenance includes
the exact checkpoint/sample/setup hashes, generator hash and runtime versions.
The exporter checks these inputs again before replacing this output directory.
Only `data/playback/` is replaced after a successful, validated export.
"""


def run(args):
    started = time.perf_counter()
    data_dir = Path(args.data_dir or (DATA_DIR if args.target in (None, "bimodal") else DATA_DIR / "targets" / args.target)).resolve()
    output = (args.output_dir or data_dir / "playback").resolve()
    protected = [data_dir / name for name in ("prior_comparison", "local_variance", "learned_errors")]
    if output == data_dir or any(output == p or output in p.parents or p in output.parents for p in protected):
        raise ValueError("01~03의 기존 연구 데이터 안에는 출력할 수 없다.")
    if output.exists() and not any((output / name).is_file() for name in ("index.json.gz", "index.transport.json")):
        raise ValueError("기존 출력 폴더에 playback index가 없으므로 덮어쓰지 않는다.")
    torch.set_num_threads(args.threads)
    paths = [data_dir / "prior_comparison/setup.json", data_dir / "prior_comparison/samples.npz",
             data_dir / "local_variance/index.json", data_dir / "learned_errors/index.json"]
    if (data_dir / "learned_errors/models.pt").exists():
        paths.append(data_dir / "learned_errors/models.pt")
    paths.extend(sorted((data_dir / "learned_errors/checkpoint").glob("*")))
    # Include every original frame to ensure the export is strictly read-only there.
    paths.extend(sorted((data_dir / "local_variance/frames").glob("*.json")))
    paths.extend(sorted((data_dir / "learned_errors/frames").glob("*.json.gz")))
    input_hashes = {str(path.relative_to(data_dir)): sha256(path) for path in paths}
    local_index, learned_index, axis, points, models, tails, problem = load_inputs(data_dir, args.target)
    times = np.linspace(0, 1, args.time_steps + 1)
    baseline_by_dense = {}
    for original_i, t in enumerate(local_index["times"]):
        i = int(np.argmin(np.abs(times - t)))
        if abs(times[i] - t) < 1e-12:
            times[i] = t  # Preserve original floating-point anchor times exactly.
            baseline_by_dense[i] = original_i
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".playback-export-", dir=output.parent) as temp:
        stage = Path(temp) / "playback"
        (stage / "chunks").mkdir(parents=True)
        coefficient_frames, chunks, pending, validation = [], [], [], []
        payload_hash = hashlib.sha256()
        density_max, variance_max = 0., 0.
        prior_ranges = {prior: {"density_max": 0., "variance_max": 0., "hdr95_variance_max": 0.,
                                "grid_probability_mass_range": [float("inf"), 0.]}
                        for prior in PRIORS}
        grid_cell_area = float((axis[1] - axis[0])**2)
        for i, t in enumerate(times):
            coefficients, analytic, errors = evaluate_time(float(t), points, models, tails, problem)
            payload_hash.update(errors.astype("<f4", copy=False).tobytes())
            coefficient_frames.append({prior: coefficients[prior].tolist() for prior in PRIORS})
            density_max = max(density_max, *(float(analytic[p]["density"].max()) for p in PRIORS))
            variance_max = max(variance_max, *(float(analytic[p]["variance"].max()) for p in PRIORS))
            for prior in PRIORS:
                field, ranges = analytic[prior], prior_ranges[prior]
                density = significant7(field["density"])
                ordered = np.sort(density)[::-1]
                cutoff = ordered[min(len(ordered) - 1, int(np.searchsorted(np.cumsum(ordered), .95 * ordered.sum())))]
                support = density >= cutoff
                ranges["density_max"] = max(ranges["density_max"], float(field["density"].max()))
                ranges["variance_max"] = max(ranges["variance_max"], float(field["variance"].max()))
                ranges["hdr95_variance_max"] = max(ranges["hdr95_variance_max"], float(field["variance"][support].max()))
                mass = float(field["density"].sum() * grid_cell_area)
                ranges["grid_probability_mass_range"][0] = min(ranges["grid_probability_mass_range"][0], mass)
                ranges["grid_probability_mass_range"][1] = max(ranges["grid_probability_mass_range"][1], mass)
            if i in baseline_by_dense:
                record = validate_original_time(data_dir, baseline_by_dense[i], t, analytic, errors,
                                                points, coefficients, local_index, learned_index, problem)
                record["dense_index"] = i
                validation.append(record)
            pending.append(errors)
            if len(pending) == args.chunk_size or i == len(times) - 1:
                chunks.extend(write_bounded_chunks(stage, i + 1 - len(pending), pending, len(chunks), args.max_chunk_bytes))
                pending.clear()
                if (i + 1) % 20 == 0 or i == len(times) - 1:
                    print(f"Playback · {i+1}/{len(times)} times · {time.perf_counter()-started:.1f}s", flush=True)
        # Nonmultiples of 20 still receive a full original-21-time validation.
        checked = {row["original_index"] for row in validation}
        for old_i, t in enumerate(local_index["times"]):
            if old_i not in checked:
                coefficients, analytic, errors = evaluate_time(t, points, models, tails, problem)
                record = validate_original_time(data_dir, old_i, t, analytic, errors, points,
                                                coefficients, local_index, learned_index, problem)
                record["dense_index"] = None
                validation.append(record)
        validation.sort(key=lambda row: row["original_index"])
        for path in paths:
            if sha256(path) != input_hashes[str(path.relative_to(data_dir))]:
                raise RuntimeError(f"원본 연구 데이터가 생성 중 변경되었다: {path}")
        if sum(chunk["count"] for chunk in chunks) != len(times):
            raise AssertionError("chunk coverage mismatch")
        report = {
            "original_times_checked": len(validation), "all_original_masks_unchanged": True,
            "analytic_rounding": "density and variance match original 7 significant digits exactly",
            "coefficient_reference_tolerance": {"rtol": 1e-11, "atol": 1e-11},
            "checkpoint_reevaluation_tolerance": {"rtol": 5e-4, "atol": 5e-5},
            "chunk_roundtrip": "all Float32 bit patterns preserved by temporal-delta2/zigzag/byte-shuffle/gzip",
            "float32_payload_sha256": payload_hash.hexdigest(),
            "density_max": density_max, "variance_max": variance_max, "times": validation,
            "prior_ranges": prior_ranges,
        }
        (stage / "validation.json").write_bytes(json_bytes(report) + b"\n")
        selection = local_index["opposition_examples"]["opposed"]
        manifest = {
            "format": 1, "target_id": problem["target_id"], "axis": axis.tolist(), "times": times.tolist(),
            "pair_order": {p: local.pair_order(p, problem["priors"], problem["target"]) for p in PRIORS},
            "coefficient_fields": COEFFICIENT_FIELDS, "coefficients": coefficient_frames,
            "density_max": density_max,
            "variance_max": variance_max,
            "hdr95_variance_max": max(ranges["hdr95_variance_max"] for ranges in prior_ranges.values()),
            "prior_ranges": prior_ranges,
            "initial_selection": {"time_index": int(np.argmin(np.abs(times - .6))),
                                  "ix": selection["ix"], "iy": selection["iy"]},
            "errors": {"fields": FIELDS, "dtype": "float32-le", "encoding": ERROR_ENCODING,
                       "layout": "frame-field-y-x", "chunks": chunks},
            "provenance": {
                "producer": "experiments/04_export_playback.py", "generator_sha256": sha256(Path(__file__)),
                "generated_utc": datetime.now(timezone.utc).isoformat(),
                "time_steps": args.time_steps, "time_count": len(times), "chunk_size": args.chunk_size,
                "max_chunk_bytes": args.max_chunk_bytes,
                "model_sha256": problem["model_sha256"], "input_sha256": input_hashes,
                "seeds": list(learned.SEEDS), "torch_version": torch.__version__, "numpy_version": np.__version__,
                "device": "cpu", "threads": args.threads, "retrained": False, "interpolated_errors": False,
                "error_encoding": ERROR_ENCODING, "packing_preserves_float32_bits": True,
                "float32_payload_sha256": payload_hash.hexdigest(), "target_id": problem["target_id"],
                "error_definition": "mean over seeds of squared Euclidean error against exact velocity",
                "validation": "validation.json", "all_original_masks_unchanged": True,
            },
        }
        (stage / "index.json.gz").write_bytes(gzip.compress(json_bytes(manifest), compresslevel=9, mtime=0))
        (stage / "README.md").write_text(README, encoding="utf-8")
        if problem["target_id"] != "bimodal":
            bootstrap.write_transport(stage)
        backup = Path(temp) / "previous"
        if output.exists():
            output.rename(backup)
        try:
            stage.rename(output)
        except BaseException:
            if backup.exists():
                backup.rename(output)
            raise
        if backup.exists():
            shutil.rmtree(backup)
    total_bytes = sum(p.stat().st_size for p in output.rglob("*") if p.is_file())
    print(f"Playback complete · {len(times)} times · {len(chunks)} chunks · {total_bytes:,} bytes · "
          f"{time.perf_counter()-started:.1f}s\n{output / 'index.json.gz'}", flush=True)


if __name__ == "__main__":
    run(args)
