"""Runs the command of the jobs as the assistant does, with files in a folder of its own.

Only the standard library: python3 integrations/hermes/test_jobs.py. It has to pass with the Python
of macOS and with the one of Hermes.
"""

import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jobs

COMMAND = Path(__file__).with_name("jobs.py")
HOME = Path(tempfile.mkdtemp())
FOLDER = HOME / "state/lifeboard/jobs"


def start_run(*arguments):
    return subprocess.Popen([sys.executable, str(COMMAND), *arguments], env={**os.environ, "HERMES_HOME": str(HOME)},
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, encoding="utf-8")


def run(*arguments):
    process = start_run(*arguments)
    output, errors = process.communicate()
    assert (process.returncode, errors) == (0, ""), (arguments, process.returncode, errors)
    return output


def fails(*arguments):
    """The reason, in one line, and nothing changes."""
    before = {file: file.read_bytes() for file in FOLDER.glob("*.json")}
    process = start_run(*arguments)
    output, errors = process.communicate()
    assert process.returncode == 1 and output == "" and errors.count("\n") == 1, (arguments, process.returncode, output, errors)
    assert before == {file: file.read_bytes() for file in FOLDER.glob("*.json")}, arguments
    return errors


def saved(key="horta"):
    return json.loads((FOLDER / f"{key}.json").read_text(encoding="utf-8"))


def helper(name="Canteiros", key="horta"):
    return next(helper for helper in saved(key)["helpers"] if helper["name"] == name)


def start(key="horta", *more):
    run("start", key, "--channel", "geral", "--title", "Horta nova, etapa 1", "--helper", "Canteiros: Medir=20, Cavar=30, Adubar", *more)


def check_a_job():
    start("horta", "--helper", "Mudas", "--after", "Dobby: Juntar=15", "--after", "Revisão")
    job = saved()
    assert {key: job[key] for key in ("channel", "title", "ended_at", "note", "problem")} == {
        "channel": "geral", "title": "Horta nova, etapa 1", "ended_at": None, "note": None, "problem": False}, job
    assert [(one["name"], one["state"], one["after"], bool(one["started_at"])) for one in job["helpers"]] == [
        ("Canteiros", "working", False, True), ("Mudas", "working", False, True), ("Dobby", "waiting", True, False), ("Revisão", "waiting", True, False)], job
    assert [(step["name"], step["minutes"]) for step in helper()["steps"]] == [("Medir", 20), ("Cavar", 30), ("Adubar", None)]
    assert datetime.strptime(job["started_at"], "%Y-%m-%dT%H:%M:%S.%fZ") and job["started_at"].endswith("Z")
    assert (FOLDER.stat().st_mode & 0o777, (FOLDER / "horta.json").stat().st_mode & 0o777) == (0o700, 0o600)

    run("now", "horta", "canteiros", "  Medindo\n o terreno ")
    assert helper()["now"] == "Medindo o terreno" and helper()["now_at"]
    run("step", "horta", "Canteiros", "--minutes", "45")
    assert [(bool(step["done_at"]), step["minutes"]) for step in helper()["steps"]] == [(True, 20), (False, 45), (False, None)]
    run("estimate", "horta", "Canteiros", "adubar", "5")
    assert helper()["steps"][2]["minutes"] == 5

    # It stops, and any news means that it is working again.
    run("stop", "horta", "Canteiros", "Parado: disco cheio")
    began = helper()["started_at"]
    assert (helper()["state"], helper()["now"]) == ("stopped", "Parado: disco cheio")
    run("now", "horta", "Canteiros", "Cavando")
    assert (helper()["state"], helper()["now"], helper()["started_at"]) == ("working", "Cavando", began)
    run("stop", "horta", "Canteiros", "Parado: disco cheio")
    run("step", "horta", "Canteiros")
    assert (helper()["state"], helper()["now"]) == ("working", None)

    run("note", "horta", "O disco está quase cheio. Estou liberando espaço.", "--problem")
    assert (saved()["note"], saved()["problem"]) == ("O disco está quase cheio. Estou liberando espaço.", True)
    run("note", "horta", "Tudo certo.")
    assert (saved()["note"], saved()["problem"]) == ("Tudo certo.", False)
    run("note", "horta", "", "--problem")
    assert (saved()["note"], saved()["problem"]) == (None, False)

    picture = HOME / "tela.png"
    picture.write_bytes(b"\x89PNG made up")
    run("shot", "horta", "Canteiros", str(picture))
    shot, = helper()["shots"]
    assert shot["path"] == str(picture) and len(shot["key"]) == 32

    # The ones that wait start one after another, when all the others end.
    run("done", "horta", "Canteiros")
    assert helper()["state"] == "done" and all(step["done_at"] for step in helper()["steps"])
    assert helper("Dobby")["state"] == "waiting"
    run("done", "horta", "Mudas")
    assert (helper("Dobby")["state"], helper("Revisão")["state"]) == ("working", "waiting") and helper("Dobby")["started_at"]
    run("done", "horta", "Dobby")
    assert helper("Revisão")["state"] == "working"
    run("end", "horta")
    assert saved()["ended_at"]
    assert json.loads(run("show", "horta")) == saved()


def check_mistakes():
    assert "already ended" in fails("now", "horta", "Canteiros", "Oi")
    assert "The ones here: horta" in fails("now", "hrta", "Canteiros", "Oi")
    # The same key can be used again after that, and not before.
    start()
    assert helper()["state"] == "working" and not saved()["ended_at"]
    again = ("start", "horta", "--channel", "geral", "--title", "Outra")
    assert "still going on" in fails(*again, "--helper", "Dobby")
    assert "The ones in this job: Canteiros" in fails("now", "horta", "Mudas", "Oi")
    assert "The ones left: Medir, Cavar, Adubar" in fails("estimate", "horta", "Canteiros", "Regar", "5")
    for minutes in ("0", "meia hora", "-5", "1.5", "99999"):
        assert "minutes" in fails("estimate", "horta", "Canteiros", "Medir", minutes), minutes
    assert "Use a PNG" in fails("shot", "horta", "Canteiros", str(COMMAND))
    assert "Check the path" in fails("shot", "horta", "Canteiros", "/nada/aqui.png")
    assert "Make it shorter" in fails("now", "horta", "Canteiros", "a" * 201)
    assert "empty" in fails("now", "horta", "Canteiros", " ")
    for key in ("Horta", "../horta", "hortá", "a b"):
        assert "can't be a key" in fails("end", key), key
    assert "invalid choice" in fails("pause", "horta") and "required" in fails("now", "horta", "Canteiros") and "required" in fails("start", "nova", "--title", "a")
    new = ("start", "nova", "--channel", "geral", "--title", "a")
    assert "same name" in fails(*new, "--helper", "Dobby", "--after", "dobby")
    assert "Join some" in fails(*new, *["--helper", "a"] * 13)
    assert "Join some" in fails(*new, "--helper", "a:" + ",".join("b" * 13))
    for _ in range(3):
        run("step", "horta", "Canteiros")
    assert "no step left" in fails("step", "horta", "Canteiros")
    for _ in range(6):
        run("shot", "horta", "Canteiros", str(HOME / "tela.png"))
    assert "6 pictures" in fails("shot", "horta", "Canteiros", str(HOME / "tela.png"))
    start("ultimo")
    run("step", "ultimo", "Canteiros")
    run("step", "ultimo", "Canteiros")
    assert "last step" in fails("step", "ultimo", "Canteiros", "--minutes", "5")

    # A file that something else has changed.
    for broken in ('{"title": "Hor', "[]", '{"helpers": 3}', '{"helpers": [{"name": "a"}]}'):
        (FOLDER / "ultimo.json").write_text(broken)
        assert "start" in fails("now", "ultimo", "Canteiros", "Oi"), broken
    start("ultimo")


def check_many_at_once():
    """Nothing that a helper says is lost because of what another one says at the same time."""
    everyone = [f"Agente {number}" for number in range(12)]
    run("start", "juntos", "--channel", "geral", "--title", "Juntos", *(part for name in everyone for part in ("--helper", f"{name}: a, b, c, d")))
    processes = [start_run("step", "juntos", name) for _ in range(4) for name in everyone]
    # Never half of a file, whoever looks at it meanwhile.
    while any(process.poll() is None for process in processes):
        assert len(saved("juntos")["helpers"]) == 12
    assert [process.communicate()[1] for process in processes if process.returncode] == []
    assert all(step["done_at"] for one in saved("juntos")["helpers"] for step in one["steps"]), saved("juntos")
    assert not [file for file in FOLDER.iterdir() if file.suffix != ".json" and file.name != ".lock"], "Something was left behind"


def check_waiting():
    jobs.PATIENCE = 0.1
    with jobs.locked(FOLDER):
        try:
            with jobs.locked(FOLDER):
                raise AssertionError("Two at once")
        except jobs.Wrong as reason:
            assert "Try again" in str(reason)


def check_end():
    """Who did every step is done when the job ends, and who still had one is not."""
    run("start", "poda", "--channel", "geral", "--title", "Poda", "--helper", "Galhos: Cortar=5", "--helper", "Folhas: Juntar=5, Levar=5", "--helper", "Dobby")
    run("step", "poda", "Galhos")
    run("step", "poda", "Folhas")
    run("end", "poda")
    assert [part["state"] for part in saved("poda")["helpers"]] == ["done", "working", "working"] and saved("poda")["ended_at"]


def check_cleaning():
    """What ended long ago goes away when another one starts, and nothing else."""
    for key, days in (("velho", 31), ("recente", 29)):
        start(key)
        run("end", key)
        old = {**saved(key), "ended_at": (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="milliseconds").replace("+00:00", "Z")}
        (FOLDER / f"{key}.json").write_text(json.dumps(old))
    (FOLDER / "quebrado.json").write_text("{")
    start("novo")
    assert not (FOLDER / "velho.json").exists() and {"recente", "quebrado", "novo", "horta"} <= set(jobs.files_in(FOLDER))


for check in (check_a_job, check_mistakes, check_many_at_once, check_waiting, check_end, check_cleaning):
    check()
print("jobs ok")
