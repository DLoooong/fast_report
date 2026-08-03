"""
模板工具 - 提供公共模板上下文（避免循环导入）
"""
from fastapi import Request
from app.database import get_cursor, set_search_path
from app.services.permissions import (
    NAV_ITEMS,
    get_all_directories_flat,
    get_filtered_directory_tree,
    get_visible_nav_keys,
)
from app.services.report import get_reports_for_user


def get_template_context(request: Request, page: str, **extra) -> dict:
    """构建模板渲染所需的基础上下文（所有路由共用）"""
    user = request.state.user
    reports = get_reports_for_user(user)
    total_reports = len(reports)

    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT COUNT(*) AS cnt FROM directories")
        total_dirs = cur.fetchone()["cnt"]
        cur.execute("SELECT COUNT(*) AS cnt FROM data_sources")
        total_datasources = cur.fetchone()["cnt"]
        cur.execute("SELECT COUNT(*) AS cnt FROM users")
        total_users = cur.fetchone()["cnt"]

    ctx = {
        "request": request,
        "user": user,
        "page": page,
        "reports": reports,
        "directory_tree": get_filtered_directory_tree(user),
        "all_directories": get_all_directories_flat(),
        "visible_nav_keys": get_visible_nav_keys(user),
        "nav_items": NAV_ITEMS,
        "stats": {
            "total_users": total_users,
            "total_datasources": total_datasources,
            "total_dirs": total_dirs,
            "total_reports": total_reports,
        },
    }
    ctx.update(extra)
    return ctx
