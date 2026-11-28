"""Append-only audit log service and localized API error helper."""

import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.core import AuditLog


def api_error(status_code: int, code: str, message_ar: str, message_en: str) -> HTTPException:
    """Build a consistent bilingual error response."""
    return HTTPException(
        status_code=status_code,
        detail={
            "code": code,
            "message_ar": message_ar,
            "message_en": message_en,
        },
    )


def write_audit_log(
    db: Session,
    *,
    tenant_id: str,
    actor_id: str,
    action: str,
    entity_type: str,
    entity_id: str,
    reason: str | None = None,
    payload: dict[str, Any] | None = None,
) -> AuditLog:
    """Insert an immutable audit trail record inside the active DB transaction."""
    entry = AuditLog(
        tenant_id=tenant_id,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        reason=reason,
        payload_json=json.dumps(payload or {}, ensure_ascii=False, default=str),
    )
    db.add(entry)
    return entry
