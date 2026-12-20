"""Prepare leak-free stratified train/val/test splits from TrashNet (+ optional local photos).

Usage:
    python ml/waste/prepare_trashnet.py --source ml/data/raw/trashnet/dataset-resized --output ml/data/processed/waste
    python ml/waste/prepare_trashnet.py --source ml/data/raw/trashnet/dataset-resized --extra-dir ml/data/raw/kenya_campus --output ml/data/processed/waste

Guarantees:
- Exact SHA-256 content deduplication prevents identical images leaking across splits.
- Source folder aliases (e.g., TrashNet 'trash') map cleanly to EcoLearn's 'general_waste'.
- Writes manifest.json with per-class counts and split seed for reproducibility.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.waste.pipeline_utils import stratified_dedup_split  # noqa: E402

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def collect_images(
    source_dir: Path,
    aliases: dict[str, str],
    allowed_labels: set[str],
) -> list[tuple[Path, str]]:
    records: list[tuple[Path, str]] = []
    if not source_dir.is_dir():
        raise FileNotFoundError(f"Source directory not found: {source_dir}")

    for child in sorted(source_dir.iterdir()):
        if not child.is_dir():
            continue
        raw_name = child.name.strip().lower()
        canonical = aliases.get(raw_name, raw_name)
        if canonical not in allowed_labels:
            print(f"[SKIP] Folder '{child.name}' (mapped '{canonical}') not in labels.json.")
            continue
        for img_path in sorted(child.rglob("*")):
            if img_path.is_file() and img_path.suffix.lower() in IMAGE_EXTENSIONS:
                records.append((img_path, canonical))
    return records


def main() -> int:
    parser = argparse.ArgumentParser(description="Build leak-free TrashNet train/val/test splits.")
    parser.add_argument("--source", type=Path, required=True, help="Path to extracted TrashNet class folders.")
    parser.add_argument("--extra-dir", type=Path, default=None, help="Optional local Kenyan campus waste photos folder.")
    parser.add_argument("--output", type=Path, default=Path("ml/data/processed/waste"), help="Output dataset root.")
    parser.add_argument("--labels-file", type=Path, default=Path("ml/waste/labels.json"))
    parser.add_argument("--train-ratio", type=float, default=0.70)
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    labels_meta = json.loads(args.labels_file.read_text(encoding="utf-8"))
    allowed_labels = set(labels_meta["labels"])
    aliases = {k.lower(): v for k, v in labels_meta.get("source_aliases", {}).items()}

    records = collect_images(args.source, aliases, allowed_labels)
    if args.extra_dir is not None:
        records.extend(collect_images(args.extra_dir, aliases, allowed_labels))

    if not records:
        print("ERROR: No valid images found in source directory.", file=sys.stderr)
        return 1

    splits, duplicates_removed = stratified_dedup_split(
        records,
        train_ratio=args.train_ratio,
        val_ratio=args.val_ratio,
        seed=args.seed,
    )

    if args.output.exists():
        shutil.rmtree(args.output)

    summary: dict[str, dict[str, int]] = {}
    for split_name, items in splits.items():
        counts = Counter()
        for idx, (src_path, label) in enumerate(items):
            dest_dir = args.output / split_name / label
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest_name = f"{label}_{idx:05d}{src_path.suffix.lower()}"
            shutil.copy2(src_path, dest_dir / dest_name)
            counts[label] += 1
        summary[split_name] = dict(sorted(counts.items()))

    manifest = {
        "source": str(args.source),
        "extra_dir": str(args.extra_dir) if args.extra_dir else None,
        "seed": args.seed,
        "train_ratio": args.train_ratio,
        "val_ratio": args.val_ratio,
        "test_ratio": round(1.0 - args.train_ratio - args.val_ratio, 4),
        "total_unique_images": sum(len(v) for v in splits.values()),
        "duplicates_removed_sha256": duplicates_removed,
        "splits": summary,
    }
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
