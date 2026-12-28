"""Lifeboard as a messaging platform of Hermes.

Hermes asks Lifeboard for news on the local interface and writes the answers
there, and also the list of its commands. Lifeboard never calls Hermes and works
without it. See docs/decisions/0023-conversations-in-lifeboard.md and
0025-command-autocomplete.md

config.yaml, platforms.lifeboard.extra: ``url`` (http://127.0.0.1:3400), ``host``
(the address in LIFEBOARD_HOSTS) and ``channel_prompts`` (by channel key).
"""

import asyncio
import logging
import re
from pathlib import Path

import httpx

from gateway.platform_adapter import AdapterFactory, ApprovalCard, ChatInfo, ClarifyCard, Inbound, Media, Receipt, platform_settings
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
HINT = (
    "You are talking to the owner inside Lifeboard, his personal dashboard, usually on a phone. "
    "Lifeboard shows bold, italics, links, lists, quotes and code blocks, but not tables or headings. "
    "Files and images can't be shown there yet."
)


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
        # The list of commands that Lifeboard has, and when to look at it before the time.
        self.told = None
        self.connected = asyncio.Event()
        self.taken = set()
        self.working = set()
        # Questions on the screen: key -> (channel, what to do with the answer).
        self.questions = {}

    async def connect(self, dispatch, *, report_failure, is_reconnect, report_status=None):
        await self._start_over()
        self.listener = asyncio.create_task(self._listen(dispatch, report_failure, report_status))
        self.teller = asyncio.create_task(self._tell_commands())
        return True

    async def disconnect(self):
        tasks = [task for task in (self.listener, self.teller) if task]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self.client.aclose()

    async def get_chat_info(self, chat_id):
        return ChatInfo(self.names.get(chat_id, chat_id), "dm")

    async def send(self, message):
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
        elif isinstance(payload, Media):
            text = "\n\n".join(filter(None, [text, f"(Um arquivo ficou de fora, porque esta conversa ainda não mostra arquivos: {payload.filename or Path(payload.source).name})"]))
        elif message.interim and self._is_review(text):
            body["quiet"] = True
        if key:
            body["question"] = {"key": key, "options": options}
            self.questions[key] = (message.chat_id, payload)
        receipt = await self._write("POST", "/api/v1/assistant/messages", {**body, **self._growing(text)})
        if key and not receipt.success:
            self.questions.pop(key, None)
        return receipt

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
        answer = await self._request("POST", "/api/v1/assistant/inbox")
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
            if ("answer", answer["key"]) not in self.taken:
                self.taken.add(("answer", answer["key"]))
                await self._answered(answer)
        arrived = []
        for message in news["messages"]:
            arrived.append(message["id"])
            # It comes again when the confirmation below was lost.
            if ("message", message["id"]) not in self.taken:
                if message["text"].startswith("/"):
                    # Before it runs: a restart ends this process, and would come again in the next one.
                    await self._confirm(news, arrived)
                self.taken.add(("message", message["id"]))
                self.names[message["channel"]] = message["name"]
                await dispatch(self._inbound(message["channel"], message["text"], str(message["id"])))
        await self._confirm(news, arrived)
        self.taken.clear()

    async def _confirm(self, news, messages):
        await self._request("PUT", "/api/v1/assistant/inbox", json={
            "messages": messages, "answers": [answer["key"] for answer in news["answers"]], "stops": news["stops"]})

    def _inbound(self, channel, text, message_id=None):
        return Inbound(
            chat_id=channel, user_id=OWNER, user_name="Guilherme", text=text, message_id=message_id, chat_type="dm",
            chat_name=self.names.get(channel, channel), kind="command" if text.startswith("/") else "text",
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
        await self._write("POST", "/api/v1/assistant/messages", {"channel": channel, "text": text})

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
