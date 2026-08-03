from app.database import get_cursor, set_search_path

NAV_ITEMS = [
    {"key": "toolbox", "label": "工具集", "path": "/app/tools"},
]

NAV_BY_KEY = {item["key"]: item for item in NAV_ITEMS}
DIRECTORY_NAV_KEYS = {}
PLACEHOLDER_NAV_KEYS = {}
NAV_PARENT_KEYS = {}

_permission_tables_ready = False


def ensure_permission_tables():
    global _permission_tables_ready
    if _permission_tables_ready:
        return

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_directory_permissions (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                directory_id INTEGER NOT NULL REFERENCES directories(id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, directory_id)
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_nav_permissions (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                nav_key VARCHAR(100) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, nav_key)
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_report_permission_state (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                enabled BOOLEAN NOT NULL DEFAULT FALSE,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_report_permissions (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (user_id, report_id)
            )
        """)
    _permission_tables_ready = True


def expand_nav_keys(nav_keys: set[str]) -> set[str]:
    expanded = set(nav_keys)
    for key in list(nav_keys):
        parent = NAV_PARENT_KEYS.get(key)
        while parent:
            expanded.add(parent)
            parent = NAV_PARENT_KEYS.get(parent)
    return expanded


def is_admin(user) -> bool:
    return bool(user and user.get("role") == "admin")


def build_tree(rows: list) -> list:
    dir_map = {d["id"]: {**d, "children": []} for d in rows}
    tree = []
    for d in rows:
        node = dir_map[d["id"]]
        if d.get("parent_id") is None:
            tree.append(node)
        elif d.get("parent_id") in dir_map:
            dir_map[d["parent_id"]]["children"].append(node)
    return tree


def get_all_directory_rows() -> list:
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT * FROM directories ORDER BY parent_id NULLS FIRST, id")
        return list(cur.fetchall())


def get_all_directory_ids() -> set[int]:
    return {row["id"] for row in get_all_directory_rows()}


def get_all_directory_tree() -> list:
    return build_tree(get_all_directory_rows())


def get_all_directories_flat() -> list:
    rows = get_all_directory_rows()
    result = []
    dir_map = {r["id"]: r for r in rows}

    def full_name(row):
        names = [row["name"]]
        parent_id = row.get("parent_id")
        while parent_id in dir_map:
            parent = dir_map[parent_id]
            names.append(parent["name"])
            parent_id = parent.get("parent_id")
        return " / ".join(reversed(names))

    for row in rows:
        result.append({"id": row["id"], "name": full_name(row), "parent_id": row.get("parent_id")})
    return result


def get_user_explicit_directory_ids(user_id: int) -> set[int]:
    ensure_permission_tables()
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT directory_id FROM user_directory_permissions WHERE user_id = %s", (user_id,))
        return {row["directory_id"] for row in cur.fetchall()}


def expand_directory_ids_with_children(directory_ids: set[int]) -> set[int]:
    if not directory_ids:
        return set()
    rows = get_all_directory_rows()
    children_by_parent = {}
    for row in rows:
        children_by_parent.setdefault(row.get("parent_id"), []).append(row["id"])

    expanded = set(directory_ids)
    stack = list(directory_ids)
    while stack:
        current = stack.pop()
        for child_id in children_by_parent.get(current, []):
            if child_id not in expanded:
                expanded.add(child_id)
                stack.append(child_id)
    return expanded


def get_visible_directory_ids(user) -> set[int]:
    if is_admin(user):
        return get_all_directory_ids()
    if not user:
        return set()
    return expand_directory_ids_with_children(get_user_explicit_directory_ids(user["user_id"]))


def can_access_directory(user, directory_id) -> bool:
    if is_admin(user):
        return True
    if directory_id is None:
        return False
    return directory_id in get_visible_directory_ids(user)


def can_access_directory_name(user, directory_name: str) -> bool:
    if is_admin(user):
        return True
    visible_ids = get_visible_directory_ids(user)
    if not visible_ids:
        return False
    return any(row["id"] in visible_ids and row["name"] == directory_name for row in get_all_directory_rows())


def get_default_app_path(user) -> str:
    if can_access_directory_name(user, "报表管理"):
        return "/app"

    nav_keys = get_visible_nav_keys(user)
    for item in NAV_ITEMS:
        if item["key"] in nav_keys:
            return item["path"]
    return "/app"


def get_user_nav_keys(user_id: int) -> set[str]:
    ensure_permission_tables()
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT nav_key FROM user_nav_permissions WHERE user_id = %s", (user_id,))
        return {row["nav_key"] for row in cur.fetchall()}


def get_user_report_ids(user_id: int) -> set[int]:
    ensure_permission_tables()
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT report_id FROM user_report_permissions WHERE user_id = %s", (user_id,))
        return {row["report_id"] for row in cur.fetchall()}


def is_report_permission_enabled(user_id: int) -> bool:
    ensure_permission_tables()
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT enabled FROM user_report_permission_state WHERE user_id = %s", (user_id,))
        row = cur.fetchone()
        return bool(row and row["enabled"])


def get_all_reports_flat() -> list:
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("""
            SELECT r.id, r.name, r.directory_id, d.name AS directory_name
            FROM reports r
            LEFT JOIN directories d ON r.directory_id = d.id
            ORDER BY d.name NULLS LAST, r.created_at DESC, r.id DESC
        """)
        return list(cur.fetchall())


def get_nav_keys_for_directory_ids(directory_ids: set[int]) -> set[str]:
    if not directory_ids:
        return set()

    rows = get_all_directory_rows()
    visible_ids = expand_directory_ids_with_children(directory_ids)
    nav_keys = set()
    for row in rows:
        if row["id"] in visible_ids:
            nav_key = DIRECTORY_NAV_KEYS.get(row["name"])
            if nav_key:
                nav_keys.add(nav_key)
    return expand_nav_keys(nav_keys)


def get_visible_nav_keys(user) -> set[str]:
    if is_admin(user):
        return {item["key"] for item in NAV_ITEMS}
    if not user:
        return set()
    directory_nav_keys = get_nav_keys_for_directory_ids(get_user_explicit_directory_ids(user["user_id"]))
    return expand_nav_keys(get_user_nav_keys(user["user_id"]) | directory_nav_keys)


def can_access_nav(user, nav_key: str) -> bool:
    if is_admin(user):
        return True
    return nav_key in get_visible_nav_keys(user)


def require_nav_access(user, nav_key: str):
    from fastapi import HTTPException
    if not can_access_nav(user, nav_key):
        raise HTTPException(status_code=403, detail="无权访问该功能")


def get_filtered_directory_tree(user) -> list:
    rows = get_all_directory_rows()
    if is_admin(user):
        return build_tree(rows)

    visible_ids = get_visible_directory_ids(user)
    if not visible_ids:
        return []

    row_by_id = {row["id"]: row for row in rows}
    included_ids = set(visible_ids)
    for directory_id in list(visible_ids):
        parent_id = row_by_id.get(directory_id, {}).get("parent_id")
        while parent_id in row_by_id:
            included_ids.add(parent_id)
            parent_id = row_by_id[parent_id].get("parent_id")

    return build_tree([row for row in rows if row["id"] in included_ids])


def can_access_report(user, report_id: int) -> bool:
    if is_admin(user):
        return True
    if not user:
        return False
    user_id = user["user_id"]
    if not is_report_permission_enabled(user_id):
        return True
    return report_id in get_user_report_ids(user_id)


def get_user_permission_map(user_id: int) -> dict:
    directory_ids = get_user_explicit_directory_ids(user_id)
    return {
        "directory_ids": directory_ids,
        "nav_keys": get_user_nav_keys(user_id) | get_nav_keys_for_directory_ids(directory_ids),
        "report_ids": get_user_report_ids(user_id),
        "report_permission_enabled": is_report_permission_enabled(user_id),
    }


def replace_user_permissions(
    user_id: int,
    directory_ids: list[int],
    nav_keys: list[str],
    report_ids: list[int] | None = None,
    report_permission_enabled: bool = False,
):
    ensure_permission_tables()
    valid_nav_keys = {item["key"] for item in NAV_ITEMS}
    directory_ids = list(dict.fromkeys(directory_ids))
    nav_key_set = {key for key in nav_keys if key in valid_nav_keys}
    nav_key_set.update(get_nav_keys_for_directory_ids(set(directory_ids)))
    nav_keys = sorted(nav_key_set)
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("DELETE FROM user_directory_permissions WHERE user_id = %s", (user_id,))
        cur.execute("DELETE FROM user_nav_permissions WHERE user_id = %s", (user_id,))
        cur.execute("DELETE FROM user_report_permissions WHERE user_id = %s", (user_id,))
        cur.execute(
            """
            INSERT INTO user_report_permission_state (user_id, enabled, updated_at)
            VALUES (%s, %s, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, report_permission_enabled),
        )
        for directory_id in directory_ids:
            cur.execute(
                "INSERT INTO user_directory_permissions (user_id, directory_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (user_id, directory_id),
            )
        for nav_key in nav_keys:
            cur.execute(
                "INSERT INTO user_nav_permissions (user_id, nav_key) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (user_id, nav_key),
            )
        if report_permission_enabled and report_ids is not None:
            for report_id in report_ids:
                cur.execute(
                    "INSERT INTO user_report_permissions (user_id, report_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                    (user_id, report_id),
                )
