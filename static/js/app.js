/**
 * 报表管理系统 - 前端交互脚本 (v2.0)
 */

// ===== 页面导航 =====
function navToPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(pageId);
  if (target) target.classList.add('active');
  document.querySelector('.content').scrollTop = 0;
}

// ===== 目录树折叠 =====
const TREE_EXPANDED_KEY = 'tree_expanded_keys';

function getExpandedTreeKeys() {
  try {
    return JSON.parse(localStorage.getItem(TREE_EXPANDED_KEY) || '[]');
  } catch (e) {
    return [];
  }
}

function saveExpandedTreeKeys(keys) {
  try { localStorage.setItem(TREE_EXPANDED_KEY, JSON.stringify(keys)); } catch (e) {}
}

function setTreeChildrenExpanded(el, expanded) {
  const arrow = el.querySelector('.tree-arrow');
  const children = el.nextElementSibling;
  if (children && children.classList.contains('tree-children')) {
    children.classList.toggle('collapsed', !expanded);
    if (arrow) arrow.classList.toggle('open', expanded);
  }
}

function toggleTreeChildren(el) {
  const children = el.nextElementSibling;
  if (!children || !children.classList.contains('tree-children')) return;

  const expanded = children.classList.contains('collapsed');
  setTreeChildrenExpanded(el, expanded);

  const key = el.getAttribute('data-tree-key');
  if (!key) return;
  const keys = getExpandedTreeKeys().filter(k => k !== key);
  if (expanded) keys.push(key);
  saveExpandedTreeKeys(keys);
}

function restoreTreeExpandedState() {
  const saved = localStorage.getItem(TREE_EXPANDED_KEY);
  if (saved === null) {
    const defaultKeys = [];
    document.querySelectorAll('[data-tree-key].level-1').forEach(el => {
      setTreeChildrenExpanded(el, true);
      defaultKeys.push(el.getAttribute('data-tree-key'));
    });
    saveExpandedTreeKeys(defaultKeys);
    return;
  }

  const keys = getExpandedTreeKeys();
  document.querySelectorAll('[data-tree-key]').forEach(el => {
    setTreeChildrenExpanded(el, keys.includes(el.getAttribute('data-tree-key')));
  });
}

document.addEventListener('DOMContentLoaded', restoreTreeExpandedState);

// ===== 侧边栏折叠 =====
function toggleSidebar() {
  var sidebar = document.getElementById('main-sidebar');
  if (!sidebar) return;
  var collapsed = sidebar.classList.toggle('collapsed');
  try { localStorage.setItem('sidebar_collapsed', collapsed ? '1' : '0'); } catch(e) {}
}

// 页面加载时恢复侧边栏状态
(function(){
  try {
    var saved = localStorage.getItem('sidebar_collapsed');
    if (saved === '1') {
      setTimeout(function(){
        var sidebar = document.getElementById('main-sidebar');
        if (sidebar) sidebar.classList.add('collapsed');
      }, 100);
    }
  } catch(e) {}
})();

// ===== 弹窗控制 =====
function openModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.add('open');
}
function closeModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.remove('open');
}
document.addEventListener('click', function(e) {
  if (e.target.classList.contains('modal-overlay')) e.target.classList.remove('open');
});

// ===== 复制文本 =====
function copyText(text) {
  if (!text) return;
  if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  const tip = document.getElementById('copy-tip');
  tip.classList.add('show');
  setTimeout(() => tip.classList.remove('show'), 2000);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsString(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

// ============================================================
// 字段配置系统 (v2.0) — 统一的新增/编辑共用的字段配置逻辑
// ============================================================

// 当前字段配置的运行时数据（按 container id 隔离）
var _fieldConfigs = {};  // key: containerId, value: [{name, header, filterable, filter_config:{mode,source,options,default_value}, display:{type,width,align,format,sortable,default_sort,visible,thresholds:[],value_map:{},link_template}}]

/**
 * 获取默认字段配置
 */
function defaultFieldConfig(colName) {
  return {
    name: colName,
    header: colName,
    filterable: false,
    filter_config: {
      mode: 'single',
      source: 'manual',
      is_date: false,
      options: [],
      default_value: ''
    },
    display: {
      type: 'text',
      width: '',
      align: 'left',
      format: '',
      sortable: false,
      default_sort: '',
      visible: true,
      thresholds: [],
      value_map: {},
      link_template: '',
      drilldown_fields: {}
    }
  };
}

function sanitizeDisplayConfig(cfg) {
  if (!cfg.display) cfg.display = defaultFieldConfig(cfg.name || '').display;
  var display = cfg.display;
  if (!display.type) display.type = 'text';
  if (display.type !== 'progress' && display.type !== 'badge') display.thresholds = [];
  if (display.type !== 'mapped') display.value_map = {};
  if (display.type !== 'link') display.link_template = '';
}

/**
 * 升级旧格式字段到新格式
 */
function upgradeOldFieldConfig(oldField) {
  var cfg = defaultFieldConfig(oldField.name || oldField);
  cfg.filterable = true;
  if (oldField.type === 'date') {
    cfg.filter_config.mode = 'multi';
    cfg.filter_config.is_date = true;
    cfg.display.type = 'text';
  }
  return cfg;
}

/**
 * 渲染字段配置列表
 * @param {string} containerId - 容器元素 ID
 * @param {Array} columns - SQL 校验返回的列名数组
 * @param {Array} existingConfigs - 已有的字段配置（编辑时使用）
 */
function renderFieldConfigList(containerId, columns, existingConfigs) {
  var container = document.getElementById(containerId);
  if (!container) return;

  // 构建现有配置的查找 map
  var existingMap = {};
  if (existingConfigs && existingConfigs.length > 0) {
    existingConfigs.forEach(function(cfg) {
      existingMap[cfg.name] = cfg;
    });
  }

  var configs = [];
  var html = '';

  if (!columns || columns.length === 0) {
    container.innerHTML = '<div class="field-chips-empty">请先校验 SQL 语句</div>';
    _fieldConfigs[containerId] = [];
    return;
  }

  columns.forEach(function(col) {
    var colName = typeof col === 'string' ? col : (col.name || col);
    var cfg;

    if (existingMap[colName]) {
      // 已存在配置：检查是否需要升级旧格式
      var existing = existingMap[colName];
      if (existing.filter_config === undefined && existing.display === undefined) {
        // 旧格式 [{name, type}] — 升级
        cfg = upgradeOldFieldConfig(existing);
      } else {
        cfg = JSON.parse(JSON.stringify(existing)); // deep copy
      }
    } else {
      // 新字段：默认不勾选
      cfg = defaultFieldConfig(colName);
    }
    configs.push(cfg);
  });

  _fieldConfigs[containerId] = configs;

  // 渲染 HTML
  configs.forEach(function(cfg, idx) {
    html += renderFieldRow(cfg, idx, containerId);
  });
  container.innerHTML = html;

  syncHiddenInputs(containerId);
  updateConfigSummary(containerId);
}

/**
 * 渲染单个字段行
 */
function renderFieldRow(cfg, idx, containerId) {
  sanitizeDisplayConfig(cfg);
  var isFilterable = cfg.filterable;
  if (!cfg.filter_config) cfg.filter_config = { mode: 'single', source: 'manual', is_date: false, options: [], default_value: '' };
  if (cfg.filter_config.mode === 'date') {
    cfg.filter_config.mode = 'multi';
    cfg.filter_config.is_date = true;
  }
  if (cfg.filter_config.source === undefined) cfg.filter_config.source = (cfg.filter_config.options && cfg.filter_config.options.length) ? 'manual' : 'dynamic';
  if (cfg.filter_config.is_date === undefined) cfg.filter_config.is_date = false;
  var rowClass = 'field-config-row' + (isFilterable ? ' filterable' : '');
  var expandIcon = cfg._expanded ? '▲' : '▼';

  // 徽章
  var badges = '';
  if (isFilterable) {
    badges += '<span class="field-row-badge filter">筛选</span>';
  }
  if (cfg.display && cfg.display.type && cfg.display.type !== 'text') {
    var dLabel = displayTypeLabel(cfg.display.type);
    var dClass = 'display';
    if (cfg.display.type === 'date_field') { dClass = 'date'; dLabel = '日期'; }
    badges += '<span class="field-row-badge ' + dClass + '">' + dLabel + '</span>';
  }

  var html = '<div class="' + rowClass + '" id="frow-' + containerId + '-' + idx + '">';

  // Header row
  html += '<div class="field-row-header" onclick="toggleFieldRow(\'' + containerId + '\', ' + idx + ')">';
  html += '  <span class="field-row-check" onclick="event.stopPropagation();toggleFilterable(\'' + containerId + '\', ' + idx + ')">✓</span>';
  html += '  <span class="field-row-name">' + escHtml(cfg.name) + '</span>';
  html += '  <span class="field-row-header-label">';
  html += '    <span>表头：</span>';
  html += '    <input class="field-row-header-input" value="' + escHtml(cfg.header || cfg.name) + '" ';
  html += '      onclick="event.stopPropagation()" ';
  html += '      oninput="updateFieldHeader(\'' + containerId + '\', ' + idx + ', this.value)" ';
  html += '      placeholder="列头显示名">';
  html += '  </span>';
  html += '  <span class="field-row-badges">' + badges + '</span>';
  html += '  <span class="field-row-expand">▼</span>';
  html += '</div>';

  // Config panel
  html += '<div class="field-config-panel">';

  // --- 筛选配置 (仅 filterable=true 时显示) ---
  html += '<div class="field-config-section filter-config-section" style="display:' + (isFilterable ? 'block' : 'none') + '">';
  html += '  <div class="field-config-section-title">🔍 筛选配置</div>';
  html += '  <div class="field-config-inline">';
  html += '    <label>日期：</label>';
  html += '    <label class="switch-mini">';
  html += '      <input type="checkbox" ' + (cfg.filter_config.is_date ? 'checked' : '') + ' onchange="updateFilterConfig(\'' + containerId + '\', ' + idx + ', \'is_date\', this.checked)">';
  html += '      <span></span>';
  html += '    </label>';
  html += '    <span class="hint" id="fdate-hint-' + containerId + '-' + idx + '">' + (cfg.filter_config.is_date ? '已启用日期筛选' : '关闭后按普通文本/选项筛选') + '</span>';
  html += '  </div>';
  html += '  <div class="field-config-inline">';
  html += '    <label>选择模式：</label>';
  html += '    <select onchange="updateFilterConfig(\'' + containerId + '\', ' + idx + ', \'mode\', this.value)">';
  html += '      <option value="single"' + (cfg.filter_config.mode === 'single' ? ' selected' : '') + '>单选</option>';
  html += '      <option value="multi"' + (cfg.filter_config.mode === 'multi' ? ' selected' : '') + '>多选</option>';
  html += '    </select>';
  html += '    <span class="hint" id="fmode-hint-' + containerId + '-' + idx + '">' + filterModeHint(cfg.filter_config) + '</span>';
  html += '  </div>';
  html += '  <div id="fplain-filter-' + containerId + '-' + idx + '" style="display:' + (cfg.filter_config.is_date ? 'none' : 'block') + '">';
  html += '  <div class="field-config-inline">';
  html += '    <label>筛选方式：</label>';
  html += '    <select onchange="updateFilterConfig(\'' + containerId + '\', ' + idx + ', \'source\', this.value)">';
  html += '      <option value="manual"' + (cfg.filter_config.source === 'manual' ? ' selected' : '') + '>手动输入</option>';
  html += '      <option value="dynamic"' + (cfg.filter_config.source === 'dynamic' ? ' selected' : '') + '>动态获取</option>';
  html += '    </select>';
  html += '    <span class="hint" id="fsource-hint-' + containerId + '-' + idx + '">' + filterSourceHint(cfg.filter_config) + '</span>';
  html += '  </div>';
  html += '  </div>';
  html += '  <div class="field-config-inline" style="margin-top:6px">';
  html += '    <label>默认筛选值：</label>';
  html += '    <span id="fdefault-text-' + containerId + '-' + idx + '" style="display:' + (cfg.filter_config.is_date ? 'none' : 'inline-flex') + '">';
  html += '      <input type="text" value="' + escHtml(cfg.filter_config.default_value || '') + '" style="width:180px"';
  html += '        onchange="updateFilterConfig(\'' + containerId + '\', ' + idx + ', \'default_value\', this.value)" placeholder="页面加载时自动筛选">';
  html += '    </span>';
  html += '    <span id="fdefault-date-' + containerId + '-' + idx + '" style="display:' + (cfg.filter_config.is_date ? 'inline-flex' : 'none') + '">';
  html += '      <select onchange="updateFilterConfig(\'' + containerId + '\', ' + idx + ', \'default_value\', this.value)">';
  html += '        <option value="${today}"' + ((cfg.filter_config.default_value || '') === '${today}' || !(cfg.filter_config.default_value || '') ? ' selected' : '') + '>今天</option>';
  html += '        <option value="${yesterday}"' + ((cfg.filter_config.default_value || '') === '${yesterday}' ? ' selected' : '') + '>昨天</option>';
  html += '      </select>';
  html += '    </span>';
  html += '    <span class="hint" id="fdefault-hint-' + containerId + '-' + idx + '">' + defaultFilterHint(cfg.filter_config) + '</span>';
  html += '  </div>';
  html += '</div>';

  // --- 展示配置 ---
  html += '<div class="field-config-section">';
  html += '  <div class="field-config-section-title">🎨 展示配置</div>';

  // 展示样式
  html += '  <div class="field-config-inline">';
  html += '    <label>展示样式：</label>';
  html += '    <select onchange="updateDisplayConfig(\'' + containerId + '\', ' + idx + ', \'type\', this.value)">';
  html += '      <option value="text"' + (cfg.display.type === 'text' ? ' selected' : '') + '>📝 文本</option>';
  html += '      <option value="progress"' + (cfg.display.type === 'progress' ? ' selected' : '') + '>📊 进度条</option>';
  html += '      <option value="badge"' + (cfg.display.type === 'badge' ? ' selected' : '') + '>🏷️ 标记</option>';
  html += '    </select>';
  html += '  </div>';

  // 通用：列宽 & 对齐 & 可见性
  html += '  <div class="field-config-inline">';
  html += '    <label>列宽：</label>';
  html += '    <input type="text" value="' + escHtml(cfg.display.width || '') + '" placeholder="如 120px / 15%" style="width:90px"';
  html += '      onchange="updateDisplayConfig(\'' + containerId + '\', ' + idx + ', \'width\', this.value)">';
  html += '    <label>对齐：</label>';
  html += '    <select onchange="updateDisplayConfig(\'' + containerId + '\', ' + idx + ', \'align\', this.value)">';
  html += '      <option value="left"' + (cfg.display.align === 'left' ? ' selected' : '') + '>左</option>';
  html += '      <option value="center"' + (cfg.display.align === 'center' ? ' selected' : '') + '>中</option>';
  html += '      <option value="right"' + (cfg.display.align === 'right' ? ' selected' : '') + '>右</option>';
  html += '    </select>';
  html += '    <label>可见：</label>';
  html += '    <input type="checkbox" ' + (cfg.display.visible !== false ? 'checked' : '') + ' onchange="updateDisplayConfig(\'' + containerId + '\', ' + idx + ', \'visible\', this.checked)" style="width:auto">';
  html += '  </div>';

  // 进度条/徽章阈值配置 (type=progress, badge)
  html += '  <div id="fthresh-' + containerId + '-' + idx + '" style="display:' + (cfg.display.type === 'progress' || cfg.display.type === 'badge' ? 'block' : 'none') + '">';
  html += '    <div class="field-config-inline">';
  html += '      <label>颜色阈值规则：</label>';
  html += '    </div>';
  html += '    <div id="fthresh-list-' + containerId + '-' + idx + '">';
  (cfg.display.thresholds || []).forEach(function(rule, ri) {
    html += renderThresholdRule(containerId, idx, ri, rule, cfg.display.type);
  });
  html += '    </div>';
  html += '    <button type="button" class="btn-xs primary" onclick="addThresholdRule(\'' + containerId + '\', ' + idx + ')">+ 添加规则</button>';
  html += '  </div>';

  // 超链接模板 (type=link)
  html += '  <div id="flink-' + containerId + '-' + idx + '" style="display:' + (cfg.display.type === 'link' ? 'block' : 'none') + '">';
  html += '    <div class="field-config-inline">';
  html += '      <label>链接模板：</label>';
  html += '      <input type="text" value="' + escHtml(cfg.display.link_template || '') + '" placeholder="{value} 代表字段值" style="width:280px"';
  html += '        onchange="updateDisplayConfig(\'' + containerId + '\', ' + idx + ', \'link_template\', this.value)">';
  html += '      <span class="hint">（{value} 替换为实际值）</span>';
  html += '    </div>';
  html += '  </div>';

  // 值映射 (type=mapped)
  html += '  <div id="fmap-' + containerId + '-' + idx + '" style="display:' + (cfg.display.type === 'mapped' ? 'block' : 'none') + '">';
  html += '    <div class="field-config-inline">';
  html += '      <label>值映射规则：</label>';
  html += '    </div>';
  html += '    <div id="fmap-list-' + containerId + '-' + idx + '">';
  var mapKeys = Object.keys(cfg.display.value_map || {});
  mapKeys.forEach(function(mk) {
    html += renderValueMapRule(containerId, idx, mk, cfg.display.value_map[mk]);
  });
  html += '    </div>';
  html += '    <button type="button" class="btn-xs primary" onclick="addValueMapRule(\'' + containerId + '\', ' + idx + ')">+ 添加映射</button>';
  html += '  </div>';

  html += '</div>'; // end display config section
  html += '</div>'; // end field-config-panel
  html += '</div>'; // end field-config-row

  return html;
}

function renderThresholdRule(containerId, idx, ruleIdx, rule, displayType) {
  var ruleType = rule.rule_type || 'numeric';

  var typeSelect = '';
  if (displayType !== 'progress') {
    typeSelect = '<select onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'rule_type\', this.value)" style="width:90px">' +
      '<option value="numeric"' + (ruleType === 'numeric' ? ' selected' : '') + '>数字范围</option>' +
      '<option value="text"' + (ruleType === 'text' ? ' selected' : '') + '>匹配文本</option>' +
      '</select>';
  } else {
    ruleType = 'numeric';
  }

  var ruleBody = '';
  if (ruleType === 'numeric') {
    var minOp = rule.min_op || 'gte';
    var maxOp = rule.max_op || 'lte';
    ruleBody =
      '<select onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'min_op\', this.value)" style="width:42px">' +
        '<option value="gte"' + (minOp === 'gte' ? ' selected' : '') + '>≥</option>' +
        '<option value="gt"' + (minOp === 'gt' ? ' selected' : '') + '>></option>' +
      '</select>' +
      '<input type="number" value="' + (rule.min !== undefined ? rule.min : '') + '" placeholder="最小值" onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'min\', this.value)">' +
      '<span>且</span>' +
      '<select onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'max_op\', this.value)" style="width:42px">' +
        '<option value="lte"' + (maxOp === 'lte' ? ' selected' : '') + '>≤</option>' +
        '<option value="lt"' + (maxOp === 'lt' ? ' selected' : '') + '><</option>' +
      '</select>' +
      '<input type="number" value="' + (rule.max !== undefined ? rule.max : '') + '" placeholder="最大值" onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'max\', this.value)">';
  } else {
    var matchMode = rule.match_mode || 'exact';
    ruleBody =
      '<select onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'match_mode\', this.value)" style="width:80px">' +
        '<option value="exact"' + (matchMode === 'exact' ? ' selected' : '') + '>精准匹配</option>' +
        '<option value="prefix"' + (matchMode === 'prefix' ? ' selected' : '') + '>前模糊</option>' +
        '<option value="suffix"' + (matchMode === 'suffix' ? ' selected' : '') + '>后模糊</option>' +
        '<option value="contains"' + (matchMode === 'contains' ? ' selected' : '') + '>前后模糊</option>' +
      '</select>' +
      '<input type="text" value="' + escHtml(rule.match || '') + '" placeholder="匹配文本" style="width:110px" onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'match\', this.value)">';
  }

  return '<div class="threshold-rule">' +
    typeSelect +
    ruleBody +
    '<input type="color" value="' + (rule.color || '#43A047') + '" onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'color\', this.value)" title="颜色">' +
    '<input type="text" value="' + escHtml(rule.label || '') + '" placeholder="标签" style="width:50px" onchange="updateThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ', \'label\', this.value)">' +
    '<span class="remove-rule" onclick="removeThresholdRule(\'' + containerId + '\', ' + idx + ', ' + ruleIdx + ')">×</span>' +
    '</div>';
}

function renderValueMapRule(containerId, idx, rawValue, displayValue) {
  return '<div class="value-map-rule">' +
    '<span>原始值</span>' +
    '<input type="text" value="' + escHtml(rawValue || '') + '" placeholder="原始值" onchange="updateValueMapRule(\'' + containerId + '\', ' + idx + ', \'' + escHtml(rawValue).replace(/'/g, "\\'") + '\', this.value, null)">' +
    '<span>→</span>' +
    '<input type="text" value="' + escHtml(displayValue || '') + '" placeholder="显示值" style="width:100px" onchange="updateValueMapRule(\'' + containerId + '\', ' + idx + ', \'' + escHtml(rawValue).replace(/'/g, "\\'") + '\', null, this.value)">' +
    '<span class="remove-rule" onclick="removeValueMapRule(\'' + containerId + '\', ' + idx + ', \'' + escHtml(rawValue).replace(/'/g, "\\'") + '\')">×</span>' +
    '</div>';
}

// ===== 字段行交互 =====

function toggleFieldRow(containerId, idx) {
  var row = document.getElementById('frow-' + containerId + '-' + idx);
  if (!row) return;
  row.classList.toggle('expanded');
  var cfgs = _fieldConfigs[containerId];
  if (cfgs && cfgs[idx]) {
    cfgs[idx]._expanded = row.classList.contains('expanded');
  }
}

function toggleFilterable(containerId, idx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  cfgs[idx].filterable = !cfgs[idx].filterable;

  var row = document.getElementById('frow-' + containerId + '-' + idx);
  if (row) {
    if (cfgs[idx].filterable) {
      row.classList.add('filterable');
    } else {
      row.classList.remove('filterable');
    }
    var filterSection = row.querySelector('.filter-config-section');
    if (filterSection) {
      filterSection.style.display = cfgs[idx].filterable ? 'block' : 'none';
    }
  }
  syncHiddenInputs(containerId);
  updateConfigSummary(containerId);
}

function updateFieldHeader(containerId, idx, value) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  cfgs[idx].header = value || cfgs[idx].name;
  syncHiddenInputs(containerId);
}

function filterModeHint(filterConfig) {
  if (filterConfig && filterConfig.is_date) {
    return filterConfig.mode === 'multi' ? '多选用于日期范围筛选' : '单选用于单个日期筛选';
  }
  return filterConfig && filterConfig.mode === 'multi' ? '多选用于多个值匹配' : '单选用于单值搜索';
}

function filterSourceHint(filterConfig) {
  return filterConfig && filterConfig.source === 'dynamic' ? '运行时动态获取枚举值' : '运行时按手动输入筛选';
}

function defaultFilterHint(filterConfig) {
  if (filterConfig && filterConfig.is_date) {
    return '日期筛选默认值';
  }
  return '页面加载时自动筛选';
}

function updateFilterConfig(containerId, idx, key, value) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  if (!cfgs[idx].filter_config) cfgs[idx].filter_config = { mode: 'single', source: 'manual', is_date: false, options: [], default_value: '' };
  cfgs[idx].filter_config[key] = value;
  if (key === 'is_date' && value && cfgs[idx].filter_config.mode !== 'single' && cfgs[idx].filter_config.mode !== 'multi') {
    cfgs[idx].filter_config.mode = 'single';
  }
  if (key === 'is_date' && value && !cfgs[idx].filter_config.default_value) {
    cfgs[idx].filter_config.default_value = '${today}';
  }
  refreshFilterConfigUi(containerId, idx);
  syncHiddenInputs(containerId);
}

function refreshFilterConfigUi(containerId, idx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  var filterConfig = cfgs[idx].filter_config || {};
  var plainFilter = document.getElementById('fplain-filter-' + containerId + '-' + idx);
  var dateHint = document.getElementById('fdate-hint-' + containerId + '-' + idx);
  var modeHint = document.getElementById('fmode-hint-' + containerId + '-' + idx);
  var sourceHint = document.getElementById('fsource-hint-' + containerId + '-' + idx);
  var defaultHint = document.getElementById('fdefault-hint-' + containerId + '-' + idx);
  var defaultText = document.getElementById('fdefault-text-' + containerId + '-' + idx);
  var defaultDate = document.getElementById('fdefault-date-' + containerId + '-' + idx);
  if (plainFilter) plainFilter.style.display = filterConfig.is_date ? 'none' : 'block';
  if (dateHint) dateHint.textContent = filterConfig.is_date ? '已启用日期筛选' : '关闭后按普通文本/选项筛选';
  if (modeHint) modeHint.textContent = filterModeHint(filterConfig);
  if (sourceHint) sourceHint.textContent = filterSourceHint(filterConfig);
  if (defaultText) defaultText.style.display = filterConfig.is_date ? 'none' : 'inline-flex';
  if (defaultDate) defaultDate.style.display = filterConfig.is_date ? 'inline-flex' : 'none';
  if (defaultDate && filterConfig.is_date) {
    var dateSelect = defaultDate.querySelector('select');
    if (dateSelect) dateSelect.value = filterConfig.default_value || '${today}';
  }
  if (defaultHint) defaultHint.textContent = defaultFilterHint(filterConfig);
}

function updateDisplayConfig(containerId, idx, key, value) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  cfgs[idx].display[key] = value;
  if (key === 'type') {
    sanitizeDisplayConfig(cfgs[idx]);
    refreshDisplaySections(containerId, idx);
  }
  syncHiddenInputs(containerId);
}

function refreshDisplaySections(containerId, idx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;

  var type = cfgs[idx].display.type;
  var threshDiv = document.getElementById('fthresh-' + containerId + '-' + idx);
  var linkDiv = document.getElementById('flink-' + containerId + '-' + idx);
  var mapDiv = document.getElementById('fmap-' + containerId + '-' + idx);

  if (threshDiv) threshDiv.style.display = (type === 'progress' || type === 'badge') ? 'block' : 'none';
  if (linkDiv) linkDiv.style.display = (type === 'link') ? 'block' : 'none';
  if (mapDiv) mapDiv.style.display = (type === 'mapped') ? 'block' : 'none';

  // 更新行上的徽章
  var row = document.getElementById('frow-' + containerId + '-' + idx);
  if (row) {
    var badges = row.querySelector('.field-row-badges');
    if (badges) {
      var displayBadge = badges.querySelector('.field-row-badge.display, .field-row-badge.date');
      if (displayBadge) displayBadge.remove();
      if (type && type !== 'text') {
        var span = document.createElement('span');
        span.className = 'field-row-badge ' + (type === 'date_field' ? 'date' : 'display');
        span.textContent = displayTypeLabel(type);
        badges.appendChild(span);
      }
    }
  }
}

function displayTypeLabel(type) {
  var labels = {
    'text': '文本', 'progress': '进度条', 'badge': '标记',
    'date_field': '日期字段', 'link': '超链接', 'mapped': '值映射'
  };
  return labels[type] || type;
}

// ===== 阈值规则操作 =====

function addThresholdRule(containerId, idx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  if (!cfgs[idx].display.thresholds) cfgs[idx].display.thresholds = [];
  cfgs[idx].display.thresholds.push({ rule_type: 'numeric', min: 0, min_op: 'gte', max: 100, max_op: 'lte', color: '#43A047', label: '' });
  refreshThresholdRules(containerId, idx);
  syncHiddenInputs(containerId);
}

function removeThresholdRule(containerId, idx, ruleIdx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx] || !cfgs[idx].display.thresholds) return;
  cfgs[idx].display.thresholds.splice(ruleIdx, 1);
  refreshThresholdRules(containerId, idx);
  syncHiddenInputs(containerId);
}

function updateThresholdRule(containerId, idx, ruleIdx, key, value) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx] || !cfgs[idx].display.thresholds) return;
  if (!cfgs[idx].display.thresholds[ruleIdx]) return;
  if (key === 'min' || key === 'max') {
    cfgs[idx].display.thresholds[ruleIdx][key] = parseFloat(value);
  } else {
    cfgs[idx].display.thresholds[ruleIdx][key] = value;
  }
  if (key === 'rule_type') {
    refreshThresholdRules(containerId, idx);
  }
  syncHiddenInputs(containerId);
}

function refreshThresholdRules(containerId, idx) {
  var list = document.getElementById('fthresh-list-' + containerId + '-' + idx);
  if (!list) return;
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  var rules = cfgs[idx].display.thresholds || [];
  list.innerHTML = rules.map(function(rule, ri) {
    return renderThresholdRule(containerId, idx, ri, rule, cfgs[idx].display.type);
  }).join('');
}

// ===== 值映射操作 =====

function addValueMapRule(containerId, idx) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  if (!cfgs[idx].display.value_map) cfgs[idx].display.value_map = {};
  cfgs[idx].display.value_map[''] = '';
  refreshValueMapRules(containerId, idx);
  syncHiddenInputs(containerId);
}

function removeValueMapRule(containerId, idx, rawValue) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx] || !cfgs[idx].display.value_map) return;
  delete cfgs[idx].display.value_map[rawValue];
  refreshValueMapRules(containerId, idx);
  syncHiddenInputs(containerId);
}

function updateValueMapRule(containerId, idx, oldRawValue, newRawValue, newDisplayValue) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx] || !cfgs[idx].display.value_map) return;
  var vm = cfgs[idx].display.value_map;
  if (newRawValue !== null && newRawValue !== undefined) {
    // key changed
    var displayVal = vm[oldRawValue] || '';
    delete vm[oldRawValue];
    vm[newRawValue] = displayVal;
  }
  if (newDisplayValue !== null && newDisplayValue !== undefined) {
    var key = newRawValue !== null ? newRawValue : oldRawValue;
    vm[key] = newDisplayValue;
  }
  refreshValueMapRules(containerId, idx);
  syncHiddenInputs(containerId);
}

function refreshValueMapRules(containerId, idx) {
  var list = document.getElementById('fmap-list-' + containerId + '-' + idx);
  if (!list) return;
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || !cfgs[idx]) return;
  var vm = cfgs[idx].display.value_map || {};
  var keys = Object.keys(vm);
  list.innerHTML = keys.map(function(k) {
    return renderValueMapRule(containerId, idx, k, vm[k]);
  }).join('');
}

// ===== 序列化 =====

function serializeFieldConfigs(containerId) {
  var cfgs = _fieldConfigs[containerId] || [];
  return JSON.stringify(cfgs);
}

function syncHiddenInputs(containerId) {
  var idMap = {
    'field-config-list': 'field-configs-json',
    'edit-field-config-list': 'edit-field-configs-json'
  };
  var inputId = idMap[containerId];
  if (!inputId) return;
  var input = document.getElementById(inputId);
  if (input) input.value = serializeFieldConfigs(containerId);
}

// ===== 字段工具栏 =====

function updateConfigSummary(containerId) {
  var summary = document.getElementById(
    containerId === 'field-config-list' ? 'config-summary' : 'edit-config-summary'
  );
  if (!summary) return;
  var cfgs = _fieldConfigs[containerId] || [];
  var total = cfgs.length;
  var filterable = cfgs.filter(function(c) { return c.filterable; }).length;
  var hasDisplay = cfgs.filter(function(c) {
    return c.display && c.display.type && c.display.type !== 'text';
  }).length;
  if (total === 0) { summary.textContent = ''; return; }
  var parts = [total + ' 个字段'];
  if (filterable > 0) parts.push('<span style="color:#1565C0">' + filterable + ' 个筛选</span>');
  if (hasDisplay > 0) parts.push('<span style="color:#2e7d32">' + hasDisplay + ' 个特殊展示</span>');
  summary.innerHTML = parts.join(' &middot; ');
}

function expandAllFields(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;
  var rows = container.querySelectorAll('.field-config-row');
  rows.forEach(function(row) { row.classList.add('expanded'); });
  var cfgs = _fieldConfigs[containerId];
  if (cfgs) { cfgs.forEach(function(c) { c._expanded = true; }); }
}

function collapseAllFields(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;
  var rows = container.querySelectorAll('.field-config-row');
  rows.forEach(function(row) { row.classList.remove('expanded'); });
  var cfgs = _fieldConfigs[containerId];
  if (cfgs) { cfgs.forEach(function(c) { c._expanded = false; }); }
}

function toggleAllFilterable(containerId) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || cfgs.length === 0) return;
  var anyOff = cfgs.some(function(c) { return !c.filterable; });
  cfgs.forEach(function(c) { c.filterable = anyOff; });
  var columns = cfgs.map(function(c) { return c.name; });
  renderFieldConfigList(containerId, columns, cfgs);
}

function filterFieldRows(containerId, query) {
  var container = document.getElementById(containerId);
  if (!container) return;
  var rows = container.querySelectorAll('.field-config-row');
  var q = (query || '').toLowerCase();
  rows.forEach(function(row) {
    var nameEl = row.querySelector('.field-row-name');
    var name = nameEl ? nameEl.textContent.toLowerCase() : '';
    row.style.display = (!q || name.indexOf(q) >= 0) ? '' : 'none';
  });
}

function copyFieldConfigFrom(containerId) {
  var cfgs = _fieldConfigs[containerId];
  if (!cfgs || cfgs.length === 0) return;
  var names = cfgs.map(function(c, i) { return i + ': ' + c.name; }).join('\n');
  var fromIdx = prompt('请输入要复制配置的源字段序号（从0开始）:\n\n字段列表:\n' + names, '0');
  if (fromIdx === null || fromIdx === '') return;
  fromIdx = parseInt(fromIdx, 10);
  if (isNaN(fromIdx) || fromIdx < 0 || fromIdx >= cfgs.length) { alert('无效的字段序号'); return; }
  var targetIdx = prompt('请输入目标字段序号（从0开始，多个用逗号分隔）:\n\n字段列表:\n' + names, '');
  if (targetIdx === null || targetIdx === '') return;
  var targetIndices = targetIdx.split(',').map(function(s) { return parseInt(s.trim(), 10); });
  var source = cfgs[fromIdx];
  var valid = true;
  targetIndices.forEach(function(ti) {
    if (isNaN(ti) || ti < 0 || ti >= cfgs.length || ti === fromIdx) valid = false;
  });
  if (!valid) { alert('包含无效的目标字段序号'); return; }
  targetIndices.forEach(function(ti) {
    cfgs[ti].display = JSON.parse(JSON.stringify(source.display));
    cfgs[ti].filter_config = JSON.parse(JSON.stringify(source.filter_config));
    cfgs[ti].filterable = source.filterable;
  });
  var columns = cfgs.map(function(c) { return c.name; });
  renderFieldConfigList(containerId, columns, cfgs);
}

// ============================================================
// SQL 校验 & 字段填充
// ============================================================

function validateSQL() {
  var sql = document.getElementById('sql-input').value.trim();
  var result = document.getElementById('validate-result');
  var dsId = document.querySelector('#add-report-form-el select[name="data_source_id"]');
  var dsVal = dsId ? dsId.value : '';

  if (!sql) {
    result.className = 'validate-result error';
    result.textContent = '❌ SQL 不能为空';
    return;
  }
  result.className = 'validate-result';
  result.textContent = '⏳ 校验中...';
  result.style.display = 'inline-block';

  var formData = new FormData();
  formData.append('sql_statement', sql);
  formData.append('data_source_id', dsVal);

  fetch('/app/reports/validate-sql', { method: 'POST', body: formData })
    .then(function(res) { return res.json(); })
    .then(function(data) {
      if (data.valid) {
        result.className = 'validate-result success';
        result.textContent = '✅ ' + data.message;
        renderFieldConfigList('field-config-list', data.columns, []);
        var toolbar = document.getElementById('add-field-toolbar');
        if (toolbar) toolbar.style.display = 'flex';
      } else {
        result.className = 'validate-result error';
        result.textContent = '❌ ' + data.message;
      }
    })
    .catch(function(err) {
      result.className = 'validate-result error';
      result.textContent = '❌ 请求失败: ' + err.message;
    });
}

function validateEditSQL() {
  var sql = document.getElementById('edit-sql-input');
  if (!sql) return Promise.resolve();
  sql = sql.value.trim();
  var result = document.getElementById('edit-validate-result');
  var dsId = document.querySelector('#edit-report-form select[name="data_source_id"]');
  var dsVal = dsId ? dsId.value : '';

  if (!sql) { result.className = 'validate-result error'; result.textContent = '❌ SQL 不能为空'; return Promise.resolve(); }
  result.className = 'validate-result';
  result.textContent = '⏳ 校验中...';
  result.style.display = 'inline-block';

  var formData = new FormData();
  formData.append('sql_statement', sql);
  formData.append('data_source_id', dsVal);

  return fetch('/app/reports/validate-sql', { method: 'POST', body: formData })
    .then(function(res) { return res.json(); })
    .then(function(data) {
      if (data.valid) {
        result.className = 'validate-result success';
        result.textContent = '✅ ' + data.message;
        // 读取已保存的配置作为 existingConfigs
        var existingJson = document.getElementById('edit-field-configs-json');
        var existing = [];
        if (existingJson && existingJson.value) {
          try { existing = JSON.parse(existingJson.value); } catch(e) {}
        }
        renderFieldConfigList('edit-field-config-list', data.columns, existing);
      } else {
        result.className = 'validate-result error';
        result.textContent = '❌ ' + data.message;
      }
    })
    .catch(function(err) {
      result.className = 'validate-result error';
      result.textContent = '❌ 请求失败: ' + err.message;
    });
}

function getQuerySyncControls(form) {
  return Array.prototype.slice.call(form.querySelectorAll('select, input:not([type="hidden"]), textarea'));
}

function getQuerySyncValue(control) {
  if (control.type === 'checkbox' || control.type === 'radio') {
    return control.checked ? control.value : '';
  }
  return control.value || '';
}

function updateQuerySyncState(form) {
  var button = form.querySelector('[data-query-sync-button]');
  if (!button) return;
  var controls = getQuerySyncControls(form);
  var hasChanged = controls.some(function(control) {
    return getQuerySyncValue(control) !== (control.dataset.queryInitialValue || '');
  });
  form.classList.toggle('query-sync-dirty', hasChanged);
  button.classList.toggle('query-sync-ready', hasChanged);
  button.disabled = !hasChanged;
  button.textContent = hasChanged ? '🔍 查询更新' : '🔍 查询';
  button.setAttribute('aria-disabled', String(!hasChanged));
}

function initQuerySyncForms() {
  document.querySelectorAll('[data-query-sync-form]').forEach(function(form) {
    var controls = getQuerySyncControls(form);
    controls.forEach(function(control) {
      control.dataset.queryInitialValue = getQuerySyncValue(control);
      control.addEventListener('input', function() { updateQuerySyncState(form); });
      control.addEventListener('change', function() { updateQuerySyncState(form); });
    });
    updateQuerySyncState(form);
  });
}

function normalizeHexColor(color) {
  var value = String(color || '').trim();
  var match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  var hex = match[1];
  if (hex.length === 3) {
    hex = hex.split('').map(function(ch) { return ch + ch; }).join('');
  }
  return hex;
}

function readableTextColorForBg(color) {
  var hex = normalizeHexColor(color);
  if (!hex) return '';
  var r = parseInt(hex.slice(0, 2), 16);
  var g = parseInt(hex.slice(2, 4), 16);
  var b = parseInt(hex.slice(4, 6), 16);
  var luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#1f2937' : '#fff';
}

function applyBadgeTextContrast(root) {
  var scope = root && root.querySelectorAll ? root : document;
  scope.querySelectorAll('.cell-badge[data-bg-color]').forEach(function(badge) {
    var color = readableTextColorForBg(badge.getAttribute('data-bg-color'));
    if (color) badge.style.color = color;
  });
}

document.addEventListener('DOMContentLoaded', function() {
  initQuerySyncForms();
  applyBadgeTextContrast(document);
});

document.addEventListener('htmx:afterSwap', function(evt) {
  applyBadgeTextContrast(evt.target);
});

// ============================================================
// 编辑报表弹窗
// ============================================================

function openEditReport(reportId) {
  openModal('modal-edit-report');
  document.getElementById('modal-edit-report-body').innerHTML = '<p>⏳ 加载中...</p>';
  fetch('/app/reports/' + reportId + '/edit-form')
    .then(function(res) { return res.text(); })
    .then(function(html) {
      document.getElementById('modal-edit-report-body').innerHTML = html;
      initEditFieldConfigs(reportId);
    });
}

// ============================================================
// 快捷日期 & 刷新报表
// ============================================================

var datePickerState = {};
var filterDatePickerState = {};

function formatDateInput(date) {
  var tzDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return tzDate.toISOString().split('T')[0];
}

function parseDateInput(value) {
  if (!value) return null;
  var parts = value.split('-').map(function(part) { return parseInt(part, 10); });
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function setDateInputs(reportId, startDate, endDate, refresh) {
  var si = document.getElementById('start-date-' + reportId);
  var ei = document.getElementById('end-date-' + reportId);
  var label = document.getElementById('date-range-label-' + reportId);
  if (si) si.value = startDate || '';
  if (ei) ei.value = endDate || '';
  if (label) label.innerHTML = getDateRangeLabel(startDate, endDate);
  if (refresh) refreshReport(reportId);
}

function getDateRangeLabel(startDate, endDate) {
  if (!startDate && !endDate) return '请选择日期';
  if (startDate && startDate === endDate) return startDate;
  if (startDate && endDate) return startDate + ' <b>至</b> ' + endDate;
  return startDate || endDate || '请选择日期';
}

function getDatePickerState(reportId) {
  if (!datePickerState[reportId]) {
    var startInput = document.getElementById('start-date-' + reportId);
    var endInput = document.getElementById('end-date-' + reportId);
    var baseDate = parseDateInput(startInput && startInput.value) || new Date();
    datePickerState[reportId] = {
      viewYear: baseDate.getFullYear(),
      viewMonth: baseDate.getMonth(),
      draftStart: startInput ? startInput.value : '',
      draftEnd: endInput ? endInput.value : ''
    };
  }
  return datePickerState[reportId];
}

function toggleDateRangePanel(reportId) {
  var panel = document.getElementById('date-range-panel-' + reportId);
  if (!panel) return;
  document.querySelectorAll('.date-range-panel.open').forEach(function(el) {
    if (el !== panel) el.classList.remove('open');
  });
  panel.classList.toggle('open');
  if (panel.classList.contains('open')) {
    syncDatePickerDraft(reportId);
    renderDatePicker(reportId);
  }
}

function syncDatePickerDraft(reportId) {
  var state = getDatePickerState(reportId);
  var startInput = document.getElementById('start-date-' + reportId);
  var endInput = document.getElementById('end-date-' + reportId);
  state.draftStart = startInput ? startInput.value : '';
  state.draftEnd = endInput ? endInput.value : '';
  var baseDate = parseDateInput(state.draftStart) || new Date();
  state.viewYear = baseDate.getFullYear();
  state.viewMonth = baseDate.getMonth();
}

function closeDateRangePanel(reportId) {
  var panel = document.getElementById('date-range-panel-' + reportId);
  if (panel) panel.classList.remove('open');
}

function clearDateRange(reportId) {
  var state = getDatePickerState(reportId);
  state.draftStart = '';
  state.draftEnd = '';
  setDateInputs(reportId, '', '', true);
  renderDatePicker(reportId);
  closeDateRangePanel(reportId);
}

function resetDateRange(reportId) {
  var today = formatDateInput(new Date());
  var state = getDatePickerState(reportId);
  state.draftStart = today;
  state.draftEnd = today;
  setDateInputs(reportId, today, today, true);
  closeDateRangePanel(reportId);
}

function changeDatePickerMonth(reportId, offset) {
  var state = getDatePickerState(reportId);
  var next = new Date(state.viewYear, state.viewMonth + offset, 1);
  state.viewYear = next.getFullYear();
  state.viewMonth = next.getMonth();
  renderDatePicker(reportId);
}

function selectDatePickerDay(reportId, dateValue) {
  var state = getDatePickerState(reportId);
  if (!state.draftStart || (state.draftStart && state.draftEnd && state.draftStart !== state.draftEnd)) {
    state.draftStart = dateValue;
    state.draftEnd = dateValue;
  } else if (state.draftStart === dateValue) {
    state.draftEnd = dateValue;
  } else {
    if (dateValue < state.draftStart) {
      state.draftEnd = state.draftStart;
      state.draftStart = dateValue;
    } else {
      state.draftEnd = dateValue;
    }
  }
  renderDatePicker(reportId);
}

function confirmDateRange(reportId) {
  var state = getDatePickerState(reportId);
  setDateInputs(reportId, state.draftStart, state.draftEnd || state.draftStart, true);
  closeDateRangePanel(reportId);
}

function renderDatePicker(reportId) {
  var state = getDatePickerState(reportId);
  var title = document.getElementById('date-picker-title-' + reportId);
  var grid = document.getElementById('date-picker-grid-' + reportId);
  var status = document.getElementById('date-picker-status-' + reportId);
  if (!grid) return;
  if (title) title.textContent = state.viewYear + ' 年 ' + (state.viewMonth + 1) + ' 月';
  grid.innerHTML = '';
  var firstDay = new Date(state.viewYear, state.viewMonth, 1);
  var startDate = new Date(state.viewYear, state.viewMonth, 1 - firstDay.getDay());
  for (var i = 0; i < 42; i++) {
    var day = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    var value = formatDateInput(day);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'date-picker-day';
    button.textContent = day.getDate();
    if (day.getMonth() !== state.viewMonth) button.classList.add('muted');
    if (state.draftStart && state.draftStart === state.draftEnd && value === state.draftStart) button.classList.add('selected-single');
    if (state.draftStart && state.draftEnd && state.draftStart !== state.draftEnd) {
      if (value === state.draftStart) button.classList.add('range-start');
      if (value === state.draftEnd) button.classList.add('range-end');
      if (value > state.draftStart && value < state.draftEnd) button.classList.add('in-range');
    }
    button.onclick = function(selectedValue) {
      return function(evt) {
        if (evt) evt.stopPropagation();
        selectDatePickerDay(reportId, selectedValue);
      };
    }(value);
    grid.appendChild(button);
  }
  if (status) {
    if (!state.draftStart) status.textContent = '请选择日期，确认后生效';
    else if (state.draftStart === state.draftEnd) status.textContent = '已选择单日：' + state.draftStart + '，可继续点击结束日期形成范围';
    else status.textContent = '已选择范围：' + state.draftStart + ' 至 ' + state.draftEnd;
  }
}

function setQuickDate(btn, reportId, mode) {
  resetDateRange(reportId);
}

function filterDateKey(reportId, fieldName) {
  return reportId + '::' + fieldName;
}

function getFilterDateState(reportId, fieldName, mode) {
  var key = filterDateKey(reportId, fieldName);
  if (!filterDatePickerState[key]) {
    var valueInput = document.getElementById('filter-date-value-' + reportId + '-' + fieldName);
    var startInput = document.getElementById('filter-date-start-' + reportId + '-' + fieldName);
    var endInput = document.getElementById('filter-date-end-' + reportId + '-' + fieldName);
    var baseValue = (startInput && startInput.value) || (valueInput && valueInput.value) || formatDateInput(new Date());
    var baseDate = parseDateInput(baseValue) || new Date();
    filterDatePickerState[key] = {
      mode: mode || 'single',
      viewYear: baseDate.getFullYear(),
      viewMonth: baseDate.getMonth(),
      draftStart: (startInput && startInput.value) || (valueInput && valueInput.value) || '',
      draftEnd: (endInput && endInput.value) || (valueInput && valueInput.value) || ''
    };
  }
  filterDatePickerState[key].mode = mode || filterDatePickerState[key].mode || 'single';
  return filterDatePickerState[key];
}

function toggleFilterDatePanel(reportId, fieldName, mode) {
  var panel = document.getElementById('filter-date-panel-' + reportId + '-' + fieldName);
  if (!panel) return;
  document.querySelectorAll('.date-range-panel.open').forEach(function(el) {
    if (el !== panel) el.classList.remove('open');
  });
  panel.classList.toggle('open');
  if (panel.classList.contains('open')) {
    renderFilterDatePicker(reportId, fieldName, mode);
  }
}

function changeFilterDateMonth(reportId, fieldName, offset) {
  var state = getFilterDateState(reportId, fieldName);
  var next = new Date(state.viewYear, state.viewMonth + offset, 1);
  state.viewYear = next.getFullYear();
  state.viewMonth = next.getMonth();
  renderFilterDatePicker(reportId, fieldName, state.mode);
}

function selectFilterDateDay(reportId, fieldName, dateValue) {
  var state = getFilterDateState(reportId, fieldName);
  if (state.mode === 'single') {
    state.draftStart = dateValue;
    state.draftEnd = dateValue;
  } else if (!state.draftStart || (state.draftStart && state.draftEnd && state.draftStart !== state.draftEnd)) {
    state.draftStart = dateValue;
    state.draftEnd = dateValue;
  } else if (dateValue < state.draftStart) {
    state.draftEnd = state.draftStart;
    state.draftStart = dateValue;
  } else {
    state.draftEnd = dateValue;
  }
  renderFilterDatePicker(reportId, fieldName, state.mode);
}

function confirmFilterDate(reportId, fieldName) {
  var state = getFilterDateState(reportId, fieldName);
  var valueInput = document.getElementById('filter-date-value-' + reportId + '-' + fieldName);
  var startInput = document.getElementById('filter-date-start-' + reportId + '-' + fieldName);
  var endInput = document.getElementById('filter-date-end-' + reportId + '-' + fieldName);
  var label = document.getElementById('filter-date-label-' + reportId + '-' + fieldName);
  var startDate = state.draftStart || '';
  var endDate = state.draftEnd || state.draftStart || '';
  if (state.mode === 'single') {
    if (valueInput) valueInput.value = startDate;
    if (startInput) startInput.value = '';
    if (endInput) endInput.value = '';
    if (label) label.textContent = startDate || '请选择日期';
  } else {
    if (valueInput) valueInput.value = '';
    if (startInput) startInput.value = startDate;
    if (endInput) endInput.value = endDate;
    if (label) label.innerHTML = startDate && endDate ? startDate + ' <b>至</b> ' + endDate : '请选择日期范围';
  }
  var panel = document.getElementById('filter-date-panel-' + reportId + '-' + fieldName);
  if (panel) panel.classList.remove('open');
  refreshReport(reportId);
}

function clearFilterDate(reportId, fieldName) {
  var state = getFilterDateState(reportId, fieldName);
  state.draftStart = '';
  state.draftEnd = '';
  var valueInput = document.getElementById('filter-date-value-' + reportId + '-' + fieldName);
  var startInput = document.getElementById('filter-date-start-' + reportId + '-' + fieldName);
  var endInput = document.getElementById('filter-date-end-' + reportId + '-' + fieldName);
  var label = document.getElementById('filter-date-label-' + reportId + '-' + fieldName);
  if (valueInput) valueInput.value = '';
  if (startInput) startInput.value = '';
  if (endInput) endInput.value = '';
  if (label) label.textContent = '请选择日期';
  renderFilterDatePicker(reportId, fieldName, state.mode);
  var panel = document.getElementById('filter-date-panel-' + reportId + '-' + fieldName);
  if (panel) panel.classList.remove('open');
  refreshReport(reportId);
}

function renderFilterDatePicker(reportId, fieldName, mode) {
  var state = getFilterDateState(reportId, fieldName, mode);
  var title = document.getElementById('filter-date-title-' + reportId + '-' + fieldName);
  var grid = document.getElementById('filter-date-grid-' + reportId + '-' + fieldName);
  var status = document.getElementById('filter-date-status-' + reportId + '-' + fieldName);
  if (!grid) return;
  if (title) title.textContent = state.viewYear + ' 年 ' + (state.viewMonth + 1) + ' 月';
  grid.innerHTML = '';
  var firstDay = new Date(state.viewYear, state.viewMonth, 1);
  var startDate = new Date(state.viewYear, state.viewMonth, 1 - firstDay.getDay());
  for (var i = 0; i < 42; i++) {
    var day = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    var value = formatDateInput(day);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'date-picker-day';
    button.textContent = day.getDate();
    if (day.getMonth() !== state.viewMonth) button.classList.add('muted');
    if (state.draftStart && state.draftStart === state.draftEnd && value === state.draftStart) button.classList.add('selected-single');
    if (state.draftStart && state.draftEnd && state.draftStart !== state.draftEnd) {
      if (value === state.draftStart) button.classList.add('range-start');
      if (value === state.draftEnd) button.classList.add('range-end');
      if (value > state.draftStart && value < state.draftEnd) button.classList.add('in-range');
    }
    button.onclick = function(selectedValue) {
      return function(evt) {
        if (evt) evt.stopPropagation();
        selectFilterDateDay(reportId, fieldName, selectedValue);
      };
    }(value);
    grid.appendChild(button);
  }
  if (status) {
    if (!state.draftStart) status.textContent = state.mode === 'single' ? '请选择一个日期' : '请选择起始日期';
    else if (state.mode === 'single') status.textContent = '已选择单日：' + state.draftStart;
    else if (state.draftStart === state.draftEnd) status.textContent = '已选择起始日期：' + state.draftStart + '，请继续选择结束日期';
    else status.textContent = '已选择范围：' + state.draftStart + ' 至 ' + state.draftEnd;
  }
}

document.addEventListener('click', function(evt) {
  if (evt.target.closest('.date-range-item') || evt.target.closest('.filter-date-picker')) return;
  if (evt.target.closest('.multi-filter')) return;
  document.querySelectorAll('.date-range-panel.open').forEach(function(panel) {
    panel.classList.remove('open');
  });
  closeAllMultiFilters();
});

function queryParamExists(url, name) {
  var query = url.split('?')[1] || '';
  return query.split('&').some(function(pair) {
    return decodeURIComponent((pair.split('=')[0] || '')) === name;
  });
}

function appendFilterParam(params, name, value) {
  if (value) params.push(encodeURIComponent(name) + '=' + encodeURIComponent(value));
}

function collectFilterParamsFromToolbar(toolbar) {
  var params = [];
  if (!toolbar) return params;
  toolbar.querySelectorAll('input[name^="filter_"], select[name^="filter_"]').forEach(function(el) {
    if (el.disabled) return;
    if (el.type === 'checkbox' && !el.checked) return;
    if (el.tagName === 'SELECT' && el.multiple) {
      Array.prototype.forEach.call(el.selectedOptions, function(option) {
        appendFilterParam(params, el.name, option.value);
      });
    } else {
      appendFilterParam(params, el.name, el.value);
    }
  });
  return params;
}

function refreshReport(reportId) {
  var dataDiv = document.getElementById('report-data-' + reportId);
  if (!dataDiv) return;
  var si = document.getElementById('start-date-' + reportId);
  var ei = document.getElementById('end-date-' + reportId);
  var url = '/app/reports/' + reportId + '/data?page=1';
  if (si && si.value) url += '&start_date=' + si.value;
  if (ei && ei.value) url += '&end_date=' + ei.value;

  var toolbar = document.getElementById('report-toolbar-' + reportId);
  collectFilterParamsFromToolbar(toolbar).forEach(function(pair) {
    url += '&' + pair;
  });

  htmx.ajax('GET', url, { target: '#report-data-' + reportId, swap: 'innerHTML' });
}

function collectReportQueryParams(reportId) {
  var params = [];
  var si = document.getElementById('start-date-' + reportId);
  var ei = document.getElementById('end-date-' + reportId);
  if (si && si.value) params.push('start_date=' + encodeURIComponent(si.value));
  if (ei && ei.value) params.push('end_date=' + encodeURIComponent(ei.value));

  var toolbar = document.getElementById('report-toolbar-' + reportId);
  params = params.concat(collectFilterParamsFromToolbar(toolbar));
  return params;
}

function exportReport(reportId) {
  var url = '/app/reports/' + reportId + '/export';
  var params = collectReportQueryParams(reportId);
  if (params.length) url += '?' + params.join('&');
  window.location.href = url;
}

document.addEventListener('htmx:configRequest', function(evt) {
  var target = evt.detail && evt.detail.target;
  if (!target || !target.id || target.id.indexOf('report-data-') !== 0) return;
  var reportId = target.id.replace('report-data-', '');
  var params = collectReportQueryParams(reportId);
  params.forEach(function(pair) {
    var idx = pair.indexOf('=');
    if (idx > 0) {
      var name = decodeURIComponent(pair.substring(0, idx));
      if (evt.detail.path && queryParamExists(evt.detail.path, name)) return;
      var value = decodeURIComponent(pair.substring(idx + 1));
      if (evt.detail.parameters[name]) {
        if (!Array.isArray(evt.detail.parameters[name])) evt.detail.parameters[name] = [evt.detail.parameters[name]];
        evt.detail.parameters[name].push(value);
      } else {
        evt.detail.parameters[name] = value;
      }
    }
  });
});

// ===== 动态加载过滤选项 =====
function loadFilterOptions(reportId, fieldName, mode) {
  var wrap = getFilterWrap(reportId, fieldName);
  if (!wrap) return;
  var isMulti = mode === 'multi';
  var selectedValues = getSelectedFilterValues(wrap, fieldName);

  // 显示加载状态
  if (isMulti) {
    wrap.innerHTML = '<button type="button" class="multi-filter-trigger loading" disabled>加载中...</button>';
  } else {
    wrap.innerHTML = '<select style="max-width:180px" disabled><option>⏳ 加载中...</option></select>';
  }

  fetch('/app/reports/' + reportId + '/filter-options?field_name=' + encodeURIComponent(fieldName))
    .then(function(res) { return res.json(); })
    .then(function(data) {
      if (data.error) {
        if (isMulti) {
          wrap.innerHTML = '<button type="button" class="multi-filter-trigger error" onclick="loadFilterOptions(' + reportId + ', \'' + escJs(fieldName) + '\', \'multi\')">加载失败，点击重试</button><span style="font-size:11px;color:#E53935"> ⚠️ ' + escHtml(data.error) + '</span>';
          return;
        }
        wrap.innerHTML = '<input type="text" name="filter_' + fieldName + '" placeholder="加载失败，手动输入..." style="width:130px" onchange="refreshReport(' + reportId + ')"><span style="font-size:11px;color:#E53935"> ⚠️ ' + escHtml(data.error) + '</span>';
        return;
      }
      var options = data.options || [];
      if (isMulti) {
        renderMultiFilter(reportId, fieldName, options, selectedValues);
        return;
      }
      var html = '<select name="filter_' + fieldName + '" ' + (isMulti ? 'multiple size="4" ' : '') + 'onchange="refreshReport(' + reportId + ')" style="max-width:180px">';
      if (!isMulti) html += '<option value="">全部 (' + options.length + '项)</option>';
      options.forEach(function(opt) {
        var selected = selectedValues.indexOf(String(opt)) >= 0 ? ' selected' : '';
        html += '<option value="' + escHtml(opt) + '"' + selected + '>' + escHtml(opt) + '</option>';
      });
      html += '</select>';
      if (!isMulti) {
        html += '<button type="button" class="btn-xs" style="font-size:11px;margin-left:4px" onclick="revertToTextFilter(' + reportId + ', \'' + escJs(fieldName) + '\', \'' + mode + '\')" title="切换回手动输入">✏️</button>';
      }
      wrap.innerHTML = html;
    })
    .catch(function(err) {
      if (isMulti) {
        wrap.innerHTML = '<button type="button" class="multi-filter-trigger error" onclick="loadFilterOptions(' + reportId + ', \'' + escJs(fieldName) + '\', \'multi\')">加载失败，点击重试</button><span style="font-size:11px;color:#E53935"> ⚠️</span>';
        return;
      }
      wrap.innerHTML = '<input type="text" name="filter_' + fieldName + '" placeholder="加载失败..." style="width:130px" onchange="refreshReport(' + reportId + ')"><span style="font-size:11px;color:#E53935"> ⚠️</span>';
    });
}

function getSelectedFilterValues(wrap, fieldName) {
  var values = [];
  var filterName = 'filter_' + fieldName;
  var current = null;
  wrap.querySelectorAll('input, select').forEach(function(el) {
    if (!current && el.name === filterName) current = el;
  });
  if (current && current.tagName === 'SELECT' && current.multiple) {
    Array.prototype.forEach.call(current.selectedOptions, function(option) {
      if (option.value) values.push(option.value);
    });
  } else if (current && current.type === 'checkbox') {
    wrap.querySelectorAll('input[type="checkbox"]').forEach(function(input) {
      if (input.name === filterName && input.checked && input.value) values.push(input.value);
    });
  } else if (current && current.value) {
    values = current.value.split(',').map(function(v) { return v.trim(); }).filter(Boolean);
  }
  if (!values.length && wrap.dataset && wrap.dataset.defaultValues) {
    values = wrap.dataset.defaultValues.split(',').map(function(v) { return v.trim(); }).filter(Boolean);
  }
  return values;
}

function renderMultiFilter(reportId, fieldName, options, selectedValues) {
  var wrap = getFilterWrap(reportId, fieldName);
  if (!wrap) return;
  options = (options || []).map(function(opt) { return String(opt); });
  selectedValues = selectedValues || getSelectedFilterValues(wrap, fieldName);
  var selectedMap = {};
  selectedValues.forEach(function(v) { selectedMap[String(v)] = true; });
  var safeKey = reportId + '-' + sanitizeDomId(fieldName);
  var html = '<div class="multi-filter" data-report-id="' + reportId + '" data-field-name="' + escHtml(fieldName) + '">';
  html += '<button type="button" class="multi-filter-trigger" onclick="toggleMultiFilter(this)">';
  html += '<span class="multi-filter-label">全部</span><span class="multi-filter-count">0</span><span class="multi-filter-arrow">▾</span>';
  html += '</button>';
  html += '<div class="multi-filter-panel">';
  html += '<div class="multi-filter-search"><input type="text" placeholder="搜索选项" oninput="filterMultiOptions(this)"></div>';
  html += '<div class="multi-filter-actions">';
  html += '<button type="button" onclick="setMultiFilterChecked(this, true)">全选</button>';
  html += '<button type="button" onclick="setMultiFilterChecked(this, false)">清空</button>';
  html += '</div>';
  html += '<div class="multi-filter-options">';
  if (!options.length) {
    html += '<div class="multi-filter-empty">暂无可选值</div>';
  }
  options.forEach(function(opt, idx) {
    var id = 'mf-' + safeKey + '-' + idx;
    var checked = selectedMap[opt] ? ' checked' : '';
    html += '<label class="multi-filter-option" for="' + id + '">';
    html += '<input id="' + id + '" type="checkbox" name="filter_' + escHtml(fieldName) + '" value="' + escHtml(opt) + '"' + checked + ' onchange="onMultiFilterChange(this)">';
    html += '<span>' + escHtml(opt) + '</span>';
    html += '</label>';
  });
  html += '</div></div></div>';
  wrap.innerHTML = html;
  updateMultiFilterSummary(wrap.querySelector('.multi-filter'));
}

function toggleMultiFilter(trigger) {
  var root = trigger.closest('.multi-filter');
  if (!root) return;
  var shouldOpen = !root.classList.contains('open');
  closeAllMultiFilters(root);
  root.classList.toggle('open', shouldOpen);
  if (shouldOpen) {
    var search = root.querySelector('.multi-filter-search input');
    if (search) setTimeout(function() { search.focus(); }, 0);
  }
}

function closeAllMultiFilters(exceptRoot) {
  document.querySelectorAll('.multi-filter.open').forEach(function(root) {
    if (root !== exceptRoot) root.classList.remove('open');
  });
}

function onMultiFilterChange(input) {
  var root = input.closest('.multi-filter');
  updateMultiFilterSummary(root);
  var reportId = root ? root.getAttribute('data-report-id') : '';
  if (reportId) refreshReport(reportId);
}

function setMultiFilterChecked(button, checked) {
  var root = button.closest('.multi-filter');
  if (!root) return;
  root.querySelectorAll('.multi-filter-option:not(.hidden) input[type="checkbox"]').forEach(function(input) {
    input.checked = checked;
  });
  updateMultiFilterSummary(root);
  var reportId = root.getAttribute('data-report-id');
  if (reportId) refreshReport(reportId);
}

function filterMultiOptions(input) {
  var root = input.closest('.multi-filter');
  if (!root) return;
  var query = input.value.trim().toLowerCase();
  var visible = 0;
  root.querySelectorAll('.multi-filter-option').forEach(function(option) {
    var matched = !query || option.textContent.toLowerCase().indexOf(query) >= 0;
    option.classList.toggle('hidden', !matched);
    if (matched) visible += 1;
  });
  var empty = root.querySelector('.multi-filter-empty');
  if (empty) empty.style.display = visible ? 'none' : '';
}

function updateMultiFilterSummary(root) {
  if (!root) return;
  var checked = root.querySelectorAll('input[type="checkbox"]:checked');
  var label = root.querySelector('.multi-filter-label');
  var count = root.querySelector('.multi-filter-count');
  if (label) {
    if (checked.length === 0) label.textContent = '全部';
    else if (checked.length === 1) label.textContent = checked[0].value;
    else label.textContent = '已选 ' + checked.length + ' 项';
  }
  if (count) {
    count.textContent = checked.length;
    count.style.display = checked.length ? 'inline-flex' : 'none';
  }
}

function sanitizeDomId(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, function(ch) {
    return ch.charCodeAt(0).toString(16);
  });
}

function getFilterWrap(reportId, fieldName) {
  return document.getElementById('filter-wrap-' + reportId + '-' + sanitizeDomId(fieldName));
}

function revertToTextFilter(reportId, fieldName, mode) {
  var wrap = getFilterWrap(reportId, fieldName);
  if (!wrap) return;
  wrap.innerHTML = '<input type="text" name="filter_' + fieldName + '" placeholder="搜索..." style="width:130px" onchange="refreshReport(' + reportId + ')">' +
    '<button type="button" class="btn-xs" style="font-size:11px;margin-left:4px" onclick="loadFilterOptions(' + reportId + ', \'' + escJs(fieldName) + '\', \'' + (mode || 'single') + '\')" title="加载可选值">📋</button>';
}

// ============================================================
// 旧版兼容函数（编辑弹窗加载后初始化）
// ============================================================

function initEditFieldConfigs(reportId) {
  var jsonInput = document.getElementById('edit-field-configs-json');
  var chipsContainer = document.getElementById('edit-field-config-list');
  if (!chipsContainer) return;

  var existingConfigs = [];
  if (jsonInput && jsonInput.value) {
    try { existingConfigs = JSON.parse(jsonInput.value); } catch(e) {}
  }

  if (existingConfigs && existingConfigs.length > 0) {
    var columns = existingConfigs.map(function(c) { return c.name; });
    renderFieldConfigList('edit-field-config-list', columns, existingConfigs);
    existingConfigs.forEach(function(cfg, i) {
      if (cfg._expanded) {
        var row = document.getElementById('frow-edit-field-config-list-' + i);
        if (row) row.classList.add('expanded');
      }
    });
  }

  var sqlEl = document.getElementById('edit-sql-input');
  if (sqlEl && sqlEl.value.trim().toLowerCase().startsWith('select')) {
    setTimeout(function() {
      validateEditSQL().catch(function(err) {
        var container = document.getElementById('edit-field-config-list');
        if (container && container.querySelector('.field-chips-empty')) {
          container.innerHTML = '<div class="field-chips-empty" style="color:#FB8C00">⚠️ SQL 校验失败，无法刷新字段列表。已保存的配置不受影响。</div>';
        }
      });
    }, 300);
  } else {
    if (!existingConfigs || existingConfigs.length === 0) {
      chipsContainer.innerHTML = '<div class="field-chips-empty">请先输入 SQL 语句并校验</div>';
    }
  }
}

// ===== 数据源管理 =====
function updateDsPort(dbType) {
  var portInput = document.getElementById('ds-port');
  if (dbType === 'postgresql') portInput.value = 5432;
  else if (dbType === 'doris') portInput.value = 9030;
  else portInput.value = 3306;
}

function showDatasourceTestResult(result, data) {
  if (!result) return;
  if (data.ok) {
    result.innerHTML = '<span class="validate-result success" style="display:inline-block">✅ ' + escHtml(data.message) + '</span>';
  } else {
    result.innerHTML = '<span class="validate-result error" style="display:inline-block">❌ ' + escHtml(data.message) + '</span>';
  }
}

function testDatasource(mode, dsId) {
  mode = mode || 'add';
  var modalId = mode === 'edit' ? 'modal-edit-datasource' : 'modal-add-datasource';
  var result = document.getElementById(mode === 'edit' ? 'eds2-test-result' : 'ds-test-result');
  if (!result) return;
  result.textContent = '⏳ 测试中...';
  var formData = new FormData();
  var modal = document.getElementById(modalId);
  formData.append('name', modal.querySelector('input[name="name"]').value);
  formData.append('db_type', modal.querySelector('select[name="db_type"]').value);
  formData.append('host', modal.querySelector('input[name="host"]').value);
  formData.append('port', modal.querySelector('input[name="port"]').value);
  formData.append('database', modal.querySelector('input[name="database"]').value);
  formData.append('username', modal.querySelector('input[name="username"]').value);
  formData.append('password', modal.querySelector('input[name="password"]').value);
  if (dsId) formData.append('ds_id', dsId);

  fetch('/app/datasources/test-connection', { method: 'POST', body: formData })
    .then(function(res) { return res.json(); })
    .then(function(data) { showDatasourceTestResult(result, data); })
    .catch(function(err) {
      showDatasourceTestResult(result, { ok: false, message: '请求失败: ' + err.message });
    });
}

function testSavedDatasource(dsId) {
  var result = document.getElementById('ds-row-test-result-' + dsId);
  if (!result) return;
  result.textContent = '⏳ 测试中...';
  fetch('/app/datasources/' + dsId + '/test-connection', { method: 'POST' })
    .then(function(res) { return res.json(); })
    .then(function(data) { showDatasourceTestResult(result, data); })
    .catch(function(err) {
      showDatasourceTestResult(result, { ok: false, message: '请求失败: ' + err.message });
    });
}

function openEditDatasource(id, name, dbType, host, port, db, user, pass) {
  document.getElementById('eds2-name').value = name;
  document.getElementById('eds2-db-type').value = dbType;
  document.getElementById('eds2-host').value = host;
  document.getElementById('eds2-port').value = port;
  document.getElementById('eds2-db').value = db;
  document.getElementById('eds2-user').value = user;
  document.getElementById('eds2-pass').value = pass;
  document.getElementById('edit-datasource-form').action = '/app/datasources/' + id + '/edit';
  document.getElementById('eds2-test-btn').onclick = function() { testDatasource('edit', id); };
  document.getElementById('eds2-test-result').textContent = '';
  openModal('modal-edit-datasource');
}

window.updateDsPort = updateDsPort;
window.testDatasource = testDatasource;
window.testSavedDatasource = testSavedDatasource;
window.openEditDatasource = openEditDatasource;

// ===== 文件选择 =====
function showFileInfo(input, infoId) {
  var info = document.getElementById(infoId);
  if (!info || !input.files || !input.files[0]) return;
  var spans = info.querySelectorAll('span');
  if (spans.length >= 2) spans[1].textContent = input.files[0].name;
  info.style.display = 'flex';
}

// ===== 分页 =====
function goToPage(page) {
  var url = new URL(window.location.href);
  url.searchParams.set('page', page);
  window.location.href = url.toString();
}

// ===== HTML 转义 =====
function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escJs(str) {
  return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

// ============================================================
// 用户管理模块 (User Management Module)
// 参照 user-management.html 交互逻辑，适配服务端渲染架构
// ============================================================

(function() {
  'use strict';

  // ===== 常量 =====
  var UM_PAGE_SIZE = 8;
  var UM_AVATAR_COLORS = ['#2563EB','#7C3AED','#059669','#D97706','#DC2626','#0891B2','#DB2777','#4338CA','#4f6ef7','#7c3aed','#059669','#d97706'];

  // ===== 状态 =====
  var umCurrentPage = 1;
  var umSelectedIds = new Set();
  var umEditingId = null;
  var umPendingDeleteIds = [];
  var umCurrentPermUserId = null;
  var umExpandedNodes = new Set();
  var umTempDirIds = new Set();
  var umTempNavKeys = new Set();
  var umTempReportIds = new Set();
  var umTempReportPermissionEnabled = false;

  var umSearchDebounce = null;

  // ===== 工具函数 =====
  function umGetAvatarColor(name) {
    var hash = 0;
    for (var i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return UM_AVATAR_COLORS[Math.abs(hash) % UM_AVATAR_COLORS.length];
  }

  function umGetInitials(name) {
    if (!name) return '?';
    return name.length > 2 ? name.substring(0, 2) : name;
  }

  function umEscHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function umEscJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  }

  // ===== Tab 切换 =====
  window.umSwitchTab = function(tab) {
    document.querySelectorAll('.um-tab-btn').forEach(function(btn) {
      btn.classList.toggle('active', btn.dataset.umTab === tab);
    });
    document.querySelectorAll('.um-panel').forEach(function(panel) {
      panel.classList.toggle('active', panel.id === 'um-panel-' + tab);
    });
    if (tab === 'permissions') umRenderPermUserList();
  };

  // ===== 用户管理 - 筛选与渲染 =====
  function umGetFilteredUsers() {
    if (!window.UM_DATA) return [];
    var keyword = '';
    var searchInput = document.getElementById('umSearchInput');
    if (searchInput) keyword = searchInput.value.trim().toLowerCase();
    var roleFilter = '';
    var roleSelect = document.getElementById('umRoleFilter');
    if (roleSelect) roleFilter = roleSelect.value;

    return window.UM_DATA.users.filter(function(u) {
      var matchKeyword = !keyword || u.username.toLowerCase().indexOf(keyword) >= 0;
      var matchRole = !roleFilter || u.role === roleFilter;
      return matchKeyword && matchRole;
    });
  }

  window.umRenderTable = function() {
    var filtered = umGetFilteredUsers();
    var tbody = document.getElementById('umTableBody');
    var emptyState = document.getElementById('umEmptyState');
    var tableWrapper = document.querySelector('.um-table-wrapper');
    var pagination = document.getElementById('umPagination');
    if (!tbody) return;

    var totalCountEl = document.getElementById('umTotalCount');
    if (totalCountEl) totalCountEl.textContent = filtered.length;

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      if (tableWrapper) tableWrapper.style.display = 'none';
      if (emptyState) emptyState.style.display = 'block';
      if (pagination) pagination.style.display = 'none';
      return;
    }

    if (tableWrapper) tableWrapper.style.display = 'block';
    if (emptyState) emptyState.style.display = 'none';
    if (pagination) pagination.style.display = 'flex';

    var totalPages = Math.ceil(filtered.length / UM_PAGE_SIZE);
    if (umCurrentPage > totalPages) umCurrentPage = totalPages;
    if (umCurrentPage < 1) umCurrentPage = 1;

    var start = (umCurrentPage - 1) * UM_PAGE_SIZE;
    var pageData = filtered.slice(start, start + UM_PAGE_SIZE);

    tbody.innerHTML = pageData.map(function(u) {
      var color = umGetAvatarColor(u.username);
      var roleLabel = u.role === 'admin' ? '管理员' : '业务人员';
      var roleClass = u.role === 'admin' ? 'admin' : 'user';
      var selfBadge = u.is_self ? '<span class="um-self-badge">当前账号</span>' : '';
      var selectedClass = umSelectedIds.has(u.id) ? ' um-selected' : '';
      var checked = umSelectedIds.has(u.id) ? 'checked' : '';

      var actions = '';
      if (!u.is_self) {
        actions += '<button class="um-action-btn" title="编辑" onclick="umOpenEditModal(' + u.id + ')">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>';
        actions += '<button class="um-action-btn" title="重置密码" onclick="umOpenPasswordModal(' + u.id + ')">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 3.5a9 9 0 0 1 0 17"/><path d="M7.5 3.5a9 9 0 0 0 0 17"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/></svg></button>';
        actions += '<button class="um-action-btn danger" title="删除" onclick="umOpenDeleteModal([' + u.id + '])">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>';
      } else {
        actions += '<button class="um-action-btn" title="编辑" onclick="umOpenEditModal(' + u.id + ')">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>';
      }

      return '<tr class="' + selectedClass + '">' +
        '<td class="um-checkbox-cell"><input type="checkbox" class="um-custom-checkbox" ' + checked + ' onchange="umToggleSelectRow(' + u.id + ', this.checked)"></td>' +
        '<td><div class="um-user-cell">' +
          '<div class="um-user-avatar" style="background:' + color + '">' + umEscHtml(umGetInitials(u.username)) + '</div>' +
          '<div><div class="um-user-name">' + umEscHtml(u.username) + selfBadge + '</div>' +
          '<div class="um-user-id">ID: ' + u.id + '</div></div>' +
        '</div></td>' +
        '<td><span class="um-role-tag ' + roleClass + '">' + roleLabel + '</span></td>' +
        '<td style="color:var(--gray-500);">' + (u.created_at || '—') + '</td>' +
        '<td class="um-action-cell">' + actions + '</td>' +
      '</tr>';
    }).join('');

    // 更新全选框
    var selectAll = document.getElementById('umSelectAll');
    if (selectAll) {
      var pageIds = pageData.map(function(u) { return u.id; });
      var allSelected = pageIds.length > 0 && pageIds.every(function(id) { return umSelectedIds.has(id); });
      selectAll.checked = allSelected;
    }

    umRenderPagination(filtered.length, totalPages);
    umUpdateBatchBar();
  };

  function umRenderPagination(total, totalPages) {
    var start = (umCurrentPage - 1) * UM_PAGE_SIZE + 1;
    var end = Math.min(umCurrentPage * UM_PAGE_SIZE, total);
    var info = document.getElementById('umPaginationInfo');
    if (info) info.textContent = '显示第 ' + start + '-' + end + ' 条，共 ' + total + ' 条';

    var controls = document.getElementById('umPaginationControls');
    if (!controls) return;

    var html = '';
    html += '<button class="um-page-btn" ' + (umCurrentPage === 1 ? 'disabled' : '') + ' onclick="umGoToPage(' + (umCurrentPage - 1) + ')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>';

    var maxButtons = 5;
    var startPage = Math.max(1, umCurrentPage - Math.floor(maxButtons / 2));
    var endPage = Math.min(totalPages, startPage + maxButtons - 1);
    if (endPage - startPage < maxButtons - 1) startPage = Math.max(1, endPage - maxButtons + 1);

    if (startPage > 1) {
      html += '<button class="um-page-btn" onclick="umGoToPage(1)">1</button>';
      if (startPage > 2) html += '<span style="padding:0 4px;color:var(--gray-400);">...</span>';
    }
    for (var i = startPage; i <= endPage; i++) {
      html += '<button class="um-page-btn ' + (i === umCurrentPage ? 'active' : '') + '" onclick="umGoToPage(' + i + ')">' + i + '</button>';
    }
    if (endPage < totalPages) {
      if (endPage < totalPages - 1) html += '<span style="padding:0 4px;color:var(--gray-400);">...</span>';
      html += '<button class="um-page-btn" onclick="umGoToPage(' + totalPages + ')">' + totalPages + '</button>';
    }

    html += '<button class="um-page-btn" ' + (umCurrentPage === totalPages ? 'disabled' : '') + ' onclick="umGoToPage(' + (umCurrentPage + 1) + ')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>';

    controls.innerHTML = html;
  }

  window.umGoToPage = function(page) {
    umCurrentPage = page;
    umRenderTable();
  };

  // ===== 搜索与筛选 =====
  window.umHandleSearch = function() {
    clearTimeout(umSearchDebounce);
    umSearchDebounce = setTimeout(function() { umCurrentPage = 1; umRenderTable(); }, 250);
  };

  window.umHandleFilter = function() {
    umCurrentPage = 1;
    umRenderTable();
  };

  window.umResetFilters = function() {
    var si = document.getElementById('umSearchInput');
    var rf = document.getElementById('umRoleFilter');
    if (si) si.value = '';
    if (rf) rf.value = '';
    umCurrentPage = 1;
    umRenderTable();
    umShowToast('info', '已重置筛选条件');
  };

  // ===== 选择 =====
  window.umToggleSelectAll = function(checkbox) {
    var filtered = umGetFilteredUsers();
    var start = (umCurrentPage - 1) * UM_PAGE_SIZE;
    var pageData = filtered.slice(start, start + UM_PAGE_SIZE);
    if (checkbox.checked) {
      pageData.forEach(function(u) { umSelectedIds.add(u.id); });
    } else {
      pageData.forEach(function(u) { umSelectedIds.delete(u.id); });
    }
    umRenderTable();
  };

  window.umToggleSelectRow = function(id, checked) {
    if (checked) umSelectedIds.add(id);
    else umSelectedIds.delete(id);
    umRenderTable();
  };

  window.umClearSelection = function() {
    umSelectedIds.clear();
    umRenderTable();
  };

  function umUpdateBatchBar() {
    var bar = document.getElementById('umBatchBar');
    var count = document.getElementById('umBatchCount');
    if (!bar) return;
    if (count) count.textContent = umSelectedIds.size;
    bar.style.display = umSelectedIds.size > 0 ? 'flex' : 'none';
  }

  // ===== 新增/编辑用户 =====
  window.umOpenCreateModal = function() {
    umEditingId = null;
    document.getElementById('umModalTitle').textContent = '新增用户';
    document.getElementById('umFormUserId').value = '';
    document.getElementById('umFormUsername').value = '';
    document.getElementById('umFormPassword').value = '';
    document.getElementById('umFormRole').value = 'user';
    var pwField = document.getElementById('umPasswordField');
    if (pwField) pwField.style.display = '';
    var pwInput = document.getElementById('umFormPassword');
    if (pwInput) pwInput.required = true;
    umClearFormErrors();
    openModal('modal-um-user');
    setTimeout(function() { var el = document.getElementById('umFormUsername'); if (el) el.focus(); }, 100);
  };

  window.umOpenEditModal = function(id) {
    var user = window.UM_DATA.users.find(function(u) { return u.id === id; });
    if (!user) return;
    umEditingId = id;
    document.getElementById('umModalTitle').textContent = '编辑用户';
    document.getElementById('umFormUserId').value = id;
    document.getElementById('umFormUsername').value = user.username;
    document.getElementById('umFormPassword').value = '';
    document.getElementById('umFormRole').value = user.role;
    // 编辑时隐藏密码字段（密码通过单独的重置密码功能修改）
    var pwField = document.getElementById('umPasswordField');
    if (pwField) pwField.style.display = 'none';
    umClearFormErrors();
    openModal('modal-um-user');
    setTimeout(function() { var el = document.getElementById('umFormUsername'); if (el) el.focus(); }, 100);
  };

  function umClearFormErrors() {
    ['umErrorUsername', 'umErrorPassword', 'umErrorNewPassword'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) { el.style.display = 'none'; el.textContent = ''; }
    });
    ['umFormUsername', 'umFormPassword', 'umNewPassword'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove('um-input-error');
    });
  }

  function umShowFieldError(errorId, inputId, msg) {
    var errorEl = document.getElementById(errorId);
    var inputEl = document.getElementById(inputId);
    if (errorEl) { errorEl.textContent = msg; errorEl.style.display = 'flex'; }
    if (inputEl) inputEl.classList.add('um-input-error');
  }

  window.umSubmitUserForm = function() {
    umClearFormErrors();
    var valid = true;
    var username = document.getElementById('umFormUsername').value.trim();
    var role = document.getElementById('umFormRole').value;
    var isCreate = !umEditingId;

    // 验证用户名
    if (!username) {
      umShowFieldError('umErrorUsername', 'umFormUsername', '请输入用户名');
      valid = false;
    } else if (username.length < 2) {
      umShowFieldError('umErrorUsername', 'umFormUsername', '用户名至少 2 个字符');
      valid = false;
    } else {
      // 检查重复（客户端预检）
      var dup = window.UM_DATA.users.find(function(u) { return u.username === username && u.id !== umEditingId; });
      if (dup) {
        umShowFieldError('umErrorUsername', 'umFormUsername', '该用户名已存在');
        valid = false;
      }
    }

    // 创建时验证密码
    if (isCreate) {
      var password = document.getElementById('umFormPassword').value;
      if (!password) {
        umShowFieldError('umErrorPassword', 'umFormPassword', '请输入密码');
        valid = false;
      } else if (password.length < 6) {
        umShowFieldError('umErrorPassword', 'umFormPassword', '密码至少 6 位');
        valid = false;
      }
    }

    // 不能取消自己的管理员权限
    if (!isCreate && umEditingId === window.UM_DATA.currentUserId && role !== 'admin') {
      umShowToast('error', '操作受限', '不能取消当前登录账号的管理员权限');
      valid = false;
    }

    if (!valid) return;

    // 构建并提交表单
    var form = document.createElement('form');
    form.method = 'post';
    form.style.display = 'none';

    if (isCreate) {
      form.action = '/app/users/create';
      umAddHiddenField(form, 'username', username);
      umAddHiddenField(form, 'password', document.getElementById('umFormPassword').value);
      umAddHiddenField(form, 'role', role);
    } else {
      form.action = '/app/users/' + umEditingId + '/update';
      umAddHiddenField(form, 'username', username);
      umAddHiddenField(form, 'role', role);
    }

    document.body.appendChild(form);
    form.submit();
  };

  function umAddHiddenField(form, name, value) {
    var input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    input.setAttribute('data-um-generated', '1');
    form.appendChild(input);
  }

  // ===== 重置密码 =====
  window.umOpenPasswordModal = function(id) {
    var user = window.UM_DATA.users.find(function(u) { return u.id === id; });
    if (!user) return;
    document.getElementById('umPasswordUserId').value = id;
    document.getElementById('umPasswordUsername').textContent = user.username;
    document.getElementById('umNewPassword').value = '';
    umClearFormErrors();
    openModal('modal-um-password');
    setTimeout(function() { var el = document.getElementById('umNewPassword'); if (el) el.focus(); }, 100);
  };

  window.umSubmitPasswordForm = function() {
    umClearFormErrors();
    var userId = document.getElementById('umPasswordUserId').value;
    var password = document.getElementById('umNewPassword').value;

    if (!password) {
      umShowFieldError('umErrorNewPassword', 'umNewPassword', '请输入新密码');
      return;
    }
    if (password.length < 6) {
      umShowFieldError('umErrorNewPassword', 'umNewPassword', '密码至少 6 位');
      return;
    }

    var form = document.createElement('form');
    form.method = 'post';
    form.action = '/app/users/' + userId + '/password';
    form.style.display = 'none';
    umAddHiddenField(form, 'password', password);
    document.body.appendChild(form);
    form.submit();
  };

  // ===== 删除用户 =====
  window.umOpenDeleteModal = function(ids) {
    umPendingDeleteIds = ids;
    var list = document.getElementById('umDeleteUserList');
    var deleteUsers = window.UM_DATA.users.filter(function(u) { return ids.indexOf(u.id) >= 0; });

    list.innerHTML = deleteUsers.map(function(u) {
      var color = umGetAvatarColor(u.username);
      var roleLabel = u.role === 'admin' ? '管理员' : '业务人员';
      var roleClass = u.role === 'admin' ? 'admin' : 'user';
      return '<div class="um-delete-user-item">' +
        '<div class="um-user-avatar" style="width:30px;height:30px;font-size:11px;background:' + color + '">' + umEscHtml(umGetInitials(u.username)) + '</div>' +
        '<div style="flex:1;"><span style="font-weight:600;color:var(--gray-800);">' + umEscHtml(u.username) + '</span></div>' +
        '<span class="um-role-tag ' + roleClass + '">' + roleLabel + '</span>' +
      '</div>';
    }).join('');

    openModal('modal-um-delete');
  };

  window.umOpenBatchDeleteModal = function() {
    if (umSelectedIds.size === 0) return;
    // 过滤掉当前登录用户
    var ids = Array.from(umSelectedIds).filter(function(id) { return id !== window.UM_DATA.currentUserId; });
    if (ids.length === 0) {
      umShowToast('warning', '无法删除', '不能删除当前登录账号');
      return;
    }
    umOpenDeleteModal(ids);
  };

  window.umConfirmDelete = function() {
    if (umPendingDeleteIds.length === 0) return;
    // 逐个提交删除（后端只支持单个删除）
    // 使用第一个删除，后续通过重定向链处理
    // 为简洁起见，创建多个表单依次提交最后一个（通过JS链式提交）
    var ids = umPendingDeleteIds;
    if (ids.length === 1) {
      var form = document.createElement('form');
      form.method = 'post';
      form.action = '/app/users/' + ids[0] + '/delete';
      form.style.display = 'none';
      document.body.appendChild(form);
      form.submit();
    } else {
      // 批量删除：创建一个隐藏的iframe序列提交
      umBatchDeleteRecursive(ids, 0);
    }
  };

  function umBatchDeleteRecursive(ids, index) {
    if (index >= ids.length) {
      // 全部删除完成，刷新页面
      window.location.href = '/app/users?msg=已批量删除 ' + ids.length + ' 个用户';
      return;
    }
    var form = document.createElement('form');
    form.method = 'post';
    form.action = '/app/users/' + ids[index] + '/delete';
    form.style.display = 'none';
    // 最后一个表单才真正提交并跳转
    if (index === ids.length - 1) {
      document.body.appendChild(form);
      form.submit();
    } else {
      // 使用 fetch 提交中间的删除请求
      fetch(form.action, { method: 'POST', redirect: 'manual' }).then(function() {
        umBatchDeleteRecursive(ids, index + 1);
      }).catch(function() {
        umBatchDeleteRecursive(ids, index + 1);
      });
    }
  }

  // ===== 权限管理 =====
  window.umRenderPermUserList = function() {
    var container = document.getElementById('umPermUserList');
    if (!container || !window.UM_DATA) return;
    var keyword = '';
    var searchEl = document.getElementById('umPermUserSearch');
    if (searchEl) keyword = searchEl.value.trim().toLowerCase();

    var filtered = window.UM_DATA.users.filter(function(u) {
      return !keyword || u.username.toLowerCase().indexOf(keyword) >= 0;
    });

    if (filtered.length === 0) {
      container.innerHTML = '<div class="um-empty-state" style="padding:30px;"><div class="um-empty-desc">未找到用户</div></div>';
      return;
    }

    container.innerHTML = filtered.map(function(u) {
      var color = umGetAvatarColor(u.username);
      var roleLabel = u.role === 'admin' ? '管理员' : '业务人员';
      var permCount = u.dir_ids.length;
      var reportCount = u.report_permission_enabled ? (u.report_ids || []).length : 0;
      var isActive = umCurrentPermUserId === u.id;
      var checkIcon = isActive ? '<svg class="um-check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : '<span class="um-item-perm-count">' + permCount + '目录 / ' + reportCount + '报表</span>';

      return '<div class="um-user-list-item ' + (isActive ? 'active' : '') + '" onclick="umSelectPermUser(' + u.id + ')">' +
        '<div class="um-item-avatar" style="background:' + color + '">' + umEscHtml(umGetInitials(u.username)) + '</div>' +
        '<div class="um-item-info">' +
          '<div class="um-item-name">' + umEscHtml(u.username) + (u.is_self ? ' <span class="um-self-badge">我</span>' : '') + '</div>' +
          '<div class="um-item-role">' + roleLabel + '</div>' +
        '</div>' +
        checkIcon +
      '</div>';
    }).join('');
  };

  window.umSelectPermUser = function(id) {
    umCurrentPermUserId = id;
    var user = window.UM_DATA.users.find(function(u) { return u.id === id; });
    if (!user) return;

    document.getElementById('umPermSelectedName').textContent = user.username + ' 的目录导航访问';
    document.getElementById('umPermActions').style.display = 'flex';

    // 加载该用户的目录导航访问到临时集合
    umTempDirIds = new Set(user.dir_ids);
    umTempNavKeys = new Set(user.nav_keys || []);
    umTempReportIds = new Set(user.report_ids || []);
    umTempReportPermissionEnabled = !!user.report_permission_enabled;

    // 展开所有有权限的节点的父节点
    umExpandedNodes = new Set();
    var dirTree = umBuildDirTree();
    umAutoExpandForChecked(dirTree);

    umRenderPermUserList();
    umRenderPermTree();
  };

  function umFindPermissionDirByName(name) {
    return (window.UM_DATA.directories || []).find(function(dir) {
      var parts = String(dir.name || '').split(' / ');
      return parts[parts.length - 1] === name;
    });
  }

  function umGetPermissionReportItems() {
    var reports = (window.UM_DATA.reports || []).map(function(report) {
      return Object.assign({ type: 'report' }, report);
    });
    return reports;
  }

  function umIsReportItemChecked(report) {
    return report.type === 'nav' ? umTempNavKeys.has(report.nav_key) : umTempReportIds.has(report.id);
  }

  function umSetReportItemChecked(report, checked) {
    if (!report) return;
    if (report.type === 'nav') {
      if (checked) umTempNavKeys.add(report.nav_key);
      else umTempNavKeys.delete(report.nav_key);
      return;
    }
    if (checked) umTempReportIds.add(report.id);
    else umTempReportIds.delete(report.id);
  }

  // 构建目录树
  function umBuildDirTree() {
    var dirs = window.UM_DATA.directories;
    var reports = umGetPermissionReportItems();
    var map = {};
    var roots = [];

    dirs.forEach(function(d) {
      // 提取叶子名称（取全路径的最后一段）
      var parts = d.name.split(' / ');
      var leafName = parts[parts.length - 1];
      map[d.id] = { id: d.id, name: leafName, fullName: d.name, parent_id: d.parent_id, children: [], reports: [] };
    });

    dirs.forEach(function(d) {
      var node = map[d.id];
      if (d.parent_id && map[d.parent_id]) {
        map[d.parent_id].children.push(node);
      } else {
        roots.push(node);
      }
    });

    reports.forEach(function(report) {
      if (report.directory_id && map[report.directory_id]) {
        map[report.directory_id].reports.push(report);
      }
    });

    return roots;
  }

  function umAutoExpandForChecked(nodes) {
    nodes.forEach(function(n) {
      if (n.children && n.children.length > 0) {
        // 如果子节点中有被选中的，展开此节点
        var hasCheckedChild = umHasCheckedDescendant(n);
        if (hasCheckedChild) umExpandedNodes.add(n.id);
        umAutoExpandForChecked(n.children);
      }
    });
  }

  function umHasCheckedDescendant(node) {
    if (node.reports && node.reports.some(function(report) { return umIsReportItemChecked(report); })) return true;
    if (!node.children) return false;
    for (var i = 0; i < node.children.length; i++) {
      var child = node.children[i];
      if (umTempDirIds.has(child.id)) return true;
      if (umHasCheckedDescendant(child)) return true;
    }
    return false;
  }

  function umGetChildDirIds(node) {
    var ids = [];
    if (node.children) {
      node.children.forEach(function(c) {
        ids.push(c.id);
        ids = ids.concat(umGetChildDirIds(c));
      });
    }
    return ids;
  }

  function umGetAllDirIds(nodes) {
    var ids = [];
    nodes.forEach(function(n) {
      ids.push(n.id);
      if (n.children) ids = ids.concat(umGetAllDirIds(n.children));
    });
    return ids;
  }

  function umGetNodeReportIds(node) {
    var ids = (node.reports || []).map(function(report) { return report.id; });
    if (node.children) {
      node.children.forEach(function(child) {
        ids = ids.concat(umGetNodeReportIds(child));
      });
    }
    return ids;
  }

  function umGetVisibleReportIds() {
    var dirTree = umBuildDirTree();
    var ids = [];
    dirTree.forEach(function(node) {
      ids = ids.concat(umGetNodeReportIds(node));
    });
    return ids;
  }

  function umFindDirNode(nodeId) {
    var dirTree = umBuildDirTree();
    function find(nodes) {
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].id === nodeId) return nodes[i];
        if (nodes[i].children) { var found = find(nodes[i].children); if (found) return found; }
      }
      return null;
    }
    return find(dirTree);
  }

  function umEnsureDirAncestors(directoryId) {
    var dirMap = {};
    (window.UM_DATA.directories || []).forEach(function(dir) { dirMap[dir.id] = dir; });
    var currentId = directoryId;
    while (currentId && dirMap[currentId]) {
      umTempDirIds.add(currentId);
      currentId = dirMap[currentId].parent_id;
    }
  }

  function umFindReport(reportId) {
    return umGetPermissionReportItems().find(function(report) { return String(report.id) === String(reportId); });
  }

  function umRefreshParentDirChecks(startDirId) {
    var dirMap = {};
    (window.UM_DATA.directories || []).forEach(function(dir) { dirMap[dir.id] = dir; });
    var currentId = startDirId;
    while (currentId && dirMap[currentId]) {
      var node = umFindDirNode(currentId);
      if (!node) break;
      var childIds = umGetChildDirIds(node);
      var reportIds = umGetNodeReportIds(node);
      var allChildDirsChecked = childIds.every(function(id) { return umTempDirIds.has(id); });
      var allReportsChecked = reportIds.every(function(id) {
        var report = umFindReport(id);
        return report && umIsReportItemChecked(report);
      });
      var allChecked = (childIds.length + reportIds.length) > 0 && allChildDirsChecked && allReportsChecked;
      if (allChecked) umTempDirIds.add(currentId);
      else if (childIds.length || reportIds.length) umTempDirIds.delete(currentId);
      currentId = dirMap[currentId].parent_id;
    }
  }

  window.umRenderPermTree = function() {
    var container = document.getElementById('umPermTree');
    if (!container) return;

    if (!umCurrentPermUserId) {
      container.innerHTML = '<div class="um-empty-state">' +
        '<svg class="um-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' +
        '<div class="um-empty-title">未选择用户</div>' +
        '<div class="um-empty-desc">请从左侧列表选择一个用户来配置目录导航访问</div></div>';
      return;
    }

    var user = window.UM_DATA.users.find(function(u) { return u.id === umCurrentPermUserId; });
    if (!user) return;

    var dirTree = umBuildDirTree();
    var dirCount = window.UM_DATA.directories.length;
    var reportCount = (window.UM_DATA.reports || []).length;
    var html = '';

    // 管理员提示
    if (user.role === 'admin') {
      html += '<div class="um-perm-admin-tip">提示：管理员默认可访问全部目录导航，下方勾选项不会限制管理员访问。如需限制目录导航访问，请先将角色改为「业务人员」。</div>';
    }

    // 目录权限树
    html += '<div class="um-perm-section-title">目录导航与报表权限 <span class="um-perm-section-count">' + dirCount + ' 个目录 / ' + reportCount + ' 个报表</span></div>';
    html += '<label class="um-report-control"><input type="checkbox" class="um-tree-checkbox" ' + (umTempReportPermissionEnabled ? 'checked' : '') + ' onchange="umToggleReportPermissionMode(this.checked)"><span>启用报表级精细控制</span><em>未启用时，用户可访问已授权目录下全部报表</em></label>';
    if (dirTree.length > 0) {
      html += umRenderTreeNodes(dirTree);
    } else {
      html += '<div class="um-empty-state" style="padding:20px;"><div class="um-empty-desc">暂无目录</div></div>';
    }


    container.innerHTML = html;
    container.querySelectorAll('.um-tree-checkbox[data-indeterminate="true"]').forEach(function(checkbox) {
      checkbox.indeterminate = true;
    });
  };

  function umRenderTreeNodes(nodes) {
    return nodes.map(function(node) {
      var hasChildren = node.children && node.children.length > 0;
      var hasReports = node.reports && node.reports.length > 0;
      var canExpand = hasChildren || hasReports;
      var isExpanded = umExpandedNodes.has(node.id);
      var checked = umTempDirIds.has(node.id);

      // 计算 indeterminate 状态
      var indeterminate = false;
      var childIds = umGetChildDirIds(node);
      var reportIds = umGetNodeReportIds(node);
      var checkedChildCount = childIds.filter(function(id) { return umTempDirIds.has(id); }).length;
      var checkedReportCount = reportIds.filter(function(id) {
        var report = umFindReport(id);
        return report && umIsReportItemChecked(report);
      }).length;
      var totalChildren = childIds.length + reportIds.length;
      var totalChecked = checkedChildCount + checkedReportCount;
      if (totalChecked > 0 && totalChecked < totalChildren) indeterminate = true;

      var toggleHtml = canExpand
        ? '<span class="um-tree-toggle ' + (isExpanded ? 'expanded' : '') + '" onclick="event.stopPropagation();umToggleExpand(' + node.id + ')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>'
        : '<span class="um-tree-toggle leaf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg></span>';

      var iconHtml = hasChildren
        ? '<svg class="um-tree-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>'
        : '<svg class="um-tree-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';

      var itemCount = (node.children ? node.children.length : 0) + (node.reports ? node.reports.length : 0);
      var meta = itemCount > 0 ? '<span class="um-tree-meta">(' + itemCount + '项)</span>' : '';

      var html = '<div class="um-tree-node">' +
        '<div class="um-tree-node-row" onclick="umOnTreeNodeClick(' + node.id + ', event)">' +
          toggleHtml +
          '<input type="checkbox" class="um-tree-checkbox" ' + (checked ? 'checked' : '') + ' ' + (indeterminate ? 'data-indeterminate="true"' : '') + ' data-dir-id="' + node.id + '" onchange="umOnDirCheck(' + node.id + ', this.checked)" onclick="event.stopPropagation()">' +
          iconHtml +
          '<span class="um-tree-label" title="' + umEscHtml(node.fullName) + '">' + umEscHtml(node.name) + meta + '</span>' +
        '</div>';

      if (isExpanded) {
        var childHtml = '';
        if (node.reports && node.reports.length > 0) childHtml += umRenderReportNodes(node.reports);
        if (hasChildren) childHtml += umRenderTreeNodes(node.children);
        if (childHtml) html += '<div class="um-tree-children">' + childHtml + '</div>';
      }

      html += '</div>';
      return html;
    }).join('');
  }

  function umRenderReportNodes(reports) {
    return reports.map(function(report) {
      var checked = umIsReportItemChecked(report);
      var reportArg = JSON.stringify(String(report.id));
      var badge = report.type === 'nav' ? '<span class="um-report-badge">固定页面</span>' : '';
      return '<div class="um-report-node">' +
        '<input type="checkbox" class="um-tree-checkbox" ' + (checked ? 'checked' : '') + ' data-report-id="' + umEscHtml(String(report.id)) + '" onchange=\'umOnReportCheck(' + reportArg + ', this.checked)\' onclick="event.stopPropagation()">' +
        '<svg class="um-tree-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/></svg>' +
        '<span class="um-tree-label" title="' + umEscHtml(report.directory_name + ' / ' + report.name) + '">' + umEscHtml(report.name) + badge + '</span>' +
      '</div>';
    }).join('');
  }

  window.umOnTreeNodeClick = function(nodeId, event) {
    if (event.target.tagName === 'INPUT' || event.target.closest('.um-tree-toggle')) return;
    umToggleExpand(nodeId);
  };

  window.umToggleExpand = function(nodeId) {
    if (umExpandedNodes.has(nodeId)) umExpandedNodes.delete(nodeId);
    else umExpandedNodes.add(nodeId);
    umRenderPermTree();
  };

  window.umOnDirCheck = function(nodeId, checked) {
    // 清除 indeterminate
    var checkbox = document.querySelector('.um-tree-checkbox[data-dir-id="' + nodeId + '"]');
    if (checkbox) checkbox.indeterminate = false;

    if (checked) umTempDirIds.add(nodeId);
    else umTempDirIds.delete(nodeId);

    // 同步子节点
    var dirTree = umBuildDirTree();
    function findNode(nodes) {
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].id === nodeId) return nodes[i];
        if (nodes[i].children) { var f = findNode(nodes[i].children); if (f) return f; }
      }
      return null;
    }
    var node = findNode(dirTree);
    if (node) {
      var childIds = umGetChildDirIds(node);
      childIds.forEach(function(id) {
        if (checked) umTempDirIds.add(id);
        else umTempDirIds.delete(id);
      });
      umGetNodeReportIds(node).forEach(function(id) {
        umSetReportItemChecked(umFindReport(id), checked);
      });
    }

    if (node) umRefreshParentDirChecks(nodeId);

    umRenderPermTree();
  };


  window.umOnReportCheck = function(reportId, checked) {
    var report = umFindReport(reportId);
    umSetReportItemChecked(report, checked);
    if (checked) {
      if (report) umEnsureDirAncestors(report.directory_id);
    } else if (report) {
      umRefreshParentDirChecks(report.directory_id);
    }
    // 仅在勾选真实报表时启用报表级精细控制，nav 类型的固定页面不受此限制
    if (report && report.type === 'report') {
      umTempReportPermissionEnabled = true;
    }
    umRenderPermTree();
  };

  window.umToggleReportPermissionMode = function(enabled) {
    umTempReportPermissionEnabled = enabled;
    if (enabled && umTempReportIds.size === 0 && umTempNavKeys.size === 0) {
      umGetVisibleReportIds().forEach(function(id) {
        var report = umFindReport(id);
        umSetReportItemChecked(report, true);
        if (report) umEnsureDirAncestors(report.directory_id);
      });
    }
    umRenderPermTree();
  };

  window.umExpandAllPerm = function(expand) {
    if (expand) {
      var dirTree = umBuildDirTree();
      function collect(nodes) {
        nodes.forEach(function(n) {
          if ((n.children && n.children.length > 0) || (n.reports && n.reports.length > 0)) {
            umExpandedNodes.add(n.id);
          }
          if (n.children && n.children.length > 0) collect(n.children);
        });
      }
      collect(dirTree);
    } else {
      umExpandedNodes.clear();
    }
    umRenderPermTree();
  };

  window.umSelectAllPerm = function(select) {
    if (select) {
      var dirTree = umBuildDirTree();
      umGetAllDirIds(dirTree).forEach(function(id) { umTempDirIds.add(id); });
      umGetVisibleReportIds().forEach(function(id) { umSetReportItemChecked(umFindReport(id), true); });
    } else {
      umTempDirIds.clear();
      umTempNavKeys.clear();
      umTempReportIds.clear();
    }
    umRenderPermTree();
  };

  window.umSavePermissions = function() {
    if (!umCurrentPermUserId) return;
    var user = window.UM_DATA.users.find(function(u) { return u.id === umCurrentPermUserId; });
    if (!user) return;

    var form = document.getElementById('umPermForm');
    if (!form) return;
    form.action = '/app/users/' + umCurrentPermUserId + '/permissions';
    form.method = 'post';

    // 设置角色
    var roleInput = document.getElementById('umPermRole');
    if (roleInput) roleInput.value = user.role;

    // 清空并填充隐藏字段
    var hiddenDiv = document.getElementById('umPermHiddenInputs');
    if (hiddenDiv) hiddenDiv.innerHTML = '';
    form.querySelectorAll('input[data-um-generated="1"]').forEach(function(input) { input.remove(); });

    // 添加目录权限
    umTempDirIds.forEach(function(id) {
      umAddHiddenField(form, 'directory_ids', id);
    });
    umTempNavKeys.forEach(function(key) {
      umAddHiddenField(form, 'nav_keys', key);
    });
    umAddHiddenField(form, 'report_permission_enabled', umTempReportPermissionEnabled ? '1' : '0');
    if (umTempReportPermissionEnabled) {
      umTempReportIds.forEach(function(id) {
        umAddHiddenField(form, 'report_ids', id);
      });
    }


    form.submit();
  };

  // ===== Toast 通知 =====
  window.umShowToast = function(type, title, message) {
    var container = document.querySelector('.um-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'um-toast-container';
      document.body.appendChild(container);
    }

    var toast = document.createElement('div');
    toast.className = 'um-toast um-toast-' + type;

    var icons = {
      success: '<svg class="um-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
      error: '<svg class="um-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg class="um-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg class="um-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    };

    toast.innerHTML = (icons[type] || icons.info) +
      '<div class="um-toast-content">' +
        '<div class="um-toast-title">' + umEscHtml(title) + '</div>' +
        (message ? '<div class="um-toast-message">' + umEscHtml(message) + '</div>' : '') +
      '</div>';

    container.appendChild(toast);

    setTimeout(function() {
      toast.classList.add('um-toast-out');
      setTimeout(function() { if (toast.parentNode) toast.remove(); }, 250);
    }, 3000);
  };

  // ===== 初始化 =====
  function umInit() {
    if (!window.UM_DATA) return;

    // 渲染用户表格
    umRenderTable();

    // 渲染权限用户列表
    umRenderPermUserList();

    // 检查 URL 中的消息参数，显示为 Toast
    // 同时移除旧版 toast-msg 元素，避免重复显示
    var urlParams = new URLSearchParams(window.location.search);
    var msg = urlParams.get('msg');
    var error = urlParams.get('error');
    if (msg || error) {
      document.querySelectorAll('.toast-msg').forEach(function(el) { el.remove(); });
    }
    if (msg) {
      umShowToast('success', '操作成功', msg);
    }
    if (error) {
      umShowToast('error', '操作失败', error);
    }

    // ESC 关闭模态框
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        ['modal-um-user', 'modal-um-password', 'modal-um-delete'].forEach(function(id) {
          var el = document.getElementById(id);
          if (el && el.classList.contains('open')) closeModal(id);
        });
      }
    });
  }

  // DOMContentLoaded 初始化
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', umInit);
  } else {
    umInit();
  }
})();
