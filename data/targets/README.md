# Three target distributions

The active catalog, [index.json](index.json), selects the fully retrained datasets
under `data/retrained/`: **2-mode GMM**, **3-mode GMM**, and **4-mode GMM**.
Each target is compared with the same Gaussian and horizontal GMM priors, giving
six target/prior cases. All 36 networks were trained again in the
[horizontal-prior workflow run](https://github.com/yejune-ko/flow-matching-priors/actions/runs/48241968157).

The adjacent `asymmetric3/` and `asymmetric4/` directories and the original
root-level `data/` experiment are archived results from the previous prior design.
The active catalog does not use them. Their reproduction requires the
[previous code revision](https://github.com/yejune-ko/flow-matching-priors/tree/885ff3ba2234f39dc4b1b124ee492c6b015e8678).

## Distributions and controlled quantities

The Gaussian prior is N(0,I). The GMM prior has component weights .5/.5, means
(-.9,0) and (.9,0), and component covariance diag(.19,1). Both priors therefore
have mean zero and total covariance I.

Every target has mean zero and total covariance trace 4.5. The mixtures have
unequal weights, irregular positions, and heterogeneous rotated covariance
ellipses. Subtracting the weighted mean and scaling all coordinates by one scalar
preserves relative geometry, anisotropy, and rotation. No whitening is applied.
The targets do not share a complete covariance matrix; the comparison changes
several target properties rather than isolating component count alone.

The following parameters are specified **before** weighted centering and common
rescaling. Angles rotate the major covariance axis counterclockwise in degrees.

| Target | Weights | Component means | Covariance eigenvalues | Angles |
| --- | --- | --- | --- | --- |
| 2-mode GMM | `.65, .35` | `(-1.15,-.55), (1.35,.95)` | `(.65,.22), (.32,.11)` | `25, -40` |
| 3-mode GMM | `.55, .30, .15` | `(-1.3,-.3), (1.25,.8), (.2,-1.9)` | `(.70,.18), (.28,.08), (.15,.05)` | `25, -35, 65` |
| 4-mode GMM | `.45, .25, .20, .10` | `(-1.15,.45), (.85,1.2), (1.45,-.9), (-.15,-1.65)` | `(.42,.055), (.62,.20), (.22,.065), (.33,.11)` | `-20, 65, -45, 10` |

Exact transformed distributions are stored in the active setup files:
[2-mode](../retrained/bimodal/prior_comparison/setup.json),
[3-mode](../retrained/asymmetric3/prior_comparison/setup.json),
[4-mode](../retrained/asymmetric4/prior_comparison/setup.json).
Component-pair arrays are source-major, then target-major: 2/3/4 pairs for the
Gaussian prior and 4/6/8 for the GMM prior.

## Samples and training

Each experiment generates 50,000 independent endpoint pairs per prior using
separate NumPy streams:

| Quantity | SeedSequence |
| --- | --- |
| Target endpoints | `[2026, 1]` |
| Sampled times | `[2026, 2]` |
| Gaussian source endpoints | `[2026, 3]` |
| GMM source endpoints | `[2026, 4]` |

Thus each prior's source arrays and sampled times agree across the three new
targets, and each target's endpoints agree between priors. All samples were
regenerated for this release; this does not imply byte identity with the previous
experiment. Each `setup.json` records the streams and `design: horizontal-prior-v2`.

The last 10,000 pairs are held out. For each seed 2026, 2027, and 2028, a
32,768-pair training subset is selected from the first 40,000 pairs. CFM and
Oracle share initial weights, subset, and minibatch order for a given prior and
seed. All models use the 3→128→128→128→2 SiLU MLP, Adam with learning rate .001,
batch size 512, and 32 epochs. Each target has 12 independently optimized
networks covering two priors, two objectives, and three seeds.

The exact field is calculated from that experiment's own `setup.json`.
Distribution arguments are passed explicitly; modules do not mutate a shared
global target while processing a different target.

## Research and browser data

Research evaluation uses a 65×65 spatial grid at 21 time points. The playback
exporter evaluates the newly saved networks at 401 time points, dt=.0025, and
calculates analytic conditioning coefficients at every time. It does not
interpolate old predictions or error maps. Errors are the mean of three
seed-specific squared Euclidean errors against exact velocity, rather than the
squared error of an averaged prediction.

Each `playback/validation.json` records agreement with that target's new 21-time
research export: seven-significant-digit density/variance equality, unchanged
spatial masks, and the complete decoded Float32 error payload's SHA-256.
The bootstrap's `provenance.retrained: false` describes only the export step;
training already completed before this step began.

01 uses a 3D density surface. 02 and 03 use flat maps within each time's finite-grid
HDR95 support. 02 shares a linear 0–12 variance color scale across all targets and
priors. The maximum variance within HDR95 is approximately 10.141, 11.795, and
9.763 for 2-, 3-, and 4-mode GMM respectively. Full-grid maxima can be larger and
remain present in the dataset; `variance_max` is not an HDR95 maximum.

Inside HDR95, locations receive equal weight for the variance/error percentiles
and overlap statistic. Density defines the analysis region and is not an
additional statistical weight. The overlap statistic is the fraction of
high-variance points that also have high error. The website's summary uses
21-time held-out averages for mean variance/error and 19 interior-time spatial
overlap averages. [Current summary](../retrained/summary.json)

Git retains `prior_comparison/setup.json`, `learned_errors/index.json`,
`learned_errors/checkpoint/`, and the complete published `playback/` transport.
The full local `playback/index.json.gz` is represented by `index.transport.json`
and content-addressed `bootstrap/*.part` fragments for **all three targets**.
Concatenation restores the exact gzip stream. The worker verifies each part and
the combined compressed/uncompressed hashes before reading the original payload.
The browser does not download checkpoints.

All three exports use chunks of up to four time points with a compressed-byte
ceiling of 205,000. Oversized chunks are split without altering Float32 values.
The temporal-delta codec restores every Float32 bit. Large duplicate research
frames, endpoint archives, and plain model checkpoints are not committed in the
new dataset and can be regenerated.

## Restore outputs without retraining

Run from the repository root. Substitute `asymmetric3` or `asymmetric4` for
`bimodal` to select another target. The recorded CPU environment is Python 3.11,
NumPy 2.2.6, SciPy 1.15.3, and PyTorch 2.7.1; provenance records the export runtime.

```sh
python -m experiments.01_compare_priors --target bimodal
python -m experiments.02_inspect_local_variance --target bimodal
python -m experiments.03_compare_learned_errors --target bimodal --device cpu --evaluate-only
python -m experiments.04_export_playback --target bimodal --time-steps 400 --chunk-size 4
```

Default output is `data/retrained/<target>/`. The first command regenerates the
samples from their recorded streams. The third restores saved weights and
recreates research error maps and held-out summaries without optimization,
retaining recorded training history. Different numerical libraries or hardware
can produce small floating-point differences; playback validation records these.

Checkpoint archives are deterministic gzip streams divided into parts of at most
180,000 bytes. `learned_errors/checkpoint/index.json` records each part's length
and SHA-256, the compressed-stream hash, and the restored `models.pt` hash.
Loaders prefer an existing plain checkpoint; otherwise they verify and reassemble
the archive in memory, using `torch.load(..., weights_only=True)`. To repack a
locally generated checkpoint:

```sh
python -m experiments.checkpoint_io data/retrained/bimodal/learned_errors
```

To repeat all training and assemble the web catalog/table, follow
[RETRAIN.md](../../RETRAIN.md). Omitting `--evaluate-only` from the third command
also retrains that target's 12 networks.
