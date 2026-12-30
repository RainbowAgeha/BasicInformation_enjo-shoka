# -*- coding: utf-8 -*-
"""IPA 基本情報技術者試験の過去問PDFから、カードゲーム用データベースを作る。

  1) python build_db.py render <pdf_dir> <work_dir>
       スキャン画像のPDF(平成29〜令和元年度)を1ページずつPNGにする
  2) powershell -File ocr_pages.ps1 <work_dir>
       Windows標準OCRで各ページの行位置を調べる(問題の開始位置の検出用)
  3) python build_db.py build <pdf_dir> <work_dir> <data_dir>
       問題ごとに画像を切り出し、解答・分野と合わせて
       <data_dir>/questions.js / questions.json / img/ を出力する

問題文そのものは改変せず、PDFの該当部分を画像として切り出して使う。
必要ライブラリ: PyMuPDF (pip install pymupdf)
"""
import io
import json
import os
import re
import sys
import unicodedata

import pymupdf

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

DPI = 150
SCALE = DPI / 72.0

# id, 問題PDF, 解答PDF, 表示名, 出典表記, 問題数
EXAMS = [
    ("2026r08", "2026r08_fe_kamoku_a_qs.pdf", "2026r08_fe_kamoku_a_ans.pdf", "R8 公開", "令和8年度 基本情報技術者試験 公開問題 科目A", 20),
    ("2025r07", "2025r07_fe_kamoku_a_qs.pdf", "2025r07_fe_kamoku_a_ans.pdf", "R7 公開", "令和7年度 基本情報技術者試験 公開問題 科目A", 20),
    ("2024r06", "2024r06_fe_kamoku_a_qs.pdf", "2024r06_fe_kamoku_a_ans.pdf", "R6 公開", "令和6年度 基本情報技術者試験 公開問題 科目A", 20),
    ("2023r05", "2023r05_fe_kamoku_a_qs.pdf", "2023r05_fe_kamoku_a_ans.pdf", "R5 公開", "令和5年度 基本情報技術者試験 公開問題 科目A", 20),
    ("2019r01a", "2019r01a_fe_am_qs.pdf", "2019r01a_fe_am_ans.pdf", "R1 秋", "令和元年度 秋期 基本情報技術者試験 午前", 80),
    ("2019h31h", "2019h31h_fe_am_qs.pdf", "2019h31h_fe_am_ans.pdf", "H31 春", "平成31年度 春期 基本情報技術者試験 午前", 80),
    ("2018h30a", "2018h30a_fe_am_qs.pdf", "2018h30a_fe_am_ans.pdf", "H30 秋", "平成30年度 秋期 基本情報技術者試験 午前", 80),
    ("2018h30h", "2018h30h_fe_am_qs.pdf", "2018h30h_fe_am_ans.pdf", "H30 春", "平成30年度 春期 基本情報技術者試験 午前", 80),
    ("2017h29a", "2017h29a_fe_am_qs.pdf", "2017h29a_fe_am_ans.pdf", "H29 秋", "平成29年度 秋期 基本情報技術者試験 午前", 80),
    ("2017h29h", "2017h29h_fe_am_qs.pdf", "2017h29h_fe_am_ans.pdf", "H29 春", "平成29年度 春期 基本情報技術者試験 午前", 80),
]


def nfkc(s):
    return unicodedata.normalize("NFKC", s)


def is_scanned(doc):
    return sum(len(doc[p].get_text().strip()) for p in range(min(doc.page_count, 6))) < 50


def render(pdf_dir, work_dir):
    for ex_id, qs, _ans, _label, _src, _n in EXAMS:
        doc = pymupdf.open(os.path.join(pdf_dir, qs))
        if not is_scanned(doc):
            print(ex_id, "text layer, skip")
            continue
        out = os.path.join(work_dir, ex_id)
        os.makedirs(out, exist_ok=True)
        for p in range(doc.page_count):
            pix = doc[p].get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY)
            pix.save(os.path.join(out, "p%02d.png" % p))
        print(ex_id, "rendered", doc.page_count, "pages")


def parse_answers(path):
    text = nfkc("\n".join(pg.get_text() for pg in pymupdf.open(path)))
    res = {}
    for m in re.finditer(r"問\s*(\d+)\s+([アイウエ])\s+(?:([TMS])\s)?", text):
        res[int(m.group(1))] = ("アイウエ".index(m.group(2)), m.group(3))
    return res


def starts_text(doc):
    """テキスト層のあるPDF: 左端にある「問N」の位置を拾う -> [(page, y_px, no)]"""
    found = []
    for p in range(doc.page_count):
        words = doc[p].get_text("words")
        if not words:
            continue
        left = min(w[0] for w in words)
        for w in words:
            t = nfkc(w[4])
            m = re.fullmatch(r"問(\d+)", t)
            if m and w[0] < left + 30:
                found.append((p, w[1] * SCALE, int(m.group(1))))
    return found


def starts_ocr(ocr, page_w):
    """スキャンPDF: OCR結果から左端の「問N」行を拾う -> [(page, y_px, no or None)]"""
    found = []
    for pg in ocr:
        for ln in pg["lines"]:
            t = nfkc(ln["t"]).replace(" ", "")
            if ln["x"] > page_w * 0.135:
                continue
            m = re.match(r"[問間閊閏闘][^\d]{0,1}(\d{1,2})?", t)
            if m:
                found.append((pg["page"], ln["y"], int(m.group(1)) if m.group(1) else None))
    found.sort(key=lambda s: (s[0], s[1]))
    return found


def ink_bbox(pix, y0, y1):
    """グレースケールpixmapの y0..y1 の範囲で、インクのある範囲(px)を返す"""
    w, h, buf = pix.width, pix.height, pix.samples
    stride = pix.stride
    y0, y1 = max(0, int(y0)), min(h, int(y1))
    tbl = bytes(1 if v < 150 else 0 for v in range(256))
    top = bot = None
    xmin, xmax = w, 0
    for y in range(y0, y1):
        row = buf[y * stride:y * stride + w].translate(tbl)
        if row.count(1) >= 3:
            if top is None:
                top = y
            bot = y
            a = row.find(1)
            b = row.rfind(1)
            xmin, xmax = min(xmin, a), max(xmax, b)
    if top is None:
        return None
    return xmin, top, xmax + 1, bot + 1


# 背景のスキャンむらを白に飛ばし、階調を減らしてPNGを小さくする
_QT = bytes(255 if v > 208 else (v // 36) * 36 for v in range(256))


def save_crop(page, rect_px, path):
    x0, y0, x1, y1 = rect_px
    clip = pymupdf.Rect(x0 / SCALE, y0 / SCALE, x1 / SCALE, y1 / SCALE) & page.rect
    pix = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY, clip=clip)
    out = pymupdf.Pixmap(pymupdf.csGRAY, pix.width, pix.height, bytes(pix.samples).translate(_QT), False)
    out.save(path)
    return out.width, out.height


def build(pdf_dir, work_dir, data_dir):
    titles = {}
    tpath = os.path.join(data_dir, "titles.json")
    if os.path.exists(tpath):
        titles = json.load(open(tpath, encoding="utf-8"))
    db = {"exams": [], "questions": []}
    stems = []
    for ex_id, qs, ans, label, src, n in EXAMS:
        doc = pymupdf.open(os.path.join(pdf_dir, qs))
        answers = parse_answers(os.path.join(pdf_dir, ans))
        scanned = is_scanned(doc)
        ocr_by_page = {}
        if scanned:
            ocr = json.load(open(os.path.join(work_dir, ex_id, "ocr.json"), encoding="utf-8-sig"))
            ocr_by_page = {pg["page"]: pg["lines"] for pg in ocr}
            page_w = doc[0].rect.width * SCALE
            raw = starts_ocr(ocr, page_w)
            # 並び順で 1..n を振る(OCRの数字誤読に左右されないように)
            starts = [(p, y, i + 1) for i, (p, y, _no) in enumerate(raw)]
            agree = sum(1 for (s, r) in zip(starts, raw) if r[2] == s[2])
            print(ex_id, "OCR starts:", len(raw), "digit agreement:", agree)
        else:
            starts = starts_text(doc)
            print(ex_id, "text starts:", len(starts))
        if len(starts) != n or [s[2] for s in starts] != list(range(1, n + 1)):
            print("  !! expected", n, "questions; got", [s[2] for s in starts])
            if scanned:
                for r in raw:
                    print("    ", r)
            continue
        os.makedirs(os.path.join(data_dir, "img", ex_id), exist_ok=True)
        pix_cache = {}
        for i, (p, y, no) in enumerate(starts):
            page = doc[p]
            if p not in pix_cache:
                pix_cache.clear()
                pix_cache[p] = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY)
            pix = pix_cache[p]
            if i + 1 < len(starts) and starts[i + 1][0] == p:
                y_end = starts[i + 1][1] - 6
            else:
                # ページ下端。下にページ番号があるので除く
                y_end = pix.height * (0.925 if scanned else 0.94)
            bb = ink_bbox(pix, y - 10, y_end)
            if bb is None:
                print("  !! empty crop", ex_id, no)
                continue
            pad = 10
            rect = (max(0, bb[0] - pad), max(0, bb[1] - pad), min(pix.width, bb[2] + pad), min(pix.height, bb[3] + pad))
            rel = "img/%s/q%02d.png" % (ex_id, no)
            w, h = save_crop(page, rect, os.path.join(data_dir, rel))
            if no not in answers:
                print("  !! no answer", ex_id, no)
                continue
            a, cat = answers[no]
            qid = "%s-%02d" % (ex_id, no)
            # タイトル付け用に、問題文の冒頭だけを作業フォルダへ書き出す(DBには入れない)
            if scanned:
                ls = [l for l in ocr_by_page.get(p, []) if y - 8 <= l["y"] < y_end]
                ls.sort(key=lambda l: l["y"])
                stem = "".join(nfkc(l["t"]).replace(" ", "") for l in ls[:3])
            else:
                clip = pymupdf.Rect(0, (y - 4) / SCALE, page.rect.width, y_end / SCALE)
                stem = nfkc(page.get_text(clip=clip)).replace("\n", "").replace(" ", "")
            stems.append("%s\t%s" % (qid, stem[:95]))
            te = titles.get(ex_id, {})
            tl = te.get("titles", "").split("|")
            if len(tl) != n:
                print("  !! titles.json:", ex_id, "has", len(tl), "titles, expected", n)
            t = {"title": tl[no - 1] if no <= len(tl) else "", "cat": te.get("cats", "")[no - 1:no]}
            fl = "".join(ch * int(cnt or 1) for ch, cnt in re.findall(r"([A-Z])(\d*)", te.get("fields", "")))
            if len(fl) != n:
                print("  !! titles.json:", ex_id, "fields length", len(fl), "expected", n)
            db["questions"].append({
                "id": qid, "exam": ex_id, "no": no, "ans": a,
                "cat": cat or t.get("cat") or "T",
                "field": fl[no - 1:no] or "K",
                "title": t.get("title", ""),
                "img": "data/" + rel, "w": w, "h": h,
            })
        db["exams"].append({"id": ex_id, "label": label, "source": src, "count": n})
    with open(os.path.join(data_dir, "questions.json"), "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
    with open(os.path.join(data_dir, "questions.js"), "w", encoding="utf-8") as f:
        f.write("// 自動生成: tools/build_db.py  出典: IPA 独立行政法人 情報処理推進機構 基本情報技術者試験\n")
        f.write("window.FE_DB = " + json.dumps(db, ensure_ascii=False, separators=(",", ":")) + ";\n")
    with open(os.path.join(work_dir, "stems.tsv"), "w", encoding="utf-8") as f:
        f.write("\n".join(stems))
    total = 0
    for root, _d, files in os.walk(os.path.join(data_dir, "img")):
        total += sum(os.path.getsize(os.path.join(root, x)) for x in files)
    print("questions:", len(db["questions"]), " images: %.1f MB" % (total / 1e6))


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "render":
        render(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 5 and sys.argv[1] == "build":
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
