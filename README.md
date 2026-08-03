# 报表管理系统 (Report Management System)

基于 **FastAPI + Jinja2 + HTMX** 的轻量级动态报表平台。通过编写一条 SQL 即可生成带筛选、分页、排序、列展示配置的报表页面，支持多数据源、目录树组织与细粒度权限控制。

> 本仓库已清理为可直接开源的初始模板：移除了项目私有文档与残留代码、补齐了 `.gitignore` / `LICENSE` / `.env.example` 等必备文件。

---

## ✨ 功能特性

- **动态报表**：一条 SQL 生成一个报表页面，运行时替换 `${date}`/`${start_date}` 等日期变量
- **字段配置**：可视化配置列名、对齐、宽度、排序、阈值染色、值映射、下拉/日期筛选
- **多数据源**：内置 PostgreSQL，可扩展配置 MySQL / Doris 等外部数据源（含连接测试）
- **目录树**：支持多级目录组织报表
- **权限管控**：目录级、导航级、报表级三级权限；管理员 / 普通用户角色
- **Excel 导出**：报表结果一键导出
- **只读校验**：执行前强制校验 SQL 仅含 `SELECT`/`WITH`，拦截写操作与多语句

## 🧱 技术栈

| 层 | 技术 |
|---|---|
| 后端 | FastAPI, Uvicorn |
| 模板 | Jinja2 |
| 前端交互 | HTMX（CDN 加载，见下方说明）|
| 数据库 | PostgreSQL（主），可扩展 MySQL / Doris |
| 驱动 | psycopg2, PyMySQL |
| 其他 | openpyxl（Excel）、itsdangerous（会话签名）、python-multipart |

## 📁 目录结构

```
.
├── main.py                 # FastAPI 入口
├── config.py               # 配置（从 .env 读取）
├── sql/
│   └── init_schema.sql     # 数据库初始化脚本（含默认管理员）
├── app/
│   ├── auth.py             # 认证 / 密码哈希 (PBKDF2-HMAC-SHA256)
│   ├── database.py         # 数据库连接与游标管理
│   ├── routes/             # 路由：auth / reports / directories / datasources / users / tools
│   └── services/           # 服务层：report / permissions / excel_service
├── templates/             # Jinja2 模板
├── static/                # 静态资源 (css/js)
└── resources/             # 模板文件 (template.xlsx)
```

## 🚀 快速开始

### 1. 环境要求

- Python 3.10+
- PostgreSQL 12+

### 2. 安装依赖

```bash
pip install -r requirements.txt
```

### 3. 配置环境变量

复制示例文件并按需修改：

```bash
cp .env.example .env
```

至少需要设置 `DB_HOST` / `DB_USER` / `DB_PASSWORD` / `DB_NAME`。**`DB_PASSWORD` 不再有默认弱密码**，未设置时启动不会报错，但首次访问数据库会明确提示缺少密码。

### 4. 初始化数据库

在目标 PostgreSQL 中执行初始化脚本（会创建 `fast_report` schema 及所有表，并写入默认管理员）：

```bash
psql -h <DB_HOST> -U <DB_USER> -d <DB_NAME> -f sql/init_schema.sql
```

默认管理员账号：**`admin` / `admin123456`**（密码以 PBKDF2 哈希存储，非明文）。**首次登录后请务必修改密码。**

### 5. 启动

```bash
python main.py
# 或
uvicorn main:app --host 0.0.0.0 --port 8000
```

访问 `http://localhost:8000`。健康检查：`GET /health`。

## 🖥️ 部署（含内网 / 离线环境）

本系统可部署在无法访问公网的服务器上。以下为离线部署要点：

1. **准备 Python 运行时**（断网服务器推荐使用独立路径编译的 3.12）：
   ```bash
   # 在可联网机器下载适配 linux x86_64 的依赖包
   pip download -d ./offline_packages -r requirements.txt \
       --platform linux_x86_64 --only-binary=:all: -i https://pypi.org/simple
   # 断网服务器离线安装
   python3.12 -m pip install --no-index --find-links=./offline_packages -r requirements.txt
   ```
2. **防火墙放行端口**：
   ```bash
   sudo firewall-cmd --permanent --add-port=8000/tcp
   sudo firewall-cmd --reload
   ```
3. **后台启动**：
   ```bash
   nohup python3.12 main.py > app.log 2>&1 &
   ```
4. 若缺失 `pymysql` 等某个包，可在联网机器单独 `pip download` 后上传到 `offline_packages` 再安装。

> ⚠️ **HTMX 通过 CDN（`unpkg.com`）加载**：内网 / 离线环境会因无法访问 CDN 导致交互失效。建议将 `htmx.org@1.9.10` 下载到 `static/js/vendor/` 并改为本地引用（详见下方「安全与待优化」）。

## 🔒 安全说明

- 用户密码使用 **PBKDF2-HMAC-SHA256（26 万次迭代）** 加盐哈希存储，兼容历史 SHA-256 / 明文（登录后自动升级哈希）。
- 报表 SQL 执行前经过 `ensure_readonly_sql` 校验，仅允许单条 `SELECT`/`WITH`，拦截 `INSERT/UPDATE/DROP` 等写操作与多语句。
- 筛选条件通过 **参数化占位符** 拼接到外层 `WHERE`，避免字符串拼接注入。
- `SECRET_KEY` 未设置时每次启动随机生成（会话会失效），生产环境务必在 `.env` 中固定。

## 🔧 安全与待优化（开源前已修复 / 待后续）

本项目已针对开源做了一轮清理与加固，以下为关键项：

**已修复**
- 删除项目私有文档（`.trae`、过期 `overview.md`、`debug-*.md`）、运行日志 `app.log`（含内网 IP）、缓存与 Excel 临时锁文件
- 移除 `app/services/report.py` 中重复定义的 `execute_report_sql`（旧版用字符串拼接注入参数，存在 SQL 注入隐患）及无用的 `inject_where_clause`
- 移除前端他项目残留代码：`app.js` 中 4 个零引用函数（`filterQualityDashboard` 等）、`style.css` 中整段 "Contact Modal" 死样式
- 修复 `app.js` 非多选错误分支将 `data.error` 直接拼入 `innerHTML` 的 **XSS** 漏洞（改用 `escHtml` 转义）
- 修复用户管理页 **Toast 提示静默丢失**：原代码按 `id="umToastContainer"` 查找容器但该元素不存在，现改为按 `.um-toast-container` class 查找并在缺失时自动创建
- `config.py` 的 `DB_PASSWORD` 默认值 `"123456"` 已移除（不再内置弱密码）
- `init_schema.sql` 默认管理员密码由明文 `123456` 改为 **PBKDF2 哈希**（默认 `admin / admin123456`）

**建议后续优化**
- **前端工程化**：`app.js`（~118KB）、`style.css`（~89KB）为巨型全局文件，建议按模块拆分、引入构建工具
- **UI 体验**：补充空数据状态（empty state）、统一 loading 态、移动端响应式适配、统一的 toast/弹窗层级管理
- **HTMX 本地化**：将 CDN 依赖改为本地静态资源，适配内网部署
- **配置校验**：启动时对 `.env` 关键项做校验并给出友好提示
- **测试**：当前仅有 `pytest` 依赖，建议补充核心服务（报表执行、权限）的单元测试
- **依赖精简**：`pytest` 属于开发依赖，建议拆分至 `requirements-dev.txt`

## 📄 License

[MIT](./LICENSE)
