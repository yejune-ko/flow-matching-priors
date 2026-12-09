# Three target distributions

The original bimodal experiment remains at the root of `data/`, with its
existing samples, model weights and exported results unchanged. The `asymmetric3/`
and `asymmetric4/` directories each contain a separate complete experiment with the
same two priors and training protocol. There are six target/prior combinations.

## Distributions and controlled quantities

Both priors retain mean zero and total covariance `I`. Every target has mean
zero and total covariance trace 4.5. The original target has covariance
`[[2.81,1.92],[1.92,1.69]]`, with eigenvalues 4.25 and 0.25. The new mixtures use
unequal component weights, irregular positions and heterogeneous rotated
covariance ellipses. Each weighted mean is subtracted and one common scalar
rescales all means and covariances to trace 4.5. No whitening is applied, so
relative geometry, anisotropy and rotation remain intact. The targets do not
share a complete covariance matrix; these comparisons vary several aspects of
the target rather than isolating component count alone.

The following parameters are specified **before** weighted centering and common
rescaling. Angles rotate the major covariance axis counterclockwise in degrees.

| Target | Weights | Component means | Covariance eigenvalues | Angles |
|---|---|---|---|---|
| Asymmetric 3 | `.55, .30, .15` | `(-1.3,-.3), (1.25,.8), (.2,-1.9)` | `(.70,.18), (.28,.08), (.15,.05)` | `25, -35, 65` |
| Asymmetric 4 | `.45, .25, .20, .10` | `(-1.15,.45), (.85,1.2), (1.45,-.9), (-.15,-1.65)` | `(.42,.055), (.62,.20), (.22,.065), (.33,.11)` | `-20, 65, -45, 10` |

The common linear scales are approximately 1.298458 and 1.321209 respectively;
covariances are multiplied by their squares. The smallest final component
standard deviations are approximately .290 and .310, compared with grid spacing
.125. Full numerical distributions are stored in each `setup.json`. Component-pair
arrays remain source-major, then target-major: 3/4 pairs for the Gaussian prior,
and 6/8 pairs for the GMM prior.

## Samples and training

Each experiment contains 50,000 independent endpoint pairs per prior. Both new
targets reuse the original saved `x0` and `t` arrays byte-for-byte, so changing
the number of target components does not change the source samples or sampled
times. New target endpoints use an independent NumPy random stream initialized
by `SeedSequence([2026, 1])`, and the same target endpoints are used for both
priors. `setup.json` records the original sample archive's SHA-256.

The last 10,000 pairs remain held out. For each seed 2026, 2027 and 2028, a
32,768-pair training subset is selected from the first 40,000 pairs. CFM and
oracle models share the initial weights, subset and minibatch order. All models
use the existing `3→128→128→128→2` SiLU MLP, Adam with learning rate 0.001,
batch size 512 and 32 epochs. Each new target has 12 separately trained models
per target, covering two priors, two objectives and three seeds. 

The exact field is calculated from the target in that experiment's own
`setup.json`. Distribution arguments are passed explicitly; modules do not
change shared global target values at runtime.

## Research data and browser data

The research exporters generate the original 65 × 65 grid at 21 time points.
The playback exporter evaluates all saved networks again at 401 time points,
with `dt=0.0025`. The analytic coefficients are evaluated at each time as well;
the browser does not interpolate old error maps to create the new times.
Errors remain the mean of three seed-specific squared Euclidean errors against
the exact velocity, rather than the squared error of an averaged prediction.

Each `playback/validation.json` records comparisons with the 21-time research
export, exact seven-significant-digit density/variance equality, unchanged
spatial masks and a SHA-256 of the complete decoded Float32 error payload.
The bootstrap's `variance_max` covers the entire grid, both priors and all
exported times. Its `prior_ranges` also records the largest variance inside each
time's HDR95 support and the finite-grid probability mass. Heterogeneous target
covariances can produce much larger variance at rare grid-edge positions than
inside the support. Those full-grid values remain present and are not clipped
out of the dataset.
Each target has its own 95%-mass finite-grid support for the spatial comparison;
the locations inside that support are weighted equally. Density is not an
extra weight in the high-variance/high-error overlap statistic.

For each newly published target, Git retains `prior_comparison/setup.json`,
`learned_errors/index.json`, `learned_errors/checkpoint/`, and the complete
published `playback/` directory. The full local `playback/index.json.gz` is
represented in Git by `index.transport.json` and content-addressed
`bootstrap/*.part` fragments. Concatenating those fragments restores the exact
original gzip bytes; this transport changes neither coefficients nor numerical
precision. The worker verifies each fragment and the combined compressed and
uncompressed SHA-256 values before validating the original format-1 payload.
The exporter creates both the full local gzip and this transport automatically.
The original bimodal case keeps its existing single gzip bootstrap.
Large duplicated research frame files, generated endpoint
archives and the plain model checkpoint remain local and can be regenerated.
The original root experiment retains its existing published files.

## Restoring the research outputs without retraining

Run these commands from the repository root. Replace `asymmetric3` with `asymmetric4`
for the other new target. NumPy, SciPy and PyTorch are required; the exact runtime
versions used to generate browser data are recorded in its provenance.

```sh
python -m experiments.01_compare_priors --target asymmetric3
python -m experiments.02_inspect_local_variance --target asymmetric3
python -m experiments.03_compare_learned_errors --target asymmetric3 --device cpu --evaluate-only
python -m experiments.04_export_playback --target asymmetric3 --chunk-size 4
```

The first command reads the original root sample archive to restore identical
source/time arrays, then regenerates the new target endpoints. The third command
loads the saved weights and recreates the 21-time research error maps and
held-out summaries without optimization or new training. Stored training history
is retained. Small floating-point differences can occur with different numerical
library versions or hardware; the playback validation records its tolerances.

Checkpoints are stored as a single deterministic gzip stream divided into parts
of at most 180,000 bytes. `learned_errors/checkpoint/index.json` records each part's
length and SHA-256, the compressed-stream hash and the restored `models.pt` hash.
The loaders prefer an existing plain `models.pt`; otherwise they verify and
reassemble the archive in memory and call `torch.load(..., weights_only=True)`.
The archive restores the original checkpoint bytes exactly and is never needed
by the browser. To repack a locally generated checkpoint:

```sh
python -m experiments.checkpoint_io data/targets/asymmetric3/learned_errors
```

To repeat training intentionally, run the third command without
`--evaluate-only`. All 32 epochs and all three seeds are then trained again.
Defaults without `--target` continue to refer to the original bimodal experiment;
do not rerun those commands if preserving that experiment's recorded bytes.

Playback chunks normally contain four frames in the new exports. The exporter
also enforces a compressed-byte ceiling of 205,000 and splits any oversized
chunk further, preserving the Float32 payload. See each `playback/README.md` for
the exact analytic coefficient and lossless temporal-codec formats.
