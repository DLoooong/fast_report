"""
认证与授权模块
使用简单的 session cookie 实现登录状态管理
"""
import base64
import hashlib
import hmac
import os
import secrets
import time
from fastapi import Request, HTTPException, status
from app.database import get_cursor, set_search_path


# 简单的内存 session 存储（单机部署）
_sessions: dict[str, dict] = {}


PBKDF2_PREFIX = "pbkdf2_sha256"
PBKDF2_ITERATIONS = 260000


def _legacy_sha256(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


def hash_password(password: str) -> str:
    """使用 PBKDF2-HMAC-SHA256 生成带盐密码哈希。"""
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return "$".join((
        PBKDF2_PREFIX,
        str(PBKDF2_ITERATIONS),
        base64.b64encode(salt).decode(),
        base64.b64encode(digest).decode(),
    ))


def verify_password(password: str, stored: str) -> bool:
    """验证密码，兼容旧 SHA-256 和历史明文存储。"""
    if not stored:
        return False
    if stored.startswith(f"{PBKDF2_PREFIX}$"):
        try:
            _, iterations, salt_b64, digest_b64 = stored.split("$", 3)
            salt = base64.b64decode(salt_b64.encode())
            expected = base64.b64decode(digest_b64.encode())
            actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(iterations))
            return hmac.compare_digest(actual, expected)
        except (ValueError, TypeError):
            return False
    if len(stored) == 64:
        return hmac.compare_digest(_legacy_sha256(password), stored)
    return hmac.compare_digest(stored, password)


def needs_password_rehash(stored: str) -> bool:
    return not stored.startswith(f"{PBKDF2_PREFIX}$")


def create_session(user: dict) -> str:
    """创建 session 并返回 session_id"""
    session_id = secrets.token_urlsafe(48)
    _sessions[session_id] = {
        "user_id": user["id"],
        "username": user["username"],
        "role": user["role"],
        "created_at": time.time(),
    }
    return session_id


def get_session(session_id: str) -> dict | None:
    """获取 session 信息"""
    return _sessions.get(session_id)


def destroy_session(session_id: str):
    """销毁 session"""
    _sessions.pop(session_id, None)


def authenticate(username: str, password: str) -> dict | None:
    """验证用户登录"""
    with get_cursor(commit=True) as cur:
        set_search_path(cur)
        cur.execute(
            "SELECT id, username, password, role FROM users WHERE username = %s",
            (username,),
        )
        user = cur.fetchone()
        if user and verify_password(password, user["password"]):
            if needs_password_rehash(user["password"]):
                cur.execute(
                    "UPDATE users SET password = %s WHERE id = %s",
                    (hash_password(password), user["id"]),
                )
            return {"id": user["id"], "user_id": user["id"], "username": user["username"], "role": user["role"]}
    return None


def get_current_user(request: Request) -> dict | None:
    """从请求中获取当前登录用户"""
    session_id = request.cookies.get("session_id")
    if not session_id:
        return None
    session = get_session(session_id)
    if session is None:
        return None
    # 检查是否过期
    from config import config
    if time.time() - session["created_at"] > config.SESSION_MAX_AGE:
        destroy_session(session_id)
        return None
    return session


def require_admin(request: Request):
    """要求管理员权限，否则抛出 403"""
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="请先登录")
    if user["role"] != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="需要管理员权限")
    return user


def require_login(request: Request):
    """要求登录，否则抛出 401"""
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="请先登录")
    return user


async def process_auth_middleware(request: Request):
    """将当前用户注入到 request.state（由 main.py 中的中间件调用）"""
    user = get_current_user(request)
    request.state.user = user
