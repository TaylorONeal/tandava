#!/usr/bin/env python3
"""Fail when a change to a public repo carries private details.

Checks what a change adds, not what was already there:
  - lines added between --base and --head (default: origin/main and HEAD)
  - commit messages in that range
  - pull request title and body (PR_TITLE, PR_BODY) and any --text-file

Two kinds of rule:
  - built in: personal email addresses, phone numbers, home folder paths,
    iCloud paths, and links that open private docs, chats or dashboards
  - private terms: one regex per line, from PRIVATE_TERMS (a CI secret) and
    any --terms-file. The list itself never lives in a public repo.

A third kind of rule looks at file paths: private working notes (plans,
backlogs, progress logs, handoffs, session notes, TODO and triage lists,
agent memory folders, .local files) don't belong in a public repo at all. A
file that matches but is public on purpose (a template, a public roadmap) is
listed, one path or glob per line, in .github/private-notes-allow.txt.

It prints where a match is and which rule matched, never the matched text,
because CI logs on a public repo are public.

Usage:
  check-private-info.py [--base REF] [--head REF] [--terms-file F]... [--text-file F]...
  check-private-info.py --tree [--terms-file F]...   (every tracked file at HEAD)
Env: PRIVATE_TERMS, PR_TITLE, PR_BODY, REQUIRE_TERMS=true (fail when no terms are set)
"""
import argparse
import os
import re
import subprocess
import sys

SELF = {
    "scripts/check-private-info.py",
    "tests/tooling/test_private_info.py",
    ".github/workflows/privacy-check.yml",
}

EMAIL_OK = re.compile(
    r"@(?:[\w-]+\.)*(?:example\.(?:com|org|net)|example|test|invalid|localhost)$"
    r"|@(?:test|co|domain|company|acme|email)\.(?:com|co|org|net)$"
    r"|@users\.noreply\.github\.com$|^(?:no-?reply|git)@|your",
    re.I,
)
PLACEHOLDER = re.compile(r"your|example|xxxx|placeholder|<|\{", re.I)

BUILT_IN = [
    ("email address", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")),
    ("phone number", re.compile(r"(?<![\w.])(?:\+?1[ .-]?)?\(?[2-9]\d{2}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.])")),
    ("home folder path", re.compile(r"/Users/(?!Shared\b|you\b|me\b|name\b|username\b|user\b|USER\b)[A-Za-z][\w.-]*|C:\\\\?Users\\\\?(?!Public\b)[A-Za-z][\w.-]*")),
    ("iCloud path", re.compile(r"Mobile Documents|com~apple~CloudDocs")),
    ("private doc link", re.compile(r"drive\.google\.com/(?:file/d/|drive/(?:u/\d+/)?folders/|open\?id=)[\w-]{10,}|docs\.google\.com/(?:document|spreadsheets|presentation|forms)/d/[\w-]{10,}")),
    ("private chat or artifact link", re.compile(r"claude\.ai/(?:artifact|chat|project|public/artifacts|code/artifact)/[\w-]{8,}|[\w-]+\.slack\.com/archives/|notion\.so/\S*[0-9a-f]{32}")),
    ("database project id", re.compile(r"\b[a-z]{20}\.supabase\.co\b|supabase\.com/dashboard/project/[a-z]{20}\b|\bneon\b.{0,40}\b[a-z]+-[a-z]+-\d{8}\b", re.I)),
    ("payment account id", re.compile(r"\bacct_1[A-Za-z0-9]{14,}\b")),
    ("agent session or chat link", re.compile(r"claude\.ai/code/(?:session|project)|\b(?:session|cmsg|cse|trig)_01[A-Za-z0-9]{20,}\b|chatgpt\.com/(?:c|g|share)/[\w-]{8,}")),
    ("account ownership note", re.compile(r"\b(?:operator|personal|owner'?s|maintainer'?s|my|our) (?:\w+ ){0,2}(?:login|account) (?:owns|holds|is used for|is the one)\b|\bsigned in (?:as|with) (?:the |my |our )?(?:operator|personal|owner|maintainer)\b|\b(?:which|whose) (?:login|account) (?:owns|holds)\b", re.I)),
    ("hosting or DNS account note", re.compile(r"\bDNS (?:is |lives |sits )?(?:at|with|on|in) (?:GoDaddy|Squarespace|Namecheap|Porkbun|Google Domains|Hover|Gandi)\b|\b(?:GoDaddy|Namecheap|Porkbun) (?:DNS|account|login)\b|\bSquarespace (?:DNS|account|login)\b", re.I)),
]

NOTE_PATH = re.compile(
    r"(?:^|/)(?:plans|tasks|handoffs?|sessions?|\.task-notes|working-notes|\.mempalace|agent[-_]?memory)/(?:[^/]+/)*[^/]+\.(?:md|markdown|txt)$"
    r"|(?:^|/)(?:PROGRESS|BACKLOG|TODO|TRIAGE|HANDOFFS?|CONTINUE[-_]HERE|SESSION[-_]?(?:LOG|NOTES)|WORKING[-_]NOTES|NOTES"
    r"|LESSONS[-_]LEARNED|AGENT[-_]LEARNINGS|STATUS(?:[-_][-\w]*)?|PLAN|NEXT[-_]STEPS)\.(?:md|txt|json)$"
    r"|\.local(?:\.[A-Za-z]+)?$",
    re.I,
)
ALLOW_FILE = ".github/private-notes-allow.txt"


def allowed_paths():
    import fnmatch
    try:
        with open(ALLOW_FILE, encoding="utf-8") as fh:
            pats = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    except FileNotFoundError:
        pats = []
    return lambda path: any(fnmatch.fnmatch(path, p) for p in pats)


def note_paths(paths):
    ok = allowed_paths()
    return [p for p in paths if p and p not in SELF and NOTE_PATH.search(p) and not ok(p)]


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout


def load_terms(files):
    lines = os.environ.get("PRIVATE_TERMS", "").splitlines()
    for f in files:
        with open(f, encoding="utf-8") as fh:
            lines += fh.read().splitlines()
    terms = []
    for n, raw in enumerate(lines, 1):
        t = raw.strip()
        if not t or t.startswith("#"):
            continue
        try:
            terms.append((n, re.compile(t, re.I)))
        except re.error:
            print(f"private term #{n} is not a valid regex; skipped")
    return terms


def hits(text, terms):
    found = []
    for name, rx in BUILT_IN:
        for m in rx.finditer(text):
            s = m.group(0)
            if name == "email address" and (EMAIL_OK.search(s) or re.search(r"@\d(?:\.\d)?x(?:[-~.]|$)", s)):
                continue
            if name == "phone number" and re.search(r"555[ .-]01\d\d", s):
                continue
            if name == "database project id" and PLACEHOLDER.search(s):
                continue
            found.append(name)
            break
    for n, rx in terms:
        if rx.search(text):
            found.append(f"private term #{n}")
    return found


def added_lines(base, head):
    diff = git("diff", "--unified=0", "--no-color", "--no-ext-diff", f"{base}...{head}")
    path, line, header = None, 0, False
    for raw in diff.splitlines():
        if raw.startswith("diff --git "):
            path, header = None, True
        elif header and raw.startswith("+++ "):
            p = raw[4:]
            path = None if p == "/dev/null" else p[2:] if p.startswith("b/") else p
        elif raw.startswith("@@"):
            header = False
            m = re.search(r"\+(\d+)", raw)
            line = int(m.group(1)) if m else 0
        elif not header and raw.startswith("+") and path is not None:
            yield path, line, raw[1:]
            line += 1


def tree_lines():
    for path in git("ls-files", "-z").split("\0"):
        if not path or path in SELF:
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                for i, l in enumerate(fh, 1):
                    yield path, i, l
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            continue


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--head", default="HEAD")
    ap.add_argument("--tree", action="store_true", help="check every tracked file at HEAD")
    ap.add_argument("--terms-file", action="append", default=[])
    ap.add_argument("--text-file", action="append", default=[], help="also check this file (a PR body draft)")
    a = ap.parse_args(argv)

    terms = load_terms(a.terms_file)
    if not terms:
        if os.environ.get("REQUIRE_TERMS", "").lower() == "true":
            print("No private term list is set. Set the PRIVATE_TERMS secret (Settings > Secrets and variables > Actions).")
            return 2
        print("No private term list set; built-in rules only.")

    problems = []
    if a.tree:
        changed = git("ls-files", "-z").split("\0")
    else:
        changed = git("diff", "--name-only", "-z", "--diff-filter=ACMR", f"{a.base}...{a.head}").split("\0")
    for p in note_paths(changed):
        problems.append(f"{p}: private working note file (move it to a private place, or list it in {ALLOW_FILE} if it is public on purpose)")
    if a.tree:
        for path, n, text in tree_lines():
            for h in hits(text, terms):
                problems.append(f"{path}:{n}: {h}")
    else:
        for path, n, text in added_lines(a.base, a.head):
            if path in SELF:
                continue
            for h in hits(text, terms):
                problems.append(f"{path}:{n}: {h}")
        log = git("log", "--format=%h%x00%B%x01", f"{a.base}..{a.head}")
        for entry in log.split("\x01"):
            if "\x00" not in entry:
                continue
            sha, body = entry.strip("\n").split("\x00", 1)
            for h in hits(body, terms):
                problems.append(f"commit {sha} message: {h}")

    texts = [("PR title", os.environ.get("PR_TITLE", "")), ("PR body", os.environ.get("PR_BODY", ""))]
    for f in a.text_file:
        with open(f, encoding="utf-8") as fh:
            texts.append((os.path.basename(f), fh.read()))
    for label, text in texts:
        for n, l in enumerate(text.splitlines(), 1):
            for h in hits(l, terms):
                problems.append(f"{label} line {n}: {h}")

    if problems:
        print("Private details found. Matched text is not shown.")
        for p in problems:
            print("  " + p)
        print("Move the specific detail to a private place and describe it here in generic words.")
        return 1
    print("No private details found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
