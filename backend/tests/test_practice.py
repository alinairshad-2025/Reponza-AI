"""Tests for Practice and Debug. Docker is replaced by a fake runner, the language model by a fake client,
so these run anywhere without Docker or an API key. Error detection is checked against real tracebacks."""
import io
import json
import os
import tempfile

import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402
from app.main import app  # noqa: E402
from tests.auth_helper import authenticate  # noqa: E402
from app.services import explain, llm, practice, run_analysis, sandbox  # noqa: E402
from app.services.sandbox import SandboxResult, SandboxUnavailable  # noqa: E402
from tests.practice_samples import SAMPLES  # noqa: E402

client = TestClient(app)
authenticate(client)


def result(name=None, **kw) -> SandboxResult:
    base = dict(exit_code=0, stdout="", stderr="", duration_ms=120)
    if name:
        s = SAMPLES[name]
        base.update(exit_code=s["exit"], stdout=s["stdout"], stderr=s["stderr"])
    base.update(kw)
    return SandboxResult(**base)


class FakeRunner:
    def __init__(self, res=None, error=None):
        self.res, self.error, self.calls = res or result("ok"), error, []

    def run(self, code, stdin=""):
        self.calls.append((code, stdin))
        if self.error:
            raise self.error
        return self.res


class FakeLLM:
    def __init__(self, fail=None):
        self.prompts, self.fail = [], fail

    def generate_json(self, system, prompt, schema):
        self.prompts.append(prompt)
        if self.fail:
            raise self.fail
        return json.dumps({"what_happened": "You divided by zero.", "why": "b is 0 on line 2.", "hint": "Check b before dividing.", "fixed_code": "print(1)"})


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(practice, "_limiter", practice.RateLimiter(config.RUNS_PER_MINUTE))
    monkeypatch.setattr(practice, "_runner", FakeRunner())
    fake = FakeLLM()
    monkeypatch.setattr(llm, "_client", fake)
    return fake


def use_runner(monkeypatch, runner):
    monkeypatch.setattr(practice, "_runner", runner)
    return runner


# ------------------------------------------------------------------ classification of real runs
@pytest.mark.parametrize("name, category, kind, line", [
    ("zerodiv", "runtime_error", "ZeroDivisionError", 2),
    ("name", "runtime_error", "NameError", 1),
    ("keyerror", "runtime_error", "KeyError", 2),
    ("lib", "runtime_error", "json.decoder.JSONDecodeError", 2),   # last frame in the learner's own file, not in json/
    ("custom", "runtime_error", "MyErr", 3),
    ("recursion", "runtime_error", "RecursionError", 2),
    ("chained", "runtime_error", "ValueError", 4),                 # the final exception of a chain
    ("eof", "runtime_error", "EOFError", 1),
    ("syntax_paren", "syntax_error", "SyntaxError", 1),
    ("syntax_colon", "syntax_error", "SyntaxError", 1),
    ("indent_after", "syntax_error", "IndentationError", 2),
    ("indent_unexpected", "syntax_error", "IndentationError", 2),
])
def test_classifies_real_errors(name, category, kind, line):
    a = run_analysis.classify(result(name))
    assert (a.category, a.error["type"], a.error["line"]) == (category, kind, line)


def test_error_message_is_extracted():
    assert run_analysis.classify(result("name")).error["message"] == "name 'undefined_name' is not defined"
    assert run_analysis.classify(result("custom")).error["message"] == "boom"


@pytest.mark.parametrize("name", ["ok", "stdin"])
def test_success_is_not_an_error(name):
    a = run_analysis.classify(result(name))
    assert a.category == "none" and a.error is None


def test_warnings_on_stderr_do_not_make_a_failure():
    assert run_analysis.classify(result(exit_code=0, stderr="DeprecationWarning: old thing\n")).category == "none"


def test_plain_text_on_stderr_is_not_mistaken_for_an_exception():
    a = run_analysis.classify(result(exit_code=1, stderr="Hello: world\n"))
    assert a.category == "exit_code"
    assert run_analysis.classify(result(exit_code=1, stderr="Killed\n")).category == "exit_code"


def test_exit_code_without_a_traceback():
    a = run_analysis.classify(result("exit3"))
    assert a.category == "exit_code" and "3" in a.error["message"]


def test_timeout_is_recognised_three_ways():
    assert run_analysis.classify(result("timeout")).category == "timeout"                       # exit 124 from `timeout`
    assert run_analysis.classify(result(exit_code=None, timed_out=True)).category == "timeout"  # host timer
    slow_kill = result(exit_code=137, duration_ms=config.SANDBOX_TIME_LIMIT_SEC * 1000 + 50)
    assert run_analysis.classify(slow_kill).category == "timeout"                               # SIGKILL after the limit


def test_memory_limit_needs_docker_to_say_so():
    assert run_analysis.classify(result(exit_code=137, oom_killed=True)).category == "memory_limit"
    assert run_analysis.classify(result(exit_code=137, duration_ms=300)).category == "exit_code"   # killed, but not by the memory limit


def test_container_path_is_hidden_from_the_learner():
    assert "/tmp/main.py" not in run_analysis.clean_stderr(SAMPLES["zerodiv"]["stderr"])
    assert 'File "main.py", line 4' in run_analysis.clean_stderr(SAMPLES["zerodiv"]["stderr"])


# ------------------------------------------------------------------ the sandbox command itself
def test_docker_command_locks_the_container_down():
    cmd = sandbox.build_run_command("reponza-run-x")
    pairs = list(zip(cmd, cmd[1:]))
    for flag in [("--network", "none"), ("--memory", "256m"), ("--memory-swap", "256m"), ("--pids-limit", "64"), ("--user", "65534:65534"),
                 ("--cap-drop", "ALL"), ("--security-opt", "no-new-privileges"), ("--pull", "never"), ("-e", "REPONZA_STDIN")]:
        assert flag in pairs, flag
    assert "--read-only" in cmd
    assert not {"--privileged", "-v", "--volume", "--mount", "-p", "--publish", "--net=host"} & set(cmd)
    assert config.SANDBOX_IMAGE in cmd
    assert any(a.startswith("/tmp:rw,noexec,nosuid") for a in cmd)


def test_limits_come_from_the_settings(monkeypatch):
    monkeypatch.setattr(config, "SANDBOX_MEMORY_MB", 128)
    monkeypatch.setattr(config, "SANDBOX_TIME_LIMIT_SEC", 3)
    cmd = sandbox.build_run_command("n")
    assert ("--memory", "128m") in list(zip(cmd, cmd[1:]))
    assert "timeout -k 2 3 python -I -u /tmp/main.py" in cmd[-1]


def test_user_code_and_input_never_appear_in_the_command_line():
    assert "print(" not in " ".join(sandbox.build_run_command("n"))


def test_output_is_capped_but_counted():
    reader = sandbox._Capped(io.BufferedReader(io.BytesIO(b"a" * 10_000)), 100)
    reader.thread.join(2)
    assert len(reader.text()) == 100 and reader.total == 10_000 and reader.truncated


def test_small_output_is_not_truncated():
    reader = sandbox._Capped(io.BufferedReader(io.BytesIO(b"hello")), 100)
    reader.thread.join(2)
    assert reader.text() == "hello" and not reader.truncated


def test_docker_problems_get_plain_messages():
    assert "not running" in sandbox.docker_problem("error during connect: open //./pipe/docker_engine", 125)
    assert "docker pull" in sandbox.docker_problem("docker: Error response from daemon: No such image: python:3.12-slim.", 125)
    assert "could not start" in sandbox.docker_problem("docker: invalid reference", 125)
    assert sandbox.docker_problem("Traceback ... ZeroDivisionError", 1) is None        # the learner's own failure is not Docker's


def test_newer_docker_desktop_wording_is_also_recognised():
    # Docker 28+ on Windows exits with code 1 (not 125) and uses this wording when Docker Desktop is switched off.
    msg = ("failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct "
           "and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.")
    assert "not running" in sandbox.docker_problem(msg, 1)


# ------------------------------------------------------------------ rate limit
def test_rate_limiter_allows_a_burst_then_waits():
    rl = practice.RateLimiter(3)
    assert [rl.allow("a", now=t) for t in (0, 1, 2, 3)] == [True, True, True, False]
    assert rl.allow("b", now=3)                 # other clients are not affected
    assert rl.allow("a", now=61)                # the window moved on


# ------------------------------------------------------------------ the whole flow (service level)
def test_success_does_not_call_the_model(fresh):
    out = practice.run_practice("print('hi')")
    assert out["status"] == "ok" and out["category"] == "none" and out["stdout"] == "hi\n"
    assert out["error"] is None and out["explanation"] is None and fresh.prompts == []
    assert out["limits"] == {"time_seconds": 10, "memory_mb": 256, "max_output_kb": 64}


def test_failure_is_explained(monkeypatch, fresh):
    use_runner(monkeypatch, FakeRunner(result("zerodiv")))
    out = practice.run_practice("def f(a, b):\n    return a / b\n\nprint(f(1, 0))\n")
    assert out["status"] == "error" and out["category"] == "runtime_error"
    assert out["error"] == {"type": "ZeroDivisionError", "message": "division by zero", "line": 2}
    assert out["explanation"]["hint"] == "Check b before dividing."
    assert out["explanation"]["fixed_code"] == ""                       # hints only unless a solution is asked for
    prompt = fresh.prompts[0]
    assert "  2 |     return a / b" in prompt and "runtime_error" in prompt and "Solution allowed: no" in prompt
    assert 'File "main.py"' in prompt and "/tmp/main.py" not in prompt


def test_solution_only_when_asked(monkeypatch, fresh):
    use_runner(monkeypatch, FakeRunner(result("zerodiv")))
    out = practice.run_practice("x", give_solution=True, answer_language="Roman Urdu")
    assert out["explanation"]["fixed_code"] == "print(1)"
    assert "Solution allowed: yes" in fresh.prompts[0] and "Language to answer in: Roman Urdu" in fresh.prompts[0]


def test_explanation_can_be_switched_off(monkeypatch, fresh):
    use_runner(monkeypatch, FakeRunner(result("zerodiv")))
    out = practice.run_practice("x", explain_errors=False)
    assert out["status"] == "error" and out["explanation"] is None and out["explanation_error"] is None and fresh.prompts == []


def test_a_model_failure_does_not_lose_the_run(monkeypatch):
    use_runner(monkeypatch, FakeRunner(result("zerodiv")))
    monkeypatch.setattr(llm, "_client", FakeLLM(fail=llm.LLMError("Gemini rate limit / free quota reached.", 429)))
    out = practice.run_practice("x")
    assert out["category"] == "runtime_error" and "ZeroDivisionError" in out["stderr"]
    assert out["explanation"] is None and "quota" in out["explanation_error"]


def test_missing_api_key_is_also_just_a_note(monkeypatch):
    use_runner(monkeypatch, FakeRunner(result("name")))
    monkeypatch.setattr(llm, "_client", None)
    monkeypatch.setattr(config, "GEMINI_API_KEY", "")
    assert "GEMINI_API_KEY" in practice.run_practice("x")["explanation_error"]


def test_timeouts_and_memory_are_explained_too(monkeypatch, fresh):
    use_runner(monkeypatch, FakeRunner(result("timeout")))
    out = practice.run_practice("while True: pass")
    assert out["category"] == "timeout" and out["stdout"] == "start\n" and out["explanation"]      # output before the stop is kept


def test_learner_input_reaches_the_runner(monkeypatch):
    runner = use_runner(monkeypatch, FakeRunner(result("stdin")))
    practice.run_practice("x = input()", stdin="Alina\n")
    assert runner.calls == [("x = input()", "Alina\n")]


@pytest.mark.parametrize("kwargs, message", [
    ({"code": ""}, "Write some code"),
    ({"code": "   \n"}, "Write some code"),
    ({"code": "x" * (config.SANDBOX_MAX_CODE_KB * 1024 + 1)}, "too long"),
    ({"code": "print(1)", "stdin": "x" * (config.SANDBOX_MAX_STDIN_KB * 1024 + 1)}, "input is too long"),
    ({"code": "print(1)", "language": "java"}, "Only Python"),
    ({"code": "print(1)", "answer_language": "Klingon"}, "answer_language"),
])
def test_bad_requests_are_refused_before_anything_runs(monkeypatch, kwargs, message):
    runner = use_runner(monkeypatch, FakeRunner())
    with pytest.raises(practice.InvalidRequest, match=message):
        practice.run_practice(**kwargs)
    assert runner.calls == []


def test_per_client_rate_limit(monkeypatch):
    monkeypatch.setattr(practice, "_limiter", practice.RateLimiter(2))
    practice.run_practice("print(1)", client="1.1.1.1")
    practice.run_practice("print(1)", client="1.1.1.1")
    with pytest.raises(practice.TooManyRequests, match="times a minute"):
        practice.run_practice("print(1)", client="1.1.1.1")
    practice.run_practice("print(1)", client="2.2.2.2")


def test_busy_sandbox_is_refused_and_slots_are_returned(monkeypatch):
    import threading
    monkeypatch.setattr(practice, "_slots", threading.BoundedSemaphore(1))
    assert practice._slots.acquire(blocking=False)                     # somebody else is running
    with pytest.raises(practice.TooManyRequests, match="busy"):
        practice.run_practice("print(1)")
    practice._slots.release()
    practice.run_practice("print(1)")                                  # works again
    use_runner(monkeypatch, FakeRunner(error=SandboxUnavailable("no docker")))
    with pytest.raises(SandboxUnavailable):
        practice.run_practice("print(1)")
    assert practice._slots.acquire(blocking=False)                     # a failed run still gave its slot back


# ------------------------------------------------------------------ HTTP interface
def test_run_endpoint(monkeypatch):
    use_runner(monkeypatch, FakeRunner(result("zerodiv")))
    r = client.post("/api/practice/run", json={"code": "print(1/0)"})
    assert r.status_code == 200
    body = r.json()
    assert body["category"] == "runtime_error" and body["error"]["line"] == 2 and body["explanation"]["what_happened"]
    assert set(body) >= {"status", "category", "exit_code", "stdout", "stderr", "duration_ms", "truncated", "error", "explanation", "explanation_error", "limits"}


def test_run_endpoint_errors(monkeypatch):
    assert client.post("/api/practice/run", json={"code": ""}).status_code == 400
    assert client.post("/api/practice/run", json={"code": "print(1)", "language": "c"}).status_code == 400
    assert client.post("/api/practice/run", json={}).status_code == 422                       # code is required
    use_runner(monkeypatch, FakeRunner(error=SandboxUnavailable("Docker is installed but not running.")))
    r = client.post("/api/practice/run", json={"code": "print(1)"})
    assert r.status_code == 503 and "not running" in r.json()["detail"]
    monkeypatch.setattr(practice, "_limiter", practice.RateLimiter(0))
    assert client.post("/api/practice/run", json={"code": "print(1)"}).status_code == 429


def test_status_endpoint(monkeypatch):
    monkeypatch.setattr(sandbox, "docker_status", lambda: {"docker_available": True, "image_ready": False, "image": "python:3.12-slim", "message": "Run docker pull"})
    r = client.get("/api/practice/status")
    assert r.status_code == 200 and r.json()["docker_available"] is True and r.json()["image_ready"] is False
