# EcoLearn AI — Waste Classification ML Pipeline (`ml/waste/`)

End-to-end, reproducible, calibrated **MobileNetV3-Small** training & evaluation pipeline aligned with `backend/app/services/waste_cv.py` and `waste_disposal_rules`.

> **Honesty Rule:** Weights (`*.pt`) and raw datasets (`ml/data/`) are gitignored. Tracked files are `labels.json`, `preprocess_config.json`, `taco_class_map.json`, and `ml/eval/waste_eval.json` (generated from **real held-out runs only**).

---

## 1. Install Training Dependencies (CPU-Only Safe)

On Windows (use `python`, not `python3`):
```powershell
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
python -m pip install scikit-learn pillow numpy scipy
```

*(Tip: Training 12–15 epochs on TrashNet runs much faster on a free Google Colab T4 GPU — just upload `ml/waste/` and download back `mobilenetv3_waste.pt`, `labels.json`, `preprocess_config.json`, and `ml/eval/waste_eval.json`.)*

---

## 2. Prepare Leak-Free Dataset (`TrashNet` + optional local campus photos)

1. Download **TrashNet** (`garythung/trashnet` `dataset-resized.zip`) and extract to `ml/data/raw/trashnet/dataset-resized/`.
2. Run the leak-free SHA-256 deduplicated stratified split (`70 / 15 / 15`):
```powershell
python ml/waste/prepare_trashnet.py `
  --source ml/data/raw/trashnet/dataset-resized `
  --output ml/data/processed/waste
```
*(Optional: add `--extra-dir ml/data/raw/kenya_campus` containing local Kenyan bottle/can/paper/e-waste photos.)*

---

## 3. Optional: Build Real-World `TACO` OOD Robustness Set (CC BY 4.0)

1. Download `pedropro/TACO` data (`annotations.json` + `batch_*` images) into `ml/data/raw/taco/data/`.
2. Convert & crop using our documented mapping (`taco_class_map.json`):
```powershell
python ml/waste/map_taco_ood.py `
  --taco-data-dir ml/data/raw/taco/data `
  --output ml/data/processed/taco_ood
```

*Attribution: Pedro F. Proença & Pedro Simões (2020), TACO: Trash Annotations in Context for Litter Detection (CC BY 4.0).*

---

## 4. Train, Calibrate (Temperature Scaling) & Evaluate

```powershell
python ml/waste/train_mobilenet.py `
  --data-dir ml/data/processed/waste `
  --taco-ood-dir ml/data/processed/taco_ood `
  --epochs 12
```

Exports:
- `ml/waste/mobilenetv3_waste.pt` (loaded once at FastAPI startup with `weights=None` — zero hidden downloads!)
- `ml/waste/labels.json` & `ml/waste/preprocess_config.json` (with validation-fitted temperature `T`)
- `ml/eval/waste_eval.json` (held-out **Accuracy, Macro/Weighted P/R/F1, Confusion Matrix, ECE before/after calibration, review-flag coverage**, and optional **TACO OOD** robustness metrics)

---

## 5. Verify Live Integration

Once `mobilenetv3_waste.pt` is in place, start FastAPI and check:
- `GET /api/health` → `waste_model_status: "ready"`
- `POST /api/waste/classify` (multipart `file`) → returns calibrated prediction, `top2_margin`, `needs_human_review`, matching `disposal_rule`, and optional `advisory_second_opinion` **only** when uncertain.
