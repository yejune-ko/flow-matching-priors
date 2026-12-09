# Numerical exporter provenance

`04_export_playback_98cfe361f8c2.py` is the exact source used for the numerical exports of
`asymmetric3` and `asymmetric4`. Its original location was
`experiments/04_export_playback.py`. This archive preserves that source for audit;
use the current supported exporter for normal regeneration.

SHA-256 of the archived source:

`98cfe361f8c2750baeff5e1b2488b2e976ef7300d24cbb4ddbca017da6c90766`

Both frozen full bootstraps record this same value as
`provenance.generator_sha256`. The archive was reconstructed by reversing only
three later transport changes, and its entire SHA-256 was verified against both
records before saving:

1. Importing the lossless `bootstrap_io` transport helper.
2. Accepting `index.transport.json` as an existing-output marker.
3. Writing the lossless transport descriptor/fragments after a new-target export.

Those later changes do not alter model inference, analytic coefficients,
rounding, quantiles, error packing or the original full gzip bytes. The numerical
exports finished before they were added. No training or numerical export was
repeated to resolve this provenance record.
