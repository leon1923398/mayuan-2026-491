import json
import os
import re
from collections import defaultdict

BASE = r"C:\Users\m1593\.gemini\antigravity\scratch\marxism-quiz"
CHUNKS_DIR = os.path.join(BASE, "data", "chunks")
OUT_JS = os.path.join(BASE, "data", "questions.js")
OUT_JSON = os.path.join(BASE, "data", "questions.json")

CHAPTERS = [
    {
        "id": "ch0",
        "code": "导论",
        "title": "导论 · 马克思主义基本原理概论",
        "shortTitle": "导论",
        "desc": "马克思主义的创立、三大理论渊源、基本特征与当代中国化时代化飞跃",
        "color": "#B8332A",
        "assignments": ["01"],
    },
    {
        "id": "ch1",
        "code": "第一章",
        "title": "第一章 · 世界的物质性及发展规律",
        "shortTitle": "第一章 唯物论与辩证法",
        "desc": "哲学基本问题、物质与意识、世界物质统一性、三大规律与五大基本范畴",
        "color": "#2563EB",
        "assignments": ["02", "03", "04", "05", "06", "07", "08"],
    },
    {
        "id": "ch2",
        "code": "第二章",
        "title": "第二章 · 实践与认识及其发展规律",
        "shortTitle": "第二章 认识论与真理观",
        "desc": "科学实践观、认识的本质与两次飞跃、真理绝对性与相对性、真理尺度与价值尺度",
        "color": "#0D9488",
        "assignments": ["09", "10", "11", "12"],
    },
    {
        "id": "ch3",
        "code": "第三章",
        "title": "第三章 · 人类社会及其发展规律",
        "shortTitle": "第三章 唯物史观",
        "desc": "社会存在与社会意识、社会基本矛盾、社会形态更替、社会历史发展动力与人民群众",
        "color": "#7C3AED",
        "assignments": ["13", "14", "15", "16"],
    },
    {
        "id": "ch4",
        "code": "第四章",
        "title": "第四章 · 资本主义的本质及规律",
        "shortTitle": "第四章 政治经济学",
        "desc": "商品二因素与劳动二重性、价值规律、劳动力商品、剩余价值生产、资本循环与经济危机",
        "color": "#D97706",
        "assignments": ["17", "18"],
    },
]

ASSIGNMENT_META = {
    "01": {"title": "导论", "ch": "ch0", "expected": (20, 10, 10), "score": 100},
    "02": {"title": "第一章综合题", "ch": "ch1", "expected": (30, 22, 8), "score": 100, "isComprehensive": True},
    "03": {"title": "哲学的基本范畴", "ch": "ch1", "expected": (20, 10, 10), "score": 97.5},
    "04": {"title": "哲学的基本问题、物质观", "ch": "ch1", "expected": (23, 12, 11), "score": 87.1},
    "05": {"title": "物质与意识的辩证关系", "ch": "ch1", "expected": (22, 10, 12), "score": 95.4},
    "06": {"title": "世界的物质统一性、辩证法的总特征", "ch": "ch1", "expected": (20, 10, 10), "score": 100},
    "07": {"title": "矛盾的对立统一规律", "ch": "ch1", "expected": (21, 11, 10), "score": 92.8},
    "08": {"title": "质变量变规律、否定之否定规律", "ch": "ch1", "expected": (20, 10, 10), "score": 100},
    "09": {"title": "第二章 认识的来源与本质", "ch": "ch2", "expected": (20, 10, 10), "score": 87.5},
    "10": {"title": "第二章 认识的过程与真理观", "ch": "ch2", "expected": (22, 12, 10), "score": 95.4},
    "11": {"title": "第二章 求真与向善 真理尺度与价值尺度的统一", "ch": "ch2", "expected": (20, 10, 10), "score": 100},
    "12": {"title": "第二章 综合题", "ch": "ch2", "expected": (60, 30, 30), "score": 95.8, "isComprehensive": True},
    "13": {"title": "第三章 唯物史观 1", "ch": "ch3", "expected": (20, 10, 10), "score": 97.5},
    "14": {"title": "第三章唯物史观 2", "ch": "ch3", "expected": (18, 9, 9), "score": 100},
    "15": {"title": "第三章唯物史观 3", "ch": "ch3", "expected": (14, 5, 9), "score": 100},
    "16": {"title": "第三章唯物史观综合题", "ch": "ch3", "expected": (64, 29, 35), "score": 96.8, "isComprehensive": True},
    "17": {"title": "第四章 1", "ch": "ch4", "expected": (22, 12, 10), "score": 100, "isNew": True},
    "18": {"title": "第四章 综合题", "ch": "ch4", "expected": (55, 30, 25), "score": 100, "isComprehensive": True, "isNew": True},
}

# Appendix A: 18 Original Mistakes from Pages 94-95
APPENDIX_MISTAKES = {
    ("03", 12): {"orig": ["A", "C"], "ans": ["A", "B", "C"]},
    ("04", 4):  {"orig": ["B"], "ans": ["C"]},
    ("04", 6):  {"orig": ["A"], "ans": ["B"]},
    ("04", 11): {"orig": ["B"], "ans": ["C"]},
    ("05", 18): {"orig": ["A", "B", "C", "D"], "ans": ["A", "B", "C"]},
    ("07", 18): {"orig": ["A", "B", "C", "D"], "ans": ["B", "C", "D"]},
    ("07", 19): {"orig": ["B"], "ans": ["B", "D"]},
    ("09", 11): {"orig": ["A", "B", "C", "D"], "ans": ["A", "B", "C"]},
    ("09", 12): {"orig": ["B", "D"], "ans": ["A", "C"]},
    ("09", 15): {"orig": ["A", "B", "D"], "ans": ["A", "B", "C", "D"]},
    ("10", 15): {"orig": ["B", "C", "D"], "ans": ["C", "D"]},
    ("12", 31): {"orig": ["A", "B", "D"], "ans": ["A", "B"]},
    ("12", 37): {"orig": ["A", "C", "D"], "ans": ["C", "D"]},
    ("12", 49): {"orig": ["A", "B", "C"], "ans": ["A", "B", "C", "D"]},
    ("13", 11): {"orig": ["A", "D"], "ans": ["A", "B", "C", "D"]},
    ("16", 39): {"orig": ["C"], "ans": ["C", "D", "E"]},
    ("16", 44): {"orig": ["A", "B", "C", "D"], "ans": ["A", "B", "C"]},
    ("16", 47): {"orig": ["A", "C"], "ans": ["A", "B", "C"]},
}

# Curated Core Knowledge Cheat-Sheet / Memory Flashcards (核心速记锦囊)
CHEATSHEET = [
    {
        "ch": "ch0",
        "title": "马克思主义「三大来源 · 三大组成 · 两大发现」",
        "tag": "高频必背",
        "items": [
            {"k": "直接理论渊源（3）", "v": "德国古典哲学、英国古典政治经济学、英法空想社会主义"},
            {"k": "三大组成部分（3）", "v": "马克思主义哲学、马克思主义政治经济学、科学社会主义（不含政治学）"},
            {"k": "三大自然科学前提", "v": "细胞学说、能量守恒与转化定律、生物进化论"},
            {"k": "19世纪三大工人运动", "v": "法国里昂工人起义、英国宪章运动、德国西里西亚纺织工人起义（不含巴黎公社）"},
            {"k": "马克思两大伟大发现", "v": "唯物史观 + 剩余价值学说 → 使社会主义由空想变为科学"},
            {"k": "经典著作坐标", "v": "《德意志意识形态》首次系统阐述唯物史观；1848《共产党宣言》公开问世"},
        ],
    },
    {
        "ch": "ch1",
        "title": "唯物论易混对照「哲学基本问题 · 物质 · 意识」",
        "tag": "极易混淆",
        "items": [
            {"k": "哲学基本问题（2方面）", "v": "① 何者第一性 → 划分唯物/唯心；② 有无同一性 → 划分可知论/不可知论"},
            {"k": "主观唯心 vs 客观唯心", "v": "主观：我思、吾心、感觉复合（贝克莱/马赫/叔本华/尼采）；客观：天命、绝对精神、上帝、理"},
            {"k": "古代朴素 vs 形而上学唯物", "v": "古代朴素→具体实物（水火气）；近代形而上学→原子（“半截子”：自然唯物、历史唯心）"},
            {"k": "运动的绝对与静止的相对", "v": "只认运动否认静止=诡辩论（克拉底鲁）；设想无运动的物质=形而上学"},
            {"k": "意识的本质", "v": "内容客观、形式主观；自然界与社会历史长期发展的产物；AI不能取代人类意识"},
            {"k": "发挥主观能动性3条件", "v": "① 从实际出发（前提）② 实践（根本途径）③ 一定物质条件和手段"},
        ],
    },
    {
        "ch": "ch1",
        "title": "唯物辩证法「总特征 · 三大规律 · 五大范畴」",
        "tag": "核心口诀",
        "items": [
            {"k": "总特征（2）", "v": "普遍联系（客观、普遍、多样、条件）+ 永恒发展（实质：新事物产生、旧事物灭亡）"},
            {"k": "对立统一规律（核心）", "v": "揭示发展的「源泉和动力」；基本属性：同一性与斗争性；精髓：普遍性与特殊性"},
            {"k": "质量互变规律", "v": "揭示发展的「形式和状态」；区分量变与质变的根本标志：是否超出「度」"},
            {"k": "否定之否定规律", "v": "揭示发展的「方向和道路」（前进性与曲折性统一）；实质是「扬弃」（既克服又保留）"},
            {"k": "五大基本范畴", "v": "原因与结果、必然与偶然、可能与现实、现象与本质、内容与形式（无“虚拟与现实”）"},
            {"k": "可能性区分技巧", "v": "有无根据条件 → 可能 vs 不可能；根据条件是否充分 → 现实可能 vs 抽象可能"},
        ],
    },
    {
        "ch": "ch2",
        "title": "认识论「实践 · 两次飞跃 · 真理与价值」",
        "tag": "高分要点",
        "items": [
            {"k": "实践3特征 & 3要素 & 3类型", "v": "特征：客观实在、自觉能动、社会历史；要素：主体、客体、中介（物质工具+语言符号）；类型：物质生产、社会政治、科学文化"},
            {"k": "主体客体化 vs 客体主体化", "v": "主体客体化=造物（设计手机、建高铁）；客体主体化=享用/内化（读文学、乘飞机）"},
            {"k": "认识的本质 & 两条路线", "v": "本质：主体在实践基础上对客体的能动反映；唯物（从物到思想）vs 唯心（从思想到物）"},
            {"k": "感性认识 vs 理性认识", "v": "感性（感觉、知觉、表象）→ 现象；理性（概念、判断、推理）→ 本质；两次飞跃中“理性→实践”更重要"},
            {"k": "真理原则 vs 价值原则", "v": "真理侧重客体性/制约性/统一性；价值侧重主体性/目的性/多样性；价值尺度必须以真理尺度为前提"},
            {"k": "自由的两大条件", "v": "① 认识条件（认识必然性）② 实践条件（运用于实践改造世界）"},
        ],
    },
    {
        "ch": "ch3",
        "title": "唯物史观「两对基本矛盾 · 动力体系 · 群众史观」",
        "tag": "重点框架",
        "items": [
            {"k": "历史观基本问题", "v": "社会存在（地理环境、人口、物质生产方式）与社会意识的关系；决定力量=物质生产方式"},
            {"k": "上层建筑（2部分）", "v": "政治上层建筑（政权、制度设施）+ 观念上层建筑（意识形态：政法、道德、艺术、宗教、哲学；不含自然科学/语言/逻辑）"},
            {"k": "上层建筑作用性质取决于", "v": "它「所服务的经济基础的性质」（极易考单选！）"},
            {"k": "社会发展动力体系", "v": "根本动力=社会基本矛盾；阶级社会直接动力=阶级斗争；历史火车头=社会革命；制度自我完善=改革；第一生产力=科技"},
            {"k": "国体 vs 政体", "v": "国体（阶级地位/内容）决定政体（政权组织形式/形式），同一国体可有不同政体"},
            {"k": "人民群众三大作用", "v": "物质财富创造者、精神财富创造者、社会变革决定力量"},
        ],
    },
    {
        "ch": "ch4",
        "title": "政治经济学「商品 · 劳动二重性 · 剩余价值公式」",
        "tag": "必考公式",
        "items": [
            {"k": "商品二因素 vs 劳动二重性", "v": "具体劳动→使用价值（自然属性）；抽象劳动→价值（社会属性）；劳动二重性是理解政经的「枢纽」"},
            {"k": "价值量与劳动生产率", "v": "单位商品价值量与部门劳动生产率成反比；同一时间创造的「价值总量不变」！"},
            {"k": "货币五职能（前二最基本）", "v": "价值尺度（自身有价值）、流通手段、贮藏手段、支付手段、世界货币"},
            {"k": "不变资本 c vs 可变资本 v", "v": "c=生产资料（原料/厂房/机器，只转移价值）；v=劳动力（工资，能增殖出剩余价值m）"},
            {"k": "核心比率公式", "v": "剩余价值率（剥削程度）m' = m / v = 剩余劳动时间 / 必要劳动时间；利润率 p' = m / (c+v)"},
            {"k": "基本矛盾辨析", "v": "简单商品经济基本矛盾=私人劳动与社会劳动；资本主义基本矛盾=生产社会化与资本主义私人占有（经济危机根源）"},
        ],
    },
]

def normalize_text(s):
    s = re.sub(r"[\s（）()，,。.、：:“”\"'‘’？?！!；;—\-·《》]+", "", s)
    return s.lower()

def main():
    chunk_files = sorted(f for f in os.listdir(CHUNKS_DIR) if f.endswith(".json"))
    raw = []
    for fn in chunk_files:
        with open(os.path.join(CHUNKS_DIR, fn), "r", encoding="utf-8") as f:
            data = json.load(f)
            raw.extend(data)

    print(f"Loaded {len(raw)} raw questions from {len(chunk_files)} chunk files.")
    assert len(raw) == 491, f"Expected 491 questions, got {len(raw)}"

    by_assign = defaultdict(list)
    for item in raw:
        by_assign[item["a"]].append(item)

    assert len(by_assign) == 18, f"Expected 18 assignments, got {len(by_assign)}"

    total_s, total_m = 0, 0
    for aid, meta in ASSIGNMENT_META.items():
        items = sorted(by_assign[aid], key=lambda x: x["n"])
        nums = [x["n"] for x in items]
        exp_total, exp_s, exp_m = meta["expected"]
        assert nums == list(range(1, exp_total + 1)), f"Assignment {aid} numbering mismatch: {nums}"
        s_cnt = sum(1 for x in items if x["t"] == "s")
        m_cnt = sum(1 for x in items if x["t"] == "m")
        assert (len(items), s_cnt, m_cnt) == meta["expected"], (
            f"Assignment {aid} count mismatch: got {(len(items), s_cnt, m_cnt)}, expected {meta['expected']}"
        )
        total_s += s_cnt
        total_m += m_cnt
        for q in items:
            opts = q["o"]
            assert len(opts) in (4, 5), f"{aid}-{q['n']} unexpected option count: {len(opts)}"
            ans = q["ans"]
            assert len(ans) >= 1, f"{aid}-{q['n']} empty answer"
            if q["t"] == "s":
                assert len(ans) == 1, f"{aid}-{q['n']} single choice has multiple answers: {ans}"
            else:
                assert len(ans) >= 2, f"{aid}-{q['n']} multi choice has <2 answers: {ans}"
            for k in ans:
                assert k in opts, f"{aid}-{q['n']} answer key {k} not in options {list(opts.keys())}"
            assert "◆" not in q["q"] and all("◆" not in v for v in opts.values()), f"{aid}-{q['n']} stray ◆"

    assert total_s == 252 and total_m == 239, f"Totals mismatch: single={total_s}, multi={total_m}"
    print(f"Verified totals: 491 questions ({total_s} single, {total_m} multi) across 18 assignments!")

    # Verify all 18 Appendix A mistakes
    raw_map = {(x["a"], x["n"]): x for x in raw}
    for key, info in APPENDIX_MISTAKES.items():
        q = raw_map.get(key)
        assert q is not None, f"Appendix mistake {key} missing!"
        assert sorted(q["ans"]) == sorted(info["ans"]), (
            f"Appendix mistake {key} answer mismatch: got {q['ans']}, appendix says {info['ans']}"
        )
    print("Verified all 18 Appendix A original mistakes match PDF exactly!")

    # Build final ordered question list & detect duplicates (same stem + same correct option texts)
    questions = []
    seen_fingerprints = {}
    dup_groups = defaultdict(list)

    global_idx = 0
    for aid in sorted(ASSIGNMENT_META.keys()):
        meta = ASSIGNMENT_META[aid]
        items = sorted(by_assign[aid], key=lambda x: x["n"])
        for q in items:
            global_idx += 1
            qid = f"{aid}-{q['n']:02d}"
            ans_sorted = sorted(q["ans"])
            ans_texts = sorted(normalize_text(q["o"][k]) for k in ans_sorted)
            fp = f"{q['t']}|{normalize_text(q['q'])}|{'|'.join(ans_texts)}"

            mistake_info = APPENDIX_MISTAKES.get((aid, q["n"]))
            rec = {
                "id": qid,
                "idx": global_idx,
                "chapterId": meta["ch"],
                "assignmentId": aid,
                "assignmentTitle": meta["title"],
                "num": q["n"],
                "type": "single" if q["t"] == "s" else "multi",
                "stem": q["q"],
                "options": q["o"],
                "answer": ans_sorted,
                "explanation": q["exp"],
                "isOriginalMistake": mistake_info is not None,
                "originalChoice": mistake_info["orig"] if mistake_info else None,
            }
            dup_groups[fp].append(rec)
            questions.append((fp, rec))

    final_questions = []
    unique_count = 0
    high_freq_count = 0
    for fp, rec in questions:
        group = dup_groups[fp]
        rec["repeatCount"] = len(group)
        rec["canonicalId"] = group[0]["id"]
        rec["isDuplicate"] = rec["id"] != group[0]["id"]
        rec["alsoIn"] = [g["assignmentId"] for g in group if g["id"] != rec["id"]]
        if not rec["isDuplicate"]:
            unique_count += 1
        if len(group) > 1:
            high_freq_count += 1
        final_questions.append(rec)

    print(f"Smart dedup analysis: {unique_count} unique questions, {491 - unique_count} cross-assignment repeats ({high_freq_count} items belong to repeated clusters).")

    assignments = []
    for aid in sorted(ASSIGNMENT_META.keys()):
        m = ASSIGNMENT_META[aid]
        assignments.append({
            "id": aid,
            "chapterId": m["ch"],
            "title": m["title"],
            "total": m["expected"][0],
            "single": m["expected"][1],
            "multi": m["expected"][2],
            "platformScore": m["score"],
            "isComprehensive": m.get("isComprehensive", False),
            "isNew": m.get("isNew", False),
        })

    # Attach chapter stats
    chapters_out = []
    for ch in CHAPTERS:
        ch_qs = [q for q in final_questions if q["chapterId"] == ch["id"]]
        chapters_out.append({
            **ch,
            "total": len(ch_qs),
            "single": sum(1 for q in ch_qs if q["type"] == "single"),
            "multi": sum(1 for q in ch_qs if q["type"] == "multi"),
            "uniqueTotal": sum(1 for q in ch_qs if not q["isDuplicate"]),
            "mistakeCount": sum(1 for q in ch_qs if q["isOriginalMistake"]),
        })

    payload = {
        "meta": {
            "course": "马克思主义基本原理",
            "term": "2026.9",
            "total": len(final_questions),
            "single": total_s,
            "multi": total_m,
            "uniqueTotal": unique_count,
            "assignmentCount": len(assignments),
            "originalMistakeCount": len(APPENDIX_MISTAKES),
        },
        "chapters": chapters_out,
        "assignments": assignments,
        "cheatsheet": CHEATSHEET,
        "questions": final_questions,
    }

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// Auto-generated & verified from 《马克思主义基本原理》作业题目与正确答案汇编 (491 questions)\n")
        f.write("window.MARXISM_DATA = ")
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    print(f"Wrote {OUT_JSON} and {OUT_JS} successfully!")

if __name__ == "__main__":
    main()
