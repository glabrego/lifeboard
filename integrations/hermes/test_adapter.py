"""Runs the adapter with the real Hermes against a Lifeboard that is running.

LIFEBOARD_TEST_URL and LIFEBOARD_CHAT_TOKEN say which. It needs a channel "notas"
and a made-up owner, "dona@example.com". Never run it against the one in use.
"""

import asyncio
import json
import os
import shutil
import uuid
from pathlib import Path

import httpx

URL = os.environ["LIFEBOARD_TEST_URL"]
CURSOR = " \u2589"

# A Hermes of its own, with the plugin installed the way it is in the real one.
HOME = Path(os.environ["HERMES_HOME"])
assert not (HOME / "config.yaml").exists(), "HERMES_HOME has to be an empty directory"
shutil.copytree(Path(__file__).parent, HOME / "plugins/lifeboard", ignore=shutil.ignore_patterns("test_*", "__pycache__"))
(HOME / "config.yaml").write_text(json.dumps({
    "plugins": {"enabled": ["lifeboard"]},
    "streaming": {"enabled": True},
    "platforms": {"lifeboard": {"enabled": True, "extra": {"url": URL, "channel_prompts": {"notas": "Regras de notas"}}}},
}))

from agent.i18n import t
from approval import clarify_gateway
from gateway.config import Platform, load_gateway_config
from gateway.platform_adapter import ClarifyCard, Media, Outbound
from gateway.platform_registry import platform_registry
from hermes_cli.plugins import discover_plugins
OWNER = {"Tailscale-User-Login": "dona@example.com", "X-Lifeboard": "1"}


async def until(check, seconds=10):
    for _ in range(int(seconds / 0.05)):
        found = await check()
        if found:
            return found
        await asyncio.sleep(0.05)
    raise AssertionError("Timed out")


async def main():
    discover_plugins()
    platform = load_gateway_config().platforms[Platform("lifeboard")]
    assert platform.enabled
    factory = platform_registry.get("lifeboard").adapter_factory
    adapter = factory(platform)
    # Hermes found everything that the transport can do.
    assert type(adapter).__name__ == "CardEditDeleteTypingProcessingAdapter", type(adapter).__name__
    transport = factory.create(platform)
    received, failures, states = [], [], {}

    async def dispatch(message):
        if message.message_id and message.kind == "command":
            states[message.message_id] = await state(message.message_id)
        received.append(message)

    async def report_failure(reason, *, retryable=True):
        failures.append(reason)

    async with httpx.AsyncClient(base_url=URL, headers=OWNER) as owner:
        async def feed():
            return (await owner.get("/api/v1/changes")).json()["collections"]

        async def last():
            return max((await feed())["messages"]["saved"], key=lambda message: message["id"])

        channel = next(channel for channel in (await feed())["channels"]["saved"] if channel["name"] == "Notas")
        assert await transport.connect(dispatch, report_failure=report_failure, is_reconnect=False)

        async def arrived(count):
            async def enough():
                return len(received) >= count
            await until(enough)
            return received[count - 1]

        sent = await owner.post(f"/api/v1/channels/{channel['id']}/messages", json={"text": "Oi", "key": str(uuid.uuid4())})
        message = await arrived(1)
        assert (message.chat_id, message.text, message.user_id, message.kind, message.chat_type) == ("notas", "Oi", "owner", "text", "dm")
        assert (message.message_id, message.channel_prompt, message.chat_name) == (str(sent.json()["id"]), "Regras de notas", "Notas")

        await owner.post(f"/api/v1/channels/{channel['id']}/stop")
        assert ((await arrived(2)).text, received[1].kind) == ("/stop", "command")

        # A command is confirmed before it runs, or a restart would come again after it.
        async def state(message_id):
            return next(message["state"] for message in (await feed())["messages"]["saved"] if str(message["id"]) == message_id)

        confirm, refusals = transport._request, []

        async def refuse_once(method, path, **options):
            if method == "PUT" and not refusals:
                refusals.append([message.text for message in received])
                raise httpx.ConnectError("Lifeboard stopped")
            return await confirm(method, path, **options)

        transport._request = refuse_once
        await owner.post(f"/api/v1/channels/{channel['id']}/messages", json={"text": "/restart", "key": str(uuid.uuid4())})
        assert ((await arrived(3)).text, received[2].kind) == ("/restart", "command")
        assert refusals == [["Oi", "/stop"]], "It ran without being confirmed"
        assert states[received[2].message_id] == "delivered"
        await asyncio.sleep(1)
        assert len(received) == 3, [message.text for message in received]

        # A text that grows.
        await transport.typing("notas", True, thread_id=None)
        assert next(channel for channel in (await feed())["channels"]["saved"] if channel["name"] == "Notas")["working"]
        receipt = await transport.send(Outbound("notas", "Anot" + CURSOR))
        shown = await last()
        assert (str(shown["id"]), shown["text"], shown["state"]) == (receipt.message_id, "Anot", "writing"), shown
        assert (await transport.edit("notas", receipt.message_id, "Anotado", final=True)).success
        shown = await last()
        assert (shown["text"], shown["state"]) == ("Anotado", "done")

        # Buttons, answered by him and seen by who asked.
        authority = {"requester_id": "owner", "requester_name": "Guilherme", "chat_type": "dm", "approvers": []}
        for number, label, expected in ((1, "Publicar", "Publicar (Recommended)"), (2, "Outra resposta", None)):
            choices = ["Publicar (Recommended)", "Ainda não"]
            entry = clarify_gateway.register(f"c{number}", "session", "Posso?", choices, authority=authority)
            card = ClarifyCard("session", f"c{number}", tuple(choices), False)
            assert (await transport.send(Outbound("notas", f"Posso?\n{t('gateway.clarify.skip_hint')}", payload=card))).success
            shown = await last()
            question = shown["question"]
            assert shown["text"] == "Posso?", shown
            assert [option["style"] for option in question["options"]] == ["primary", None, None]
            option = next(option for option in question["options"] if option["label"] == label)
            answer = await owner.post(f"/api/v1/questions/{question['id']}/answer", json={"option_id": option["id"]})
            assert answer.status_code == 204, answer.text

            async def settled():
                return entry.response == expected if expected else entry.awaiting_text
            await until(settled)

        # Several choices are answered by writing, and Lifeboard is told that Hermes waits.
        bodies, request = [], transport._request

        async def follow(method, path, **options):
            if path == "/api/v1/assistant/messages":
                bodies.append(options["json"])
            return await request(method, path, **options)

        transport._request = follow
        entry = clarify_gateway.register("c4", "session", "Quais?", ["Pão", "Leite"], authority=authority)
        await transport.send(Outbound("notas", "Quais?", payload=ClarifyCard("session", "c4", ("Pão", "Leite"), True)))
        await transport.send(Outbound("notas", "Oi"))
        transport._request = request
        assert [body.get("waiting") for body in bodies] == [True, None], bodies
        assert entry.awaiting_text

        # What Hermes says about its own skills after an answer isn't worth a notification. The
        # rest is, even marked as interim, because an answer can come like that.
        bodies.clear()
        transport._request = follow
        review = t("display.review.summary_callback", summary="Skill 'notas' patched")
        for text, interim in ((review, True), (review, False), ("Anotado", True)):
            await transport.send(Outbound("notas", text, interim=interim))
        transport._request = request
        assert [body.get("quiet") for body in bodies] == [True, None, None], bodies

        # Someone else's question can't be answered from here.
        entry = clarify_gateway.register("c3", "session", "Posso?", ["Sim"], authority={**authority, "requester_id": "someone"})
        await transport.send(Outbound("notas", "Posso?", payload=ClarifyCard("session", "c3", ("Sim",), False)))
        question = (await last())["question"]
        await owner.post(f"/api/v1/questions/{question['id']}/answer", json={"option_id": question["options"][0]["id"]})

        async def refused():
            return "nada foi feito" in (await last())["text"]
        await until(refused)
        assert entry.response is None

        # Files aren't lost in silence.
        await transport.send(Outbound("notas", "", payload=Media("document", "/tmp/relatorio.pdf")))
        assert "relatorio.pdf" in (await last())["text"]

        await transport.processing_finished("notas", None, "success")
        assert not next(channel for channel in (await feed())["channels"]["saved"] if channel["name"] == "Notas")["working"]
        missing = await transport.send(Outbound("nada", "Oi"))
        assert not missing.success and missing.permanent
        assert not failures, failures
        await transport.disconnect()
    print("adapter ok")


asyncio.run(main())
