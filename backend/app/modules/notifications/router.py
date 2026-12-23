"""Ownership-scoped in-app notifications API (no client-side notification creation)."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, select, update
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import AuthenticatedUser, get_current_user
from app.modules.notifications.models import Notification

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


def create_notification(
    db: Session,
    *,
    recipient_user_id: UUID,
    notification_type: str,
    title: str,
    message: str,
    related_resource_type: str | None = None,
    related_resource_id: str | None = None,
) -> Notification:
    """Create a notification inside the caller's authoritative DB transaction."""
    row = Notification(
        recipient_user_id=recipient_user_id,
        notification_type=notification_type[:64],
        title=title[:160],
        message=message,
        related_resource_type=related_resource_type[:64] if related_resource_type else None,
        related_resource_id=related_resource_id[:120] if related_resource_id else None,
    )
    db.add(row)
    return row


def _serialize(n: Notification) -> dict:
    return {
        "id": str(n.id),
        "notification_type": n.notification_type,
        "title": n.title,
        "message": n.message,
        "related_resource_type": n.related_resource_type,
        "related_resource_id": n.related_resource_id,
        "read_at": n.read_at.isoformat() if n.read_at else None,
        "created_at": n.created_at.isoformat() if n.created_at else None,
    }


def _unread_count_for(db: Session, user_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count(Notification.id)).where(
                Notification.recipient_user_id == user_id,
                Notification.read_at.is_(None),
            )
        ).scalar()
        or 0
    )


@router.get("")
def list_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=100),
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    stmt = (
        select(Notification)
        .where(Notification.recipient_user_id == actor.id)
        .order_by(desc(Notification.created_at))
        .limit(limit)
    )
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = db.execute(stmt).scalars().all()
    return {
        "items": [_serialize(n) for n in rows],
        "unread_count": _unread_count_for(db, actor.id),
    }


@router.get("/unread-count")
def get_unread_count(
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return {"unread_count": _unread_count_for(db, actor.id)}


@router.post("/{notification_id}/read")
def mark_notification_read(
    notification_id: UUID,
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    row = db.get(Notification, notification_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    if row.recipient_user_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You may only manage your own notifications.",
        )
    if row.read_at is None:
        row.read_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(row)
    return {
        "item": _serialize(row),
        "unread_count": _unread_count_for(db, actor.id),
    }


@router.post("/read-all")
def mark_all_notifications_read(
    actor: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    now = datetime.now(timezone.utc)
    result = db.execute(
        update(Notification)
        .where(
            Notification.recipient_user_id == actor.id,
            Notification.read_at.is_(None),
        )
        .values(read_at=now)
    )
    db.commit()
    return {
        "updated_count": int(result.rowcount or 0),
        "unread_count": 0,
    }
