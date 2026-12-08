"""Multi-agent parallel workflow to build 34 micro-lessons, 220+ glossary terms, and 240+ audited questions."""
import json
from pathlib import Path

PROJ = Path(r"D:\AntigravityProjects\zju-psych-exam-trainer")
DRAFTS = PROJ / "data" / "drafts"
DRAFTS.mkdir(parents=True, exist_ok=True)
SLIDES_CAT = PROJ / "data" / "slides_catalog.json"

COURSE_JOBS = [
    {
        "code": "cog",
        "course": "认知心理学",
        "kb_index": r"D:\AntigravityProjects\zju-learning-cli\output\认知心理学_完善资料库\00_认知心理学完整资料库总索引与复习总纲.md",
        "past_exams": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\认知心理学\历年卷\1.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\认知心理学\历年卷\2.docx.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\认知心理学\历年卷\3.pdf.txt",
        ],
        "senior_notes": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\认知心理学\资料\认知心理学-2022-RV.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\认知心理学\资料\复习资料.pdf.txt",
        ],
        "topics": [
            ("绪论与研究方法", 1, "核心必考", None),
            ("认知神经科学", 2, "核心必考", None),
            ("视觉与视知觉", 2, "核心必考", "LateralInhibitionViz"),
            ("客体与面孔识别", 3, "核心必考", None),
            ("选择性与分散性注意", 3, "核心必考", "PosnerCueingViz"),
            ("视觉搜索与注意缺陷", 4, "高频辨析", "AttentionModelsViz"),
            ("意识与元认知", 4, "核心必考", None),
            ("感觉、短时与工作记忆", 5, "核心必考", "SerialPositionViz"),
            ("长时记忆与遗忘", 5, "核心必考", None),
            ("语义知识与心理表象", 6, "核心必考", None),
            ("语言、问题解决与个体差异", 7, "核心必考", None),
        ],
        "glossary_target": 80,
        "q_part1_topics": ["绪论与研究方法", "认知神经科学", "视觉与视知觉", "客体与面孔识别", "选择性与分散性注意", "视觉搜索与注意缺陷"],
        "q_part2_topics": ["意识与元认知", "感觉、短时与工作记忆", "长时记忆与遗忘", "语义知识与心理表象", "语言、问题解决与个体差异"],
    },
    {
        "code": "dev",
        "course": "发展心理学",
        "kb_index": r"D:\AntigravityProjects\zju-learning-cli\output\发展心理学_完善资料库\00_发展心理学完整资料库总索引与复习总纲.md",
        "past_exams": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\历年卷\2025-2026学年_发展心理学历年卷.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\历年卷\2024-2025学年_发展心理学历年卷.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\历年卷\2023-2024学年_发展心理学历年卷.pdf.txt",
        ],
        "senior_notes": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\资料\金楠、周边_发展心理学_课程提纲.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\资料\发展心理学-名词解释-2022-查一畅.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\概念填空练习.docx.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\发展心理学\名词解释整理.pdf.txt",
        ],
        "topics": [
            ("绪论与研究设计", 8, "核心必考", "DevDesignsMatrix"),
            ("发展主要理论流派", 8, "核心必考", None),
            ("产前发育与生物学基础", 9, "核心必考", "DevTimelineViz"),
            ("婴儿感知觉与学习范式", 9, "核心必考", "InfantParadigmTree"),
            ("皮亚杰与认知发展", 10, "核心必考", None),
            ("注意、记忆与执行功能", 10, "高频辨析", None),
            ("语言发展", 11, "核心必考", None),
            ("智力发展", 11, "核心必考", None),
            ("情绪与气质人格", 12, "核心必考", "SusceptibilityChart"),
            ("自我与社会认知（心理理论）", 12, "核心必考", None),
            ("性别、依恋与同伴家庭", 13, "核心必考", None),
            ("道德发展", 13, "高频辨析", None),
        ],
        "glossary_target": 75,
        "q_part1_topics": ["绪论与研究设计", "发展主要理论流派", "产前发育与生物学基础", "婴儿感知觉与学习范式", "皮亚杰与认知发展", "注意、记忆与执行功能"],
        "q_part2_topics": ["语言发展", "智力发展", "情绪与气质人格", "自我与社会认知（心理理论）", "性别、依恋与同伴家庭", "道德发展"],
    },
    {
        "code": "mea",
        "course": "心理测量",
        "kb_index": r"D:\AntigravityProjects\zju-learning-cli\output\心理测量_完善资料库\00_心理测量完整资料库总索引与复习总纲.md",
        "past_exams": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\心理测量\历年卷.docx.txt",
        ],
        "senior_notes": [
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\心理测量\心理测量-2022-RV.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\心理测量\笔记.pdf.txt",
            r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\检索文本\心理测量\复习资料.pdf.txt",
        ],
        "topics": [
            ("测量基本概念与水平", 14, "核心必考", None),
            ("量表建构与测验分类", 14, "一般了解", None),
            ("心理测量数学基础", 14, "核心必考", None),
            ("经典测验理论（CTT）", 15, "核心必考", None),
            ("信度与测量标准误", 15, "核心必考", "ReliabilityCalcViz"),
            ("效度与因素分析", 15, "核心必考", None),
            ("项目分析（难度、区分度与猜测校正）", 16, "核心必考", None),
            ("常模与标准分数转换", 16, "高频辨析", "NormalScaleRuler"),
            ("现代测量理论（IRT、GT与CDM）", 16, "一般了解", "IrtSimulator"),
            ("智力、性向与成就测验", 17, "核心必考", None),
            ("人格、投射、兴趣测验与伦理", 17, "核心必考", None),
        ],
        "glossary_target": 75,
        "q_part1_topics": ["测量基本概念与水平", "量表建构与测验分类", "心理测量数学基础", "经典测验理论（CTT）", "信度与测量标准误", "效度与因素分析"],
        "q_part2_topics": ["项目分析（难度、区分度与猜测校正）", "常模与标准分数转换", "现代测量理论（IRT、GT与CDM）", "智力、性向与成就测验", "人格、投射、兴趣测验与伦理"],
    },
]

ERRATA_FILE = r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\课程证据与勘误.md"
SAMPLE_FILE = r"D:\AntigravityProjects\zju-psych-exam-trainer\sources\handoff\题库导入样例.json"


async def build_course_assets(job: dict) -> dict:
    code = job["code"]
    course = job["course"]
    slides = [s for s in json.loads(SLIDES_CAT.read_text(encoding="utf-8")) if s["course"] == course]
    slides_by_topic = {}
    for s in slides:
        slides_by_topic.setdefault(s["topic"], []).append(s["id"])

    topics_spec = "\n".join(
        f"- `{t}` | day={d} | priority={p} | widget={w} | slide_ids={slides_by_topic.get(t, [])}"
        for t, d, p, w in job["topics"]
    )

    standing = f"""你是浙江大学《{course}》课程内容架构师与金牌命题专家。
你的服务对象是**零基础、对心理学完全没有兴趣、想在最短时间内期末闭卷拿 80–90 分**的浙大学生。
请严格遵守：
1. **讲解与考纲底稿**：必须以 2025–2026 完善资料库总纲（`{job['kb_index']}`）为核心依据（含老师亲划考纲、不考清单、随堂原题与勘误）。
2. **应试与真题核心**：必须深度吸收历年卷（{', '.join(job['past_exams'])}）与学长学姐高分资料（{', '.join(job['senior_notes'])}）以及 `{ERRATA_FILE}` 的命题习惯、填空/名解/计算/大题高频点。
3. **全站中英双语呈现**：重要概念、理论、范式、脑区、统计量在正文、题干与解析中尽量用「中文 (English, Abbr)」双语呈现，消除考场英文障碍；数学与统计公式全部用规范 LaTeX（`$...$`）。
4. **严格输出合法 UTF-8 JSON**：直接调用 `write_file` 写入指定路径，不要在 JSON 中留注释或尾随逗号。
"""

    author = agent(standing, role=f"{course} 首席编审", type_name="self", model="inherit")
    try:
        # Turn 1: Read sources and generate micro_lessons + glossary
        micro_path = DRAFTS / f"micro_{code}.json"
        gloss_path = DRAFTS / f"glossary_{code}.json"
        if not (micro_path.exists() and gloss_path.exists() and micro_path.stat().st_size > 2000):
            t1_prompt = f"""请先分段读取以下核心资料（注意文件较长时用 StartLine/EndLine 完整读完关键部分）：
1. 2025–2026 总纲：`{job['kb_index']}`
2. 课程证据与勘误：`{ERRATA_FILE}`
3. 历年卷与学长学姐资料：
   - 历年卷：{job['past_exams']}
   - 学长学姐资料：{job['senior_notes']}

然后完成以下两个 JSON 文件的编写（直接用 `write_file` 写入）：

### 文件 A：`{micro_path}`
为本门课全部 **{len(job['topics'])} 个规范主题** 各写 1 张「3 分钟零基础双语极速微课卡」，JSON 结构为顶层数组 `[...]`，每项必填字段：
- `id`: `"{code}-ml-01"` .. `"{code}-ml-{len(job['topics']):02d}"`
- `course`: `"{course}"`
- `topic`: 必须与下方规范主题名**一字不差**
- `day_assigned`: 整数（按下方映射）
- `exam_priority`: `"核心必考"` / `"高频辨析"` / `"一般了解"`
- `est_minutes`: 15
- `plain_summary`: 3 句直白大白话（零基础一眼看懂这个模块在干嘛、为什么考）
- `bilingual_key_points`: 字符串数组（4–6 条，每条含加粗中文要点 + 英文原词 + 规范 LaTeX 公式）
- `confusable_pairs`: 数组 `[{{"a": "...", "b": "...", "diff": "..."}}]`（2–3 组考场最易混辨析）
- `exam_template`: 字符串（该模块遇到名解/简答/计算/实验设计时的万能采分骨架）
- `worked_example`: 对象 `{{"prompt": "...", "analysis_steps": ["..."], "reference_answer": "...", "rubric": ["..."], "source": "..."}}`（优先选用历年真题或 2025–2026 随堂原题）
- `interactive_widget_id`: 按下方映射填写（`null` 或组件名）
- `slide_ids`: 按下方映射填写数组
- `source_refs`: 字符串数组（2025–2026 讲次/页码 + 教材或学长资料页码）

规范主题映射表：
{topics_spec}

### 文件 B：`{gloss_path}`
编写 **{job['glossary_target']} 条左右**本门课高频中英双语术语（JSON 数组 `[...]`），每项字段：
- `id`: `"{code}-term-001"` 等
- `course`: `"{course}"`
- `topic`: 所属规范主题名（一字不差）
- `zh`: 中文术语（如 `返回抑制`）
- `en`: 英文全称（如 `Inhibition of Return`）
- `abbr`: 常用缩写（如 `IOR`，无则 `""`）
- `plain_def`: 一句大白话定义（≤45字）
- `exam_trap`: 考场防踩坑提示（1 句）
- `example`: 一句典型例子

写完后在 `finish` 中汇报两个文件写入数量。"""
            r1 = await author(
                t1_prompt,
                schema={
                    "type": "object",
                    "properties": {"micro_count": {"type": "integer"}, "glossary_count": {"type": "integer"}},
                    "required": ["micro_count", "glossary_count"],
                },
            )
            log(f"[{code}] Micro={r1['micro_count']}, Glossary={r1['glossary_count']}")

        # Turn 2: Questions Part 1 (first half of topics, >= 42 questions)
        q1_path = DRAFTS / f"questions_{code}_part1.json"
        if not (q1_path.exists() and q1_path.stat().st_size > 2000):
            t2_prompt = f"""请参考 `{SAMPLE_FILE}` 的 `schema_version: 1` 格式，结合刚才读过的历年卷、学长学姐资料与 2025–2026 总纲，为本门课的前半部分主题编写 **42–45 道高质量审定题**，写入 `{q1_path}`（格式 `{{"questions": [...]}}`）。

本批必须覆盖的主题（每题 `topic` 必须一字不差）：
{job['q_part1_topics']}

严格配额与质量要求：
1. **每个主题至少 7 题**，且必须同时包含：`basic`（基础概念/填空/判断/单选）、`transfer`（换情境变式辨析）、`comprehensive`（闭卷主观简答/名词解释/计算/实验设计）。
2. **盲测隔离**：本批中标记 `"blind_test": true` 的题目占 **6–7 题**（约 15%），均匀分布，题干与日常题完全独立。
3. **题型丰富**：包含 `choice`（4 选 1，`options` 长度 4，`answer_index` 0–3）、`judge`（`options: ["正确", "错误"]`，`answer_index` 0 或 1）、`fill`（填空，`reference_answer` + `accepted_synonyms`）、`short`（简答/名解/计算/实验设计，`reference_answer` + `rubric` 逐条采分点数组 + `accepted_synonyms` + 计算题附 `calc_steps` 数组）。
4. **双语与口径裁决**：题干/解析中关键心理学词汇附英文；《发展》比率智商严格用 `MA/CA×100`；《测量》效度信度不等式同时标注周老师课堂口径 ($r_{{xy}}\\le r_{{xx}}$) 与戴本教材口径 ($r_{{xy}}\\le\\sqrt{{r_{{xx}}}}$)。
5. **来源真实分级**：`source.kind` 只能是 `"历史题面"` / `"回忆题整理"` / `"根据旧题改编"` / `"依据教材或课件自编"`；`source.reference` 写清具体年份/卷号或 2025–2026 讲次/教材页码。缺失选项的旧回忆题请补全并标为 `"根据旧题改编"`。
6. **唯一 ID**：如 `"{code}-001"` .. `"{code}-045"`。"""
            r2 = await author(
                t2_prompt,
                schema={
                    "type": "object",
                    "properties": {"count": {"type": "integer"}, "blind_count": {"type": "integer"}},
                    "required": ["count", "blind_count"],
                },
            )
            log(f"[{code}] Questions Part 1: {r2['count']} (blind={r2['blind_count']})")

        # Turn 3: Questions Part 2 (second half of topics, >= 42 questions)
        q2_path = DRAFTS / f"questions_{code}_part2.json"
        if not (q2_path.exists() and q2_path.stat().st_size > 2000):
            t3_prompt = f"""继续为本门课的后半部分主题编写 **42–45 道高质量审定题**，写入 `{q2_path}`（格式 `{{"questions": [...]}}`）。

本批必须覆盖的主题（每题 `topic` 必须一字不差）：
{job['q_part2_topics']}

同样严格满足：
1. **每个主题至少 7 题**（含 `basic` / `transfer` / `comprehensive` 三层次），`blind_test: true` 占 **6–7 题**。
2. `id` 接续编号如 `"{code}-046"` .. `"{code}-090"`，绝不与 Part 1 重复。
3. 所有计算题务必写清 `calc_steps` 并自行核对数值精确无误；所有 `short` 主观题务必拆出 2–5 条清晰可勾选的 `rubric` 评分点。
4. 重点吸纳历年卷大题与学长学姐高频考题（如认知的语言/表象/问题解决、发展的依恋/心理理论/道德阶段、测量的项目分析/常模/IRT/智力人格投射伦理）。"""
            r3 = await author(
                t3_prompt,
                schema={
                    "type": "object",
                    "properties": {"count": {"type": "integer"}, "blind_count": {"type": "integer"}},
                    "required": ["count", "blind_count"],
                },
            )
            log(f"[{code}] Questions Part 2: {r3['count']} (blind={r3['blind_count']})")

    finally:
        del author

    # Turn 4: Independent Reviewer / Auditor for this course
    reviewer_prompt = f"""你是《{course}》题库与微课独立质检审核员。请读取以下 4 个文件并逐项严格核查：
- `{DRAFTS / f'micro_{code}.json'}`
- `{DRAFTS / f'glossary_{code}.json'}`
- `{DRAFTS / f'questions_{code}_part1.json'}`
- `{DRAFTS / f'questions_{code}_part2.json'}`

核查清单：
1. JSON 语法合法，全部 `topic` 名称严格属于规范主题表；
2. 每道选择题有且仅有 1 个正确答案，干扰项有区分度且无歧义，解析与答案完全一致；
3. 所有计算题数值（Spearman-Brown、SEM、95% CI、难度 P、区分度 D、Guilford 猜测校正、Z/T/WDIQ、Ratio IQ、Posner 促进/代价）逐一核验无任何计算错误；
4. 已知冲突（Ratio IQ = MA/CA*100；测量效度双口径；守恒中心化）表述准确；
5. 若发现任何错误或薄弱项，直接用 `edit_file` 或 `write_file` 修正对应文件！

完成后调用 `finish` 返回审核结论与修复项数。"""

    rev = await agent(
        reviewer_prompt,
        schema={
            "type": "object",
            "properties": {"passed": {"type": "boolean"}, "fixes_made": {"type": "integer"}, "notes": {"type": "string"}},
            "required": ["passed", "fixes_made", "notes"],
        },
        role=f"{course} 独立审核员",
        type_name="self",
        model="inherit",
    )
    log(f"[{code}] Audit: passed={rev['passed']}, fixes={rev['fixes_made']} | {rev['notes']}")
    return {"code": code, "course": course, **rev}


phase("并行生产三门课微课卡、双语术语库与审定题库")
results = await parallel(COURSE_JOBS, build_course_assets)
print(json.dumps(results, ensure_ascii=False, indent=2))
