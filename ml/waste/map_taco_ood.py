"""Convert pedropro/TACO (CC BY 4.0) COCO annotations into cropped OOD test images.

Purpose:
- TrashNet uses clean studio backgrounds; TACO captures cluttered real-world litter.
- Keeping TACO as a strictly separate Out-Of-Distribution (OOD) test set exposes real
  generalization gaps transparently in ml/eval/waste_eval.json.

Usage:
    python ml/waste/map_taco_ood.py --taco-data-dir ml/data/raw/taco/data --output ml/data/processed/taco_ood
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from ml.waste.pipeline_utils import resolve_taco_category  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Build TACO CC BY 4.0 cropped OOD robustness test set.")
    parser.add_argument("--taco-data-dir", type=Path, required=True, help="Directory containing annotations.json & batch_* folders.")
    parser.add_argument("--output", type=Path, default=Path("ml/data/processed/taco_ood"))
    parser.add_argument("--map-file", type=Path, default=Path("ml/waste/taco_class_map.json"))
    parser.add_argument("--labels-file", type=Path, default=Path("ml/waste/labels.json"))
    parser.add_argument("--max-per-class", type=int, default=150)
    args = parser.parse_args()

    ann_path = args.taco_data_dir / "annotations.json"
    if not ann_path.is_file():
        print(f"ERROR: annotations.json not found at {ann_path}", file=sys.stderr)
        return 1

    taco_map = json.loads(args.map_file.read_text(encoding="utf-8"))
    allowed_labels = set(json.loads(args.labels_file.read_text(encoding="utf-8"))["labels"])
    min_side = int(taco_map.get("min_box_side_px", 48))
    pad_ratio = float(taco_map.get("crop_padding_ratio", 0.12))

    coco = json.loads(ann_path.read_text(encoding="utf-8"))
    images = {img["id"]: img for img in coco.get("images", [])}
    categories = {cat["id"]: cat for cat in coco.get("categories", [])}

    counts = Counter()
    skipped_small = 0
    skipped_missing = 0
    skipped_unmapped = 0

    args.output.mkdir(parents=True, exist_ok=True)
    for ann in coco.get("annotations", []):
        cat = categories.get(ann["category_id"])
        img_meta = images.get(ann["image_id"])
        if not cat or not img_meta:
            continue

        mapped = resolve_taco_category(cat["name"], cat.get("supercategory", ""), taco_map)
        if mapped not in allowed_labels:
            skipped_unmapped += 1
            continue
        if counts[mapped] >= args.max_per_class:
            continue

        x, y, w, h = ann["bbox"]
        if w < min_side or h < min_side:
            skipped_small += 1
            continue

        src_path = args.taco_data_dir / img_meta["file_name"]
        if not src_path.is_file():
            skipped_missing += 1
            continue

        with Image.open(src_path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            pad_x = w * pad_ratio
            pad_y = h * pad_ratio
            left = max(0, int(x - pad_x))
            top = max(0, int(y - pad_y))
            right = min(im.width, int(x + w + pad_x))
            bottom = min(im.height, int(y + h + pad_y))
            crop = im.crop((left, top, right, bottom))

            dest_dir = args.output / mapped
            dest_dir.mkdir(parents=True, exist_ok=True)
            out_path = dest_dir / f"taco_{ann['id']:06d}.jpg"
            crop.save(out_path, format="JPEG", quality=92)
            counts[mapped] += 1

    manifest = {
        "dataset": taco_map["dataset"],
        "license": taco_map["license"],
        "attribution": taco_map["attribution"],
        "counts": dict(sorted(counts.items())),
        "total_crops": sum(counts.values()),
        "skipped_small_boxes": skipped_small,
        "skipped_missing_files": skipped_missing,
        "skipped_not_in_labels_json": skipped_unmapped,
    }
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
