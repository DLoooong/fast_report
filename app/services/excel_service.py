"""
Excel 导出服务模块
"""
import io
from datetime import date, datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter


# ============================================================
# Excel 导出
# ============================================================

def export_to_excel(columns: list, rows: list, title: str = "报表数据",
                    field_configs: list = None):
    """将查询结果导出为 Excel 文件（BytesIO）"""
    wb = Workbook()
    ws = wb.active
    ws.title = title[:31]  # Excel sheet 名称最多 31 字符

    # 样式定义
    header_font = Font(name="方正黑体_GBK", size=11, bold=True)
    header_fill = PatternFill(start_color="F5F5F5", end_color="F5F5F5", fill_type="solid")
    header_alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell_font = Font(name="方正仿宋_GBK", size=10)
    cell_alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    thin_border = Border(
        left=Side(style="thin", color="333333"),
        right=Side(style="thin", color="333333"),
        top=Side(style="thin", color="333333"),
        bottom=Side(style="thin", color="333333"),
    )
    thick_border = Border(
        left=Side(style="medium", color="333333"),
        right=Side(style="medium", color="333333"),
        top=Side(style="medium", color="333333"),
        bottom=Side(style="medium", color="333333"),
    )

    # 所有列
    all_columns = list(columns)

    # 构建进度条列配置索引
    progress_configs = {}
    badge_configs = {}
    if field_configs:
        for col_idx, col_name in enumerate(columns):
            for fc in field_configs:
                if fc.get("name") == col_name:
                    disp = fc.get("display") or {}
                    if disp.get("type") == "progress":
                        thresholds = disp.get("thresholds") or []
                        progress_configs[col_name] = {
                            "col_idx": col_idx,
                            "thresholds": thresholds,
                        }
                    elif disp.get("type") == "badge":
                        thresholds = disp.get("thresholds") or []
                        badge_configs[col_name] = {
                            "col_idx": col_idx,
                            "thresholds": thresholds,
                        }
                    break

    # 表头行
    header_row = 1
    for col_idx, col_name in enumerate(all_columns, 1):
        cell = ws.cell(row=header_row, column=col_idx, value=col_name)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_alignment
        cell.border = thin_border
    ws.row_dimensions[header_row].height = 28

    # 数据行
    for row_idx, row in enumerate(rows, header_row + 1):
        for col_idx, col_name in enumerate(columns, 1):
            value = row.get(col_name, "")
            # 日期/时间格式化
            if isinstance(value, (date, datetime)):
                if isinstance(value, datetime):
                    value = value.strftime("%Y-%m-%d %H:%M:%S")
                else:
                    value = value.strftime("%Y-%m-%d")
            cell = ws.cell(row=row_idx, column=col_idx, value=value)
            cell.font = cell_font
            cell.alignment = cell_alignment
            cell.border = thin_border

            if col_name == "序号":
                cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

            # 进度条列：根据阈值设置单元格颜色
            if col_name in progress_configs:
                pconfig = progress_configs[col_name]
                num_val = _try_float(value)
                if num_val is not None:
                    color = _resolve_progress_color(num_val, pconfig["thresholds"])
                    if color:
                        cell.fill = PatternFill(start_color=color, end_color=color, fill_type="solid")
                        cell.font = Font(name="方正仿宋_GBK", size=10, bold=True)

            # 标记列：根据阈值设置单元格颜色
            if col_name in badge_configs:
                bconfig = badge_configs[col_name]
                badge_color = _resolve_badge_color(value, bconfig["thresholds"])
                if badge_color:
                    cell.fill = PatternFill(start_color=badge_color, end_color=badge_color, fill_type="solid")
                    cell.font = Font(name="方正仿宋_GBK", size=10, bold=True)

    # 自动调整列宽
    for col_idx in range(1, len(all_columns) + 1):
        col_name = all_columns[col_idx - 1]
        if col_name == "序号":
            ws.column_dimensions[get_column_letter(col_idx)].width = 6
            continue
        max_width = max(
            len(str(col_name)) * 2,
            12,
        )
        for row_idx in range(header_row + 1, len(rows) + header_row + 1):
            cell_value = ws.cell(row=row_idx, column=col_idx).value
            if cell_value:
                lines = str(cell_value).split("\n")
                for line in lines:
                    max_width = max(max_width, min(len(line) * 1.2, 50))
        ws.column_dimensions[get_column_letter(col_idx)].width = max_width + 2

    # 外边框加粗
    last_row = header_row + len(rows)
    last_col = len(all_columns)
    for r in range(header_row, last_row + 1):
        for c in range(1, last_col + 1):
            cell = ws.cell(row=r, column=c)
            top = thick_border.top if r == header_row else thin_border.top
            bottom = thick_border.bottom if r == last_row else thin_border.bottom
            left = thick_border.left if c == 1 else thin_border.left
            right = thick_border.right if c == last_col else thin_border.right
            cell.border = Border(top=top, bottom=bottom, left=left, right=right)

    # 冻结表头
    ws.freeze_panes = f"A{header_row + 1}"

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output


# ============================================================
# 工具函数
# ============================================================

def _try_float(val) -> float | None:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return float(val)
    try:
        cleaned = str(val).replace("%", "").replace(",", "").strip()
        return float(cleaned)
    except (ValueError, TypeError):
        return None


def _resolve_progress_color(num_val: float, thresholds: list) -> str | None:
    if thresholds:
        for rule in thresholds:
            try:
                lo = float(rule.get("min", 0))
                hi = float(rule.get("max", 100))
            except (TypeError, ValueError):
                continue
            if lo <= num_val <= hi:
                color = str(rule.get("color") or "").strip()
                return color.lstrip("#") if color else None
        return None
    if num_val >= 90:
        return "43A047"
    elif num_val >= 70:
        return "FB8C00"
    else:
        return "E53935"


def _resolve_badge_color(value, thresholds: list) -> str | None:
    if not thresholds:
        return None
    num_val = _try_float(value)
    str_val = str(value) if value is not None else ""
    for rule in thresholds:
        rule_type = rule.get("rule_type", "text")
        if rule_type == "numeric":
            if num_val is not None:
                try:
                    lo = float(rule.get("min", 0))
                    hi = float(rule.get("max", 100))
                except (TypeError, ValueError):
                    continue
                min_op = rule.get("min_op", "gte")
                max_op = rule.get("max_op", "lte")
                min_ok = num_val > lo if min_op == "gt" else num_val >= lo
                max_ok = num_val < hi if max_op == "lt" else num_val <= hi
                if min_ok and max_ok:
                    color = str(rule.get("color") or "").strip()
                    return color.lstrip("#") if color else None
        elif rule_type == "text":
            match_text = str(rule.get("match") or "").strip()
            if not match_text:
                continue
            match_mode = rule.get("match_mode", "exact")
            if match_mode == "prefix":
                if str_val.startswith(match_text):
                    color = str(rule.get("color") or "").strip()
                    return color.lstrip("#") if color else None
            elif match_mode == "suffix":
                if str_val.endswith(match_text):
                    color = str(rule.get("color") or "").strip()
                    return color.lstrip("#") if color else None
            elif match_mode == "contains":
                if match_text in str_val:
                    color = str(rule.get("color") or "").strip()
                    return color.lstrip("#") if color else None
            else:
                if str_val == match_text:
                    color = str(rule.get("color") or "").strip()
                    return color.lstrip("#") if color else None
    return None
