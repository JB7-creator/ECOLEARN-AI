"""CPU-safe MobileNetV3-Small waste classification inference service.

Design guarantees:
- Loaded ONCE in FastAPI lifespan using weights=None (zero hidden runtime downloads).
- Preprocessing matches ml/waste/preprocess_config.json (EXIF transpose, resize, crop, normalize).
- Temperature-scaled probabilities + top-2 margin check flag uncertain items for human review.
- Returns explicit Unavailable status (HTTP 503 at API boundary) when checkpoint is absent.
"""

from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any

try:  # numpy powers the torch inference helpers below; lean serverless builds
    # (e.g. Vercel) intentionally exclude it — predict() is unreachable there
    # because the checkpoint is absent, so load() reports "unavailable".
    import numpy as np
except ImportError:  # pragma: no cover
    np = None  # type: ignore[assignment]
from PIL import Image, ImageOps

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class WastePrediction:
    category_key: str
    confidence: float
    top2_margin: float
    needs_human_review: bool
    model_version: str
    probabilities: dict[str, float]


class WasteModelUnavailableError(RuntimeError):
    """Raised when the trained MobileNetV3 artifact or runtime dependency is missing."""


def preprocess_image_bytes(raw: bytes, cfg: dict[str, Any]) -> np.ndarray:
    """Deterministic PIL + NumPy preprocessing matching torchvision eval transforms."""
    resize_size = int(cfg.get("resize_size", 256))
    input_h, input_w = cfg.get("input_size", [224, 224])
    mean = np.asarray(cfg.get("normalize_mean", [0.485, 0.456, 0.406]), dtype=np.float32)
    std = np.asarray(cfg.get("normalize_std", [0.229, 0.224, 0.225]), dtype=np.float32)

    with Image.open(io.BytesIO(raw)) as img:
        if cfg.get("exif_transpose", True):
            img = ImageOps.exif_transpose(img)
        img = img.convert(cfg.get("color_mode", "RGB"))

        if cfg.get("center_crop", True):
            # Resize shortest edge to resize_size (preserving aspect ratio), then center crop
            w, h = img.size
            if w <= h:
                new_w = resize_size
                new_h = max(int(round(h * resize_size / max(w, 1))), input_h)
            else:
                new_h = resize_size
                new_w = max(int(round(w * resize_size / max(h, 1))), input_w)
            img = img.resize((new_w, new_h), Image.Resampling.BILINEAR)
            left = (new_w - input_w) // 2
            top = (new_h - input_h) // 2
            img = img.crop((left, top, left + input_w, top + input_h))
        else:
            img = img.resize((input_w, input_h), Image.Resampling.BILINEAR)

        arr = np.asarray(img, dtype=np.float32) / 255.0

    arr = (arr - mean) / std
    chw = np.transpose(arr, (2, 0, 1))
    return np.expand_dims(chw, axis=0)


def postprocess_logits(
    logits: np.ndarray,
    labels: list[str],
    *,
    temperature: float = 1.0,
    confidence_threshold: float = 0.65,
    margin_threshold: float = 0.15,
    model_version: str = "unknown",
) -> WastePrediction:
    """Apply temperature-scaled softmax and top-2 margin uncertainty check."""
    if temperature <= 0:
        raise ValueError("temperature must be positive.")
    vec = np.asarray(logits, dtype=np.float64).reshape(-1)
    if len(vec) != len(labels):
        raise ValueError(f"Logits length ({len(vec)}) does not match labels ({len(labels)}).")

    scaled = vec / float(temperature)
    shifted = scaled - np.max(scaled)
    exp = np.exp(shifted)
    probs = exp / np.sum(exp)

    order = np.argsort(probs)[::-1]
    top1_idx = int(order[0])
    top1_prob = float(probs[top1_idx])
    top2_prob = float(probs[int(order[1])]) if len(order) >= 2 else 0.0
    margin = top1_prob - top2_prob
    needs_review = (top1_prob < confidence_threshold) or (margin < margin_threshold)

    return WastePrediction(
        category_key=labels[top1_idx],
        confidence=round(top1_prob, 4),
        top2_margin=round(margin, 4),
        needs_human_review=needs_review,
        model_version=model_version,
        probabilities={lbl: round(float(probs[i]), 4) for i, lbl in enumerate(labels)},
    )


class WasteCVService:
    """Manages optional MobileNetV3-Small checkpoint lifecycle for FastAPI."""

    def __init__(self, settings: Settings) -> None:
        self.model_path = Path(settings.waste_model_path)
        self.labels_path = Path(settings.waste_labels_path)
        self.preprocess_path = Path(settings.waste_preprocess_path)
        self.default_conf_threshold = settings.waste_confidence_review_threshold
        self.default_margin_threshold = settings.waste_review_margin_threshold

        self._model: Any = None
        self._torch: Any = None
        self.labels: list[str] = []
        self.preprocess_cfg: dict[str, Any] = {}
        self.model_version: str = "unavailable"
        self.load_error: str | None = None

    @property
    def is_ready(self) -> bool:
        return self._model is not None and bool(self.labels)

    @property
    def status(self) -> str:
        return "ready" if self.is_ready else "unavailable"

    def load(self) -> bool:
        """Attempt to load checkpoint, labels, and preprocess config once at startup."""
        if not self.model_path.is_file():
            self.load_error = f"Checkpoint missing: {self.model_path}"
            return False
        if not self.labels_path.is_file() or not self.preprocess_path.is_file():
            self.load_error = "labels.json or preprocess_config.json missing."
            return False

        try:
            import torch
            import torch.nn as nn
            from torchvision import models

            self.labels = list(json.loads(self.labels_path.read_text(encoding="utf-8"))["labels"])
            self.preprocess_cfg = json.loads(self.preprocess_path.read_text(encoding="utf-8"))

            checkpoint = torch.load(self.model_path, map_location="cpu", weights_only=True)
            ckpt_labels = checkpoint.get("labels")
            if ckpt_labels and list(ckpt_labels) != self.labels:
                raise ValueError("Checkpoint labels do not match labels.json.")

            # weights=None guarantees ZERO hidden internet downloads at runtime!
            model = models.mobilenet_v3_small(weights=None)
            model.classifier[3] = nn.Linear(model.classifier[3].in_features, len(self.labels))
            model.load_state_dict(checkpoint["state_dict"])
            model.eval()

            self._torch = torch
            self._model = model
            self.model_version = str(
                checkpoint.get("model_version")
                or self.preprocess_cfg.get("model_version")
                or "mobilenetv3_small"
            )
            self.load_error = None
            logger.info("Loaded waste CV model '%s' (%d classes).", self.model_version, len(self.labels))
            return True
        except Exception as exc:
            self._model = None
            self.load_error = f"{type(exc).__name__}: {exc}"
            logger.warning("Waste CV model unavailable: %s", self.load_error)
            return False

    def predict(self, clean_image_bytes: bytes) -> WastePrediction:
        """Run calibrated CPU inference on sanitized JPEG/PNG/WEBP image bytes."""
        if not self.is_ready:
            raise WasteModelUnavailableError(
                self.load_error
                or f"Waste classification model artifact is not loaded ({self.model_path})."
            )

        batch = preprocess_image_bytes(clean_image_bytes, self.preprocess_cfg)
        tensor = self._torch.from_numpy(batch)
        with self._torch.inference_mode():
            logits = self._model(tensor).detach().cpu().numpy()[0]

        temperature = float(self.preprocess_cfg.get("temperature", 1.0))
        conf_thr = float(
            self.preprocess_cfg.get("confidence_review_threshold", self.default_conf_threshold)
        )
        margin_thr = float(
            self.preprocess_cfg.get("margin_review_threshold", self.default_margin_threshold)
        )
        return postprocess_logits(
            logits,
            self.labels,
            temperature=temperature,
            confidence_threshold=conf_thr,
            margin_threshold=margin_thr,
            model_version=self.model_version,
        )
