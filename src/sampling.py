"""Independent endpoint sampling for 2-D Gaussian mixtures with diagonal components."""

import numpy as np


def mixture_moments(components):
    """Return the mean and full covariance, including spread between components."""
    weights = np.array([c["weight"] for c in components])
    means = np.array([c["mean"] for c in components])
    variances = np.array([c["variance"] for c in components])
    mean = weights @ means
    offsets = means - mean
    covariance = np.diag(weights @ variances) + offsets.T @ (weights[:, None] * offsets)
    return mean, covariance


def _draw_endpoint(rng, components, size):
    ids = rng.choice(len(components), size=size, p=[c["weight"] for c in components])
    means = np.array([c["mean"] for c in components])
    stds = np.sqrt([c["variance"] for c in components])
    return rng.normal(loc=means[ids], scale=stds[ids]), ids


def draw_batch(rng, prior_components, target_components, size):
    """Draw independent X0, X1 and t, then build the inputs and target U."""
    x0, source_id = _draw_endpoint(rng, prior_components, size)
    x1, target_id = _draw_endpoint(rng, target_components, size)
    t = rng.random(size)
    u = x1 - x0
    xt = x0 + t[:, None] * u
    return {
        "x0": x0,
        "x1": x1,
        "t": t,
        "xt": xt,
        "u": u,
        "inputs": np.column_stack((xt, t)),
        "source_id": source_id,
        "target_id": target_id,
    }
