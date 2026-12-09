# Horizontal-prior v2

This branch regenerates all 36 networks (3 targets × 2 priors × 2 objectives × 3 seeds).
The previous published experiment remains in main's history. No old prediction
errors may be interpreted as results of the revised distributions.

Gaussian prior: N(0,I). GMM prior: equal weights, component means (-0.9,0) and
(0.9,0), component covariance diag(0.19,1). The overall mixture mean is zero
and covariance I. Component separation remains 1.8, as before.

GMM-2 now uses 65% and 35% weights, raw means (-1.15,-0.55), (1.35,0.95),
raw covariance eigenvalues (0.65,0.22), (0.32,0.11) and angles 25°, -40°.
Weighted centering and a common scale preserve zero mean and total covariance
trace 4.5. GMM-3 and GMM-4 retain their asymmetric parameters.
The 50,000 sampled source points and sampled times are shared across targets
by independent deterministic RNG streams. Each target's endpoints are shared
by both priors. All network, loss, epoch, minibatch, and seed settings stay the same.

Run:
```sh
python -m experiments.retrain_all --target bimodal
python -m experiments.retrain_all --target asymmetric3
python -m experiments.retrain_all --target asymmetric4
python -m experiments.retrain_all --summarize
```

The final command validates the three complete exports, checkpoints, 401 time
points, and analytic HDR95 maxima, then updates the catalog and result table
from the new data. New datasets are under data/retrained/, leaving the old
files unchanged. The result table is not replaced with guessed conclusions.
