"""Argon2 password hashing, JWT tokens, and FastAPI RBAC dependencies."""

from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, Header
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.core import User
from app.services.audit import api_error

_ph = PasswordHasher()


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def create_access_token(user: User) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user.id,
        "tenant_id": user.tenant_id,
        "role": user.role,
        "exp": now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        "iat": now,
    }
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


def get_current_user(
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(default=None),
    authorization: str | None = Header(default=None),
) -> User:
    token = access_token
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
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
    return user


def require_roles(*allowed_roles: str) -> Callable[[User], User]:
    """Dependency enforcing role-based access control."""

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
