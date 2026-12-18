"""Build the app's data files from plan.txt and the KJV JSON source.

Usage:  python tools/build_data.py <path-to-Bible-kjv-master-folder>

Writes:
  docs/data/plan.json      365 days of readings (keyed "MM-DD")
  docs/data/books.json     book names + chapter counts
  docs/data/kjv/NN.json    one file per book: [[verse, verse, ...], [chapter 2 ...], ...]

It also checks the plan: every reference must exist in the KJV, and it reports
how many times each chapter is covered so transcription slips stand out.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DATA = ROOT / "docs" / "data"

# (canonical name, source file stem, plan abbreviations)
BOOKS = [
    ("Genesis", "Genesis", ["Gen"]), ("Exodus", "Exodus", ["Ex"]),
    ("Leviticus", "Leviticus", ["Lev"]), ("Numbers", "Numbers", ["Num"]),
    ("Deuteronomy", "Deuteronomy", ["Deut"]), ("Joshua", "Joshua", ["Josh"]),
    ("Judges", "Judges", ["Judg"]), ("Ruth", "Ruth", ["Ruth"]),
    ("1 Samuel", "1Samuel", ["1 Sam"]), ("2 Samuel", "2Samuel", ["2 Sam"]),
    ("1 Kings", "1Kings", ["1 Kgs"]), ("2 Kings", "2Kings", ["2 Kgs"]),
    ("1 Chronicles", "1Chronicles", ["1 Chr"]), ("2 Chronicles", "2Chronicles", ["2 Chr"]),
    ("Ezra", "Ezra", ["Ezra"]), ("Nehemiah", "Nehemiah", ["Neh"]),
    ("Esther", "Esther", ["Esth"]), ("Job", "Job", ["Job"]),
    ("Psalms", "Psalms", ["Ps"]), ("Proverbs", "Proverbs", ["Prov"]),
    ("Ecclesiastes", "Ecclesiastes", ["Eccl"]), ("Song of Solomon", "SongofSolomon", ["Song"]),
    ("Isaiah", "Isaiah", ["Isa"]), ("Jeremiah", "Jeremiah", ["Jer"]),
    ("Lamentations", "Lamentations", ["Lam"]), ("Ezekiel", "Ezekiel", ["Ezek"]),
    ("Daniel", "Daniel", ["Dan"]), ("Hosea", "Hosea", ["Hos"]),
    ("Joel", "Joel", ["Joel"]), ("Amos", "Amos", ["Amos"]),
    ("Obadiah", "Obadiah", ["Obad"]), ("Jonah", "Jonah", ["Jonah"]),
    ("Micah", "Micah", ["Mic"]), ("Nahum", "Nahum", ["Nah"]),
    ("Habakkuk", "Habakkuk", ["Hab"]), ("Zephaniah", "Zephaniah", ["Zeph"]),
    ("Haggai", "Haggai", ["Hag"]), ("Zechariah", "Zechariah", ["Zech"]),
    ("Malachi", "Malachi", ["Mal"]),
    ("Matthew", "Matthew", ["Matt"]), ("Mark", "Mark", ["Mark"]),
    ("Luke", "Luke", ["Luke"]), ("John", "John", ["John"]),
    ("Acts", "Acts", ["Acts"]), ("Romans", "Romans", ["Rom"]),
    ("1 Corinthians", "1Corinthians", ["1 Cor"]), ("2 Corinthians", "2Corinthians", ["2 Cor"]),
    ("Galatians", "Galatians", ["Gal"]), ("Ephesians", "Ephesians", ["Eph"]),
    ("Philippians", "Philippians", ["Phil"]), ("Colossians", "Colossians", ["Col"]),
    ("1 Thessalonians", "1Thessalonians", ["1 Thess"]), ("2 Thessalonians", "2Thessalonians", ["2 Thess"]),
    ("1 Timothy", "1Timothy", ["1 Tim"]), ("2 Timothy", "2Timothy", ["2 Tim"]),
    ("Titus", "Titus", ["Titus"]), ("Philemon", "Philemon", ["Philemon"]),
    ("Hebrews", "Hebrews", ["Heb"]), ("James", "James", ["James"]),
    ("1 Peter", "1Peter", ["1 Pet"]), ("2 Peter", "2Peter", ["2 Pet"]),
    ("1 John", "1John", ["1 John"]), ("2 John", "2John", ["2 John"]),
    ("3 John", "3John", ["3 John"]), ("Jude", "Jude", ["Jude"]),
    ("Revelation", "Revelation", ["Rev"]),
]
ABBR = {a: i for i, (_, _, abbrs) in enumerate(BOOKS) for a in abbrs}
SLOTS = ["Old Testament", "Psalms", "Proverbs", "New Testament"]
EN_DASH = "\u2013"


def load_kjv(src: Path):
    books = []
    for name, stem, _ in BOOKS:
        raw = json.loads((src / f"{stem}.json").read_text(encoding="utf-8-sig"))
        chapters = []
        for ch in raw["chapters"]:
            assert int(ch["chapter"]) == len(chapters) + 1, (name, ch["chapter"])
            verses = []
            for v in ch["verses"]:
                assert int(v["verse"]) == len(verses) + 1, (name, ch["chapter"], v["verse"])
                verses.append(clean(v["text"]))
            chapters.append(verses)
        books.append(chapters)
    return books


def clean(text: str) -> str:
    text = text.replace("\u00b6", "").replace("  ", " ").strip()
    return text


REF = re.compile(r"^(?P<book>(?:[123] )?[A-Za-z]+)(?: (?P<rest>.+))?$")


def parse_ref(ref: str, kjv):
    """Return (book index, [segments], display label). Segment = [chapter, fromVerse, toVerse]."""
    m = REF.match(ref.strip())
    if not m or m.group("book") not in ABBR:
        raise ValueError(f"Unknown book in {ref!r}")
    b = ABBR[m.group("book")]
    chapters = kjv[b]
    name = BOOKS[b][0]
    rest = m.group("rest")
    if rest is None:  # whole book
        segs = [[c + 1, 1, len(chapters[c])] for c in range(len(chapters))]
        label = name if len(chapters) == 1 else f"{name} 1{EN_DASH}{len(chapters)}"
        return b, segs, label
    if ":" in rest:  # single chapter, verse range  e.g. 18:1-15
        c, vr = rest.split(":")
        c = int(c)
        v1, v2 = (int(x) for x in vr.split("-"))
        n = len(chapters[c - 1])
        if not (1 <= v1 <= v2 <= n):
            raise ValueError(f"{ref}: verses out of range (chapter has {n})")
        if v1 == 1 and v2 == n:
            print(f"  note: {ref} is the whole chapter")
        singular = "Psalm" if name == "Psalms" else name
        return b, [[c, v1, v2]], f"{singular} {c}:{v1}{EN_DASH}{v2}"
    if "-" in rest:
        c1, c2 = (int(x) for x in rest.split("-"))
    else:
        c1 = c2 = int(rest)
    if not (1 <= c1 <= c2 <= len(chapters)):
        raise ValueError(f"{ref}: chapters out of range (book has {len(chapters)})")
    segs = [[c, 1, len(chapters[c - 1])] for c in range(c1, c2 + 1)]
    singular = "Psalm" if (name == "Psalms" and c1 == c2) else name
    label = f"{singular} {c1}" if c1 == c2 else f"{singular} {c1}{EN_DASH}{c2}"
    return b, segs, label


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    kjv = load_kjv(Path(sys.argv[1]))

    plan = {}
    coverage = Counter()  # (book, chapter, verse) -> times read
    for line in (ROOT / "plan.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        day, refs = line.split("|")
        slots = refs.split(";")
        assert len(slots) == 4, line
        entry = []
        for slot_name, slot in zip(SLOTS, slots):
            parts = [parse_ref(r, kjv) for r in slot.split("+")]
            passages = [{"b": b, "s": segs} for b, segs, _ in parts]
            label = " & ".join(lbl for _, _, lbl in parts)
            entry.append({"slot": slot_name, "label": label, "p": passages})
            for b, segs, _ in parts:
                for c, v1, v2 in segs:
                    for v in range(v1, v2 + 1):
                        coverage[(b, c, v)] += 1
        assert day not in plan, f"duplicate day {day}"
        plan[day] = entry

    # Check the calendar has every day of a non-leap year.
    import datetime
    d = datetime.date(2027, 1, 1)
    expected = []
    while d.year == 2027:
        expected.append(d.strftime("%m-%d"))
        d += datetime.timedelta(days=1)
    missing = [x for x in expected if x not in plan]
    print(f"Days in plan: {len(plan)}; missing days: {missing or 'none'}")

    # Coverage report by book: how many times each verse is read.
    print("\nCoverage (times each verse is read; ranges show gaps/overlaps):")
    for b, chapters in enumerate(kjv):
        counts = Counter()
        odd = []
        for c, verses in enumerate(chapters, 1):
            for v in range(1, len(verses) + 1):
                n = coverage[(b, c, v)]
                counts[n] += 1
        typical = counts.most_common(1)[0][0]
        if len(counts) > 1:
            for c, verses in enumerate(chapters, 1):
                for v in range(1, len(verses) + 1):
                    if coverage[(b, c, v)] != typical:
                        odd.append(f"{c}:{v}x{coverage[(b, c, v)]}")
        flag = "" if not odd else f"   <-- differs: {', '.join(odd[:12])}{' ...' if len(odd) > 12 else ''}"
        print(f"  {BOOKS[b][0]:<16} read {typical}x{flag}")

    APP_DATA.mkdir(parents=True, exist_ok=True)
    (APP_DATA / "kjv").mkdir(exist_ok=True)
    (APP_DATA / "plan.json").write_text(json.dumps(plan, separators=(",", ":")), encoding="utf-8")
    books_meta = [{"name": n, "chapters": len(kjv[i])} for i, (n, _, _) in enumerate(BOOKS)]
    (APP_DATA / "books.json").write_text(json.dumps(books_meta, separators=(",", ":")), encoding="utf-8")
    for i, chapters in enumerate(kjv):
        (APP_DATA / "kjv" / f"{i:02d}.json").write_text(
            json.dumps(chapters, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"\nWrote {APP_DATA}")


if __name__ == "__main__":
    main()
