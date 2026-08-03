"""
应用配置模块
"""
from pathlib import Path
import os


def load_local_env():
    """加载项目根目录的 .env，本地敏感配置不应提交到代码仓库。"""
    env_path = Path(__file__).resolve().parent / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


load_local_env()


class Config:
    """应用全局配置"""

    @staticmethod
    def _required_env(name: str) -> str:
        value = os.getenv(name)
        if not value:
            raise RuntimeError(f"缺少必需的环境变量: {name}")
        return value

    # PostgreSQL 连接配置
    DB_HOST: str = os.getenv("DB_HOST", "localhost")
    DB_PORT: int = int(os.getenv("DB_PORT", "5432"))
    DB_NAME: str = os.getenv("DB_NAME", "postgres")
    DB_USER: str = os.getenv("DB_USER", "postgres")
    DB_PASSWORD: str | None = os.getenv("DB_PASSWORD")
    DB_SCHEMA: str = os.getenv("DB_SCHEMA", "fast_report")

    # 应用配置
    APP_HOST: str = os.getenv("APP_HOST", "0.0.0.0")
    APP_PORT: int = int(os.getenv("APP_PORT", "8000"))
    SECRET_KEY: str = os.getenv("SECRET_KEY") or os.getenv("SESSION_SECRET_KEY") or os.urandom(32).hex()
    SESSION_COOKIE_SECURE: bool = os.getenv("SESSION_COOKIE_SECURE", "false").lower() in ("1", "true", "yes", "on")
    SESSION_COOKIE_SAMESITE: str = os.getenv("SESSION_COOKIE_SAMESITE", "lax")

    # Session 配置
    SESSION_MAX_AGE: int = int(os.getenv("SESSION_MAX_AGE", "86400"))  # 24小时

    # SQL 执行配置
    SQL_TIMEOUT_SECONDS: int = 10  # SQL 执行超时时间（秒）
    PAGE_SIZE: int = 100  # 每页默认条数

    # 数据源配置（用于自定义报表查询的外部数据库）
    # 如果为空，则使用默认的 DB_HOST/DB_PORT/DB_NAME 等
    # 管理员可以通过界面配置多个数据源

    @classmethod
    def get_db_connection_string(cls, host=None, port=None, dbname=None, user=None, password=None):
        """构建数据库连接字符串"""
        db_password = password if password is not None else cls.DB_PASSWORD
        if not db_password:
            raise RuntimeError("缺少数据库密码，请设置 DB_PASSWORD 环境变量，或在项目根目录 .env 中配置 DB_PASSWORD=你的密码")
        return (
            f"host={host or cls.DB_HOST} "
            f"port={port or cls.DB_PORT} "
            f"dbname={dbname or cls.DB_NAME} "
            f"user={user or cls.DB_USER} "
            f"password={db_password}"
        )

    @classmethod
    def get_default_connection_string(cls):
        """获取默认数据库连接字符串"""
        return cls.get_db_connection_string()


config = Config()
