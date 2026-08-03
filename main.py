"""
报表管理系统 - FastAPI 应用入口
基于 FastAPI + Jinja2 + HTMX 的一体化架构
"""

import json
import re
from pathlib import Path
from datetime import date

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.exceptions import HTTPException

from config import config
from app.auth import get_current_user, process_auth_middleware
from app.database import get_cursor, set_search_path
from app.json_utils import safe_json

# ============================================================
# 创建 FastAPI 应用
# ============================================================

app = FastAPI(
    title="报表管理系统",
    description="基于 PostgreSQL 的轻量级报表平台",
    version="1.0.0",
)

# ============================================================
# 中间件
# ============================================================

@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    """认证中间件 — 将当前用户注入到 request.state"""
    await process_auth_middleware(request)
    response = await call_next(request)
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    if exc.status_code == 401:
        if request.headers.get("HX-Request"):
            return HTMLResponse("", status_code=401, headers={"HX-Redirect": "/"})
        return RedirectResponse(url="/", status_code=302)
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

# ============================================================
# 静态文件 & 模板
# ============================================================

BASE_DIR = Path(__file__).parent

app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")

templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))


# ============================================================
# 模板全局函数
# ============================================================

def get_directory_tree():
    """获取完整目录树（供模板使用）"""
    from app.database import get_cursor, set_search_path
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT * FROM directories ORDER BY parent_id NULLS FIRST, id")
        rows = list(cur.fetchall())

    dir_map = {d["id"]: {**d, "children": []} for d in rows}
    tree = []
    for d in rows:
        node = dir_map[d["id"]]
        if d["parent_id"] is None:
            tree.append(node)
        elif d["parent_id"] in dir_map:
            dir_map[d["parent_id"]]["children"].append(node)
    return tree


def get_all_directories():
    """获取所有目录列表（扁平，供表单下拉使用）"""
    from app.database import get_cursor, set_search_path
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT id, name, parent_id FROM directories ORDER BY parent_id NULLS FIRST, id")
        rows = cur.fetchall()

    # 带层级前缀
    result = []
    dir_map = {r["id"]: r["name"] for r in rows}
    for r in rows:
        if r["parent_id"] is None:
            result.append({"id": r["id"], "name": r["name"]})
        else:
            parent_name = dir_map.get(r["parent_id"], "")
            result.append({"id": r["id"], "name": f"{parent_name} / {r['name']}"})
    return result


def dom_id(value):
    """Make field names safe for DOM ids."""
    return re.sub(r"[^a-zA-Z0-9_-]", lambda m: format(ord(m.group(0)), "x"), str(value or ""))


def get_all_datasources():
    """获取所有数据源列表（供表单下拉使用）"""
    from app.database import get_cursor, set_search_path
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT id, name, db_type FROM data_sources ORDER BY db_type, name")
        return cur.fetchall()


templates.env.globals["get_directory_tree"] = get_directory_tree
templates.env.globals["get_all_directories"] = get_all_directories
templates.env.globals["get_all_datasources"] = get_all_datasources
templates.env.globals["today"] = date.today().strftime("%Y-%m-%d")
def parse_json(value):
    """Jinja2 过滤器：解析 JSON 字符串"""
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, dict):
        return value
    try:
        return json.loads(value)
    except (json.JSONDecodeError, TypeError):
        return []


templates.env.filters["asjson"] = safe_json
templates.env.filters["fromjson"] = parse_json
templates.env.filters["dom_id"] = dom_id


# 把 templates 挂到 app.state 上方便路由访问
app.state.templates = templates


# ============================================================
# 注册路由
# ============================================================

from app.template_utils import get_template_context
from app.routes.auth import router as auth_router
from app.routes.reports import router as reports_router
from app.routes.directories import router as directories_router
from app.routes.datasources import router as datasources_router
from app.routes.users import router as users_router
from app.routes.tools import router as tools_router

app.include_router(auth_router)
app.include_router(reports_router)
app.include_router(directories_router)
app.include_router(datasources_router)
app.include_router(users_router)
app.include_router(tools_router)


# ============================================================
# 页面路由
# ============================================================

@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    """登录页面"""
    user = get_current_user(request)
    if user:
        return RedirectResponse(url="/app")
    error = request.query_params.get("error", "")
    return templates.TemplateResponse("login.html", {
        "request": request,
        "error": error,
    })


@app.get("/app", response_class=HTMLResponse)
async def main_page(request: Request):
    """主页面 - 报表管理总览"""
    from app.auth import require_login
    from app.services.permissions import can_access_directory_name, get_default_app_path
    require_login(request)
    if not can_access_directory_name(request.state.user, "报表管理"):
        return RedirectResponse(url=get_default_app_path(request.state.user), status_code=302)
    return templates.TemplateResponse("index.html", get_template_context(request, "reports_manage"))


@app.get("/app/reports/add", response_class=HTMLResponse)
async def reports_add_page(request: Request):
    """新增报表页面"""
    from app.auth import require_admin
    require_admin(request)
    return templates.TemplateResponse("index.html", get_template_context(request, "add_report"))


@app.get("/app/placeholder/{name}", response_class=HTMLResponse)
async def placeholder_page(request: Request, name: str):
    """空白占位页面"""
    from app.auth import require_login
    from app.services.permissions import PLACEHOLDER_NAV_KEYS, require_nav_access
    require_login(request)
    nav_key = PLACEHOLDER_NAV_KEYS.get(name)
    if nav_key:
        require_nav_access(request.state.user, nav_key)
    return templates.TemplateResponse("index.html", get_template_context(request, "placeholder",
        placeholder_name=name,
    ))


# ============================================================
# 健康检查
# ============================================================

@app.get("/health")
async def health_check():
    """健康检查接口"""
    try:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            cur.execute("SELECT 1")
        return {"status": "ok", "database": "connected"}
    except Exception as e:
        return {"status": "error", "database": str(e)}


# ============================================================
# 启动入口
# ============================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host=config.APP_HOST,
        port=config.APP_PORT,
        reload=True,
        log_level="info",
    )
