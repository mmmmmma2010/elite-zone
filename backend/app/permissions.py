"""The 10 granular staff permissions and role defaults."""

import json

ALL_PERMISSIONS: tuple[str, ...] = (
    "dashboard_sessions",
    "cafeteria",
    "shift_management",
    "apply_discounts",
    "finance",
    "inventory",
    "reports",
    "devices_rates",
    "staff",
    "system_settings",
)

CASHIER_DEFAULT_PERMISSIONS: list[str] = [
    "dashboard_sessions",
    "cafeteria",
    "shift_management",
    "apply_discounts",
]


def default_permissions_for_role(role: str) -> list[str]:
    if role in ("owner", "admin", "super_admin"):
        return list(ALL_PERMISSIONS)
    if role == "manager":
        return [
            "dashboard_sessions",
            "cafeteria",
            "shift_management",
            "apply_discounts",
            "finance",
            "inventory",
            "reports",
            "devices_rates",
        ]
    if role == "staff":
        return list(CASHIER_DEFAULT_PERMISSIONS)
    if role == "cashier":
        return ["dashboard_sessions", "cafeteria", "shift_management"]
    return []


def parse_permissions_json(raw: str | None, role: str) -> list[str]:
    if role in ("owner", "admin", "super_admin"):
        return list(ALL_PERMISSIONS)
    if not raw:
        return default_permissions_for_role(role)
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(p) for p in parsed if p in ALL_PERMISSIONS]
    except Exception:
        pass
    return default_permissions_for_role(role)
