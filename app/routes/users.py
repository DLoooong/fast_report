from fastapi import APIRouter, Request, Form
from fastapi.responses import HTMLResponse, RedirectResponse

from app.auth import hash_password, require_admin
from app.database import get_cursor, set_search_path
from app.services.permissions import (
    DIRECTORY_NAV_KEYS,
    NAV_ITEMS,
    ensure_permission_tables,
    expand_nav_keys,
    get_all_directories_flat,
    get_all_reports_flat,
    replace_user_permissions,
)
from app.template_utils import get_template_context

router = APIRouter(prefix="/app/users", tags=["用户管理"])


def _load_users_with_permissions():
    ensure_permission_tables()
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT id, username, role, created_at FROM users ORDER BY id")
        users = list(cur.fetchall())
        if not users:
            return []

        user_ids = [user["id"] for user in users]
        cur.execute(
            "SELECT id, name, parent_id FROM directories ORDER BY parent_id NULLS FIRST, id"
        )
        directories = list(cur.fetchall())
        cur.execute(
            "SELECT user_id, directory_id FROM user_directory_permissions WHERE user_id = ANY(%s)",
            (user_ids,),
        )
        directory_rows = list(cur.fetchall())
        cur.execute(
            "SELECT user_id, nav_key FROM user_nav_permissions WHERE user_id = ANY(%s)",
            (user_ids,),
        )
        nav_rows = list(cur.fetchall())
        cur.execute(
            "SELECT user_id, report_id FROM user_report_permissions WHERE user_id = ANY(%s)",
            (user_ids,),
        )
        report_rows = list(cur.fetchall())
        cur.execute(
            "SELECT user_id, enabled FROM user_report_permission_state WHERE user_id = ANY(%s)",
            (user_ids,),
        )
        report_state_rows = list(cur.fetchall())

    children_by_parent = {}
    directory_by_id = {}
    for directory in directories:
        directory_by_id[directory["id"]] = directory
        children_by_parent.setdefault(directory.get("parent_id"), []).append(directory["id"])

    def expand_directory_ids(directory_ids: set[int]) -> set[int]:
        expanded = set(directory_ids)
        stack = list(directory_ids)
        while stack:
            current = stack.pop()
            for child_id in children_by_parent.get(current, []):
                if child_id not in expanded:
                    expanded.add(child_id)
                    stack.append(child_id)
        return expanded

    directory_ids_by_user = {user_id: set() for user_id in user_ids}
    nav_keys_by_user = {user_id: set() for user_id in user_ids}
    report_ids_by_user = {user_id: set() for user_id in user_ids}
    report_enabled_by_user = {row["user_id"]: bool(row["enabled"]) for row in report_state_rows}

    for row in directory_rows:
        directory_ids_by_user.setdefault(row["user_id"], set()).add(row["directory_id"])
    for row in nav_rows:
        nav_keys_by_user.setdefault(row["user_id"], set()).add(row["nav_key"])
    for row in report_rows:
        report_ids_by_user.setdefault(row["user_id"], set()).add(row["report_id"])

    for user in users:
        user_id = user["id"]
        directory_ids = directory_ids_by_user.get(user_id, set())
        visible_directory_ids = expand_directory_ids(directory_ids)
        directory_nav_keys = {
            DIRECTORY_NAV_KEYS[directory_by_id[directory_id]["name"]]
            for directory_id in visible_directory_ids
            if directory_id in directory_by_id and directory_by_id[directory_id]["name"] in DIRECTORY_NAV_KEYS
        }
        user["permission_directory_ids"] = directory_ids
        user["permission_nav_keys"] = expand_nav_keys(nav_keys_by_user.get(user_id, set()) | directory_nav_keys)
        user["permission_report_ids"] = report_ids_by_user.get(user_id, set())
        user["report_permission_enabled"] = report_enabled_by_user.get(user_id, False)
    return users


def _parse_int_list(values: list[str]) -> list[int]:
    result = []
    for value in values:
        try:
            result.append(int(value))
        except (TypeError, ValueError):
            continue
    return result


@router.get("", response_class=HTMLResponse)
async def users_page(request: Request):
    require_admin(request)
    managed_users = _load_users_with_permissions()
    permission_directories = get_all_directories_flat()
    permission_reports = get_all_reports_flat()
    context = get_template_context(
        request,
        "users",
        managed_users=managed_users,
        permission_directories=permission_directories,
        permission_reports=permission_reports,
        permission_nav_items=NAV_ITEMS,
    )
    return request.app.state.templates.TemplateResponse("index.html", context)


@router.post("/create")
async def create_user(
    request: Request,
    username: str = Form(...),
    password: str = Form(...),
    role: str = Form("user"),
):
    require_admin(request)
    username = username.strip()
    role = "admin" if role == "admin" else "user"
    if not username or not password:
        return RedirectResponse(url="/app/users?error=用户名和密码不能为空", status_code=302)

    form = await request.form()
    directory_ids = _parse_int_list(form.getlist("directory_ids"))
    nav_keys = list(form.getlist("nav_keys"))
    report_ids = _parse_int_list(form.getlist("report_ids"))
    report_permission_enabled = form.get("report_permission_enabled") == "1"

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("SELECT id FROM users WHERE username = %s", (username,))
        if cur.fetchone():
            return RedirectResponse(url="/app/users?error=用户名已存在", status_code=302)
        cur.execute(
            "INSERT INTO users (username, password, role) VALUES (%s, %s, %s) RETURNING id",
            (username, hash_password(password), role),
        )
        row = cur.fetchone()
        user_id = row["id"]

    if role != "admin":
        replace_user_permissions(user_id, directory_ids, nav_keys, report_ids, report_permission_enabled)
    return RedirectResponse(url="/app/users?msg=用户创建成功", status_code=302)


@router.post("/{user_id}/permissions")
async def update_user_permissions(
    request: Request,
    user_id: int,
    role: str = Form("user"),
):
    current_user = require_admin(request)
    role = "admin" if role == "admin" else "user"
    if user_id == current_user["user_id"] and role != "admin":
        return RedirectResponse(url="/app/users?error=不能取消当前登录账号的管理员权限", status_code=302)

    form = await request.form()
    directory_ids = _parse_int_list(form.getlist("directory_ids"))
    nav_keys = list(form.getlist("nav_keys"))
    report_ids = _parse_int_list(form.getlist("report_ids"))
    report_permission_enabled = form.get("report_permission_enabled") == "1"

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("UPDATE users SET role = %s WHERE id = %s", (role, user_id))

    if role == "admin":
        replace_user_permissions(user_id, [], [])
    else:
        replace_user_permissions(user_id, directory_ids, nav_keys, report_ids, report_permission_enabled)
    return RedirectResponse(url="/app/users?msg=目录导航访问已更新", status_code=302)


@router.post("/{user_id}/update")
async def update_user(
    request: Request,
    user_id: int,
    username: str = Form(...),
    role: str = Form("user"),
):
    current_user = require_admin(request)
    username = username.strip()
    role = "admin" if role == "admin" else "user"
    if not username:
        return RedirectResponse(url="/app/users?error=用户名不能为空", status_code=302)
    if user_id == current_user["user_id"] and role != "admin":
        return RedirectResponse(url="/app/users?error=不能取消当前登录账号的管理员权限", status_code=302)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("SELECT id FROM users WHERE username = %s AND id <> %s", (username, user_id))
        if cur.fetchone():
            return RedirectResponse(url="/app/users?error=用户名已存在", status_code=302)
        cur.execute("SELECT id FROM users WHERE id = %s", (user_id,))
        if not cur.fetchone():
            return RedirectResponse(url="/app/users?error=用户不存在", status_code=302)
        cur.execute("UPDATE users SET username = %s, role = %s WHERE id = %s", (username, role, user_id))

    if role == "admin":
        replace_user_permissions(user_id, [], [])
    return RedirectResponse(url="/app/users?msg=用户信息已更新", status_code=302)


@router.post("/{user_id}/delete")
async def delete_user(request: Request, user_id: int):
    current_user = require_admin(request)
    if user_id == current_user["user_id"]:
        return RedirectResponse(url="/app/users?error=不能删除当前登录账号", status_code=302)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("SELECT id FROM users WHERE id = %s", (user_id,))
        if not cur.fetchone():
            return RedirectResponse(url="/app/users?error=用户不存在", status_code=302)
        cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
    return RedirectResponse(url="/app/users?msg=用户已删除", status_code=302)


@router.post("/{user_id}/password")
async def reset_user_password(
    request: Request,
    user_id: int,
    password: str = Form(...),
):
    require_admin(request)
    if not password:
        return RedirectResponse(url="/app/users?error=新密码不能为空", status_code=302)
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("UPDATE users SET password = %s WHERE id = %s", (hash_password(password), user_id))
    return RedirectResponse(url="/app/users?msg=密码已重置", status_code=302)
