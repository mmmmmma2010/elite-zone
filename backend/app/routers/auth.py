"""Authentication, profile, and owner-only staff management endpoints."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models.core import Tenant, User
from app.models.finance import Shift
from app.schemas.auth import (
    AuthResponse,
    LoginRequest,
    ShiftSummaryBrief,
    TenantInfoOut,
    UserCreate,
    UserOut,
    UserUpdate,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)
from app.services.audit import api_error, write_audit_log

router = APIRouter(prefix="/api/v1", tags=["auth"])


def _get_open_shift_brief(db: Session, user: User) -> ShiftSummaryBrief | None:
    shift = db.scalar(
        select(Shift).where(
            Shift.tenant_id == user.tenant_id,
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


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    user = db.scalar(select(User).where(User.username == payload.username.strip()))
    if not user or not verify_password(payload.password, user.password_hash):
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

    tenant = db.get(Tenant, user.tenant_id)
    token = create_access_token(user)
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
    return AuthResponse(
        access_token=token,
        user=UserOut.model_validate(user),
        tenant=TenantInfoOut.model_validate(tenant),
        active_shift=_get_open_shift_brief(db, user),
    )


@router.post("/auth/logout")
def logout(response: Response) -> dict[str, str]:
    response.delete_cookie(key="access_token", path="/")
    return {"status": "logged_out"}


@router.get("/auth/me", response_model=AuthResponse)
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> AuthResponse:
    tenant = db.get(Tenant, user.tenant_id)
    return AuthResponse(
        access_token="",
        user=UserOut.model_validate(user),
        tenant=TenantInfoOut.model_validate(tenant),
        active_shift=_get_open_shift_brief(db, user),
    )


@router.get("/users", response_model=list[UserOut])
def list_users(
    user: User = Depends(require_roles("owner")),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    rows = db.scalars(select(User).where(User.tenant_id == user.tenant_id).order_by(User.created_at)).all()
    return [UserOut.model_validate(r) for r in rows]


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    user: User = Depends(require_roles("owner")),
    db: Session = Depends(get_db),
) -> UserOut:
    exists = db.scalar(
        select(User).where(User.tenant_id == user.tenant_id, User.username == payload.username.strip())
    )
    if exists:
        raise api_error(
            409,
            "USERNAME_EXISTS",
            "اسم المستخدم مستخدم بالفعل",
            "Username already exists",
        )
    new_user = User(
        tenant_id=user.tenant_id,
        name=payload.name.strip(),
        username=payload.username.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(new_user)
    db.flush()
    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="user_created",
        entity_type="user",
        entity_id=new_user.id,
        payload={"username": new_user.username, "role": new_user.role},
    )
    db.commit()
    db.refresh(new_user)
    return UserOut.model_validate(new_user)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    payload: UserUpdate,
    user: User = Depends(require_roles("owner")),
    db: Session = Depends(get_db),
) -> UserOut:
    target = db.scalar(select(User).where(User.id == user_id, User.tenant_id == user.tenant_id))
    if not target:
        raise api_error(404, "USER_NOT_FOUND", "المستخدم غير موجود", "User not found")
    changes: dict = {}
    if payload.name is not None:
        target.name = payload.name.strip()
        changes["name"] = target.name
    if payload.role is not None:
        target.role = payload.role
        changes["role"] = target.role
    if payload.is_active is not None:
        if target.id == user.id and not payload.is_active:
            raise api_error(400, "CANNOT_DISABLE_SELF", "لا يمكنك تعطيل حسابك الحالي", "Cannot disable your own account")
        target.is_active = payload.is_active
        changes["is_active"] = target.is_active
    if payload.password is not None:
        target.password_hash = hash_password(payload.password)
        changes["password_changed"] = True

    write_audit_log(
        db,
        tenant_id=user.tenant_id,
        actor_id=user.id,
        action="user_updated",
        entity_type="user",
        entity_id=target.id,
        payload=changes,
    )
    db.commit()
    db.refresh(target)
    return UserOut.model_validate(target)
