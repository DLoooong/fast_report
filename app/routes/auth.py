"""
认证路由模块
"""
from fastapi import APIRouter, Request, Form
from fastapi.responses import RedirectResponse, JSONResponse
from app.auth import authenticate, create_session, destroy_session, get_current_user
from app.database import get_cursor, set_search_path
from app.services.permissions import get_default_app_path
from config import config

router = APIRouter(prefix="/auth", tags=["认证"])


@router.post("/login")
async def login(request: Request, username: str = Form(...), password: str = Form(...)):
    """用户登录"""
    user = authenticate(username, password)
    if not user:
        # 返回登录页并显示错误
        return RedirectResponse(url="/?error=用户名或密码错误", status_code=302)

    session_id = create_session(user)
    response = RedirectResponse(url=get_default_app_path(user), status_code=302)
    response.set_cookie(
        key="session_id",
        value=session_id,
        httponly=True,
        secure=config.SESSION_COOKIE_SECURE,
        samesite=config.SESSION_COOKIE_SAMESITE,
        max_age=config.SESSION_MAX_AGE,
        path="/",
    )
    return response


@router.get("/logout")
async def logout(request: Request):
    """退出登录"""
    session_id = request.cookies.get("session_id")
    if session_id:
        destroy_session(session_id)
    response = RedirectResponse(url="/", status_code=302)
    response.delete_cookie("session_id", path="/")
    return response


@router.get("/me")
async def current_user_info(request: Request):
    """获取当前用户信息"""
    user = get_current_user(request)
    if not user:
        return JSONResponse({"authenticated": False})
    return JSONResponse({
        "authenticated": True,
        "username": user["username"],
        "role": user["role"],
    })
