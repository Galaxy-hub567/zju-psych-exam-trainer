"""Curate ~136 high-value HD PPT slides from 2025-2026 perfected KBs across all 34 canonical topics."""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

BASE_KB = Path(r"D:\AntigravityProjects\zju-learning-cli")
PROJ = Path(r"D:\AntigravityProjects\zju-psych-exam-trainer")
SLIDES_OUT = PROJ / "static" / "slides"
CATALOG_OUT = PROJ / "data" / "slides_catalog.json"

PAGE_RE = re.compile(r"^## 第 (\d+) 页（原第 (\d+) 页）\s*$")

# (course_name, code, ocr_dir, img_dir, list of (topic, preferred_lectures, keywords_with_weights))
COURSE_SPECS = [
    (
        "认知心理学",
        "cog",
        BASE_KB / "output" / "认知心理学_完善资料库" / "02_PPT文字索引",
        BASE_KB / "tmp" / "course_72551" / "all_slides",
        [
            ("绪论与研究方法", ["01", "02"], ["Donders", "减法", "Operational", "操作性定义", "Psychophysics", "Behaviorism", "行为主义", "Introspection", "内省", "Sternberg", "记忆扫描", "Neisser"]),
            ("认知神经科学", ["02", "05"], ["fMRI", "EEG", "ERP", "MEG", "TMS", "Double dissociation", "双分离", "Equipotentiality", "等势", "Localization", "定位", "神经元", "Neuron"]),
            ("视觉与视知觉", ["03"], ["Lateral inhibition", "侧抑制", "Mach", "马赫带", "Simultaneous contrast", "同时对比", "Dorsal", "Ventral", "背侧", "腹侧", "V1", "LGN", "Navon", "Bottom-up", "Top-down"]),
            ("客体与面孔识别", ["04"], ["Geons", "RBC", "Biederman", "Word Superiority", "词优", "Pandemonium", "模板", "原型", "FFA", "Face", "面孔", "Inversion", "倒置", "Gestalt", "格式塔"]),
            ("选择性与分散性注意", ["07"], ["Broadbent", "Treisman", "Deutsch", "Lavie", "Perceptual Load", "Posner", "IOR", "返回抑制", "Inhibition of Return", "Dichotic", "双耳", "Egly", "优先性地图"]),
            ("视觉搜索与注意缺陷", ["08"], ["Feature Integration", "特征整合", "Illusory conjunction", "错觉性结合", "Guided Search", "Visual Search", "Unilateral neglect", "单侧", "Balint", "巴林特", "Inattentional", "无意视盲"]),
            ("意识与元认知", ["05", "06", "09"], ["Metacognition", "元认知", "Subliminal", "阈下", "Masking", "掩蔽", "Binocular rivalry", "双眼竞争", "Locked-in", "闭锁", "Blindsight", "盲视", "Global Workspace", "SWS"]),
            ("感觉、短时与工作记忆", ["10"], ["Sperling", "Partial report", "部分报告", "Baddeley", "Phonological loop", "语音回路", "Visuospatial", "Central executive", "Serial position", "序列位置", "Peterson", "Chunking"]),
            ("长时记忆与遗忘", ["11"], ["Encoding specificity", "编码特异性", "Consolidation", "巩固", "MTT", "Multiple Trace", "Standard Consolidation", "DRM", "False memory", "Loftus", "Testing effect", "Retrieval-induced"]),
            ("语义知识与心理表象", ["09", "12", "13"], ["Collins", "Quillian", "Spreading activation", "扩散激活", "Prototype", "原型", "Dual coding", "双重编码", "Mental rotation", "心理旋转", "Kosslyn", "Mental scanning", "Propositional"]),
            ("语言、问题解决与个体差异", ["13", "14", "15"], ["Bouba", "Chomsky", "Whorf", "语言相对", "McGurk", "麦古", "Phoneme restoration", "音素恢复", "Functional fixedness", "功能固着", "Mental set", "心理定势", "Insight", "Cognitive reserve"]),
        ],
    ),
    (
        "发展心理学",
        "dev",
        BASE_KB / "output" / "发展心理学_完善资料库" / "02_PPT文字索引",
        BASE_KB / "tmp" / "all_slides",
        [
            ("绪论与研究设计", ["01", "03"], ["Heckman", "Bronfenbrenner", "生态", "Longitudinal", "纵向", "Cross-sectional", "横断", "Sequential", "序列设计", "Microgenetic", "微观发生", "重叠波", "30 Million"]),
            ("发展主要理论流派", ["05"], ["Locke", "Rousseau", "Gesell", "双生子", "Freud", "Erikson", "Bandura", "Bobo", "Vygotsky", "ZPD", "最近发展区", "Scaffolding", "脚手架"]),
            ("产前发育与生物学基础", ["06", "08"], ["Zygotic", "Embryonic", "Fetal", "Teratogen", "致畸", "Thalidomide", "沙利度胺", "PKU", "苯丙酮尿症", "Trisomy 21", "SGA", "Developmental cascade", "发育级联"]),
            ("婴儿感知觉与学习范式", ["08", "18"], ["Preferential looking", "偏好注视", "Forced Choice", "迫选", "Habituation", "习惯化", "Violation of Expectation", "预期违背", "VOE", "Sticky mittens", "Rovee-Collier", "Visual cliff", "视崖", "Adolph"]),
            ("皮亚杰与认知发展", ["04", "06", "09"], ["Schema", "图式", "Assimilation", "同化", "Accommodation", "顺应", "Object permanence", "客体永久", "A-not-B", "Conservation", "守恒", "Three mountains", "三山", "Pendulum"]),
            ("注意、记忆与执行功能", ["07", "09", "17", "19"], ["Joint attention", "共同注意", "ASD", "Working memory", "记忆广度", "Executive function", "执行功能", "Stroop", "Bear", "熊", "Simon Says", "DCCS", "Brainerd"]),
            ("语言发展", ["11"], ["Motherese", "妈妈语", "IDS", "Categorical perception", "范畴知觉", "Saffran", "Statistical learning", "统计学习", "Goldstein", "Genie", "Less is more", "Fis"]),
            ("智力发展", ["12"], ["Spearman", "Fluid", "流体", "Crystallized", "晶体", "Sternberg", "CHC", "Ratio IQ", "比率", "Deviation IQ", "离差", "Flynn", "弗林", "Heritability"]),
            ("情绪与气质人格", ["14", "17"], ["Social referencing", "社会性参照", "Display rule", "表达规则", "Guilt", "内疚", "Shame", "羞愧", "Empathy", "共情", "Thomas", "Chess", "Differential susceptibility", "差别易感", "Marcia"]),
            ("自我与社会认知（心理理论）", ["15", "16", "17"], ["Rouge", "点红", "Theory of Mind", "心理理论", "False belief", "错误信念", "Sally-Anne", "Smarties", "Wellman", "Guttman", "Perspective taking", "观点采择"]),
            ("性别、依恋与同伴家庭", ["18", "20", "21"], ["Attachment", "依恋", "Strange Situation", "陌生情境", "Ainsworth", "Harlow", "Internal working model", "Baumrind", "教养", "Parallel play", "平行游戏", "Sociometric", "同伴提名", "Gender"]),
            ("道德发展", ["21", "22"], ["Heteronomous", "他律", "Autonomous", "自律", "Kohlberg", "科尔伯格", "Heinz", "海因茨", "Eisenberg", "亲社会", "Proactive", "Reactive", "敌意归因", "对偶故事"]),
        ],
    ),
    (
        "心理测量",
        "mea",
        BASE_KB / "output" / "心理测量_完善资料库" / "02_PPT文字索引",
        BASE_KB / "tmp" / "course_73375" / "all_slides",
        [
            ("测量基本概念与水平", ["01", "02", "03"], ["Stevens", "Nominal", "称名", "Ordinal", "顺序", "Interval", "等距", "Ratio", "比率", "间接性", "相对性", "客观性", "Mapping", "霍桑"]),
            ("量表建构与测验分类", ["03", "07"], ["Index", "指标", "Likert", "李克特", "Thurstone", "瑟斯顿", "Guttman", "格特曼", "Bogardus", "Semantic", "语义差异", "双向细目表", "NRT", "CRT"]),
            ("心理测量数学基础", ["04", "06"], ["Variance", "方差", "Standard deviation", "标准差", "Normal", "正态", "Correlation", "相关", "Point-biserial", "点二列", "Factor analysis", "因素分析", "PCA", "CFA"]),
            ("经典测验理论（CTT）", ["06", "07"], ["True score", "真分数", "X=T+E", "Parallel", "平行测验", "Tau", "系统误差", "随机误差", "Variance decomposition", "方差分解", "局限"]),
            ("信度与测量标准误", ["08"], ["Reliability", "信度", "Test-retest", "重测", "Split-half", "分半", "Spearman-Brown", "斯皮尔曼", "Cronbach", "KR-20", "SEM", "测量标准误", "Kendall", "评分者"]),
            ("效度与因素分析", ["09", "10"], ["Validity", "效度", "Content validity", "内容效度", "Criterion", "效标", "Construct", "构念", "MTMM", "多特质", "Convergent", "聚合", "Discriminant", "区分", "Face validity"]),
            ("项目分析（难度、区分度与猜测校正）", ["07"], ["Difficulty", "难度", "Discrimination", "区分度", "27%", "Ebel", "Guessing", "猜测校正", "Distractor", "诱答", "倒U"]),
            ("常模与标准分数转换", ["07", "08", "15"], ["Norm", "常模", "Z分数", "T分数", "Stanine", "标准九", "Percentile", "百分位", "Deviation IQ", "离差智商", "MA", "Equating", "等值"]),
            ("现代测量理论（IRT、GT与CDM）", ["06", "07"], ["IRT", "项目反应", "Rasch", "1PL", "2PL", "3PL", "ICC", "特征曲线", "Information", "信息函数", "CAT", "Generalizability", "概化", "Q矩阵", "DINA"]),
            ("智力、性向与成就测验", ["11", "12", "14"], ["Binet", "比奈", "Stanford-Binet", "Wechsler", "韦氏", "WAIS", "WISC", "Raven", "瑞文", "Aptitude", "性向", "GATB", "Achievement", "成就测验", "WIAT"]),
            ("人格、投射、兴趣测验与伦理", ["13", "14", "15"], ["MMPI", "16PF", "EPQ", "Big Five", "大五", "Rorschach", "罗夏", "TAT", "主题统觉", "Social desirability", "社会赞许", "Holland", "霍兰德", "伦理", "管理条例"]),
        ],
    ),
]


def parse_ocr_dir(ocr_dir: Path) -> dict[tuple[str, int], dict]:
    pages: dict[tuple[str, int], dict] = {}
    for md in sorted(ocr_dir.glob("*.md")):
        lec = md.name[:2]
        stem = md.stem.replace("_PPT文字", "")
        cur_dedup = None
        cur_raw = None
        buf: list[str] = []
        for line in md.read_text(encoding="utf-8").splitlines():
            m = PAGE_RE.match(line)
            if m:
                if cur_raw is not None:
                    pages[(lec, cur_raw)] = {
                        "lec": lec,
                        "stem": stem,
                        "dedup_page": cur_dedup,
                        "raw_page": cur_raw,
                        "text": "\n".join(buf).strip(),
                    }
                cur_dedup = int(m.group(1))
                cur_raw = int(m.group(2))
                buf = []
            elif cur_raw is not None and not line.startswith("#"):
                buf.append(line.strip())
        if cur_raw is not None:
            pages[(lec, cur_raw)] = {
                "lec": lec,
                "stem": stem,
                "dedup_page": cur_dedup,
                "raw_page": cur_raw,
                "text": "\n".join(buf).strip(),
            }
    return pages


def score_page(page_info: dict, pref_lecs: list[str], keywords: list[str]) -> float:
    txt = page_info["text"]
    if not txt or "纯图/视频关键帧" in txt:
        return -1.0
    # Skip quiz / thank-you / student-cover fluff
    if any(bad in txt for bad in ("扫码加入", "参与率", "感谢各位老师", "敬请批评指正", "谢谢大家", "Thank You For Watching")):
        return -1.0
    txt_low = txt.lower()
    score = 0.0
    if page_info["lec"] in pref_lecs:
        score += 12.0
    matched_kws = []
    for kw in keywords:
        if kw.lower() in txt_low:
            score += 10.0
            matched_kws.append(kw)
    if not matched_kws:
        return 0.0
    # Prefer rich content slides (charts/diagrams/formulas usually have 60-450 chars)
    ln = len(txt)
    if 50 <= ln <= 550:
        score += 4.0
    elif ln > 550:
        score += 1.5
    # Slight bonus for having numeric/data/chart cues
    if re.search(r"(=|%|fig|table|et al\.|图|表|\d{4})", txt_low):
        score += 2.0
    return score


def make_caption(page_info: dict, topic: str) -> str:
    lines = [l.strip() for l in page_info["text"].splitlines() if l.strip()]
    head = " · ".join(lines[:2])
    if len(head) > 85:
        head = head[:82] + "..."
    return f"{topic}｜第{page_info['lec']}讲 P{page_info['dedup_page']}：{head}"


def main() -> None:
    catalog: list[dict] = []
    used_global: set[tuple[str, str, int]] = set()

    for cname, code, ocr_dir, img_dir, topics in COURSE_SPECS:
        pages = parse_ocr_dir(ocr_dir)
        out_sub = SLIDES_OUT / code
        out_sub.mkdir(parents=True, exist_ok=True)
        # Clear previous curated slides in this subdir
        for old in out_sub.glob("*.jpg"):
            old.unlink()

        course_count = 0
        for t_idx, (topic, pref_lecs, kws) in enumerate(topics, 1):
            candidates = []
            for key, info in pages.items():
                if (code, info["lec"], info["raw_page"]) in used_global:
                    continue
                sc = score_page(info, pref_lecs, kws)
                if sc > 12.0:
                    candidates.append((sc, info))
            # Sort descending by score, then prefer preferred lectures & earlier pages
            candidates.sort(key=lambda x: (-x[0], 0 if x[1]["lec"] in pref_lecs else 1, x[1]["lec"], x[1]["raw_page"]))

            # Pick up to 4 diverse slides (avoid picking 4 consecutive identical-title pages if possible)
            picked = []
            seen_first_lines = set()
            for sc, info in candidates:
                first_ln = (info["text"].splitlines()[0] if info["text"] else "")[:20]
                if first_ln in seen_first_lines and len(candidates) > 6:
                    continue
                picked.append(info)
                seen_first_lines.add(first_ln)
                used_global.add((code, info["lec"], info["raw_page"]))
                if len(picked) >= 4:
                    break

            # Fallback if strict diversity left < 3
            if len(picked) < 3:
                for sc, info in candidates:
                    if (code, info["lec"], info["raw_page"]) in used_global:
                        continue
                    picked.append(info)
                    used_global.add((code, info["lec"], info["raw_page"]))
                    if len(picked) >= 4:
                        break

            for s_idx, info in enumerate(picked, 1):
                src_jpg = img_dir / f"{info['lec']}_p{info['raw_page']:03d}.jpg"
                if not src_jpg.exists():
                    continue
                fname = f"t{t_idx:02d}_l{info['lec']}_p{info['raw_page']:03d}.jpg"
                dst_jpg = out_sub / fname
                shutil.copy2(src_jpg, dst_jpg)
                slide_id = f"{code}-t{t_idx:02d}-{s_idx:02d}"
                catalog.append({
                    "id": slide_id,
                    "course": cname,
                    "course_code": code,
                    "topic": topic,
                    "file": f"{code}/{fname}",
                    "url": f"/static/slides/{code}/{fname}",
                    "caption": make_caption(info, topic),
                    "ocr_snippet": info["text"][:320],
                    "source_lecture": info["stem"],
                    "source_page": info["dedup_page"],
                    "raw_page": info["raw_page"],
                })
                course_count += 1
        print(f"Curated {course_count} HD slides for {cname} ({len(topics)} topics)")

    CATALOG_OUT.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Total curated HD slides: {len(catalog)} -> {CATALOG_OUT}")


if __name__ == "__main__":
    main()
