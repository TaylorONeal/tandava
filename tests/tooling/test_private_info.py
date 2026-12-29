"""Tests for scripts/check-private-info.py. Fake values only, built from parts so
no scanner mistakes this file for a leak."""
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

FAKE_EMAIL = "jane.doe" + "@" + "gmail.com"
FAKE_HOME = "/" + "Users/jdoe/projects"
FAKE_ICLOUD = "Mobile " + "Documents/com~apple~CloudDocs"

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "check-private-info.py"
if not SCRIPT.exists():  # running from the template folder
    SCRIPT = pathlib.Path(__file__).resolve().parent / "check-private-info.py"


def sh(cwd, *args):
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)


class PrivateInfoCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        sh(self.dir, "git", "init", "-q", "-b", "main")
        sh(self.dir, "git", "config", "user.email", "test@example.com")
        sh(self.dir, "git", "config", "user.name", "Test")
        self.write("README.md", "# Template\n\nContact: team@example.com\n")
        self.commit("start")
        sh(self.dir, "git", "checkout", "-q", "-b", "change")

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, text):
        p = pathlib.Path(self.dir, name)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self, msg):
        sh(self.dir, "git", "add", "-A")
        sh(self.dir, "git", "commit", "-q", "-m", msg)

    def run_check(self, *extra, env=None):
        e = {k: v for k, v in os.environ.items() if k not in ("PRIVATE_TERMS", "PR_TITLE", "PR_BODY", "REQUIRE_TERMS")}
        e.update(env or {})
        return subprocess.run([sys.executable, str(SCRIPT), "--base", "main", "--head", "HEAD", *extra],
                              cwd=self.dir, capture_output=True, text=True, env=e)

    def test_clean_change_passes(self):
        self.write("docs/guide.md", "Ask before deleting shared work. Write to dev@example.org.\n")
        self.commit("docs: add guide")
        r = self.run_check()
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_personal_email_fails_and_is_not_printed(self):
        self.write("docs/guide.md", "Reach me at " + FAKE_EMAIL + "\n")
        self.commit("docs: add guide")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("docs/guide.md:1: email address", r.stdout)
        self.assertNotIn("jane.doe", r.stdout)

    def test_private_term_in_file_fails(self):
        self.write("docs/guide.md", "line one\nOur Zebracorn app does this.\n")
        self.commit("docs: add guide")
        r = self.run_check(env={"PRIVATE_TERMS": "# names\n\nzebracorn\n"})
        self.assertEqual(r.returncode, 1)
        self.assertIn("docs/guide.md:2: private term #3", r.stdout)
        self.assertNotIn("ebracorn", r.stdout)

    def test_term_in_commit_message_fails(self):
        self.write("docs/guide.md", "generic text\n")
        self.commit("docs: fix the Zebracorn backup")
        r = self.run_check(env={"PRIVATE_TERMS": "zebracorn"})
        self.assertEqual(r.returncode, 1)
        self.assertIn("message: private term #1", r.stdout)

    def test_term_in_pr_body_fails(self):
        self.write("docs/guide.md", "generic text\n")
        self.commit("docs: add guide")
        r = self.run_check(env={"PRIVATE_TERMS": "zebracorn", "PR_BODY": "Before:\nZebracorn broke."})
        self.assertEqual(r.returncode, 1)
        self.assertIn("PR body line 2: private term #1", r.stdout)

    def test_text_file_is_checked(self):
        self.write("docs/guide.md", "generic text\n")
        self.commit("docs: add guide")
        draft = pathlib.Path(self.dir, "..", "draft-body.md").resolve()
        draft.write_text("See drive.google.com/" + "file/d/abcdefghijklmnop/view\n")
        try:
            r = self.run_check("--text-file", str(draft))
        finally:
            draft.unlink()
        self.assertEqual(r.returncode, 1)
        self.assertIn("draft-body.md line 1: private doc link", r.stdout)

    def test_old_lines_are_not_rechecked(self):
        self.write("README.md", "# Template\n\nContact: team@example.com\nMade by someone at " + FAKE_EMAIL + "\n")
        sh(self.dir, "git", "checkout", "-q", "main")
        self.commit("old content")
        sh(self.dir, "git", "checkout", "-q", "change")
        sh(self.dir, "git", "merge", "-q", "main")
        self.write("docs/guide.md", "generic text\n")
        self.commit("docs: add guide")
        r = self.run_check()
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_home_and_icloud_paths_fail(self):
        self.write("docs/setup.md", "cd " + FAKE_HOME + "\nOpen " + FAKE_ICLOUD + "\nUse /Users/<you>/code\n")
        self.commit("docs: setup")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("docs/setup.md:1: home folder path", r.stdout)
        self.assertIn("docs/setup.md:2: iCloud path", r.stdout)
        self.assertNotIn("docs/setup.md:3", r.stdout)

    def test_require_terms_fails_without_list(self):
        self.write("docs/guide.md", "generic text\n")
        self.commit("docs: add guide")
        r = self.run_check(env={"REQUIRE_TERMS": "true"})
        self.assertEqual(r.returncode, 2)

    def test_tree_mode_checks_existing_files(self):
        r = subprocess.run([sys.executable, str(SCRIPT), "--tree"], cwd=self.dir, capture_output=True, text=True,
                           env={**os.environ, "PRIVATE_TERMS": "template"})
        self.assertEqual(r.returncode, 1)
        self.assertIn("README.md:1: private term #1", r.stdout)

    # Private working notes (added Dec 29, 2026, after a public repo carried a
    # maintainer's plan, backlog and progress log in docs/plans).
    def test_planted_planning_note_fails(self):
        self.write("docs/plans/PROGRESS.md", "Shipped the thing. Next: the other thing.\n")
        self.commit("docs: progress")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("docs/plans/PROGRESS.md: private working note file", r.stdout)

    def test_handoff_and_local_files_fail(self):
        self.write("HANDOFF.md", "pick up here\n")
        self.write("notes/today.local.md", "scratch\n")
        self.commit("add notes")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("HANDOFF.md: private working note file", r.stdout)
        self.assertIn("notes/today.local.md: private working note file", r.stdout)

    def test_allowlisted_public_template_passes(self):
        self.write(".github/private-notes-allow.txt", "# public on purpose\ntemplates/session-log.md\n")
        self.write("templates/session-log.md", "# Session log template\n\n- Date:\n")
        self.commit("add template")
        r = self.run_check()
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_payment_account_id_fails(self):
        self.write("docs/setup.md", "Platform account acct_1" + "AbCdEfGhIjKlMnOp" + " is live.\n")
        self.commit("docs: setup")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("payment account id", r.stdout)

    def test_agent_session_link_fails(self):
        self.write("docs/log.md", "See claude.ai/code/" + "session_01" + "A" * 22 + "\n")
        self.commit("docs: log")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("agent session or chat link", r.stdout)

    def test_account_ownership_note_fails(self):
        self.write("docs/ops.md", "The operator account owns the database project.\n")
        self.commit("docs: ops")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("account ownership note", r.stdout)

    def test_tree_mode_finds_existing_note(self):
        self.write("tasks/backlog.md", "1. thing\n")
        self.commit("add backlog")
        e = {k: v for k, v in os.environ.items() if k not in ("PRIVATE_TERMS", "REQUIRE_TERMS")}
        r = subprocess.run([sys.executable, str(SCRIPT), "--tree"], cwd=self.dir, capture_output=True, text=True, env=e)
        self.assertEqual(r.returncode, 1)
        self.assertIn("tasks/backlog.md: private working note file", r.stdout)

    # Codex review on the Dec 29 rollout PRs.
    def test_detail_added_then_removed_still_fails(self):
        self.write("docs/guide.md", "Reach me at " + FAKE_EMAIL + "\n")
        self.commit("docs: add")
        self.write("docs/guide.md", "Reach me through the issue tracker.\n")
        self.commit("docs: remove")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("email address", r.stdout)
        self.assertNotIn("jane.doe", r.stdout)

    def test_note_added_then_deleted_still_fails(self):
        self.write("docs/plans/PROGRESS.md", "notes\n")
        self.commit("add")
        os.remove(os.path.join(self.dir, "docs/plans/PROGRESS.md"))
        self.commit("remove")
        r = self.run_check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("docs/plans/PROGRESS.md: private working note file", r.stdout)

    def test_private_term_in_file_name_fails_and_name_is_hidden(self):
        self.write("docs/Zebracorn.md", "Ordinary public text.\n")
        self.commit("docs: add")
        r = self.run_check(env={"PRIVATE_TERMS": "zebracorn"})
        self.assertEqual(r.returncode, 1)
        self.assertIn("file name: private term #1", r.stdout)
        self.assertNotIn("ebracorn", r.stdout)

    def test_hidden_name_in_content_finding(self):
        self.write("zebracorn/PLAN.md", "Reach me at " + FAKE_EMAIL + "\n")
        self.commit("add")
        r = self.run_check(env={"PRIVATE_TERMS": "zebracorn"})
        self.assertEqual(r.returncode, 1)
        self.assertNotIn("ebracorn", r.stdout)
        self.assertIn("name hidden", r.stdout)


if __name__ == "__main__":
    unittest.main()
