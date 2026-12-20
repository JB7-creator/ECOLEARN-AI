"""Dual-tier private storage router & upload sanitization (ADR-002).

- Tier 1 (Images): Cloudinary (delivery_type='authenticated', sign_url=True) or S3/local fallback.
- Tier 2 (Docs/Evidence/Reports): Backblaze B2 (10 GB free, no card, S3-compatible) or R2/S3/local fallback.
- Upload hardening: size cap, magic-byte MIME verification, decompression-bomb guard,
  EXIF orientation fix + GPS/metadata stripping, UUID object keys, path-traversal protection.
"""

from __future__ import annotations

import io
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException, status
from PIL import Image, ImageOps

from app.core.config import Settings, get_settings

Image.MAX_IMAGE_PIXELS = 25_000_000  # Defend against decompression bombs

StorageCategory = Literal["image", "document"]


@dataclass(frozen=True, slots=True)
class StoredObject:
    backend: str
    key: str
    content_type: str
    size_bytes: int
    category: StorageCategory


@dataclass(frozen=True, slots=True)
class SanitizedUpload:
    data: bytes
    content_type: str
    extension: str


def _detect_image_mime(raw: bytes) -> str | None:
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def _detect_document_mime(raw: bytes, declared_content_type: str | None) -> str | None:
    img_mime = _detect_image_mime(raw)
    if img_mime:
        return img_mime
    if raw.startswith(b"%PDF-"):
        return "application/pdf"
    if (declared_content_type or "").lower().split(";")[0].strip() == "text/csv":
        if b"\x00" in raw:
            return None
        try:
            raw.decode("utf-8")
            return "text/csv"
        except UnicodeDecodeError:
            return None
    return None


def validate_and_sanitize_image(raw: bytes, settings: Settings | None = None) -> SanitizedUpload:
    """Validate magic bytes/size, auto-orient, strip EXIF/GPS metadata, and re-encode."""
    cfg = settings or get_settings()
    max_bytes = cfg.max_upload_size_mb * 1024 * 1024
    if not raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty.")
    if len(raw) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image exceeds {cfg.max_upload_size_mb} MB limit.",
        )

    detected_mime = _detect_image_mime(raw)
    if detected_mime is None or detected_mime not in cfg.allowed_image_types_set:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported or invalid image file signature (allowed: JPEG, PNG, WEBP).",
        )

    try:
        with Image.open(io.BytesIO(raw)) as img:
            img = ImageOps.exif_transpose(img)
            output = io.BytesIO()
            if detected_mime == "image/jpeg":
                clean = img.convert("RGB")
                clean.save(output, format="JPEG", quality=90, optimize=True)
                ext = "jpg"
            elif detected_mime == "image/png":
                clean = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                clean.save(output, format="PNG", optimize=True)
                ext = "png"
            else:
                clean = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                clean.save(output, format="WEBP", quality=88)
                ext = "webp"
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image could not be decoded safely.",
        ) from exc

    return SanitizedUpload(data=output.getvalue(), content_type=detected_mime, extension=ext)


def validate_document_upload(
    raw: bytes,
    declared_content_type: str | None = None,
    settings: Settings | None = None,
) -> SanitizedUpload:
    """Validate compliance evidence or report uploads (PDF, CSV, or sanitized image)."""
    cfg = settings or get_settings()
    max_bytes = cfg.max_doc_upload_size_mb * 1024 * 1024
    if not raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(raw) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {cfg.max_doc_upload_size_mb} MB limit.",
        )

    detected = _detect_document_mime(raw, declared_content_type)
    if detected is None or detected not in cfg.allowed_doc_types_set:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported document type or invalid signature.",
        )
    if detected.startswith("image/"):
        return validate_and_sanitize_image(raw, cfg)
    ext = "pdf" if detected == "application/pdf" else "csv"
    return SanitizedUpload(data=raw, content_type=detected, extension=ext)


def sanitize_csv_cell(value: object) -> str:
    """Prevent Excel/Sheets CSV formula injection (=, +, -, @, tab, CR)."""
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


class BaseStorageAdapter(ABC):
    name: str

    @abstractmethod
    def put(self, key: str, data: bytes, content_type: str, category: StorageCategory) -> StoredObject:
        """Persist bytes privately and return stored metadata."""

    @abstractmethod
    def signed_url(self, key: str, expires_in: int, resource_type: str = "image") -> str | None:
        """Return a short-lived signed delivery URL when supported by the backend."""

    @abstractmethod
    def get_bytes(self, key: str) -> bytes:
        """Read raw bytes for server-side streaming (local/R2)."""

    @abstractmethod
    def delete(self, key: str) -> None:
        """Delete a stored object."""


class LocalPrivateStorageAdapter(BaseStorageAdapter):
    """Private filesystem storage for local dev, tests, and offline booth fallback."""

    name = "local"

    def __init__(self, base_path: str) -> None:
        self.root = Path(base_path).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, key: str) -> Path:
        if ".." in key.replace("\\", "/").split("/") or key.startswith(("/", "\\")):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage key.")
        target = (self.root / key).resolve()
        if not target.is_relative_to(self.root):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Storage path escape blocked.")
        return target

    def put(self, key: str, data: bytes, content_type: str, category: StorageCategory) -> StoredObject:
        path = self._safe_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return StoredObject(
            backend=self.name,
            key=key,
            content_type=content_type,
            size_bytes=len(data),
            category=category,
        )

    def signed_url(self, key: str, expires_in: int, resource_type: str = "image") -> str | None:
        # Local files are NEVER mounted publicly; FastAPI streams bytes after RBAC check.
        return None

    def get_bytes(self, key: str) -> bytes:
        path = self._safe_path(key)
        if not path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
        return path.read_bytes()

    def delete(self, key: str) -> None:
        path = self._safe_path(key)
        if path.is_file():
            path.unlink()


class CloudinaryAuthenticatedAdapter(BaseStorageAdapter):
    """Cloudinary image adapter using delivery_type='authenticated' + signed URLs."""

    name = "cloudinary"

    def __init__(self, settings: Settings) -> None:
        if not (settings.cloudinary_cloud_name and settings.cloudinary_api_key and settings.cloudinary_api_secret):
            raise RuntimeError("Cloudinary credentials missing in environment.")
        self.folder = settings.cloudinary_folder.strip("/") or "ecolearn/waste"
        self._cloud_name = settings.cloudinary_cloud_name
        self._api_key = settings.cloudinary_api_key
        self._api_secret = settings.cloudinary_api_secret

    def _sdk(self):
        import cloudinary
        import cloudinary.uploader
        import cloudinary.utils

        cloudinary.config(
            cloud_name=self._cloud_name,
            api_key=self._api_key,
            api_secret=self._api_secret,
            secure=True,
        )
        return cloudinary

    def put(self, key: str, data: bytes, content_type: str, category: StorageCategory) -> StoredObject:
        cloudinary = self._sdk()
        resource_type = "image" if category == "image" else "raw"
        public_id = f"{self.folder}/{key}"
        result = cloudinary.uploader.upload(
            io.BytesIO(data),
            public_id=public_id,
            resource_type=resource_type,
            type="authenticated",
            overwrite=False,
        )
        return StoredObject(
            backend=self.name,
            key=result["public_id"],
            content_type=content_type,
            size_bytes=len(data),
            category=category,
        )

    def signed_url(self, key: str, expires_in: int, resource_type: str = "image") -> str | None:
        cloudinary = self._sdk()
        transforms = (
            [{"fetch_format": "auto", "quality": "auto", "width": 1200, "crop": "limit"}]
            if resource_type == "image"
            else None
        )
        url, _ = cloudinary.utils.cloudinary_url(
            key,
            resource_type=resource_type,
            type="authenticated",
            sign_url=True,
            secure=True,
            transformation=transforms,
        )
        return url

    def get_bytes(self, key: str) -> bytes:
        raise NotImplementedError("Use signed_url() for Cloudinary authenticated delivery.")

    def delete(self, key: str) -> None:
        cloudinary = self._sdk()
        cloudinary.uploader.destroy(key, type="authenticated", invalidate=True)


class S3CompatibleStorageAdapter(BaseStorageAdapter):
    """S3-compatible private bucket adapter (Backblaze B2, Cloudflare R2, or AWS S3)."""

    def __init__(
        self,
        *,
        backend_name: str,
        bucket: str,
        endpoint: str,
        access_key: str,
        secret_key: str,
        region: str,
    ) -> None:
        if not (bucket and endpoint and access_key and secret_key):
            raise RuntimeError(f"{backend_name} S3 credentials missing in environment.")
        self.name = backend_name
        self.bucket = bucket
        self.endpoint = endpoint
        self.access_key = access_key
        self.secret_key = secret_key
        self.region = region or "auto"

    @classmethod
    def for_b2(cls, settings: Settings) -> "S3CompatibleStorageAdapter":
        region = settings.b2_region or "us-west-004"
        return cls(
            backend_name="b2",
            bucket=settings.b2_bucket,
            endpoint=settings.effective_b2_endpoint,
            access_key=settings.b2_key_id,
            secret_key=settings.b2_application_key,
            region=region,
        )

    @classmethod
    def for_r2(cls, settings: Settings, backend_name: str = "r2") -> "S3CompatibleStorageAdapter":
        return cls(
            backend_name=backend_name,
            bucket=settings.r2_bucket,
            endpoint=settings.effective_r2_endpoint,
            access_key=settings.r2_access_key_id,
            secret_key=settings.r2_secret_access_key,
            region=settings.r2_region or "auto",
        )

    def _client(self):
        import boto3
        from botocore.config import Config

        return boto3.client(
            "s3",
            endpoint_url=self.endpoint,
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            region_name=self.region,
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "virtual"},
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def put(self, key: str, data: bytes, content_type: str, category: StorageCategory) -> StoredObject:
        self._client().put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return StoredObject(
            backend=self.name,
            key=key,
            content_type=content_type,
            size_bytes=len(data),
            category=category,
        )

    def signed_url(self, key: str, expires_in: int, resource_type: str = "raw") -> str | None:
        return self._client().generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=expires_in,
        )

    def get_bytes(self, key: str) -> bytes:
        resp = self._client().get_object(Bucket=self.bucket, Key=key)
        return resp["Body"].read()

    def delete(self, key: str) -> None:
        self._client().delete_object(Bucket=self.bucket, Key=key)


# Backward-compatible alias for any callers referencing the old name
CloudflareR2Adapter = S3CompatibleStorageAdapter


class StorageRouter:
    """Routes images and documents to their best-fit private storage backend."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def _build_adapter(self, backend: str) -> BaseStorageAdapter:
        if backend == "local":
            return LocalPrivateStorageAdapter(self.settings.local_storage_path)
        if backend == "cloudinary":
            return CloudinaryAuthenticatedAdapter(self.settings)
        if backend == "b2":
            return S3CompatibleStorageAdapter.for_b2(self.settings)
        if backend in {"r2", "s3"}:
            return S3CompatibleStorageAdapter.for_r2(self.settings, backend_name=backend)
        raise RuntimeError(f"Storage backend '{backend}' is not implemented.")

    def adapter_for(self, category: StorageCategory) -> BaseStorageAdapter:
        target = (
            self.settings.image_storage_backend
            if category == "image"
            else self.settings.document_storage_backend
        )
        return self._build_adapter(target)

    def store_image(self, raw: bytes, namespace: str = "waste") -> StoredObject:
        clean = validate_and_sanitize_image(raw, self.settings)
        key = f"{namespace}/{uuid4().hex}.{clean.extension}"
        return self.adapter_for("image").put(key, clean.data, clean.content_type, "image")

    def store_document(
        self,
        raw: bytes,
        declared_content_type: str | None = None,
        namespace: str = "evidence",
    ) -> StoredObject:
        clean = validate_document_upload(raw, declared_content_type, self.settings)
        key = f"{namespace}/{uuid4().hex}.{clean.extension}"
        return self.adapter_for("document").put(key, clean.data, clean.content_type, "document")

    def status_summary(self) -> dict[str, str]:
        return {
            "image_backend": self.settings.image_storage_backend,
            "document_backend": self.settings.document_storage_backend,
        }
