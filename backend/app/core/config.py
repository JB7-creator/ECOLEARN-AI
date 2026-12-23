"""Application settings with fail-fast production security validation."""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

StorageBackend = Literal["cloudinary", "b2", "r2", "s3", "supabase", "local"]
AuthProviderKind = Literal["supabase", "oidc", "local_dev"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Runtime mode
    app_env: Literal["development", "test", "staging", "production"] = "development"
    demo_mode: bool = False
    app_name: str = "EcoLearn AI API"
    app_version: str = "0.1.0"

    # CORS
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Database (Supabase PostgreSQL 16+ or local Docker PG via psycopg v3)
    database_url: str = "postgresql+psycopg://localhost:5432/ecolearn_db"

    # Authentication (ADR-001)
    auth_provider: AuthProviderKind = "supabase"
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = "CHANGE_ME_LOCAL_DEV_SECRET"
    auth_jwks_url: str = ""
    auth_jwt_audience: str = "authenticated"
    auth_jwt_issuer: str = ""
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60

    # Seeded bootstrap admin (used only by seed.py)
    first_admin_email: str = "admin@ecolearn.local"
    first_admin_password: str = "CHANGE_ME_DEV_ADMIN_PASSWORD"

    # Dual-tier private storage (ADR-002)
    image_storage_backend: StorageBackend = "local"
    document_storage_backend: StorageBackend = "local"
    local_storage_path: str = "./storage"
    max_upload_size_mb: int = 5
    max_doc_upload_size_mb: int = 15
    allowed_image_types: str = "image/jpeg,image/png,image/webp"
    allowed_doc_types: str = "application/pdf,text/csv,image/jpeg,image/png,image/webp"
    signed_url_ttl_seconds: int = 300

    # Cloudinary (authenticated signed delivery for images)
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    cloudinary_folder: str = "ecolearn/waste"

    # Backblaze B2 (Primary Tier 2 — 10 GB always free, NO credit card required, S3-compatible)
    b2_bucket: str = ""
    b2_endpoint_url: str = ""
    b2_region: str = ""
    b2_key_id: str = ""
    b2_application_key: str = ""

    # Optional Cloudflare R2 / generic S3-compatible alternative (requires card for R2 activation)
    r2_account_id: str = ""
    r2_bucket: str = ""
    r2_endpoint_url: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_region: str = "auto"

    # Fallback Supabase Storage bucket
    supabase_storage_bucket: str = "ecolearn-private"

    # Task-routed multi-provider AI gateway (ADR-003)
    ai_gateway_enabled: bool = True
    ai_request_timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    ai_circuit_cooldown_seconds: int = Field(default=60, ge=5, le=600)
    ai_pii_redaction_enabled: bool = True
    ai_allow_prototype_only_providers: bool = True

    ai_route_fast_json: str = "gemini,groq,openrouter"
    ai_route_rag_explain: str = "gemini,groq,openrouter"
    ai_route_deep_synthesis: str = "gemini,groq,openrouter"
    ai_route_vision_second_opinion: str = "gemini,nvidia,openrouter"

    # Resilience guardrails (bounded failover, transient retries, circuit threshold)
    ai_failover_budget_seconds: float = Field(default=30.0, gt=0, le=300)
    ai_transient_retry_attempts: int = Field(default=1, ge=0, le=5)
    ai_circuit_failure_threshold: int = Field(default=1, ge=1, le=10)

    # AI governance: per-role daily request limits (Africa/Nairobi day), response cache, price estimates
    ai_rate_limits_enabled: bool = True
    ai_daily_limit_student: int = Field(default=20, ge=1, le=1000)
    ai_daily_limit_educator: int = Field(default=30, ge=1, le=1000)
    ai_daily_limit_management: int = Field(default=10, ge=1, le=1000)
    ai_daily_limit_facilities_staff: int = Field(default=20, ge=1, le=1000)
    # waste_staff / admin / any unmapped role fall back to this limit
    ai_daily_limit_default: int = Field(default=5, ge=1, le=1000)
    ai_rate_limit_timezone: str = "Africa/Nairobi"
    ai_cache_enabled: bool = True
    ai_cache_default_ttl_seconds: int = Field(default=3600, ge=30, le=86400)
    # JSON: model -> [input_usd, output_usd] per 1,000,000 tokens. ESTIMATES for
    # observability dashboards only — never a billing source of truth.
    ai_price_usd_per_million_tokens: str = "{}"

    # Provider 1: Google Gemini (OpenAI-compatible endpoint)
    gemini_api_key: str = ""
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    gemini_model_fast: str = ""
    gemini_model_rag: str = ""
    gemini_model_synthesis: str = ""
    gemini_model_vision: str = ""

    # Provider 2: Groq (LPU ultra-low latency)
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_model_fast: str = ""
    groq_model_rag: str = ""

    # Provider 3: OpenRouter (aggregator + free router)
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model_fast: str = "openrouter/free"
    openrouter_model_rag: str = "openrouter/free"
    openrouter_model_synthesis: str = "openrouter/free"
    openrouter_model_vision: str = ""
    openrouter_app_url: str = "https://ecolearn-mnuc.tech"
    openrouter_app_title: str = "EcoLearn AI"

    # Provider 4: NVIDIA NIM (prototyping/non-commercial free tier)
    nvidia_api_key: str = ""
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_model_rag: str = ""
    nvidia_model_synthesis: str = ""
    nvidia_model_vision: str = ""

    # Provider 5: OpenCode (optional OpenAI-compatible proxy slot)
    opencode_api_key: str = ""
    opencode_base_url: str = ""
    opencode_model_default: str = ""

    # Evaluated primary ML models
    waste_model_path: str = "ml/waste/mobilenetv3_waste.pt"
    waste_labels_path: str = "ml/waste/labels.json"
    waste_preprocess_path: str = "ml/waste/preprocess_config.json"
    waste_confidence_review_threshold: float = 0.65
    waste_review_margin_threshold: float = 0.15

    resource_model_path: str = "ml/resources/resource_forecast_model.json"
    anomaly_min_history_days: int = 14
    forecast_min_history_days: int = 60

    # Observability (Sentry Student Tier)
    sentry_dsn: str = ""
    sentry_traces_sample_rate: float = 0.2

    @property
    def allowed_origins_list(self) -> list[str]:
        return [item.strip() for item in self.allowed_origins.split(",") if item.strip()]

    @property
    def allowed_image_types_set(self) -> set[str]:
        return {item.strip().lower() for item in self.allowed_image_types.split(",") if item.strip()}

    @property
    def allowed_doc_types_set(self) -> set[str]:
        return {item.strip().lower() for item in self.allowed_doc_types.split(",") if item.strip()}

    @property
    def effective_r2_endpoint(self) -> str:
        if self.r2_endpoint_url:
            url = self.r2_endpoint_url.strip()
            return url if url.startswith(("http://", "https://")) else f"https://{url}"
        if self.r2_account_id:
            return f"https://{self.r2_account_id}.r2.cloudflarestorage.com"
        return ""

    @property
    def effective_b2_endpoint(self) -> str:
        if self.b2_endpoint_url:
            url = self.b2_endpoint_url.strip()
            return url if url.startswith(("http://", "https://")) else f"https://{url}"
        if self.b2_region:
            return f"https://s3.{self.b2_region.strip()}.backblazeb2.com"
        return ""

    def route_for_task(self, task: str) -> list[str]:
        mapping = {
            "fast_route_json": self.ai_route_fast_json,
            "grounded_rag_explain": self.ai_route_rag_explain,
            "deep_reasoning_synthesis": self.ai_route_deep_synthesis,
            "vision_second_opinion": self.ai_route_vision_second_opinion,
        }
        raw = mapping.get(task, "")
        return [p.strip().lower() for p in raw.split(",") if p.strip()]

    def role_daily_limit(self, role: str) -> int:
        """Resolve the per-user daily AI request limit for a role (default fallback)."""
        normalized = (role or "").strip().lower()
        mapping = {
            "student": self.ai_daily_limit_student,
            "educator": self.ai_daily_limit_educator,
            "management": self.ai_daily_limit_management,
            "facilities_staff": self.ai_daily_limit_facilities_staff,
        }
        return mapping.get(normalized, self.ai_daily_limit_default)

    def ai_price_table(self) -> dict[str, tuple[float, float]]:
        """Parse AI_PRICE_USD_PER_MILLION_TOKENS JSON into {model: (input, output)}.

        Empty or malformed JSON (or malformed per-model entries) degrade safely
        to an empty table so cost estimation simply stores NULL. Values are
        ESTIMATES for observability only.
        """
        raw = (self.ai_price_usd_per_million_tokens or "").strip()
        if not raw:
            return {}
        try:
            parsed = json.loads(raw)
        except ValueError:
            return {}
        if not isinstance(parsed, dict):
            return {}
        table: dict[str, tuple[float, float]] = {}
        for model, prices in parsed.items():
            if isinstance(prices, (list, tuple)) and len(prices) == 2:
                try:
                    table[str(model)] = (float(prices[0]), float(prices[1]))
                except (TypeError, ValueError):
                    continue
        return table

    @model_validator(mode="after")
    def validate_runtime_security(self) -> "Settings":
        """Fail fast on insecure defaults outside development/test."""
        if self.app_env in {"development", "test"}:
            return self

        errors: list[str] = []
        if self.demo_mode:
            errors.append("DEMO_MODE must be false outside development/test.")
        if "CHANGE_ME" in self.database_url:
            errors.append("DATABASE_URL contains placeholder CHANGE_ME.")
        if not self.auth_jwks_url and (
            not self.supabase_jwt_secret or "CHANGE_ME" in self.supabase_jwt_secret
        ):
            errors.append("Set AUTH_JWKS_URL or a non-default SUPABASE_JWT_SECRET.")
        if "CHANGE_ME" in self.first_admin_password:
            errors.append("FIRST_ADMIN_PASSWORD contains placeholder CHANGE_ME.")
        if self.image_storage_backend == "cloudinary" and not (
            self.cloudinary_cloud_name and self.cloudinary_api_key and self.cloudinary_api_secret
        ):
            errors.append("Cloudinary credentials are required when IMAGE_STORAGE_BACKEND=cloudinary.")
        if self.document_storage_backend == "b2" and not (
            self.b2_bucket and self.effective_b2_endpoint and self.b2_key_id and self.b2_application_key
        ):
            errors.append(
                "Backblaze B2 credentials (B2_BUCKET, B2_ENDPOINT_URL/B2_REGION, B2_KEY_ID, B2_APPLICATION_KEY) "
                "are required when DOCUMENT_STORAGE_BACKEND=b2."
            )
        if self.document_storage_backend in {"r2", "s3"} and not (
            self.r2_bucket and self.effective_r2_endpoint and self.r2_access_key_id and self.r2_secret_access_key
        ):
            errors.append("R2/S3 credentials are required when DOCUMENT_STORAGE_BACKEND is r2/s3.")
        if self.ai_allow_prototype_only_providers:
            errors.append(
                "AI_ALLOW_PROTOTYPE_ONLY_PROVIDERS must be false outside development/test "
                "(prototype providers are disabled in production)."
            )
        if errors:
            raise ValueError("Insecure production configuration: " + " | ".join(errors))
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
