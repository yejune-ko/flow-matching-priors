"""Rebuild each target and assemble the website only after all 36 models are trained.

python -m experiments.retrain_all --target bimodal
python -m experiments.retrain_all --target asymmetric3
python -m experiments.retrain_all --target asymmetric4
python -m experiments.retrain_all --summarize
"""
import argparse
import gzip
import json
import math
import os
import statistics
import subprocess
import sys
from pathlib import Path
from html import escape
from importlib import import_module

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/retrained"
IDS = ("bimodal", "asymmetric3", "asymmetric4")
LABELS = ("2-mode GMM", "3-mode GMM", "4-mode GMM")
PRIORS = ("gaussian", "gmm")
setup = import_module("experiments.01_compare_priors")


def train(target):
    base = DATA / target
    base.mkdir(parents=True, exist_ok=True)
    for step, extra in (
        ("01_compare_priors", []),
        ("02_inspect_local_variance", []),
        ("03_compare_learned_errors", ["--device", "cpu"]),
        ("04_export_playback", ["--time-steps", "400", "--chunk-size", "4", "--threads", "4"]),
    ):
        subprocess.run([sys.executable, "-m", "experiments." + step, "--target", target,
                        "--data-dir", str(base), *extra], cwd=ROOT, check=True)


def read(path):
    return json.loads(path.read_text())


def render_results(rows):
    """Present the two findings directly without mixing changes and overlap rates."""
    def percent(value):
        return "—" if value is None else f"{100 * value:.1f}%"

    def target_name(label):
        name, separator, kind = label.rpartition(" ")
        if separator and kind == "GMM":
            return f'<span>{escape(name)}</span><span class="result-target-kind">GMM</span>'
        return escape(label)

    mismatch = sum(row["variance"][1] < row["variance"][0] and
                   row["cfm_error"][1] > row["cfm_error"][0] for row in rows)
    if mismatch == len(rows):
        average_headline = '<span>평균 분산은 낮아졌지만,</span><span>CFM 오차는 커졌다</span>'
    else:
        average_headline = '<span>Prior를 바꾸면</span><span>분산과 오차는 어떻게 달라질까</span>'

    oracle_rates = [value for row in rows for value in row["oracle_overlap"]]
    if all(value is not None and value > 0.2 for value in oracle_rates):
        overlap_headline = '<span>Oracle에서도 높은 분산 영역에</span><span>상대적으로 큰 오차가 남았다</span>'
    else:
        overlap_headline = '<span>Oracle에서도</span><span>분산과 오차의 공간 겹침을 비교한다</span>'

    output = [
        '      <div class="result-analyses">',
        '        <article class="result-analysis result-analysis-average" aria-labelledby="result-analysis-average">',
        '          <div class="result-analysis-head">',
        f'            <h3 id="result-analysis-average">{average_headline}</h3>',
        '            <p>Gaussian → GMM prior · 변화율</p>',
        '          </div>',
        '          <table class="result-change-table" aria-label="Gaussian에서 GMM prior로 바꿀 때 평균 분산과 CFM 오차의 변화율">',
        '            <colgroup><col class="result-change-target"><col><col></colgroup>',
        '            <thead><tr><th scope="col">Target</th><th scope="col">평균 분산</th><th scope="col">CFM 오차</th></tr></thead>',
        '            <tbody>',
    ]
    for row in rows:
        cells = []
        for metric, digits in (("variance", 3), ("cfm_error", 4)):
            old, new = row[metric]
            change = None if old is None or new is None or old == 0 else 100 * (new / old - 1)
            direction = "decrease" if change is not None and change < 0 else "increase" if change is not None and change > 0 else "unchanged"
            value = "—" if change is None else f"{change:+.1f}%".replace("-", "−")
            absolute = "—" if old is None or new is None else f"Gaussian {old:.{digits}f} → GMM {new:.{digits}f}"
            description = f"{absolute}, 변화율 {value}"
            cells.append(f'<td class="result-{direction}"><span class="result-change" title="{escape(absolute)}" aria-label="{escape(description)}">{value}</span></td>')
        output.append(f'              <tr><th scope="row">{target_name(row["label"])}</th>{"".join(cells)}</tr>')
    output += [
        '            </tbody>',
        '          </table>',
        '        </article>',
        '        <article class="result-analysis result-analysis-overlap" aria-labelledby="result-analysis-overlap">',
        '          <div class="result-analysis-head">',
        f'            <h3 id="result-analysis-overlap">{overlap_headline}</h3>',
        '            <p>정확한 평균 속도로 학습 · 독립 기준 약 20%</p>',
        '          </div>',
        '          <table class="result-overlap-table" aria-label="Target과 prior별 CFM 및 Oracle의 시간 평균 공간 겹침 비율">',
        '            <colgroup><col class="result-overlap-target"><col class="result-overlap-prior"><col><col></colgroup>',
        '            <thead><tr><th scope="col" colspan="2">Target / Prior</th><th scope="col">CFM</th><th scope="col" class="result-oracle">Oracle</th></tr></thead>',
    ]
    for row in rows:
        output.append('            <tbody>')
        for prior_index, prior in enumerate(PRIORS):
            name = "Gaussian" if prior == "gaussian" else "GMM"
            group = f'<th scope="rowgroup" rowspan="2" class="result-overlap-group">{target_name(row["label"])}</th>' if prior_index == 0 else ""
            output.append(f'              <tr>{group}<th scope="row" class="result-prior-name">{name}</th><td class="result-cfm">{percent(row["cfm_overlap"][prior_index])}</td><td class="result-oracle">{percent(row["oracle_overlap"][prior_index])}</td></tr>')
        output.append('            </tbody>')
    output += [
        '          </table>',
        '        </article>',
        '      </div>',
        '      <p class="result-note">겹침: 분산 상위 20% 영역 중 오차도 상위 20%인 비율. <a href="https://github.com/yejune-ko/flow-matching-priors#실험-설계" target="_blank" rel="noopener noreferrer">계산 기준</a></p>',
    ]
    return "\n".join(output)


def summarize():
    import hashlib
    import numpy as np
    catalog = {"format": 1, "default": "asymmetric3", "scales": {"density_max": 0.0}, "targets": []}
    rows = []
    hdr_max = 0.0
    for target, label in zip(IDS, LABELS):
        base = DATA / target
        config = read(base / "prior_comparison/setup.json")
        assert config["design"] == "horizontal-prior-v2" and config["target_id"] == target
        assert config["priors"] == setup.PRIORS and config["target"] == setup.TARGETS[target]
        for p in PRIORS:
            dist = config["priors"][p]
            w, m, c = (np.asarray(dist[k]) for k in ("weights", "means", "covariances"))
            assert np.allclose(w @ m, 0) and np.allclose(np.sum(w[:, None, None] * (c + m[:, :, None]*m[:, None, :]), axis=0), np.eye(2))
        heldout = read(base / "learned_errors/index.json")
        assert heldout["epochs"] == 32 and heldout["train_size"] == 32768 and len(heldout["seeds"]) == 3
        validation = read(base / "playback/validation.json")
        assert validation["original_times_checked"] == 21 and validation["all_original_masks_unchanged"]
        transport = read(base / "playback/index.transport.json")
        compressed = b"".join((base / "playback" / p["path"]).read_bytes() for p in transport["parts"])
        assert hashlib.sha256(compressed).hexdigest() == transport["compressed_sha256"]
        manifest = json.loads(gzip.decompress(compressed))
        assert manifest["target_id"] == target and len(manifest["times"]) == 401
        hdr_max = max(hdr_max, manifest["hdr95_variance_max"])
        for c in manifest["errors"]["chunks"]:
            path = base / "playback" / c["path"]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == c["sha256"]
        catalog["scales"]["density_max"] = max(catalog["scales"]["density_max"], manifest["density_max"])
        prefix = "../retrained/" + target
        initial = next(c for c in manifest["errors"]["chunks"] if c["start"] <= 240 < c["start"]+c["count"])
        catalog["targets"].append(dict(id=target, label=label, components=len(config["target"]["weights"]),
            setup=prefix+"/prior_comparison/setup.json", playback=prefix+"/playback/index.transport.json",
            variance_limit=max(12, math.ceil(manifest["variance_max"])), variance_color_scale="linear",
            time_count=401, bootstrap_bytes=transport["compressed_byte_length"],
            initial_error_bytes=initial["compressed_byte_length"]))
        row = {"label": label, "variance": [], "cfm_error": [], "cfm_overlap": [], "oracle_overlap": []}
        for prior in PRIORS:
            row["variance"].append(statistics.mean(heldout["heldout_mean_variance"][prior]))
            row["cfm_error"].append(statistics.mean(r["mean_error"] for r in heldout["metrics"][prior]["cfm"]))
            for objective in ("cfm", "oracle"):
                ratios = []
                for t in validation["times"]:
                    if not 0 < t["time"] < 1: continue
                    c = t["fields"][prior+"."+objective]["counts"]
                    if c["high_variance"] and c["high_error"]: ratios.append(c["overlap"]/c["high_variance"])
                row[objective+"_overlap"].append(statistics.mean(ratios) if ratios else None)
        rows.append(row)
    assert hdr_max < 12, f"HDR95 variance exceeds common color scale: {hdr_max}"
    catalog["scales"]["variance_hdr95_max"] = hdr_max
    (ROOT / "data/targets/index.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+"\n")
    (DATA / "summary.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2)+"\n")

    html_path = ROOT / "index.html"
    html = html_path.read_text()
    start_marker = "<!-- results:start -->"
    end_marker = "<!-- results:end -->"
    assert html.count(start_marker) == html.count(end_marker) == 1
    before, content = html.split(start_marker, 1)
    _, after = content.split(end_marker, 1)
    html_path.write_text(before + start_marker + "\n" + render_results(rows) + "\n      " + end_marker + after)
    print(json.dumps(rows, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--target", choices=IDS)
    group.add_argument("--summarize", action="store_true")
    args = parser.parse_args()
    if args.target: train(args.target)
    else: summarize()
