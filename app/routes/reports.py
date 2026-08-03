"""
报表管理路由模块
"""
import json
from fastapi import APIRouter, Request, Form, Query
from fastapi.responses import HTMLResponse, RedirectResponse, StreamingResponse, JSONResponse
from app.auth import require_admin, require_login
from app.services.report import (
    get_all_reports,
    get_report_by_id,
    get_report_for_user,
    create_report,
    update_report,
    delete_report,
    validate_sql,
    execute_report_sql,
    build_default_filter_params,
    report_filter_context,
    resolve_date_filter_default_value,
)
from app.services.excel_service import export_to_excel
from app.database import get_cursor, set_search_path, test_datasource_connection, get_connection_for_datasource
from app.template_utils import get_template_context
from app.services.permissions import can_access_directory_name, get_default_app_path
from config import config

router = APIRouter(tags=["报表管理"])

FIXED_DIRECTORY_NAMES = {"报表管理"}


def _is_under_fixed_directory(cursor, directory_id: int) -> bool:
    """检查目录是否是固定目录或其子孙目录"""
    cur_id = directory_id
    while cur_id is not None:
        cursor.execute("SELECT name, parent_id FROM directories WHERE id = %s", (cur_id,))
        row = cursor.fetchone()
        if not row:
            return False
        if row["name"] in FIXED_DIRECTORY_NAMES:
            return True
        cur_id = row["parent_id"]
    return False


def collect_filter_params(request: Request) -> dict:
    filters = {}
    for key in request.query_params.keys():
        if not key.startswith("filter_"):
            continue
        values = [value for value in request.query_params.getlist(key) if value]
        if not values:
            continue
        filters[key] = values if len(values) > 1 else values[0]
    return filters


@router.get("/app/reports/manage", response_class=HTMLResponse)
async def reports_manage_page(request: Request):
    """报表管理页面"""
    require_login(request)
    if not can_access_directory_name(request.state.user, "报表管理"):
        return RedirectResponse(url=get_default_app_path(request.state.user), status_code=302)
    return request.app.state.templates.TemplateResponse("index.html", get_template_context(request, "reports_manage",
        page_config={"page_size": config.PAGE_SIZE},
    ))


@router.post("/app/reports/create")
async def reports_create(
    request: Request,
    name: str = Form(...),
    sql_statement: str = Form(...),
    directory_id: str = Form(""),
    data_source_id: str = Form(""),
    field_configs_json: str = Form("[]"),
):
    """创建新报表（管理员）"""
    require_admin(request)
    field_configs = json.loads(field_configs_json) if field_configs_json else []

    dir_id = int(directory_id) if directory_id and directory_id.strip() else None
    if dir_id is not None:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            if _is_under_fixed_directory(cur, dir_id):
                return RedirectResponse(url="/app/reports/add?error=不允许将报表归属到报表管理目录下", status_code=302)

    ds_id = int(data_source_id) if data_source_id and data_source_id.strip() else None
    try:
        validate_sql(sql_statement, ds_id)
    except ValueError as e:
        return RedirectResponse(url=f"/app/reports/add?error=SQL 校验失败: {str(e)}", status_code=302)

    from app.services.report import sync_legacy_fields
    date_field, filter_fields, column_headers = sync_legacy_fields(field_configs)

    create_report(
        name=name,
        sql_statement=sql_statement,
        directory_id=dir_id,
        filter_fields=filter_fields,
        date_field=date_field,
        data_source_id=ds_id,
        column_headers=column_headers,
        field_configs=field_configs,
    )

    return RedirectResponse(url="/app?msg=报表创建成功", status_code=302)


@router.post("/app/reports/{report_id}/edit")
async def reports_edit(
    request: Request,
    report_id: int,
    name: str = Form(...),
    sql_statement: str = Form(...),
    directory_id: str = Form(""),
    data_source_id: str = Form(""),
    field_configs_json: str = Form("[]"),
):
    """编辑报表（管理员）"""
    require_admin(request)
    field_configs = json.loads(field_configs_json) if field_configs_json else []

    dir_id = int(directory_id) if directory_id and directory_id.strip() else None
    if dir_id is not None:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            if _is_under_fixed_directory(cur, dir_id):
                return RedirectResponse(url=f"/app/reports/{report_id}/edit?error=不允许将报表归属到报表管理目录下", status_code=302)

    ds_id = int(data_source_id) if data_source_id and data_source_id.strip() else None
    try:
        validate_sql(sql_statement, ds_id)
    except ValueError as e:
        return RedirectResponse(url=f"/app/reports/{report_id}/edit?error=SQL 校验失败: {str(e)}", status_code=302)

    from app.services.report import sync_legacy_fields
    date_field, filter_fields, column_headers = sync_legacy_fields(field_configs)

    update_report(
        report_id=report_id,
        name=name,
        sql_statement=sql_statement,
        directory_id=dir_id,
        date_field=date_field,
        data_source_id=ds_id,
        filter_fields=filter_fields,
        column_headers=column_headers,
        field_configs=field_configs,
    )

    return RedirectResponse(url="/app?msg=报表更新成功", status_code=302)


@router.post("/app/reports/{report_id}/delete")
async def reports_delete(request: Request, report_id: int):
    """删除报表（管理员）"""
    require_admin(request)
    delete_report(report_id)
    return RedirectResponse(url="/app?msg=报表已删除", status_code=302)


@router.post("/app/reports/validate-sql")
async def reports_validate_sql(request: Request, sql_statement: str = Form(...), data_source_id: str = Form("")):
    """校验 SQL 语句（AJAX 接口）"""
    require_admin(request)
    ds_id = int(data_source_id) if data_source_id and data_source_id.strip() else None
    try:
        result = validate_sql(sql_statement, ds_id)
        return JSONResponse({
            "valid": True,
            "message": f"校验通过，返回 {result['row_count']} 行，{result['column_count']} 列",
            "columns": result["columns"],
        })
    except ValueError as e:
        return JSONResponse({"valid": False, "message": str(e), "columns": []})


@router.get("/app/reports/{report_id}/view", response_class=HTMLResponse)
async def reports_view(request: Request, report_id: int):
    """查看报表数据"""
    require_login(request)
    report = get_report_for_user(report_id, request.state.user)
    if not report:
        return HTMLResponse("<div class='empty-state'>报表不存在或无权访问</div>", status_code=403)

    from datetime import date
    today = date.today().strftime("%Y-%m-%d")
    default_filters = build_default_filter_params(report.get("field_configs") or [], today)

    try:
        result = execute_report_sql(
            report_id=report_id,
            start_date=today,
            end_date=today,
            filters=default_filters if default_filters else None,
            page=1,
        )
    except ValueError as e:
        return HTMLResponse(f"<div class='alert alert-warn'>⚠️ {str(e)}</div>")

    return request.app.state.templates.TemplateResponse("index.html", get_template_context(request, "report_view",
        report=report,
        result=result,
        today=today,
        resolve_date_filter_default_value=resolve_date_filter_default_value,
        page_config={"page_size": config.PAGE_SIZE},
    ))


@router.get("/app/reports/{report_id}/data")
async def reports_data(
    request: Request,
    report_id: int,
    page: int = Query(1, ge=1),
    start_date: str = Query(None),
    end_date: str = Query(None),
):
    """获取报表数据（HTMX 分页 / 刷新）"""
    require_login(request)
    report = get_report_for_user(report_id, request.state.user)
    if not report:
        return HTMLResponse("<tr><td colspan='99'>报表不存在或无权访问</td></tr>", status_code=403)

    filters = collect_filter_params(request)

    try:
        result = execute_report_sql(
            report_id=report_id,
            start_date=start_date,
            end_date=end_date,
            filters=filters if filters else None,
            page=page,
        )
    except ValueError as e:
        return HTMLResponse(f'<tr><td colspan="99"><div class="alert alert-warn">⚠️ {str(e)}</div></td></tr>')

    return request.app.state.templates.TemplateResponse("partials/report_table.html", {
        "request": request,
        "user": request.state.user,
        "report": report,
        "result": result,
    })


@router.get("/app/reports/{report_id}/export")
async def reports_export(
    request: Request,
    report_id: int,
    start_date: str = Query(None),
    end_date: str = Query(None),
):
    """导出报表为 Excel"""
    require_login(request)
    report = get_report_for_user(report_id, request.state.user)
    if not report:
        return HTMLResponse("报表不存在或无权访问", status_code=403)

    filters = collect_filter_params(request)

    try:
        result = execute_report_sql(
            report_id=report_id,
            start_date=start_date,
            end_date=end_date,
            filters=filters if filters else None,
            page=1,
            page_size=999999,
        )
    except ValueError as e:
        return HTMLResponse(f"导出失败: {str(e)}", status_code=500)

    excel_file = export_to_excel(
        columns=result["columns"],
        rows=result["rows"],
        title=report["name"],
        field_configs=result.get("field_configs"),
    )

    from urllib.parse import quote
    from datetime import date
    today_str = date.today().strftime("%Y%m%d")
    filename = f"{report['name']}_{today_str}.xlsx"
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.get("/app/reports/{report_id}/filter-options")
async def reports_filter_options(
    request: Request,
    report_id: int,
    field_name: str = Query(...),
    start_date: str = Query(None),
    end_date: str = Query(None),
):
    """获取报表筛选字段的动态可选值"""
    require_login(request)
    report = get_report_for_user(report_id, request.state.user)
    if not report:
        return JSONResponse({"options": [], "error": "报表不存在或无权访问"}, status_code=403)

    try:
        from datetime import date
        from app.services.report import (
            replace_date_variables,
            _get_db_type_for_report,
            quote_identifier,
            report_filter_context,
            build_date_range_condition,
            build_filter_conditions,
            append_outer_where,
        )
        from app.database import execute_query, get_connection_for_datasource

        sql = report["sql_statement"]
        ds_id = report.get("data_source_id")
        db_type = _get_db_type_for_report(ds_id)

        conn = None
        if ds_id:
            with get_cursor(commit=False) as cur:
                set_search_path(cur)
                cur.execute("SELECT * FROM data_sources WHERE id = %s", (ds_id,))
                ds = cur.fetchone()
            if ds:
                conn = get_connection_for_datasource(ds)

        # 替换日期变量后查询 DISTINCT 值
        sql = replace_date_variables(sql)
        today = date.today().strftime("%Y-%m-%d")
        start_date = start_date or today
        end_date = end_date or start_date

        field_configs, filter_fields, date_field, _ = report_filter_context(report)
        if field_configs and field_name not in {f.get("name") for f in field_configs}:
            return JSONResponse({"options": [], "error": "字段不存在"}, status_code=400)

        active_filters = collect_filter_params(request)
        active_filters.pop(f"filter_{field_name}", None)
        active_filters.pop(f"filter_{field_name}_start", None)
        active_filters.pop(f"filter_{field_name}_end", None)

        sql = replace_date_variables(sql, start_date, end_date)
        base_sql = f"SELECT * FROM ({sql}) AS _base"
        query_params = {}

        if date_field and start_date and end_date:
            date_where, date_params = build_date_range_condition(date_field, start_date, end_date, db_type=db_type)
            if date_where:
                base_sql = append_outer_where(base_sql, date_where)
                query_params.update(date_params)

        sibling_filters = [f for f in filter_fields if f.get("name") != field_name]
        if active_filters and sibling_filters:
            filter_where, filter_params = build_filter_conditions(sibling_filters, active_filters, db_type=db_type)
            if filter_where:
                base_sql = append_outer_where(base_sql, filter_where)
                query_params.update(filter_params)

        quoted_field = quote_identifier(field_name, db_type)
        distinct_sql = f"SELECT DISTINCT {quoted_field} AS val FROM ({base_sql}) AS _sub WHERE {quoted_field} IS NOT NULL ORDER BY val LIMIT 500"

        _, rows = execute_query(distinct_sql, query_params or None, timeout=10, conn=conn, db_type=db_type)
        options = [str(row["val"]) for row in rows if row["val"] is not None]

        return JSONResponse({"options": options})
    except Exception as e:
        return JSONResponse({"options": [], "error": str(e)})


@router.get("/app/reports/{report_id}/edit-form")
async def reports_edit_form(request: Request, report_id: int):
    """获取编辑报表弹窗 HTML"""
    require_admin(request)
    report = get_report_by_id(report_id)
    if not report:
        return HTMLResponse("<p>报表不存在</p>")

    # 获取所有数据源
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT id, name, db_type FROM data_sources ORDER BY name")
        data_sources = cur.fetchall()

    return request.app.state.templates.TemplateResponse("partials/edit_report_modal.html", {
        "request": request,
        "report": report,
        "data_sources": data_sources,
        "all_directories": get_template_context(request, "edit_report")["all_directories"],
    })
