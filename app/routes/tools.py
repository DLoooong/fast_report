from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, HTMLResponse

from app.auth import require_login
from app.services.permissions import require_nav_access
from app.template_utils import get_template_context


router = APIRouter(prefix="/app/tools")
BASE_DIR = Path(__file__).resolve().parents[2]

TOOLBOX_TOOLS = [
    {
        "key": "coord_converter",
        "name": "地图坐标系转换工具",
        "tag": "坐标转换",
        "description": "支持 WGS84、GCJ02、BD09 坐标系互转，适用于地图数据校准与核验。",
        "icon": "🧭",
        "accent_class": "accent-blue",
        "icon_class": "icon-blue",
        "path": "/app/tools/coord_converter",
    },
    {
        "key": "concat_text",
        "name": "文本批量拼接工具",
        "tag": "文本处理",
        "description": "批量拼接文本前后缀、分隔符和换行，快速生成 SQL 条件或配置片段。",
        "icon": "🧩",
        "accent_class": "accent-green",
        "icon_class": "icon-green",
        "path": "/app/tools/concat_text",
    },
    {
        "key": "convert_timestamp",
        "name": "时间戳转换工具",
        "tag": "时间转换",
        "description": "秒级、毫秒级时间戳与日期时间互转，并可快速获取当前时间戳。",
        "icon": "⏱",
        "accent_class": "accent-orange",
        "icon_class": "icon-orange",
        "path": "/app/tools/convert_timestamp",
    },
    {
        "key": "analyze_json",
        "name": "JSON数据解析工具",
        "tag": "JSON 解析",
        "description": "解析 JSON 数据，提取关键字段并支持表格化查看。",
        "icon": "🧾",
        "accent_class": "accent-purple",
        "icon_class": "icon-purple",
        "path": "/app/tools/analyze_json",
    },
    {
        "key": "excel2ddl",
        "name": "Excel转DDL生成工具",
        "tag": "DDL 生成",
        "description": "读取 Excel 字段模板，生成 Hive 或 PostgreSQL 建表 DDL。",
        "icon": "📊",
        "accent_class": "accent-red",
        "icon_class": "icon-red",
        "path": "/app/tools/excel2ddl",
    },
]


def _render_tool(request: Request, template_name: str, title: str):
    require_login(request)
    require_nav_access(request.state.user, "toolbox")
    return request.app.state.templates.TemplateResponse(
        template_name,
        {"request": request, "title": title},
    )


@router.get("", response_class=HTMLResponse)
async def toolbox_page(request: Request):
    require_login(request)
    require_nav_access(request.state.user, "toolbox")
    return request.app.state.templates.TemplateResponse(
        "index.html",
        get_template_context(request, "tools", tools=TOOLBOX_TOOLS),
    )


@router.get("/coord_converter", response_class=HTMLResponse)
async def coord_converter(request: Request):
    return _render_tool(request, "tools/coord_converter.html", "地图坐标系转换工具")


@router.get("/concat_text", response_class=HTMLResponse)
async def concat_text(request: Request):
    return _render_tool(request, "tools/concat_text.html", "文本批量拼接工具")


@router.get("/convert_timestamp", response_class=HTMLResponse)
async def convert_timestamp(request: Request):
    return _render_tool(request, "tools/convert_timestamp.html", "时间戳转换工具")


@router.get("/analyze_json", response_class=HTMLResponse)
async def analyze_json(request: Request):
    return _render_tool(request, "tools/analyze_json.html", "JSON数据解析工具")


@router.get("/excel2ddl/template")
async def excel2ddl_template(request: Request):
    require_login(request)
    require_nav_access(request.state.user, "toolbox")
    return FileResponse(
        BASE_DIR / "resources" / "template.xlsx",
        filename="DDL生成模板.xlsx",
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@router.get("/excel2ddl", response_class=HTMLResponse)
async def excel2ddl(request: Request):
    return _render_tool(request, "tools/excel2ddl.html", "Excel转DDL生成工具")
