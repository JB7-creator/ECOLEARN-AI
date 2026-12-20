"""Comprehensive tests for the waste ML pipeline, calibration, inference & /api/waste/classify."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from fastapi import HTTPException, UploadFile
from PIL import Image
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
for p in (str(REPO_ROOT), str(BACKEND_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import seed  # noqa: E402
from app.core.config import Settings  # noqa: E402
from app.core.models import Base, User, WasteClassification  # noqa: E402
from app.core.security import AuthenticatedUser, Role  # noqa: E402
from app.core.storage import StorageRouter  # noqa: E402
from app.modules.waste.router import classify_waste_image  # noqa: E402
from app.services.ai_gateway import AIGateway  # noqa: E402
from app.services.waste_cv import (  # noqa: E402
    WasteCVService,
    WasteModelUnavailableError,
    WastePrediction,
    postprocess_logits,
    preprocess_image_bytes,
)
from ml.waste.pipeline_utils import (  # noqa: E402
    compute_classification_metrics,
    expected_calibration_error,
    fit_temperature_scaler,
    resolve_taco_category,
    sha256_file,
    softmax_np,
    stratified_dedup_split,
)


def _jpeg_bytes(color=(20, 110, 70), size=(320, 240)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="JPEG")
    return buf.getvalue()


class _FakeCVService:
    def __init__(self, prediction: WastePrediction | None, labels: list[str]) -> None:
        self._pred = prediction
        self.labels = labels

    @property
    def is_ready(self) -> bool:
        return self._pred is not None

    def predict(self, clean_image_bytes: bytes) -> WastePrediction:
        if self._pred is None:
            raise WasteModelUnavailableError("missing")
        return self._pred


class TestWasteMLPipeline(unittest.TestCase):
    def test_taco_mapping_overrides_glass_bottle_correctly(self):
        taco_map = json.loads((REPO_ROOT / "ml/waste/taco_class_map.json").read_text(encoding="utf-8"))
        # Supercategory 'Bottle' maps to plastic, but fine override MUST map Glass bottle -> glass!
        self.assertEqual(resolve_taco_category("Glass bottle", "Bottle", taco_map), "glass")
        self.assertEqual(resolve_taco_category("Clear plastic bottle", "Bottle", taco_map), "plastic")
        self.assertEqual(resolve_taco_category("Drink can", "Can", taco_map), "metal")
        self.assertEqual(resolve_taco_category("Unknown weird object", "Mystery", taco_map), "general_waste")

    def test_labels_json_matches_seeded_disposal_rules(self):
        labels_cfg = json.loads((REPO_ROOT / "ml/waste/labels.json").read_text(encoding="utf-8"))
        rule_keys = {row[0] for row in seed.WASTE_RULES}
        missing = set(labels_cfg["labels"]) - rule_keys
        self.assertEqual(missing, set(), f"labels.json keys missing from waste_disposal_rules: {missing}")

    def test_dedup_split_prevents_cross_split_leakage(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            records = []
            # Create 10 unique images per class + 2 exact duplicates
            for cls_idx, cls in enumerate(["plastic", "paper"]):
                for i in range(10):
                    p = root / f"{cls}_{i}.png"
                    buf = io.BytesIO()
                    Image.new("RGB", (64, 64), color=(cls_idx * 100 + i * 10, 40 + i * 18, 80 + i * 12)).save(buf, format="PNG")
                    p.write_bytes(buf.getvalue())
                    records.append((p, cls))
                dup = root / f"{cls}_dup.png"
                dup.write_bytes((root / f"{cls}_0.png").read_bytes())
                records.append((dup, cls))

            splits, dup_count = stratified_dedup_split(records, train_ratio=0.70, val_ratio=0.15, seed=42)
            self.assertEqual(dup_count, 2)
            self.assertEqual(sum(len(v) for v in splits.values()), 20)

            train_h = {sha256_file(p) for p, _ in splits["train"]}
            val_h = {sha256_file(p) for p, _ in splits["val"]}
            test_h = {sha256_file(p) for p, _ in splits["test"]}
            self.assertEqual(train_h & val_h, set())
            self.assertEqual(train_h & test_h, set())
            self.assertEqual(val_h & test_h, set())

    def test_temperature_scaling_reduces_ece_on_overconfident_logits(self):
        rng = np.random.default_rng(7)
        n, c = 300, 4
        targets = rng.integers(0, c, size=n)
        logits = rng.normal(0.0, 1.0, size=(n, c))
        # Inject strong overconfidence (wrong ~25% of the time with huge logits)
        for i in range(n):
            chosen = targets[i] if rng.random() < 0.75 else (targets[i] + 1) % c
            logits[i, chosen] += 6.0

        ece_before = expected_calibration_error(softmax_np(logits, 1.0), targets)
        t_opt = fit_temperature_scaler(logits, targets)
        ece_after = expected_calibration_error(softmax_np(logits, t_opt), targets)

        self.assertGreater(t_opt, 1.2)
        self.assertLess(ece_after, ece_before)

    def test_metrics_and_top2_margin_flag(self):
        labels = ["plastic", "paper", "metal"]
        probs = np.array([
            [0.90, 0.06, 0.04],  # correct, high conf & margin -> auto-accepted
            [0.52, 0.44, 0.04],  # low conf & low margin -> flagged
            [0.10, 0.10, 0.80],  # correct, high conf & margin -> auto-accepted
        ])
        targets = np.array([0, 1, 2])
        m = compute_classification_metrics(probs, targets, labels, confidence_threshold=0.65, margin_threshold=0.15)
        self.assertEqual(m["num_samples"], 3)
        self.assertEqual(m["auto_accepted_count"], 2)
        self.assertEqual(m["auto_accepted_accuracy"], 1.0)
        self.assertAlmostEqual(m["review_flag_rate"], 0.3333, places=3)

        uncertain = postprocess_logits(np.array([1.1, 1.0, -2.0]), labels, confidence_threshold=0.65, margin_threshold=0.15)
        self.assertTrue(uncertain.needs_human_review)

    def test_preprocess_shape_and_dtype(self):
        cfg = json.loads((REPO_ROOT / "ml/waste/preprocess_config.json").read_text(encoding="utf-8"))
        arr = preprocess_image_bytes(_jpeg_bytes(size=(400, 300)), cfg)
        self.assertEqual(arr.shape, (1, 3, 224, 224))
        self.assertEqual(arr.dtype, np.float32)

    def test_unavailable_service_reports_cleanly(self):
        svc = WasteCVService(Settings(app_env="test", waste_model_path="ml/waste/does_not_exist.pt"))
        self.assertFalse(svc.load())
        self.assertEqual(svc.status, "unavailable")
        with self.assertRaises(WasteModelUnavailableError):
            svc.predict(_jpeg_bytes())

    def test_classify_endpoint_end_to_end_honesty_and_advisory_gate(self):
        engine = create_engine("sqlite:///:memory:", future=True)
        Base.metadata.create_all(engine)
        SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)
        db = SessionLocal()
        try:
            seed.seed_database(db, admin_email="admin@mnuc.ac.ke")
            u = User(
                auth_provider="supabase",
                auth_subject="sub-student-ml",
                email="mlstudent@mnuc.ac.ke",
                role=Role.STUDENT.value,
                is_active=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
            actor = AuthenticatedUser(
                id=u.id, email=u.email, role=Role.STUDENT, is_active=True,
                auth_provider=u.auth_provider, auth_subject=u.auth_subject,
            )

            with tempfile.TemporaryDirectory() as tmp:
                storage = StorageRouter(
                    Settings(app_env="test", image_storage_backend="local", document_storage_backend="local", local_storage_path=tmp)
                )
                vision_calls = []

                def fake_complete(*args):
                    vision_calls.append("called")
                    return '{"suggested_category":"general_waste","reason":"greasy","recommend_human_review":true}', 10, 10

                gw = AIGateway(
                    Settings(
                        app_env="test",
                        ai_gateway_enabled=True,
                        gemini_api_key="test-key",
                        gemini_model_vision="gemini-vision-test",
                    ),
                    completion_fn=fake_complete,
                )

                def make_req(cv):
                    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(waste_cv=cv, storage_router=storage, ai_gateway=gw)))

                # 1. Missing model -> HTTP 503
                with self.assertRaises(HTTPException) as ctx503:
                    classify_waste_image(
                        make_req(_FakeCVService(None, [])),
                        UploadFile(filename="bottle.jpg", file=io.BytesIO(_jpeg_bytes())),
                        None,
                        actor,
                        db,
                    )
                self.assertEqual(ctx503.exception.status_code, 503)

                # 2. Fake JPEG -> HTTP 400
                high_pred = WastePrediction("plastic", 0.91, 0.77, False, "mobilenetv3_small-test", {"plastic": 0.91})
                with self.assertRaises(HTTPException) as ctx400:
                    classify_waste_image(
                        make_req(_FakeCVService(high_pred, ["plastic", "general_waste"])),
                        UploadFile(filename="evil.jpg", file=io.BytesIO(b"not an image")),
                        None,
                        actor,
                        db,
                    )
                self.assertEqual(ctx400.exception.status_code, 400)

                # 3. High confidence -> persisted, rule matched, LLM NOT called!
                res_high = classify_waste_image(
                    make_req(_FakeCVService(high_pred, ["plastic", "general_waste"])),
                    UploadFile(filename="bottle.jpg", file=io.BytesIO(_jpeg_bytes())),
                    None,
                    actor,
                    db,
                )
                self.assertEqual(res_high["category_key"], "plastic")
                self.assertEqual(res_high["disposal_rule"]["bin_label"], "Blue Bin — Clean Plastics")
                self.assertIsNone(res_high["advisory_second_opinion"])
                self.assertEqual(vision_calls, [])

                # 4. Uncertain prediction -> triggers advisory_second_opinion!
                low_pred = WastePrediction("plastic", 0.52, 0.08, True, "mobilenetv3_small-test", {"plastic": 0.52, "general_waste": 0.44})
                res_low = classify_waste_image(
                    make_req(_FakeCVService(low_pred, ["plastic", "general_waste"])),
                    UploadFile(filename="foil.jpg", file=io.BytesIO(_jpeg_bytes(color=(120, 90, 60)))),
                    None,
                    actor,
                    db,
                )
                self.assertTrue(res_low["needs_human_review"])
                self.assertEqual(res_low["advisory_second_opinion"]["label"], "advisory_second_opinion")
                self.assertEqual(len(vision_calls), 1)

                saved = db.execute(select(WasteClassification)).scalars().all()
                self.assertEqual(len(saved), 2)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
