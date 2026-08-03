"""
数据源管理路由模块
"""
from typing import Optional

from fastapi import APIRouter, Request, Form
from fastapi.responses import HTMLResponse, RedirectResponse, JSONResponse
from app.auth import require_admin
from app.database import get_cursor, set_search_path, test_datasource_connection
from app.template_utils import get_template_context
from config import config

router = APIRouter(prefix="/app/datasources", tags=["数据源管理"])


@router.get("", response_class=HTMLResponse)
async def datasources_page(request: Request):
    """数据源管理页面"""
    require_admin(request)

    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("""
            SELECT id, name, db_type, host, port, database, username, created_at
            FROM data_sources
            ORDER BY db_type, name
        """)
        rows = cur.fetchall()

    datasources = []
    for r in rows:
        datasources.append(dict(r))

    return request.app.state.templates.TemplateResponse("index.html", get_template_context(request, "datasources",
        datasources=datasources,
        page_config={"page_size": config.PAGE_SIZE},
    ))


@router.post("/create")
async def datasource_create(
    request: Request,
    name: str = Form(...),
    db_type: str = Form(...),
    host: str = Form(...),
    port: int = Form(...),
    database: str = Form(...),
    username: str = Form(...),
    password: str = Form(...),
):
    """新增数据源（管理员）"""
    require_admin(request)

    if db_type not in ("postgresql", "mysql", "doris"):
        return RedirectResponse(url="/app/datasources?error=不支持的数据源类型", status_code=302)

    # 默认端口
    if db_type in ("mysql", "doris") and port == 5432:
        port = 9030 if db_type == "doris" else 3306

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("""
            INSERT INTO data_sources (name, db_type, host, port, database, username, password)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (name.strip(), db_type, host.strip(), port, database.strip(), username.strip(), password))

    return RedirectResponse(url="/app/datasources?msg=数据源已添加", status_code=302)


@router.post("/{ds_id}/edit")
async def datasource_edit(
    request: Request,
    ds_id: int,
    name: str = Form(...),
    db_type: str = Form(...),
    host: str = Form(...),
    port: int = Form(...),
    database: str = Form(...),
    username: str = Form(...),
    password: str = Form(...),
):
    """编辑数据源（管理员）"""
    require_admin(request)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        if password:
            cur.execute("""
                UPDATE data_sources SET name=%s, db_type=%s, host=%s, port=%s, database=%s, username=%s, password=%s
                WHERE id=%s
            """, (name.strip(), db_type, host.strip(), port, database.strip(), username.strip(), password, ds_id))
        else:
            cur.execute("""
                UPDATE data_sources SET name=%s, db_type=%s, host=%s, port=%s, database=%s, username=%s
                WHERE id=%s
            """, (name.strip(), db_type, host.strip(), port, database.strip(), username.strip(), ds_id))

    return RedirectResponse(url="/app/datasources?msg=数据源已更新", status_code=302)


@router.post("/{ds_id}/delete")
async def datasource_delete(request: Request, ds_id: int):
    """删除数据源（管理员）"""
    require_admin(request)
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("DELETE FROM data_sources WHERE id = %s", (ds_id,))
    return RedirectResponse(url="/app/datasources?msg=数据源已删除", status_code=302)


@router.post("/test-connection")
async def datasource_test(
    request: Request,
    ds_id: Optional[int] = Form(None),
    name: str = Form(""),
    db_type: str = Form(...),
    host: str = Form(...),
    port: int = Form(...),
    database: str = Form(...),
    username: str = Form(...),
    password: str = Form(""),
):
    """测试数据源连接（AJAX）"""
    require_admin(request)
    saved_password = ""
    if ds_id:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            cur.execute("SELECT password FROM data_sources WHERE id = %s", (ds_id,))
            row = cur.fetchone()
            saved_password = row["password"] if row else ""

    ds = {
        "db_type": db_type,
        "host": host,
        "port": port,
        "database": database,
        "username": username,
        "password": password or saved_password,
    }
    ok, msg = test_datasource_connection(ds)
    return JSONResponse({"ok": ok, "message": msg})


@router.post("/{ds_id}/test-connection")
async def datasource_test_saved(request: Request, ds_id: int):
    """测试已保存数据源连接（AJAX）"""
    require_admin(request)
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("""
            SELECT db_type, host, port, database, username, password
            FROM data_sources
            WHERE id = %s
        """, (ds_id,))
        ds = cur.fetchone()

    if not ds:
        return JSONResponse({"ok": False, "message": "数据源不存在"}, status_code=404)

    ok, msg = test_datasource_connection(dict(ds))
    return JSONResponse({"ok": ok, "message": msg})
