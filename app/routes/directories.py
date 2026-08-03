"""
目录管理路由模块
"""
from fastapi import APIRouter, Request, Form, Query
from fastapi.responses import HTMLResponse, RedirectResponse, JSONResponse
from app.auth import require_admin, require_login
from app.database import get_cursor, set_search_path

router = APIRouter(prefix="/app/directories", tags=["目录管理"])


def parse_parent_id(parent_id: str | None) -> int | None:
    if not parent_id:
        return None
    return int(parent_id)


FIXED_DIRECTORY_NAMES = {
    "报表管理",
}


def get_directory_tree(user=None):
    """获取目录树结构"""
    from app.services.permissions import get_all_directory_tree, get_filtered_directory_tree
    return get_filtered_directory_tree(user) if user else get_all_directory_tree()


def build_tree(dirs: list) -> list:
    """构建目录树"""
    from app.services.permissions import build_tree as build_directory_tree
    return build_directory_tree(dirs)


@router.get("/tree", response_class=JSONResponse)
async def get_tree(request: Request):
    """获取目录树 JSON（用于前端动态渲染）"""
    require_login(request)
    tree = get_directory_tree(request.state.user)
    return JSONResponse(tree)


@router.post("/create")
async def create_directory(
    request: Request,
    name: str = Form(...),
    parent_id: str | None = Form(None),
):
    """创建新目录（管理员）"""
    require_admin(request)

    if not name.strip():
        return RedirectResponse(url="/app?error=目录名称不能为空", status_code=302)

    parent_directory_id = parse_parent_id(parent_id)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        if parent_directory_id is not None:
            cur.execute("SELECT name FROM directories WHERE id = %s", (parent_directory_id,))
            parent_directory = cur.fetchone()
            if not parent_directory:
                return RedirectResponse(url="/app?error=上级目录不存在", status_code=302)
            if parent_directory["name"] in FIXED_DIRECTORY_NAMES:
                return RedirectResponse(url="/app?error=不允许在报表管理目录下创建目录", status_code=302)
        cur.execute(
            "INSERT INTO directories (name, parent_id) VALUES (%s, %s)",
            (name.strip(), parent_directory_id),
        )

    return RedirectResponse(url=f"/app?msg=目录「{name}」创建成功", status_code=302)


@router.post("/{directory_id}/edit")
async def edit_directory(
    request: Request,
    directory_id: int,
    name: str = Form(...),
    parent_id: str | None = Form(None),
):
    """编辑目录（管理员）"""
    require_admin(request)

    parent_directory_id = parse_parent_id(parent_id)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute(
            "UPDATE directories SET name = %s, parent_id = %s WHERE id = %s",
            (name.strip(), parent_directory_id, directory_id),
        )

    return RedirectResponse(url="/app?msg=目录已更新", status_code=302)


@router.post("/{directory_id}/delete")
async def delete_directory(request: Request, directory_id: int):
    """删除目录（管理员）"""
    require_admin(request)

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("SELECT name FROM directories WHERE id = %s", (directory_id,))
        directory = cur.fetchone()
        if not directory:
            return RedirectResponse(url="/app?error=目录不存在", status_code=302)
        if directory["name"] in FIXED_DIRECTORY_NAMES:
            return RedirectResponse(url="/app?error=固定目录不允许删除", status_code=302)

        # 将子目录移到根目录
        cur.execute(
            "UPDATE directories SET parent_id = NULL WHERE parent_id = %s",
            (directory_id,),
        )
        # 将关联的报表目录清空
        cur.execute(
            "UPDATE reports SET directory_id = NULL WHERE directory_id = %s",
            (directory_id,),
        )
        # 删除目录
        cur.execute("DELETE FROM directories WHERE id = %s", (directory_id,))

    return RedirectResponse(url="/app?msg=目录已删除", status_code=302)
