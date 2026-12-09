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


def summarize():
    import hashlib
    import numpy as np
    from html import escape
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

    def pair(values, digits, percent=False, delta=False):
        a,b = values
        def fmt(v):
            if v is None: return "—"
            return f"{100*v:.{digits}f}%" if percent else f"{v:.{digits}f}"
        text = f'<span class="result-pair"><span>{fmt(a)}</span><span class="result-arrow" aria-hidden="true">→</span><strong>{fmt(b)}</strong></span>'
        if delta and a and b is not None:
            change = 100 * (b/a-1)
            text += f'<small class="result-delta">{change:+.1f}%</small>'
        return text
    body = "\n".join(f'<tr><th scope="row">{r["label"]}</th><td>{pair(r["variance"],3,delta=True)}</td><td>{pair(r["cfm_error"],4,delta=True)}</td><td>{pair(r["cfm_overlap"],1,True)}</td><td>{pair(r["oracle_overlap"],1,True)}</td></tr>' for r in rows)
    vdown = sum(r["variance"][1] < r["variance"][0] for r in rows)
    eup = sum(r["cfm_error"][1] > r["cfm_error"][0] for r in rows)
    mismatch = sum(r["variance"][1] < r["variance"][0] and r["cfm_error"][1] > r["cfm_error"][0] for r in rows)
    values = [x for r in rows for x in r["cfm_overlap"] if x is not None]
    oracle = [x for r in rows for x in r["oracle_overlap"] if x is not None]
    title = "분산과 학습 오차는 같은 방향으로 움직이지 않을 수 있다." if mismatch else "두 prior의 평균 분산과 예측 오차 비교"
    lead = f"세 target 중 {vdown}개에서 GMM prior의 평균 분산이 더 낮았고, {eup}개에서 CFM 오차가 더 컸다."
    overlap = f"CFM의 시간 평균 겹침 비율은 여섯 조합에서 {100*min(values):.1f}~{100*max(values):.1f}%였다. 독립 기준은 약 20%다."
    oracle_text = f"정확한 평균 속도를 정답으로 학습한 Oracle의 겹침은 {100*min(oracle):.1f}~{100*max(oracle):.1f}%였다. 분산과 오차의 관계는 학습 방식에 따라 함께 살펴봐야 한다."
    html = (ROOT / "index.html").read_text()
    def replace_between(source, start, end, value):
        i = source.index(start)+len(start); j = source.index(end,i)
        return source[:i]+value+source[j:]
    html = replace_between(html, '<div class="result-lead"><strong>', '</strong><p>', escape(title))
    html = replace_between(html, '</strong><p>', '</p></div>', escape(lead))
    html = replace_between(html, '<tbody>', '</tbody>', "\n"+body+"\n")
    html = replace_between(html, '<div class="result-insights">', '</div>\n      <p class="result-footnote">', f'\n<div><h3>분산과 오차의 겹침</h3><p>{escape(overlap)}</p></div><div><h3>Oracle 비교</h3><p>{escape(oracle_text)}</p></div>\n      ')
    (ROOT / "index.html").write_text(html.replace("compact-analysis-1","horizontal-modes-3").replace("horizontal-retrained-2","horizontal-modes-3"))
    main = ROOT / "web/main.js"
    main.write_text(main.read_text().replace('index.json?v=compact-analysis-1','index.json?v=horizontal-modes-3').replace('index.json?v=horizontal-retrained-2','index.json?v=horizontal-modes-3'))
    print(json.dumps(rows, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--target", choices=IDS)
    group.add_argument("--summarize", action="store_true")
    args = parser.parse_args()
    if args.target: train(args.target)
    else: summarize()
