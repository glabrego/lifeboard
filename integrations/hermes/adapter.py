"""Lifeboard as a messaging platform of Hermes.

Hermes asks Lifeboard for news on the local interface and writes the answers
there, and also the list of its commands. Lifeboard never calls Hermes and works
without it. See docs/decisions/0023-conversations-in-lifeboard.md,
0025-command-autocomplete.md, 0026-files-in-conversations.md and
0027-suggestions-with-buttons.md

config.yaml, platforms.lifeboard.extra: ``url`` (http://127.0.0.1:3400), ``host``
(the address in LIFEBOARD_HOSTS), ``channel_prompts`` (by channel key) and
``action_command``, the path of the program that does what he taps in a suggestion.
It gets the name of the action as its only argument, and can take up to 10 minutes.
Exit code 0 is done and any other is failed. He sees the last line of what it wrote
to stdout or, when it failed, to stderr. It has to refuse what was already done.
"""

import asyncio
import dataclasses
import logging
import os
import re
import signal
import tempfile
import unicodedata
import uuid
from contextlib import suppress
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

import httpx

from gateway.platform_adapter import AdapterFactory, ApprovalCard, Attachment, ChatInfo, ClarifyCard, Inbound, Media, Receipt, platform_settings
from gateway.platforms._shared import extra_or_secret, get_scoped_secret, seed_extra_from_env

logger = logging.getLogger(__name__)

NAME = "lifeboard"
# Lifeboard checks who he is before it takes a message.
OWNER = "owner"
WAIT = 20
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
MESSAGES = "/api/v1/assistant/messages"
# What Hermes calls a message by what is in it.
KINDS = {"image": "photo", "video": "video", "audio": "audio"}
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
ANSI = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])")
# What he reads when the program itself didn't say it.
DONE = "Feito."
NO_REASON = "Não deu certo, e não sei dizer por quê. Confira antes de tentar de novo."
TOO_LONG = "Demorou demais e foi interrompido no meio. Confira antes de tentar de novo."
NOT_SET = "O Dobby ainda não está configurado para fazer isso. Nada foi feito."
NOT_FOUND = "O Dobby não conseguiu abrir o programa que faz isso. Nada foi feito."
BAD_NAME = "Este botão veio com um erro. Nada foi feito."
HINT = (
    "You are talking to the owner inside Lifeboard, his personal dashboard, usually on a phone. "
    "Lifeboard shows bold, italics, links, lists, quotes and code blocks, but not tables or headings. "
    "Text between two || is covered until he taps it, as in ||the answer||, and has to be in one line. "
    "You can send files natively: write MEDIA:/absolute/path/to/file in your response, on a line of its own. "
    "Photos, videos and audio open there, other files are downloaded, and each can have up to 100 MB. "
    "The files he sends you are the originals, with all their metadata, but Hermes only keeps them for a while."
)


@dataclasses.dataclass(eq=False)
class Action:
    """A suggestion that he tapped."""
    key: str
    name: str
    failed: bool = False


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
        # The list of commands that Lifeboard has, and when to look at it before the time.
        self.told = None
        self.connected = asyncio.Event()
        self.taken = set()
        self.working = set()
        # Questions on the screen: key -> (channel, what to do with the answer).
        self.questions = {}
        # What he tapped: key -> action, until Lifeboard knows how it ended. They run in the order of the line.
        self.actions = {}
        self.line = asyncio.Queue()

    async def connect(self, dispatch, *, report_failure, is_reconnect, report_status=None):
        await self._start_over()
        self.listener = asyncio.create_task(self._listen(dispatch, report_failure, report_status))
        self.teller = asyncio.create_task(self._tell_commands())
        self.runner = asyncio.create_task(self._run_actions())
        return True

    async def disconnect(self):
        tasks = [task for task in (self.listener, self.teller, self.runner) if task]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self.client.aclose()

    async def get_chat_info(self, chat_id):
        return ChatInfo(self.names.get(chat_id, chat_id), "dm")

    async def send(self, message):
        if isinstance(message.payload, Media):
            return await self._send_file(message)
        text, body = message.text, {"channel": message.chat_id}
        payload, key = message.payload, None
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

    async def _upload(self, path, name):
        try:
            size = path.stat().st_size
        except OSError:
            raise Refused("não pôde ser lido") from None
        if size > LARGEST:
            raise Refused(REASONS[413])
        if not size:
            raise Refused("está vazio")
        # The same key when it is tried again, so Lifeboard doesn't store it twice.
        key = str(uuid.uuid4())
        headers = {"Content-Length": str(size), "Content-Type": "application/octet-stream", "X-File-Name": quote(name, safe="")}
        for last in (False, True):
            try:
                await self._request("PUT", f"/api/v1/assistant/attachments/{key}", content=pieces(path), headers=headers)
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
        return await self._write("PATCH", f"/api/v1/assistant/messages/{message_id}", {**content, "writing": not final}, message_id)

    async def delete(self, chat_id, message_id):
        return (await self._write("DELETE", f"/api/v1/assistant/messages/{message_id}", None, message_id)).success

    async def typing(self, chat_id, active, *, thread_id):
        # Hermes repeats it every few seconds.
        if active == (chat_id in self.working):
            return
        if (await self._write("PATCH", f"/api/v1/assistant/channels/{chat_id}", {"working": active}, chat_id)).success:
            (self.working.add if active else self.working.discard)(chat_id)

    async def processing_started(self, chat_id, message_id):
        await self.typing(chat_id, True, thread_id=None)

    async def processing_finished(self, chat_id, message_id, outcome):
        await self.typing(chat_id, False, thread_id=None)
        # Nobody waits for these answers anymore.
        for key in [key for key, (channel, _) in self.questions.items() if channel == chat_id]:
            await self._close(key)

    async def _start_over(self):
        # Lifeboard takes for interrupted what isn't in this list.
        answer = await self._request("POST", "/api/v1/assistant/inbox", json={"running": list(self.actions)})
        self.names = {channel["key"]: channel["name"] for channel in answer.json()["channels"]}
        self.working.clear()
        # It may be another Lifeboard, or a newer one.
        self.told = None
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

    async def _listen(self, dispatch, report_failure, report_status):
        failures = 0
        while True:
            try:
                if failures:
                    await self._start_over()
                    if report_status:
                        await report_status("connected")
                    failures = 0
                news = (await self._request("GET", "/api/v1/assistant/inbox", params={"wait": WAIT})).json()
                await self._take(news, dispatch)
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
        if not any(news.values()):
            return
        for stop in news["stops"]:
            await dispatch(self._inbound(stop["channel"], "/stop"))
        for answer in news["answers"]:
            if answer["key"].startswith(ACTION):
                self._line_up(answer)
            elif ("answer", answer["key"]) not in self.taken:
                self.taken.add(("answer", answer["key"]))
                await self._answered(answer)
        if any(answer["key"].startswith(ACTION) for answer in news["answers"]):
            # Before the messages, whose files can take a while. One that fails meanwhile can be tapped again,
            # and that would be confirmed too.
            await self._confirm(news, [])
            news = {**news, "answers": []}
        arrived = []
        for message in news["messages"]:
            arrived.append(message["id"])
            # It comes again when the confirmation below was lost.
            if ("message", message["id"]) not in self.taken:
                text, media, kind = await self._open(message)
                if kind == "command":
                    # Before it runs: a restart ends this process, and would come again in the next one.
                    await self._confirm(news, arrived)
                self.taken.add(("message", message["id"]))
                self.names[message["channel"]] = message["name"]
                await dispatch(self._inbound(message["channel"], text, str(message["id"]), media, kind))
        await self._confirm(news, arrived)
        self.taken.clear()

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
        if message["text"].startswith("/"):
            kind = "command"
        elif kinds:
            kind = kinds.pop() if len(kinds) == 1 else "document"
        else:
            kind = "text"
        return paragraphs(message["text"], *notes), tuple(media), kind

    async def _download(self, file):
        """The original as he sent it: nothing here or in these functions of Hermes changes the content."""
        from gateway.platforms.base import cache_document_from_bytes_async, cache_image_from_bytes_async, cache_media_bytes_async, read_httpx_body_with_limit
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

    async def _confirm(self, news, messages):
        await self._request("PUT", "/api/v1/assistant/inbox", json={
            "messages": messages, "answers": [answer["key"] for answer in news["answers"]], "stops": news["stops"]})

    def _inbound(self, channel, text, message_id=None, media=(), kind="command"):
        return Inbound(
            chat_id=channel, user_id=OWNER, user_name="Guilherme", text=text, message_id=message_id, chat_type="dm",
            chat_name=self.names.get(channel, channel), media=media, kind=kind,
            channel_prompt=self.prompts.get(channel))

    async def _answered(self, answer):
        channel, card = self.questions.pop(answer["key"], (answer["channel"], None))
        if isinstance(card, ApprovalCard):
            from approval.gate import resolve_gateway_approval_card
            accepted = resolve_gateway_approval_card(card.session_key, answer["value"], card.request_id, actor_id=OWNER, extra=self.extra)
        elif isinstance(card, ClarifyCard):
            accepted = await self._clarified(channel, card, answer["value"])
        else:
            accepted = False
        if not accepted:
            await self._say(channel, "Essa pergunta já não estava mais valendo, então nada foi feito. Se ainda precisar, me peça de novo.")

    async def _clarified(self, channel, card, value):
        from approval.clarify_gateway import mark_awaiting_text, resolve_gateway_clarify
        from gateway.approval_actor import clarify_refusal
        if clarify_refusal(card.clarify_id, OWNER, extra=self.extra):
            return False
        if value == OTHER:
            accepted = mark_awaiting_text(card.clarify_id)
            if accepted:
                await self._say(channel, "Pode escrever a resposta.")
            return accepted
        return resolve_gateway_clarify(card.clarify_id, card.choices[int(value)])

    def _line_up(self, answer):
        current = self.actions.get(answer["key"])
        # The same tap comes again when the confirmation was lost. After a failure it is another one, because
        # only what Lifeboard knows that failed can be tapped.
        if current and not current.failed:
            return
        self.actions[answer["key"]] = action = Action(answer["key"], answer["value"])
        self.line.put_nowait(action)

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
        """Tells Lifeboard about an action, however long it takes to answer. False if it doesn't matter anymore."""
        failures = 0
        # Another tap takes the place of one that failed.
        while self.actions.get(action.key) is action:
            try:
                await self._request("PATCH", f"/api/v1/assistant/questions/{quote(action.key, safe=':')}", json={"outcome": outcome, "result": result})
                return True
            except httpx.HTTPStatusError as error:
                if error.response.status_code in (404, 422):
                    logger.warning("[lifeboard] Lifeboard doesn't have a suggestion anymore (%s)", error.response.status_code)
                    return False
            except httpx.HTTPError:
                pass
            await asyncio.sleep(min(2 ** failures, 5))
            failures = min(failures + 1, 3)
        return False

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
    ctx.register_platform(
        name=NAME, label="Lifeboard", adapter_factory=AdapterFactory(NAME, LifeboardTransport, cards=True),
        check_fn=lambda: True, validate_config=configured, is_connected=configured, required_env=["LIFEBOARD_CHAT_TOKEN"],
        env_enablement_fn=from_environment, cron_deliver_env_var="LIFEBOARD_CHAT_HOME_CHANNEL",
        allowed_users_env="LIFEBOARD_CHAT_ALLOWED_USERS", allow_all_env="LIFEBOARD_CHAT_ALLOW_ALL_USERS",
        max_message_length=LONGEST, display_tier="high", platform_hint=HINT, emoji="\U0001f4d3")
