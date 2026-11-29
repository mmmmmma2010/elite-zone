"""Tenant subscription requests (InstaPay proof) & Platform Super-Admin console API."""

import json
import math
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models.core import Tenant, TenantSettings, User
from app.models.platform import (
    OfflineTerminal,
    Plan,
    PlatformAlert,
    PlatformAnnouncement,
    PlatformPaymentMethod,
    Subscription,
    SubscriptionRequest,
)
from app.permissions import default_permissions_for_role
from app.routers.auth import _set_auth_cookie, serialize_tenant_info, serialize_user
from app.schemas.auth import AuthResponse
from app.security import (
    create_access_token,
    effective_tenant_id,
    get_current_user,
    hash_password,
    require_roles,
)
from app.services.audit import api_error, write_audit_log
from app.services.billing import ensure_utc

router = APIRouter(tags=["platform-subscriptions"])


class PlanOut(BaseModel):
    id: str
    code: str
    name_en: str
    name_ar: str
    price: Decimal
    list_price: Decimal | None
    interval: str
    interval_count: int
    features_en: list[str]
    features_ar: list[str]
    badge_en: str | None
    badge_ar: str | None
    is_featured: bool
    is_public: bool
    archived_at: datetime | None


class PlanCreate(BaseModel):
    code: str = Field(min_length=2, max_length=40)
    name_en: str = Field(min_length=2, max_length=80)
    name_ar: str = Field(min_length=2, max_length=80)
    price: Decimal = Field(ge=0)
    list_price: Decimal | None = Field(default=None, ge=0)
    interval: str = "MONTHLY"
    interval_count: int = 1
    features_en: list[str] = Field(default_factory=list)
    features_ar: list[str] = Field(default_factory=list)
    badge_en: str | None = None
    badge_ar: str | None = None
    is_featured: bool = False
    is_public: bool = True


class SubscriptionOut(BaseModel):
    id: str
    tenant_id: str
    tenant_name: str = ""
    plan_id: str | None
    plan_name: str | None = None
    status: str
    starts_at: datetime
    ends_at: datetime | None
    days_remaining: int | None = None
    price_at_activation: Decimal


class SubscriptionRequestCreate(BaseModel):
    plan_id: str


class SubmitProofRequest(BaseModel):
    proof_reference: str = Field(min_length=2, max_length=120)
    payment_proof_url: str | None = None


class RejectRequestBody(BaseModel):
    reason: str = Field(min_length=2, max_length=500)


class SubscriptionRequestOut(BaseModel):
    id: str
    tenant_id: str
    tenant_name: str = ""
    plan_id: str
    plan_name: str = ""
    price_at_request: Decimal
    status: str
    proof_reference: str | None
    payment_proof_url: str | None
    rejection_reason: str | None
    created_at: datetime


class ProvisionTenantRequest(BaseModel):
    cafe_name: str = Field(min_length=2, max_length=120)
    phone: str | None = None
    admin_name: str = Field(min_length=2, max_length=120)
    admin_username: str = Field(min_length=2, max_length=64, pattern=r"^[A-Za-z][A-Za-z0-9_.-]*$")
    admin_email: str | None = None
    admin_password: str = Field(min_length=4, max_length=128)
    trial_days: int = Field(default=7, ge=1, le=90)


class AnnouncementCreate(BaseModel):
    audience: str = "ALL"
    title_en: str
    title_ar: str
    body_en: str
    body_ar: str


class PaymentMethodCreate(BaseModel):
    account_name_en: str
    account_name_ar: str
    account_number: str
    instructions_en: str = ""
    instructions_ar: str = ""
    badge_en: str | None = None
    badge_ar: str | None = None


def _serialize_plan(p: Plan) -> PlanOut:
    return PlanOut(
        id=p.id,
        code=p.code,
        name_en=p.name_en,
        name_ar=p.name_ar,
        price=p.price,
        list_price=p.list_price,
        interval=p.interval,
        interval_count=p.interval_count,
        features_en=json.loads(p.features_en_json or "[]"),
        features_ar=json.loads(p.features_ar_json or "[]"),
        badge_en=p.badge_en,
        badge_ar=p.badge_ar,
        is_featured=p.is_featured,
        is_public=p.is_public,
        archived_at=p.archived_at,
    )


def _serialize_sub(s: Subscription, tenant_name: str = "") -> SubscriptionOut:
    now = datetime.now(timezone.utc)
    days_rem = None
    if s.ends_at:
        end = ensure_utc(s.ends_at)
        days_rem = max(0, math.ceil((end - now).total_seconds() / 86400.0)) if end else None
    return SubscriptionOut(
        id=s.id,
        tenant_id=s.tenant_id,
        tenant_name=tenant_name,
        plan_id=s.plan_id,
        plan_name=s.plan.name_en if s.plan else "7-Day Trial",
        status=s.status,
        starts_at=s.starts_at,
        ends_at=s.ends_at,
        days_remaining=days_rem,
        price_at_activation=s.price_at_activation,
    )


# ── Tenant-side Subscription & Pricing endpoints ──────────────────────────────

@router.get("/api/v1/subscriptions/plans", response_model=list[PlanOut])
def get_public_plans(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PlanOut]:
    rows = db.scalars(
        select(Plan).where(Plan.is_public.is_(True), Plan.archived_at.is_(None)).order_by(Plan.price)
    ).all()
    return [_serialize_plan(r) for r in rows]


@router.get("/api/v1/subscriptions/current")
def get_current_subscription(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    tid = effective_tenant_id(user)
    tenant = db.get(Tenant, tid)
    sub = db.scalar(
        select(Subscription)
        .options(selectinload(Subscription.plan))
        .where(Subscription.tenant_id == tid)
        .order_by(Subscription.created_at.desc())
        .limit(1)
    )
    sub_status = sub.status if sub else "TRIAL"
    announcements = db.scalars(
        select(PlatformAnnouncement)
        .where(PlatformAnnouncement.audience.in_(["ALL", sub_status]))
        .order_by(PlatformAnnouncement.sent_at.desc())
        .limit(5)
    ).all()
    return {
        "subscription": _serialize_sub(sub, tenant.name if tenant else "") if sub else None,
        "announcements": [
            {
                "id": a.id,
                "title_en": a.title_en,
                "title_ar": a.title_ar,
                "body_en": a.body_en,
                "body_ar": a.body_ar,
                "sent_at": a.sent_at,
            }
            for a in announcements
        ],
    }


@router.get("/api/v1/subscriptions/payment-methods")
def get_active_payment_methods(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = db.scalars(select(PlatformPaymentMethod).where(PlatformPaymentMethod.is_active.is_(True))).all()
    return [
        {
            "id": m.id,
            "account_name_en": m.account_name_en,
            "account_name_ar": m.account_name_ar,
            "account_number": m.account_number,
            "instructions_en": m.instructions_en,
            "instructions_ar": m.instructions_ar,
            "badge_en": m.badge_en,
            "badge_ar": m.badge_ar,
        }
        for m in rows
    ]


@router.get("/api/v1/subscriptions/requests", response_model=list[SubscriptionRequestOut])
def list_tenant_sub_requests(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SubscriptionRequestOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(
        select(SubscriptionRequest)
        .options(selectinload(SubscriptionRequest.plan))
        .where(SubscriptionRequest.tenant_id == tid)
        .order_by(SubscriptionRequest.created_at.desc())
    ).all()
    return [
        SubscriptionRequestOut(
            id=r.id,
            tenant_id=r.tenant_id,
            plan_id=r.plan_id,
            plan_name=r.plan.name_en if r.plan else "",
            price_at_request=r.price_at_request,
            status=r.status,
            proof_reference=r.proof_reference,
            payment_proof_url=r.payment_proof_url,
            rejection_reason=r.rejection_reason,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/api/v1/subscriptions/requests", response_model=SubscriptionRequestOut, status_code=201)
def create_sub_request(
    payload: SubscriptionRequestCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionRequestOut:
    tid = effective_tenant_id(user)
    plan = db.get(Plan, payload.plan_id)
    if not plan or plan.archived_at is not None:
        raise api_error(404, "PLAN_NOT_FOUND", "الباقة غير موجودة", "Plan not found")

    req = SubscriptionRequest(
        tenant_id=tid,
        plan_id=plan.id,
        price_at_request=plan.price,
        status="PENDING",
    )
    db.add(req)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="subscription_requested",
        entity_type="subscription_request",
        entity_id=req.id,
        payload={"plan_code": plan.code, "price": str(plan.price)},
    )
    db.commit()
    db.refresh(req)
    return SubscriptionRequestOut(
        id=req.id,
        tenant_id=req.tenant_id,
        plan_id=req.plan_id,
        plan_name=plan.name_en,
        price_at_request=req.price_at_request,
        status=req.status,
        proof_reference=req.proof_reference,
        payment_proof_url=req.payment_proof_url,
        rejection_reason=req.rejection_reason,
        created_at=req.created_at,
    )


@router.post("/api/v1/subscriptions/requests/{req_id}/proof", response_model=SubscriptionRequestOut)
def submit_sub_proof(
    req_id: str,
    payload: SubmitProofRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SubscriptionRequestOut:
    tid = effective_tenant_id(user)
    req = db.scalar(
        select(SubscriptionRequest)
        .options(selectinload(SubscriptionRequest.plan))
        .where(SubscriptionRequest.id == req_id, SubscriptionRequest.tenant_id == tid)
    )
    if not req:
        raise api_error(404, "REQUEST_NOT_FOUND", "الطلب غير موجود", "Subscription request not found")
    req.proof_reference = payload.proof_reference.strip()
    req.payment_proof_url = payload.payment_proof_url
    req.status = "UNDER_REVIEW"
    db.commit()
    db.refresh(req)
    return SubscriptionRequestOut(
        id=req.id,
        tenant_id=req.tenant_id,
        plan_id=req.plan_id,
        plan_name=req.plan.name_en if req.plan else "",
        price_at_request=req.price_at_request,
        status=req.status,
        proof_reference=req.proof_reference,
        payment_proof_url=req.payment_proof_url,
        rejection_reason=req.rejection_reason,
        created_at=req.created_at,
    )


# ── Platform Super-Admin endpoints ────────────────────────────────────────────

@router.get("/api/v1/platform/dashboard")
def platform_dashboard(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> dict:
    tenants = db.scalars(select(Tenant)).all()
    subs = db.scalars(select(Subscription)).all()
    pending_reqs = db.scalars(
        select(SubscriptionRequest).where(SubscriptionRequest.status.in_(["PENDING", "UNDER_REVIEW"]))
    ).all()
    alerts = db.scalars(select(PlatformAlert).where(PlatformAlert.is_resolved.is_(False))).all()
    terminals = db.scalars(select(OfflineTerminal)).all()
    return {
        "tenants_count": len(tenants),
        "trial_count": sum(1 for s in subs if s.status == "TRIAL"),
        "active_paid_count": sum(1 for s in subs if s.status in ("ACTIVE", "LEGACY_PAID")),
        "pending_requests_count": len(pending_reqs),
        "unresolved_alerts_count": len(alerts),
        "offline_terminals_count": len(terminals),
    }


@router.get("/api/v1/platform/tenants")
def platform_list_tenants(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[dict]:
    tenants = db.scalars(select(Tenant).order_by(Tenant.created_at.desc())).all()
    result = []
    for t in tenants:
        sub = db.scalar(
            select(Subscription)
            .options(selectinload(Subscription.plan))
            .where(Subscription.tenant_id == t.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        user_count = len(db.scalars(select(User).where(User.tenant_id == t.id)).all())
        result.append({
            "id": t.id,
            "name": t.name,
            "phone": t.phone,
            "currency": t.currency,
            "created_at": t.created_at,
            "users_count": user_count,
            "subscription": _serialize_sub(sub, t.name) if sub else None,
        })
    return result


@router.post("/api/v1/platform/tenants", status_code=201)
def platform_provision_tenant(
    payload: ProvisionTenantRequest,
    user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> dict:
    now = datetime.now(timezone.utc)
    tenant = Tenant(
        name=payload.cafe_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        currency="EGP",
        rounding_minutes=1,
    )
    db.add(tenant)
    db.flush()

    db.add(TenantSettings(tenant_id=tenant.id, currency="EGP", receipt_header=tenant.name))
    admin = User(
        tenant_id=tenant.id,
        name=payload.admin_name.strip(),
        username=payload.admin_username.strip(),
        email=payload.admin_email.strip() if payload.admin_email else None,
        password_hash=hash_password(payload.admin_password),
        role="admin",
        permissions_json=json.dumps(default_permissions_for_role("admin")),
    )
    db.add(admin)
    sub = Subscription(
        tenant_id=tenant.id,
        status="TRIAL",
        starts_at=now,
        ends_at=now + timedelta(days=payload.trial_days),
        price_at_activation=Decimal("0.00"),
    )
    db.add(sub)
    write_audit_log(
        db,
        tenant_id=tenant.id,
        actor_id=user.id,
        action="tenant_provisioned",
        entity_type="tenant",
        entity_id=tenant.id,
        payload={"cafe_name": tenant.name, "admin_username": admin.username},
    )
    db.commit()
    return {"id": tenant.id, "name": tenant.name, "admin_username": admin.username, "trial_days": payload.trial_days}


@router.post("/api/v1/platform/impersonate/{tenant_id}", response_model=AuthResponse)
def platform_impersonate(
    tenant_id: str,
    response: Response,
    user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> AuthResponse:
    target_tenant = db.get(Tenant, tenant_id)
    if not target_tenant:
        raise api_error(404, "TENANT_NOT_FOUND", "الكافيه غير موجود", "Tenant not found")

    token = create_access_token(user, tenant_id_override=target_tenant.id, impersonated_by=user.id)
    _set_auth_cookie(response, token)
    user.effective_tenant_id = target_tenant.id  # type: ignore[attr-defined]
    return AuthResponse(
        access_token=token,
        user=serialize_user(user),
        tenant=serialize_tenant_info(db, target_tenant),
        active_shift=None,
        impersonating=True,
    )


@router.post("/api/v1/platform/exit-impersonation", response_model=AuthResponse)
def platform_exit_impersonation(
    response: Response,
    user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> AuthResponse:
    home_tenant = db.get(Tenant, user.tenant_id)
    token = create_access_token(user, tenant_id_override=user.tenant_id)
    _set_auth_cookie(response, token)
    user.effective_tenant_id = user.tenant_id  # type: ignore[attr-defined]
    return AuthResponse(
        access_token=token,
        user=serialize_user(user),
        tenant=serialize_tenant_info(db, home_tenant),
        active_shift=None,
        impersonating=False,
    )


@router.get("/api/v1/platform/plans", response_model=list[PlanOut])
def platform_list_plans(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[PlanOut]:
    rows = db.scalars(select(Plan).order_by(Plan.price)).all()
    return [_serialize_plan(r) for r in rows]


@router.post("/api/v1/platform/plans", response_model=PlanOut, status_code=201)
def platform_create_plan(
    payload: PlanCreate,
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> PlanOut:
    plan = Plan(
        code=payload.code.strip().upper(),
        name_en=payload.name_en.strip(),
        name_ar=payload.name_ar.strip(),
        price=payload.price,
        list_price=payload.list_price,
        interval=payload.interval,
        interval_count=payload.interval_count,
        features_en_json=json.dumps(payload.features_en),
        features_ar_json=json.dumps(payload.features_ar, ensure_ascii=False),
        badge_en=payload.badge_en,
        badge_ar=payload.badge_ar,
        is_featured=payload.is_featured,
        is_public=payload.is_public,
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan)


@router.get("/api/v1/platform/subscription-requests", response_model=list[SubscriptionRequestOut])
def platform_list_requests(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[SubscriptionRequestOut]:
    tenants = {t.id: t.name for t in db.scalars(select(Tenant)).all()}
    rows = db.scalars(
        select(SubscriptionRequest).options(selectinload(SubscriptionRequest.plan)).order_by(SubscriptionRequest.created_at.desc())
    ).all()
    return [
        SubscriptionRequestOut(
            id=r.id,
            tenant_id=r.tenant_id,
            tenant_name=tenants.get(r.tenant_id, ""),
            plan_id=r.plan_id,
            plan_name=r.plan.name_en if r.plan else "",
            price_at_request=r.price_at_request,
            status=r.status,
            proof_reference=r.proof_reference,
            payment_proof_url=r.payment_proof_url,
            rejection_reason=r.rejection_reason,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/api/v1/platform/subscription-requests/{req_id}/approve", response_model=SubscriptionRequestOut)
def platform_approve_request(
    req_id: str,
    user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> SubscriptionRequestOut:
    req = db.scalar(
        select(SubscriptionRequest).options(selectinload(SubscriptionRequest.plan)).where(SubscriptionRequest.id == req_id)
    )
    if not req:
        raise api_error(404, "REQUEST_NOT_FOUND", "الطلب غير موجود", "Request not found")

    now = datetime.now(timezone.utc)
    req.status = "APPROVED"
    req.reviewed_by_id = user.id
    req.reviewed_at = now

    ends_at = None
    if req.plan.interval == "MONTHLY":
        ends_at = now + timedelta(days=30 * req.plan.interval_count)
    elif req.plan.interval == "YEARLY":
        ends_at = now + timedelta(days=365 * req.plan.interval_count)

    # Cancel old active/trial subscriptions for tenant and activate new one
    for old_sub in db.scalars(select(Subscription).where(Subscription.tenant_id == req.tenant_id, Subscription.status.in_(["TRIAL", "ACTIVE"]))).all():
        old_sub.status = "CANCELLED"

    db.add(
        Subscription(
            tenant_id=req.tenant_id,
            plan_id=req.plan_id,
            status="ACTIVE",
            starts_at=now,
            ends_at=ends_at,
            price_at_activation=req.price_at_request,
        )
    )
    db.commit()
    db.refresh(req)
    return SubscriptionRequestOut(
        id=req.id,
        tenant_id=req.tenant_id,
        plan_id=req.plan_id,
        plan_name=req.plan.name_en,
        price_at_request=req.price_at_request,
        status=req.status,
        proof_reference=req.proof_reference,
        payment_proof_url=req.payment_proof_url,
        rejection_reason=req.rejection_reason,
        created_at=req.created_at,
    )


@router.post("/api/v1/platform/subscription-requests/{req_id}/reject", response_model=SubscriptionRequestOut)
def platform_reject_request(
    req_id: str,
    payload: RejectRequestBody,
    user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> SubscriptionRequestOut:
    req = db.scalar(
        select(SubscriptionRequest).options(selectinload(SubscriptionRequest.plan)).where(SubscriptionRequest.id == req_id)
    )
    if not req:
        raise api_error(404, "REQUEST_NOT_FOUND", "الطلب غير موجود", "Request not found")
    req.status = "REJECTED"
    req.rejection_reason = payload.reason.strip()
    req.reviewed_by_id = user.id
    req.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(req)
    return SubscriptionRequestOut(
        id=req.id,
        tenant_id=req.tenant_id,
        plan_id=req.plan_id,
        plan_name=req.plan.name_en if req.plan else "",
        price_at_request=req.price_at_request,
        status=req.status,
        proof_reference=req.proof_reference,
        payment_proof_url=req.payment_proof_url,
        rejection_reason=req.rejection_reason,
        created_at=req.created_at,
    )


@router.get("/api/v1/platform/payment-methods")
def platform_list_payment_methods(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[dict]:
    return [
        {
            "id": m.id,
            "account_name_en": m.account_name_en,
            "account_name_ar": m.account_name_ar,
            "account_number": m.account_number,
            "instructions_en": m.instructions_en,
            "instructions_ar": m.instructions_ar,
            "badge_en": m.badge_en,
            "badge_ar": m.badge_ar,
            "is_active": m.is_active,
        }
        for m in db.scalars(select(PlatformPaymentMethod)).all()
    ]


@router.post("/api/v1/platform/payment-methods", status_code=201)
def platform_create_payment_method(
    payload: PaymentMethodCreate,
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> dict:
    pm = PlatformPaymentMethod(**payload.model_dump(), is_active=True)
    db.add(pm)
    db.commit()
    db.refresh(pm)
    return {"id": pm.id, "account_number": pm.account_number}


@router.get("/api/v1/platform/announcements")
def platform_list_announcements(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[dict]:
    return [
        {
            "id": a.id,
            "audience": a.audience,
            "title_en": a.title_en,
            "title_ar": a.title_ar,
            "body_en": a.body_en,
            "body_ar": a.body_ar,
            "sent_at": a.sent_at,
        }
        for a in db.scalars(select(PlatformAnnouncement).order_by(PlatformAnnouncement.sent_at.desc())).all()
    ]


@router.post("/api/v1/platform/announcements", status_code=201)
def platform_send_announcement(
    payload: AnnouncementCreate,
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> dict:
    ann = PlatformAnnouncement(**payload.model_dump())
    db.add(ann)
    db.commit()
    db.refresh(ann)
    return {"id": ann.id, "audience": ann.audience}


@router.get("/api/v1/platform/alerts")
def platform_list_alerts(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[dict]:
    return [
        {"id": a.id, "tenant_id": a.tenant_id, "severity": a.severity, "message": a.message, "is_resolved": a.is_resolved, "created_at": a.created_at}
        for a in db.scalars(select(PlatformAlert).order_by(PlatformAlert.created_at.desc())).all()
    ]


@router.get("/api/v1/platform/offline-terminals")
def platform_list_offline_terminals(
    _user: User = Depends(require_roles("super_admin")),
    db: Session = Depends(get_db),
) -> list[dict]:
    tenants = {t.id: t.name for t in db.scalars(select(Tenant)).all()}
    return [
        {
            "id": t.id,
            "terminal_id": t.terminal_id,
            "tenant_id": t.tenant_id,
            "tenant_name": tenants.get(t.tenant_id, ""),
            "name": t.name,
            "is_primary": t.is_primary,
            "last_sync_at": t.last_sync_at,
        }
        for t in db.scalars(select(OfflineTerminal).order_by(OfflineTerminal.created_at.desc())).all()
    ]
