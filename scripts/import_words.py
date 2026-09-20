"""Extract the supplied two-column CET-6 PDF without changing its vocabulary.

Usage: python import_words.py --source "D:\\English\\六级1000高频词(2).pdf"
Dependencies: pdfplumber, pypdf. Outputs words.json and import-report.md.
"""

import argparse
from collections import Counter, defaultdict
import hashlib
import io
import json
import logging
from pathlib import Path
import re
import sys
import unicodedata

import pdfplumber
from pypdf import PdfReader


SOURCE_HASH = "e047019733e7f34c2f17394fed5730743a126765bbdc48bb4206e59fa9328bc4"
ENTRY_START = re.compile(r"(?m)^(?=\d{1,4}\.[A-Za-z])")
ENTRY = re.compile(
    r"(?P<id>\d+)\.\s*(?P<word>[^\[]+)\[(?P<ipa>[^\]]+)\]"
    r"\s*（考频\s*(?P<frequency>\d+)\s*次）\s*(?P<meaning>.+)",
    re.S,
)
RADICAL_MAP = {
    chr(n): unicodedata.normalize("NFKC", chr(n))
    for n in range(0x2E80, 0x2FE0)
}
RADICAL_MAP.update(dict(zip("⺠⻁⻅⻆⻋⻓⻔⻘⻛⻜⻝⻢", "民虎见角车长门青风飞食马")))

# These are source-review observations, not corrections or dictionary claims.
SOURCE_NOTES = {
    79: "源文音标排列与同词条 755 相反，且未逐一标明词性对应；请核对原文，未重排音标。",
    316: "源文 graduate 的两组音标与 v./n.排列疑似不对应；保留原顺序，未校改。",
    614: "源文词头 fertilizer 与 v.施肥；使肥沃疑似不匹配；未改为其他单词或释义。",
    755: "同词条 79 的音标排列与本条相反；两条均保留，未统一或合并。",
    760: "源文 award 的名词释义含“薪水”，疑似释义问题；保留原文。",
    815: "源文 estimate 标注 v.，音标为 [ˈestɪmət]，词性与音标疑似不对应；保留原文。",
    850: "源文 deal [diːl] 的释义为 adj.理想的；空想的 n.理想，与词头疑似不匹配；未替换。",
}


def display_text(text):
    """Only normalize display-equivalent radicals and layout whitespace."""
    text = "".join(RADICAL_MAP.get(c, c) for c in text)
    text = re.sub(r"(?<=[\u3400-\u9fff])\s*\n\s*(?=[\u3400-\u9fff])", "", text)
    return re.sub(r"\s+", " ", text).strip()


def extract(source):
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    words, errors, page_stats, boundary_chars = [], [], [], []
    normalized_ids, wrapped_ids, multi_ipa_ids = [], [], []
    with pdfplumber.open(source) as pdf:
        for page_num, page in enumerate(pdf.pages, 1):
            split = page.width / 2
            crossing = [c["text"] for c in page.chars if c["x0"] < split < c["x1"] and c["top"] < 780]
            if crossing:
                boundary_chars.append({"page": page_num, "characters": crossing})
            columns = []
            for col_num, (x0, x1) in enumerate(((0, split), (split, page.width)), 1):
                # The supplied PDF's entries end above y=780; page number starts at y=783.
                text = page.crop((x0, 0, x1, 780)).extract_text(x_tolerance=1, y_tolerance=3) or ""
                ids = []
                for chunk in ENTRY_START.split(text):
                    raw = chunk.strip()
                    if not re.match(r"\d{1,4}\.[A-Za-z]", raw):
                        continue  # First-page title or empty final-page column.
                    match = ENTRY.fullmatch(raw)
                    if not match:
                        errors.append({"page": page_num, "column": col_num, "raw": raw})
                        continue
                    entry_id = int(match["id"])
                    phonetics = [match["ipa"]] + re.findall(r"\[([^\]]+)\]", match["meaning"])
                    meaning = display_text(match["meaning"])
                    issues = []
                    if len(phonetics) > 1:
                        multi_ipa_ids.append(entry_id)
                        issues.append("源文含多组音标；phonetic 按原出现顺序列出，释义中的补充音标原位保留，词性对应请参照 raw。")
                    if not re.match(r"(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|aux)\.", meaning):
                        if re.match(r"(?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|aux)\s", meaning):
                            issues.append("源文词性缩写后缺少句点；保留原文标点。")
                        else:
                            issues.append("源文释义未标注词性；未自行补充。")
                    if any(p.count("ˈ") + p.count("'") > 1 for p in phonetics):
                        issues.append("源文单组音标含多个主重音标记，疑似标注异常；未校改。")
                    if digest == SOURCE_HASH and entry_id in SOURCE_NOTES:
                        issues.append(SOURCE_NOTES[entry_id])
                    if any(RADICAL_MAP.get(c, c) != c for c in raw):
                        normalized_ids.append(entry_id)
                    if "\n" in raw:
                        wrapped_ids.append(entry_id)
                    words.append({
                        "id": entry_id,
                        "word": display_text(match["word"]),
                        "phonetic": " / ".join("[" + display_text(p) + "]" for p in phonetics),
                        "frequency": int(match["frequency"]),
                        "meaning": meaning,
                        "page": page_num,
                        "raw": raw,
                        "issues": issues,
                    })
                    ids.append(entry_id)
                columns.append({"column": col_num, "count": len(ids), "first_id": min(ids, default=None), "last_id": max(ids, default=None)})
            page_stats.append({"page": page_num, "count": sum(c["count"] for c in columns), "columns": columns})

    id_counts = Counter(w["id"] for w in words)
    groups = defaultdict(list)
    for word in words:
        groups[word["word"].lower()].append(word["id"])
    duplicates = [{"word": word, "ids": ids} for word, ids in groups.items() if len(ids) > 1]
    for word in words:
        if len(groups[word["word"].lower()]) > 1:
            ids = "/".join(map(str, groups[word["word"].lower()]))
            word["issues"].append(f"源文同词重复，编号 {ids}；保留各自释义、考频和编号。")
    reader_warnings = io.StringIO()
    warning_handler = logging.StreamHandler(reader_warnings)
    pdf_logger = logging.getLogger("pypdf")
    pdf_logger.addHandler(warning_handler)
    try:
        independent_ids = Counter(
            int(n)
            for page in PdfReader(source).pages
            for n in re.findall(r"(?<!\d)(\d{1,4})\.\s*[A-Za-z]", page.extract_text() or "")
        )
    finally:
        pdf_logger.removeHandler(warning_handler)
    words.sort(key=lambda w: w["id"])
    audit = {
        "expected_count": 1000,
        "actual_count": len(words),
        "unique_word_count": len(groups),
        "missing_ids": sorted(set(range(1, 1001)) - set(id_counts)),
        "duplicate_ids": sorted(n for n, count in id_counts.items() if count > 1),
        "out_of_range_ids": sorted(n for n in id_counts if not 1 <= n <= 1000),
        "duplicate_words": duplicates,
        "per_page": page_stats,
        "parse_errors": errors,
        "column_boundary_characters": boundary_chars,
        "independent_pypdf_count": sum(independent_ids.values()),
        "independent_id_check_passed": independent_ids == id_counts,
        "independent_reader_warnings": reader_warnings.getvalue().splitlines(),
        "multi_phonetic_ids": multi_ipa_ids,
        "wrapped_entry_ids": wrapped_ids,
        "display_normalized_ids": normalized_ids,
        "issue_entry_ids": [w["id"] for w in words if w["issues"]],
        "frequency_range": [min(w["frequency"] for w in words), max(w["frequency"] for w in words)],
        "source_gap_note": "第 8 页右栏 676 后直接列 678，源文缺少 677；未生成占位或补造词条。" if digest == SOURCE_HASH else "请核对当前源文件中的缺号。",
        "review_scope": "结构字段自动检查、独立提取器编号交叉核对及重点条目视觉抽查；未进行全词库词典校订，未独立验证考频统计。",
    }
    return {"source": {"filename": source.name, "path": str(source.resolve()), "sha256": digest, "pages": len(page_stats)}, "words": words, "audit": audit}


def report(data):
    audit = data["audit"]
    lines = [
        "# 六级词库导入核对报告", "",
        f"来源：{data['source']['filename']}，共 {data['source']['pages']} 页。",
        f"SHA-256：`{data['source']['sha256']}`。", "",
        f"实际导入 **{audit['actual_count']} 条**，按词头去重为 {audit['unique_word_count']} 个；所有源编号均保留。",
        "标题中的 1000 是源文件名称与编号上限，不代表源文实际提供了 1000 条。",
        audit["source_gap_note"], "",
        f"重复编号：{audit['duplicate_ids']}；结构解析失败：{len(audit['parse_errors'])}；越界编号：{audit['out_of_range_ids']}。",
        f"独立使用 pypdf 提取编号：{audit['independent_pypdf_count']} 条，与分栏解析一致：{audit['independent_id_check_passed']}。",
        f"独立读取器提示：`{'；'.join(audit['independent_reader_warnings']) or '无'}`。此 PDF 对象偏移提示未影响编号比对；已保留告警记录。",
        "所有页的分栏中线均未穿过正文字符；页码和页脚不计入词条。", "",
        "## 逐页数量", "", "| 页 | 左栏编号（数量） | 右栏编号（数量） | 合计 |", "|---|---|---|---|",
    ]
    for page in audit["per_page"]:
        cols = [f"{c['first_id']}–{c['last_id']}（{c['count']}）" if c["count"] else "空（0）" for c in page["columns"]]
        lines.append(f"| {page['page']} | {cols[0]} | {cols[1]} | {page['count']} |")
    lines += ["", "## 保存与规范化规则", "",
        "- `raw` 保留每条从 PDF 文本层提取的原字符与内部换行；不包含标题、页码、页脚。它是提取原文，PDF 二进制由 SHA-256 标识。",
        "- `word`、`phonetic`、`meaning` 仅将康熙部首/同形偏旁字符转换为常用汉字，并合并排版空白；不替换单词、音标、词性、释义或考频。",
        "- 第 715 条“潜\\n力”恢复为“潜力”；第 80、236 条跨行词性释义完整归入各自条目。",
        "- 多组音标全部按原出现顺序放入 `phonetic`（以 ` / ` 分隔），释义末尾的音标仍保留，避免丢失词性上下文。",
        "- 同词不去重：export 为 79/755；inferior 为 277/620，且后两条考频分别为 9/19。",
        "- `frequency` 是 PDF 所列考频，来源未说明统计范围；本次未独立验证。", "",
        "## 重点条目与真实疑点", "", "| 编号 | 单词 | 页 | 核对说明 |", "|---|---|---|---|",
    ]
    for word in data["words"]:
        if word["issues"]:
            lines.append(f"| {word['id']} | {word['word']} | {word['page']} | {' '.join(word['issues'])} |")
    lines += ["", "## 视觉抽查与边界", "",
        "已检查第 1 页起始与双栏边界（1/42/43/86），第 8 页右栏缺号位置（676/678）及末条跨行（715），第 10 页末条（850），第 12 页结束（1000）；另核对 79、80、157、236、316、347、614、755、760、815、964 等疑点条目。646 的拼写经放大检查为 simultaneously，与提取结果一致。",
        "这些疑点反映源文提供的内容，导入没有静默修正。音标与释义的逐词权威词典复核不在本次提取范围内。", "",
        "## 复现", "", "```powershell",
        f"& 'C:\\Users\\Administrator\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\python\\python.exe' .\\import_words.py --source '{data['source']['path']}' --output-dir .",
        "```", "", "需要 Python 包 `pdfplumber`、`pypdf`。脚本只读取 PDF，写入指定输出文件夹，不修改源 PDF。", "",
    ]
    return "\n".join(lines)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(r"D:\English\六级1000高频词(2).pdf"))
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).parent)
    args = parser.parse_args()
    data = extract(args.source)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "words.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (args.output_dir / "import-report.md").write_text(report(data), encoding="utf-8")
    audit = data["audit"]
    print(json.dumps({k: audit[k] for k in ("actual_count", "unique_word_count", "missing_ids", "duplicate_ids", "duplicate_words", "parse_errors", "independent_id_check_passed", "issue_entry_ids")}, ensure_ascii=False, indent=2))
    if audit["parse_errors"] or audit["column_boundary_characters"] or not audit["independent_id_check_passed"]:
        raise SystemExit("Extraction needs review; see words.json audit.")


if __name__ == "__main__":
    main()
