# Horizontal-prior v2

All **36 networks** were trained again: 3 targets × 2 priors × 2 objectives ×
3 seeds. The completed [GitHub Actions run](https://github.com/yejune-ko/flow-matching-priors/actions/runs/48241968157)
ran the three targets in parallel on CPU, exported 401 evaluated times per target,
and assembled the validated dataset. The active files are under `data/retrained/`;
`data/targets/index.json` selects these files for the website.

## Revised distributions

The Gaussian prior is N(0,I). The GMM prior has equal component weights, means
(-0.9,0) and (0.9,0), and component covariance diag(0.19,1). Its overall mean is
zero and covariance is I. Both peaks have the same mean y-coordinate; their
center separation remains 1.8.

**2-mode GMM** uses weights 65% and 35%, raw means (-1.15,-0.55), (1.35,0.95),
raw covariance eigenvalues (0.65,0.22), (0.32,0.11), and angles 25°, -40°.
Weighted centering and one common scale give mean zero and total covariance
trace 4.5. **3-mode GMM** and **4-mode GMM** keep their asymmetric target
parameters. All three targets were resampled and all their models were retrained.

Independent deterministic RNG streams generate the 50,000 endpoint pairs per
prior. Each prior's source samples and sampled times are identical across the
three current targets. Each target's endpoints are shared by both priors.
The revised datasets do not reuse the previous experiment's sample archive.
Model structure, losses, epoch count, minibatches, and training seeds are unchanged.
See the [target protocol](data/targets/README.md) for exact settings.

## Reproduce

The workflow uses Python 3.11, NumPy 2.2.6, SciPy 1.15.3, and PyTorch 2.7.1 CPU.
From the repository root:

```sh
python -m experiments.retrain_all --target bimodal
python -m experiments.retrain_all --target asymmetric3
python -m experiments.retrain_all --target asymmetric4
python -m experiments.retrain_all --summarize
```

Each target command regenerates endpoint samples, analytic fields, all 12 models,
research evaluations, and 401-time playback data. The summary command checks the
new distribution definitions, recorded training settings, original-time validation,
bootstrap and chunk hashes, 401-time export, and common HDR95 variance range. It
then updates the catalog, [summary](data/retrained/summary.json), and website result
table from those files. It does not train models.

The playback exporter's `provenance.retrained: false` means that **the export
step itself** evaluates saved networks without further optimization. It does
not mean this release reused the old networks: training is the preceding step.
Likewise, `all_original_masks_unchanged` compares the 401-time export with the
**newly generated** 21-time research evaluation, not with the previous design.

## Results and archived files

In the new results, GMM prior has lower mean variance and higher CFM error for
all three targets. CFM's time-averaged spatial overlap spans 24.6–33.5% across
six cases. These observations are specific to this experiment; see the
[main results table](README.md#재학습-결과) for values and averaging definitions.

Previous datasets remain at their old paths for audit and are not selected by
the current catalog. Their prediction errors are results of the previous
distributions. Use the [previous code revision](https://github.com/yejune-ko/flow-matching-priors/tree/885ff3ba2234f39dc4b1b124ee492c6b015e8678)
when reproducing them.
