"""Compile data/cheatsheets.json (formulas, experiment paradigms, senior high-yield definitions, exam rules) for A4 printable cram sheets."""
from __future__ import annotations

import json
import re
from pathlib import Path

PROJ = Path(__file__).resolve().parent.parent
DATA = PROJ / "data"
HANDOFF_TEXT = PROJ / "sources" / "handoff" / "检索文本"

FORMULAS = [
    {
        "course": "心理测量",
        "name": "经典测验理论基本模型 (CTT)",
        "latex": r"X = T + E = V + I + E, \quad S_X^2 = S_T^2 + S_E^2",
        "note": "V=有效变异，I=系统误差(恒定偏差)，E=随机误差(均值0、与T独立)；信度只受 E 影响，效度受 I+E 影响。",
    },
    {
        "course": "心理测量",
        "name": "信度定义 & 效度上界定理",
        "latex": r"r_{XX} = \frac{S_T^2}{S_X^2} = 1 - \frac{S_E^2}{S_X^2}, \quad r_{XY} \le \sqrt{r_{XX}}",
        "note": "信度是效度的必要不充分条件；高信度未必高效度，低信度必然低效度（周老师口径：r_XY ≤ √r_XX）。",
    },
    {
        "course": "心理测量",
        "name": "斯皮尔曼-布朗公式 (Spearman-Brown)",
        "latex": r"r_{XX} = \frac{2 r_{hh}}{1 + r_{hh}}, \quad r_{kk} = \frac{k \cdot r_{XX}}{1 + (k - 1) r_{XX}}",
        "note": "左式用于奇偶分半信度校正（k=2）；右式用于测验长度增至原长 k 倍后的信度预测。",
    },
    {
        "course": "心理测量",
        "name": "测量标准误 (SEM) 与真分数 95% 置信区间",
        "latex": r"SE_M = S_X \sqrt{1 - r_{XX}}, \quad T \in [X - 1.96\,SE_M,\; X + 1.96\,SE_M]",
        "note": "信度越高，SEM 越小，估计真分数区间越窄；99% 置信区间系数改用 2.58。",
    },
    {
        "course": "心理测量",
        "name": "克伦巴赫 α 系数 (Cronbach's Alpha)",
        "latex": r"\alpha = \frac{k}{k - 1}\left(1 - \frac{\sum S_i^2}{S_X^2}\right)",
        "note": "同质性信度核心公式；二值计分(0/1)特例即为 KR-20 公式。",
    },
    {
        "course": "心理测量",
        "name": "吉尔福德猜测校正公式 (Guessing Correction)",
        "latex": r"S = R - \frac{W}{K - 1}, \quad C_P = \frac{K P - 1}{K - 1}",
        "note": "K 为选项数（多选题 4 选多有效组合 K=15）；出现负值说明运气差、诱答项具误导性或群体存在知识误区。",
    },
    {
        "course": "心理测量",
        "name": "常模分数换算 (Z / T / 离差智商 / 比率智商)",
        "latex": r"Z = \frac{X - \bar{X}}{S}, \quad T = 50 + 10Z, \quad \text{WDIQ} = 100 + 15Z, \quad \text{Ratio IQ} = \frac{MA}{CA} \times 100",
        "note": "正态分布核心比例：±1σ=68.26%（单侧超15.87%），±2σ=95.44%（单侧超2.28%）。切记比率智商是 MA/CA×100！",
    },
    {
        "course": "心理测量",
        "name": "项目反应理论 3PL 项目特征曲线 (IRT ICC)",
        "latex": r"P(\theta) = c + (1 - c) \frac{1}{1 + e^{-D a (\theta - b)}}",
        "note": "a=区分度(拐点斜率)，b=难度(拐点横坐标，越大越难)，c=猜测下渐近线；1PL(Rasch)固定 a=1,c=0。",
    },
    {
        "course": "认知心理学",
        "name": "韦伯定律与费希纳定律 (Weber-Fechner)",
        "latex": r"\frac{\Delta I}{I} = k, \quad S = K \log I",
        "note": "差别阈限 ΔI 与原刺激强度 I 成正比；心理感觉量 S 与物理刺激强度 I 的对数成正比。",
    },
    {
        "course": "认知心理学",
        "name": "信号检测论敏感度 d' (SDT)",
        "latex": r"d' = Z(\text{Hit}) - Z(\text{FA})",
        "note": "区分真实辨别力 d'（感官敏感性）与主观决策标准 β（保守/冒险反应偏向），分离感觉与决策。",
    },
    {
        "course": "认知心理学",
        "name": "Posner 空间线索促进与代价",
        "latex": r"\text{Benefit} = RT_{\text{neutral}} - RT_{\text{valid}}, \quad \text{Cost} = RT_{\text{invalid}} - RT_{\text{neutral}}",
        "note": "外源性线索 SOA<250ms 产生促进效应；SOA>300ms 发生返回抑制 (IOR)，有效线索反而更慢！",
    },
]

PARADIGMS = [
    {"course": "认知心理学", "name": "Posner 空间线索范式 (Spatial Cueing)", "measures": "内源性/外源性空间注意的促进(Benefit)、代价(Cost)与返回抑制(IOR)", "key_result": "短 SOA 有效线索快、无效线索慢；外源性长 SOA(>300ms) 出现 IOR 反转。"},
    {"course": "认知心理学", "name": "双耳分听与追随范式 (Dichotic Listening)", "measures": "选择性注意过滤器位置（早期选择 vs 衰减 vs 晚期选择）", "key_result": "鸡尾酒会效应（非追随耳听到自己名字）、语义穿梭证实过滤器并非全或无阻断。"},
    {"course": "认知心理学", "name": "Sperling 部分报告法 (Partial Report)", "measures": "图像记忆（感觉记忆）容量与极短保持时间", "key_result": "全部报告约 4.5 个字母，高/中/低音提示后部分报告可提取 9–12 个，延迟>1s 迅速消退。"},
    {"course": "认知心理学", "name": "Sternberg 短时记忆提取范式", "measures": "短时记忆搜索方式（系列穷尽 vs 系列自终 vs 平行）", "key_result": "肯定/否定探测的反应时随记忆集大小呈平行直线上升（斜率≈38ms/项）→ 系列穷尽搜索。"},
    {"course": "认知心理学", "name": "Stroop 效应 / 侧翼任务 (Flanker)", "measures": "自动化加工与抑制控制 / 知觉负荷理论", "key_result": "词义自动激活干扰颜色命名；高知觉负荷下无关干扰物自动被排除（支持知觉负荷理论）。"},
    {"course": "认知心理学", "name": "Carmichael (1932) 言语标签图形复现", "measures": "语言/图式对长时记忆表象的重构偏差", "key_result": "同一模糊图形配“窗帘”或“菱形”标签后，回忆重绘明显向标签原型偏移（25-26原卷图！）。"},
    {"course": "认知心理学", "name": "Shepard 心理旋转 & Kosslyn 心理扫描", "measures": "心理表象与真实知觉的「功能等价假说」", "key_result": "旋转反应时与角度成线性；心理扫描时间与地图两点距离成线性 → 空间与转换等价。"},
    {"course": "认知心理学", "name": "DRM 关联词表范式 & 误导信息效应", "measures": "错误记忆 (False Memory) 与记忆建构性", "key_result": "极高概率错误再认未呈现的关键诱饵词（如“睡觉”），证实激活扩散与来源监控失败。"},
    {"course": "发展心理学", "name": "偏好注视法 (PL) / 习惯化-去习惯化 / 违背预期 (VOE)", "measures": "前语言期婴儿的视觉分辨、记忆与核心物理知识（客体永久性）", "key_result": "注视时间差异证明区分能力；VOE 中对「不可能事件」注视更长说明婴儿早已有客体永久性预期。"},
    {"course": "发展心理学", "name": "视觉悬崖实验 (Visual Cliff)", "measures": "婴儿深度知觉 & 社会参照 (Social Referencing)", "key_result": "会爬婴儿回避深侧；面对模糊浅崖时看母亲微笑则爬过、看恐惧则退缩 → 社会参照。"},
    {"course": "发展心理学", "name": "三山实验 (Three Mountains Task)", "measures": "皮亚杰前运算阶段儿童的「自我中心主义 (Egocentrism)」", "key_result": "前运算儿童常选自己视角而非对面玩偶视角（注意：25-26真题易混坑——测自我中心，非元认知！）。"},
    {"course": "发展心理学", "name": "点红实验 (Rouge Test / 镜子测试)", "measures": "婴儿视觉自我认知（客体我 / Objective Self）", "key_result": "18–24 个月婴儿照镜子会摸自己鼻子上的红点，标志客体我形成。"},
    {"course": "发展心理学", "name": "错误信念任务 (Sally-Anne / 意外地点)", "measures": "心理理论 (Theory of Mind, ToM)", "key_result": "约 4 岁儿童能理解他人会持有与现实不符的错误信念，区分自己知道与别人以为。"},
    {"course": "发展心理学", "name": "陌生情境测验 (Strange Situation, Ainsworth)", "measures": "婴儿依恋类型（安全型 / 回避型 / 反抗型 / 混乱型）", "key_result": "以母亲离开与重聚时的反应为核心指标，安全型占多数且重聚迅速安抚。"},
    {"course": "发展心理学", "name": "白天-黑夜范式 (Day-Night Task)", "measures": "学前儿童执行功能中的「抑制控制 (Inhibitory Control)」", "key_result": "看太阳说“黑夜”、看月亮说“白天”，考察抑制优势反应的能力。"},
    {"course": "发展心理学", "name": "纵向 / 横断 / 序列设计 (Sequential Design)", "measures": "剥离年龄效应、同辈效应 (Cohort Effect) 与测量时代效应", "key_result": "横断易混同辈效应；纵向易耗损与练习效应；序列设计通过斜线对比彻底分离同辈效应。"},
]

EXAM_RULES = [
    {
        "course": "认知心理学",
        "title": "铁律 1：6 选 5 / 4 选 3 / 4 选 3 严禁全做！",
        "detail": "浙大《认知心理学》闭卷大题规定多做不加分且阅卷老师可能仅批改前 5 / 前 3 题，答题卡上务必删掉不选的题号。",
    },
    {
        "course": "认知心理学",
        "title": "铁律 2：实验设计题万能四步模板",
        "detail": "任何要求设计实验验证某现象（如 Posner 猴子实验、海马内隐/外显记忆测验）：①明确自变量与操纵水平；②明确因变量（RT/正确率）；③控制无关变量与随机化；④写出预期结果与推论。",
    },
    {
        "course": "发展心理学",
        "title": "铁律 3：皮亚杰四阶段核心特征与易混范式",
        "detail": "感知运动(0-2 客体永久性) → 前运算(2-7 自我中心/中心化/不守恒/泛灵论) → 具体运算(7-11 守恒/去中心化/可逆性) → 形式运算(11+ 假设演绎)。三山=自我中心，点红=客体我，视崖看妈妈=社会参照。",
    },
    {
        "course": "心理测量",
        "title": "铁律 4：校内周老师 vs 戴本教材双口径注意",
        "detail": "信效度关系优先写周老师课上口径（r_XY ≤ √r_XX，信度低效度必低、高效度必高信度）；比率智商严格为 MA/CA×100，离差智商 100+15Z。",
    },
]


def parse_senior_definitions() -> list[dict]:
    """Extract crisp bilingual terms from glossary.json + senior Cha Yichang definitions."""
    glossary = json.loads((DATA / "glossary.json").read_text(encoding="utf-8"))
    # Select high-priority terms across all 3 courses (~24 per course = 72 crisp cram terms)
    by_course: dict[str, list[dict]] = {"认知心理学": [], "发展心理学": [], "心理测量": []}
    for g in glossary:
        c = g.get("course", "")
        if c in by_course and len(by_course[c]) < 26:
            by_course[c].append({
                "course": c,
                "topic": g.get("topic", ""),
                "zh": g.get("zh", ""),
                "en": g.get("en", ""),
                "abbr": g.get("abbr", ""),
                "plain_def": g.get("plain_def", ""),
                "exam_trap": g.get("exam_trap", ""),
            })

    # Also mine top 15 crisp名解 from 查一畅 if available
    cha_file = HANDOFF_TEXT / "发展心理学" / "资料" / "发展心理学-名词解释-2022-查一畅.pdf.txt"
    cha_notes = []
    if cha_file.exists():
        txt = cha_file.read_text(encoding="utf-8")
        # Extract numbered or colon definitions cleanly
        for line in txt.splitlines():
            s = line.strip()
            m = re.match(r"^(?:\d+[\.、]\s*)?([\u4e00-\u9fa5A-Za-z（）()]{2,20})[：:]\s*(.{15,180})$", s)
            if m and len(cha_notes) < 20:
                term, dfn = m.group(1).strip(), m.group(2).strip()
                if not any(x["term"] == term for x in cha_notes):
                    cha_notes.append({"term": term, "definition": dfn})

    out_defs = []
    for c in ("认知心理学", "发展心理学", "心理测量"):
        out_defs.extend(by_course[c])
    return out_defs, cha_notes


def main() -> None:
    defs, cha_notes = parse_senior_definitions()
    payload = {
        "formulas": FORMULAS,
        "paradigms": PARADIGMS,
        "exam_rules": EXAM_RULES,
        "key_definitions": defs,
        "senior_cha_highlights": cha_notes,
    }
    out_path = DATA / "cheatsheets.json"
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"Built {out_path}: {len(FORMULAS)} formulas, {len(PARADIGMS)} paradigms, "
        f"{len(defs)} bilingual cram defs, {len(cha_notes)} senior Cha highlights."
    )


if __name__ == "__main__":
    main()
