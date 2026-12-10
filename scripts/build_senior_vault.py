#!/usr/bin/env python3
"""Parse and curate the highest-value senior-curated study archives into data/senior_vault.json."""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
TEXT_DIR = ROOT / "sources" / "handoff" / "检索文本"
OUT_JSON = ROOT / "data" / "senior_vault.json"


RADICAL_FIX = {
    "\u2e81": "厂",
    "\u2ea0": "民",
    "\u2ec0": "见",
    "\u2ec4": "西",
    "\u2ec5": "见",
    "\u2ec6": "角",
    "\u2ec9": "贝",
    "\u2ecb": "车",
    "\u2ecf": "长",
    "\u2ed3": "长",
    "\u2ed4": "门",
    "\u2ed8": "青",
    "\u2ed9": "韦",
    "\u2edb": "风",
    "\u2edc": "飞",
    "\u2edd": "食",
    "\u2ee2": "马",
    "\u2ee6": "鸟",
    "\u2ee8": "麦",
    "\u2ee9": "黄",
    "\u2eec": "齐",
    "\u2ef3": "龟",
}


def normalize_cjk(text: str) -> str:
    """Fix macOS PDFKit Kangxi Radical, CJK Radical Supplement & Compatibility Ideographs to standard UTF-8 CJK."""
    out: list[str] = []
    for ch in text:
        o = ord(ch)
        if ch in RADICAL_FIX:
            out.append(RADICAL_FIX[ch])
        elif 0x2F00 <= o <= 0x2FD5 or 0x2E80 <= o <= 0x2EFF or 0xF900 <= o <= 0xFAFF:
            out.append(unicodedata.normalize("NFKC", ch))
        elif ch == "\u200b" or ch == "\ufeff":
            continue
        else:
            out.append(ch)
    return "".join(out)


def clean_pdf_lines(raw: str) -> list[str]:
    text = normalize_cjk(raw).replace("\r\n", "\n")
    lines: list[str] = []
    for ln in text.splitlines():
        s = ln.rstrip()
        st = s.strip()
        if not st:
            lines.append("")
            continue
        if re.match(r"^===\s*Page\s*\d+\s*===$", st, re.I):
            continue
        if re.match(r"^\d{1,3}$", st):
            continue
        lines.append(s)
    return lines


def parse_xmind_tree(path: Path, slug: str, title: str, subtitle: str, chapter_no: str) -> dict[str, Any]:
    raw_lines = normalize_cjk(path.read_text(encoding="utf-8", errors="ignore")).replace("\r\n", "\n").splitlines()
    # Merge continuation lines that have 0 indent after an indented line (XMind multiline labels)
    entries: list[tuple[int, str]] = []
    for ln in raw_lines:
        if not ln.strip():
            continue
        indent = len(ln) - len(ln.lstrip(" \t"))
        label = re.sub(r"\s+", " ", ln.strip())
        if indent == 0 and entries and entries[-1][0] > 0:
            # XMind wraps multiline node notes at indent 0; attach to previous node
            prev_ind, prev_lbl = entries[-1]
            entries[-1] = (prev_ind, f"{prev_lbl} · {label}")
        else:
            entries.append((indent, label))

    root_label = entries[0][1] if entries else title
    root_node: dict[str, Any] = {"id": f"{slug}-0", "label": root_label, "children": []}
    stack: list[tuple[int, dict[str, Any]]] = [(-1, root_node)]
    nid = 1
    for indent, label in entries[1:]:
        node: dict[str, Any] = {"id": f"{slug}-{nid}", "label": label, "children": []}
        nid += 1
        while len(stack) > 1 and stack[-1][0] >= indent:
            stack.pop()
        stack[-1][1]["children"].append(node)
        stack.append((indent, node))

    return {
        "id": slug,
        "course": "认知心理学",
        "chapter_no": chapter_no,
        "title": title,
        "subtitle": subtitle,
        "node_count": nid,
        "tree": root_node,
    }


def parse_cog_mindmaps() -> list[dict[str, Any]]:
    mdir = TEXT_DIR / "认知心理学" / "思维导图"
    specs = [
        ("1_Intro.xmind.txt", "mm-01", "Ch 01", "绪论与认知史", "哲学先贤 · 行为主义批判 · 信息加工与研究方法"),
        ("2_Cog Neuro.xmind.txt", "mm-02", "Ch 02", "认知神经科学", "脑区功能组织 · 神经元 · EEG/fMRI/TMS 研究技术"),
        ("3.1_Sensation, Perception, and Attention.xmind.txt", "mm-03a", "Ch 03上", "感觉与知觉基础", "视觉通路 · 侧抑制与错觉 · 自下而上/自上而下"),
        ("3.2_Object Recognition (OR).xmind.txt", "mm-03b", "Ch 03下", "客体与面孔识别", "格式塔组织原则 · RBC 成分识别 · FFA 面孔失认"),
        ("4.1_Attention.xmind.txt", "mm-04a", "Ch 04上", "选择性与分散性注意", "双耳分听 · 过滤器/衰减/晚期选择 · Posner 线索"),
        ("4.2_Attention.xmind.txt", "mm-04b", "Ch 04下", "视觉搜索与注意缺陷", "特征整合 FIT · 平行/序列搜索 · 单侧忽略与 Balint"),
        ("5.1_Consciousness.xmind.txt", "mm-05a", "Ch 05上", "意识与无意识加工", "阈下启动 · 掩蔽 · 注意瞬脱 · 双眼竞争 · 自由意志"),
        ("5.2_Consciousness.xmind.txt", "mm-05b", "Ch 05下", "意识神经标志与元认知", "P3b/全局工作空间 · 元认知偏差/敏感度 · 睡眠巩固"),
        ("6_Memory.xmind.txt", "mm-06", "Ch 06", "记忆系统全景", "模态模型 · Baddeley 工作记忆 · 编码提取与健忘症"),
        ("7_知识的言语表征.xmind.txt", "mm-07", "Ch 07", "知识的言语与语义表征", "层级语义网络 · 扩散激活 · 典型性/范畴大小效应"),
        ("8_心理表象.xmind.txt", "mm-08", "Ch 08", "心理表象与空间认知", "功能等价假说 · 心理旋转/扫描 · 双重编码假说"),
        ("9_Language.xmind.txt", "mm-09", "Ch 09", "语言认知与相对论", "语音类别知觉 · 运动理论 · 词优效应 · 语言相对论"),
        ("10_问题解决.xmind.txt", "mm-10", "Ch 10", "问题解决与创造力", "手段-目的分析 · 心理定势 · 功能固着 · 顿悟"),
        ("11_individual differences.xmind.txt", "mm-11", "Ch 11", "认知个体差异与老龄化", "认知储备 · 超级年老者 · 个体差异研究视角"),
    ]
    maps: list[dict[str, Any]] = []
    for fname, slug, ch, title, sub in specs:
        p = mdir / fname
        if p.is_file():
            maps.append(parse_xmind_tree(p, slug, title, sub, ch))
    return maps


def parse_dev_def_cards() -> list[dict[str, Any]]:
    """Merge & deduplicate 查一畅(2022) + 名词解释整理 into structured flashcards."""
    cards: list[dict[str, Any]] = []
    seen_terms: set[str] = set()

    # 1. Primary: 发展心理学-名词解释-2022-查一畅.pdf.txt
    p1 = TEXT_DIR / "发展心理学" / "资料" / "发展心理学-名词解释-2022-查一畅.pdf.txt"
    lines = clean_pdf_lines(p1.read_text(encoding="utf-8", errors="ignore"))
    cur_ch = "1 绪论"
    cur_term = ""
    cur_def: list[str] = []

    def flush_card(source: str) -> None:
        nonlocal cur_term, cur_def
        if not cur_term:
            return
        term_clean = re.sub(r"^\d+[\.、]\s*", "", cur_term).strip()
        def_clean = re.sub(r"\s+", " ", "".join(cur_def)).strip()
        key = re.sub(r"[\s（）()a-zA-Z]+", "", term_clean).lower()
        if term_clean and def_clean and len(term_clean) <= 28 and key not in seen_terms:
            seen_terms.add(key)
            cards.append({
                "id": f"dev-def-{len(cards) + 1:03d}",
                "course": "发展心理学",
                "chapter": cur_ch,
                "term": term_clean,
                "definition": def_clean,
                "source": source,
            })
        cur_term = ""
        cur_def = []

    for ln in lines:
        st = ln.strip()
        if not st or st.startswith("发展心理学 2022") or st.startswith("深蓝"):
            continue
        if re.match(r"^\d+\s+[^\d：:]+$", st) and len(st) <= 24:
            flush_card("2022 查一畅名解宝典")
            cur_ch = st
            continue
        if re.match(r"^\d+\.\d+\s+", st):
            flush_card("2022 查一畅名解宝典")
            continue
        m = re.match(r"^([^：:]{2,26})[：:](.+)$", st)
        if m and not st.startswith(("例如", "注", "①", "②", "③", "特点", "包括", "表现")):
            flush_card("2022 查一畅名解宝典")
            cur_term = m.group(1).strip()
            cur_def = [m.group(2).strip()]
        elif cur_term:
            cur_def.append(st)
    flush_card("2022 查一畅名解宝典")

    # 2. Supplement: 名词解释整理.pdf.txt (32 high-frequency exam definitions)
    p2 = TEXT_DIR / "发展心理学" / "名词解释整理.pdf.txt"
    if p2.is_file():
        cur_ch = "高频冲刺名解补充"
        lines2 = clean_pdf_lines(p2.read_text(encoding="utf-8", errors="ignore"))
        for ln in lines2:
            st = ln.strip()
            if not st or st == "发展心理学 名词解释":
                continue
            m = re.match(r"^\d+[\.、]\s*([^：:]{2,24})[：:](.+)$", st)
            if m:
                flush_card("高频名解 32 题精编")
                cur_term = m.group(1).strip()
                cur_def = [m.group(2).strip()]
            elif cur_term:
                cur_def.append(st)
        flush_card("高频名解 32 题精编")

    return cards


# 100% textbook-verified canonical answer key for all 131 items in 概念填空练习.docx
DEV_FILL_ANSWERS: list[tuple[str, str, list[str], str]] = [
    # (chapter, answer, aliases, hint)
    ("01 绪论与研究方法", "外层系统", ["外系统", "exosystem"], "布朗芬布伦纳 5 系统：微观/中间/外层/宏观/历时"),
    ("01 绪论与研究方法", "敏感期", ["关键期", "sensitive period"], "最容易获得某反应、错过难以弥补的时期"),
    ("01 绪论与研究方法", "横断设计", ["横断研究", "横向研究", "横向设计"], "同一时间测不同年龄组"),
    ("01 绪论与研究方法", "可塑性", ["plasticity"], "神经与行为随环境刺激可变"),
    ("01 绪论与研究方法", "印刻", ["印刻现象", "imprinting"], "洛伦兹小鹅追随实验"),
    ("01 绪论与研究方法", "纵向设计", ["纵向研究", "追踪研究"], "长时间反复测同一批被试"),
    ("01 绪论与研究方法", "年龄特征", ["心理发展年龄特征"], "各年龄阶段一般、典型、本质特征"),
    ("01 绪论与研究方法", "世代效应", ["群体效应", "队列效应", "cohort effect"], "横断研究中不同出生年代带来的混淆"),
    ("01 绪论与研究方法", "主动式影响", ["主动式", "主动影响", "主动型基因环境相关"], "个体主动选择、改变与创造环境"),
    ("01 绪论与研究方法", "微观发生设计", ["微观发生法", "微观发生研究", "microgenetic"], "变化发生时短时间内密集反复测试"),
    ("01 绪论与研究方法", "普莱尔", ["Preyer", "威廉·普莱尔"], "1882《儿童心理》，科学儿童心理学奠基人"),
    ("01 绪论与研究方法", "中间系统", ["中系统", "mesosystem"], "连接两个微观系统（如家校关系）"),
    ("02 经典发展理论", "顺应", ["accommodation"], "修正原有图式以适应新经验（区别于同化）"),
    ("02 经典发展理论", "最近发展区", ["ZPD"], "独立解决水平与成人指导下潜在水平的差距"),
    ("02 经典发展理论", "短时记忆", ["工作记忆", "STM", "WM"], "信息加工模型中短暂、主动、有意识的加工区"),
    ("02 经典发展理论", "客体永久性", ["客体恒常性", "物体恒存", "object permanence"], "物体移出视线仍知其存在"),
    ("02 经典发展理论", "外层系统", ["外系统", "exosystem"], "儿童未直接参与但受其影响的系统"),
    ("02 经典发展理论", "中心化", ["自我中心化", "集中化", "centration"], "只注意单一维度（如液面高度）而忽略宽度"),
    ("02 经典发展理论", "自我中心言语", ["私语", "私人言语", "自言自语"], "3–7岁用外部言语调节自身行为"),
    ("02 经典发展理论", "平衡化", ["平衡", "equilibration"], "皮亚杰认为认知发展的内在动力"),
    ("02 经典发展理论", "守恒", ["conservation"], "具体运算阶段核心标志：量不随外形改变"),
    ("02 经典发展理论", "感觉登记", ["瞬时记忆", "感觉记忆"], "接收刺激暂存、不做解释的第一站"),
    ("02 经典发展理论", "图式", ["schema"], "有组织的思维或行为模式，认识事物基础"),
    ("02 经典发展理论", "假设演绎推理", ["假设-演绎思维", "抽象逻辑思维", "命题思维"], "形式运算阶段先构想多种可能再验证"),
    ("02 经典发展理论", "中间系统", ["中系统", "mesosystem"], "微观系统之间的相互联系"),
    ("02 经典发展理论", "内化", ["internalization"], "外部社会互动转化为内部心理机能"),
    ("02 经典发展理论", "类包含", ["层级分类", "多重分类", "class inclusion"], "理解“花”包含“蓝花”的层级关系"),
    ("03 语言发展", "快速映射", ["快速联结", "fast mapping"], "凯里提出：接触一两次即建立词-义联结"),
    ("03 语言发展", "过度概括", ["词义泛化", "过度泛化", "overextension"], "扩大词指代范围（四条腿都叫狗狗）"),
    ("03 语言发展", "知觉磁铁效应", ["感知磁铁效应", "perceptual magnet effect"], "库尔提出：母语原型元音拉近周边心理距离"),
    ("03 语言发展", "电报语", ["电报句", "telegraphic speech"], "18–24个月只留实词、省去功能词"),
    ("03 语言发展", "形态规则", ["语法规则", "构词规则", "屈折变化规则"], "Berko Wug 实验证明儿童掌握抽象构词规则"),
    ("03 语言发展", "过度规则化", ["过分规则化", "overregularization"], "将规则套用于不规则词（goed / foots）"),
    ("03 语言发展", "互斥原则", ["相互排斥原则", "mutual exclusivity"], "假设每个物体只有一个名称"),
    ("03 语言发展", "语言获得装置", ["LAD"], "乔姆斯基先天普遍语法核心机制"),
    ("03 语言发展", "儿童指向语", ["妈妈语", "母亲语", "儿向语", "IDS"], "语速慢、音调高、重音夸张的成人语体"),
    ("03 语言发展", "威廉姆斯综合征", ["威廉氏综合征", "Williams syndrome"], "智商较低但语言流利，支持语言领域特异性"),
    ("03 语言发展", "范畴知觉", ["类别知觉", "语音范畴知觉", "categorical perception"], "连续 VOT 声学变化被听成离散类别 ba/pa"),
    ("03 语言发展", "知觉重组", ["知觉窄化", "perceptual reorganization", "perceptual narrowing"], "6–12个月母语敏感上升、非母语辨别下降"),
    ("03 语言发展", "涌现联盟模型", ["浮现联盟模型", "emergentist coalition model"], "早知觉→中社会→晚语言线索综合模型"),
    ("03 语言发展", "关键期假说", ["语言关键期", "关键期", "critical period"], "勒纳伯格提出：出生至青春期是习得最佳窗口"),
    ("03 语言发展", "联合注意", ["共同注意", "joint attention"], "跟随成人视线/指点锁定所谈论物体"),
    ("04 智力发展", "流体智力", ["fluid intelligence"], "偏神经生理、受教育影响小、推理类比"),
    ("04 智力发展", "多元智力理论", ["多元智能理论"], "加德纳提出 8/9 种相对独立智力成分"),
    ("04 智力发展", "三元智力理论", ["成功智力理论", "智力三元论"], "斯滕伯格：情境、经验、成分三亚理论"),
    ("04 智力发展", "智力三维结构模型", ["三维智力结构理论", "智力结构理论"], "吉尔福德：内容×操作×产品 = 120 因素"),
    ("04 智力发展", "二因素论", ["智力二因素理论", "两因素论"], "斯皮尔曼：一般因素 G + 特殊因素 S"),
    ("04 智力发展", "比率智商", ["ratio IQ"], "注意勘误：MA ÷ CA × 100（绝不是 CA/MA）"),
    ("04 智力发展", "PASS模型", ["PASS理论", "PASS"], "Planning / Attention / Simultaneous / Successive"),
    ("04 智力发展", "情绪智力", ["情商", "EI", "EQ"], "萨洛维与梅耶：觉知、整合、理解、管理情绪"),
    ("04 智力发展", "神经可塑性", ["neural plasticity", "神经可塑性模型"], "加里克：神经系统改变突触结构以适应刺激"),
    ("04 智力发展", "动态评估", ["动态测验", "dynamic assessment"], "基于最近发展区，边干预指导边测潜能"),
    ("04 智力发展", "4", ["4岁", "四"], "布卢姆著名曲线：4岁获得50%，8岁获得80%"),
    ("04 智力发展", "考夫曼儿童成套评估测验", ["KABC", "考夫曼儿童智力测验"], "2.5–12.5岁，侧重同时/继时加工"),
    ("04 智力发展", "情境因素", ["环境情境", "情境", "内部动机"], "塞西生物-生态学理论强调情境与内部动机"),
    ("04 智力发展", "两头大", ["两极分化", "两极分布", "男性高变异性"], "男性高分与低分极端人数均多于女性"),
    ("04 智力发展", "晶体智力", ["crystallized intelligence"], "后天文化教育积累，随年龄持续增长"),
    ("05 情绪、气质与人格", "容易型", ["平易型", "容易抚养型"], "托马斯-切斯分类占约 40%，规律积极易适应"),
    ("05 情绪、气质与人格", "认生", ["陌生人焦虑", "怕生"], "约 6–8 个月出现，对陌生人警惕退缩"),
    ("05 情绪、气质与人格", "同一性对角色混乱", ["自我同一性对角色混乱", "同一性vs角色混乱"], "埃里克森青少年期（12–18岁）核心冲突"),
    ("05 情绪、气质与人格", "自我意识情绪", ["次级情绪", "复合情绪"], "18–24个月后出现：内疚、羞愧、尴尬、嫉妒、自豪"),
    ("05 情绪、气质与人格", "努力控制", ["刻意控制", "effortful control"], "罗斯巴特气质核心：抑制优势冲动执行次优势反应"),
    ("05 情绪、气质与人格", "自我", ["ego"], "弗洛伊德：本我(快乐)、自我(现实)、超我(道德)"),
    ("05 情绪、气质与人格", "社会参照", ["社会性参照", "情绪参照", "social referencing"], "模糊情境下看母亲表情决定靠近还是躲避"),
    ("05 情绪、气质与人格", "行为抑制", ["抑制型气质", "behavioral inhibition"], "凯根：对新异刺激退缩、恐惧、生理高唤醒"),
    ("05 情绪、气质与人格", "共情", ["移情", "同理心", "empathy"], "设身处地理解并体验与他人相似的情绪"),
    ("05 情绪、气质与人格", "性器期", ["生殖器期", "性蕾期", "phallic stage"], "3–6岁解决恋母/恋父情结，认同同性父母"),
    ("05 情绪、气质与人格", "勤奋对自卑", ["勤奋感对自卑感", "勤奋vs自卑"], "埃里克森学龄期（6–12岁）核心冲突"),
    ("05 情绪、气质与人格", "NEO-PI-R", ["NEO人格问卷", "大五人格问卷", "NEO-FFI"], "科斯塔与麦克雷编制的大五人格测量问卷"),
    ("05 情绪、气质与人格", "分离焦虑", ["separation anxiety"], "与主要照料者分离时哭泣反抗，依恋形成标志"),
    ("05 情绪、气质与人格", "非共享环境", ["非共享环境因素", "独特环境"], "使同一家庭兄弟姐妹产生差异的独特经历"),
    ("05 情绪、气质与人格", "恐惧", ["害怕", "fear"], "华生三种原始情绪：恐惧、愤怒、爱"),
    ("06 自我与心理理论", "意外地点任务", ["错误信念任务", "萨莉-安妮任务", "Maxi任务"], "经典一阶错误信念范式（巧克力被移动）"),
    ("06 自我与心理理论", "客我", ["客体我", "Me"], "詹姆斯区分主我(I)与经验的客我(Me)"),
    ("06 自我与心理理论", "点红实验", ["镜像自我识别", "镜子测试", "胭脂测试"], "18–24个月婴儿摸自己鼻子标志自我意识诞生"),
    ("06 自我与心理理论", "第三者观点采择阶段", ["相互观点采择", "旁观者观点采择", "第三者视角"], "塞尔曼阶段 3（10–12岁）：以中立第三方审视互动"),
    ("06 自我与心理理论", "延迟满足", ["delay of gratification"], "米切尔棉花糖实验：放弃即时小奖换长远大奖"),
    ("06 自我与心理理论", "心理理论", ["ToM", "Theory of Mind"], "理解他人信念、愿望、意图并据此预测行为"),
    ("06 自我与心理理论", "自尊", ["自我价值感", "self-esteem"], "对自我的价值判断与情感体验，呈 U 型趋势"),
    ("06 自我与心理理论", "个人领域", ["个人事务领域", "个人问题"], "选衣服/交朋友等属于个体偏好的非道德非习俗事务"),
    ("06 自我与心理理论", "三山实验", ["three mountains task"], "皮亚杰经典实验：检验前运算期空间自我中心"),
    ("06 自我与心理理论", "理论论", ["理论-理论", "theory-theory"], "认为儿童像科学家一样假设检验修正心理框架"),
    ("06 自我与心理理论", "泛化他人", ["概化他人", "generalized other"], "米德博弈阶段抽象出的整个社会群体规范"),
    ("06 自我与心理理论", "心理理论", ["错误信念理解", "错误信念"], "4–5岁通过错误信念任务是心理理论形成的关键标志"),
    ("06 自我与心理理论", "保护性乐观", ["积极自我偏向", "乐观偏差"], "学前儿童普遍高估自身能力以维持探索动力"),
    ("06 自我与心理理论", "前额叶", ["前额叶皮层", "PFC"], "执行功能、冲动抑制与长远规划的神经基础"),
    ("07 性别角色发展", "性别恒常性", ["gender constancy"], "科尔伯格第三阶段：外表服饰改变但性别永恒不变"),
    ("07 性别角色发展", "性别图式理论", ["gender schema theory"], "先形成性别朴素图式，再据此筛选记忆与指导行为"),
    ("07 性别角色发展", "双性化", ["心理双性化", "androgyny"], "贝姆提出：同时兼具高男性化与高女性化特质"),
    ("07 性别角色发展", "性别隔离", ["性别分离", "gender segregation"], "学前与小学期明显偏好同性伙伴、排斥异性"),
    ("07 性别角色发展", "性别刻板印象", ["gender stereotype"], "对男女职业/人格/行为的固定僵化看法"),
    ("07 性别角色发展", "内群体-外群体图式", ["性别适宜性", "是否符合自己性别"], "马丁-霍尔沃森第一水平：先判“适合男生还是女生”"),
    ("07 性别角色发展", "贝姆性别角色量表", ["BSRI", "Bem性别角色量表"], "将男性化与女性化设为两个独立维度"),
    ("07 性别角色发展", "阿尼玛", ["Anima"], "荣格原型：男性心灵中的女性意象（女性中为阿尼姆斯）"),
    ("07 性别角色发展", "空间能力", ["视觉空间能力", "心理旋转"], "男性在三维心理旋转等空间任务中平均占优"),
    ("07 性别角色发展", "同伴群体", ["同伴", "同龄群体"], "哈里斯群体社会化理论强调同伴而非家庭起主导"),
    ("07 性别角色发展", "5~7", ["5-7", "5~6", "6", "学前期"], "5–7岁性别刻板印象最为僵化，小学后变灵活"),
    ("07 性别角色发展", "采集", ["采集食物", "采集植物"], "进化心理学分工：男性狩猎(空间) vs 女性采集(位置记忆)"),
    ("07 性别角色发展", "社会性别", ["心理性别", "性别角色", "gender"], "与生理性(Sex)相对的社会文化心理范畴"),
    ("07 性别角色发展", "认同机制", ["同性父母认同", "恋母情结", "俄狄浦斯情结"], "弗洛伊德认为通过解决恋母/恋父情结认同同性父母"),
    ("07 性别角色发展", "观察学习", ["模仿", "榜样模仿", "替代强化"], "班杜拉社会学习理论：直接强化 + 观察模仿"),
    ("08 依恋、游戏与同伴", "陌生情境实验", ["陌生情境测验", "Strange Situation"], "安斯沃斯 8 幕母婴分离重聚程序"),
    ("08 依恋、游戏与同伴", "反抗型依恋", ["矛盾型依恋", "焦虑-矛盾型依恋", "不安全反抗型"], "分离极度痛苦，重聚既寻求接触又踢打抗拒"),
    ("08 依恋、游戏与同伴", "联合游戏", ["associative play"], "帕顿分类：一起玩、有交流借还，但无共同目标与分工"),
    ("08 依恋、游戏与同伴", "社会测量技术", ["同伴提名法", "社会测量法", "sociometry"], "让儿童提名最喜欢和最不喜欢的同学"),
    ("08 依恋、游戏与同伴", "争议型儿童", ["矛盾型儿童", "controversial"], "同时获得高“喜欢”与高“不喜欢”提名"),
    ("08 依恋、游戏与同伴", "分离焦虑", ["分离反抗"], "8–18个月明确依恋阶段的核心行为标志"),
    ("08 依恋、游戏与同伴", "同化", ["assimilation"], "皮亚杰：游戏是同化大于顺应，用来巩固已有图式"),
    ("08 依恋、游戏与同伴", "垂直关系", ["vertical relationship"], "哈特普：儿童与更有权力成人的互补关系（区别于水平同伴关系）"),
    ("08 依恋、游戏与同伴", "剩余精力说", ["精力过剩说"], "斯宾塞/席勒经典游戏理论：发泄多余精力"),
    ("08 依恋、游戏与同伴", "生物预置信号", ["依恋信号", "本能信号", "互惠调节"], "鲍尔比习性学观点：微笑/哭泣引发成人照料"),
    ("08 依恋、游戏与同伴", "印刻", ["印刻效应", "imprinting"], "洛伦兹小鹅跟随实验，依恋生物学基础"),
    ("08 依恋、游戏与同伴", "宣泄", ["情绪宣泄", "情感发泄", "治疗"], "埃里克森强调游戏的健康情感宣泄与自我疗愈作用"),
    ("08 依恋、游戏与同伴", "自证预言", ["自我实现预言", "皮格马利翁效应"], "社会期望反过来塑造儿童真实行为表现"),
    ("08 依恋、游戏与同伴", "敏感性", ["母亲敏感性", "照料者敏感性", "反应敏感性"], "准确感知婴儿信号并迅速适当回应，安全依恋关键"),
    ("08 依恋、游戏与同伴", "象征性游戏", ["假装游戏", "角色扮演游戏", "pretend play"], "2岁后以物代物、角色扮演（香蕉当电话）"),
    ("09 道德、亲社会与攻击", "道德两难故事法", ["两难故事法", "道德两难法"], "科尔伯格“海因兹偷药”问理由不问结论"),
    ("09 道德、亲社会与攻击", "暂停技术", ["隔离法", "暂时隔离", "time-out"], "移出强化环境冷静片刻，控制攻击最有效法之一"),
    ("09 道德、亲社会与攻击", "自律道德阶段", ["自律阶段", "合作道德阶段"], "9–10岁后认为规则可协商改变、看重行为动机"),
    ("09 道德、亲社会与攻击", "亲社会道德两难故事", ["亲社会两难故事"], "艾森伯格去除法律权威禁令，考察助人与私利冲突"),
    ("09 道德、亲社会与攻击", "工具性攻击", ["instrumental aggression"], "为抢玩具/占地盘等非伤害目的而攻击（区别于敌意性攻击）"),
    ("09 道德、亲社会与攻击", "后习俗水平", ["原则水平", "普遍伦理原则定向"], "科尔伯格最高水平：基于超越法律的普遍伦理原则"),
    ("09 道德、亲社会与攻击", "普遍共情", ["全局共情", "无差别共情", "global empathy"], "霍夫曼阶段1：婴儿分不清自我与他人，听哭就哭"),
    ("09 道德、亲社会与攻击", "内疚", ["内疚感", "罪恶感", "guilt"], "违反内部道德准则时的痛苦悔恨，超我惩罚自我"),
    ("09 道德、亲社会与攻击", "挫折-攻击假说", ["挫折攻击假说", "挫折-侵犯假说"], "多拉德提出：目标受阻产生挫折感引发攻击"),
    ("09 道德、亲社会与攻击", "对偶故事法", ["paired stories"], "皮亚杰比较“无意打碎15个杯子”与“偷吃打碎1个杯子”"),
    ("09 道德、亲社会与攻击", "客观后果", ["后果", "结果"], "他律道德阶段仅看行为的客观后果、忽视主观动机"),
    ("09 道德、亲社会与攻击", "角色扮演法", ["角色扮演", "移情训练"], "斯陶布让儿童扮演受害者/助人者增强亲社会意愿"),
    ("09 道德、亲社会与攻击", "惩罚与服从定向阶段", ["避罚服从取向", "惩罚与服从取向"], "科尔伯格阶段1：遵守规则只为避免惩罚"),
    ("09 道德、亲社会与攻击", "敌意性攻击", ["攻击行为", "反应性攻击"], "道奇信息加工模型：对他人意图做敌意归因导致挑衅伤害"),
    ("09 道德、亲社会与攻击", "内化定向阶段", ["深度内化阶段", "高度内化阶段"], "艾森伯格最高阶段：利他内化为个人价值观与责任"),
]


def parse_dev_fill_drills() -> list[dict[str, Any]]:
    p = TEXT_DIR / "发展心理学" / "概念填空练习.docx.txt"
    lines = [l.strip() for l in normalize_cjk(p.read_text(encoding="utf-8")).splitlines() if l.strip()]
    assert len(lines) == len(DEV_FILL_ANSWERS), f"Expected 131 lines, got {len(lines)}"
    drills: list[dict[str, Any]] = []
    for idx, (prompt, (ch, ans, aliases, hint)) in enumerate(zip(lines, DEV_FILL_ANSWERS), 1):
        drills.append({
            "id": f"dev-fill-{idx:03d}",
            "num": idx,
            "course": "发展心理学",
            "chapter": ch,
            "prompt": prompt,
            "answer": ans,
            "aliases": aliases,
            "hint": hint,
        })
    return drills


def clean_pdf_paged_lines(raw: str) -> list[tuple[int, int, str, bool]]:
    """Return list of (page_no, raw_indent, stripped_text, blank_before) with PDFKit bullet normalization."""
    text = normalize_cjk(raw).replace("\r\n", "\n")
    out: list[tuple[int, int, str, bool]] = []
    cur_page = 1
    saw_blank = True
    for ln in text.splitlines():
        st = ln.strip()
        if not st:
            saw_blank = True
            continue
        m_page = re.match(r"^===\s*Page\s*(\d+)\s*===$", st, re.I)
        if m_page:
            cur_page = int(m_page.group(1))
            continue
        if re.match(r"^\d{1,3}$", st):
            continue
        raw_indent = len(ln) - len(ln.lstrip(" \t"))
        # Normalize macOS PDFKit trailing bullets ("内容   ◦" / "内容   ▪") to leading bullets
        m_trail_bullet = re.match(r"^(.+?)\s+([◦▪●•])$", st)
        if m_trail_bullet:
            b = m_trail_bullet.group(2)
            st = f"{b} {m_trail_bullet.group(1).strip()}"
            raw_indent = max(raw_indent, 4 if b == "◦" else 7)
        out.append((cur_page, raw_indent, st, saw_blank))
        saw_blank = False
    return out


def beautify_guide_text(text: str) -> str:
    """Repair PDF-corrupted math formulas into KaTeX $...$ and polish dashes/spacing."""
    s = text.strip()
    # Clean PDF dashes between words (-- or ---) into Chinese em-dash
    s = re.sub(r"(?<=[\u4e00-\u9fff）\)A-Za-z0-9])\s*-{2,3}\s*(?=[\u4e00-\u9fff（\(A-Za-z0-9])", "——", s)
    # Repair known Psychometrics PDF formula drops / superscript loss
    s = re.sub(r"SX2\s*=\s*ST2\s*\+\s*SE\s*2", r"$S_X^2 = S_T^2 + S_E^2$", s)
    s = re.sub(r"D\s*=\s*PH\s*[−\-]\s*PL", r"$D = P_H - P_L$", s)
    s = re.sub(r"[Δ∆]\s*=\s*13\s*\+\s*4\s*[·∙\*]\s*Z", r"$\\Delta = 13 + 4Z$", s)
    s = re.sub(r"IQ\s*=\s*15\s*\*\s*Z\s*\+\s*100", r"$IQ = 100 + 15Z$", s)
    s = re.sub(r"IQ\s*=\s*[（(]MA/CA[）)]\s*[×\*]\s*100", r"$IQ = \\frac{MA}{CA} \\times 100$", s)
    s = re.sub(r"DQ\s*=\s*\(DA/CA\)\s*[∙·×\*]\s*100", r"$DQ = \\frac{DA}{CA} \\times 100$", s)
    s = re.sub(r"T\s*=\s*50\s*\+\s*10\(X\s*[−\-]\s*Xmean\)/SD", r"$T = 50 + 10 \\cdot \\frac{X - \\bar{X}}{SD}$", s)
    s = re.sub(r"ε\(x\)\s*=\s*x\s*[—\-]\s*x\*", r"$\\varepsilon(x) = x - x^*$", s)
    s = re.sub(r"高低分组通过率平均值\s*P\s*=\s*（前后27%）", r"高低分组通过率平均值 $P = \\frac{P_H + P_L}{2}$（前后 27%）", s)
    s = re.sub(r"猜测概率校正（Guilford）\s*CP\s*=$", r"猜测概率校正（Guilford）：$CP = \\frac{KP - 1}{K - 1}$", s)
    s = re.sub(
        r"效度始终小于信度。\s*rXX\s*=\s*rXY",
        r"效度始终受限于信度：$r_{xy}^2 \\le r_{xx}$（即 $|r_{xy}| \\le \\sqrt{r_{xx}}$；原件此处符号缺失，以公式卡纠偏为准）",
        s,
    )
    s = re.sub(
        r"数学定义（真分数理论）：\s*S\s+→rxx（信度系数）\s+rXT（指数.*",
        r"数学定义（真分数理论）：$r_{xx} = \\frac{S_T^2}{S_X^2}$（信度系数），$r_{XT} = \\sqrt{r_{xx}}$（信度指数）",
        s,
    )
    s = s.replace("潜在特质(θ)", r"潜在特质 ($\theta$)")
    s = re.sub(r"克[伦隆]巴赫\s*α\s*系数", r"克隆巴赫 $\\alpha$ 系数", s)
    s = re.sub(r"\s{3,}", "  ", s)
    return s


_STRUCT_MARKER_RE = re.compile(
    r"^(?:"
    r"[①②③④⑤⑥⑦⑧⑨⑩•◦●▪\*]|"
    r"-\s*[\u4e00-\u9fffA-Za-z]|"
    r"\(\d+\)|（\d+）|（[一二三四五六七八九十]+）|"
    r"[a-zA-Z][、\.．]\s*|"
    r"\d+[\.、]\s*[^\d]|"
    r"(?:优点|缺点|不足|局限|注意|注|例如|线性模型|结论|意义|特点|步骤|分类)[：:]|"
    r"E\.g\."
    r")"
)

_STANDALONE_SUBHEAD_RE = re.compile(r"^[\u4e00-\u9fffA-Za-z0-9（）\(\)]{2,14}[：:]$")


def _should_merge_wrap(
    prev_text: str,
    prev_indent: int,
    cur_text: str,
    cur_indent: int,
    blank_before: bool,
    style: str,
) -> bool:
    if not prev_text or not cur_text:
        return False
    # For indented RV outlines, NEVER merge lines at different indentation levels!
    if style == "rv" and (blank_before or abs(cur_indent - prev_indent) > 1):
        return False
    # Priority 1: Previous line ended with a tiny 1-6 char stub right after sentence punctuation ("纯正值。操作" + "定义：...")
    if not blank_before and re.search(r"[。！？；][^\s。！？；：]{1,6}$", prev_text) and not re.match(r"^[①②③④⑤⑥⑦⑧⑨⑩•◦●▪（(]", cur_text):
        return True
    # Never merge if next line clearly starts a structural marker
    if _STRUCT_MARKER_RE.match(cur_text):
        return False
    # Previous line ended with explicit terminal punctuation -> do not merge
    if prev_text.endswith(("。", "！", "？", "；", "：", ":")):
        return False
    # Standalone clean subheading ("误差的来源：") stays separate unless prev ended with dangling connector ("误差的")
    if _STANDALONE_SUBHEAD_RE.match(cur_text):
        if prev_text.endswith(("的", "之", "与", "和", "或", "及", "其", "为", "是", "对", "在", "于")):
            return True
        return False
    # Mid-clause dangling punctuation or connector
    if prev_text.endswith(("，", ",", "、", "（", "(", "“", '"', "+", "=", "的", "之", "与", "和", "或")):
        return True
    # RV / indented guides: ONLY merge genuine right-margin wraps (prev >= 38 chars & next does not start a new "概念：" item)
    if style == "rv":
        if (
            not blank_before
            and abs(cur_indent - prev_indent) <= 1
            and len(prev_text) >= 38
            and not re.match(r"^[^：:。，]{2,22}[：:]", cur_text)
        ):
            return True
    else:
        if not blank_before and len(prev_text) >= 36 and not re.match(r"^[^：:。，]{2,20}[：:]", cur_text):
            return True
    return False


def _split_lead_body(text: str) -> tuple[str, str]:
    """Split '概念名：解释内容' or '概念名——解释内容' into (lead, body) for scannable bold labels."""
    # Prefer colon if inside first 26 chars and outside unbalanced parens
    for sep in ("：", ":", "——"):
        idx = text.find(sep)
        if 1 < idx <= 26 and idx + len(sep) < len(text) - 1:
            lead = text[:idx].strip()
            # Avoid splitting inside parentheses
            if lead.count("（") != lead.count("）") or lead.count("(") != lead.count(")"):
                continue
            body = text[idx + len(sep) :].strip()
            if body and not lead.endswith(("。", "，", "；")):
                return lead, body
    return "", text


def _classify_guide_line(
    text: str,
    indent: int,
    style: str,
    min_indent: int,
    item_id: str,
    page: int,
) -> dict[str, Any]:
    clean = beautify_guide_text(text)
    level = 1
    kind = "item"
    marker = ""
    rest = clean

    if style == "note13":
        m_grp = re.match(r"^([（(](?:\d+|[一二三四五六七八九十]+)[）)])\s*(.+)$", clean)
        m_abc = re.match(r"^([a-zA-Z])[、\.．]\s*(.+)$", clean)
        m_cir = re.match(r"^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.+)$", clean)
        m_num = re.match(r"^(\d{1,2})\s+([\u4e00-\u9fffA-Za-z].+)$", clean)
        m_dash = re.match(r"^[-•◦▪]\s*(.+)$", clean)
        if m_grp:
            level, kind, marker, rest = 0, "group", m_grp.group(1), m_grp.group(2).strip()
        elif m_abc:
            level, kind, marker, rest = 1, "subhead", m_abc.group(1).lower(), m_abc.group(2).strip()
        elif _STANDALONE_SUBHEAD_RE.match(clean):
            level, kind, marker, rest = 1, "subhead", "", clean.rstrip("：:")
        elif m_cir:
            level, kind, marker, rest = 2, "item", m_cir.group(1), m_cir.group(2).strip()
        elif m_num and indent >= 3:
            level, kind, marker, rest = 2, "subitem", m_num.group(1), m_num.group(2).strip()
        elif m_dash:
            level, kind, marker, rest = 2, "subitem", "•", m_dash.group(1).strip()
        else:
            level, kind, marker, rest = 1, "note", "", clean
    elif style == "outline":
        m_grp = re.match(r"^([（(](?:[一二三四五六七八九十]+|\d+)[）)])\s*(.+)$", clean)
        m_c = re.match(r"^[◦•]\s*(.+)$", clean)
        m_sq = re.match(r"^[▪■]\s*(.+)$", clean)
        m_cir = re.match(r"^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.+)$", clean)
        if m_grp:
            level, kind, marker, rest = 0, "group", m_grp.group(1), m_grp.group(2).strip()
        elif m_c:
            level, kind, marker, rest = 1, "item", "◦", m_c.group(1).strip()
        elif m_sq:
            level, kind, marker, rest = 2, "subitem", "▪", m_sq.group(1).strip()
        elif m_cir:
            level, kind, marker, rest = 2, "item", m_cir.group(1), m_cir.group(2).strip()
        elif indent <= 2 and len(clean) <= 26 and not clean.endswith(("。", "！", "？")):
            level, kind, marker, rest = 0, "group", "", clean
        else:
            level, kind, marker, rest = 2, "note", "", clean
    else:  # rv (indented outline from 猹猹 2022-RV)
        rel = max(0, indent - min_indent)
        m_cir = re.match(r"^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.+)$", clean)
        if m_cir:
            level, kind, marker, rest = 2, "item", m_cir.group(1), m_cir.group(2).strip()
        elif rel <= 1 and len(clean) <= 34 and not clean.endswith(("。", "！", "？")):
            level, kind, marker, rest = 0, "group", "", clean
        elif rel <= 4:
            level, kind, marker, rest = 1, "item", "•", clean
        elif rel <= 7:
            level, kind, marker, rest = 2, "subitem", "◦", clean
        else:
            level, kind, marker, rest = 3, "note", "", clean

    lead, body = ("", rest) if kind == "group" else _split_lead_body(rest)
    return {
        "id": item_id,
        "level": level,
        "kind": kind,
        "marker": marker,
        "lead": lead,
        "body": body,
        "text": clean,
        "page": page,
    }


def parse_numbered_guide(
    path: Path,
    guide_id: str,
    course: str,
    title: str,
    author: str,
    badge: str,
    why_pick: str,
    chapter_re: str,
    sub_re: str,
    skip_until_re: str | None = None,
    style: str = "rv",
    pdf_doc_id: str = "",
    pdf_page_count: int = 0,
) -> dict[str, Any]:
    raw_lines = clean_pdf_paged_lines(path.read_text(encoding="utf-8", errors="ignore"))
    chapters: list[dict[str, Any]] = []
    cur_ch: dict[str, Any] | None = None
    cur_sec: dict[str, Any] | None = None
    started = skip_until_re is None

    def flush_sec() -> None:
        nonlocal cur_sec
        if cur_ch is not None and cur_sec is not None:
            # 1. Smart PDF wrap merge
            merged: list[tuple[int, int, str]] = []  # (page, indent, text)
            for pg, ind, s, blank_before in cur_sec["_lines"]:
                if not s:
                    continue
                if merged and _should_merge_wrap(merged[-1][2], merged[-1][1], s, ind, blank_before, style):
                    prev_pg, prev_ind, prev_s = merged[-1]
                    joiner = " " if (prev_s[-1].isascii() and prev_s[-1].isalnum() and s[0].isascii() and s[0].isalnum()) else ""
                    combined = prev_s + joiner + s
                    # Split trailing glued subheading like "...测量值与实际值的差异。误差的种类："
                    m_tail_head = re.match(r"^(.+[。！？])([\u4e00-\u9fffA-Za-z0-9（）\(\)]{2,12}[：:])$", combined)
                    if m_tail_head:
                        merged[-1] = (prev_pg, prev_ind, m_tail_head.group(1).strip())
                        merged.append((pg, prev_ind, m_tail_head.group(2).strip()))
                    else:
                        merged[-1] = (prev_pg, prev_ind, combined)
                else:
                    merged.append((pg, ind, s))

            if merged:
                min_ind = min(ind for _, ind, _ in merged)
                sec_id = f"{guide_id}-s{len(chapters)}_{len(cur_ch['sections'])}"
                items: list[dict[str, Any]] = []
                for idx, (pg, ind, txt) in enumerate(merged[:65]):
                    items.append(_classify_guide_line(txt, ind, style, min_ind, f"{sec_id}-i{idx}", pg))
                pages = [it["page"] for it in items if it.get("page")]
                cur_ch["sections"].append({
                    "id": sec_id,
                    "heading": cur_sec["heading"],
                    "page_start": min(pages) if pages else cur_sec.get("page_start", 1),
                    "page_end": max(pages) if pages else cur_sec.get("page_start", 1),
                    "points": [it["text"] for it in items],
                    "items": items,
                })
        cur_sec = None

    for pg, ind, st, blank_before in raw_lines:
        if not started:
            if skip_until_re and re.match(skip_until_re, st):
                started = True
            else:
                continue
        if re.match(chapter_re, st) and len(st) <= 44:
            flush_sec()
            cur_ch = {"id": f"{guide_id}-c{len(chapters) + 1}", "title": st, "page_start": pg, "page_end": pg, "sections": []}
            chapters.append(cur_ch)
            cur_sec = {"heading": "核心要点", "page_start": pg, "_lines": []}
            continue
        if cur_ch is not None and re.match(sub_re, st) and len(st) <= 56:
            flush_sec()
            cur_sec = {"heading": st, "page_start": pg, "_lines": []}
            continue
        if cur_ch is None:
            cur_ch = {"id": f"{guide_id}-c1", "title": "总览与导论", "page_start": pg, "page_end": pg, "sections": []}
            chapters.append(cur_ch)
            cur_sec = {"heading": "核心要点", "page_start": pg, "_lines": []}
        if cur_sec is None:
            cur_sec = {"heading": "核心要点", "page_start": pg, "_lines": []}
        cur_sec["_lines"].append((pg, ind, st, blank_before))

    flush_sec()
    real_chapters = [c for c in chapters if sum(len(s["points"]) for s in c["sections"]) >= 2]
    for ch in real_chapters:
        ch_pages = [s["page_start"] for s in ch["sections"] if s.get("page_start")] + [s["page_end"] for s in ch["sections"] if s.get("page_end")]
        if ch_pages:
            ch["page_start"] = min(ch_pages)
            ch["page_end"] = max(ch_pages)
    total_points = sum(sum(len(s["points"]) for s in c["sections"]) for c in real_chapters)
    return {
        "id": guide_id,
        "course": course,
        "title": title,
        "author": author,
        "badge": badge,
        "why_pick": why_pick,
        "pdf_doc_id": pdf_doc_id,
        "pdf_page_count": pdf_page_count,
        "chapter_count": len(real_chapters),
        "point_count": total_points,
        "chapters": real_chapters,
    }


def build_curated_index() -> dict[str, Any]:
    return {
        "认知心理学": {
            "verdict": "以 14 份全章 XMind 思维导图搭骨架 + 猹猹 2022-RV 补双语详解；旧版 50 页《复习资料》可跳过（含比率智商 CA/MA 笔误且与 RV 重复）。",
            "must_use": [
                {"name": "14 章全套 XMind 思维导图", "role": "交互记忆脑图 · 全景框架", "reason": "把 11 大章全部实验范式、理论模型与证据压成清晰树状结构，支持一键遮罩叶节点自测。"},
                {"name": "猹猹《认知心理学-2022-RV》（82 页）", "role": "双语细节与机制字典", "reason": "浙大心理学系封神级笔记，中英术语与实验逻辑比 50 页版更完整、且无公式笔误。"},
            ],
            "skip_or_secondary": [
                "《复习资料.pdf》（50 页）：与 2022-RV 高度重叠，且第 48–49 页把比率智商误写成 CA/MA。",
                "7 张旧成绩组成截图：为往年考核比例，请以本学期第 15 讲王英英老师最新说明为准。",
            ],
        },
        "发展心理学": {
            "verdict": "查一畅名解 + 131 题概念填空专治 70 分客观碎细节短板；金楠/周边课程提纲做全章年龄阶段核对；其余零散个人笔记按需回查即可。",
            "must_use": [
                {"name": "《概念填空练习》（131 题完整补全标准答案）", "role": "主动回忆挖空靶场", "reason": "直击发心 70 分选择/填空碎细节，连课堂少讲的「性别角色发展」都专门配了 15 题！"},
                {"name": "查一畅《发展心理学名词解释 2022》+ 高频 32 题", "role": "翻转背诵闪卡（可直入 SRS）", "reason": "按章收录 140+ 条考场踩分定义，点卡片即可翻面自检或一键加入今日复习队列。"},
                {"name": "金楠、周边《发展心理学课程提纲》", "role": "全章系统提纲 + 毕生发展时间轴", "reason": "紧扣苏彦捷第 2 版教材，完整补齐课堂一笔带过的年龄节点、性别/动作/家庭细节。"},
            ],
            "skip_or_secondary": [
                "《发心-内容整理-2022-张韩绎.pdf》：底层字库编码异常直接提取乱码，内容与金楠提纲高度重叠。",
                "《复习98上其他人的/笔记1、笔记2、1027/1127 零散文档》：碎片化重复度高，已有全套提纲与 54 讲原话无需重复刷。",
            ],
        },
        "心理测量": {
            "verdict": "《13 页考前速通笔记》抓公式步骤与计算套路 + 猹猹《心理测量-2022-RV》补经典量表与开放论述弹药；记得避开第 15 讲明确不考的测验等值。",
            "must_use": [
                {"name": "《心理测量 13 页速通笔记》", "role": "手算公式步骤速查卡", "reason": "浓缩全册核心公式与计算步骤（真分数、信度、SEM 置信区间、项目分析、常模），考前 2 小时通刷利器。"},
                {"name": "猹猹《心理测量-2022-RV》（6.1 万字）", "role": "深度量表对比 & 论述弹药库", "reason": "与认知 RV 同作者出品，五大经典量表、智力/人格测验优缺点与测量误差分析极全，专攻 30 分开放论述题。"},
            ],
            "skip_or_secondary": [
                "《心理测量 复习资料.pdf》：为精简提纲，内容完全被「13 页笔记 + 2022-RV」覆盖。",
                "注意：13 页笔记把「常模」标成了解，但历年卷多次考 Z/T 分数换算与常模作用，务必掌握！",
            ],
        },
    }


def build_errata() -> list[dict[str, Any]]:
    return [
        {
            "id": "err-01",
            "course": "认知心理学",
            "source_doc": "认知《复习资料.pdf》第 48–49 页",
            "wrong": "把比率智商公式误写成 CA / MA（实足年龄除以心理年龄）",
            "correct": "比率智商 = 心理年龄 (MA) ÷ 实足年龄 (CA) × 100（已与苏彦捷教材、发展提纲、测量笔记三方核实）。",
        },
        {
            "id": "err-02",
            "course": "心理测量",
            "source_doc": "心理测量《历年卷.docx》2024–2025 春夏第 2 题学生答案",
            "wrong": "把信效度方差分解写成一次项 r_xy",
            "correct": "按《心理与教育测量》第四版 p.62–63，方差分解使用平方项 r_xy² ≤ r_xx（决定系数）；文字答「高信度是高效度的必要而非充分条件」。",
        },
        {
            "id": "err-03",
            "course": "发展心理学",
            "source_doc": "发展 2024–2025 微辅修填空第 2 题回忆答案",
            "wrong": "同时括注「中心化（去中心化思维）」，容易背反",
            "correct": "儿童不能理解守恒是因为前运算期的「思维中心化」（或「缺乏去中心化能力」），例如倒水实验只看高度、忽略宽度。",
        },
        {
            "id": "err-04",
            "course": "心理测量",
            "source_doc": "心理测量《13 页笔记》标注",
            "wrong": "把「常模与标准分数」标为“了解”",
            "correct": "历年 7 学期卷中高频考查「常模定义、为何必须使用常模、Z/T 分数与离差智商换算」，必须熟练掌握！同时记住本学期第 15 讲明确「测验等值」「目标参照测验」不考。",
        },
        {
            "id": "err-05",
            "course": "发展心理学",
            "source_doc": "金楠、周边《课程提纲》往年“不重要”批注",
            "wrong": "误信往年“了解即可/不重要”标注而跳过后半本书",
            "correct": "提纲作者本人自嘲“毒奶”：连续两届压轴 20 分大题（父母教养方式、游戏对儿童心理发展的意义）都出在后半本书！考前务必通扫全书客观与大题骨架。",
        },
    ]


def build_dev_timeline() -> list[dict[str, Any]]:
    return [
        {
            "stage": "产前期",
            "age": "受孕 – 出生",
            "piaget": "生理神经发育奠基（胚芽期 0–2周 → 胚胎期 3–8周器官形成最易致畸 → 胎儿期 9周–出生）",
            "erikson": "—",
            "language": "胎儿后期可听见并习惯化母亲语音韵律",
            "social": "遗传×环境交互（苯丙酮尿症 PKU 饮食干预；致畸剂敏感窗口）",
            "exam_key": "胚胎期致畸最严重；胎儿期仍受致畸剂影响（选错题高频坑）",
        },
        {
            "stage": "婴儿期",
            "age": "0 – 2 岁",
            "piaget": "感知运动阶段（0–2岁）：动作探索、延迟模仿、客体永久性（8–12月起）",
            "erikson": "基本信任 vs 不信任（0–1岁）→ 自主 vs 羞怯怀疑（1–3岁）",
            "language": "世界公民(0–6m)→知觉窄化(6–12m)→单词句(12m)→词汇爆炸/快速映射(18m)→电报语(18–24m)",
            "social": "认生(6m)、分离焦虑(8m)、社会参照/视崖(12m)、陌生情境依恋、点红自我意识(18–24m)",
            "exam_key": "视觉发育最晚；自我意识情绪 18–24m 出现；习惯化/违背预期范式",
        },
        {
            "stage": "幼儿期（学前）",
            "age": "2 – 6 岁",
            "piaget": "前运算阶段（2–7岁）：泛灵论、自我中心（三山实验）、中心化（不守恒）、不可逆",
            "erikson": "主动 vs 内疚（3–6岁）；弗洛伊德性器期（3–6岁形成超我）",
            "language": "过度规则化（goed/foots）、自我中心言语（维果茨基：3–7岁调节行为）",
            "social": "象征性/假装游戏、心理理论里程碑（4–5岁通过萨莉-安妮错误信念）、5–7岁性别刻板印象最僵化",
            "exam_key": "白天黑夜/熊龙抑制任务；皮亚杰他律道德（看客观后果）；保护性乐观",
        },
        {
            "stage": "童年期（学龄）",
            "age": "6 – 12 岁",
            "piaget": "具体运算阶段（7–11岁）：去中心化、可逆性、守恒、类包含、传递性（依赖具体事物）",
            "erikson": "勤奋 vs 自卑（6–12岁，核心任务获得胜任感/能力感）",
            "language": "元语言意识增强、记忆策略（复述→组织→精细加工，警惕产生缺陷 vs 利用缺陷）",
            "social": "性别恒常性、性别隔离、同伴接纳 5 类型（社会测量）、塞尔曼第三者视角（10–12岁）、自尊小学阶段下降",
            "exam_key": "9–10岁进入自律道德（看动机）；性别刻板印象灵活性提升",
        },
        {
            "stage": "青少年期",
            "age": "12 – 18 岁",
            "piaget": "形式运算阶段（11岁+）：假设-演绎推理、抽象命题运算（A>B>C）",
            "erikson": "自我同一性 vs 角色混乱（玛西亚四状态：达成/延缓/早闭/扩散）",
            "language": "抽象隐喻、辩论与元认知监控成熟",
            "social": "前额叶成熟滞后于边缘情绪系统导致冒险冲动；自尊青春期回升；科尔伯格习俗→后习俗道德",
            "exam_key": "青少年冒险 = 前额叶晚熟；科尔伯格海因兹两难按理由判阶段",
        },
    ]


def build_psy_formula_cards() -> list[dict[str, Any]]:
    return [
        {
            "id": "pf-01",
            "category": "真分数与误差",
            "title": "经典真分数理论 (CTT) 与三大基本假设",
            "formula": r"X = T + E, \quad E(E) = 0, \quad \rho_{TE} = 0, \quad \rho_{E_1 E_2} = 0",
            "steps": [
                "默写观测分分解：观测分数 X = 真分数 T + 随机误差 E（不含系统误差）",
                "默写三条假设：① 多次测量随机误差期望为 0；② 真分数与随机误差不相关；③ 两次平行测验的误差之间不相关",
                "推出方差分解公式：S_X² = S_T² + S_E²，信度 r_xx = S_T² / S_X² = 1 - S_E² / S_X²",
            ],
            "trap": "系统误差会稳定混入真分数 T 中，只影响「效度」，不降低「信度」！",
        },
        {
            "id": "pf-02",
            "category": "信度计算",
            "title": "分半信度 & 斯皮尔曼-布朗校正公式",
            "formula": r"r_{xx} = \frac{2 r_{hh}}{1 + r_{hh}}, \qquad r_{kk} = \frac{k \cdot r_{11}}{1 + (k - 1) r_{11}}",
            "steps": [
                "先看清题目给的是「半卷相关 r_hh」还是「已校正的全卷信度」",
                "奇偶分半算出的 r_hh 只是半卷信度，必须代入 2r/(1+r) 还原全卷信度",
                "若题目问「题目加长到 k 倍后信度是多少」或「达到 0.90 需扩充几倍」，用通式反解 k",
            ],
            "trap": "前提：两半测验方差相等；若方差不等改用弗拉纳根公式或卢伦公式。",
        },
        {
            "id": "pf-03",
            "category": "信度计算",
            "title": "克隆巴赫 α 系数（内部一致性信度）",
            "formula": r"\alpha = \frac{k}{k - 1} \left( 1 - \frac{\sum S_i^2}{S_X^2} \right)",
            "steps": [
                "数清题目数 k（注意不是被试人数 N！）",
                "把每道题的方差 S_i² 求和得 ∑S_i²，除以总分方差 S_X²",
                "用 1 减去比值，再乘以 k/(k-1) 得最终 α（0–1 之间）",
            ],
            "trap": "若题干给的是每题「标准差 S_i」而非「方差 S_i²」，千万记得先平方再求和！",
        },
        {
            "id": "pf-04",
            "category": "信度与置信区间",
            "title": "测量标准误 (SEM) 与真分数 95% 置信区间",
            "formula": r"SE = S_X \sqrt{1 - r_{xx}}, \qquad 95\%\text{ CI} = X \pm 1.96 \cdot SE",
            "steps": [
                "先算出测验信度 r_xx（若是复本数据，先算两组皮尔逊相关得 r_xx）",
                "代入 SE = S_X × √(1 - r_xx)，注意 S_X 是观测总分标准差",
                "95% 置信区间用 X ± 1.96 × SE；99% 用 X ± 2.58 × SE（简算可看题目是否允许取 2）",
            ],
            "trap": "高频错点：忘记对 (1 - r_xx) 开根号，或者误把方差当标准差代入！",
        },
        {
            "id": "pf-05",
            "category": "信效度关系",
            "title": "信度与效度的数学上界关系（勘误重点）",
            "formula": r"r_{xy}^2 \le r_{xx} \implies |r_{xy}| \le \sqrt{r_{xx}}",
            "steps": [
                "先写定性金句：高信度是高效度的「必要非充分条件」",
                "再写方差分解：真分数方差 = 有效方差 + 无关系统方差，故 r_xy² ≤ r_xx",
                "结论：效度系数的绝对值永远不可能超过信度系数的平方根 √r_xx",
            ],
            "trap": "严禁照抄往年学生错误答案写成一次项 r_xy ≤ r_xx！必须是平方项 r_xy² ≤ r_xx。",
        },
        {
            "id": "pf-06",
            "category": "项目分析",
            "title": "难度 P、区分度 D 与多选题猜测校正（超高频坑！）",
            "formula": r"CP = \frac{K \cdot P - 1}{K - 1}, \qquad D = P_H - P_L",
            "steps": [
                "先算通过率 P = 答对人数 / 总人数；高低分组各取 27% 算区分度 D = P_H - P_L",
                "确定选项组合总数 K：四选一单选 K=4；是非判断 K=2；**4 选项多选题（错选漏选均不得分）非空组合数 K = 2⁴ - 1 = 15**！",
                "代入 CP = (KP - 1) / (K - 1) 得校正后难度（如 22-23 真题：K=15, P=0.75 → CP = 41/56 ≈ 0.732）",
            ],
            "trap": "全卷最阴险的计算坑：4 选项不定项多选 K = 15 而不是 4！",
        },
        {
            "id": "pf-07",
            "category": "常模与分数换算",
            "title": "Z 分数、T 分数与韦氏离差智商换算",
            "formula": r"Z = \frac{X - \bar{X}}{S}, \quad T = 50 + 10Z, \quad IQ_{\text{韦氏}} = 100 + 15Z",
            "steps": [
                "先求标准分数 Z = (原始分 - 常模均值) / 常模标准差",
                "换算 T 分数（均值 50，标准差 10）：T = 50 + 10Z",
                "换算韦氏离差智商（均值 100，标准差 15）：IQ = 100 + 15Z（斯坦福-比奈旧版 SD=16）",
            ],
            "trap": "原始分本身无心理学意义，必须参照常模转为导出分数才能跨人/跨测验比较。",
        },
        {
            "id": "pf-08",
            "category": "开放论述万能骨架",
            "title": "30 分压轴论述题万能答题框架（编制 / 简化量表）",
            "formula": r"\text{构念定义} \to \text{项目编写} \to \text{预测与项目分析} \to \text{信效度与常模} \to \text{伦理偏差控制}",
            "steps": [
                "① 理论建构与维度界定：明确目标群体（如中国人/航天员）与理论维度（兼顾理论驱动与数据驱动）",
                "② 编题与控制误差：降低社会赞许性（迫选法、中性措辞、测谎/效度量表）、控制文化公平性",
                "③ 抽样预测与项目分析：分层随机取样建立代表性常模，按难度 P(0.3–0.7) 与区分度 D(≥0.3) 删题/简缩",
                "④ 信效度检验与边界反思：报告重测/α信度、CFA 构念效度与效标效度，并指出幸存者偏差与测量交互作用",
            ],
            "trap": "遇到“简化瑞文测验”或“自编中国智力/航天员测验”直接套这 4 步，稳拿 85%+ 采分点！",
        },
    ]


def build_psy_scale_matrix() -> dict[str, Any]:
    return {
        "classic_attitude_scales": [
            {"name": "鲍噶德社会距离量表", "level": "顺序量表", "method": "7 级递进接纳程度（愿通婚→逐出本国）", "key_feature": "经典顺序量表，无绝对零点、无等距单位（2022 真题）"},
            {"name": "瑟斯顿等距量表", "level": "等距量表", "method": "专家按 11 点评定各陈述赞成度→取中位数为量表值、四分位距剔除歧义题", "key_feature": "编制极耗人力但近似等距（2021 真题）"},
            {"name": "利克特总加量表", "level": "顺序（实用近似等距）", "method": "5 点/7 点同意度评分，将各题得分直接相加（反向题先计分反转）", "key_feature": "最常用、编制简便、内部一致性高"},
            {"name": "古特曼累积量表", "level": "顺序量表（单维累积）", "method": "由易到难单维排列，同意高难度题必同意所有低难度题（重现系数 ≥ 0.90）", "key_feature": "严格单维性，可由总分反推每题作答模式"},
            {"name": "奥斯古德语义分化量表", "level": "等距量表", "method": "7 点双极形容词（好-坏、强-弱、活跃-被动）三维度评估态度", "key_feature": "评价(E)、力量(P)、活动(A) 三大跨文化维度"},
        ],
        "major_tests": [
            {"name": "比奈-西蒙 / 斯坦福-比奈", "domain": "智力测验", "core": "首创心理年龄(MA)与比率智商(MA/CA×100)，后改为离差智商", "exam_tip": "常考比率智商局限（成人 MA 不再随 CA 线性增长）"},
            {"name": "韦克斯勒量表 (WAIS/WISC)", "domain": "智力测验", "core": "首创离差智商(100+15Z)，言语+操作/四指数（言语理解、知觉推理、工作记忆、加工速度）", "exam_tip": "适合限时的加工速度分测验：译码/数字符号、符号搜索、划消"},
            {"name": "瑞文推理测验 (RPM)", "domain": "非言语智力", "core": "图形类比推理，主要测斯皮尔曼 G 因素与流体智力，跨文化公平", "exam_tip": "高频压轴题：如何缩短瑞文测验同时保信效度（按难度梯度分层抽题+重测/折半检验）"},
            {"name": "MMPI（明尼苏达多相人格）", "domain": "自陈人格（经验效标法）", "core": "10 个临床量表 + 4 个效度量表（Q疑问、L说谎、F诈病、K校正）", "exam_tip": "控制社会赞许性与乱答的典范（经验效标法编题）"},
            {"name": "16PF / 大五 NEO-PI-R", "domain": "自陈人格（因素分析法）", "core": "卡特尔 16 种根源特质（数据驱动）；大五 OCEAN", "exam_tip": "常考「数据驱动 vs 理论驱动」谁更客观的辩证论述"},
            {"name": "罗夏墨迹 / TAT 主题统觉", "domain": "投射测验", "core": "精神分析投射假说：模糊刺激诱发潜意识动机与冲突", "exam_tip": "优势：不易伪装、防社会赞许性；局限：计分主观、信效度偏低、耗时"},
        ],
    }


def main() -> None:
    mindmaps = parse_cog_mindmaps()
    dev_defs = parse_dev_def_cards()
    dev_fills = parse_dev_fill_drills()

    # Parse 4 heavyweight curated senior guides cleanly with wrap-merging, hierarchy & PDF page sync
    guides = [
        parse_numbered_guide(
            TEXT_DIR / "认知心理学" / "资料" / "认知心理学-2022-RV.pdf.txt",
            guide_id="guide-cog-rv",
            course="认知心理学",
            title="猹猹《认知心理学-2022-RV》全章双语精编",
            author="猹猹（2023.2 · 82 页原版清洗）",
            badge="核心王牌 · 双语详解",
            why_pick="全册结构最工整、中英术语最全、修正了 50 页旧版比率智商公式错误。",
            chapter_re=r"^\d{1,2}\s+[A-Z\u4e00-\u9fff].+$",
            sub_re=r"^\d{1,2}\.\d+(?:\.\d+)?\s+.+$",
            skip_until_re=r"^1\s+Introduction\s+to\s+Cognitive",
            style="rv",
            pdf_doc_id="guide-cog-rv",
            pdf_page_count=82,
        ),
        parse_numbered_guide(
            TEXT_DIR / "发展心理学" / "资料" / "金楠、周边_发展心理学_课程提纲.pdf.txt",
            guide_id="guide-dev-outline",
            course="发展心理学",
            title="金楠、周边《发展心理学》全章课程提纲",
            author="金楠、周边（紧扣苏彦捷第 2 版）",
            badge="核心王牌 · 教材细节点补齐",
            why_pick="把课堂没展开的年龄节点、感知觉、智力、性别角色与家庭教养细节一网打尽。",
            chapter_re=r"^(?:第[一二三四五六七八九十\d]+章|[一二三四五六七八九十]+、).+$",
            sub_re=r"^(?:第[一二三四五六七八九十\d]+节|（[一二三四五六七八九十]+）|\d+[\.、]\s*[^\d]).+$",
            style="outline",
            pdf_doc_id="guide-dev-outline",
            pdf_page_count=73,
        ),
        parse_numbered_guide(
            TEXT_DIR / "心理测量" / "笔记.pdf.txt",
            guide_id="guide-psy-note13",
            course="心理测量",
            title="《心理测量》13 页考前速通核心笔记",
            author="历年高分学长（含 37 张原版公式图解）",
            badge="核心王牌 · 极简骨架",
            why_pick="高密度浓缩核心概念、公式与测验分类，支持一键切原版 PDF 查看 37 张原图与公式。",
            chapter_re=r"^第[一二三四五六七八九十\d]+章.*$",
            sub_re=r"^\d+[、\.].+$",
            style="note13",
            pdf_doc_id="guide-psy-note13",
            pdf_page_count=13,
        ),
        parse_numbered_guide(
            TEXT_DIR / "心理测量" / "心理测量-2022-RV.pdf.txt",
            guide_id="guide-psy-rv",
            course="心理测量",
            title="猹猹《心理测量-2022-RV》全章深度精编",
            author="猹猹（2023.1 · 47 页原版清洗）",
            badge="核心王牌 · 深度论述弹药库",
            why_pick="与认知 RV 同源出品，五大经典量表、信效度推导、智力/人格测验及测量反思极全。",
            chapter_re=r"^\d{1,2}\s+[\u4e00-\u9fffA-Za-z].+$",
            sub_re=r"^\d{1,2}\.\d+(?:\.\d+)?\s+.+$",
            skip_until_re=r"^1\s+心理与教育测量概述",
            style="rv",
            pdf_doc_id="guide-psy-rv",
            pdf_page_count=47,
        ),
    ]

    # Fix RV TOC duplicate chapters (keep the body chapters which have many points, not TOC stubs)
    for g in guides:
        if g["id"] in ("guide-cog-rv", "guide-psy-rv"):
            # Skip leading TOC entries if chapter 1 appears twice
            seen_first = -1
            for idx, ch in enumerate(g["chapters"]):
                if ch["title"].startswith("1 "):
                    seen_first = idx
            if seen_first > 0:
                g["chapters"] = g["chapters"][seen_first:]
                g["chapter_count"] = len(g["chapters"])
                g["point_count"] = sum(sum(len(s["points"]) for s in c["sections"]) for c in g["chapters"])

    payload = {
        "schema_version": 2,
        "curated_index": build_curated_index(),
        "errata": build_errata(),
        "mindmaps": mindmaps,
        "dev_timeline": build_dev_timeline(),
        "fill_drills": dev_fills,
        "def_cards": dev_defs,
        "formula_cards": build_psy_formula_cards(),
        "scale_matrix": build_psy_scale_matrix(),
        "guides": guides,
    }

    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    OUT_JSON.write_text(text, encoding="utf-8")

    print(f"BUILT {OUT_JSON} ({len(text)/1024:.1f} KB)")
    print(f"  mindmaps: {len(mindmaps)} (total nodes={sum(m['node_count'] for m in mindmaps)})")
    print(f"  dev_fills: {len(dev_fills)} | dev_defs: {len(dev_defs)}")
    print(f"  psy_formulas: {len(payload['formula_cards'])} | errata: {len(payload['errata'])}")
    for g in guides:
        print(f"  guide [{g['course']}] {g['title']}: chapters={g['chapter_count']}, points={g['point_count']}")


if __name__ == "__main__":
    main()
