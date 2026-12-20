"""Two-stage MobileNetV3-Small Waste Classifier trainer, calibrator & evaluator.

Outputs (reproducible & honest):
1. ml/waste/mobilenetv3_waste.pt       (gitignored weights + embedded labels/version)
2. ml/waste/labels.json                (committed canonical class order)
3. ml/waste/preprocess_config.json     (committed preprocessing + calibrated temperature T)
4. ml/eval/waste_eval.json             (committed held-out P/R/F1, confusion matrix, ECE, OOD)

Usage (CPU or Colab GPU):
    python ml/waste/train_mobilenet.py --data-dir ml/data/processed/waste --epochs 12
    python ml/waste/train_mobilenet.py --data-dir ml/data/processed/waste --taco-ood-dir ml/data/processed/taco_ood --epochs 15
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image, ImageOps
from torch.utils.data import DataLoader

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.waste.pipeline_utils import (  # noqa: E402
    compute_classification_metrics,
    expected_calibration_error,
    fit_temperature_scaler,
    nll_loss_np,
    softmax_np,
)


def _require_torchvision():
    try:
        from torchvision import datasets, models, transforms
        return datasets, models, transforms
    except ImportError as exc:
        raise RuntimeError(
            "torchvision is required for training. Install CPU-only wheels with:\n"
            "  pip install --index-url https://download.pytorch.org/whl/cpu torchvision"
        ) from exc


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def pil_exif_loader(path: str) -> Image.Image:
    """Match backend inference orientation handling (ImageOps.exif_transpose -> RGB)."""
    with Image.open(path) as img:
        return ImageOps.exif_transpose(img).convert("RGB")


def compute_class_weights(targets: list[int], num_classes: int, device: torch.device) -> torch.Tensor:
    counts = np.bincount(np.asarray(targets), minlength=num_classes).astype(np.float64)
    counts = np.maximum(counts, 1.0)
    weights = counts.sum() / (num_classes * counts)
    return torch.tensor(weights, dtype=torch.float32, device=device)


@torch.inference_mode()
def collect_logits(
    model: nn.Module,
    loader: DataLoader,
    device: torch.device,
) -> tuple[np.ndarray, np.ndarray]:
    model.eval()
    all_logits: list[np.ndarray] = []
    all_targets: list[np.ndarray] = []
    for inputs, targets in loader:
        inputs = inputs.to(device)
        out = model(inputs)
        all_logits.append(out.detach().cpu().numpy())
        all_targets.append(targets.numpy())
    return np.concatenate(all_logits, axis=0), np.concatenate(all_targets, axis=0)


def main() -> int:
    parser = argparse.ArgumentParser(description="Train & calibrate MobileNetV3-Small waste classifier.")
    parser.add_argument("--data-dir", type=Path, required=True, help="Root containing train/, val/, test/.")
    parser.add_argument("--taco-ood-dir", type=Path, default=None, help="Optional cropped TACO OOD folder.")
    parser.add_argument("--output-model", type=Path, default=Path("ml/waste/mobilenetv3_waste.pt"))
    parser.add_argument("--labels-out", type=Path, default=Path("ml/waste/labels.json"))
    parser.add_argument("--preprocess-out", type=Path, default=Path("ml/waste/preprocess_config.json"))
    parser.add_argument("--eval-out", type=Path, default=Path("ml/eval/waste_eval.json"))
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--unfreeze-epoch", type=int, default=5, help="Epoch to unfreeze final backbone blocks.")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--finetune-lr", type=float, default=2e-4)
    parser.add_argument("--confidence-threshold", type=float, default=0.65)
    parser.add_argument("--margin-threshold", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    datasets, models, transforms = _require_torchvision()
    set_seed(args.seed)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training MobileNetV3-Small on device={device} (seed={args.seed})")

    mean = [0.485, 0.456, 0.406]
    std = [0.229, 0.224, 0.225]

    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.75, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(15),
        transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2, hue=0.04),
        transforms.ToTensor(),
        transforms.Normalize(mean, std),
    ])
    eval_tf = transforms.Compose([
        transforms.Resize(256),
        transforms.CenterCrop(224),
        transforms.ToTensor(),
        transforms.Normalize(mean, std),
    ])

    train_ds = datasets.ImageFolder(args.data_dir / "train", transform=train_tf, loader=pil_exif_loader)
    val_ds = datasets.ImageFolder(args.data_dir / "val", transform=eval_tf, loader=pil_exif_loader)
    test_ds = datasets.ImageFolder(args.data_dir / "test", transform=eval_tf, loader=pil_exif_loader)

    labels = list(train_ds.classes)
    num_classes = len(labels)
    if val_ds.classes != labels or test_ds.classes != labels:
        raise RuntimeError(f"Class mismatch across splits: train={labels}, val={val_ds.classes}, test={test_ds.classes}")

    print(f"Classes ({num_classes}): {labels}")
    print(f"Split sizes: train={len(train_ds)}, val={len(val_ds)}, test={len(test_ds)}")

    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=0)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)

    weights = models.MobileNet_V3_Small_Weights.DEFAULT
    model = models.mobilenet_v3_small(weights=weights)
    for param in model.features.parameters():
        param.requires_grad = False
    model.classifier[3] = nn.Linear(model.classifier[3].in_features, num_classes)
    model = model.to(device)

    class_weights = compute_class_weights(train_ds.targets, num_classes, device)
    criterion = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.classifier.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    best_val_nll = float("inf")
    best_state = None

    for epoch in range(1, args.epochs + 1):
        if epoch == args.unfreeze_epoch:
            print(f"[Epoch {epoch}] Unfreezing last 3 MobileNetV3 feature blocks at lr={args.finetune_lr}")
            for block in model.features[-3:]:
                for param in block.parameters():
                    param.requires_grad = True
            optimizer = torch.optim.AdamW(
                filter(lambda p: p.requires_grad, model.parameters()),
                lr=args.finetune_lr,
                weight_decay=1e-4,
            )
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
                optimizer, T_max=max(1, args.epochs - epoch + 1)
            )

        model.train()
        running_loss = 0.0
        for inputs, targets in train_loader:
            inputs, targets = inputs.to(device), targets.to(device)
            optimizer.zero_grad()
            loss = criterion(model(inputs), targets)
            loss.backward()
            optimizer.step()
            running_loss += loss.item() * len(targets)

        scheduler.step()
        val_logits, val_targets = collect_logits(model, val_loader, device)
        val_nll = nll_loss_np(val_logits, val_targets, temperature=1.0)
        val_acc = float(np.mean(np.argmax(val_logits, axis=1) == val_targets))
        print(
            f"Epoch {epoch:02d}/{args.epochs} | train_loss={running_loss / len(train_ds):.4f} "
            f"| val_nll={val_nll:.4f} | val_acc={val_acc:.4f}"
        )
        if val_nll < best_val_nll:
            best_val_nll = val_nll
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)

    # Validation temperature scaling (never touch test set when fitting T!)
    val_logits, val_targets = collect_logits(model, val_loader, device)
    raw_val_ece = expected_calibration_error(softmax_np(val_logits, 1.0), val_targets)
    temperature = fit_temperature_scaler(val_logits, val_targets)
    cal_val_ece = expected_calibration_error(softmax_np(val_logits, temperature), val_targets)
    print(f"Temperature scaling fitted on val: T={temperature} (ECE {raw_val_ece:.4f} -> {cal_val_ece:.4f})")

    # Held-out test evaluation
    test_logits, test_targets = collect_logits(model, test_loader, device)
    test_raw_ece = expected_calibration_error(softmax_np(test_logits, 1.0), test_targets)
    test_probs = softmax_np(test_logits, temperature)
    test_metrics = compute_classification_metrics(
        test_probs,
        test_targets,
        labels,
        confidence_threshold=args.confidence_threshold,
        margin_threshold=args.margin_threshold,
    )
    test_metrics["uncalibrated_ece"] = test_raw_ece

    # Optional TACO Out-Of-Distribution robustness evaluation
    ood_metrics = None
    if args.taco_ood_dir is not None and args.taco_ood_dir.is_dir():
        ood_ds = datasets.ImageFolder(args.taco_ood_dir, transform=eval_tf, loader=pil_exif_loader)
        # Align OOD indices strictly against model's canonical label order
        idx_map = {ood_idx: labels.index(cls_name) for cls_name, ood_idx in ood_ds.class_to_idx.items() if cls_name in labels}
        ood_loader = DataLoader(ood_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)
        raw_ood_logits, raw_ood_targets = collect_logits(model, ood_loader, device)
        keep_mask = np.array([int(t) in idx_map for t in raw_ood_targets], dtype=bool)
        if np.any(keep_mask):
            remapped_targets = np.array([idx_map[int(t)] for t in raw_ood_targets[keep_mask]], dtype=np.int64)
            ood_probs = softmax_np(raw_ood_logits[keep_mask], temperature)
            ood_metrics = compute_classification_metrics(
                ood_probs,
                remapped_targets,
                labels,
                confidence_threshold=args.confidence_threshold,
                margin_threshold=args.margin_threshold,
            )
            print(f"TACO OOD accuracy={ood_metrics['accuracy']:.4f}, macro_f1={ood_metrics['macro_f1']:.4f}")

    model_version = f"mobilenetv3_small-{datetime.now(timezone.utc).strftime('%Y%m%d')}"

    # Export checkpoint
    args.output_model.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "architecture": "mobilenet_v3_small",
            "model_version": model_version,
            "labels": labels,
            "temperature": temperature,
            "state_dict": model.state_dict(),
        },
        args.output_model,
    )

    # Sync labels.json & preprocess_config.json with trained artifact
    existing_labels = {}
    if args.labels_out.is_file():
        existing_labels = json.loads(args.labels_out.read_text(encoding="utf-8"))
    existing_labels["labels"] = labels
    existing_labels["model_version"] = model_version
    args.labels_out.write_text(json.dumps(existing_labels, indent=2), encoding="utf-8")

    preprocess_cfg = {
        "schema_version": "1.0",
        "architecture": "mobilenet_v3_small",
        "model_version": model_version,
        "input_size": [224, 224],
        "resize_size": 256,
        "center_crop": True,
        "color_mode": "RGB",
        "exif_transpose": True,
        "normalize_mean": mean,
        "normalize_std": std,
        "temperature": temperature,
        "confidence_review_threshold": args.confidence_threshold,
        "margin_review_threshold": args.margin_threshold,
        "calibration_status": "temperature_scaled_val",
    }
    args.preprocess_out.write_text(json.dumps(preprocess_cfg, indent=2), encoding="utf-8")

    # Export honest evaluation JSON
    args.eval_out.parent.mkdir(parents=True, exist_ok=True)
    report = {
        "model_version": model_version,
        "architecture": "mobilenet_v3_small",
        "evaluated_at_utc": datetime.now(timezone.utc).isoformat(),
        "data_dir": str(args.data_dir),
        "split_sizes": {"train": len(train_ds), "val": len(val_ds), "test": len(test_ds)},
        "temperature": temperature,
        "validation_ece_before": raw_val_ece,
        "validation_ece_after": cal_val_ece,
        "held_out_test": test_metrics,
        "taco_ood_robustness": ood_metrics,
        "honesty_note": "Classification outputs guide sorting only; recovery requires separate evidence-backed staff logs.",
    }
    args.eval_out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSaved checkpoint -> {args.output_model}")
    print(f"Saved evaluation -> {args.eval_out}")
    print(f"Held-out Test Accuracy={test_metrics['accuracy']:.4f} | Macro F1={test_metrics['macro_f1']:.4f} | ECE={test_metrics['ece']:.4f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
