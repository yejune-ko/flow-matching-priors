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
    """Keep average-level and spatial-overlap analyses in separate static tables."""
    def fmt(value, digits, percent):
        if value is None:
            return "—"
        return f"{100 * value:.{digits}f}%" if percent else f"{value:.{digits}f}"

    mismatch = sum(row["variance"][1] < row["variance"][0] and
                   row["cfm_error"][1] > row["cfm_error"][0] for row in rows)
    if mismatch == len(rows):
        average_takeaway = "세 Target 모두 GMM prior의 평균 분산은 더 낮고, CFM 오차는 더 컸다."
    elif mismatch:
        average_takeaway = f"{len(rows)}개 Target 중 {mismatch}개에서 GMM prior의 평균 분산은 더 낮고, CFM 오차는 더 컸다."
    else:
        average_takeaway = "같은 Target에서 두 prior의 평균 분산과 CFM 오차를 비교한다."
    overlaps = [value for row in rows for metric in ("cfm_overlap", "oracle_overlap")
                for value in row[metric] if value is not None]
    overlap_takeaway = (f"CFM·Oracle의 시간 평균 겹침은 {100 * min(overlaps):.1f}–{100 * max(overlaps):.1f}%였다."
                        if overlaps else "CFM과 Oracle에서 높은 분산과 큰 오차가 겹치는 비율을 비교한다.")
    analyses = (
        ("average", "평균 분산과 학습 오차", average_takeaway,
         (("variance", "평균 분산", 3, False),
          ("cfm_error", "CFM<span class=\"result-metric-unit\">제곱 오차</span>", 4, False))),
        ("overlap", "분산과 오차의 공간 겹침", overlap_takeaway,
         (("cfm_overlap", "CFM", 1, True),
          ("oracle_overlap", "Oracle", 1, True))),
    )
    output = ['      <div class="result-analyses">']
    for key, title, takeaway, metrics in analyses:
        heading_id = f"result-analysis-{key}"
        output += [
            f'        <article class="result-analysis" aria-labelledby="{heading_id}">',
            '          <div class="result-analysis-head">',
            f'            <h3 id="{heading_id}">{escape(title)}</h3>',
            f'            <p>{escape(takeaway)}</p>',
            '          </div>',
            f'          <table class="result-metrics" aria-label="{escape(title)}: Target별 prior 비교">',
            '            <colgroup><col class="result-prior-col"><col><col></colgroup>',
            '            <thead><tr><th scope="col">Prior</th>' + ''.join(
                f'<th scope="col">{label}</th>' for _, label, _, _ in metrics) + '</tr></thead>',
        ]
        for row in rows:
            output += [
                '            <tbody>',
                f'              <tr class="result-target"><th scope="rowgroup" colspan="3">{escape(row["label"])}</th></tr>',
            ]
            for prior_index, prior in enumerate(PRIORS):
                name = "Gaussian" if prior == "gaussian" else "GMM"
                values = ''.join(f'<td>{fmt(row[metric][prior_index], digits, percent)}</td>'
                                 for metric, _, digits, percent in metrics)
                output.append(f'              <tr class="result-prior-{prior}"><th scope="row">{name}</th>{values}</tr>')
            output.append('            </tbody>')
        output += ['          </table>', '        </article>']
    output += [
        '      </div>',
        '      <div class="result-notes">',
        '        <p>겹침: 분산 상위 20% 영역 중 오차 상위 20%와 겹치는 비율.</p>',
        '        <p>분산·오차는 held-out 21시점, 겹침은 양 끝을 뺀 19시점 평균. 세 Target · 모델별 3 seeds. <a href="https://github.com/yejune-ko/flow-matching-priors#실험-설계" target="_blank" rel="noopener noreferrer">계산 기준</a></p>',
        '      </div>',
    ]
    return "\n".join(output)


def summarize():
    import hashlib
    import numpy as np
    catalog = {"format": 1, "default": IDS[0], "scales": {"density_max": 0.0}, "targets": []}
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
