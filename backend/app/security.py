"""Argon2 password hashing, JWT tokens with token_version, login rate limiting, and 10-permission RBAC."""

import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from argon2 import PasswordHasher
from fastapi import Cookie, Depends, Header
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.core import User
from app.permissions import parse_permissions_json
from app.services.audit import api_error

_ph = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
_failed_attempts: dict[str, list[float]] = defaultdict(list)


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except Exception:  # VerifyMismatchError, InvalidHashError, VerificationError
        return False


# Well-known demo/sample passwords shipped with the seed data and docs. They are rejected at
# login (and when setting a new password) whenever APP_ENV=production.
WEAK_DEFAULT_PASSWORDS: frozenset[str] = frozenset(
    {"owner123", "manager123", "cashier123", "superadmin123", "ChangeMe123!", "admin123", "password"}
)


def is_weak_default_password(password: str) -> bool:
    return password.strip() in WEAK_DEFAULT_PASSWORDS


def check_login_rate_limit(key: str) -> None:
    now = time.monotonic()
    window = 300.0
    attempts = [ts for ts in _failed_attempts.get(key, []) if now - ts < window]
    _failed_attempts[key] = attempts
    if len(attempts) >= 15:
        raise api_error(
            429,
            "RATE_LIMITED",
            "تم تجاوز الحد المسموح لمحاولات تسجيل الدخول. حاول بعد قليل.",
            "Too many failed login attempts. Please wait a few minutes.",
        )


def record_failed_login(key: str) -> None:
    _failed_attempts[key].append(time.monotonic())


def clear_failed_logins(key: str) -> None:
    _failed_attempts.pop(key, None)


def create_access_token(
    user: User,
    *,
    tenant_id_override: str | None = None,
    impersonated_by: str | None = None,
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: dict = {
        "sub": user.id,
        "tenant_id": tenant_id_override or user.tenant_id,
        "role": user.role,
        "tv": user.token_version,
        "exp": now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        "iat": now,
    }
    if impersonated_by:
        payload["impersonated_by"] = impersonated_by
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError as exc:
        raise api_error(
            401,
            "INVALID_TOKEN",
            "انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً",
            "Session expired or invalid token",
        ) from exc


def get_current_user_with_claims(
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(default=None),
    authorization: str | None = Header(default=None),
) -> tuple[User, dict]:
    token: str | None = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    elif access_token:
        token = access_token
    if not token:
        raise api_error(
            401,
            "NOT_AUTHENTICATED",
            "يجب تسجيل الدخول أولاً",
            "Authentication required",
        )

    payload = decode_access_token(token)
    user_id = payload.get("sub")
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise api_error(
            401,
            "USER_INACTIVE",
            "الحساب غير موجود أو معطل",
            "User not found or inactive",
        )
    if payload.get("tv") is not None and payload.get("tv") != user.token_version:
        raise api_error(
            401,
            "TOKEN_REVOKED",
            "تم إنهاء الجلسة بعد تغيير كلمة المرور، يرجى تسجيل الدخول مجدداً",
            "Session ended due to password change",
        )
    return user, payload


def get_current_user(
    pair: tuple[User, dict] = Depends(get_current_user_with_claims),
) -> User:
    user, payload = pair
    # Attach effective tenant_id when impersonating without mutating DB row
    effective_tenant = payload.get("tenant_id")
    if effective_tenant and effective_tenant != user.tenant_id:
        user.effective_tenant_id = effective_tenant  # type: ignore[attr-defined]
    else:
        user.effective_tenant_id = user.tenant_id  # type: ignore[attr-defined]
    user.impersonated_by = payload.get("impersonated_by")  # type: ignore[attr-defined]
    return user


def effective_tenant_id(user: User) -> str:
    return getattr(user, "effective_tenant_id", user.tenant_id)


def user_has_permission(user: User, perm: str) -> bool:
    if user.role in ("owner", "admin", "super_admin"):
        return True
    return perm in parse_permissions_json(user.permissions_json, user.role)


def require_roles(*allowed_roles: str) -> Callable[[User], User]:
    """Dependency enforcing coarse role membership."""

    def _checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise api_error(
                403,
                "FORBIDDEN",
                "ليس لديك صلاحية لتنفيذ هذه العملية",
                f"Role '{user.role}' is not permitted to perform this action",
            )
        return user

    return _checker


def require_permission(perm: str) -> Callable[[User], User]:
    """Dependency enforcing one of the 10 granular PS-Cafe-Pro permissions."""

    def _checker(user: User = Depends(get_current_user)) -> User:
        if not user_has_permission(user, perm):
            raise api_error(
                403,
                "PERMISSION_DENIED",
                "ليس لديك الصلاحية المطلوبة لتنفيذ هذه العملية",
                f"Missing required permission: {perm}",
            )
        return user

    return _checker
