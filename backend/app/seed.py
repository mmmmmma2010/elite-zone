"""Idempotent initial database seeder for PS-Cafe-Pro v2."""

import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.core import Tenant, TenantSettings, User
from app.models.finance import Customer
from app.models.gaming import Device, DevicePriceHistory, DeviceType, Promotion, RewardRule
from app.models.platform import Plan, PlatformPaymentMethod, Subscription
from app.models.pos import InventoryItem, MenuCategory, MenuItem, RecipeIngredient
from app.permissions import default_permissions_for_role
from app.security import hash_password

SYSTEM_DEVICE_TYPES: list[tuple[str, str, str]] = [
    ("PS5", "Gamepad2", "indigo"),
    ("PS4", "Gamepad2", "cyan"),
    ("PS3", "Gamepad2", "sky"),
    ("Xbox", "Gamepad2", "emerald"),
    ("PC", "Monitor", "purple"),
    ("VR", "Headset", "fuchsia"),
    ("Racing Simulator", "Cpu", "rose"),
    ("Nintendo", "Gamepad2", "red"),
    ("Private Cinema", "Tv", "amber"),
    ("Billiards", "CircleDot", "emerald"),
    ("Ping Pong", "Disc", "teal"),
    ("Air Hockey", "Disc", "blue"),
    ("Babyfoot", "Users", "lime"),
    ("Board Games", "Grid", "orange"),
    ("Arcade Games", "Joystick", "yellow"),
    ("Table", "Square", "slate"),
    ("Room", "DoorOpen", "amber"),
]


def seed_system_device_types(db: Session) -> dict[str, DeviceType]:
    existing = {dt.name.upper(): dt for dt in db.scalars(select(DeviceType)).all()}
    for name, icon, color in SYSTEM_DEVICE_TYPES:
        if name.upper() not in existing:
            dt = DeviceType(tenant_id=None, name=name, icon=icon, color=color, is_system=True)
            db.add(dt)
            existing[name.upper()] = dt
    db.flush()
    return existing


def seed_platform_defaults(db: Session) -> list[Plan]:
    plans_by_code = {p.code: p for p in db.scalars(select(Plan)).all()}
    plan_defs = [
        {
            "code": "MONTHLY",
            "name_en": "Monthly Plan",
            "name_ar": "الباقة الشهرية",
            "price": Decimal("350.00"),
            "list_price": Decimal("450.00"),
            "interval": "MONTHLY",
            "interval_count": 1,
            "features_en_json": json.dumps(["All live floor & POS modules", "QR self-ordering & split invoices", "Offline terminal sync"]),
            "features_ar_json": json.dumps(["كافة أقسام الصالة والكافيتيريا", "طلبات QR والفواتير المقسمة", "العمل أوفلاين والمزامنة"]),
            "badge_en": None,
            "badge_ar": None,
            "is_featured": False,
        },
        {
            "code": "YEARLY",
            "name_en": "Yearly Plan",
            "name_ar": "الباقة السنوية",
            "price": Decimal("3000.00"),
            "list_price": Decimal("3600.00"),
            "interval": "YEARLY",
            "interval_count": 1,
            "features_en_json": json.dumps(["Save 1,000 EGP (3 months free)", "Promotions, rewards & Excel reports", "Priority WhatsApp support"]),
            "features_ar_json": json.dumps(["وفّر 1000 ج.م (3 شهور مجاناً)", "العروض والمكافآت وتقارير إكسل", "دعم فني أولوية عبر واتساب"]),
            "badge_en": "BEST VALUE",
            "badge_ar": "الأفضل قيمة",
            "is_featured": True,
        },
        {
            "code": "LIFETIME",
            "name_en": "Lifetime Plan",
            "name_ar": "الباقة الدائمة (مدى الحياة)",
            "price": Decimal("4800.00"),
            "list_price": Decimal("5600.00"),
            "interval": "LIFETIME",
            "interval_count": 1,
            "features_en_json": json.dumps(["One-time payment forever", "All future updates included", "Unlimited stations & staff"]),
            "features_ar_json": json.dumps(["دفعة واحدة مدى الحياة", "جميع التحديثات المستقبلية", "عدد غير محدود من الأجهزة والموظفين"]),
            "badge_en": "FOREVER",
            "badge_ar": "مدى الحياة",
            "is_featured": False,
        },
    ]
    for pd in plan_defs:
        if pd["code"] not in plans_by_code:
            plan = Plan(**pd)
            db.add(plan)
            plans_by_code[pd["code"]] = plan

    if not db.scalar(select(PlatformPaymentMethod).limit(1)):
        db.add(
            PlatformPaymentMethod(
                account_name_en="PS Cafe Pro Official InstaPay",
                account_name_ar="حساب إنستاباي الرسمي — PS Cafe Pro",
                account_number="pscafepro@instapay",
                instructions_en="Transfer the exact plan amount via InstaPay and enter the transaction reference number.",
                instructions_ar="حوّل قيمة الباقة عبر إنستاباي وأدخل رقم مرجع التحويل للمراجعة والتفعيل.",
                badge_en="INSTANT",
                badge_ar="فوري",
                is_active=True,
            )
        )
    db.flush()
    return list(plans_by_code.values())


_DEMO_DEFAULT_PASSWORDS: dict[str, str] = {
    "super_admin": "superadmin123",
    "owner": "owner123",
    "manager": "manager123",
    "cashier": "cashier123",
}


def harden_default_credentials(db: Session) -> list[str]:
    """Production safety net for seeded demo accounts.

    Any account that still uses its well-known demo password gets the password configured in the
    environment (SUPERADMIN_PASSWORD, DEFAULT_OWNER_PASSWORD, DEMO_MANAGER_PASSWORD,
    DEMO_CASHIER_PASSWORD) when that value is strong, otherwise it is disabled. All existing
    tokens for touched accounts are revoked. Returns a list of "username:action" strings.
    """
    from app.security import is_weak_default_password, verify_password

    settings = get_settings()
    replacements = {
        "super_admin": settings.SUPERADMIN_PASSWORD,
        "owner": settings.DEFAULT_OWNER_PASSWORD,
        "manager": settings.DEMO_MANAGER_PASSWORD,
        "cashier": settings.DEMO_CASHIER_PASSWORD,
    }
    actions: list[str] = []
    users = db.scalars(select(User).where(User.role.in_(list(_DEMO_DEFAULT_PASSWORDS)))).all()
    for user in users:
        weak = [_DEMO_DEFAULT_PASSWORDS[user.role], "ChangeMe123!"]
        if not any(verify_password(pw, user.password_hash) for pw in weak):
            continue
        new_pw = replacements.get(user.role) or ""
        if len(new_pw) >= 8 and not is_weak_default_password(new_pw):
            user.password_hash = hash_password(new_pw)
            user.is_active = True
            actions.append(f"{user.username}:rotated")
        else:
            user.is_active = False
            actions.append(f"{user.username}:disabled")
        user.token_version = (user.token_version or 1) + 1
    if actions:
        db.commit()
    return actions


def seed_demo_data(db: Session) -> Tenant:
    """Populate default tenant, 17 device types, roles/permissions, stations, menu, recipes, plans, and trial."""
    dt_map = seed_system_device_types(db)
    seed_platform_defaults(db)

    existing_tenant = db.scalar(select(Tenant).limit(1))
    if existing_tenant:
        now = datetime.now(timezone.utc)
        if not db.scalar(select(TenantSettings).where(TenantSettings.tenant_id == existing_tenant.id)):
            db.add(
                TenantSettings(
                    tenant_id=existing_tenant.id,
                    currency=existing_tenant.currency,
                    currency_symbol="ج.م",
                    timezone="Africa/Cairo",
                    round_to_nearest_5=False,
                    discount_enabled=True,
                    service_enabled=False,
                    service_type="PERCENTAGE",
                    service_value=Decimal("0.00"),
                    print_enabled=True,
                    paper_size="80MM",
                    copies=1,
                    auto_print=False,
                    receipt_header=existing_tenant.name,
                    receipt_footer="شكراً لزيارتكم — Thank you for playing!",
                )
            )
        if not db.scalar(select(User).where(User.role == "super_admin").limit(1)):
            db.add(
                User(
                    tenant_id=existing_tenant.id,
                    name="مدير المنصة (Super Admin)",
                    username=get_settings().SUPERADMIN_USERNAME,
                    email="superadmin@pscafepro.local",
                    password_hash=hash_password(get_settings().SUPERADMIN_PASSWORD),
                    role="super_admin",
                    permissions_json=json.dumps(default_permissions_for_role("super_admin")),
                )
            )
        if not db.scalar(select(Subscription).where(Subscription.tenant_id == existing_tenant.id).limit(1)):
            db.add(
                Subscription(
                    tenant_id=existing_tenant.id,
                    status="TRIAL",
                    starts_at=now,
                    ends_at=now + timedelta(days=7),
                    price_at_activation=Decimal("0.00"),
                )
            )
        db.commit()
        return existing_tenant

    settings = get_settings()
    now = datetime.now(timezone.utc)
    tenant = Tenant(
        name="PS-Cafe-Pro Arena",
        slug="arena-main",
        phone="01000000000",
        currency=settings.DEFAULT_CURRENCY,
        rounding_minutes=settings.BILLING_ROUNDING_MINUTES,
    )
    db.add(tenant)
    db.flush()

    db.add(
        TenantSettings(
            tenant_id=tenant.id,
            currency=settings.DEFAULT_CURRENCY,
            currency_symbol="ج.م",
            timezone="Africa/Cairo",
            round_to_nearest_5=False,
            discount_enabled=True,
            service_enabled=False,
            service_type="PERCENTAGE",
            service_value=Decimal("0.00"),
            print_enabled=True,
            paper_size="80MM",
            copies=1,
            auto_print=False,
            receipt_header=tenant.name,
            receipt_footer="شكراً لزيارتكم — Thank you for playing!",
        )
    )

    users = [
        User(
            tenant_id=tenant.id,
            name="مدير المنصة (Super Admin)",
            username=settings.SUPERADMIN_USERNAME,
            email="superadmin@pscafepro.local",
            password_hash=hash_password(settings.SUPERADMIN_PASSWORD),
            role="super_admin",
            permissions_json=json.dumps(default_permissions_for_role("super_admin")),
        ),
        User(
            tenant_id=tenant.id,
            name="صاحب المكان (Owner)",
            username=settings.DEFAULT_OWNER_USERNAME,
            email="owner@pscafepro.local",
            password_hash=hash_password(settings.DEFAULT_OWNER_PASSWORD),
            role="owner",
            permissions_json=json.dumps(default_permissions_for_role("owner")),
        ),
        User(
            tenant_id=tenant.id,
            name="مشرف الصالة (Manager)",
            username="manager",
            email="manager@pscafepro.local",
            password_hash=hash_password(settings.DEMO_MANAGER_PASSWORD),
            role="manager",
            permissions_json=json.dumps(default_permissions_for_role("manager")),
        ),
        User(
            tenant_id=tenant.id,
            name="كاشير الوردية (Cashier)",
            username="cashier",
            email="cashier@pscafepro.local",
            password_hash=hash_password(settings.DEMO_CASHIER_PASSWORD),
            role="cashier",
            permissions_json=json.dumps(default_permissions_for_role("cashier")),
        ),
    ]
    db.add_all(users)
    db.flush()

    def _dt_id(key: str) -> str | None:
        item = dt_map.get(key.upper())
        return item.id if item else None

    devices = [
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PS5"), name="PS5 - 01", device_type="PS5", rate_single=Decimal("60.00"), rate_multi=Decimal("80.00"), rate_match=Decimal("25.00"), supports_matches=True, sort_order=1),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PS5"), name="PS5 - 02", device_type="PS5", rate_single=Decimal("60.00"), rate_multi=Decimal("80.00"), rate_match=Decimal("25.00"), supports_matches=True, sort_order=2),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("Room"), name="VIP Room 01", device_type="VIP", rate_single=Decimal("100.00"), rate_multi=Decimal("130.00"), rate_match=Decimal("40.00"), supports_matches=True, sort_order=3),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PS4"), name="PS4 - 01", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), supports_matches=True, sort_order=4),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PS4"), name="PS4 - 02", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), supports_matches=True, sort_order=5),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PS4"), name="PS4 - 03", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), supports_matches=True, sort_order=6),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("PC"), name="PC Arena - 01", device_type="PC", rate_single=Decimal("30.00"), rate_multi=Decimal("30.00"), rate_match=Decimal("15.00"), supports_matches=False, sort_order=7),
        Device(tenant_id=tenant.id, device_type_id=_dt_id("Billiards"), name="Billiards - 01", device_type="BILLIARDS", rate_single=Decimal("50.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("20.00"), supports_matches=False, sort_order=8),
    ]
    db.add_all(devices)
    db.flush()
    owner_user = next((u for u in users if u.role == "owner"), users[0])
    for dev in devices:
        db.add(
            DevicePriceHistory(
                device_id=dev.id,
                single_rate=dev.rate_single,
                multi_rate=dev.rate_multi,
                changed_by_id=owner_user.id,
            )
        )

    # Categories
    cat_hot = MenuCategory(tenant_id=tenant.id, name_ar="مشروبات ساخنة", name_en="Hot Drinks", sort_order=1)
    cat_cold = MenuCategory(tenant_id=tenant.id, name_ar="مشروبات باردة", name_en="Cold Drinks", sort_order=2)
    cat_snacks = MenuCategory(tenant_id=tenant.id, name_ar="سناكس وأطعمة", name_en="Snacks & Food", sort_order=3)
    db.add_all([cat_hot, cat_cold, cat_snacks])
    db.flush()

    # Raw & packaged inventory
    inv_coffee = InventoryItem(tenant_id=tenant.id, name_ar="بن تركي", name_en="Turkish Coffee Beans", unit="g", current_qty=Decimal("1000.00"), min_threshold=Decimal("150.00"), unit_cost=Decimal("0.60"))
    inv_sugar = InventoryItem(tenant_id=tenant.id, name_ar="سكر", name_en="Sugar", unit="g", current_qty=Decimal("2000.00"), min_threshold=Decimal("250.00"), unit_cost=Decimal("0.04"))
    inv_tea = InventoryItem(tenant_id=tenant.id, name_ar="باكت شاي", name_en="Tea Bag", unit="pcs", current_qty=Decimal("100.00"), min_threshold=Decimal("15.00"), unit_cost=Decimal("1.50"))
    inv_milk = InventoryItem(tenant_id=tenant.id, name_ar="حليب", name_en="Milk", unit="ml", current_qty=Decimal("5000.00"), min_threshold=Decimal("600.00"), unit_cost=Decimal("0.05"))
    inv_nescafe = InventoryItem(tenant_id=tenant.id, name_ar="نسكافيه", name_en="Instant Coffee", unit="g", current_qty=Decimal("500.00"), min_threshold=Decimal("80.00"), unit_cost=Decimal("0.80"))
    inv_pepsi = InventoryItem(tenant_id=tenant.id, name_ar="كانز بيبسي", name_en="Pepsi Can", unit="pcs", current_qty=Decimal("48.00"), min_threshold=Decimal("10.00"), unit_cost=Decimal("10.00"))
    inv_water = InventoryItem(tenant_id=tenant.id, name_ar="مياه معدنية", name_en="Mineral Water", unit="pcs", current_qty=Decimal("60.00"), min_threshold=Decimal("12.00"), unit_cost=Decimal("4.00"))
    inv_indomie = InventoryItem(tenant_id=tenant.id, name_ar="إندومي", name_en="Indomie Noodles", unit="pcs", current_qty=Decimal("30.00"), min_threshold=Decimal("6.00"), unit_cost=Decimal("10.00"))
    inv_chips = InventoryItem(tenant_id=tenant.id, name_ar="شيبسي عائلي", name_en="Chips Pack", unit="pcs", current_qty=Decimal("25.00"), min_threshold=Decimal("5.00"), unit_cost=Decimal("8.00"))
    db.add_all([inv_coffee, inv_sugar, inv_tea, inv_milk, inv_nescafe, inv_pepsi, inv_water, inv_indomie, inv_chips])
    db.flush()

    # Menu items + recipes
    m_coffee = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="قهوة تركي", name_en="Turkish Coffee", price=Decimal("25.00"), made_to_order=True, stock_qty=0)
    m_tea = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="شاي", name_en="Tea", price=Decimal("15.00"), made_to_order=True, stock_qty=0)
    m_nescafe = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="نسكافيه بالحليب", name_en="Nescafe Milk", price=Decimal("35.00"), made_to_order=True, stock_qty=0)
    m_pepsi = MenuItem(tenant_id=tenant.id, category_id=cat_cold.id, name_ar="بيبسي كانز", name_en="Pepsi Can", price=Decimal("20.00"), made_to_order=False, stock_qty=48, min_stock_threshold=10)
    m_water = MenuItem(tenant_id=tenant.id, category_id=cat_cold.id, name_ar="مياه صغيرة", name_en="Water Bottle", price=Decimal("10.00"), made_to_order=False, stock_qty=60, min_stock_threshold=12)
    m_indomie = MenuItem(tenant_id=tenant.id, category_id=cat_snacks.id, name_ar="إندومي", name_en="Indomie", price=Decimal("25.00"), made_to_order=False, stock_qty=30, min_stock_threshold=6)
    m_chips = MenuItem(tenant_id=tenant.id, category_id=cat_snacks.id, name_ar="شيبسي", name_en="Chips", price=Decimal("15.00"), made_to_order=False, stock_qty=25, min_stock_threshold=5)
    db.add_all([m_coffee, m_tea, m_nescafe, m_pepsi, m_water, m_indomie, m_chips])
    db.flush()

    recipes = [
        RecipeIngredient(menu_item_id=m_coffee.id, inventory_item_id=inv_coffee.id, qty_required=Decimal("12.00")),
        RecipeIngredient(menu_item_id=m_coffee.id, inventory_item_id=inv_sugar.id, qty_required=Decimal("10.00")),
        RecipeIngredient(menu_item_id=m_tea.id, inventory_item_id=inv_tea.id, qty_required=Decimal("1.00")),
        RecipeIngredient(menu_item_id=m_tea.id, inventory_item_id=inv_sugar.id, qty_required=Decimal("10.00")),
        RecipeIngredient(menu_item_id=m_nescafe.id, inventory_item_id=inv_nescafe.id, qty_required=Decimal("6.00")),
        RecipeIngredient(menu_item_id=m_nescafe.id, inventory_item_id=inv_milk.id, qty_required=Decimal("150.00")),
        RecipeIngredient(menu_item_id=m_nescafe.id, inventory_item_id=inv_sugar.id, qty_required=Decimal("10.00")),
        RecipeIngredient(menu_item_id=m_pepsi.id, inventory_item_id=inv_pepsi.id, qty_required=Decimal("1.00")),
        RecipeIngredient(menu_item_id=m_water.id, inventory_item_id=inv_water.id, qty_required=Decimal("1.00")),
        RecipeIngredient(menu_item_id=m_indomie.id, inventory_item_id=inv_indomie.id, qty_required=Decimal("1.00")),
        RecipeIngredient(menu_item_id=m_chips.id, inventory_item_id=inv_chips.id, qty_required=Decimal("1.00")),
    ]
    db.add_all(recipes)

    customers = [
        Customer(tenant_id=tenant.id, name="أحمد سامي", phone="01001122334", balance=Decimal("0.00"), notes="عميل منتظم VIP"),
        Customer(tenant_id=tenant.id, name="كريم طارق", phone="01122334455", balance=Decimal("-45.00"), notes="متبقي حساب جلسة سابقة"),
    ]
    db.add_all(customers)

    # Sample inactive promotion & active reward rule
    db.add(
        Promotion(
            tenant_id=tenant.id,
            name="Morning Happy Hour (20% Off)",
            promo_type="PERCENTAGE",
            value=Decimal("20.00"),
            target_scope="ALL_HOURLY",
            starts_at=now - timedelta(days=1),
            ends_at=now + timedelta(days=30),
            is_active=False,
        )
    )
    db.add(
        RewardRule(
            tenant_id=tenant.id,
            name="2 Hours -> 15 Free Minutes",
            reward_type="FREE_TIME",
            threshold_minutes=120,
            free_minutes=15,
            is_active=True,
        )
    )
    db.add(
        RewardRule(
            tenant_id=tenant.id,
            name="2 Hours -> Free Tea",
            reward_type="FREE_DRINK",
            threshold_minutes=120,
            product_id=m_tea.id,
            is_active=True,
        )
    )

    # 7-day trial subscription for default tenant
    db.add(
        Subscription(
            tenant_id=tenant.id,
            status="TRIAL",
            starts_at=now,
            ends_at=now + timedelta(days=7),
            price_at_activation=Decimal("0.00"),
        )
    )

    db.commit()
    return tenant
