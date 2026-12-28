"""Runs the adapter with the real Hermes against a Lifeboard that is running.

LIFEBOARD_TEST_URL and LIFEBOARD_CHAT_TOKEN say which. It needs a channel "notas"
and a made-up owner, "dona@example.com". Never run it against the one in use.
"""

import asyncio
import io
import json
import logging
import os
import shutil
import sys
import uuid
from pathlib import Path
from urllib.parse import quote

import httpx
from PIL import ExifTags, Image

URL = os.environ["LIFEBOARD_TEST_URL"]
CURSOR = " \u2589"

# A Hermes of its own, with the plugin installed the way it is in the real one.
HOME = Path(os.environ["HERMES_HOME"])
assert not (HOME / "config.yaml").exists(), "HERMES_HOME has to be an empty directory"
shutil.copytree(Path(__file__).parent, HOME / "plugins/lifeboard", ignore=shutil.ignore_patterns("test_*", "__pycache__"))
(HOME / "config.yaml").write_text(json.dumps({
    "plugins": {"enabled": ["lifeboard", "estufa"]},
    "streaming": {"enabled": True},
    "platforms": {"lifeboard": {"enabled": True, "extra": {"url": URL, "channel_prompts": {"notas": "Regras de notas"}, "action_command": str(HOME / "fazer")}}},
}))
# What runs when he taps a suggestion. Some of them wait for a file, to end when the test wants, and
# one doesn't want to end.
(HOME / "fazer").write_text("""#!/bin/sh
cd "$(dirname "$0")"
echo "$# $1" >> feitas
case "$1" in
  luz) echo "Primeira linha"; printf '\\033[1;32mTarefa criada\\033[0m em\\tFinanças\\n\\n  \\n'; echo "Um aviso" >&2 ;;
  agua) echo "Quase"; echo "A nota mudou agora há pouco" >&2; [ -e consertada ] || exit 3; echo "Agora foi" ;;
  gas) echo "Só na saída normal"; exit 1 ;;
  muda-*) exit "${1#muda-}" ;;
  longa) head -c 200000 /dev/zero | tr '\\0' x; echo; head -c 3000 /dev/zero | tr '\\0' y ;;
  espera-*) while [ ! -e "$1" ]; do sleep 0.05; done; echo "Terminada $1" ;;
  presa) trap '' TERM; sh -c 'trap "" TERM; echo $$ > filha; sleep 20; sleep 20' & echo $$ > presa; wait; sleep 20; sleep 20 ;;
esac
""")
(HOME / "fazer").chmod(0o700)


def write_skill(name, description):
    file = HOME / "skills/casa" / name / "SKILL.md"
    file.parent.mkdir(parents=True)
    file.write_text(f"---\nname: {name}\ndescription: {description}\n---\nInvented.\n")


# Longer than what Discord takes, to be sure that its name isn't cut.
LONG = "regar-as-plantas-da-varanda-e-da-estufa"
write_skill("regar-plantas", "Rega as plantas da varanda.")
write_skill(LONG, "Rega tudo.")
# Hermes answers these names itself.
write_skill("status", "Never offered as a skill.")
(HOME / "skill-bundles").mkdir()
(HOME / "skill-bundles/jardim.yaml").write_text("name: jardim\ndescription: Cuida do jardim.\nskills: [regar-plantas]\n")
(HOME / "skill-bundles/topic.yaml").write_text("name: topic\nskills: [regar-plantas]\n")
(HOME / "plugins/estufa").mkdir()
(HOME / "plugins/estufa/plugin.yaml").write_text("name: estufa\nversion: 1.0.0\ndescription: Invented.\n")
(HOME / "plugins/estufa/__init__.py").write_text(
    "def register(ctx):\n    ctx.register_command('estufa', lambda text: 'ok', description='Abre a estufa', args_hint='<horas>')\n")

from agent.i18n import t
from agent.skill_bundles import resolve_bundle_command_key
from agent.skill_commands import resolve_skill_command_key
from approval import clarify_gateway
from gateway.config import Platform, load_gateway_config
from gateway.platform_adapter import ClarifyCard, Media, Outbound
from gateway.platform_registry import platform_registry
from gateway.platforms import base
from gateway.session_ingress_media import capture_native_media
from hermes_cli.commands import COMMAND_REGISTRY, is_gateway_known_command
from hermes_cli.plugins import discover_plugins

OWNER = {"Tailscale-User-Login": "dona@example.com", "X-Lifeboard": "1"}


async def until(check, seconds=10):
    for _ in range(int(seconds / 0.05)):
        found = await check()
        if found:
            return found
        await asyncio.sleep(0.05)
    raise AssertionError("Timed out")


def camera_photo():
    """18 megapixels, as a camera makes them, from a place that doesn't exist."""
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = 6
    exif.get_ifd(ExifTags.IFD.GPSInfo).update({1: "S", 2: (12.0, 34.0, 56.0), 3: "W", 4: (65.0, 43.0, 21.0)})
    Image.effect_noise((5184, 3456), 40).convert("RGB").save(file := io.BytesIO(), "JPEG", quality=92, exif=exif)
    return file.getvalue()


def location_in(content):
    return Image.open(io.BytesIO(content)).getexif().get_ifd(ExifTags.IFD.GPSInfo).get(2)


async def check_files(transport, plugin, adapter, owner, channel, last, received):
    """Files go both ways without being changed, and one that fails doesn't take the rest with it."""
    received.clear()
    original = camera_photo()
    assert len(original) > 5_000_000 and location_in(original) == (12.0, 34.0, 56.0)

    async def arrived(count):
        async def enough():
            return len(received) >= count
        await until(enough)
        return received[count - 1]

    async def say(text, *files):
        keys = [str(uuid.uuid4()) for _ in files]
        for key, (name, content) in zip(keys, files):
            answer = await owner.put(f"/api/v1/attachments/{key}", content=content, headers={"X-File-Name": quote(name)})
            assert answer.status_code == 201, answer.text
        answer = await owner.post(f"/api/v1/channels/{channel}/messages", json={"text": text, "key": str(uuid.uuid4()), "attachments": keys})
        assert answer.status_code == 201, answer.text

    async def original_of(file):
        return (await owner.get(f"/api/v1/attachments/{file['id']}/original")).content

    # From the device to the path that Hermes gets, and to the one that it gives to the model.
    await say("", ("IMG_1301.jpeg", original))
    message = await arrived(1)
    assert (message.kind, message.text, message.media[0].mime_type) == ("photo", "", "image/jpeg"), message
    path = Path(message.media[0].path)
    assert path.is_relative_to(HOME) and path.suffix == ".jpeg" and path.read_bytes() == original
    assert location_in(path.read_bytes()) == (12.0, 34.0, 56.0)
    assert Path(capture_native_media([str(path)])[0]["path"]).read_bytes() == original

    # What each one is called, and the name of what isn't a photo.
    video, sound, heic = b"\0\0\0\x18ftypmp42\0\0\0\0mp42isom", b"ID3\x04\0\0\0\0\0\0made up", b"\0\0\0\x18ftypheic\0\0\0\0mif1heic"
    report, drawing = b"%PDF-1.4 made up", b"<svg xmlns='http://www.w3.org/2000/svg'/>"
    count = 1
    for files, kind, suffixes in (
        ([("a.mov", video)], "video", [".mov"]), ([("a.mp3", sound)], "audio", [".mp3"]), ([("a.heic", heic)], "photo", [".heic"]),
        ([("Relatório.pdf", report)], "document", ["_Relatório.pdf"]), ([("a.svg", drawing)], "document", ["_a.svg"]),
        ([("a.jpg", original), ("b.pdf", report)], "document", [".jpg", "_b.pdf"])):
        await say("Olha", *files)
        count += 1
        message = await arrived(count)
        assert (message.kind, message.text) == (kind, "Olha"), message
        for file, (_, content), suffix in zip(message.media, files, suffixes, strict=True):
            assert file.path.endswith(suffix) and Path(file.path).read_bytes() == content, file
    await say("/anota", ("b.pdf", report))
    count += 1
    message = await arrived(count)
    assert (message.kind, message.text, len(message.media)) == ("command", "/anota", 1), message

    # One that can't be opened, because it is gone or too much for Hermes, becomes a note.
    stream, limit = transport.client.stream, base.get_inbound_media_max_bytes
    broken = []

    def lose_first(method, path, **options):
        broken.append(path)
        return stream(method, "/api/v1/assistant/attachments/0" if path == broken[0] else path, **options)

    transport.client.stream = lose_first
    await say("Olha", ("sumiu.pdf", report), ("b.pdf", report))
    count += 1
    message = await arrived(count)
    transport.client.stream = stream
    assert message.text == "Olha\n\n(O arquivo sumiu.pdf não pôde ser aberto.)" and len(message.media) == 1, message
    base.get_inbound_media_max_bytes = lambda: len(report) + 5
    await say("", ("a.pdf", report), ("b.pdf", report))
    count += 1
    message = await arrived(count)
    base.get_inbound_media_max_bytes = limit
    assert message.text == "(O arquivo b.pdf não pôde ser aberto.)" and len(message.media) == 1, message
    await say("Só texto")
    count += 1
    assert ((await arrived(count)).text, received[-1].kind, received[-1].media) == ("Só texto", "text", ())

    # When Lifeboard stops in the middle, the message comes again, whole and once.
    stopped = []

    def stop_once(method, path, **options):
        if len(stopped) < 2:
            stopped.append(path)
            raise httpx.ReadError("Stopped") if len(stopped) == 1 else httpx.ConnectError("Lifeboard stopped")
        return stream(method, path, **options)

    transport.client.stream = stop_once
    await say("De novo", ("b.pdf", report))
    count += 1
    message = await arrived(count)
    transport.client.stream = stream
    assert (message.text, len(message.media)) == ("De novo", 1), message
    await asyncio.sleep(1)
    assert len(received) == count, [message.text for message in received]

    # What Hermes sends, each file with its text.
    folder = HOME / "enviados"
    folder.mkdir()
    for name, content in (("foto.jpg", original), ("video.mp4", video), ("som.mp3", sound), ("Relatório \"final\".pdf", report), ("vazio.txt", b"")):
        (folder / name).write_bytes(content)
    for kind, name, shown_as in (("image", "foto.jpg", "photo"), ("video", "video.mp4", "video"), ("voice", "som.mp3", "audio"), ("document", "Relatório \"final\".pdf", "file")):
        receipt = await transport.send(Outbound("notas", "Aqui está", payload=Media(kind, str(folder / name))))
        shown = await last()
        file = shown["attachments"][0]
        assert receipt.success and receipt.message_id == str(shown["id"]), receipt
        assert (shown["text"], shown["state"], file["kind"], file["name"]) == ("Aqui está", "done", shown_as, name), shown
        assert await original_of(file) == (folder / name).read_bytes()
    await transport.send(Outbound("notas", "", payload=Media("document", str(folder / "video.mp4"), "Praia.mp4")))
    assert (await last())["attachments"][0]["name"] == "Praia.mp4"
    # The way the gateway asks for it.
    assert (await adapter.send_image_file(chat_id="notas", image_path=str(folder / "foto.jpg"))).success
    assert (await last())["attachments"][0]["digest"]

    # An address is downloaded, or sent as it is when it can't be.
    download = base.cache_image_from_url

    async def downloaded(url, ext=".jpg", retries=2):
        return str(folder / "foto.jpg")

    base.cache_image_from_url = downloaded
    receipt = await transport.send(Outbound("notas", "Achei", payload=Media("image_url", "https://example.com/a/casa%20azul.jpg?b=1")))
    base.cache_image_from_url = download
    shown = await last()
    assert receipt.success and not receipt.link_fallback and (shown["text"], shown["attachments"][0]["name"]) == ("Achei", "casa azul.jpg"), shown
    receipt = await transport.send(Outbound("notas", "Achei", payload=Media("animation_url", "http://127.0.0.1:9/a.gif")))
    shown = await last()
    assert receipt.success and receipt.link_fallback and (shown["text"], shown["attachments"]) == ("Achei\n\nhttp://127.0.0.1:9/a.gif", []), shown

    # One that Lifeboard won't take leaves its text and a sentence, and isn't tried again.
    with (folder / "filme.mp4").open("wb") as file:
        file.truncate(plugin.LARGEST + 1)
    for name, reason in (("filme.mp4", "passa do limite de 100 MB"), ("vazio.txt", "está vazio"), ("nada.pdf", "não pôde ser lido")):
        receipt = await transport.send(Outbound("notas", "Aqui está", payload=Media("document", str(folder / name))))
        shown = await last()
        assert not receipt.success and receipt.permanent and receipt.delivered_ids == (str(shown["id"]),), receipt
        assert (shown["text"], shown["attachments"]) == (f"Aqui está\n\n(O arquivo {name} ficou de fora: {reason}.)", []), shown
    request, sent = transport._request, []

    def answering(*answers):
        """What happens to each request, before or after Lifeboard gets it. Then all is well."""
        left = list(answers)
        sent.clear()

        async def follow(method, path, **options):
            sent.append((method, path))
            answer = left.pop(0) if left else None
            if isinstance(answer, int):
                raise httpx.HTTPStatusError("", request=httpx.Request(method, URL), response=httpx.Response(answer))
            result = await request(method, path, **options) if not isinstance(answer, httpx.ConnectError) else None
            if answer:
                raise answer
            return result
        transport._request = follow

    photo = Outbound("notas", "Aqui está", payload=Media("image", str(folder / "foto.jpg")))
    answering(507)
    receipt = await transport.send(photo)
    assert receipt.permanent and "falta espaço" in (await last())["text"], receipt

    # The answer was lost after Lifeboard stored it: the same key again, and one message.
    before = (await last())["id"]
    answering(httpx.ReadTimeout(""))
    receipt = await transport.send(photo)
    assert receipt.success and sent[0] == sent[1] and len(sent) == 3, sent
    assert int(receipt.message_id) == before + 1

    # Nothing shows before the message, so all of it can be sent again. After that, nobody knows.
    answering(httpx.ConnectError(""), httpx.ConnectError(""))
    receipt = await transport.send(photo)
    assert (receipt.success, receipt.never_sent, receipt.uncertain, receipt.permanent) == (False, True, False, False), receipt
    assert (await last())["id"] == before + 1
    answering(None, httpx.ReadTimeout(""))
    receipt = await transport.send(photo)
    assert (receipt.success, receipt.never_sent, receipt.uncertain) == (False, False, True), receipt
    transport._request = request
    assert "MEDIA:/" in plugin.HINT


async def check_commands(transport, plugin, feed, lose_connection):
    """The list of Hermes reaches Lifeboard, and again only when it changes."""
    sent, looked, warnings, answers = [], [], [], []
    request, available = transport._request, plugin.available_commands

    async def follow(method, path, **options):
        if path == "/api/v1/assistant/commands":
            sent.append(options["json"]["commands"])
            if answers:
                raise httpx.HTTPStatusError("", request=httpx.Request(method, URL), response=httpx.Response(answers[0]))
        return await request(method, path, **options)

    def look():
        looked.append(1)
        return available()

    async def looked_again():
        count = len(looked)

        async def enough():
            return len(looked) >= count + 3
        await until(enough)

    async def shown():
        return {command["name"]: command for command in (await feed())["commands"]["saved"]}

    def reached(name):
        async def there():
            commands = await shown()
            return commands if name in commands else None
        return until(there)

    commands = await reached("regar-plantas")
    here = {command.name: command for command in COMMAND_REGISTRY if not command.cli_only}
    assert {"restart", "status", "new"} <= set(here) - {"start", "topic"} <= set(commands), set(here) - set(commands)
    assert not {"start", "topic", "clear", "quit"} & set(commands), "Not for this platform"
    new = commands["new"]
    assert (new["kind"], new["hint"], new["description"], new["aliases"]) == ("command", here["new"].args_hint, here["new"].describe(), ["reset"]), new
    assert "reset" not in commands
    skill = commands["regar-plantas"]
    assert (skill["kind"], skill["description"], skill["hint"]) == ("skill", "Rega as plantas da varanda.", ""), skill
    assert (commands["status"]["kind"], commands["jardim"]["kind"], commands[LONG]["kind"]) == ("command", "skill", "skill")
    assert (commands["estufa"]["kind"], commands["estufa"]["hint"]) == ("command", "<horas>")
    # Each of them is found by what the gateway asks when it is typed.
    for name in commands:
        assert is_gateway_known_command(name) or resolve_bundle_command_key(name) or resolve_skill_command_key(name), name

    plugin.logger.addHandler(handler := logging.Handler())
    handler.emit = lambda record: warnings.append(record.getMessage())
    transport._request, plugin.available_commands = follow, look
    await looked_again()
    assert not sent, "Sent again without a change"

    write_skill("podar-roseira", "Poda a roseira.")
    after = await reached("podar-roseira")
    assert len(sent) == 1
    assert {name: command["id"] for name, command in after.items() if name in commands} == {name: command["id"] for name, command in commands.items()}

    # When the connection comes back, Lifeboard may be another one.
    await lose_connection()

    async def told():
        return len(sent) == 2
    await until(told)
    warnings.clear()

    # An older Lifeboard doesn't have where to put it.
    answers.append(404)
    write_skill("colher-tomates", "Colhe os tomates.")

    async def refused():
        return len(sent) == 3
    await until(refused)
    await looked_again()
    assert (len(sent), warnings) == (3, [])

    # One that fails is tried again, and logged once.
    answers[0] = 500
    write_skill("adubar-horta", "Aduba a horta.")

    async def tried():
        return len(sent) >= 6
    await until(tried)
    assert len(warnings) == 1, warnings
    answers.clear()
    await reached("adubar-horta")

    # So does a Hermes that changed. The rest goes on: see what comes after this.
    warnings.clear()

    def broken():
        looked.append(1)
        raise ImportError("Hermes changed")

    plugin.available_commands = broken
    await looked_again()
    assert len(warnings) == 1, warnings
    transport._request = request
    plugin.logger.removeHandler(handler)


def alive(name):
    try:
        os.kill(int((HOME / name).read_text()), 0)
    except ProcessLookupError:
        return False
    return True


async def check_actions(transport, plugin, owner, channel, feed, received, restart):
    """What he taps in a suggestion runs once, by itself, and he always gets to know how it ended."""
    received.clear()
    logged, told = [], []
    request = transport._request
    plugin.logger.addHandler(handler := logging.Handler())
    handler.emit = lambda record: logged.append(record.getMessage())
    level = plugin.logger.level
    plugin.logger.setLevel(logging.DEBUG)

    async def follow(method, path, **options):
        if "/questions/action:" in path or method == "POST" and path.endswith("inbox"):
            told.append((path.rsplit(":")[-1], options["json"].get("outcome", options["json"].get("running"))))
        return await request(method, path, **options)

    transport._request = follow

    def runs(name):
        return (HOME / "feitas").read_text().splitlines().count(f"1 {name}") if (HOME / "feitas").exists() else 0

    async def suggest(*names, value=None):
        questions = [{"key": f"action:{name}", "text": f"Fazer {name}", "options": [{"label": "Fazer", "value": value or name}]} for name in names]
        await request("POST", plugin.MESSAGES, json={"channel": "notas", "text": "", "questions": questions})

    async def shown(name):
        return next(question for message in (await feed())["messages"]["saved"] for question in message["questions"] if question["text"] == f"Fazer {name}")

    async def tap(name):
        question = await shown(name)
        answer = await owner.post(f"/api/v1/questions/{question['id']}/answer", json={"option_id": question["options"][0]["id"]})
        assert answer.status_code == 204, answer.text

    async def became(name, outcome, seconds=10):
        async def there():
            question = await shown(name)
            return question if question["outcome"] == outcome else None
        question = await until(there, seconds)
        assert question["open"] == (outcome == "failed"), question
        return question["result"]

    async def true(check, seconds=10):
        async def look():
            return check()
        await until(look, seconds)

    # Done, with the last line, clean.
    await suggest("luz", "agua", "gas", "muda-0", "muda-7", "longa")
    await tap("luz")
    assert await became("luz", "done") == "Tarefa criada em Finanças"
    assert told == [("luz", "running"), ("luz", "done")], told

    # Failed, and then done.
    await tap("agua")
    assert await became("agua", "failed") == "A nota mudou agora há pouco"
    (HOME / "consertada").touch()
    await tap("agua")
    assert await became("agua", "done") == "Agora foi"
    assert runs("agua") == 2

    for name, outcome, expected in (("gas", "failed", "Só na saída normal"), ("muda-0", "done", plugin.DONE), ("muda-7", "failed", plugin.NO_REASON)):
        await tap(name)
        assert await became(name, outcome) == expected
    await tap("longa")
    result = await became("longa", "done")
    assert len(result) == plugin.LONGEST_RESULT and set(result[:-1]) == {"y"}, len(result)

    # One at a time, in order, while messages and stops go on arriving.
    await suggest("espera-1", "espera-2")
    await tap("espera-1")
    await became("espera-1", "running")
    await tap("espera-2")
    await true(lambda: "action:espera-2" in transport.actions)
    for path, body in (("messages", {"text": "Oi", "key": str(uuid.uuid4())}), ("stop", None)):
        await owner.post(f"/api/v1/channels/{channel}/{path}", json=body)
    await true(lambda: {message.text for message in received} == {"Oi", "/stop"}, 3)
    assert (await shown("espera-2"))["outcome"] is None and runs("espera-2") == 0
    (HOME / "espera-2").touch()
    (HOME / "espera-1").touch()
    assert await became("espera-2", "done") == "Terminada espera-2"
    assert [outcome for name, outcome in told if name == "espera-1"] == ["running", "done"]
    assert told[-4:] == [("espera-1", "running"), ("espera-1", "done"), ("espera-2", "running"), ("espera-2", "done")], told

    # The same answer again, because the confirmation was lost, or for any other reason.
    lost = []

    async def lose_confirmation(method, path, **options):
        if method == "PUT" and path.endswith("inbox") and not lost:
            lost.append(path)
            raise httpx.ReadTimeout("")
        return await follow(method, path, **options)

    transport._request = lose_confirmation
    await suggest("espera-3")
    await tap("espera-3")
    await became("espera-3", "running")
    await true(lambda: ("inbox", ["action:espera-3"]) in [(name.rsplit("/")[-1], outcome) for name, outcome in told])
    again = {"messages": [], "stops": [], "answers": [{"key": "action:espera-3", "channel": "notas", "value": "espera-3"}]}
    for _ in range(2):
        await transport._take(dict(again), None)
    (HOME / "espera-3").touch()
    await became("espera-3", "done")
    await asyncio.sleep(0.5)
    assert lost and runs("espera-3") == 1 and not transport.actions

    # Lifeboard isn't there when it ends.
    down, tries = True, []

    async def stopped(method, path, **options):
        if down:
            tries.append((method, path))
            raise httpx.ConnectError("Lifeboard stopped")
        return await follow(method, path, **options)

    transport._request = follow
    await suggest("espera-4", "espera-5")
    await tap("espera-4")
    await became("espera-4", "running")
    await tap("espera-5")
    await true(lambda: "action:espera-5" in transport.actions)
    transport._request = stopped
    # Ends the request that is waiting for news.
    await owner.post(f"/api/v1/channels/{channel}/stop")
    (HOME / "espera-5").touch()
    (HOME / "espera-4").touch()
    await true(lambda: sum(method == "PATCH" for method, _ in tries) >= 2 and ("POST", "/api/v1/assistant/inbox") in tries)
    assert (await shown("espera-4"))["outcome"] == "running"
    told.clear()
    down = False
    assert await became("espera-4", "done", 15) == "Terminada espera-4"
    assert await became("espera-5", "done", 15) == "Terminada espera-5"
    assert runs("espera-4") == runs("espera-5") == 1, told
    await true(lambda: any(name.endswith("inbox") for name, _ in told))

    # The failure arrived but its answer was lost, and he taps again before it is told again.
    lost.clear()

    async def lose_answer(method, path, **options):
        answer = await follow(method, path, **options)
        if method == "PATCH" and options["json"].get("outcome") == "failed" and not lost:
            lost.append(path)
            raise httpx.ReadTimeout("")
        return answer

    (HOME / "consertada").unlink()
    transport._request = lose_answer
    await request("POST", plugin.MESSAGES, json={"channel": "notas", "text": "", "questions": [
        {"key": "action:outra", "text": "Fazer outra", "options": [{"label": "Fazer", "value": "agua"}]}]})
    told.clear()
    await tap("outra")
    await became("outra", "failed")
    (HOME / "consertada").touch()
    await tap("outra")
    assert await became("outra", "done") == "Agora foi"
    assert [outcome for name, outcome in told if name == "outra"] == ["running", "failed", "running", "done"], told
    transport._request = follow

    # It fails while a message that came with it is still being opened, and he taps again.
    opened, held, waits = transport._open, True, []

    async def hold(method, path, **options):
        while method == "GET" and held:
            waits.append(path)
            await asyncio.sleep(0.05)
        return await follow(method, path, **options)

    async def open_slowly(message):
        await became("gas-2", "failed")
        await tap("gas-2")
        return await opened(message)

    transport._request, transport._open = hold, open_slowly
    await suggest("gas-2", value="gas")
    await owner.post(f"/api/v1/channels/{channel}/stop")
    await true(lambda: waits)
    await tap("gas-2")
    await owner.post(f"/api/v1/channels/{channel}/messages", json={"text": "Junto", "key": str(uuid.uuid4())})
    count, held = runs("gas"), False
    await true(lambda: received[-1].text == "Junto" and runs("gas") == count + 2)
    await became("gas-2", "failed")
    transport._request, transport._open = follow, opened

    # Never run: nothing to run it with, a name that isn't one, and one that Lifeboard doesn't have.
    command = transport.extra["action_command"]
    count = len((HOME / "feitas").read_text().splitlines())
    for name, value, setting, expected in (
        ("a", None, None, plugin.NOT_SET), ("b", None, str(HOME / "nada"), plugin.NOT_FOUND), ("c", "luz; ls", command, plugin.BAD_NAME),
        ("d", "../luz", command, plugin.BAD_NAME), ("e", "luz\n", command, plugin.BAD_NAME)):
        transport.extra["action_command"] = setting
        await suggest(name, value=value)
        await tap(name)
        assert await became(name, "failed") == expected, name
    transport.extra["action_command"] = command
    transport._line_up({"key": "action:sumiu", "value": "luz"})
    await true(lambda: not transport.actions)
    assert len((HOME / "feitas").read_text().splitlines()) == count

    # One that never ends is ended, with what it started, even if it doesn't want to.
    longest, plugin.LONGEST_ACTION, plugin.GRACE = plugin.LONGEST_ACTION, 0.5, 0.3
    await suggest("presa")
    await tap("presa")
    assert await became("presa", "failed") == plugin.TOO_LONG
    assert not alive("presa") and not alive("filha")
    plugin.LONGEST_ACTION = longest

    # He never sees the message of the questions that aren't valid anymore, and the log only has codes.
    assert not any("nada foi feito" in message["text"] for message in (await feed())["messages"]["saved"][-30:])
    assert any("exit code 3" in line for line in logged), logged
    for words in ("Tarefa criada", "A nota mudou", "Agora foi", "Terminada", "yyy"):
        assert not any(words in line for line in logged), logged

    # Hermes restarts in the middle: nothing is left running, and it isn't tried again by itself.
    for file in ("presa", "filha"):
        (HOME / file).unlink()
    await suggest("de-novo", "na-fila", value="presa")
    await suggest("aberta")
    await tap("de-novo")
    await became("de-novo", "running")
    await true(lambda: (HOME / "filha").exists() and (HOME / "filha").read_text())
    await tap("na-fila")
    await true(lambda: "action:na-fila" in transport.actions)
    transport._request = request
    count = runs("presa")
    await restart()
    assert not alive("presa") and not alive("filha")
    for name in ("de-novo", "na-fila"):
        assert "reiniciou no meio" in await became(name, "failed")
    assert (await shown("aberta"))["open"]
    await asyncio.sleep(0.5)
    assert runs("presa") == count
    await tap("aberta")
    await became("aberta", "done")
    plugin.logger.removeHandler(handler)
    plugin.logger.setLevel(level)


async def main():
    discover_plugins()
    platform = load_gateway_config().platforms[Platform("lifeboard")]
    assert platform.enabled
    factory = platform_registry.get("lifeboard").adapter_factory
    adapter = factory(platform)
    # Hermes found everything that the transport can do.
    assert type(adapter).__name__ == "CardEditDeleteTypingProcessingAdapter", type(adapter).__name__
    transport = factory.create(platform)
    plugin = sys.modules[type(transport).__module__]
    plugin.LOOK_AGAIN = 0.2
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

        async def lose_connection():
            request, lost = transport._request, []

            async def lose_once(method, path, **options):
                if method == "GET" and not lost:
                    lost.append(path)
                    raise httpx.ConnectError("Lifeboard stopped")
                return await request(method, path, **options)
            transport._request = lose_once
            # Ends the request that is waiting for news.
            await owner.post(f"/api/v1/channels/{channel['id']}/stop")

            async def happened():
                return lost
            await until(happened)
            transport._request = request

        await check_commands(transport, plugin, feed, lose_connection)
        received.clear()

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
            question = shown["questions"][0]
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
        question = (await last())["questions"][0]
        await owner.post(f"/api/v1/questions/{question['id']}/answer", json={"option_id": question["options"][0]["id"]})

        async def refused():
            return "nada foi feito" in (await last())["text"]
        await until(refused)
        assert entry.response is None

        await check_files(transport, plugin, adapter, owner, channel["id"], last, received)

        await transport.processing_finished("notas", None, "success")
        assert not next(channel for channel in (await feed())["channels"]["saved"] if channel["name"] == "Notas")["working"]
        missing = await transport.send(Outbound("nada", "Oi"))
        assert not missing.success and missing.permanent

        others = asyncio.all_tasks()

        async def restart():
            nonlocal transport
            before = {transport.listener, transport.teller, transport.runner}
            await transport.disconnect()
            assert all(task.done() for task in before) and asyncio.all_tasks() <= others - before, asyncio.all_tasks()
            transport = factory.create(platform)
            assert await transport.connect(dispatch, report_failure=report_failure, is_reconnect=False)

        await check_actions(transport, plugin, owner, channel["id"], feed, received, restart)
        assert not failures, failures
        await transport.disconnect()
    print("adapter ok")


asyncio.run(main())
