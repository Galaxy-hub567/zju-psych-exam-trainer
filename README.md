# ZJU 心理学三门课期末速通与刷题训练营（本地商业级单人版）

面向零基础、时间紧迫（20 天 × 每天 1.5 小时 = 30 小时）的浙大学生，聚焦《认知心理学》《发展心理学》《心理测量》闭卷期末考试冲刺 **80–90 分**。

## 1. 快速启动（零第三方运行依赖）

本应用后端仅使用 **Python 3.12 标准库 + SQLite**，前端已预编译为纯静态产物（`frontend/dist/`），自带离线 KaTeX 字体与 136 张高清课件实验原图（`static/slides/`），**无需联网、无需 API 密钥即可开箱即用**。

### 方式 A：Windows 一键启动
双击运行根目录下的 [`start_trainer.bat`](start_trainer.bat)，脚本会自动启动本地服务并打开浏览器访问 `http://127.0.0.1:8765`。

### 方式 B：命令行启动
```powershell
$env:PYTHONUTF8 = "1"
python app.py --port 8765
```
可选参数与环境变量：
- `--port` / `PSYCH_PORT`：监听端口（默认 `8765`，仅绑定 `127.0.0.1`）
- `--db` / `PSYCH_DB`：SQLite 数据库文件路径（默认 `data/trainer.db`）

---

## 2. 目录结构与数据源隔离

- `app.py`：Python 标准库 HTTP + SQLite 服务，同源托管 `frontend/dist/`、`static/slides/` 与 `/api/*`。
- `data/seed.json`：经独立审核的正式题库（270 题，每科 90 题，约 15% 标记 `blind_test: true` 严格隔离）。
- `data/micro_lessons.json`：34 个一级考点的 3 分钟双语速通微课卡。
- `data/glossary.json`：232 条三科高频中英双语核心术语（含缩写、大白话定义、考场防混陷阱）。
- `data/coverage_matrix.csv`：34 单元全覆盖矩阵与 20 天分配计划。
- `data/exam_papers.json`：历年真题还原卷与 15% 盲测独立检验卷配置。
- `data/audit_report.md` & `data/source_index_and_errata.md`：题库自动化审计报告与权威口径勘误表。
- `static/slides/`：从 2025–2026 高清去重 PPT 原图中精选的 136 张核心实验/脑成像/曲线原图。
- `sources/handoff/`：交接包只读历年卷与学长笔记档案（已忽略旧版 `/PPT/`）。
- `frontend/`：Vite + React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons + 本地 KaTeX 源码。

---

## 3. 自动化审计与测试

```powershell
# 1. 运行题库全量自动化校验（字段/ID唯一/相似度去重/覆盖率/盲测比例/数值验算）
$env:PYTHONUTF8 = "1"
python scripts/audit_bank.py

# 2. 运行后端单元测试（防泄题/客观题判分/主观题自评/错题队列/隔天掌握/盲测隔离/事务导入回滚/同源与体积防护）
python -m unittest discover -s tests -v
```

---

## 4. `seed.json` (`schema_version: 1`) 数据契约

`POST /api/admin/import` 与 `GET /api/admin/sample` 严格遵循 `schema_version: 1`：
- 顶层字段：`schema_version`（必须为 `1`）、`questions`（数组）。
- 单题必填字段：`id`, `course`（`认知心理学`/`发展心理学`/`心理测量`）, `topic`, `type`（`choice`/`judge`/`fill`/`short`）, `difficulty`, `prompt`, `explanation`, `source`（含 `kind` 和 `reference`）。
- 题型附加字段：
  - `choice` / `judge`：需提供 `options` 与 `answer_index`。
  - `fill` / `short`：需提供 `reference_answer`；`short` 建议提供 `rubric` 逐条采分点数组。
- 事务性与幂等保护：
  - `id` 与内容哈希完全一致 → 记为 `duplicate` 跳过；
  - `id` 相同但内容不同 → 记为 `conflict` 保留原题不覆盖；
  - 批次中存在 schema 不合法条目 → 返回 `400` 并**整批事务回滚**，数据库保持原样。

---

## 5. 核心 API 契约

- `GET /api/overview`：返回三科统计、34 单元掌握度热力状态及 20 天计划勾选进度。
- `GET /api/micro-lessons` / `GET /api/glossary` / `GET /api/slides`：获取微课、双语术语及图库索引。
- `GET /api/next-question` & `GET /api/variant`：抽取下一题或同主题未做变式题（**严格剥离答案/解析/采分点，且绝不返回 `blind_test=1` 题目**）。
- `POST /api/submit` & `POST /api/self-grade`：客观题自动判分 / 主观题返回参考答案与采分点由用户逐条勾改；错题自动进出队列，满足「同主题 ≥ 2 道不同独立题答对且隔天复测通过」后标记为 `mastered`。
- `GET /api/exam-paper?course=...&kind=past|blind` & `POST /api/exam-submit`：获取真题还原卷或盲测卷并交卷。
- `GET /api/admin/sample` / `GET /api/admin/export` / `POST /api/admin/import` / `GET /api/admin/snapshots` / `POST /api/admin/rollback`：题库导入导出与快照回滚。
- 安全边界：单次请求体限制 `5 MB`（超限返回 `413`），所有写操作校验同源 `Origin`（跨站返回 `403`）。

---

## 6. 后续服务端 AI 生成变式接口设计说明（首版完全离线零密钥）

首版刻意保持 **100% 离线、零外部密钥依赖**。若后续需要接入服务端大模型动态生成变式题，建议按以下隔离架构扩展（切勿在前端暴露任何 API Key）：
1. **环境变量配置密钥**：仅在后端读取 `PSYCH_LLM_API_KEY` 与 `PSYCH_LLM_BASE_URL`；`GET /api/overview` 仅返回 `ai_enabled: bool`，绝不向前端下发密钥。
2. **草稿隔离区落盘（Draft Staging）**：新增 `POST /api/ai/generate-variant` 端点，基于指定 `topic` 与用户错题生成候选变式题后，先写入 `data/drafts/ai_variants.json` 并标记 `status: "draft"`，**不得直接污染 `seed.json` 或盲测池**。
3. **规则校验 + 人工确认入库**：候选变式题必须先通过 `scripts/audit_bank.py` 的单题 schema 与计算验算逻辑，再由用户在前端点击「确认入库」后，经 `POST /api/admin/import` 事务性写入正式题库。
