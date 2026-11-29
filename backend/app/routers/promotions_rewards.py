"""Device Types (17 system + custom), Hourly Promotions, and Loyalty Reward Rules endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.core import User
from app.models.gaming import DeviceType, Promotion, RewardRule
from app.models.pos import MenuItem
from app.schemas.gaming import (
    DeviceTypeCreate,
    DeviceTypeOut,
    PromotionCreate,
    PromotionOut,
    PromotionUpdate,
    RewardRuleCreate,
    RewardRuleOut,
    RewardRuleUpdate,
)
from app.security import effective_tenant_id, get_current_user, require_permission
from app.services.audit import api_error, write_audit_log

router = APIRouter(prefix="/api/v1", tags=["promotions-rewards"])


@router.get("/device-types", response_model=list[DeviceTypeOut])
def list_device_types(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DeviceTypeOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(
        select(DeviceType)
        .where(or_(DeviceType.tenant_id.is_(None), DeviceType.tenant_id == tid))
        .order_by(DeviceType.is_system.desc(), DeviceType.name)
    ).all()
    return [DeviceTypeOut.model_validate(r) for r in rows]


@router.post("/device-types", response_model=DeviceTypeOut, status_code=201)
def create_device_type(
    payload: DeviceTypeCreate,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> DeviceTypeOut:
    tid = effective_tenant_id(user)
    dt = DeviceType(
        tenant_id=tid,
        name=payload.name.strip(),
        icon=payload.icon.strip(),
        color=payload.color.strip(),
        is_system=False,
    )
    db.add(dt)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="device_type_created",
        entity_type="device_type",
        entity_id=dt.id,
        payload={"name": dt.name},
    )
    db.commit()
    db.refresh(dt)
    return DeviceTypeOut.model_validate(dt)


@router.delete("/device-types/{type_id}", status_code=204)
def delete_device_type(
    type_id: str,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> None:
    tid = effective_tenant_id(user)
    dt = db.scalar(select(DeviceType).where(DeviceType.id == type_id, DeviceType.tenant_id == tid))
    if not dt:
        raise api_error(404, "DEVICE_TYPE_NOT_FOUND", "النوع غير موجود أو نظامي", "Device type not found or is a system type")
    if dt.is_system:
        raise api_error(400, "SYSTEM_TYPE_PROTECTED", "لا يمكن حذف أنواع الأجهزة الأساسية", "Cannot delete system device types")
    db.delete(dt)
    db.commit()


@router.get("/promotions", response_model=list[PromotionOut])
def list_promotions(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PromotionOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(select(Promotion).where(Promotion.tenant_id == tid).order_by(Promotion.starts_at.desc())).all()
    return [PromotionOut.model_validate(r) for r in rows]


@router.post("/promotions", response_model=PromotionOut, status_code=201)
def create_promotion(
    payload: PromotionCreate,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> PromotionOut:
    tid = effective_tenant_id(user)
    if payload.ends_at <= payload.starts_at:
        raise api_error(422, "INVALID_DATE_WINDOW", "تاريخ الانتهاء يجب أن يكون بعد البداية", "ends_at must be after starts_at")

    promo = Promotion(
        tenant_id=tid,
        name=payload.name.strip(),
        promo_type=payload.promo_type,
        value=payload.value,
        target_scope=payload.target_scope,
        target_id=payload.target_id,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        is_active=payload.is_active,
    )
    db.add(promo)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="promotion_created",
        entity_type="promotion",
        entity_id=promo.id,
        payload={"name": promo.name, "promo_type": promo.promo_type, "value": str(promo.value)},
    )
    db.commit()
    db.refresh(promo)
    return PromotionOut.model_validate(promo)


@router.patch("/promotions/{promo_id}", response_model=PromotionOut)
def update_promotion(
    promo_id: str,
    payload: PromotionUpdate,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> PromotionOut:
    tid = effective_tenant_id(user)
    promo = db.scalar(select(Promotion).where(Promotion.id == promo_id, Promotion.tenant_id == tid))
    if not promo:
        raise api_error(404, "PROMOTION_NOT_FOUND", "العرض غير موجود", "Promotion not found")
    for field in ("name", "promo_type", "value", "target_scope", "target_id", "starts_at", "ends_at", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(promo, field, val.strip() if isinstance(val, str) else val)
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="promotion_updated",
        entity_type="promotion",
        entity_id=promo.id,
    )
    db.commit()
    db.refresh(promo)
    return PromotionOut.model_validate(promo)


@router.delete("/promotions/{promo_id}", status_code=204)
def delete_promotion(
    promo_id: str,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> None:
    tid = effective_tenant_id(user)
    promo = db.scalar(select(Promotion).where(Promotion.id == promo_id, Promotion.tenant_id == tid))
    if not promo:
        raise api_error(404, "PROMOTION_NOT_FOUND", "العرض غير موجود", "Promotion not found")
    db.delete(promo)
    db.commit()


@router.get("/rewards", response_model=list[RewardRuleOut])
def list_rewards(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RewardRuleOut]:
    tid = effective_tenant_id(user)
    rows = db.scalars(select(RewardRule).where(RewardRule.tenant_id == tid).order_by(RewardRule.threshold_minutes)).all()
    return [RewardRuleOut.model_validate(r) for r in rows]


@router.post("/rewards", response_model=RewardRuleOut, status_code=201)
def create_reward(
    payload: RewardRuleCreate,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> RewardRuleOut:
    tid = effective_tenant_id(user)
    if payload.reward_type == "FREE_TIME" and not payload.free_minutes:
        raise api_error(422, "FREE_MINUTES_REQUIRED", "يجب تحديد الدقائق المجانية", "free_minutes is required for FREE_TIME")
    if payload.reward_type == "FREE_DRINK":
        if not payload.product_id or not db.scalar(select(MenuItem).where(MenuItem.id == payload.product_id, MenuItem.tenant_id == tid)):
            raise api_error(422, "PRODUCT_REQUIRED", "يجب اختيار مشروب صالح", "Valid product_id is required for FREE_DRINK")

    rule = RewardRule(
        tenant_id=tid,
        name=payload.name.strip(),
        reward_type=payload.reward_type,
        threshold_minutes=payload.threshold_minutes,
        free_minutes=payload.free_minutes,
        product_id=payload.product_id,
        is_active=payload.is_active,
    )
    db.add(rule)
    db.flush()
    write_audit_log(
        db,
        tenant_id=tid,
        actor_id=user.id,
        action="reward_rule_created",
        entity_type="reward_rule",
        entity_id=rule.id,
        payload={"name": rule.name, "reward_type": rule.reward_type},
    )
    db.commit()
    db.refresh(rule)
    return RewardRuleOut.model_validate(rule)


@router.patch("/rewards/{rule_id}", response_model=RewardRuleOut)
def update_reward(
    rule_id: str,
    payload: RewardRuleUpdate,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> RewardRuleOut:
    tid = effective_tenant_id(user)
    rule = db.scalar(select(RewardRule).where(RewardRule.id == rule_id, RewardRule.tenant_id == tid))
    if not rule:
        raise api_error(404, "REWARD_NOT_FOUND", "قاعدة المكافأة غير موجودة", "Reward rule not found")
    for field in ("name", "reward_type", "threshold_minutes", "free_minutes", "product_id", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            setattr(rule, field, val.strip() if isinstance(val, str) else val)
    db.commit()
    db.refresh(rule)
    return RewardRuleOut.model_validate(rule)


@router.delete("/rewards/{rule_id}", status_code=204)
def delete_reward(
    rule_id: str,
    user: User = Depends(require_permission("devices_rates")),
    db: Session = Depends(get_db),
) -> None:
    tid = effective_tenant_id(user)
    rule = db.scalar(select(RewardRule).where(RewardRule.id == rule_id, RewardRule.tenant_id == tid))
    if not rule:
        raise api_error(404, "REWARD_NOT_FOUND", "قاعدة المكافأة غير موجودة", "Reward rule not found")
    db.delete(rule)
    db.commit()
