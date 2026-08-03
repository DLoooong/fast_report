"""
数据库连接与工具模块 — 支持 PostgreSQL / MySQL / Doris
"""
import psycopg2
import psycopg2.extras
from contextlib import contextmanager
from config import config


def get_connection(host=None, port=None, dbname=None, user=None, password=None, db_type="postgresql"):
    """获取数据库连接（支持多种数据库类型）"""
    if db_type in ("mysql", "doris"):
        import pymysql
        db_password = password if password is not None else config.DB_PASSWORD
        if not db_password:
            raise RuntimeError("缺少数据库密码，请设置 DB_PASSWORD 环境变量，或在项目根目录 .env 中配置 DB_PASSWORD=你的密码")
        conn = pymysql.connect(
            host=host or config.DB_HOST,
            port=int(port or 3306),
            database=dbname or config.DB_NAME,
            user=user or config.DB_USER,
            password=db_password,
            charset="utf8mb4",
            cursorclass=pymysql.cursors.DictCursor,
        )
        return conn
    else:
        conn_str = config.get_db_connection_string(host, port, dbname, user, password)
        conn = psycopg2.connect(conn_str)
        return conn


def get_connection_for_datasource(ds: dict):
    """根据数据源配置获取连接"""
    return get_connection(
        host=ds.get("host"),
        port=ds.get("port"),
        dbname=ds.get("database"),
        user=ds.get("username"),
        password=ds.get("password"),
        db_type=ds.get("db_type", "postgresql"),
    )


@contextmanager
def get_cursor(commit=True, conn=None):
    """获取游标的上下文管理器（PostgreSQL）"""
    own_conn = False
    if conn is None:
        conn = get_connection()
        own_conn = True
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    try:
        yield cur
        if commit and own_conn:
            conn.commit()
    except Exception:
        if own_conn:
            conn.rollback()
        raise
    finally:
        cur.close()
        if own_conn:
            conn.close()


def escape_literal_percent_for_params(sql: str) -> str:
    if "%" not in sql:
        return sql
    result = []
    i = 0
    while i < len(sql):
        ch = sql[i]
        if ch != "%":
            result.append(ch)
            i += 1
            continue
        nxt = sql[i + 1] if i + 1 < len(sql) else ""
        if nxt == "%":
            result.append("%%")
            i += 2
        elif nxt == "s":
            result.append("%s")
            i += 2
        elif nxt == "(":
            end = sql.find(")s", i + 2)
            if end != -1:
                result.append(sql[i:end + 2])
                i = end + 2
            else:
                result.append("%%")
                i += 1
        else:
            result.append("%%")
            i += 1
    return "".join(result)


def execute_query(sql: str, params=None, conn=None, timeout: int = None, db_type="postgresql"):
    """执行查询并返回 (columns, rows)"""
    if timeout is None:
        timeout = config.SQL_TIMEOUT_SECONDS
    if params is not None:
        sql = escape_literal_percent_for_params(sql)

    if db_type in ("mysql", "doris"):
        import pymysql
        own_conn = False
        if conn is None:
            conn = get_connection(db_type=db_type)
            own_conn = True
        try:
            with conn.cursor() as cur:
                cur.execute(f"SET SESSION max_execution_time = {timeout * 1000}")
                cur.execute(sql, params)
                rows = cur.fetchall()
                columns = [d[0] for d in cur.description] if cur.description else []
                if rows and isinstance(rows[0], dict):
                    return columns, [dict(row) for row in rows]
                return columns, [dict(zip(columns, row)) for row in rows]
        finally:
            if own_conn:
                conn.close()
    else:
        own_conn = False
        if conn is None:
            conn = get_connection()
            own_conn = True
        try:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute(f"SET statement_timeout = '{timeout}s'")
                cur.execute(sql, params)
                rows = cur.fetchall()
                columns = [desc[0] for desc in cur.description] if cur.description else []
                return columns, [dict(row) for row in rows]
        finally:
            if own_conn:
                conn.close()


def execute_update(sql: str, params=None, conn=None):
    """执行更新语句"""
    with get_cursor(commit=True, conn=conn) as cur:
        cur.execute(sql, params)
        return cur.rowcount


def execute_insert(sql: str, params=None, conn=None):
    """执行插入并返回新ID"""
    own_conn = False
    if conn is None:
        conn = get_connection()
        own_conn = True
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(sql, params)
            new_id = cur.fetchone()["id"] if cur.description else None
        conn.commit()
        return new_id
    except Exception:
        if own_conn:
            conn.rollback()
        raise
    finally:
        if own_conn:
            conn.close()


def set_search_path(cur):
    """设置搜索路径到正确的 schema"""
    cur.execute(f"SET search_path = {config.DB_SCHEMA}, public")


def test_datasource_connection(ds: dict) -> tuple[bool, str]:
    """测试数据源连接"""
    try:
        conn = get_connection_for_datasource(ds)
        cur = conn.cursor()
        cur.execute("SELECT 1")
        cur.close()
        conn.close()
        return True, "连接成功"
    except Exception as e:
        return False, str(e)
