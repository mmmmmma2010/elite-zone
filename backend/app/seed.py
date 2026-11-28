"""Idempotent initial database seeder for PS-Cafe-Pro."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models.core import Tenant, User
from app.models.finance import Customer
from app.models.gaming import Device
from app.models.pos import InventoryItem, MenuCategory, MenuItem, RecipeIngredient
from app.security import hash_password


def seed_demo_data(db: Session) -> Tenant:
    """Populate default tenant, roles, gaming stations, menu, recipes, and sample customers if empty."""
    existing_tenant = db.scalar(select(Tenant).limit(1))
    if existing_tenant:
        return existing_tenant

    settings = get_settings()
    tenant = Tenant(
        name="PS-Cafe-Pro Arena",
        currency=settings.DEFAULT_CURRENCY,
        rounding_minutes=settings.BILLING_ROUNDING_MINUTES,
    )
    db.add(tenant)
    db.flush()

    users = [
        User(
            tenant_id=tenant.id,
            name="صاحب المكان (Owner)",
            username=settings.DEFAULT_OWNER_USERNAME,
            password_hash=hash_password(settings.DEFAULT_OWNER_PASSWORD),
            role="owner",
        ),
        User(
            tenant_id=tenant.id,
            name="مشرف الصالة (Manager)",
            username="manager",
            password_hash=hash_password("manager123"),
            role="manager",
        ),
        User(
            tenant_id=tenant.id,
            name="كاشير الوردية (Cashier)",
            username="cashier",
            password_hash=hash_password("cashier123"),
            role="cashier",
        ),
    ]
    db.add_all(users)

    devices = [
        Device(tenant_id=tenant.id, name="PS5 - 01", device_type="PS5", rate_single=Decimal("60.00"), rate_multi=Decimal("80.00"), rate_match=Decimal("25.00"), sort_order=1),
        Device(tenant_id=tenant.id, name="PS5 - 02", device_type="PS5", rate_single=Decimal("60.00"), rate_multi=Decimal("80.00"), rate_match=Decimal("25.00"), sort_order=2),
        Device(tenant_id=tenant.id, name="VIP Room 01", device_type="VIP", rate_single=Decimal("100.00"), rate_multi=Decimal("130.00"), rate_match=Decimal("40.00"), sort_order=3),
        Device(tenant_id=tenant.id, name="PS4 - 01", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), sort_order=4),
        Device(tenant_id=tenant.id, name="PS4 - 02", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), sort_order=5),
        Device(tenant_id=tenant.id, name="PS4 - 03", device_type="PS4", rate_single=Decimal("35.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("15.00"), sort_order=6),
        Device(tenant_id=tenant.id, name="PC Arena - 01", device_type="PC", rate_single=Decimal("30.00"), rate_multi=Decimal("30.00"), rate_match=Decimal("15.00"), sort_order=7),
        Device(tenant_id=tenant.id, name="Billiards - 01", device_type="BILLIARDS", rate_single=Decimal("50.00"), rate_multi=Decimal("50.00"), rate_match=Decimal("20.00"), sort_order=8),
    ]
    db.add_all(devices)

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
    m_coffee = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="قهوة تركي", name_en="Turkish Coffee", price=Decimal("25.00"))
    m_tea = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="شاي", name_en="Tea", price=Decimal("15.00"))
    m_nescafe = MenuItem(tenant_id=tenant.id, category_id=cat_hot.id, name_ar="نسكافيه بالحليب", name_en="Nescafe Milk", price=Decimal("35.00"))
    m_pepsi = MenuItem(tenant_id=tenant.id, category_id=cat_cold.id, name_ar="بيبسي كانز", name_en="Pepsi Can", price=Decimal("20.00"))
    m_water = MenuItem(tenant_id=tenant.id, category_id=cat_cold.id, name_ar="مياه صغيرة", name_en="Water Bottle", price=Decimal("10.00"))
    m_indomie = MenuItem(tenant_id=tenant.id, category_id=cat_snacks.id, name_ar="إندومي", name_en="Indomie", price=Decimal("25.00"))
    m_chips = MenuItem(tenant_id=tenant.id, category_id=cat_snacks.id, name_ar="شيبسي", name_en="Chips", price=Decimal("15.00"))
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

    db.commit()
    return tenant
