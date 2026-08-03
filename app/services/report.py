import json
import re
from datetime import date, timedelta

from app.database import execute_query, get_connection_for_datasource, get_cursor, set_search_path
from config import config


def quote_identifier(name: str, db_type: str = "postgresql") -> str:
    """Quote a result-column identifier used in generated SQL wrappers."""
    if not isinstance(name, str) or not name or "\x00" in name:
        raise ValueError(f"非法字段名: {name}")
    if db_type in ("mysql", "doris"):
        return f"`{name.replace('`', '``')}`"
    return f'"{name.replace(chr(34), chr(34) + chr(34))}"'


def normalize_field_configs(field_configs: list) -> list:
    if not isinstance(field_configs, list):
        return []
    normalized = []
    for cfg in field_configs:
        if not isinstance(cfg, dict):
            continue
        item = dict(cfg)
        display = item.get("display") or {}
        if isinstance(display, dict):
            display = dict(display)
            rules = []
            for rule in display.get("thresholds") or []:
                if not isinstance(rule, dict):
                    continue
                try:
                    min_value = float(rule.get("min", 0))
                except (TypeError, ValueError):
                    min_value = 0.0
                try:
                    max_value = float(rule.get("max", 100))
                except (TypeError, ValueError):
                    max_value = 100.0
                color = str(rule.get("color") or "").strip() or "#43A047"
                rule_type = rule.get("rule_type") or "numeric"
                normalized_rule = {
                    "rule_type": rule_type,
                    "min": min_value,
                    "max": max_value,
                    "color": color,
                    "label": rule.get("label", ""),
                }
                if rule_type == "numeric":
                    normalized_rule["min_op"] = rule.get("min_op") or "gte"
                    normalized_rule["max_op"] = rule.get("max_op") or "lte"
                else:
                    normalized_rule["match"] = str(rule.get("match") or "").strip()
                    normalized_rule["match_mode"] = rule.get("match_mode") or "exact"
                rules.append(normalized_rule)
            display["thresholds"] = rules
            item["display"] = display
        normalized.append(item)
    return normalized


# ============================================================
# 字段配置工具（v2.0 — 新旧格式兼容）
# ============================================================

def sync_legacy_fields(field_configs: list) -> tuple:
    """从 field_configs 中提取 date_field, filter_fields, column_headers
    用于向后兼容写入旧列。
    返回: (date_field, filter_fields, column_headers)
    """
    date_field = None
    filter_fields = []  # 旧格式 [{name, type}]
    column_headers = {}  # 旧格式 {name: alias}

    for cfg in field_configs:
        name = cfg.get("name", "")
        header = cfg.get("header", name)
        display = cfg.get("display") or {}
        display_type = display.get("type", "text")

        # 提取 column_headers
        if header and header != name:
            column_headers[name] = header

        # 提取 date_field
        if display_type == "date_field":
            date_field = name

        # 提取 filter_fields（旧格式兼容）
        if cfg.get("filterable"):
            filter_config = cfg.get("filter_config") or {}
            mode = filter_config.get("mode", "single")
            is_date = filter_config.get("is_date") or mode == "date"
            old_type = "date" if is_date else "text"
            filter_fields.append({"name": name, "type": old_type})

    return date_field, filter_fields, column_headers


def upgrade_report_field_configs(report: dict) -> dict:
    """将报表的旧格式字段升级为新 field_configs 格式（不修改数据库，仅运行时增强）"""
    if report is None:
        return None

    # 如果已有 field_configs，直接返回
    if report.get("field_configs"):
        try:
            if isinstance(report["field_configs"], str):
                report["field_configs"] = json.loads(report["field_configs"])
            report["field_configs"] = normalize_field_configs(report["field_configs"])
            return report
        except (json.JSONDecodeError, TypeError):
            pass

    # 从旧字段构建 field_configs
    old_filter_fields = report.get("filter_fields")
    if isinstance(old_filter_fields, str):
        try:
            old_filter_fields = json.loads(old_filter_fields)
        except (json.JSONDecodeError, TypeError):
            old_filter_fields = []
    old_filter_fields = old_filter_fields or []

    old_col_headers = report.get("column_headers")
    if isinstance(old_col_headers, str):
        try:
            old_col_headers = json.loads(old_col_headers)
        except (json.JSONDecodeError, TypeError):
            old_col_headers = {}
    old_col_headers = old_col_headers or {}

    old_date_field = report.get("date_field", "")

    # 通过执行 SQL 获取列名列表
    field_configs = _build_field_configs_from_sql(
        report.get("sql_statement", ""),
        old_filter_fields,
        old_col_headers,
        old_date_field,
        report.get("data_source_id")
    )
    report["field_configs"] = field_configs
    return report


def _build_field_configs_from_sql(sql: str, filter_fields: list, col_headers: dict,
                                   date_field: str, data_source_id: int = None) -> list:
    """通过执行 SQL 获取列名，结合旧配置构建新格式 field_configs"""
    field_configs = []
    columns = []

    # 尝试获取列名
    try:
        db_type = _get_db_type_for_report(data_source_id)
        conn = None
        if data_source_id:
            with get_cursor(commit=False) as cur:
                set_search_path(cur)
                cur.execute("SELECT * FROM data_sources WHERE id = %s", (data_source_id,))
                ds = cur.fetchone()
            if ds:
                conn = get_connection_for_datasource(ds)
        test_sql = replace_date_variables(sql)
        limited_sql = f"SELECT * FROM ({test_sql}) AS _upgrade LIMIT 1"
        _, rows = execute_query(limited_sql, timeout=5, conn=conn, db_type=db_type)
        if rows:
            columns = list(rows[0].keys())
    except Exception:
        pass

    # 如果无法执行 SQL，从 filter_fields 中提取列名
    if not columns:
        columns = [f.get("name", f) if isinstance(f, dict) else f for f in filter_fields]
        if date_field and date_field not in columns:
            columns.append(date_field)

    # 构建 field_configs
    ff_names = {f.get("name", f) if isinstance(f, dict) else f for f in filter_fields}

    for col in columns:
        cfg = {
            "name": col,
            "header": col_headers.get(col, col),
            "filterable": col in ff_names,
            "filter_config": {
                "mode": "single",
                "options": [],
                "default_value": ""
            },
            "display": {
                "type": "text",
                "width": "",
                "align": "left",
                "format": "",
                "sortable": False,
                "default_sort": "",
                "visible": True,
                "thresholds": [],
                "value_map": {},
                "link_template": ""
            }
        }
        # 匹配旧 filter_fields 中的类型
        for ff in filter_fields:
            ff_name = ff.get("name", ff) if isinstance(ff, dict) else ff
            if ff_name == col and isinstance(ff, dict) and ff.get("type") == "date":
                cfg["filter_config"]["mode"] = "date"

        if col == date_field:
            cfg["display"]["type"] = "date_field"
            cfg["filterable"] = False

        field_configs.append(cfg)

    return field_configs


# ============================================================
# 日期变量替换
# ============================================================

# 支持的日期变量模式
DATE_PATTERNS = [
    (r'\$\{date\}', lambda: date.today().strftime('%Y-%m-%d')),
    (r'\$\{today\}', lambda: date.today().strftime('%Y-%m-%d')),
    (r'\$\{yesterday\}', lambda: (date.today() - timedelta(days=1)).strftime('%Y-%m-%d')),
    (r'\$\{current_week_start\}', lambda: (date.today() - timedelta(days=date.today().weekday())).strftime('%Y-%m-%d')),
    (r'\$\{current_week_end\}', lambda: date.today().strftime('%Y-%m-%d')),
    (r'\$\{current_month_start\}', lambda: date.today().replace(day=1).strftime('%Y-%m-%d')),
    (r'\$\{current_month_end\}', lambda: date.today().strftime('%Y-%m-%d')),
]


def replace_date_variables(sql: str, start_date: str = None, end_date: str = None) -> str:
    """替换 SQL 中的日期变量"""
    result = sql
    today = date.today().strftime('%Y-%m-%d')

    if '${start_date}' in result and start_date:
        result = result.replace('${start_date}', f"'{start_date}'")
    else:
        result = result.replace('${start_date}', f"'{today}'")

    if '${end_date}' in result and end_date:
        result = result.replace('${end_date}', f"'{end_date}'")
    else:
        result = result.replace('${end_date}', f"'{today}'")

    for pattern, replacement_fn in DATE_PATTERNS:
        if '${' in result:
            result = re.sub(pattern, lambda m: f"'{replacement_fn()}'", result)
        else:
            break

    return result


# ============================================================
# 筛选条件构建
# ============================================================

def first_filter_value(value):
    if isinstance(value, list):
        return value[0] if value else ""
    return value


def resolve_date_filter_default_value(value):
    if value is None:
        return ""
    result = str(value)
    for pattern, replacement_fn in DATE_PATTERNS:
        if '${' in result:
            result = re.sub(pattern, lambda m: replacement_fn(), result)
        else:
            break
    return result


def split_default_filter_values(value, resolve_date_variables: bool = False):
    if value is None:
        return []
    if isinstance(value, list):
        raw_values = value
    else:
        raw_values = str(value).split(",")
    values = []
    for raw_value in raw_values:
        value_str = str(raw_value).strip()
        if resolve_date_variables:
            value_str = resolve_date_filter_default_value(value_str).strip()
        if value_str:
            values.append(value_str)
    return values


def build_default_filter_params(field_configs: list, today_value: str = None) -> dict:
    """Build initial filter params from saved field defaults."""
    if today_value is None:
        today_value = date.today().strftime("%Y-%m-%d")
    params = {}
    for field in field_configs or []:
        if not isinstance(field, dict) or not field.get("filterable"):
            continue
        field_name = field.get("name")
        if not field_name:
            continue
        filter_config = field.get("filter_config") or {}
        mode = filter_config.get("mode", "single")
        is_date = filter_config.get("is_date") or mode == "date"
        if mode == "date":
            mode = "multi"
        default_value = filter_config.get("default_value") or ""
        if is_date and not default_value:
            default_value = today_value
        values = split_default_filter_values(default_value, resolve_date_variables=is_date)
        if not values:
            continue
        param_name = f"filter_{field_name}"
        if is_date:
            if mode == "single":
                params[param_name] = values[0]
            else:
                params[f"{param_name}_start"] = values[0]
                params[f"{param_name}_end"] = values[-1]
        elif mode == "multi":
            params[param_name] = values
        else:
            params[param_name] = values[0]
    return params


def build_filter_conditions(filter_fields: list, params: dict, db_type: str = "postgresql") -> tuple[str, dict]:
    """根据筛选字段 JSON 配置和请求参数构建 WHERE 条件
    支持新格式 [{name, filterable, filter_config:{mode,options,default_value}, display:{type,...}}]
    和旧格式 [{name, type}]
    """
    conditions = []
    query_params = {}

    if not filter_fields:
        return "", {}

    for field in filter_fields:
        # 兼容新旧两种格式
        if isinstance(field, dict):
            field_name = field.get("name", field)
            is_filterable = field.get("filterable", True)  # 旧格式默认 True
            if not is_filterable:
                continue
            filter_config = field.get("filter_config") or {}
            mode = filter_config.get("mode", "single")
            is_date = filter_config.get("is_date") or mode == "date"
        else:
            field_name = field
            filter_config = {}
            mode = "single"
            is_date = False

        value = params.get(f"filter_{field_name}")
        if not is_date and (not value or value == "全部" or value == ""):
            continue

        if is_date:
            value = first_filter_value(value)
            start_val = first_filter_value(params.get(f"filter_{field_name}_start", ""))
            end_val = first_filter_value(params.get(f"filter_{field_name}_end", ""))
            param_name = f"p_{field_name}"
            col = quote_identifier(field_name, db_type)
            if mode == "single":
                single_val = value or start_val or end_val
                if not single_val:
                    continue
                conditions.append(f'{col} = %({param_name})s')
                query_params[param_name] = single_val
                continue
            if not start_val and not end_val and value:
                start_val = value
                end_val = value
            if not start_val and not end_val:
                continue
            if start_val and end_val:
                conditions.append(f'{col} >= %({param_name}_start)s AND {col} <= %({param_name}_end)s')
                query_params[f"{param_name}_start"] = start_val
                query_params[f"{param_name}_end"] = end_val
            elif start_val:
                conditions.append(f'{col} >= %({param_name}_start)s')
                query_params[f"{param_name}_start"] = start_val
            elif end_val:
                conditions.append(f'{col} <= %({param_name}_end)s')
                query_params[f"{param_name}_end"] = end_val
        elif mode == "multi":
            # 多选模式 — 使用 IN
            param_name = f"p_{field_name}"
            col = quote_identifier(field_name, db_type)
            if isinstance(value, list):
                values = [v for v in value if v and v != "全部"]
                if not values:
                    continue
                placeholders = []
                for i, v in enumerate(values):
                    ph = f"{param_name}_{i}"
                    placeholders.append(f"%({ph})s")
                    query_params[ph] = v
                conditions.append(f'{col} IN ({", ".join(placeholders)})')
            else:
                conditions.append(f'{col} = %({param_name})s')
                query_params[param_name] = value
        else:
            param_name = f"p_{field_name}"
            col = quote_identifier(field_name, db_type)
            operator = "LIKE" if db_type in ("mysql", "doris") else "ILIKE"
            conditions.append(f'{col} {operator} %({param_name})s')
            query_params[param_name] = f"%{value}%"

    where_clause = " AND ".join(conditions) if conditions else ""
    return where_clause, query_params


def append_outer_where(sql: str, where_clause: str) -> str:
    """Apply a generated WHERE condition to the outer report subquery only."""
    if not where_clause:
        return sql
    return f"SELECT * FROM ({sql}) AS _filtered WHERE {where_clause}"


def report_filter_context(report: dict):
    field_configs = report.get("field_configs") or []
    if isinstance(field_configs, str):
        try:
            field_configs = json.loads(field_configs)
        except (json.JSONDecodeError, TypeError):
            field_configs = []

    filter_fields = [f for f in field_configs if f.get("filterable")]
    date_field = report.get("date_field")

    if not date_field:
        for f in field_configs:
            disp = f.get("display") or {}
            if disp.get("type") == "date_field":
                date_field = f.get("name")
                break

    column_headers = {}
    for f in field_configs:
        h = f.get("header")
        if h and h != f.get("name"):
            column_headers[f.get("name")] = h

    return field_configs, filter_fields, date_field, column_headers


def build_date_range_condition(date_field: str, start_date: str = None, end_date: str = None, db_type: str = "postgresql") -> tuple[str, dict]:
    if not date_field or not start_date or not end_date:
        return "", {}
    col = quote_identifier(date_field, db_type)
    if start_date == end_date:
        return f'{col} = %(p_report_date)s', {"p_report_date": start_date}
    return f'{col} >= %(p_report_start_date)s AND {col} <= %(p_report_end_date)s', {
        "p_report_start_date": start_date,
        "p_report_end_date": end_date,
    }


# ============================================================
# 报表 CRUD
# ============================================================

def get_all_reports():
    """获取所有报表列表"""
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("""
            SELECT r.*, d.name AS directory_name, ds.name AS data_source_name
            FROM reports r
            LEFT JOIN directories d ON r.directory_id = d.id
            LEFT JOIN data_sources ds ON r.data_source_id = ds.id
            ORDER BY r.created_at DESC
        """)
        reports = cur.fetchall()
        # 升级旧格式
        for r in reports:
            upgrade_report_field_configs(r)
        return reports


def get_report_by_id(report_id: int):
    """获取单个报表配置"""
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("""
            SELECT r.*, d.name AS directory_name
            FROM reports r
            LEFT JOIN directories d ON r.directory_id = d.id
            WHERE r.id = %s
        """, (report_id,))
        report = cur.fetchone()
        if report:
            upgrade_report_field_configs(report)
        return report


def get_reports_for_user(user):
    """获取当前用户可见的报表列表"""
    from app.services.permissions import (
        get_visible_directory_ids,
        get_user_report_ids,
        is_admin,
        is_report_permission_enabled,
    )

    if is_admin(user):
        return get_all_reports()
    visible_directory_ids = get_visible_directory_ids(user)
    if not visible_directory_ids:
        return []

    report_permission_enabled = is_report_permission_enabled(user["user_id"])
    report_ids = get_user_report_ids(user["user_id"]) if report_permission_enabled else None
    if report_permission_enabled and not report_ids:
        return []

    where_sql = "r.directory_id = ANY(%s)"
    params = [list(visible_directory_ids)]
    if report_permission_enabled:
        where_sql += " AND r.id = ANY(%s)"
        params.append(list(report_ids))

    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute(f"""
            SELECT r.*, d.name AS directory_name, ds.name AS data_source_name
            FROM reports r
            LEFT JOIN directories d ON r.directory_id = d.id
            LEFT JOIN data_sources ds ON r.data_source_id = ds.id
            WHERE {where_sql}
            ORDER BY r.created_at DESC
        """, params)
        reports = cur.fetchall()
        for r in reports:
            upgrade_report_field_configs(r)
        return reports


def get_report_for_user(report_id: int, user):
    """获取当前用户有权访问的单个报表"""
    from app.services.permissions import can_access_directory, can_access_report, is_admin

    report = get_report_by_id(report_id)
    if not report:
        return None
    if is_admin(user):
        return report
    if can_access_directory(user, report.get("directory_id")) and can_access_report(user, report_id):
        return report
    return None


def create_report(name: str, sql_statement: str, directory_id: int = None,
                  filter_fields: list = None, date_field: str = None,
                  data_source_id: int = None,
                  column_headers: dict = None, field_configs: list = None) -> int:
    """创建报表"""
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("""
            INSERT INTO reports (name, sql_statement, directory_id, filter_fields, date_field, data_source_id, column_headers, field_configs)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            name,
            sql_statement,
            directory_id,
            json.dumps(filter_fields, ensure_ascii=False) if filter_fields else None,
            date_field,
            data_source_id,
            json.dumps(column_headers, ensure_ascii=False) if column_headers else None,
            json.dumps(normalize_field_configs(field_configs), ensure_ascii=False) if field_configs else None,
        ))
        row = cur.fetchone()
        return row["id"] if row else None


def update_report(report_id: int, **kwargs):
    """更新报表配置"""
    allowed = ["name", "sql_statement", "directory_id", "filter_fields", "date_field", "data_source_id", "column_headers", "field_configs"]
    updates = {}
    for k in allowed:
        if k in kwargs:
            updates[k] = kwargs[k]

    if "filter_fields" in updates and isinstance(updates["filter_fields"], list):
        updates["filter_fields"] = json.dumps(updates["filter_fields"], ensure_ascii=False)
    if "column_headers" in updates and isinstance(updates["column_headers"], dict):
        updates["column_headers"] = json.dumps(updates["column_headers"], ensure_ascii=False)
    if "field_configs" in updates and isinstance(updates["field_configs"], list):
        updates["field_configs"] = json.dumps(normalize_field_configs(updates["field_configs"]), ensure_ascii=False)

    if not updates:
        return False

    set_clause = ", ".join(f"{k} = %({k})s" for k in updates)
    updates["id"] = report_id

    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute(f"UPDATE reports SET {set_clause} WHERE id = %(id)s", updates)
        return cur.rowcount > 0


def delete_report(report_id: int):
    """删除报表"""
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute("DELETE FROM reports WHERE id = %s", (report_id,))
        return cur.rowcount > 0


# ============================================================
# 动态 SQL 执行
# ============================================================

def _get_db_type_for_report(report_or_ds_id) -> str:
    """获取报表对应的数据库类型"""
    if report_or_ds_id is None:
        return "postgresql"
    with get_cursor(commit=False) as cur:
        set_search_path(cur)
        cur.execute("SELECT db_type FROM data_sources WHERE id = %s", (report_or_ds_id,))
        row = cur.fetchone()
        return row["db_type"] if row else "postgresql"


def execute_report_sql(report_id: int = None, sql_statement: str = None,
                       start_date: str = None, end_date: str = None,
                       filters: dict = None, page: int = 1, page_size: int = None):
    """Execute a report query with outer, parameterized filters."""
    if page_size is None:
        page_size = config.PAGE_SIZE

    if report_id:
        report = get_report_by_id(report_id)
        if not report:
            raise ValueError("报表不存在")
        sql = report["sql_statement"]
        field_configs, filter_fields, date_field, column_headers = report_filter_context(report)
        ds_id = report.get("data_source_id")
    else:
        report = None
        sql = sql_statement
        field_configs = []
        filter_fields = []
        date_field = None
        column_headers = {}
        ds_id = None

    db_type = _get_db_type_for_report(ds_id)

    conn = None
    if ds_id:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            cur.execute("SELECT * FROM data_sources WHERE id = %s", (ds_id,))
            ds = cur.fetchone()
        if ds:
            conn = get_connection_for_datasource(ds)

    sql = replace_date_variables(ensure_readonly_sql(sql), start_date, end_date)
    base_sql = f"SELECT * FROM ({sql}) AS _base"
    query_params = {}

    if date_field and start_date and end_date:
        date_where, date_params = build_date_range_condition(date_field, start_date, end_date, db_type=db_type)
        if date_where:
            base_sql = append_outer_where(base_sql, date_where)
            query_params.update(date_params)

    if filters and filter_fields:
        filter_where, filter_params = build_filter_conditions(filter_fields, filters, db_type=db_type)
        if filter_where:
            base_sql = append_outer_where(base_sql, filter_where)
            query_params.update(filter_params)

    order_clauses = []
    for f in field_configs:
        disp = f.get("display") or {}
        default_sort = disp.get("default_sort", "")
        if default_sort in ("asc", "desc"):
            order_clauses.append(f'{quote_identifier(f["name"], db_type)} {default_sort.upper()}')
    order_sql = f"ORDER BY {', '.join(order_clauses)}" if order_clauses else ""

    count_sql = f"SELECT COUNT(*) AS total FROM ({base_sql}) AS _cnt"
    try:
        _, count_rows = execute_query(count_sql, query_params or None, timeout=config.SQL_TIMEOUT_SECONDS, conn=conn, db_type=db_type)
        total = count_rows[0]["total"] if count_rows else 0
    except Exception as e:
        raise ValueError(f"SQL 执行错误: {str(e)}")

    offset = (page - 1) * page_size
    paged_sql = f"SELECT * FROM ({base_sql}) AS _paged {order_sql} LIMIT {page_size} OFFSET {offset}"
    try:
        columns, rows = execute_query(paged_sql, query_params or None, timeout=config.SQL_TIMEOUT_SECONDS, conn=conn, db_type=db_type)
    except Exception as e:
        raise ValueError(f"SQL 执行错误: {str(e)}")

    total_pages = (total + page_size - 1) // page_size if total > 0 else 1

    # 添加序号列
    columns.insert(0, "序号")
    column_headers["序号"] = "序号"
    for i, row in enumerate(rows):
        row["序号"] = (page - 1) * page_size + i + 1

    return {
        "columns": columns,
        "rows": rows,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "date_field": date_field,
        "field_configs": field_configs,
        "column_headers": column_headers,
    }


FORBIDDEN_SQL_KEYWORDS = {
    "insert", "update", "delete", "drop", "truncate", "alter", "create", "replace",
    "grant", "revoke", "merge", "call", "execute", "copy", "vacuum", "analyze",
}


def strip_sql_literals(sql: str) -> str:
    result = []
    in_single = False
    in_double = False
    i = 0
    while i < len(sql):
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < len(sql) else ""
        if in_single:
            if ch == "'" and nxt == "'":
                i += 2
                continue
            if ch == "'":
                in_single = False
            result.append(" ")
        elif in_double:
            if ch == '"':
                in_double = False
            result.append(" ")
        else:
            if ch == "'":
                in_single = True
                result.append(" ")
            elif ch == '"':
                in_double = True
                result.append(" ")
            else:
                result.append(ch)
        i += 1
    return "".join(result)


def ensure_readonly_sql(sql_statement: str):
    sql = sql_statement.strip().rstrip(";").strip()
    if not sql:
        raise ValueError("SQL 语句不能为空")
    lowered = strip_sql_literals(sql).lower()
    if ";" in lowered:
        raise ValueError("SQL 只允许单条查询语句")
    if not (lowered.startswith("select") or lowered.startswith("with")):
        raise ValueError("SQL 只允许 SELECT/WITH 查询语句")
    for keyword in FORBIDDEN_SQL_KEYWORDS:
        if keyword in lowered.split():
            raise ValueError(f"SQL 不允许包含 {keyword.upper()} 语句")
    return sql


def validate_sql(sql_statement: str, data_source_id: int = None):
    """校验 SQL 语句 — 必须返回非空结果集，超时 10 秒"""
    if not sql_statement or not sql_statement.strip():
        raise ValueError("SQL 语句不能为空")

    test_sql = replace_date_variables(ensure_readonly_sql(sql_statement))
    validate_sql_str = f"SELECT * FROM ({test_sql}) AS _validate LIMIT 1"

    db_type = _get_db_type_for_report(data_source_id)
    conn = None
    if data_source_id:
        with get_cursor(commit=False) as cur:
            set_search_path(cur)
            cur.execute("SELECT * FROM data_sources WHERE id = %s", (data_source_id,))
            ds = cur.fetchone()
        if ds:
            conn = get_connection_for_datasource(ds)

    try:
        columns, rows = execute_query(validate_sql_str, timeout=config.SQL_TIMEOUT_SECONDS, conn=conn, db_type=db_type)
        if not rows:
            raise ValueError("SQL 校验失败: 查询必须返回非空结果集")
        return {
            "valid": True,
            "columns": columns,
            "row_count": len(rows),
            "column_count": len(columns),
        }
    except Exception as e:
        raise ValueError(f"SQL 校验失败: {str(e)}")


