-- ============================================================
-- 报表管理系统 - 数据库初始化脚本
-- Schema: fast_report
-- ============================================================

CREATE SCHEMA IF NOT EXISTS fast_report;

SET search_path = fast_report;

-- ============================================================
-- 1. 用户信息表
-- ============================================================
DROP TABLE IF EXISTS users CASCADE;
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE users IS '用户信息表';
COMMENT ON COLUMN users.id IS '用户ID';
COMMENT ON COLUMN users.username IS '用户名';
COMMENT ON COLUMN users.password IS '密码';
COMMENT ON COLUMN users.role IS '角色(user/admin)';
COMMENT ON COLUMN users.created_at IS '创建时间';

-- ============================================================
-- 2. 目录结构表（支持层级嵌套）
-- ============================================================
DROP TABLE IF EXISTS directories CASCADE;
CREATE TABLE IF NOT EXISTS directories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    parent_id INTEGER REFERENCES directories(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE directories IS '目录结构表（支持层级）';
COMMENT ON COLUMN directories.id IS '目录ID';
COMMENT ON COLUMN directories.name IS '目录名称';
COMMENT ON COLUMN directories.parent_id IS '父目录ID';
COMMENT ON COLUMN directories.created_at IS '创建时间';

-- ============================================================
-- 2.1 用户目录权限表
-- ============================================================
DROP TABLE IF EXISTS user_directory_permissions CASCADE;
CREATE TABLE IF NOT EXISTS user_directory_permissions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    directory_id INTEGER NOT NULL REFERENCES directories(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, directory_id)
);
COMMENT ON TABLE user_directory_permissions IS '用户可见目录授权表';
COMMENT ON COLUMN user_directory_permissions.user_id IS '用户ID';
COMMENT ON COLUMN user_directory_permissions.directory_id IS '目录ID';

-- ============================================================
-- 2.2 用户固定导航权限表
-- ============================================================
DROP TABLE IF EXISTS user_nav_permissions CASCADE;
CREATE TABLE IF NOT EXISTS user_nav_permissions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nav_key VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, nav_key)
);
COMMENT ON TABLE user_nav_permissions IS '用户固定导航授权表';
COMMENT ON COLUMN user_nav_permissions.user_id IS '用户ID';
COMMENT ON COLUMN user_nav_permissions.nav_key IS '固定导航标识';

-- ============================================================
-- 3. 报表配置表
-- ============================================================
DROP TABLE IF EXISTS reports CASCADE;
CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    sql_statement TEXT NOT NULL,
    directory_id INTEGER REFERENCES directories(id),
    filter_fields TEXT,
    date_field VARCHAR(100),
    data_source_id INTEGER,
    column_headers TEXT,
    field_configs TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE reports IS '报表配置表';
COMMENT ON COLUMN reports.id IS '报表ID';
COMMENT ON COLUMN reports.name IS '报表名称';
COMMENT ON COLUMN reports.sql_statement IS 'SQL查询语句';
COMMENT ON COLUMN reports.directory_id IS '所属目录ID';
COMMENT ON COLUMN reports.filter_fields IS '可筛选字段JSON配置';
COMMENT ON COLUMN reports.date_field IS '日期变量字段名';
COMMENT ON COLUMN reports.data_source_id IS '外部数据源ID';
COMMENT ON COLUMN reports.column_headers IS '列头别名JSON配置';
COMMENT ON COLUMN reports.field_configs IS '字段展示与筛选JSON配置';
COMMENT ON COLUMN reports.created_at IS '创建时间';

-- ============================================================
-- 3.1 用户报表权限启用状态表
-- ============================================================
DROP TABLE IF EXISTS user_report_permission_state CASCADE;
CREATE TABLE IF NOT EXISTS user_report_permission_state (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE user_report_permission_state IS '用户报表级权限启用状态表';
COMMENT ON COLUMN user_report_permission_state.user_id IS '用户ID';
COMMENT ON COLUMN user_report_permission_state.enabled IS '是否启用报表级精细控制';

-- ============================================================
-- 3.2 用户报表权限表
-- ============================================================
DROP TABLE IF EXISTS user_report_permissions CASCADE;
CREATE TABLE IF NOT EXISTS user_report_permissions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, report_id)
);
COMMENT ON TABLE user_report_permissions IS '用户可访问报表授权表';
COMMENT ON COLUMN user_report_permissions.user_id IS '用户ID';
COMMENT ON COLUMN user_report_permissions.report_id IS '报表ID';

-- ============================================================
-- 4. 数据源连接配置表
-- ============================================================
DROP TABLE IF EXISTS data_sources CASCADE;

-- ============================================================
-- 4.1 销售业绩示例数据表
-- ============================================================
DROP TABLE IF EXISTS test_sales_report CASCADE;
CREATE TABLE IF NOT EXISTS data_sources (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    db_type VARCHAR(20) NOT NULL DEFAULT 'postgresql',
    host VARCHAR(100) NOT NULL,
    port INTEGER NOT NULL DEFAULT 5432,
    database VARCHAR(100) NOT NULL,
    username VARCHAR(100) NOT NULL,
    password VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
COMMENT ON TABLE data_sources IS '数据源连接配置表';
COMMENT ON COLUMN data_sources.id IS '数据源ID';
COMMENT ON COLUMN data_sources.name IS '数据源名称';
COMMENT ON COLUMN data_sources.db_type IS '数据库类型(postgresql/mysql/doris)';
COMMENT ON COLUMN data_sources.host IS '数据库主机';
COMMENT ON COLUMN data_sources.port IS '数据库端口';
COMMENT ON COLUMN data_sources.database IS '数据库名称';
COMMENT ON COLUMN data_sources.username IS '数据库用户名';
COMMENT ON COLUMN data_sources.password IS '数据库密码';
COMMENT ON COLUMN data_sources.created_at IS '创建时间';

-- ============================================================
-- 索引
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_directories_parent ON directories(parent_id);
CREATE INDEX IF NOT EXISTS idx_reports_directory ON reports(directory_id);
CREATE INDEX IF NOT EXISTS idx_reports_data_source ON reports(data_source_id);
CREATE INDEX IF NOT EXISTS idx_data_sources_db_type ON data_sources(db_type);

-- ============================================================
-- 初始数据
-- ============================================================

-- 默认用户
INSERT INTO users (username, password, role) VALUES
    ('admin', 'pbkdf2_sha256$260000$Zzg3dv7NVaFHqxpWiXTIlQ==$f4OvnPSGxagApXhziMEk1cOgtW2HBGMyjd6ec2AR+WU=', 'admin')
ON CONFLICT (username) DO NOTHING;

-- 默认目录结构
INSERT INTO directories (id, name, parent_id, created_at) VALUES
    (1, '报表管理', NULL, '2026-08-01 21:32:17'),
    (2, '统计报表', NULL, '2026-08-01 21:39:30')
ON CONFLICT (id) DO NOTHING;

-- 默认报表（绑定"统计报表"目录，使用 test_sales_report 作为数据源）
INSERT INTO reports (id, name, sql_statement, directory_id, filter_fields, date_field, data_source_id, column_headers, field_configs, created_at)
VALUES (
    1,
    '测试报表',
    $$SELECT
report_month       as "统计月份",
region_name        as "所属区域"       ,
store_name         as "门店名称"       ,
product_category   as "产品品类"       ,
order_count        as "订单数量"       ,
sales_amount       as "销售金额(元)"   ,
cost_amount        as "成本金额(元)"   ,
profit_amount      as "利润金额"       ,
discount_rate      as "折扣率"         ,
customer_count     as "消费客户数"
from
fast_report.test_sales_report$$,
    2,
    '[{"name": "所属区域", "type": "text"}, {"name": "门店名称", "type": "text"}, {"name": "产品品类", "type": "text"}]',
    NULL,
    NULL,
    NULL,
    $$[{"name": "统计月份", "header": "统计月份", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "所属区域", "header": "所属区域", "filterable": true, "filter_config": {"mode": "multi", "source": "dynamic", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}, "_expanded": true}, {"name": "门店名称", "header": "门店名称", "filterable": true, "filter_config": {"mode": "multi", "source": "dynamic", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}, "_expanded": true}, {"name": "产品品类", "header": "产品品类", "filterable": true, "filter_config": {"mode": "multi", "source": "dynamic", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}, "_expanded": true}, {"name": "订单数量", "header": "订单数量", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "销售金额(元)", "header": "销售金额(元)", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "成本金额(元)", "header": "成本金额(元)", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "利润金额", "header": "利润金额", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "折扣率", "header": "折扣率", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}, {"name": "消费客户数", "header": "消费客户数", "filterable": false, "filter_config": {"mode": "single", "source": "manual", "is_date": false, "options": [], "default_value": ""}, "display": {"type": "text", "width": "", "align": "left", "format": "", "sortable": false, "default_sort": "", "visible": true, "thresholds": [], "value_map": {}, "link_template": "", "drilldown_fields": {}}}]$$,
    '2026-08-01 21:46:33'
)
ON CONFLICT (id) DO NOTHING;

-- 创建销售业绩报表表
CREATE TABLE IF NOT EXISTS test_sales_report (
    report_month VARCHAR(7) NOT NULL,
    region_name VARCHAR(50) NOT NULL,
    store_name VARCHAR(80) NOT NULL,
    product_category VARCHAR(50) NOT NULL,
    order_count INT NOT NULL DEFAULT 0,
    sales_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    cost_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    profit_amount NUMERIC(12,2) GENERATED ALWAYS AS (sales_amount - cost_amount) STORED,
    discount_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0000,
    customer_count INT NOT NULL DEFAULT 0
);

-- 表注释
COMMENT ON TABLE test_sales_report IS '门店月度销售业绩报表';

-- 字段注释（PG标准写法）
COMMENT ON COLUMN test_sales_report.report_month IS '报表月份 yyyy-MM';
COMMENT ON COLUMN test_sales_report.region_name IS '所属区域';
COMMENT ON COLUMN test_sales_report.store_name IS '门店名称';
COMMENT ON COLUMN test_sales_report.product_category IS '产品品类';
COMMENT ON COLUMN test_sales_report.order_count IS '订单数量';
COMMENT ON COLUMN test_sales_report.sales_amount IS '销售金额(元)';
COMMENT ON COLUMN test_sales_report.cost_amount IS '成本金额(元)';
COMMENT ON COLUMN test_sales_report.profit_amount IS '利润金额';
COMMENT ON COLUMN test_sales_report.discount_rate IS '折扣率';
COMMENT ON COLUMN test_sales_report.customer_count IS '消费客户数';

-- 插入模拟数据
INSERT INTO test_sales_report (report_month, region_name, store_name, product_category, order_count, sales_amount, cost_amount, discount_rate, customer_count)
VALUES
('2026-01', '华东区域', '南京栖霞店', '数码电子', 326, 186942.50, 92460.30, 0.0850, 278),
('2026-01', '华东区域', '南京栖霞店', '日用百货', 682, 76231.80, 33152.60, 0.1200, 541),
('2026-01', '华东区域', '扬州邗江店', '数码电子', 241, 132680.00, 67820.50, 0.0620, 205),
('2026-01', '苏南区域', '苏州园区店', '食品生鲜', 964, 115362.40, 68920.10, 0.1500, 796),
('2026-02', '华东区域', '南京栖霞店', '数码电子', 294, 162350.70, 81240.80, 0.1020, 251),
('2026-02', '苏南区域', '无锡滨湖店', '服饰箱包', 416, 94620.30, 46130.20, 0.1800, 342),
('2026-02', '苏北区域', '徐州云龙店', '日用百货', 537, 58910.60, 27640.90, 0.0960, 463),
('2026-03', '华东区域', '扬州江都店', '食品生鲜', 821, 97840.20, 54620.70, 0.1130, 672),
('2026-03', '苏南区域', '苏州园区店', '数码电子', 352, 204730.10, 101360.40, 0.0780, 306),
('2026-03', '苏北区域', '连云港海州店', '服饰箱包', 368, 82140.50, 39760.30, 0.1350, 314),
('2026-04', '华东区域', '南京玄武店', '食品生鲜', 893, 106280.90, 61350.20, 0.1420, 735),
('2026-04', '苏南区域', '常州新北店', '日用百货', 614, 67530.40, 31220.80, 0.0890, 508),
('2026-04', '苏北区域', '盐城亭湖店', '数码电子', 215, 124680.60, 63210.50, 0.0710, 186),
('2026-05', '华东区域', '南京栖霞店', '服饰箱包', 442, 98760.20, 47350.60, 0.1600, 367),
('2026-05', '苏南区域', '无锡滨湖店', '食品生鲜', 917, 110350.80, 64720.10, 0.1260, 761);

-- ============================================================
-- 序列重置（INSERT 指定了显式 ID 后，确保后续自增不冲突）
-- ============================================================
SELECT setval('users_id_seq', COALESCE((SELECT MAX(id) FROM users), 1));
SELECT setval('directories_id_seq', COALESCE((SELECT MAX(id) FROM directories), 1));
SELECT setval('reports_id_seq', COALESCE((SELECT MAX(id) FROM reports), 1));
SELECT setval('data_sources_id_seq', COALESCE((SELECT MAX(id) FROM data_sources), 1));