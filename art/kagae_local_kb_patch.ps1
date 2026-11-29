$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\gateway\pipeline.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

$old = @'
def local_knowledge_reply(question: str, items: list[dict]) -> str:
    """最朴素的本地知识匹配：关键词/问题包含关系，分数打到 0.6 以上才用。"""
    q = normalize(question)
    best = ("", 0.0)
    for item in items:
        question_text = normalize(item.get("question") or "")
        keywords = normalize(item.get("keywords") or "")
        if not question_text and not keywords:
            continue
        score = 0.0
        if question_text and (question_text in q or q in question_text):
            score = 0.9
        elif keywords:
            parts = [k for k in re.split(r"[,，/、;；]+", item.get("keywords") or "") if k.strip()]
            hits = sum(1 for k in parts if normalize(k) and normalize(k) in q)
            if parts:
                score = 0.6 * hits / len(parts)
        if score > best[1]:
            best = (item.get("answer") or item.get("summary") or "", score)
    return best[0] if best[1] >= 0.6 else ""
'@

$new = @'
STOP_GRAMS = {"什么", "怎么", "如何", "是什", "为什", "可以", "帮我", "一下", "哪些", "这个", "那个"}


def _bigrams(text: str) -> list[str]:
    grams = []
    for i in range(len(text) - 1):
        gram = text[i:i + 2]
        if gram in STOP_GRAMS:
            continue
        grams.append(gram)
    return grams


def local_knowledge_reply(question: str, items: list[dict]) -> str:
    """本地知识匹配：问题包含 / 关键词命中 / 二元组覆盖率，分数 ≥0.6 才采用。"""
    q = normalize(question)
    q_grams = _bigrams(q)
    best = ("", 0.0)
    for item in items:
        question_text = normalize(item.get("question") or "")
        keywords = normalize(item.get("keywords") or "")
        answer = str(item.get("answer") or "")
        summary = str(item.get("summary") or "")
        haystack = normalize(question_text + keywords + answer + summary)
        if not haystack:
            continue

        score = 0.0
        if question_text and (question_text in q or q in question_text):
            score = 0.9
        elif q and q in haystack:
            score = 0.85
        elif q_grams:
            hits = sum(1 for gram in q_grams if gram in haystack)
            coverage = hits / len(q_grams)
            score = min(0.95, coverage * 1.6)
        if score > best[1]:
            best = (answer or summary, score)
    return best[0] if best[1] >= 0.6 else ""
'@

if ($c.Contains($old)) {
  $c = $c.Replace($old, $new)
  [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
  "  [OK] 本地知识匹配改为二元组覆盖率"
} else {
  "  [SKIP] 未找到待替换函数"
}
