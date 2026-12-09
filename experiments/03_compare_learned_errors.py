"""두 prior에서 CFM과 oracle baseline의 velocity 예측 오차를 비교한다.

01과 02를 실행한 후 python experiments/03_compare_learned_errors.py를 실행한다.
입력은 data/prior_comparison/과 data/local_variance/이다. 학습 가중치, epoch별
held-out 오차, 21개 시점의 error map과 held-out 통계를 data/learned_errors/에 저장한다.
필요한 패키지는 NumPy, SciPy, PyTorch이다.
"""

import argparse
import copy
import gzip
import io
from importlib import import_module
from functools import partial
import json
from pathlib import Path
import shutil
from uuid import uuid4


DATA_DIR = Path(__file__).resolve().parents[1] / "data"
SEEDS = (2026, 2027, 2028)
OBJECTIVES = ("cfm", "oracle")
TRAIN_SIZE, HOLDOUT_SIZE = 32_768, 10_000
EPOCHS, BATCH_SIZE, LEARNING_RATE = 32, 512, 1e-3


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=None,
                        help="01·02의 출력을 읽고 03의 결과를 저장할 data 폴더")
    parser.add_argument("--device", choices=["auto", "cpu", "cuda"], default="auto",
                        help="auto는 CUDA를 사용할 수 있으면 GPU, 그 외에는 CPU를 사용한다.")
    parser.add_argument("--target", choices=["bimodal", "asymmetric3", "asymmetric4"], default=None)
    parser.add_argument("--evaluate-only", action="store_true", help="저장된 checkpoint로 21시점 연구 자료만 복원한다. 재학습하지 않는다.")
    return parser.parse_args()


# CLI 도움말은 학습 라이브러리를 불러오기 전에 표시한다.
if __name__ == "__main__":
    args = parse_args()

import numpy as np
import torch
from scipy.stats import rankdata
from torch import nn

module_prefix = f"{__package__}." if __package__ else ""
setup = import_module(module_prefix + "01_compare_priors")
exact_field = import_module(module_prefix + "02_inspect_local_variance").exact_field
checkpoints = import_module(module_prefix + "checkpoint_io")


def features(points, t, device):
    time_column = np.broadcast_to(t, (len(points),))
    return torch.as_tensor(np.column_stack((points, time_column)), device=device, dtype=torch.float32)


def load_pairs(samples, prior, device, field_fn=exact_field):
    # 마지막 10,000쌍은 모든 모델의 held-out 평가에만 사용한다.
    x0, x1 = (samples[f"{prior}_{key}"].astype(np.float64) for key in ("x0", "x1"))
    t = samples[f"{prior}_t"].reshape(-1).astype(np.float64)
    split = len(x0) - HOLDOUT_SIZE
    if x0.shape != x1.shape or x0.shape != (len(t), 2) or split < TRAIN_SIZE:
        raise ValueError(f"{prior}의 표본 크기가 학습·평가 분할과 맞지 않는다.")

    u = x1 - x0
    xt = x0 + t[:, None] * u
    exact_velocity = field_fn(xt, t, prior)["velocity"]
    train = {
        "inputs": features(xt[:split], t[:split], device),
        "cfm": torch.as_tensor(u[:split], device=device, dtype=torch.float32),
        "oracle": torch.as_tensor(exact_velocity[:split], device=device, dtype=torch.float32),
    }
    # Epoch별 평가는 표본마다 01에서 추출한 t를 고정하고 같은 exact velocity를 사용한다.
    validation = features(xt[split:], t[split:], device), exact_velocity[split:]
    return train, validation, (x0[split:], x1[split:])


def make_mlp():
    return nn.Sequential(
        nn.Linear(3, 128), nn.SiLU(),
        nn.Linear(128, 128), nn.SiLU(),
        nn.Linear(128, 128), nn.SiLU(),
        nn.Linear(128, 2),
    )


def record_heldout_error(models, validation, history):
    inputs, truth = validation
    for name, model in models.items():
        model.eval()
        history[name].append(float(squared_errors(model, inputs, truth).mean()))
        model.train()


def train_pair(data, validation, prior, seed, device):
    # CFM과 oracle이 같은 표본, 초기 가중치, minibatch 순서를 사용한다.
    rng = np.random.default_rng(seed)
    subset = rng.choice(len(data["inputs"]), TRAIN_SIZE, replace=False)
    torch.manual_seed(seed)
    initial = make_mlp()
    models = {name: copy.deepcopy(initial).to(device) for name in OBJECTIVES}
    optimizers = {name: torch.optim.Adam(model.parameters(), lr=LEARNING_RATE)
                  for name, model in models.items()}
    history = {name: [] for name in OBJECTIVES}
    record_heldout_error(models, validation, history)
    for epoch in range(1, EPOCHS + 1):
        order = torch.as_tensor(rng.permutation(subset), device=device)
        for ids in order.split(BATCH_SIZE):
            x = data["inputs"][ids]
            for name, model in models.items():
                optimizer = optimizers[name]
                optimizer.zero_grad(set_to_none=True)
                loss = (model(x) - data[name][ids]).square().sum(dim=1).mean()
                loss.backward()
                optimizer.step()
        record_heldout_error(models, validation, history)
        if epoch % 8 == 0 or epoch == EPOCHS:
            print(f"{prior} · seed {seed} · {epoch}/{EPOCHS} epochs", flush=True)
    return {name: model.eval() for name, model in models.items()}, history


@torch.inference_mode()
def squared_errors(model, inputs, truth):
    prediction = torch.cat([model(batch) for batch in inputs.split(4096)])
    residual = prediction.cpu().numpy().astype(np.float64) - truth
    return np.square(residual).sum(axis=1)


def heldout_summary(variance, errors, time):
    # errors의 축은 (seed, 표본)이다. 각 seed의 순위 통계를 구한 뒤 평균한다.
    seed_means = errors.mean(axis=1)
    row = {
        "mean_error": float(seed_means.mean()), "sd_error": float(seed_means.std(ddof=1)),
        "spearman": None, "top20_overlap": None, "quintile_error": [None] * 5,
    }
    tolerance = 1e-12 * max(1.0, np.abs(variance).max())
    if time in (0.0, 1.0) or np.ptp(variance) <= tolerance:
        return row

    cuts = np.quantile(variance, [0.2, 0.4, 0.6, 0.8])
    groups = np.searchsorted(cuts, variance, side="left")
    for group in range(5):
        mask = groups == group
        if mask.any():
            row["quintile_error"][group] = float(errors[:, mask].mean())

    high_variance = variance > cuts[-1]
    ranks = rankdata(variance, method="average")
    correlations, overlaps = [], []
    for error in errors:
        if np.ptp(error) > 0:
            correlations.append(np.corrcoef(ranks, rankdata(error, method="average"))[0, 1])
            high_error = error > np.quantile(error, 0.8)
            if high_variance.any() and high_error.any():
                overlaps.append(high_error[high_variance].mean())
    row["spearman"] = float(np.mean(correlations)) if correlations else None
    row["top20_overlap"] = float(np.mean(overlaps)) if overlaps else None
    return row


def write_results(output, trained, history, heldout, axis, times, device, field_fn=exact_field, target_id="bimodal", write_weights=True):
    (output / "frames").mkdir(parents=True)
    states = {}
    for prior, runs in trained.items():
        for seed, pair in runs.items():
            for name, model in pair.items():
                states[f"{prior}_{name}_{seed}"] = {k: v.detach().cpu() for k, v in model.state_dict().items()}
    if write_weights:
        torch.save(states, output / "models.pt")
        if target_id != "bimodal":
            checkpoints.pack_checkpoint(output)

    # 격자에서는 seed 평균 error를, 같은 시간의 held-out 표본에서는 분포 통계를 구한다.
    xx, yy = np.meshgrid(axis, axis, indexing="xy")
    grid_points = np.column_stack((xx.ravel(), yy.ravel()))
    n_grid = len(grid_points)
    metrics = {prior: {name: [] for name in OBJECTIVES} for prior in trained}
    heldout_mean_variance = {prior: [] for prior in trained}
    frame_paths, supported_errors = [], []
    for ti, time in enumerate(times):
        frame = {"time": float(time), "errors": {}}
        for prior, (x0, x1) in heldout.items():
            xt = (1 - time) * x0 + time * x1
            positions = np.concatenate((grid_points, xt))
            field = field_fn(positions, time, prior)
            inputs = features(positions, time, device)
            density = field["density"][:n_grid]
            supported = density >= 0.01 * density.max()
            heldout_variance = field["variance"][n_grid:]
            heldout_mean_variance[prior].append(float(heldout_variance.mean()))
            frame["errors"][prior] = {}
            for name in OBJECTIVES:
                errors = np.stack([squared_errors(trained[prior][seed][name], inputs, field["velocity"])
                                   for seed in SEEDS])
                if not np.isfinite(errors).all():
                    raise FloatingPointError(f"{prior}, {name}, t={time}에서 오차가 유한하지 않다.")
                grid_mean = errors[:, :n_grid].mean(axis=0)
                frame["errors"][prior][name] = [float(f"{v:.7g}") for v in grid_mean]
                supported_errors.append(grid_mean[supported])
                metrics[prior][name].append(heldout_summary(heldout_variance, errors[:, n_grid:], time))

        # 02와 같은 행 우선 순서를 사용한다. 격자점 번호는 iy * len(axis) + ix이다.
        frame_path = f"frames/{ti:02d}.json.gz"
        payload = json.dumps(frame, separators=(",", ":"), allow_nan=False).encode("utf-8")
        (output / frame_path).write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
        frame_paths.append(frame_path)

    index = {
        "producer": "experiments/03_compare_learned_errors.py",
        "inputs": ["prior_comparison/setup.json", "prior_comparison/samples.npz", "local_variance/index.json"],
        "axis": axis.tolist(), "times": times.tolist(), "seeds": list(SEEDS),
        "frames": frame_paths, "metrics": metrics, "models": "models.pt",
        "heldout_mean_variance": heldout_mean_variance,
        "training_history": {
            "epochs": list(range(EPOCHS + 1)),
            "metric": "mean squared Euclidean error against exact velocity",
            "evaluation_times": "fixed sample times from 01",
            "mean_error": history,
        },
        "holdout_size": HOLDOUT_SIZE, "train_size": TRAIN_SIZE, "epochs": EPOCHS,
        "batch_size": BATCH_SIZE, "learning_rate": LEARNING_RATE,
        "color_max": float(np.quantile(np.concatenate(supported_errors), 0.99)),
    }
    if target_id != "bimodal":
        index["target_id"] = target_id
    (output / "index.json").write_text(json.dumps(index, allow_nan=False, separators=(",", ":")), encoding="utf-8")


def run(data_dir=None, device_name="auto", target_name=None, evaluate_only=False):
    data_dir = Path(data_dir or (DATA_DIR if target_name in (None, "bimodal") else DATA_DIR / "targets" / target_name))
    prior_dir = data_dir / "prior_comparison"
    grid_path = data_dir / "local_variance" / "index.json"
    for path in (prior_dir / "setup.json", prior_dir / "samples.npz", grid_path):
        if not path.is_file():
            raise FileNotFoundError(f"{path} 파일이 필요하다. 01과 02를 먼저 실행한다.")
    priors, target, target_id = setup.problem_from_setup(data_dir, target_name)
    field_fn = partial(exact_field, priors=priors, target=target)
    grid = json.loads(grid_path.read_text(encoding="utf-8"))
    if grid.get("target_id", "bimodal") != target_id:
        raise ValueError("02의 격자와 01의 target이 일치하지 않는다.")
    axis, times = np.asarray(grid["axis"]), np.asarray(grid["times"])
    if device_name == "auto":
        device_name = "cuda" if torch.cuda.is_available() else "cpu"
    if device_name == "cuda" and not torch.cuda.is_available():
        raise ValueError("사용 가능한 CUDA 장치가 없다. --device cpu를 사용한다.")
    device = torch.device(device_name)
    if device.type == "cpu":
        torch.set_num_threads(min(4, torch.get_num_threads()))
    action = "checkpoint 평가" if evaluate_only else f"모델당 {EPOCHS} epochs 학습"
    print(f"Target {target_id} · 장치 {device} · 모델 {len(priors) * len(OBJECTIVES) * len(SEEDS)}개 · {action}", flush=True)

    trained, history, heldout = {}, {}, {}
    if evaluate_only:
        states = torch.load(io.BytesIO(checkpoints.checkpoint_bytes(data_dir / "learned_errors")), map_location=device, weights_only=True)
        previous_index = json.loads((data_dir / "learned_errors/index.json").read_text())
        history = previous_index["training_history"]["mean_error"]
    with np.load(prior_dir / "samples.npz", allow_pickle=False) as samples:
        for prior in priors:
            data, validation, heldout[prior] = load_pairs(samples, prior, device, field_fn)
            trained[prior] = {}
            if not evaluate_only:
                history[prior] = {}
            for seed in SEEDS:
                if evaluate_only:
                    trained[prior][seed] = {}
                    for objective in OBJECTIVES:
                        model = make_mlp().to(device).eval()
                        model.load_state_dict(states[f"{prior}_{objective}_{seed}"], strict=True)
                        trained[prior][seed][objective] = model
                else:
                    trained[prior][seed], history[prior][seed] = train_pair(data, validation, prior, seed, device)

    # data의 권한을 상속한 폴더에서 평가를 끝낸 뒤 기존 결과를 교체한다.
    destination = data_dir / "learned_errors"
    workspace = data_dir / f".mlp-{uuid4().hex}"
    workspace.mkdir()
    staged, previous = workspace / "new", workspace / "previous"
    try:
        write_results(staged, trained, history, heldout, axis, times, device, field_fn, target_id, not evaluate_only)
        if evaluate_only:
            if (destination / "models.pt").exists():
                shutil.copy2(destination / "models.pt", staged / "models.pt")
            if (destination / "checkpoint").exists():
                shutil.copytree(destination / "checkpoint", staged / "checkpoint")
        if destination.exists():
            destination.rename(previous)
        staged.rename(destination)
    finally:
        if previous.exists() and not destination.exists():
            previous.rename(destination)
        shutil.rmtree(workspace)
    print(f"시점 {len(times)}개 · held-out pair {HOLDOUT_SIZE:,}개/prior · 결과 경로 {destination}")
    return destination


if __name__ == "__main__":
    run(args.data_dir, args.device, args.target, args.evaluate_only)
