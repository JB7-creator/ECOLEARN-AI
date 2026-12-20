"""Pure NumPy/SciPy helpers for leak-free splits, calibration, and evaluation metrics.

Keeping these helpers free of heavy imports lets unit tests, CI, and training scripts
share the exact same mathematics without duplicating logic or risking drift.
"""

from __future__ import annotations

import hashlib
import random
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
from scipy.optimize import minimize_scalar


def sha256_file(path: Path) -> str:
    """Compute SHA-256 digest of a file for exact cross-split deduplication."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def softmax_np(logits: np.ndarray, temperature: float = 1.0) -> np.ndarray:
    """Numerically stable temperature-scaled softmax over the last axis."""
    if temperature <= 0:
        raise ValueError("temperature must be strictly positive.")
    scaled = np.asarray(logits, dtype=np.float64) / float(temperature)
    shifted = scaled - np.max(scaled, axis=-1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=-1, keepdims=True)


def nll_loss_np(logits: np.ndarray, targets: np.ndarray, temperature: float = 1.0) -> float:
    """Mean negative log-likelihood for logits (N, C) and integer targets (N,)."""
    probs = softmax_np(logits, temperature=temperature)
    idx = np.arange(len(targets))
    p_true = np.clip(probs[idx, targets], 1e-12, 1.0)
    return float(-np.mean(np.log(p_true)))


def fit_temperature_scaler(
    val_logits: np.ndarray,
    val_targets: np.ndarray,
    *,
    min_temp: float = 0.1,
    max_temp: float = 10.0,
) -> float:
    """Fit post-hoc temperature scaling scalar T > 0 on the validation set via NLL."""
    logits = np.asarray(val_logits, dtype=np.float64)
    targets = np.asarray(val_targets, dtype=np.int64)
    if logits.ndim != 2 or len(logits) == 0:
        raise ValueError("val_logits must be a non-empty 2D array (N, C).")
    if len(targets) != len(logits):
        raise ValueError("val_targets length must match val_logits rows.")

    res = minimize_scalar(
        lambda t: nll_loss_np(logits, targets, temperature=t),
        bounds=(min_temp, max_temp),
        method="bounded",
    )
    return round(float(res.x), 4)


def expected_calibration_error(
    probs: np.ndarray,
    targets: np.ndarray,
    *,
    n_bins: int = 15,
) -> float:
    """Compute top-1 Expected Calibration Error (ECE)."""
    p = np.asarray(probs, dtype=np.float64)
    y = np.asarray(targets, dtype=np.int64)
    confidences = np.max(p, axis=1)
    predictions = np.argmax(p, axis=1)
    accuracies = (predictions == y).astype(np.float64)

    bin_edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(y))
    for i in range(n_bins):
        lo, hi = bin_edges[i], bin_edges[i + 1]
        if i == 0:
            mask = (confidences >= lo) & (confidences <= hi)
        else:
            mask = (confidences > lo) & (confidences <= hi)
        count = int(np.sum(mask))
        if count > 0:
            ece += (count / n) * abs(float(np.mean(accuracies[mask])) - float(np.mean(confidences[mask])))
    return round(ece, 6)


def compute_classification_metrics(
    probs: np.ndarray,
    targets: np.ndarray,
    labels: list[str],
    *,
    confidence_threshold: float = 0.65,
    margin_threshold: float = 0.15,
) -> dict[str, Any]:
    """Compute honest held-out metrics: per-class P/R/F1, confusion matrix, ECE & review stats."""
    p = np.asarray(probs, dtype=np.float64)
    y = np.asarray(targets, dtype=np.int64)
    num_classes = len(labels)
    preds = np.argmax(p, axis=1)

    cm = np.zeros((num_classes, num_classes), dtype=np.int64)
    for t, pr in zip(y, preds):
        cm[int(t), int(pr)] += 1

    per_class: dict[str, dict[str, float | int]] = {}
    precisions: list[float] = []
    recalls: list[float] = []
    f1s: list[float] = []
    supports: list[int] = []

    for c, name in enumerate(labels):
        tp = int(cm[c, c])
        fp = int(np.sum(cm[:, c]) - tp)
        fn = int(np.sum(cm[c, :]) - tp)
        support = int(np.sum(cm[c, :]))
        precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2.0 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
        per_class[name] = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "support": support,
        }
        precisions.append(precision)
        recalls.append(recall)
        f1s.append(f1)
        supports.append(support)

    total = int(len(y))
    total_f = float(max(total, 1))
    accuracy = float(np.mean(preds == y)) if total > 0 else 0.0

    # Top-2 margin & review flag statistics
    sorted_p = np.sort(p, axis=1)
    top1 = sorted_p[:, -1]
    top2 = sorted_p[:, -2] if num_classes >= 2 else np.zeros(total)
    margins = top1 - top2
    flagged = (top1 < confidence_threshold) | (margins < margin_threshold)
    auto_mask = ~flagged

    auto_count = int(np.sum(auto_mask))
    auto_accuracy = float(np.mean(preds[auto_mask] == y[auto_mask])) if auto_count > 0 else None

    return {
        "num_samples": total,
        "accuracy": round(accuracy, 4),
        "macro_precision": round(float(np.mean(precisions)), 4),
        "macro_recall": round(float(np.mean(recalls)), 4),
        "macro_f1": round(float(np.mean(f1s)), 4),
        "weighted_f1": round(sum(f * s for f, s in zip(f1s, supports)) / total_f, 4),
        "ece": expected_calibration_error(p, y),
        "review_thresholds": {
            "confidence_review_threshold": confidence_threshold,
            "margin_review_threshold": margin_threshold,
        },
        "review_flag_rate": round(float(np.mean(flagged)) if total > 0 else 0.0, 4),
        "auto_accepted_count": auto_count,
        "auto_accepted_accuracy": round(auto_accuracy, 4) if auto_accuracy is not None else None,
        "per_class": per_class,
        "confusion_matrix": {
            "labels": labels,
            "matrix": cm.tolist(),
        },
    }


def stratified_dedup_split(
    records: list[tuple[Path, str]],
    *,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[dict[str, list[tuple[Path, str]]], int]:
    """Deduplicate by SHA-256 content hash, then perform deterministic stratified split.

    Returns (splits_dict, duplicates_removed).
    """
    if not (0.0 < train_ratio < 1.0 and 0.0 < val_ratio < 1.0 and (train_ratio + val_ratio) < 1.0):
        raise ValueError("train_ratio and val_ratio must be positive and sum to less than 1.")

    seen_hashes: set[str] = set()
    by_class: dict[str, list[tuple[Path, str]]] = defaultdict(list)
    duplicates_removed = 0

    for path, label in sorted(records, key=lambda pair: str(pair[0])):
        digest = sha256_file(path)
        if digest in seen_hashes:
            duplicates_removed += 1
            continue
        seen_hashes.add(digest)
        by_class[label].append((path, label))

    rng = random.Random(seed)
    splits: dict[str, list[tuple[Path, str]]] = {"train": [], "val": [], "test": []}

    for label in sorted(by_class.keys()):
        items = list(by_class[label])
        rng.shuffle(items)
        n = len(items)
        n_train = max(1, int(round(n * train_ratio))) if n >= 3 else max(1, n)
        n_val = max(1, int(round(n * val_ratio))) if n >= 3 else 0
        if n_train + n_val >= n and n >= 3:
            n_val = max(1, n - n_train - 1)
            if n_train + n_val >= n:
                n_train = max(1, n - n_val - 1)
        splits["train"].extend(items[:n_train])
        splits["val"].extend(items[n_train : n_train + n_val])
        splits["test"].extend(items[n_train + n_val :])

    return splits, duplicates_removed


def resolve_taco_category(
    category_name: str,
    supercategory_name: str,
    taco_map: dict[str, Any],
) -> str:
    """Resolve a TACO COCO annotation into an EcoLearn AI category_key."""
    overrides = taco_map.get("fine_category_overrides", {})
    if category_name in overrides:
        return str(overrides[category_name])
    super_map = taco_map.get("supercategory_to_ecolearn", {})
    if supercategory_name in super_map:
        return str(super_map[supercategory_name])
    return "general_waste"
