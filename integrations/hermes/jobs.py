#!/usr/bin/env python3
"""Says what is being done in a long job, for the card in the conversation where he asked for it.

The assistant and its helpers run it. It only writes a file for each job, which the plugin sends to
Lifeboard, so it needs no key and no network. The plugin uses the same functions. Only the standard
library, and any Python since 3.9, because it runs with the one of macOS too.
See docs/decisions/0039-work-in-progress.md

  jobs.py start horta --channel geral --title "Horta nova" --helper "Canteiros: Medir=20, Cavar=30" --after "Dobby: Juntar=15"
  jobs.py now horta "Canteiros" "Medindo o terreno"
  jobs.py step horta "Canteiros"
"""

import argparse
import contextlib
import fcntl
import json
import os
import re
import sys
import tempfile
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

KEY = re.compile(r"[a-z0-9-]{1,100}")
# The same limits as Lifeboard, so it never refuses what was written here.
LONGEST_TITLE = 100
LONGEST_NAME = 60
LONGEST_NOW = 200
LONGEST_NOTE = 500
MOST_HELPERS = 12
MOST_STEPS = 12
MOST_SHOTS = 6
MOST_MINUTES = 7 * 24 * 60
LARGEST_SHOT = 20 * 1024 * 1024
# How the pictures that Lifeboard opens begin.
PICTURES = re.compile(rb"\x89PNG|\xff\xd8\xff|GIF8|RIFF....WEBP|....ftyp(?:hei|mif|avi)", re.S)
# How long a job stays after its end, as in Lifeboard.
KEPT = timedelta(days=30)
# Seconds to wait for another one that is writing, which takes a moment.
PATIENCE = 5


class Wrong(Exception):
    """What can't be done, and how to fix it, in one line."""


def folder_in(home=None):
    return Path(home or os.environ.get("HERMES_HOME") or Path.home() / ".hermes").expanduser() / "state/lifeboard/jobs"


def moment():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@contextlib.contextmanager
def locked(folder):
    """One at a time, in any process. The system lets go of it when a process ends in the middle."""
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    with open(folder / ".lock", "a") as file:
        limit = time.monotonic() + PATIENCE
        while True:
            try:
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() > limit:
                    raise Wrong("Another command is writing the jobs. Try again.") from None
                time.sleep(0.02)
        yield


def files_in(folder):
    return {file.stem: file for file in folder.glob("*.json") if KEY.fullmatch(file.stem)}


def is_job(job):
    """Whether it looks like what this writes. Anybody can change a file."""
    return isinstance(job, dict) and isinstance(job.get("helpers"), list) and all(
        isinstance(helper, dict) and new_helper("").keys() <= helper.keys() for helper in job["helpers"])


def read(folder, key):
    try:
        job = json.loads((folder / f"{key}.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        open_ones = ", ".join(sorted(files_in(folder))) or "none"
        raise Wrong(f"There is no job '{key}'. The ones here: {open_ones}. Use start to make it.") from None
    except ValueError:
        job = None
    if not is_job(job):
        raise Wrong(f"The file of the job '{key}' can't be read. Use start to make it again.")
    return job


def is_going_on(folder, key):
    with contextlib.suppress(Wrong):
        return not read(folder, key).get("ended_at")
    return False


def write(folder, key, job):
    """Whole or not at all, because the plugin can read it at any moment."""
    descriptor, draft = tempfile.mkstemp(prefix=f".{key}.", dir=folder)
    try:
        with open(descriptor, "w", encoding="utf-8") as file:
            json.dump(job, file, ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
        os.replace(draft, folder / f"{key}.json")
    except BaseException:
        os.unlink(draft)
        raise


@contextlib.contextmanager
def changing(folder, key):
    """A job that is going on, saved at the end."""
    with locked(folder):
        job = read(folder, key)
        if job.get("ended_at"):
            raise Wrong(f"The job '{key}' has already ended. Use start to begin another one.")
        yield job
        write(folder, key, job)


def new_job(channel, title, helpers):
    return {"channel": channel, "title": title, "started_at": moment(), "ended_at": None, "note": None, "problem": False, "helpers": helpers}


def new_helper(name, steps=(), after=False, started_at=None):
    return {"name": name, "state": "waiting" if after else "working", "now": None, "now_at": None, "after": after,
            "started_at": None if after else started_at or moment(),
            "steps": [{"name": step, "minutes": minutes, "done_at": None} for step, minutes in steps], "shots": []}


def find(job, name):
    wanted = one_line(name, "name", LONGEST_NAME).casefold()
    for helper in job["helpers"]:
        if helper["name"].casefold() == wanted:
            return helper
    raise Wrong(f"There is no helper '{name}'. The ones in this job: {names(job['helpers'])}.")


def left(helper):
    return [step for step in helper["steps"] if not step["done_at"]]


def work(helper):
    """It starts, or starts again, and then why it had stopped doesn't matter anymore."""
    if helper["state"] != "working":
        helper.update(state="working", now=None, now_at=None, started_at=helper["started_at"] or moment())


def stop(helper, why):
    helper.update(state="stopped", now=why, now_at=moment())


def finish(job, helper):
    for step in left(helper):
        step["done_at"] = moment()
    helper.update(state="done", now=None, now_at=None, started_at=helper["started_at"] or moment())
    # The ones that wait for the others start one after another.
    if all(other["after"] or other["state"] == "done" for other in job["helpers"]):
        following = next((other for other in job["helpers"] if other["state"] != "done"), None)
        if following and following["state"] == "waiting":
            work(following)


def end(job):
    # Who did every step got to the end, even when nobody said it. The card would say that it did not.
    for helper in job["helpers"]:
        if helper["state"] == "working" and helper["steps"] and not left(helper):
            finish(job, helper)
    job["ended_at"] = moment()


def clean_up(folder):
    """Lifeboard has deleted these too, and would get them again."""
    limit = datetime.now(timezone.utc) - KEPT
    for key, file in files_in(folder).items():
        with contextlib.suppress(Wrong, TypeError, ValueError, OSError):
            ended = read(folder, key).get("ended_at")
            if ended and datetime.fromisoformat(ended.replace("Z", "+00:00")) < limit:
                file.unlink()


def names(things):
    return ", ".join(thing["name"] for thing in things)


def one_line(text, what, longest):
    text = " ".join(text.split())
    if not text:
        raise Wrong(f"The {what} is empty. Write it.")
    if len(text) > longest:
        raise Wrong(f"The {what} has {len(text)} characters, and fits {longest}. Make it shorter.")
    return text


def minutes_in(text):
    if not re.fullmatch(r"[0-9]{1,5}", text.strip()) or not 1 <= int(text) <= MOST_MINUTES:
        raise Wrong(f"'{text}' isn't a number of minutes. Use a whole number from 1 to {MOST_MINUTES}.")
    return int(text)


def helper_in(text, after=False):
    """From "Name: Step=minutes, Step". The steps and the minutes can be left out."""
    name, _, listed = text.partition(":")
    steps = []
    for part in filter(str.strip, listed.split(",")):
        step, equals, minutes = part.rpartition("=") if "=" in part else (part, "", "")
        steps.append((one_line(step, "name of a step", LONGEST_NAME), minutes_in(minutes) if equals else None))
    if len(steps) > MOST_STEPS:
        raise Wrong(f"'{name}' has {len(steps)} steps, and fits {MOST_STEPS}. Join some of them.")
    return new_helper(one_line(name, "name of a helper", LONGEST_NAME), steps, after)


def do_start(folder, key, options):
    helpers = [helper_in(text) for text in options.helper] + [helper_in(text, after=True) for text in options.after]
    if len(helpers) > MOST_HELPERS:
        raise Wrong(f"There are {len(helpers)} helpers, and a job fits {MOST_HELPERS}. Join some of them.")
    if len({helper["name"].casefold() for helper in helpers}) < len(helpers):
        raise Wrong(f"Two helpers have the same name: {names(helpers)}. Give each one its own.")
    job = new_job(one_line(options.channel, "channel", 100), one_line(options.title, "title", LONGEST_TITLE), helpers)
    with locked(folder):
        if is_going_on(folder, key):
            raise Wrong(f"The job '{key}' is still going on. End it first, or use another key.")
        clean_up(folder)
        write(folder, key, job)


def do_now(job, options):
    text = one_line(options.text, "text", LONGEST_NOW)
    helper = find(job, options.name)
    work(helper)
    helper.update(now=text, now_at=moment())


def do_step(job, options):
    helper = find(job, options.name)
    steps = left(helper)
    if not steps:
        raise Wrong(f"'{helper['name']}' has no step left. Use done when it ends.")
    if options.minutes:
        if len(steps) < 2:
            raise Wrong(f"'{steps[0]['name']}' is the last step, so there is no next one to estimate. Leave out --minutes.")
        steps[1]["minutes"] = minutes_in(options.minutes)
    work(helper)
    steps[0]["done_at"] = moment()


def do_estimate(job, options):
    helper = find(job, options.name)
    minutes = minutes_in(options.minutes)
    for step in left(helper):
        if step["name"].casefold() == options.step.strip().casefold():
            step["minutes"] = minutes
            return
    raise Wrong(f"'{helper['name']}' has no step '{options.step}' to do. The ones left: {names(left(helper)) or 'none'}.")


def do_shot(job, options):
    helper = find(job, options.name)
    path = Path(options.path).expanduser().absolute()
    if len(helper["shots"]) >= MOST_SHOTS:
        raise Wrong(f"'{helper['name']}' already has {MOST_SHOTS} pictures, which is the most. Leave this one out.")
    try:
        with path.open("rb") as file:
            beginning, size = file.read(16), os.fstat(file.fileno()).st_size
    except OSError:
        raise Wrong(f"The picture {path} can't be opened. Check the path.") from None
    if not PICTURES.match(beginning) or size > LARGEST_SHOT:
        raise Wrong(f"{path.name} isn't a picture of up to {LARGEST_SHOT // 1024 ** 2} MB. Use a PNG or a JPEG.")
    # The plugin takes it from there in a moment. Lifeboard knows it by the key.
    helper["shots"].append({"key": uuid.uuid4().hex, "path": str(path)})


def do_stop(job, options):
    stop(find(job, options.name), one_line(options.text, "reason", LONGEST_NOW))


def do_done(job, options):
    finish(job, find(job, options.name))


def do_note(job, options):
    text = one_line(options.text, "note", LONGEST_NOTE) if options.text.strip() else None
    job.update(note=text, problem=bool(text and options.problem))


def do_end(job, options):
    end(job)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Wrong(f"{message[0].upper()}{message[1:]}. See {Path(__file__).name} --help.")


def parser():
    whole = Parser(prog="jobs.py", description="Says what is being done in a long job, for the card in Lifeboard.")
    verbs = whole.add_subparsers(dest="verb", required=True, metavar="command")

    def verb(name, action, about, *arguments):
        command = verbs.add_parser(name, help=about, description=about)
        command.set_defaults(action=action)
        for argument in ("key", *arguments):
            command.add_argument(argument)
        return command

    start = verb("start", do_start, "a new job, with who works on it")
    start.add_argument("--channel", required=True, help="the key of the conversation where he asked for it")
    start.add_argument("--title", required=True)
    start.add_argument("--helper", action="append", required=True, metavar="'NAME: STEP=MINUTES, STEP=MINUTES'")
    start.add_argument("--after", action="append", default=[], metavar="'NAME: STEP=MINUTES'", help="starts only when all the others end")
    verb("now", do_now, "what a helper is doing, which also starts it again", "name", "text")
    verb("step", do_step, "the current step of a helper is done", "name").add_argument("--minutes", help="a new estimate for the next step")
    verb("estimate", do_estimate, "how long a step takes", "name", "step", "minutes")
    verb("shot", do_shot, "a picture of what a helper made", "name", "path")
    verb("stop", do_stop, "a helper stopped, and why", "name", "text")
    verb("done", do_done, "a helper ended its part", "name")
    verb("note", do_note, "a sentence for the foot of the card, or an empty one to take it away", "text").add_argument("--problem", action="store_true")
    verb("end", do_end, "the job is over")
    verb("show", None, "what is known of the job")
    return whole


def main(arguments=None):
    try:
        options = parser().parse_args(arguments)
        folder, key = folder_in(), options.key
        if not KEY.fullmatch(key):
            raise Wrong(f"'{key}' can't be a key. Use up to 100 small letters without accents, numbers and hyphens.")
        if options.verb == "start":
            do_start(folder, key, options)
        elif options.verb == "show":
            print(json.dumps(read(folder, key), ensure_ascii=False, indent=2))
        else:
            with changing(folder, key) as job:
                options.action(job, options)
    except (Wrong, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
