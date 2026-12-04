"""Authentication, session refresh, password reset, and granular staff management endpoints."""

import json

from fastapi import APIRouter, Depends, Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.core import Tenant, TenantSettings, User
from app.models.finance import Shift
from app.permissions import ALL_PERMISSIONS, default_permissions_for_role, parse_permissions_json
from app.schemas.auth import (
    AuthResponse,
    ChangePasswordRequest,
    LoginRequest,
    ShiftSummaryBrief,
    TenantInfoOut,
    UserCreate,
    UserOut,
    UserUpdate,
)
from app.security import (
    check_login_rate_limit,
    clear_failed_logins,
    create_access_token,
    effective_tenant_id,
    get_current_user,
    hash_password,
    is_weak_default_password,
    record_failed_login,
    require_permission,
    verify_password,
)
from app.services.audit import api_error, write_audit_log

router = APIRouter(prefix="/api/v1", tags=["auth"])


def _reject_weak_password(password: str) -> None:
    """Block the well-known demo passwords from being (re)used on production deployments."""
    if get_settings().is_production and is_weak_default_password(password):
        raise api_error(
            400,
            "WEAK_PASSWORD",
            "كلمة المرور دي تجريبية ومعروفة، اختر كلمة مرور أقوى",
            "This is a well-known demo password; choose a stronger password",
        )


def serialize_user(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        tenant_id=effective_tenant_id(user),
        name=user.name,
        username=user.username,
        email=user.email,
        role=user.role,
        permissions=parse_permissions_json(user.permissions_json, user.role),
        is_active=user.is_active,
        created_at=user.created_at,
    )


def serialize_tenant_info(db: Session, tenant: Tenant) -> TenantInfoOut:
    ts = db.scalar(select(TenantSettings).where(TenantSettings.tenant_id == tenant.id))
    return TenantInfoOut(
        id=tenant.id,
        name=tenant.name,
        currency=ts.currency if ts else tenant.currency,
        currency_symbol=ts.currency_symbol if ts else "ج.م",
        timezone=ts.timezone if ts else "Africa/Cairo",
        rounding_minutes=tenant.rounding_minutes,
        round_to_nearest_5=ts.round_to_nearest_5 if ts else False,
        discount_enabled=ts.discount_enabled if ts else True,
        service_enabled=ts.service_enabled if ts else False,
        service_type=ts.service_type if ts else "PERCENTAGE",
        service_value=ts.service_value if ts else 0,
        print_enabled=ts.print_enabled if ts else True,
        paper_size=ts.paper_size if ts else "80MM",
        auto_print=ts.auto_print if ts else False,
        receipt_header=ts.receipt_header if ts else tenant.name,
        receipt_footer=ts.receipt_footer if ts else None,
    )


def _get_open_shift_brief(db: Session, user: User) -> ShiftSummaryBrief | None:
    tid = effective_tenant_id(user)
    shift = db.scalar(
        select(Shift).where(
            Shift.tenant_id == tid,
            Shift.cashier_id == user.id,
            Shift.status == "open",
        )
    )
    if not shift:
        return None
    return ShiftSummaryBrief(
        id=shift.id,
        opened_at=shift.opened_at,
        opening_float=shift.opening_float,
        status=shift.status,
    )


def _set_auth_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )


def _hashed_strong(password: str) -> str:
    _reject_weak_password(password)
    return hash_password(password)


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    ident = payload.username.strip()
    check_login_rate_limit(ident.lower())

    user = db.scalar(
        select(User).where(or_(User.username == ident, User.email == ident))
    )
    demo_password_blocked = get_settings().is_production and is_weak_default_password(payload.password)
    if not user or demo_password_blocked or not verify_password(payload.password, user.password_hash):
        record_failed_login(ident.lower())
        raise api_error(
            401,
            "INVALID_CREDENTIALS",
            "اسم المستخدم أو كلمة المرور غير صحيحة",
            "Invalid username or password",
        )
    if not user.is_active:
        raise api_error(
            403,
            "USER_DISABLED",
            "هذا الحساب معطل حالياً",
            "This user account is disabled",
        )

    clear_failed_logins(ident.lower())
    tenant = db.get(Tenant, user.tenant_id)
    token = create_access_token(user)
    _set_auth_cookie(response, token)
    return AuthResponse(
        access_token=token,
        user=serialize_user(user),
        tenant=serialize_tenant_info(db, tenant),
        active_shift=_get_open_shift_brief(db, user),
        impersonating=False,
    )


@router.post("/auth/refresh", response_model=AuthResponse)
def refresh_token(
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuthResponse:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    imp = getattr(user, "impersonated_by", None)
    token = create_access_token(user, tenant_id_override=tid, impersonated_by=imp)
    _set_auth_cookie(response, token)
    return AuthResponse(
        access_token=token,
        user=serialize_user(user),
        tenant=serialize_tenant_info(db, tenant),
        active_shift=_get_open_shift_brief(db, user),
        impersonating=bool(imp),
    )


@router.post("/auth/logout")
def logout(response: Response) -> dict[str, str]:
    response.delete_cookie(key="access_token", path="/")
    return {"status": "logged_out"}


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if not verify_password(payload.current_password, user.password_hash):
        raise api_error(
            400,
            "INVALID_CURRENT_PASSWORD",
            "كلمة المرور الحالية غير صحيحة",
            "Current password is incorrect",
        )
    _reject_weak_password(payload.new_password)
    user.password_hash = hash_password(payload.new_password)
    user.token_version = (user.token_version or 1) + 1
    write_audit_log(
        db,
        tenant_id=effective_tenant_id(user),
        actor_id=user.id,
        action="password_changed",
        entity_type="user",
        entity_id=user.id,
        payload={"token_version": user.token_version},
    )
    db.commit()
    response.delete_cookie(key="access_token", path="/")
    return {"status": "password_changed"}


@router.get("/auth/me", response_model=AuthResponse)
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> AuthResponse:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    imp = getattr(user, "impersonated_by", None)
    return AuthResponse(
        access_token="",
        user=serialize_user(user),
        tenant=serialize_tenant_info(db, tenant),
        active_shift=_get_open_shift_brief(db, user),
        impersonating=bool(imp),
    )


@router.get("/users", response_model=list[UserOut])
def list_users(
    user: User = Depends(require_permission("staff")),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(
        select(User).where(User.tenant_id == tid, User.role != "super_admin").order_by(User.created_at)
    ).all()
    return [serialize_user(r) for r in rows]


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    user: User = Depends(require_permission("staff")),
    db: Session = Depends(get_db),
) -> UserOut:
    if payload.role == "super_admin":
        raise api_error(403, "FORBIDDEN", "لا يمكن إنشاء مدير منصة من حساب المحل", "Cannot create super_admin user")

    tid = effective_tenant_id(user)
    exists = db.scalar(
        select(User).where(User.tenant_id == tid, User.username == payload.username.strip())
    )
    if exists:
        raise api_error(
            409,
            "USERNAME_EXISTS",
            "اسم المستخدم مستخدم بالفعل",
            "Username already exists",
        )

    perms = (
        [p for p in payload.permissions if p in ALL_PERMISSIONS]
        if payload.permissions is not None
        else default_permissions_for_role(payload.role)
    )
    new_user = User(
        tenant_id=tid,
        name=payload.name.strip(),
        username=payload.username.strip(),
        email=payload.email.strip() if payload.email else None,
        password_hash=_hashed_strong(payload.password),
        role=payload.role,
        permissions_json=json.dumps(perms),
    )
    db.add(new_user)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="user_created",
        entity_type="user",
        entity_id=new_user.id,
        payload={"username": new_user.username, "role": new_user.role, "permissions": perms},
    )
    db.commit()
    db.refresh(new_user)
    return serialize_user(new_user)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    payload: UserUpdate,
    user: User = Depends(require_permission("staff")),
    db: Session = Depends(get_db),
) -> UserOut:
    tid = effective_tenant_id(user)
    target = db.scalar(select(User).where(User.id == user_id, User.tenant_id == tid))
    if not target:
        raise api_error(404, "USER_NOT_FOUND", "المستخدم غير موجود", "User not found")
    changes: dict = {}
    if payload.name is not None:
        target.name = payload.name.strip()
        changes["name"] = target.name
    if payload.email is not None:
        target.email = payload.email.strip() or None
        changes["email"] = target.email
    if payload.role is not None:
        if payload.role == "super_admin":
            raise api_error(403, "FORBIDDEN", "غير مسموح", "Cannot assign super_admin")
        target.role = payload.role
        changes["role"] = target.role
        if payload.permissions is None:
            target.permissions_json = json.dumps(default_permissions_for_role(payload.role))
    if payload.permissions is not None:
        clean_perms = [p for p in payload.permissions if p in ALL_PERMISSIONS]
        target.permissions_json = json.dumps(clean_perms)
        changes["permissions"] = clean_perms
    if payload.is_active is not None:
        if target.id == user.id and not payload.is_active:
            raise api_error(400, "CANNOT_DISABLE_SELF", "لا يمكنك تعطيل حسابك الحالي", "Cannot disable your own account")
        target.is_active = payload.is_active
        changes["is_active"] = target.is_active
    if payload.password is not None:
        _reject_weak_password(payload.password)
        target.password_hash = hash_password(payload.password)
        target.token_version = (target.token_version or 1) + 1
        changes["password_changed"] = True

    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="user_updated",
        entity_type="user",
        entity_id=target.id,
        payload=changes,
    )
    db.commit()
    db.refresh(target)
    return serialize_user(target)


@router.delete("/users/{user_id}", status_code=204)
def delete_user(
    user_id: str,
    user: User = Depends(require_permission("staff")),
    db: Session = Depends(get_db),
) -> None:
    tid = effective_tenant_id(user)
    target = db.scalar(select(User).where(User.id == user_id, User.tenant_id == tid))
    if not target:
        raise api_error(404, "USER_NOT_FOUND", "المستخدم غير موجود", "User not found")
    if target.id == user.id or target.role in ("owner", "super_admin"):
        raise api_error(400, "CANNOT_DELETE_OWNER", "لا يمكن حذف المالك أو الحساب الحالي", "Cannot delete owner or active user")
    target.is_active = False
    target.token_version = (target.token_version or 1) + 1
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="user_deactivated",
        entity_type="user",
        entity_id=target.id,
    )
    db.commit()
