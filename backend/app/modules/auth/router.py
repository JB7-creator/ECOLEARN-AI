"""Auth profile, Admin user/audit management & Org endpoints."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy import and_, desc, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import (
    AuthenticatedUser,
    Role,
    bearer_scheme,
    get_current_user,
    require_roles,
    verify_access_token,
)
from app.modules.auth.models import AuditLog, Building, Department, Institution, User

router = APIRouter(tags=["auth-admin-org"])

# Roles a person may choose for their own account during onboarding (MVP phase).
# 'admin' is deliberately excluded: administrator accounts are provisioned by
# the institution through the controlled bootstrap/ops path (ADR-001), never
# through signup metadata, OAuth, or the self-selection endpoint.
SELF_SELECTABLE_ROLES: frozenset[Role] = frozenset(
    {Role.STUDENT, Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.MANAGEMENT}
)
SELF_SELECTION_AUDIT_ACTION = "auth.role.self_selected"
ADMIN_USER_UPDATE_ACTION = "admin.user.updated"


class UserPatchRequest(BaseModel):
    role: Role | None = None
    is_active: bool | None = None
    full_name: str | None = Field(default=None, max_length=180)
    reason: str | None = Field(default=None, max_length=300)


class OrgCreateRequest(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=160)
    department_id: UUID | None = None


def _profile_payload(
    user: User,
    *,
    provisioned: bool,
    role_selection_pending: bool = False,
) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "is_active": user.is_active,
        "auth_provider": user.auth_provider,
        "institution_id": str(user.institution_id) if user.institution_id else None,
        "provisioned": provisioned,
        "role_selection_pending": role_selection_pending,
    }


def _role_onboarding_locked(db: Session, user_id: UUID) -> bool:
    """True once the user's role was set by self-selection or an administrator.

    Keeps the one-time onboarding role choice from re-opening after the role
    lifecycle has been managed (e.g. an admin later demoted the user to student):
    from that point on, role changes belong to administrators, not the user."""
    lock = db.execute(
        select(AuditLog.id)
        .where(
            or_(
                and_(
                    AuditLog.action == SELF_SELECTION_AUDIT_ACTION,
                    AuditLog.actor_user_id == user_id,
                ),
                and_(
                    AuditLog.action == ADMIN_USER_UPDATE_ACTION,
                    AuditLog.entity_type == "user",
                    AuditLog.entity_id == str(user_id),
                ),
            )
        )
        .limit(1)
    ).first()
    return lock is not None


def _role_selection_pending(
    db: Session,
    *,
    user: User,
    requested_role: str | None,
) -> bool:
    """Onboarding role choice is still open for accounts that hold the default
    student role without an explicit signup choice (OAuth signups), provided no
    self-selection or administrator-managed role change has happened yet."""
    if user.role != Role.STUDENT.value or requested_role is not None:
        return False
    return not _role_onboarding_locked(db, user.id)


@router.post("/api/auth/bootstrap", status_code=status.HTTP_200_OK)
def bootstrap_authenticated_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Provision or fetch public.users row on first Supabase Auth / OIDC login.

    Security guarantee:
    - NEVER trusts client-supplied role or JWT user_metadata.role.
    - New accounts ALWAYS start as 'student' (least privilege).
    - Deactivated accounts (is_active=false) remain blocked (HTTP 401).
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    claims = verify_access_token(credentials.credentials, settings)
    subject = str(claims.get("sub") or "").strip()
    email = str(claims.get("email") or "").strip().lower()
    if not subject or not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing required sub/email claims.",
        )

    user_meta = claims.get("user_metadata") if isinstance(claims.get("user_metadata"), dict) else {}
    full_name = str(user_meta.get("full_name") or user_meta.get("name") or "").strip()[:180]
    # MVP onboarding: a self-selectable workspace role may be requested through
    # signup metadata. Anything absent, invalid, or privileged falls back to
    # least-privilege 'student' — client metadata can never mint an admin.
    requested_role_raw = str(user_meta.get("requested_role") or "").strip().lower()
    requested_role = (
        requested_role_raw if requested_role_raw in {r.value for r in SELF_SELECTABLE_ROLES} else None
    )

    # 1. Existing user bound to this exact IdP subject
    user = db.execute(
        select(User).where(
            User.auth_provider == settings.auth_provider,
            User.auth_subject == subject,
        )
    ).scalar_one_or_none()

    if user is not None:
        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is deactivated.")
        return _profile_payload(
            user,
            provisioned=False,
            role_selection_pending=_role_selection_pending(db, user=user, requested_role=requested_role),
        )

    # 2. One-time binding for pre-seeded bootstrap admin email (only if still unbound)
    placeholder_match = db.execute(
        select(User).where(
            func.lower(User.email) == email,
            User.auth_subject == "bootstrap-admin",
        )
    ).scalar_one_or_none()

    if placeholder_match is not None:
        placeholder_match.auth_provider = settings.auth_provider
        placeholder_match.auth_subject = subject
        if full_name and not placeholder_match.full_name:
            placeholder_match.full_name = full_name
        log_audit(
            db,
            actor_user_id=placeholder_match.id,
            action="auth.bootstrap_admin.bound",
            entity_type="user",
            entity_id=str(placeholder_match.id),
            after_state={"auth_provider": settings.auth_provider, "role": placeholder_match.role},
            request_id=getattr(request.state, "request_id", None),
        )
        db.commit()
        db.refresh(placeholder_match)
        return _profile_payload(placeholder_match, provisioned=True)

    # 3. Conflict check if email already exists under another subject
    email_taken = db.execute(select(User).where(func.lower(User.email) == email)).scalar_one_or_none()
    if email_taken is not None:
        if (
            email_taken.auth_provider == settings.auth_provider
            and email_taken.auth_subject == subject
        ):
            # Same identity raced past step 1 (the concurrent winner committed
            # between our two SELECTs). Return the provisioned profile instead
            # of a false "different identity" conflict.
            if not email_taken.is_active:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is deactivated."
                )
            return _profile_payload(
                email_taken,
                provisioned=False,
                role_selection_pending=_role_selection_pending(
                    db, user=email_taken, requested_role=requested_role
                ),
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email is already linked to a different sign-in identity.",
        )

    # 4. Provision with the requested non-privileged role, or 'student' default
    inst = db.execute(select(Institution).limit(1)).scalar_one_or_none()
    new_user = User(
        institution_id=inst.id if inst is not None else None,
        auth_provider=settings.auth_provider,
        auth_subject=subject,
        email=email,
        full_name=full_name or email.split("@")[0].replace(".", " ").title(),
        role=requested_role or Role.STUDENT.value,
        is_active=True,
    )
    db.add(new_user)
    try:
        db.flush()
    except IntegrityError:
        # Concurrent bootstrap for the same identity (double-fired auth event,
        # two tabs, retried request): another worker inserted the profile first.
        # Idempotent recovery — re-read the winner instead of a 500.
        db.rollback()
        race_winner = db.execute(
            select(User).where(
                User.auth_provider == settings.auth_provider,
                User.auth_subject == subject,
            )
        ).scalar_one_or_none()
        if race_winner is None:
            raise
        if not race_winner.is_active:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is deactivated.")
        return _profile_payload(
            race_winner,
            provisioned=False,
            role_selection_pending=_role_selection_pending(
                db, user=race_winner, requested_role=requested_role
            ),
        )
    log_audit(
        db,
        actor_user_id=new_user.id,
        action="auth.user.provisioned",
        entity_type="user",
        entity_id=str(new_user.id),
        after_state={
            "role": new_user.role,
            "requested_role": requested_role_raw or None,
            "auth_provider": settings.auth_provider,
        },
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(new_user)
    return _profile_payload(
        new_user,
        provisioned=True,
        role_selection_pending=_role_selection_pending(db, user=new_user, requested_role=requested_role),
    )


@router.get("/api/auth/me")
def get_me(
    user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    db_user = db.get(User, user.id)
    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": db_user.full_name if db_user is not None else "",
        "role": user.role.value,
        "is_active": user.is_active,
        "auth_provider": user.auth_provider,
        "institution_id": str(user.institution_id) if user.institution_id else None,
    }


class SelfProfilePatchRequest(BaseModel):
    full_name: str = Field(min_length=1, max_length=180)


@router.patch("/api/auth/me")
def update_my_profile(
    payload: SelfProfilePatchRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Controlled self-service profile update: allows editing ONLY full_name.

    Users can NEVER alter role, email, id, institution_id, or is_active through
    this endpoint. Changes are recorded in the append-only audit log.
    """
    cleaned_name = " ".join(payload.full_name.split()).strip()
    if not cleaned_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Full name cannot be blank.",
        )
    if len(cleaned_name) > 180:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Full name must be 180 characters or fewer.",
        )

    target = db.get(User, actor.id)
    if target is None or not target.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is deactivated.")

    before = {"full_name": target.full_name}
    target.full_name = cleaned_name
    log_audit(
        db,
        actor_user_id=actor.id,
        action="auth.profile.updated",
        entity_type="user",
        entity_id=str(target.id),
        before_state=before,
        after_state={"full_name": target.full_name},
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(target)
    return {
        "id": str(target.id),
        "email": target.email,
        "full_name": target.full_name,
        "role": target.role,
        "is_active": target.is_active,
        "auth_provider": target.auth_provider,
        "institution_id": str(target.institution_id) if target.institution_id else None,
    }


class RoleSelectionRequest(BaseModel):
    role: Role


@router.post("/api/auth/select-role")
def select_workspace_role(
    payload: RoleSelectionRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """One-time self-selection of a non-privileged workspace role during onboarding.

    Security guarantees:
    - 'admin' can never be self-selected; administrator accounts are provisioned
      by the institution through the controlled bootstrap/ops path.
    - Only available while the account still holds the unselected default role
      ('student') and no prior self-selection or administrator-managed update exists.
    - The change is committed together with an immutable audit record.
    """
    if payload.role == Role.ADMIN or payload.role not in SELF_SELECTABLE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator accounts are provisioned by the institution and cannot be self-selected.",
        )

    target = db.get(User, actor.id)
    if target is None or not target.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is deactivated.")

    if target.role != Role.STUDENT.value or _role_onboarding_locked(db, target.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Your workspace role is already set. Ask an administrator to change it.",
        )

    before_role = target.role
    target.role = payload.role.value
    log_audit(
        db,
        actor_user_id=target.id,
        action=SELF_SELECTION_AUDIT_ACTION,
        entity_type="user",
        entity_id=str(target.id),
        before_state={"role": before_role},
        after_state={"role": target.role, "source": "onboarding_self_selection"},
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(target)
    return {
        "id": str(target.id),
        "email": target.email,
        "role": target.role,
        "is_active": target.is_active,
        "role_selection_pending": False,
    }


@router.get("/api/admin/users")
def list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    total = db.query(User).count()
    rows = (
        db.execute(select(User).order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size))
        .scalars()
        .all()
    )
    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "items": [
            {
                "id": str(u.id),
                "email": u.email,
                "full_name": u.full_name,
                "role": u.role,
                "is_active": u.is_active,
                "auth_provider": u.auth_provider,
            }
            for u in rows
        ],
    }


@router.patch("/api/admin/users/{user_id}")
def update_user(
    user_id: UUID,
    payload: UserPatchRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    before = {"role": target.role, "is_active": target.is_active, "full_name": target.full_name}
    if payload.role is not None:
        target.role = payload.role.value
    if payload.is_active is not None:
        target.is_active = payload.is_active
    if payload.full_name is not None:
        target.full_name = payload.full_name

    log_audit(
        db,
        actor_user_id=actor.id,
        action="admin.user.updated",
        entity_type="user",
        entity_id=str(target.id),
        before_state=before,
        after_state={
            "role": target.role,
            "is_active": target.is_active,
            "full_name": target.full_name,
            "reason": (payload.reason or "").strip() or None,
        },
        request_id=getattr(request.state, "request_id", None),
    )
    db.commit()
    db.refresh(target)
    return {"id": str(target.id), "email": target.email, "role": target.role, "is_active": target.is_active}


@router.get("/api/admin/audit-logs")
def list_audit_logs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    _: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    total = db.query(AuditLog).count()
    rows = (
        db.execute(
            select(AuditLog).order_by(desc(AuditLog.created_at)).offset((page - 1) * page_size).limit(page_size)
        )
        .scalars()
        .all()
    )
    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "items": [
            {
                "id": str(a.id),
                "actor_user_id": str(a.actor_user_id) if a.actor_user_id else None,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "before": a.before_json,
                "after": a.after_json,
                "request_id": a.request_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ],
    }


@router.get("/api/org/buildings")
def list_buildings(
    _: AuthenticatedUser = Depends(
        require_roles(Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(Building).order_by(Building.name)).scalars().all()
    return [{"id": str(b.id), "code": b.code, "name": b.name} for b in rows]


@router.post("/api/org/buildings", status_code=status.HTTP_201_CREATED)
def create_building(
    payload: OrgCreateRequest,
    actor: AuthenticatedUser = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
) -> dict:
    inst = db.execute(select(Institution).limit(1)).scalar_one_or_none()
    if inst is None:
        raise HTTPException(status_code=400, detail="No institution configured; run seed.py first.")
    b = Building(
        institution_id=inst.id,
        code=payload.code.upper(),
        name=payload.name,
        department_id=payload.department_id,
    )
    db.add(b)
    log_audit(
        db,
        actor_user_id=actor.id,
        action="org.building.created",
        entity_type="building",
        entity_id=b.code,
        after_state={"code": b.code, "name": b.name},
    )
    db.commit()
    db.refresh(b)
    return {"id": str(b.id), "code": b.code, "name": b.name}


@router.get("/api/org/departments")
def list_departments(
    _: AuthenticatedUser = Depends(
        require_roles(Role.EDUCATOR, Role.WASTE_STAFF, Role.FACILITIES_STAFF, Role.MANAGEMENT, Role.ADMIN)
    ),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(Department).order_by(Department.name)).scalars().all()
    return [{"id": str(d.id), "code": d.code, "name": d.name} for d in rows]
