"""Lifeboard as a messaging platform of Hermes.

Hermes asks Lifeboard for news on the local interface and writes the answers
there, and also the list of its commands. Lifeboard never calls Hermes and works
without it. See docs/decisions/0023-conversations-in-lifeboard.md,
0025-command-autocomplete.md, 0026-files-in-conversations.md,
0027-suggestions-with-buttons.md, 0028-voice-messages.md,
0029-temporary-conversations.md and 0039-work-in-progress.md

config.yaml, platforms.lifeboard.extra: ``url`` (http://127.0.0.1:3400), ``host``
(the address in LIFEBOARD_HOSTS), ``channel_prompts`` (by channel key) and
``action_command``, the path of the program that does what he taps in a suggestion.
It gets the name of the action as its only argument, and can take up to 10 minutes.
Exit code 0 is done and any other is failed. He sees the last line of what it wrote
to stdout or, when it failed, to stderr. It has to refuse what was already done.

Temporary conversations are answered by another profile, called ``temporary``. They
come from a user with that name, for gateway.profile_routes to send there, who has to
be in LIFEBOARD_CHAT_ALLOWED_USERS too. Until all of it is set, nothing answers them.

Long jobs are files that ``jobs.py``, beside this one, writes in ``state/lifeboard/jobs`` of the home
of Hermes. This looks at them every 2 seconds and sends each one that changed, whole, and its pictures
once. It writes there too, with the same functions, what Hermes says of the helpers of the assistant:
one whose goal has the line ``Job: <key> / <name>`` starts and ends that part of a job, and two or more
without it, in the same conversation at the same time, become a job by themselves. What a helper was
asked, its tools and its session never leave Hermes.
"""

import array
import asyncio
import collections
import dataclasses
import json
import logging
import math
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import uuid
from contextlib import contextmanager, suppress
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

import httpx

from gateway.platform_adapter import AdapterFactory, ApprovalCard, Attachment, ChatInfo, ClarifyCard, Inbound, Media, Receipt, platform_settings
from gateway.platforms._shared import extra_or_secret, get_scoped_secret, seed_extra_from_env
from hermes_constants import get_hermes_home

from . import jobs

logger = logging.getLogger(__name__)

NAME = "lifeboard"
# Lifeboard checks who he is before it takes a message.
OWNER = "owner"
# The kind of the conversations without powers, who writes in them for Hermes, and the profile that answers.
TEMPORARY = "temporary"
# Only for when Lifeboard didn't say the kind, as in a stop.
TEMPORARY_KEY = re.compile(r"temporary-[0-9a-f]{12}")
WAIT = 20
# Tells Lifeboard that this answers the temporary conversations without powers. It keeps them from an older one.
ABLE = {"temporary": 1}
LONGEST = 90_000
# What Hermes puts at the end of a text that is still growing.
CURSOR = " \u2589"
OTHER = "other"
# How Hermes marks the choice it prefers. Here it is the main button.
RECOMMENDED = " (Recommended)"
# Seconds between looks at the list of commands, because he creates skills often.
LOOK_AGAIN = 180
# Hermes offers these to every platform, but one does nothing and the other is only for Telegram.
NOT_HERE = ("start", "topic")
# What Lifeboard accepts. Hermes can't be asked for a name with a space or a "/" either.
COMMAND_NAME = re.compile(r"[^\s/@]{1,100}")
LONGEST_DESCRIPTION = 500
# The same limit as Lifeboard, checked before sending so much for nothing.
LARGEST = 100 * 1024 * 1024
PIECE = 1024 * 1024
INBOX = "/api/v1/assistant/inbox"
MESSAGES = "/api/v1/assistant/messages"
ATTACHMENTS = "/api/v1/assistant/attachments"
JOBS = "/api/v1/assistant/jobs"
# What Hermes calls a message by what is in it.
KINDS = {"image": "photo", "video": "video", "audio": "audio", "voice": "voice"}
# Hermes takes these photos too, but would name them .jpg.
PHONE_PHOTOS = {"image/heic": ".heic", "image/heif": ".heif", "image/avif": ".avif"}
# Why Lifeboard didn't take a file, for him to read.
REASONS = {413: "passa do limite de 100 MB", 507: "falta espaço no disco do Lifeboard"}
# Suggestions have keys that start like this, and options whose value is what has to run.
ACTION = "action:"
ACTION_NAME = re.compile(r"[0-9a-zA-Z_-]{1,64}")
# Seconds for an action, and then for it to end by itself. Hermes waits 5 for a plugin to disconnect.
LONGEST_ACTION = 600
GRACE = 2
# The same limit as Lifeboard, and how much of the end of an output is looked at.
LONGEST_RESULT = 500
OUTPUT = 64 * 1024
# Seconds between looks at the inbox while something in it has to wait. Lifeboard takes silence for absence.
PAUSE = 2
# Seconds for a message to become a turn. Some never do, such as one that joins the turn before it.
STARTING = 10
# Seconds until a conversation that couldn't be forgotten is tried again, at first and at most.
FORGET_AGAIN = 5
LONGEST_FORGET_AGAIN = 600
# What he covers with it can't be in a name. The same sign as in Lifeboard.
COVERED = re.compile(r"\|\|.+?\|\|")
# With fewer words than this, such as "oi", there is no subject yet. And how much of an answer is read for one.
WORDS = 3
GREETINGS = ("friendly greeting", "saudação")
ANSWER_READ = 600
# The tools that look for something: on the web, in files or in what it remembers. Some have two names.
SEARCHES = {
    "web_search", "web_extract", "x_search", "read_file", "search_files", "session_search", "chat_history_lookup", "skill_view", "skills_list",
    "hindsight_recall", "hindsight_reflect", "hindsight_search_pages", "hindsight_read_page", "hindsight_list_pages"
}
# And the ones of other services, by their verb.
SEARCHES_THERE = re.compile(r"mcp__.+__(?:find|fetch|get|list|read|search)(?:_.+)?")
# Seconds between two news of what it is doing, because each one goes to all the devices.
EVERY = 1
# The ones connected now, for the hooks, which Hermes calls without saying which.
TRANSPORTS = set()
# Seconds between looks at the files of the jobs.
LOOK_AT_JOBS = 2
# The line in the goal of a helper that says which part of which job it does.
JOB_LINE = re.compile(r"^[ \t]*Job:[ \t]*([a-z0-9-]+)[ \t]*/[ \t]*(\S.*?)[ \t]*$", re.MULTILINE)
# This process. In the file of a job, it says which helpers are gone after a restart.
RUN = uuid.uuid4().hex
IN_PARALLEL = "Trabalho em paralelo"
UNFINISHED = "Parou antes de terminar"
RESTARTED = "Parou porque o Dobby reiniciou"
# Transcripts that Hermes may still repeat in the conversation.
ECHOES = 20
# Seconds to make the audio of an answer, and to measure it.
LONGEST_SPEECH = 300
MEASURING = 60
# The longest voice that Lifeboard takes, in seconds.
LONGEST_VOICE = 600
# How many parts the wave of a voice has, and samples in each second to measure them.
PARTS = 64
# Of the audio of an answer, in each second. A minute has about 1 MB.
BITS = "128k"
RATE = 8000
ANSI = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])")
# What he reads when the program itself didn't say it.
DONE = "Feito."
NO_REASON = "Não deu certo, e não sei dizer por quê. Confira antes de tentar de novo."
TOO_LONG = "Demorou demais e foi interrompido no meio. Confira antes de tentar de novo."
NOT_SET = "O Dobby ainda não está configurado para fazer isso. Nada foi feito."
NOT_FOUND = "O Dobby não conseguiu abrir o programa que faz isso. Nada foi feito."
BAD_NAME = "Este botão veio com um erro. Nada foi feito."
NOT_READY = "As conversas temporárias ainda não estão configuradas no Hermes, então eu não respondi."
# What to do with a message that he captured from any screen.
CAPTURED = (
    "He captured this message from another screen of Lifeboard to become {what}, and isn't waiting for a conversation. "
    "What it says is the content of {what}, not something to do now, even if it sounds like a request. {how} "
    "Do it now, without asking for confirmation. Ask only when something needed is missing, and then create nothing. "
    "Start your answer with the line {done}, then a blank line, and then one line with what was created, where, and "
    "when. If it couldn't be created, say that instead."
)
INTENTS = {
    "task": CAPTURED.format(what="one task", done="**Tarefa criada**", how=(
        "Write it where he keeps his tasks, with the skill that he already uses for tasks, and choose the project and the "
        "date by what he said.")),
    "event": CAPTURED.format(what="one event", done="**Evento criado**", how="Create it in his Google calendar, at the time that he said.")
}
HINT = (
    "You are talking to the owner inside Lifeboard, his personal dashboard, usually on a phone. "
    "Lifeboard shows bold, italics, links, lists, quotes and code blocks, but not tables or headings. "
    "Text between two || is covered until he taps it, as in ||the answer||, and has to be in one line. "
    "You can send files natively: write MEDIA:/absolute/path/to/file in your response, on a line of its own. "
    "Photos, videos and audio open there, other files are downloaded, and each can have up to 100 MB. "
    "The files he sends you are the originals, with all their metadata, but Hermes only keeps them for a while. "
    "When he talks to you by voice, Lifeboard reads your answer to him by itself, so don't make audio of it."
)


@dataclasses.dataclass(eq=False)
class Action:
    """A suggestion that he tapped."""
    key: str
    name: str
    failed: bool = False


@dataclasses.dataclass(eq=False)
class Speech:
    """An answer that he is going to hear. The key is the message."""
    key: int
    text: str
    failed: bool = False


@dataclasses.dataclass(eq=False)
class Sent:
    """A message that Hermes has and didn't start to answer yet."""
    channel: str
    until: float
    started: asyncio.Event = dataclasses.field(default_factory=asyncio.Event)


class NotForgotten(Exception):
    """A conversation that can't be deleted from Hermes now. Says why, for the log."""


class Refused(Exception):
    """A file that Lifeboard won't take, now or later. Says why, for him."""


def available_commands():
    """What can be typed here, in the way Hermes looks for it: its own commands, the ones of plugins,
    bundles of skills, and skills. The first with a name keeps it.

    The only place that uses private parts of Hermes, which an update can change. It reads files."""
    from hermes_cli.commands import _iter_plugin_command_entries, is_command_on_input, normalize_command_name
    from hermes_cli.commands_platforms import _gateway_available_commands, _gateway_bundles, _iter_gateway_skills
    commands, taken = [], set(NOT_HERE)

    def offer(name, kind, description, hint="", aliases=()):
        if normalize_command_name(name) in taken or not COMMAND_NAME.fullmatch(name):
            return
        taken.update(map(normalize_command_name, (name, *aliases)))
        commands.append({"name": name, "kind": kind, "description": one_line(description), "hint": one_line(hint), "aliases": sorted(aliases)})

    for command in _gateway_available_commands():
        offer(command.name, "command", command.describe(), command.args_hint, command.aliases)
    for name, description, hint in _iter_plugin_command_entries():
        offer(name, "command", description, hint)
    for key, skill, *_ in [*_gateway_bundles(), *_iter_gateway_skills(NAME)]:
        name = key.lstrip("/")
        # Hermes would answer these itself.
        if not is_command_on_input(name):
            offer(name, "skill", skill.get("description"))
    return commands


def here():
    """The channel of the turn that is using a tool, or None when it isn't one of these, or is of a helper that
    works in the background."""
    from agent.delegation_context import is_delegated_child_context
    from gateway.session_context import get_session_env
    if get_session_env("HERMES_SESSION_PLATFORM") != NAME or is_delegated_child_context():
        return None
    return get_session_env("HERMES_SESSION_CHAT_ID") or None


def tool_started(tool_name="", **_):
    if channel := here():
        for transport in tuple(TRANSPORTS):
            transport.loop.call_soon_threadsafe(transport.tool_started, channel, tool_name)


def tool_finished(tool_name="", status="", result=None, **_):
    # Hermes takes every number that isn't zero for a failure, but it also says when it isn't one.
    failed = status == "error" and "not an error)" not in str(result)
    if (status == "ok" or failed) and (channel := here()):
        for transport in tuple(TRANSPORTS):
            transport.loop.call_soon_threadsafe(transport.tool_finished, channel, tool_name, failed)


@dataclasses.dataclass(eq=False)
class Helper:
    """One that Hermes is running, and its part of a job. Without a job, it may still be the only one there."""
    folder: Path
    channel: str | None = None
    key: str | None = None
    name: str | None = None
    started_at: str = dataclasses.field(default_factory=jobs.moment)


class Helpers:
    """The helpers that are running, by their session, because the end of one doesn't say anything else, and can
    come long after the turn. What is known of them goes to the files of the jobs, as if they had used the command."""

    def __init__(self):
        self.lock = threading.Lock()
        self.running = {}

    def started(self, session, goal, channel, folder):
        with self.lock:
            if line := JOB_LINE.search(goal):
                key, name = line.groups()
                with jobs.changing(folder, key) as job:
                    self._begin(part := jobs.find(job, name))
                self.running[session] = Helper(folder, key=key, name=part["name"])
            elif channel:
                self.running[session] = Helper(folder, channel)
                self._show_together(channel, folder)

    def _show_together(self, channel, folder):
        """One alone is already what the conversation says that the assistant is doing."""
        together = [helper for helper in self.running.values() if helper.channel == channel]
        if key := next((helper.key for helper in together if helper.key), None):
            with jobs.changing(folder, key) as job:
                self._join(job, key, together)
        elif len(together) > 1:
            key = f"paralelo-{uuid.uuid4().hex[:8]}"
            job = {**jobs.new_job(channel, IN_PARALLEL, []), "started_at": together[0].started_at, "by_itself": True}
            self._join(job, key, together)
            with jobs.locked(folder):
                jobs.write(folder, key, job)

    def _join(self, job, key, together):
        for helper in together:
            if not helper.key and len(job["helpers"]) < jobs.MOST_HELPERS:
                helper.key, helper.name = key, f"Agente {len(job['helpers']) + 1}"
                job["helpers"].append(part := jobs.new_helper(helper.name, started_at=helper.started_at))
                self._begin(part)

    def _begin(self, part):
        jobs.work(part)
        part["run"] = RUN

    def stopped(self, session, completed):
        with self.lock:
            helper = self.running.pop(session, None)
            if not helper or not helper.key:
                return
            with jobs.changing(helper.folder, helper.key) as job:
                leave(job, jobs.find(job, helper.name), None if completed else UNFINISHED)


def leave(job, part, why):
    """A helper isn't running anymore. What it said of its own end, with the command, is worth more than this."""
    part.pop("run", None)
    if part["state"] in ("working", "waiting"):
        jobs.stop(part, why) if why else jobs.finish(job, part)
    # Nobody else would end it.
    if job.get("by_itself") and all(other["state"] in ("done", "stopped") for other in job["helpers"]):
        jobs.end(job)


HELPERS = Helpers()


def helper_started(child_session_id=None, child_goal="", **_):
    # Without a connection there is nobody to show it to.
    if child_session_id and (transport := next(iter(TRANSPORTS), None)):
        with quietly():
            HELPERS.started(child_session_id, child_goal or "", here(), jobs.folder_in(transport.home))


def helper_stopped(child_session_id=None, child_status=None, **_):
    with quietly():
        HELPERS.stopped(child_session_id, child_status == "completed")


@contextmanager
def quietly():
    """The work of the helpers never depends on this."""
    try:
        yield
    except Exception as error:
        logger.warning("[lifeboard] What a helper does isn't in its job (%s)", type(error).__name__)


def after_a_restart(folder):
    """The helpers of the process before this one are gone, and nothing else would say so."""
    for key in jobs.files_in(folder):
        with suppress(jobs.Wrong), jobs.locked(folder):
            job = jobs.read(folder, key)
            gone = [] if job.get("ended_at") else [part for part in job["helpers"] if part.get("run", RUN) != RUN]
            for part in gone:
                leave(job, part, RESTARTED)
            if gone:
                jobs.write(folder, key, job)
    with jobs.locked(folder):
        jobs.clean_up(folder)


def changed_jobs(folder, known):
    """The files that aren't as they were: key -> (what says so, the job or None)."""
    changed = {}
    for key, file in jobs.files_in(folder).items():
        with suppress(FileNotFoundError):
            found = file.stat()
            stamp = found.st_ino, found.st_mtime_ns, found.st_size
            if known.get(key) != stamp:
                try:
                    changed[key] = stamp, jobs.read(folder, key)
                except (jobs.Wrong, OSError):
                    changed[key] = stamp, None
    return changed


def for_lifeboard(job):
    """Only what the card shows. Where the pictures are, and the marks of this plugin, stay here."""
    def only(thing, *names):
        return {name: thing.get(name) for name in names}
    return {**only(job, "channel", "title", "started_at", "ended_at", "note", "problem"), "helpers": [
        {**only(part, "name", "state", "now", "now_at", "after", "started_at"),
         "steps": [only(step, "name", "minutes", "done_at") for step in part["steps"]],
         "shots": [shot["key"] for shot in part["shots"]]} for part in job["helpers"]]}


def running_gateway():
    """The gateway that this is part of, or None. Never imported: outside of the gateway, that starts another one."""
    module = sys.modules.get("gateway.run")
    return module._gateway_runner_ref() if module else None


def title_of(text):
    """What a conversation is about, in a few words, or None. Hermes names its own sessions with this. It can take
    seconds, and costs a small request."""
    from agent.title_generator import generate_title, is_titleable_user_message
    title = generate_title(text) if is_titleable_user_message(text) else None
    # What it says of a greeting. The subject is still to come.
    return None if (title or "").strip().lower().startswith(GREETINGS) else title


def delete_sessions(store, channel):
    """Deletes from one profile every session of a conversation, whatever its state, as the gateway itself deletes
    them. Returns the ones deleted, and the ones that are still in use. Reads and writes files."""
    from gateway.session_ingress_media import native_inputs_root
    from hermes_constants import get_hermes_home
    from persistence.housekeeping.maintenance import PruneCriteria
    from session_retention import after_sessions_removed
    # Without a chat this would be all of them.
    if not channel:
        raise ValueError("Which conversation?")
    found = store.maintenance.list_prune_candidates(
        source=NAME, criteria=PruneCriteria(chat_id=channel, include_open=True, include_pinned=True))
    if not found:
        return (), ()
    outcome = store.sessions.delete_many([row.session_id for row in found], skip_guarded=True, media_root=str(native_inputs_root()))
    after_sessions_removed(store, store.scope.profile_dir, outcome.removed_ids, reason="delete", sessions_dir=get_hermes_home() / "sessions")
    return outcome.removed_ids, outcome.skipped_guarded


def one_line(text):
    text = " ".join(str(text or "").split())
    return text if len(text) <= LONGEST_DESCRIPTION else text[:LONGEST_DESCRIPTION - 1] + "\u2026"


def paragraphs(*parts):
    return "\n\n".join(filter(None, parts))


def last_line(file):
    """The last line with something in it, without colors and other signs for a terminal."""
    file.seek(max(0, file.seek(0, os.SEEK_END) - OUTPUT))
    for line in reversed(ANSI.sub("", file.read().decode("utf-8", "replace")).splitlines()):
        line = " ".join("".join(sign for sign in line if sign == "\t" or unicodedata.category(sign) != "Cc").split())
        if line:
            return line if len(line) <= LONGEST_RESULT else line[:LONGEST_RESULT - 1] + "\u2026"
    return ""


def make_voice(text, folder):
    """The audio of an answer, made by the service chosen in Hermes, which can charge for it. With it, its
    seconds and its wave. Hermes takes out the Markdown."""
    from tools.tts_tool import text_to_speech_tool
    made = json.loads(text_to_speech_tool(text=text, output_path=str(folder / "original.wav")))
    files = made.get("file_paths") or [made.get("file_path")]
    # Hermes joins the parts of a long text. More than one file is a part without the rest.
    if not made.get("success") or len(files) != 1:
        raise ValueError("Hermes didn't make one file")
    path = compress(files[0], folder / "resposta.m4a")
    seconds = float(measure("ffprobe", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)))
    try:
        wave = wave_of(path)
    except Exception as error:
        # Only a drawing.
        logger.warning("[lifeboard] A voice has no wave (%s)", type(error).__name__)
        wave = None
    return path, min(max(round(seconds), 1), LONGEST_VOICE), wave


def compress(source, path):
    """Hermes would make a small MP3, in which a voice sounds muffled. So it is asked for the sound as it was
    made, and this makes a file that an iPhone plays."""
    measure("ffmpeg", "-i", str(source), "-vn", "-ac", "1", "-c:a", "aac", "-b:a", BITS, "-movflags", "+faststart", str(path))
    return path


def wave_of(path):
    """How loud it is from its beginning to its end, compared to its loudest part: a digit from 0 to f for each."""
    sound = array.array("h", measure("ffmpeg", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(RATE), "-"))
    parts = [sound[len(sound) * part // PARTS:len(sound) * (part + 1) // PARTS] for part in range(PARTS)]
    loudness = [math.sqrt(sum(sample * sample for sample in part) / len(part)) if part else 0 for part in parts]
    loudest = max(loudness) or 1
    return "".join(f"{round(15 * part / loudest):x}" for part in loudness)


def measure(program, *arguments):
    return subprocess.run([program, "-v", "error", *arguments], stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=MEASURING).stdout


async def end(process):
    """Ends a program and everything that it started, even if this is canceled meanwhile."""
    if process.returncode is not None:
        return
    # Without permission, or missing, there is nothing of it left.
    gone = suppress(ProcessLookupError, PermissionError)
    try:
        with gone:
            os.killpg(process.pid, signal.SIGTERM)
        with suppress(TimeoutError):
            await asyncio.wait_for(process.wait(), GRACE)
    finally:
        with gone:
            os.killpg(process.pid, signal.SIGKILL)
    await process.wait()


async def pieces(path):
    with path.open("rb") as file:
        while piece := await asyncio.to_thread(file.read, PIECE):
            yield piece


class LifeboardTransport:
    def __init__(self, config, client=None):
        extra = platform_settings(config).extra
        self.extra = dict(extra)
        self.home = get_hermes_home()
        self.prompts = dict(extra.get("channel_prompts") or {})
        headers = {"Authorization": f"Bearer {extra_or_secret(config.extra, 'token', 'LIFEBOARD_CHAT_TOKEN')}"}
        if extra.get("host"):
            headers["Host"] = str(extra["host"])
        self.client = client or httpx.AsyncClient(
            base_url=str(extra.get("url") or "http://127.0.0.1:3400"), headers=headers, timeout=httpx.Timeout(10, read=WAIT + 15), trust_env=False)
        self.names = {}
        self.listener = None
        self.teller = None
        self.runner = None
        self.speaker = None
        self.forgetter = None
        # Asks Hermes whether someone may write to it.
        self.authorized = None
        # What each channel is, as Lifeboard said.
        self.kinds = {}
        # The list of commands that Lifeboard has, and when to look at it before the time.
        self.told = None
        self.connected = asyncio.Event()
        self.taken = set()
        self.working = set()
        # Channels in the middle of a turn, and the ones where he stopped it and didn't write again.
        self.turns = set()
        self.stopped = set()
        # Number of a message -> what is known of it, until its turn starts.
        self.sent = {}
        # Questions on the screen: key -> (channel, what to do with the answer).
        self.questions = {}
        # What he tapped: key -> action, until Lifeboard knows how it ended. They run in the order of the line.
        self.actions = {}
        self.line = asyncio.Queue()
        # The same for the answers that he is going to hear.
        self.speeches = {}
        self.speech_line = asyncio.Queue()
        # What was already written under his voices: (channel, transcript).
        self.echoes = collections.deque(maxlen=ECHOES)
        # Conversations to delete from Hermes, and the ones that failed: key -> (how many times, when to try again).
        self.forgetting = set()
        self.forget_line = asyncio.Queue()
        self.not_forgotten = {}
        # What he said in the temporary conversations that have no name yet, the ones whose subject is only in the
        # answer, that answer, and the work of naming.
        self.openers = {}
        self.shown_only = set()
        self.answers = {}
        self.naming = {}
        # What it is doing in each turn, the work of telling it, and the tools that failed and didn't work since.
        self.loop = None
        self.doing = {}
        self.showing = {}
        self.failed = {}
        # The files of the jobs that Lifeboard has as they are, and whether to send all of them again.
        self.told_jobs = {}
        self.tell_all_jobs = True
        # Pictures that can't be sent.
        self.lost_shots = set()
        self.reporter = None

    async def connect(self, dispatch, *, report_failure, is_reconnect, report_status=None, authorized=None):
        self.authorized = authorized
        self.loop = asyncio.get_running_loop()
        await self._start_over()
        TRANSPORTS.add(self)
        self.listener = asyncio.create_task(self._listen(dispatch, report_failure, report_status))
        self.teller = asyncio.create_task(self._tell_commands())
        self.runner = asyncio.create_task(self._run_actions())
        self.speaker = asyncio.create_task(self._speak())
        self.forgetter = asyncio.create_task(self._forget_all())
        self.reporter = asyncio.create_task(self._tell_jobs())
        return True

    async def disconnect(self):
        TRANSPORTS.discard(self)
        tasks = [task for task in (self.listener, self.teller, self.runner, self.speaker, self.forgetter, self.reporter, *self.naming.values(), *self.showing.values()) if task]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self.client.aclose()

    async def get_chat_info(self, chat_id):
        return ChatInfo(self.names.get(chat_id, chat_id), "dm")

    async def send(self, message):
        if isinstance(message.payload, Media):
            return await self._send_file(message)
        if message.payload is None and self._is_echo(message.chat_id, message.text):
            return Receipt(True)
        text, body = message.text, {"channel": message.chat_id}
        payload, key = message.payload, None
        if isinstance(payload, ApprovalCard):
            # Its notification only opens the conversation, where he sees what he allows.
            body["permission"] = True
        if isinstance(payload, ApprovalCard) and payload.request_id:
            key = f"approval:{payload.request_id}"
            options = [{"label": label, "value": choice, "style": style or None} for label, choice, style in payload.actions]
        elif isinstance(payload, ClarifyCard) and not payload.multi_select:
            key = f"clarify:{payload.clarify_id}"
            text = self._without_hint(text)
            options = [{"label": choice.removesuffix(RECOMMENDED), "value": str(index), "style": "primary" if choice.endswith(RECOMMENDED) else None}
                       for index, choice in enumerate(payload.choices)]
            options.append({"label": "Outra resposta", "value": OTHER})
        elif isinstance(payload, ClarifyCard):
            text = self._as_text(text, payload)
            # Without buttons, only this tells Lifeboard that he has to be notified now.
            body["waiting"] = True
        elif message.interim and self._is_review(text):
            body["quiet"] = True
        if key:
            body["question"] = {"key": key, "options": options}
            self.questions[key] = (message.chat_id, payload)
        receipt = await self._write("POST", MESSAGES, {**body, **self._growing(text)})
        if message.chat_id in self.shown_only:
            self.answers[message.chat_id] = text
        if key and not receipt.success:
            self.questions.pop(key, None)
        return receipt

    async def _send_file(self, message):
        """One file, with its text, as one message. Lifeboard gets the file first, so until the message
        is written nothing shows, and all of it can be sent again."""
        media, path = message.payload, Path(message.payload.source)
        name = media.filename or path.name
        if media.kind.endswith("_url"):
            from gateway.platforms.base import cache_image_from_url
            try:
                path = Path(await cache_image_from_url(media.source))
            except (httpx.HTTPError, OSError, ValueError):
                # He can still open the address.
                receipt = await self._say(message.chat_id, paragraphs(message.text, media.source))
                return dataclasses.replace(receipt, link_fallback=receipt.success)
            name = PurePosixPath(unquote(urlsplit(media.source).path)).name or "imagem"
        try:
            key = await self._upload(path, name)
        except Refused as reason:
            said = await self._say(message.chat_id, paragraphs(message.text, f"(O arquivo {name} ficou de fora: {reason}.)"))
            return Receipt(False, error=f"Lifeboard didn't take the file: {reason}", permanent=True, delivered_ids=(said.message_id,) if said.success else ())
        except httpx.HTTPError as error:
            return Receipt(False, error=f"The file didn't reach Lifeboard ({type(error).__name__})", never_sent=True)
        return await self._write("POST", MESSAGES, {"channel": message.chat_id, "attachments": [key], **self._growing(message.text)})

    async def _upload(self, path, name, key=None, voice=None, to=ATTACHMENTS):
        try:
            size = path.stat().st_size
        except OSError:
            raise Refused("não pôde ser lido") from None
        if size > LARGEST:
            raise Refused(REASONS[413])
        if not size:
            raise Refused("está vazio")
        # The same key when it is tried again, so Lifeboard doesn't store it twice.
        key = key or str(uuid.uuid4())
        headers = {"Content-Length": str(size), "Content-Type": "application/octet-stream", "X-File-Name": quote(name, safe=""), **(voice or {})}
        for last in (False, True):
            try:
                await self._request("PUT", f"{to}/{key}", content=pieces(path), headers=headers)
                return key
            except httpx.HTTPError as error:
                status = error.response.status_code if isinstance(error, httpx.HTTPStatusError) else None
                if status and (status < 500 or status in REASONS):
                    raise Refused(REASONS.get(status, "não foi aceito")) from None
                if last:
                    raise
            except OSError:
                raise Refused("não pôde ser lido") from None

    async def edit(self, chat_id, message_id, text, *, final):
        content = self._growing(text)
        if chat_id in self.shown_only:
            self.answers[chat_id] = text
        return await self._write("PATCH", f"/api/v1/assistant/messages/{message_id}", {**content, "writing": not final}, message_id)

    async def delete(self, chat_id, message_id):
        return (await self._write("DELETE", f"/api/v1/assistant/messages/{message_id}", None, message_id)).success

    async def typing(self, chat_id, active, *, thread_id):
        # Hermes repeats it every few seconds, and says that it stopped before it sends the last message.
        # Lifeboard chooses what he hears when the work ends, so that is only told at the end.
        if active == (chat_id in self.working) or (not active and chat_id in self.turns):
            return
        # What he stopped isn't read to him.
        stopped = {"stopped": True} if not active and chat_id in self.stopped else {}
        if (await self._write("PATCH", f"/api/v1/assistant/channels/{chat_id}", {"working": active, **stopped}, chat_id)).success:
            (self.working.add if active else self.working.discard)(chat_id)

    async def processing_started(self, chat_id, message_id):
        self.turns.add(chat_id)
        # A stop has no number.
        if message_id:
            self.stopped.discard(chat_id)
        await self.typing(chat_id, True, thread_id=None)
        # Only now, when Lifeboard knows that the channel is working.
        if sent := self.sent.pop(message_id, None):
            sent.started.set()

    async def processing_finished(self, chat_id, message_id, outcome):
        self.turns.discard(chat_id)
        self.doing.pop(chat_id, None)
        self.failed.pop(chat_id, None)
        if showing := self.showing.pop(chat_id, None):
            showing.cancel()
        # The next one in this channel starts from here.
        for sent in self.sent.values():
            if sent.channel == chat_id:
                sent.until = time.monotonic() + STARTING
        if outcome == "cancelled":
            self.stopped.add(chat_id)
        await self.typing(chat_id, False, thread_id=None)
        if chat_id in self.shown_only:
            self.shown_only.discard(chat_id)
            if answer := self.answers.pop(chat_id, None):
                self._name(chat_id, paragraphs(self.openers.get(chat_id), answer.removesuffix(CURSOR)[:ANSWER_READ]))
        # Nobody waits for these answers anymore.
        for key in [key for key, (channel, _) in self.questions.items() if channel == chat_id]:
            await self._close(key)

    def tool_started(self, channel, tool):
        if channel not in self.turns:
            return
        searches = tool in SEARCHES or SEARCHES_THERE.fullmatch(tool)
        # The same tool again, after it failed.
        self._show(channel, "retrying" if tool in self.failed.get(channel, ()) else "searching" if searches else None)

    def tool_finished(self, channel, tool, failed):
        if channel not in self.turns:
            return
        tools = self.failed.setdefault(channel, set())
        if failed:
            tools.add(tool)
        elif tool in tools:
            tools.discard(tool)
            self.tool_started(channel, tool)

    def _show(self, channel, doing):
        """It stays until the next tool, because after a search comes reading what was found."""
        if self.doing.get(channel) == doing:
            return
        self.doing[channel] = doing
        if channel not in self.showing:
            self.showing[channel] = asyncio.create_task(self._tell_doing(channel))

    async def _tell_doing(self, channel):
        """Only the kind of thing, and never the tool or what it was asked. If one is lost, the next one comes."""
        told = ...
        while (doing := self.doing.get(channel)) != told:
            await self._write("PUT", f"/api/v1/assistant/channels/{channel}/doing", {"doing": doing})
            told = doing
            await asyncio.sleep(EVERY)
        self.showing.pop(channel, None)

    async def _start_over(self):
        # Lifeboard takes for interrupted what isn't in this list.
        answer = await self._request("POST", INBOX, json={"running": list(self.actions), "speeches": list(self.speeches)})
        self.names = {channel["key"]: channel["name"] for channel in answer.json()["channels"]}
        self.working.clear()
        # It may be another Lifeboard, or a newer one.
        self.told = None
        self.tell_all_jobs = True
        self.connected.set()

    async def _tell_commands(self):
        """Keeps the list of commands in Lifeboard up to date. Apart from everything else, because the
        conversations work without it."""
        failing = False
        while True:
            self.connected.clear()
            try:
                commands = await asyncio.to_thread(available_commands)
                if commands != self.told:
                    await self._send_commands(commands)
                    self.told = commands
                failing = False
            except Exception as error:
                if not failing:
                    logger.warning("[lifeboard] The list of commands wasn't updated (%s: %s)", type(error).__name__, error)
                failing = True
            try:
                await asyncio.wait_for(self.connected.wait(), LOOK_AGAIN)
            except TimeoutError:
                pass

    async def _send_commands(self, commands):
        try:
            await self._request("PUT", "/api/v1/assistant/commands", json={"commands": commands})
        except httpx.HTTPStatusError as error:
            # An older Lifeboard doesn't have where to put them.
            if error.response.status_code != 404:
                raise

    async def _tell_jobs(self):
        """Keeps the jobs in Lifeboard as they are in their files. Apart from everything else, because the
        conversations work without it."""
        folder, failing = jobs.folder_in(self.home), False
        while True:
            failure = None
            try:
                if self.tell_all_jobs:
                    self.tell_all_jobs = False
                    self.told_jobs.clear()
                    self.lost_shots.clear()
                    await asyncio.to_thread(after_a_restart, folder)
                changed = await asyncio.to_thread(changed_jobs, folder, dict(self.told_jobs))
            except Exception as error:
                changed, failure, self.tell_all_jobs = {}, error, True
            for key, (stamp, job) in changed.items():
                try:
                    await self._tell_job(key, job)
                    self.told_jobs[key] = stamp
                except Exception as error:
                    # The next look tries again, with what the file says then. The others don't wait for it.
                    failure = error
            if failure and not failing:
                logger.warning("[lifeboard] The jobs weren't updated (%s)", type(failure).__name__)
            failing = bool(failure)
            await asyncio.sleep(LOOK_AT_JOBS)

    async def _tell_job(self, key, job):
        try:
            body = for_lifeboard(job)
            paths = {shot["key"]: Path(shot["path"]) for part in job["helpers"] for shot in part["shots"]}
        except (AttributeError, KeyError, TypeError):
            return logger.warning("[lifeboard] The file of a job can't be read, so it was left out")
        try:
            missing = (await self._request("PUT", f"{JOBS}/{key}", json=body)).json()["missing"]
        except httpx.HTTPStatusError as error:
            # Its channel was deleted, or never existed, or this Lifeboard is older. It won't take it until the file changes.
            if error.response.status_code >= 500:
                raise
            return logger.warning("[lifeboard] Lifeboard didn't take a job (%s)", error.response.status_code)
        for shot in missing:
            if shot not in self.lost_shots:
                try:
                    await self._upload(paths[shot], "", shot, to=f"{JOBS}/{key}/shots")
                except Refused as reason:
                    self.lost_shots.add(shot)
                    logger.warning("[lifeboard] A picture of a job was left out: %s", reason)

    async def _listen(self, dispatch, report_failure, report_status):
        failures = 0
        while True:
            try:
                if failures:
                    await self._start_over()
                    if report_status:
                        await report_status("connected")
                    failures = 0
                news = (await self._request("GET", INBOX, params={"wait": WAIT, **ABLE})).json()
                if await self._take(news, dispatch):
                    # The same would come at once.
                    await asyncio.sleep(PAUSE)
            except httpx.HTTPStatusError as error:
                if error.response.status_code == 403:
                    return await report_failure("Lifeboard refused the key", retryable=False)
                failures = await self._pause(failures, error, report_status)
            except (httpx.HTTPError, ValueError) as error:
                failures = await self._pause(failures, error, report_status)

    async def _pause(self, failures, error, report_status):
        # Lifeboard stops for a moment at every new version.
        if failures == 0:
            logger.warning("[lifeboard] No answer (%s), trying again", type(error).__name__)
            if report_status:
                await report_status("retrying", "Lifeboard isn't answering")
        await asyncio.sleep(min(2 ** failures, 30))
        return min(failures + 1, 5)

    async def _take(self, news, dispatch):
        """True if something in it has to wait, and will come again."""
        await self._take_urgent(news, dispatch)
        waits = False
        for message in news["messages"]:
            channel = message["channel"]
            if message.get("kind"):
                self.kinds[channel] = message["kind"]
            # It comes again when a confirmation below was lost.
            if ("message", message["id"]) not in self.taken:
                # It would interrupt what is being done there. Lifeboard doesn't know yet, or wouldn't have sent it.
                if message.get("intent") and self._is_busy(channel):
                    waits = True
                    continue
                await self._take_message(message, dispatch)
            # One by one, because the next can be a voice that takes minutes.
            await self._confirm(messages=[message["id"]])
        self.taken.clear()
        return waits

    async def _take_message(self, message, dispatch):
        channel, message_id = message["channel"], str(message["id"])
        text, media, kind = await self._open(message)
        said = text
        for file in message.get("attachments") or ():
            if file.get("kind") == "voice":
                said = await self._meanwhile(self._hear(channel, file["id"], media), dispatch)
        if kind == "command":
            # Before it runs: a restart ends this process, and would come again in the next one.
            await self._confirm(messages=[message["id"]])
        self.names[channel] = message["name"]
        prompt = paragraphs(self.prompts.get(channel), message.get("instructions"), INTENTS.get(message.get("intent")))
        inbound = dataclasses.replace(
            self._inbound(channel, text, message_id, media, kind), channel_prompt=prompt or None,
            allow_gateway_control=False if self._is_literal(message) else None)
        # Nothing can come between this answer and the dispatch, which would then go to another profile.
        ready = await self._may_dispatch(channel)
        if ready:
            self.taken.add(("message", message["id"]))
            now = time.monotonic()
            self.sent = {number: sent for number, sent in self.sent.items() if sent.until > now}
            self.sent[message_id] = sent = Sent(channel, now + STARTING)
            if message.get("untitled"):
                self._look_for_subject(channel, said, bool(media) and kind != "voice")
            await dispatch(inbound)
            if message.get("intent"):
                # Confirmed before that, the next one would come and interrupt it.
                await self._meanwhile(self._starts(sent), dispatch)
        else:
            logger.warning("[lifeboard] A temporary conversation wasn't answered, because its route, user or profile isn't set in Hermes")
            if (await self._say(channel, NOT_READY)).never_sent:
                raise httpx.ConnectError("Lifeboard stopped")
            self.taken.add(("message", message["id"]))

    def _look_for_subject(self, channel, said, shows):
        """Names a temporary conversation by what he said, or by the answer too when he sent something to look at."""
        said = COVERED.sub(" ", said or "").strip()
        self.openers[channel] = paragraphs(self.openers.get(channel), said)
        if shows:
            self.shown_only.add(channel)
        elif len(self.openers[channel].split()) >= WORDS:
            self._name(channel, self.openers[channel])

    def _name(self, channel, text):
        # One at a time. If this one fails, the next message tries again.
        if channel not in self.naming:
            self.naming[channel] = task = asyncio.create_task(self._entitle(channel, text))
            task.add_done_callback(lambda _: self.naming.pop(channel, None))

    async def _entitle(self, channel, text):
        """In the background, because the answer doesn't wait for it."""
        try:
            with self._own_keys(self._temporary_home(channel)):
                title = await asyncio.to_thread(title_of, text)
            if title:
                await self._request("PUT", f"/api/v1/assistant/channels/{channel}/title", json={"title": title})
                self.openers.pop(channel, None)
        except Exception as error:
            # It keeps the beginning of what he said.
            logger.warning("[lifeboard] A conversation wasn't named (%s)", type(error).__name__)

    async def _starts(self, sent):
        with suppress(TimeoutError):
            await asyncio.wait_for(sent.started.wait(), STARTING)

    def _is_busy(self, channel):
        """Whether a turn is running in a channel, or about to."""
        return channel in self.turns or any(sent.channel == channel and sent.until > time.monotonic() for sent in self.sent.values())

    def _is_temporary(self, channel):
        return self.kinds[channel] == TEMPORARY if channel in self.kinds else bool(TEMPORARY_KEY.fullmatch(channel))

    def _is_literal(self, message):
        """What starts with "/" there is text. So is what he captures, which is what a task or an event says."""
        return self._is_temporary(message["channel"]) or bool(message.get("intent"))

    async def _may_dispatch(self, channel):
        """A temporary conversation is only answered by its own profile. Any other one, such as the default, has
        powers that it can't have."""
        if not self._is_temporary(channel):
            return True
        return bool(self.authorized and await self.authorized(TEMPORARY, "dm", channel) and self._temporary_home(channel))

    def _temporary_home(self, channel):
        """Where the profile that would answer now is, if it is the one of the temporary conversations. The gateway
        that is running says it, in the way that it chooses the profile of a message. In doubt, None."""
        try:
            from gateway.config import Platform
            from gateway.session import SessionSource
            from gateway.session_identity import resolve_identity
            from hermes_constants import profile_name_for_home
            source = SessionSource(platform=Platform(NAME), chat_id=channel, chat_type="dm", user_id=TEMPORARY)
            found = resolve_identity(source, runner=running_gateway(), transport_profile=profile_name_for_home(self.home))
        except Exception as error:
            logger.warning("[lifeboard] There is no profile for the temporary conversations (%s)", type(error).__name__)
            return None
        return found.runtime_home if found.multiplexed and found.runtime_profile == TEMPORARY else None

    async def _take_urgent(self, news, dispatch):
        """What never waits for a message, whose files can take a while. It is confirmed at once: a suggestion
        that fails meanwhile can be tapped again, and that would be confirmed too."""
        stops, answers, speeches = news["stops"], news["answers"], news.get("speeches") or []
        for key in news.get("forgotten") or ():
            # Not confirmed here, but when it is done.
            if key not in self.forgetting and time.monotonic() >= self.not_forgotten.get(key, (0, 0))[1]:
                self.forgetting.add(key)
                self.forget_line.put_nowait(key)
        if not (stops or answers or speeches):
            return
        for stop in stops:
            self.stopped.add(stop["channel"])
            # Where nothing answers there is nothing to stop.
            if await self._may_dispatch(stop["channel"]):
                await dispatch(self._inbound(stop["channel"], "/stop"))
        for answer in answers:
            if answer["key"].startswith(ACTION):
                self._line_up(answer)
            elif ("answer", answer["key"]) not in self.taken:
                self.taken.add(("answer", answer["key"]))
                await self._answered(answer)
        for speech in speeches:
            self._add(self.speeches, self.speech_line, Speech(speech["id"], speech["text"]))
        await self._confirm(stops=stops, answers=[answer["key"] for answer in answers], speeches=[speech["id"] for speech in speeches])

    async def _meanwhile(self, work, dispatch):
        """Waits for something slow without leaving Lifeboard alone. The messages stay there, in their order."""
        task = asyncio.create_task(work)
        try:
            while not (await asyncio.wait({task}, timeout=PAUSE))[0]:
                # It answers at once, because a message is waiting.
                with suppress(httpx.HTTPError, ValueError):
                    await self._take_urgent((await self._request("GET", INBOX)).json(), dispatch)
            return await task
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def _hear(self, channel, file_id, media):
        """Writes what he said under his voice, and answers with it. The turn uses the same words, without doing this again. When
        it fails the turn goes on, and Hermes tells the model that it couldn't understand."""
        transcript = None
        if media:
            try:
                from gateway.run_inbound_transcription import remember_gate_transcript, transcribe_one_clip
                with self._own_keys():
                    transcript, _ = await transcribe_one_clip(media[0].path)
                home = self._temporary_home(channel) if self._is_temporary(channel) else self.home
                if transcript and home:
                    # Found by the content of the file, because Hermes copies it, and by the profile that answers.
                    with self._own_keys(home):
                        await asyncio.to_thread(remember_gate_transcript, media[0].path, transcript)
            except Exception as error:
                logger.warning("[lifeboard] A voice wasn't transcribed (%s)", type(error).__name__)
        logger.info("[lifeboard] A voice has %s characters", len(transcript or ""))
        try:
            await self._request("PUT", f"/api/v1/assistant/attachments/{file_id}/transcript", json={"text": transcript or ""})
        except httpx.ConnectError:
            # Lifeboard stopped. The message comes again when it is back.
            raise
        except httpx.HTTPError as error:
            # Then he reads it where Hermes repeats it.
            logger.warning("[lifeboard] Lifeboard didn't take a transcript (%s)", type(error).__name__)
            return transcript
        if transcript:
            self.echoes.append((channel, transcript))
        return transcript

    def _is_echo(self, channel, text):
        """Whether this is Hermes repeating what he said, which is already under his voice. Only the same words
        of a transcript that was written there, once: anything else is a message."""
        from agent.i18n import t
        for echo in self.echoes:
            if echo[0] == channel and text == t("gateway.voice.transcript_echo_short", text=echo[1]):
                self.echoes.remove(echo)
                return True
        return False

    async def _open(self, message):
        """The text of a message, its files saved where Hermes keeps them, and what Hermes calls it.
        A file that fails becomes a note, because the rest still matters."""
        from gateway.platforms.base import get_inbound_media_max_bytes
        # Hermes refuses the whole message when its files together have more than this.
        limit, used = get_inbound_media_max_bytes(), 0
        media, kinds, notes = [], set(), []
        for file in message.get("attachments") or ():
            try:
                if 0 < limit < used + file["bytes"]:
                    raise ValueError("too much for one message")
                path, mime_type, kind = await self._download(file)
            except httpx.ConnectError:
                # Lifeboard stopped. The message comes again when it is back.
                raise
            except (httpx.HTTPError, OSError, ValueError) as error:
                logger.warning("[lifeboard] A file wasn't opened (%s)", type(error).__name__)
                notes.append(f"(O arquivo {file['name']} não pôde ser aberto.)")
                continue
            used += file["bytes"]
            media.append(Attachment(path, mime_type))
            kinds.add(KINDS.get(kind, "document"))
        if message["text"].startswith("/") and not self._is_literal(message):
            kind = "command"
        elif kinds:
            kind = kinds.pop() if len(kinds) == 1 else "document"
        else:
            kind = "text"
        return paragraphs(message["text"], *notes), tuple(media), kind

    async def _download(self, file):
        """The original as he sent it: nothing here or in these functions of Hermes changes the content."""
        from gateway.platforms.base import cache_audio_from_bytes_async, cache_document_from_bytes_async, cache_image_from_bytes_async, cache_media_bytes_async, read_httpx_body_with_limit
        for last in (False, True):
            try:
                async with self.client.stream("GET", f"/api/v1/assistant/attachments/{file['id']}") as answer:
                    answer.raise_for_status()
                    content = await read_httpx_body_with_limit(answer, media_type="file", max_bytes=file["bytes"])
                break
            except httpx.TransportError:
                if last:
                    raise
        name, mime_type = file["name"], file["type"]
        if file.get("kind") == "voice":
            # Named by its content, because Hermes takes a .webm or .mp4 for a video.
            return await cache_audio_from_bytes_async(content), mime_type, "voice"
        try:
            if mime_type in PHONE_PHOTOS:
                return await cache_image_from_bytes_async(content, PHONE_PHOTOS[mime_type]), mime_type, "image"
            saved = await cache_media_bytes_async(content, filename=name, mime_type=mime_type)
        except ValueError:
            saved = None
        if saved:
            return saved.path, saved.media_type, saved.kind
        # An image that Hermes can't look at, such as SVG, is still a file.
        return await cache_document_from_bytes_async(content, name), "application/octet-stream", "document"

    async def _confirm(self, **taken):
        await self._request("PUT", INBOX, json={"messages": [], "answers": [], "stops": [], **taken})

    def _inbound(self, channel, text, message_id=None, media=(), kind="command"):
        return Inbound(
            chat_id=channel, user_id=self._user(channel), user_name="Guilherme", text=text, message_id=message_id, chat_type="dm",
            chat_name=self.names.get(channel, channel), media=media, kind=kind,
            channel_prompt=self.prompts.get(channel))

    def _user(self, channel):
        return TEMPORARY if self._is_temporary(channel) else OWNER

    async def _answered(self, answer):
        channel, card = self.questions.pop(answer["key"], (answer["channel"], None))
        if isinstance(card, ApprovalCard):
            from approval.gate import resolve_gateway_approval_card
            accepted = resolve_gateway_approval_card(card.session_key, answer["value"], card.request_id, actor_id=self._user(channel), extra=self.extra)
        elif isinstance(card, ClarifyCard):
            accepted = await self._clarified(channel, card, answer["value"])
        else:
            accepted = False
        if not accepted:
            await self._say(channel, "Essa pergunta já não estava mais valendo, então nada foi feito. Se ainda precisar, me peça de novo.")

    async def _clarified(self, channel, card, value):
        from approval.clarify_gateway import mark_awaiting_text, resolve_gateway_clarify
        from gateway.approval_actor import clarify_refusal
        if clarify_refusal(card.clarify_id, self._user(channel), extra=self.extra):
            return False
        if value == OTHER:
            accepted = mark_awaiting_text(card.clarify_id)
            if accepted:
                await self._say(channel, "Pode escrever a resposta.")
            return accepted
        return resolve_gateway_clarify(card.clarify_id, card.choices[int(value)])

    def _line_up(self, answer):
        self._add(self.actions, self.line, Action(answer["key"], answer["value"]))

    def _add(self, known, line, new):
        current = known.get(new.key)
        # The same tap comes again when the confirmation was lost. After a failure it is another one, because
        # only what Lifeboard knows that failed can be tapped.
        if not current or current.failed:
            known[new.key] = new
            line.put_nowait(new)

    async def _run_actions(self):
        """One at a time, because two of them may write to the same note. Apart from everything else, because
        they can take minutes."""
        while True:
            action = await self.line.get()
            # Lifeboard has to know before it starts. If not, after a restart it would come and run again.
            if await self._tell(action, "running"):
                try:
                    outcome, result = await self._run(action.name)
                except Exception as error:
                    logger.warning("[lifeboard] An action was lost (%s)", type(error).__name__)
                    outcome, result = "failed", NO_REASON
                action.failed = outcome == "failed"
                await self._tell(action, outcome, result)
            if self.actions.get(action.key) is action:
                del self.actions[action.key]

    async def _run(self, name):
        command = self.extra.get("action_command")
        if not command:
            return "failed", NOT_SET
        if not ACTION_NAME.fullmatch(name):
            return "failed", BAD_NAME
        # Files and not pipes, which would wait for anything that the program leaves running.
        with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
            try:
                process = await asyncio.create_subprocess_exec(
                    str(Path(command).expanduser()), name, stdin=asyncio.subprocess.DEVNULL, stdout=output, stderr=errors, start_new_session=True)
            except OSError as error:
                logger.warning("[lifeboard] The program of the actions didn't open (%s)", type(error).__name__)
                return "failed", NOT_FOUND
            try:
                code = await asyncio.wait_for(process.wait(), LONGEST_ACTION)
            except TimeoutError:
                logger.warning("[lifeboard] An action took too long")
                return "failed", TOO_LONG
            finally:
                await end(process)
            # Never what it wrote, which can be personal.
            logger.info("[lifeboard] An action ended with exit code %s", code)
            if code == 0:
                return "done", last_line(output) or DONE
            return "failed", last_line(errors) or last_line(output) or NO_REASON

    async def _tell(self, action, outcome, result=None):
        """Tells Lifeboard about an action. False if it doesn't matter anymore."""
        # Another tap takes the place of one that failed.
        return await self._insist(
            lambda: self._request("PATCH", f"/api/v1/assistant/questions/{quote(action.key, safe=':')}", json={"outcome": outcome, "result": result}),
            lambda: self.actions.get(action.key) is action)

    async def _insist(self, ask, matters):
        """Asks until Lifeboard answers, however long it takes. False if it refuses, or if it doesn't matter anymore."""
        failures = 0
        while matters():
            try:
                await ask()
                return True
            except Refused:
                return False
            except httpx.HTTPStatusError as error:
                if error.response.status_code in (404, 422):
                    logger.warning("[lifeboard] Lifeboard doesn't have a suggestion or an answer anymore (%s)", error.response.status_code)
                    return False
            except httpx.HTTPError:
                pass
            await asyncio.sleep(min(2 ** failures, 5))
            failures = min(failures + 1, 3)
        return False

    async def _speak(self):
        """Makes the answers that he is going to hear, one at a time. Apart from everything else, because each
        can take a minute."""
        while True:
            speech = await self.speech_line.get()
            # The program that makes it can't be ended, and may still be writing there.
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
                try:
                    with self._own_keys():
                        voice = await asyncio.wait_for(asyncio.to_thread(make_voice, speech.text, Path(folder)), LONGEST_SPEECH)
                except Exception as error:
                    # Never the text, nor what the service said about it.
                    logger.warning("[lifeboard] An answer wasn't spoken (%s)", type(error).__name__)
                    voice = None
                if not (voice and await self._deliver(speech, *voice)):
                    speech.failed = True
                    await self._tell_speech(speech, failed=True)
            if self.speeches.get(speech.key) is speech:
                del self.speeches[speech.key]

    def _own_keys(self, home=None):
        """The keys of the services that he uses. Hermes only opens them during a turn, and this is outside. Also for
        a temporary conversation, whose profile doesn't have them."""
        from agent.runtime_scope import bind_profile_scope
        return bind_profile_scope(home or self.home)

    async def _forget_all(self):
        """Deletes from Hermes the conversations that he deleted, one at a time. Apart from everything else, because
        it can wait for a turn to end. After a failure Lifeboard asks for it again."""
        while True:
            key = await self.forget_line.get()
            try:
                await self._forget(key)
                await self._confirm(forgotten=[key])
                self.not_forgotten.pop(key, None)
                self.names.pop(key, None)
                self.kinds.pop(key, None)
                self.openers.pop(key, None)
                logger.info("[lifeboard] A conversation was forgotten")
            except Exception as error:
                failures = self.not_forgotten.get(key, (0, 0))[0] + 1
                self.not_forgotten[key] = failures, time.monotonic() + min(FORGET_AGAIN * 2 ** (failures - 1), LONGEST_FORGET_AGAIN)
                logger.warning("[lifeboard] A conversation wasn't forgotten yet (%s)", error if isinstance(error, NotForgotten) else type(error).__name__)
            self.forgetting.discard(key)

    async def _forget(self, key):
        from gateway.session_authorities import authority_for_home, serving_authorities
        from gateway.session_runtime_workers import track_mutation
        from hermes_cli.profiles import get_profile_dir, profile_exists
        gateway = running_gateway()
        serving = serving_authorities(gateway) if gateway else []
        # Where it was answered. If that can't be opened now, finding nothing would be a lie.
        home = get_profile_dir(TEMPORARY) if self._is_temporary(key) and profile_exists(TEMPORARY) else self.home
        if not any(authority is authority_for_home(gateway, home) for authority in serving):
            raise NotForgotten("its profile isn't running")
        # In all of them, because a route can have changed. No key is ever used again.
        for authority in serving:
            # To the end, even if this is canceled: the gateway has to know what is gone from its database.
            await asyncio.shield(track_mutation(authority, self._forget_in(gateway, authority, key)))

    async def _forget_in(self, gateway, authority, key):
        from gateway.session_authorities import async_owner_scope
        from gateway.session_mutations import retire_live_sessions
        async with async_owner_scope(authority):
            deleted, in_use = await asyncio.to_thread(delete_sessions, authority.persistence, key)
            if deleted:
                retire_live_sessions(authority, list(deleted), require_fence=True)
        if in_use:
            raise NotForgotten("it is still being answered")
        # One that points to a session that was never written, or that was deleted before a failure here.
        for route in gateway.session_store.list_sessions():
            if route.origin and (route.origin.platform.value, route.origin.chat_id) == (NAME, key):
                await asyncio.to_thread(gateway.session_store.release_route, route.session_key, route.session_id)

    async def _deliver(self, speech, path, seconds, wave):
        """It is made only once. What is tried again is the delivery, with the same key."""
        key = str(uuid.uuid4())
        voice = {"X-Voice-Seconds": str(seconds), **({"X-Voice-Wave": wave} if wave else {})}
        logger.info("[lifeboard] An answer was spoken in %s seconds", seconds)
        return (await self._insist(lambda: self._upload(path, path.name, key, voice), lambda: True)
                and await self._tell_speech(speech, attachment=key))

    async def _tell_speech(self, speech, **outcome):
        # Another tap takes the place of one that failed.
        return await self._insist(
            lambda: self._request("PUT", f"{MESSAGES}/{speech.key}/speech", json=outcome), lambda: self.speeches.get(speech.key) is speech)

    def _is_review(self, text):
        # What Hermes changed in its own skills and memory, some time after an answer. It has no
        # mark of its own: "interim" is also in messages that matter.
        from agent.i18n import t
        return text.startswith(t("display.review.summary_callback", summary="").rstrip())

    def _without_hint(self, text):
        # Hermes explains how to answer by writing, and here there are buttons.
        from agent.i18n import t
        return text.removesuffix(t("gateway.clarify.skip_hint")).rstrip()

    def _as_text(self, text, card):
        from approval.clarify_gateway import mark_awaiting_text
        mark_awaiting_text(card.clarify_id)
        choices = "\n".join(f"- {index}: {choice}" for index, choice in enumerate(card.choices, 1))
        return f"{text}\n\n{choices}\n\nResponda com os números, separados por vírgula."

    async def _close(self, key):
        self.questions.pop(key, None)
        await self._write("DELETE", f"/api/v1/assistant/questions/{key}", None)

    async def _say(self, channel, text):
        return await self._write("POST", MESSAGES, {"channel": channel, "text": text})

    def _growing(self, text):
        writing = text.endswith(CURSOR)
        return {"text": text.removesuffix(CURSOR), "writing": writing}

    async def _write(self, method, path, body, message_id=None):
        try:
            answer = await self._request(method, path, json=body)
        except httpx.HTTPStatusError as error:
            return Receipt(False, error=f"Lifeboard answered {error.response.status_code}", permanent=error.response.status_code < 500)
        except (httpx.ConnectError, httpx.ConnectTimeout):
            return Receipt(False, error="Lifeboard isn't running", never_sent=True)
        except httpx.HTTPError as error:
            return Receipt(False, error=type(error).__name__, uncertain=True)
        created = answer.json()["id"] if answer.status_code == 201 else message_id
        return Receipt(True, message_id=str(created) if created is not None else None)

    async def _request(self, method, path, **options):
        answer = await self.client.request(method, path, **options)
        answer.raise_for_status()
        return answer


def configured(config=None):
    return bool(extra_or_secret(getattr(config, "extra", None) or {}, "token", "LIFEBOARD_CHAT_TOKEN"))


def from_environment():
    if not (get_scoped_secret("LIFEBOARD_CHAT_TOKEN", "") or "").strip():
        return None
    return seed_extra_from_env((("LIFEBOARD_CHAT_TOKEN", "token", None),), home_env="LIFEBOARD_CHAT_HOME_CHANNEL")


def register(ctx):
    ctx.register_hook("on_tool_start", tool_started)
    ctx.register_hook("post_tool_call", tool_finished)
    ctx.register_hook("subagent_start", helper_started)
    ctx.register_hook("subagent_stop", helper_stopped)
    ctx.register_platform(
        name=NAME, label="Lifeboard", adapter_factory=AdapterFactory(NAME, LifeboardTransport, cards=True),
        check_fn=lambda: True, validate_config=configured, is_connected=configured, required_env=["LIFEBOARD_CHAT_TOKEN"],
        env_enablement_fn=from_environment, cron_deliver_env_var="LIFEBOARD_CHAT_HOME_CHANNEL",
        allowed_users_env="LIFEBOARD_CHAT_ALLOWED_USERS", allow_all_env="LIFEBOARD_CHAT_ALLOW_ALL_USERS",
        max_message_length=LONGEST, display_tier="high", platform_hint=HINT, emoji="\U0001f4d3")
