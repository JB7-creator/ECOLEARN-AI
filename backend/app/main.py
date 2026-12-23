"""EcoLearn AI FastAPI application entrypoint (Sprint 0 hardened core)."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.database import check_db_health, warm_connection_pool
from app.core.storage import StorageRouter
from app.modules.ai.router import router as ai_router
from app.modules.analytics.router import router as analytics_router
from app.modules.auth.router import router as auth_router
from app.modules.carbon.router import router as carbon_router
from app.modules.challenges.router import router as challenges_router
from app.modules.education.router import router as education_router
from app.modules.notifications.router import router as notifications_router
from app.modules.reporting.router import router as reporting_router
from app.modules.resources.router import router as resources_router
from app.modules.student.router import router as student_router
from app.modules.waste.router import router as waste_router
from app.services.ai_gateway import AIGateway
from app.services.waste_cv import WasteCVService


def _init_sentry(dsn: str, traces_sample_rate: float, environment: str) -> None:
    if not dsn:
        return
    try:
        import sentry_sdk

        sentry_sdk.init(
            dsn=dsn,
            environment=environment,
            traces_sample_rate=traces_sample_rate,
            send_default_pii=False,
        )
    except ImportError:
        pass


def _error_body(code: str, message: str, detail: Any, request: Request) -> dict[str, Any]:
    return {
        "code": code,
        "message": message,
        "detail": detail,
        "request_id": getattr(request.state, "request_id", None),
    }


def _model_artifact_status(path_str: str) -> str:
    return "ready" if Path(path_str).is_file() else "unavailable"


def create_app() -> FastAPI:
    settings = get_settings()
    _init_sentry(settings.sentry_dsn, settings.sentry_traces_sample_rate, settings.app_env)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.ai_gateway = AIGateway(settings=settings)
        app.state.storage_router = StorageRouter(settings=settings)
        waste_cv = WasteCVService(settings=settings)
        waste_cv.load()
        app.state.waste_cv = waste_cv
        # Pay the remote-database TLS handshake once at startup, not during
        # the first user's signup/sign-in (see app.core.database docs).
        app.state.db_pool_warm = warm_connection_pool()
        yield

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    @app.middleware("http")
    async def request_context_and_security_headers(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or f"req_{uuid4().hex[:16]}"
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            409: "CONFLICT",
            413: "PAYLOAD_TOO_LARGE",
            422: "VALIDATION_ERROR",
            429: "RATE_LIMITED",
            503: "SERVICE_UNAVAILABLE",
        }
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_body(
                code=code_map.get(exc.status_code, f"HTTP_{exc.status_code}"),
                message=str(exc.detail),
                detail=None,
                request=request,
            ),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=422,
            content=_error_body(
                code="VALIDATION_ERROR",
                message="Request validation failed.",
                detail=exc.errors(),
                request=request,
            ),
        )

    @app.get("/api/health", tags=["health"])
    def health_check(request: Request) -> dict[str, Any]:
        db_ok, db_detail = check_db_health()
        storage: StorageRouter = request.app.state.storage_router
        gateway: AIGateway = request.app.state.ai_gateway
        waste_cv: WasteCVService = request.app.state.waste_cv
        return {
            "status": "ok" if db_ok else "degraded",
            "env": settings.app_env,
            "demo_mode": settings.demo_mode,
            "db": {"ok": db_ok, "detail": db_detail},
            "storage": storage.status_summary(),
            "ai_gateway_enabled": settings.ai_gateway_enabled,
            "active_ai_routes": gateway.status_summary()["active_routes"],
            "waste_model_status": waste_cv.status,
            "waste_model_version": waste_cv.model_version,
            "forecast_model_status": _model_artifact_status(settings.resource_model_path),
        }

    app.include_router(ai_router)
    app.include_router(auth_router)
    app.include_router(education_router)
    app.include_router(waste_router)
    app.include_router(resources_router)
    app.include_router(carbon_router)
    app.include_router(challenges_router)
    app.include_router(notifications_router)
    app.include_router(student_router)
    app.include_router(analytics_router)
    app.include_router(reporting_router)

    return app


app = create_app()
