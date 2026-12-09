# How Do Priors Shape Flow Matching?

[Open the website](https://yejune-ko.github.io/flow-matching-priors/)

Source and runtime data for the interactive website. The site compares a Gaussian prior and a moment-matched two-mode GMM across three target distributions. It opens with the 3-mode target.

## Run locally

From the repository root:

```sh
python -m http.server 8000
```

Open <http://127.0.0.1:8000/> in a modern browser. No build step or Python packages are required. The browser reads the supplied data; it does not train models.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure and final results tables |
| `web/` | Styles, interactive renderers, and data-loading worker |
| `data/targets/index.json` | Target catalog and shared display scales |
| `data/retrained/<target>/prior_comparison/setup.json` | Distribution parameters |
| `data/retrained/<target>/playback/` | Analytic coefficients and compressed error frames |

Keep the bootstrap parts and data chunks together with their manifests. They are loaded on demand for the selected target.

## Deployment

GitHub Pages serves the repository root on `main`. `.nojekyll` enables direct static-file serving.

The project report is provided separately. The original experiment code, training artifacts, and scientific notes remain available in the [research snapshot](https://github.com/yejune-ko/flow-matching-priors/tree/1004d4a70ad1da1e0c2a7360aa106bab0f4e6d0c).
