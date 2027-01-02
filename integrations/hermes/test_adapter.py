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
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path
from urllib.parse import quote

import httpx
from PIL import ExifTags, Image

URL = os.environ["LIFEBOARD_TEST_URL"]
CURSOR = " \u2589"

# A Hermes of its own, with the plugin installed the way it is in the real one.
HOME = Path(os.environ["HERMES_HOME"]).resolve()
assert not (HOME / "config.yaml").exists(), "HERMES_HOME has to be an empty directory"
# Without this the import of the gateway can start this file again, to update Hermes.
os.environ |= {"HERMES_HOME": str(HOME), "HERMES_DISABLE_LAZY_INSTALLS": "1"}
shutil.copytree(Path(__file__).parent, HOME / "plugins/lifeboard", ignore=shutil.ignore_patterns("test_*", "__pycache__"))
# As the README says.
ROUTE = {"name": "lifeboard-temporary", "platform": "lifeboard", "user_id": "temporary", "profile": "temporary"}
(HOME / "config.yaml").write_text(json.dumps({
    "plugins": {"enabled": ["lifeboard", "estufa"]},
    "streaming": {"enabled": True},
    "gateway": {"multiplex_profiles": True, "profile_routes": [ROUTE]},
    "platforms": {"lifeboard": {"enabled": True, "extra": {"url": URL, "channel_prompts": {"notas": "Regras de notas"}, "action_command": str(HOME / "fazer")}}},
    # Hermes itself runs, with these in the place of the services.
    "tts": {"provider": "papagaio", "providers": {"papagaio": {"type": "command", "command": f"{HOME}/falar {{input_path}} {{output_path}}"}}},
    "stt": {"provider": "ouvido", "providers": {"ouvido": {"type": "command", "command": f"{HOME}/ouvir {{output_path}}"}}},
}))
# Silence for two seconds, and then a tone for two more, whatever the text is.
TONE = HOME / "tom.mp3"
subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "aevalsrc='0.5*sin(2*PI*440*t)*gte(t,2)':d=4", str(TONE)], check=True)
(HOME / "falar").write_text("""#!/bin/sh
cd "$(dirname "$0")"
{ cat "$1"; echo; } >> faladas
case "$(cat "$1")" in
  *Falha*) exit 1 ;;
  *Demora*) while [ ! -e falem ]; do sleep 0.05; done ;;
esac
cp tom.mp3 "$2"
""")
# Hears what the test wrote, or waits, or fails.
(HOME / "ouvir").write_text("""#!/bin/sh
cd "$(dirname "$0")"
echo 1 >> ouvidas
while [ -e barulho ]; do sleep 0.05; done
[ -e surdo ] && exit 1
cat dito > "$1"
""")
for name in ("falar", "ouvir"):
    (HOME / name).chmod(0o700)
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

from gateway import run

# From a directory inside ~/.hermes, Hermes would find the real profiles. Not before the import, which needs the real one.
os.environ["HOME"] = str(HOME)

from agent import title_generator
from agent.i18n import t
from agent.secret_scope import get_secret
from agent.skill_bundles import resolve_bundle_command_key
from agent.skill_commands import resolve_skill_command_key
from approval import clarify_gateway
from gateway import run_inbound, run_inbound_transcription
from gateway.config import Platform, load_gateway_config
from gateway.platform_adapter import ApprovalCard, ClarifyCard, Media, Outbound
from gateway.platform_registry import platform_registry
from gateway.platforms import base
from gateway.session_ingress_media import capture_native_media
from hermes_cli.commands import COMMAND_REGISTRY, is_gateway_known_command
from hermes_cli.plugins import discover_plugins
from hermes_constants import get_default_hermes_root, get_hermes_home
from persistence.conversation.messages import NewMessage
from speech.transcription import transcriber
from tools import tts_tool

# No model is asked for anything here.
title_generator.generate_title = lambda text: None

assert get_default_hermes_root() == HOME, "Never the real profiles"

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


async def check_voices(transport, plugin, adapter, owner, channel, feed, received, restart):
    """What he says arrives as text, and what he hears is made once and never has what is covered."""
    received.clear()
    recordings = Path(__file__).parents[2] / "test/fixtures/voices"
    logged, request, pause = [], transport._request, plugin.PAUSE
    plugin.PAUSE = 0.1
    plugin.logger.addHandler(handler := logging.Handler())
    handler.emit = lambda record: logged.append(record.getMessage())
    level = plugin.logger.level
    plugin.logger.setLevel(logging.DEBUG)
    # The real one could look for a model on the internet.
    transcriber.transcribe_audio_local_fallback = lambda path, model=None: {"success": False, "error": "Made up"}

    def lines(name):
        return (HOME / name).read_text().splitlines() if (HOME / name).exists() else []

    async def true(check, seconds=10):
        async def look():
            return check()
        await until(look, seconds)

    async def post(path, body=None):
        answer = await owner.post(f"/api/v1/{path}", json=body)
        assert answer.status_code in (201, 204), answer.text
        return answer.json().get("id") if answer.content else None

    async def write(text):
        return await post(f"channels/{channel}/messages", {"text": text, "key": str(uuid.uuid4())})

    async def record(words, name="safari.mp4"):
        (HOME / "dito").write_text(words)
        key = str(uuid.uuid4())
        answer = await owner.put(f"/api/v1/attachments/{key}", content=(recordings / name).read_bytes(), headers={"X-File-Name": "voz", "X-Voice-Seconds": "1"})
        assert answer.status_code == 201, answer.text
        return await post(f"channels/{channel}/messages", {"text": "", "key": str(uuid.uuid4()), "attachments": [key]})

    async def shown(message_id):
        return next(message for message in (await feed())["messages"]["saved"] if message["id"] == int(message_id))

    async def transcript_of(message_id):
        return (await shown(message_id))["attachments"][0]["transcript"]

    def answering(*answers, only=""):
        """What happens to each request to some address, before Lifeboard gets it, or after it with ReadTimeout."""
        left = list(answers)

        async def follow(method, path, **options):
            answer = left.pop(0) if left and method == "PUT" and path.endswith(only) else None
            if isinstance(answer, int):
                raise httpx.HTTPStatusError("", request=httpx.Request(method, URL), response=httpx.Response(answer))
            result = await request(method, path, **options) if not isinstance(answer, httpx.ConnectError) else None
            if answer:
                raise answer
            return result
        transport._request = follow

    # The words are under his voice before the turn starts, which doesn't look for them again.
    for count, (name, mime_type, suffix) in enumerate((("safari.mp4", "audio/mp4", ".m4a"), ("chromium.webm", "audio/webm", ".webm")), 1):
        said = f"Regar as plantas {count}"
        message_id = await record(said, name)
        await true(lambda: len(received) == count)
        message = received[-1]
        assert (message.kind, message.text, message.message_id, message.media[0].mime_type) == ("voice", "", str(message_id), mime_type), message
        path = Path(message.media[0].path)
        assert path.suffix == suffix and path.read_bytes() == (recordings / name).read_bytes(), path
        assert await transcript_of(message_id) == said
        copy = shutil.copy(path, HOME / f"copia{suffix}")
        # Where the turn looks before it transcribes.
        assert run_inbound_transcription._take_gate_transcript(copy) == said and len(lines("ouvidas")) == count

    # Hermes repeats them in the conversation, as here, and that is left out. Once, and only that.
    source, adapter.transport, bodies = adapter.build_source(chat_id="notas", chat_name="Notas", chat_type="dm", user_id="owner"), transport, []
    echo = next(kind for kind in vars(run_inbound).values() if isinstance(kind, type) and "_echo_stt_transcripts" in vars(kind))._echo_stt_transcripts
    last_id = max(message["id"] for message in (await feed())["messages"]["saved"])

    async def written():
        return [message["text"] for message in (await feed())["messages"]["saved"] if message["id"] > last_id]

    assert await echo(None, adapter, source, ["Regar as plantas 2", "Regar as plantas 1"]) == 2
    assert await written() == [] and not transport.echoes
    assert await echo(None, adapter, source, ["Regar as plantas 2"]) == 1
    assert len(await written()) == 1 and "Regar as plantas 2" in (await written())[0]
    transport.echoes.append(("notas", "Oi"))
    repeated = t("gateway.voice.transcript_echo_short", text="Oi")
    for text in (f"{repeated} ", f"Você disse {repeated}", "Oi"):
        await transport.send(Outbound("notas", text))
    assert len(await written()) == 4 and not transport._is_echo("blog", repeated) and transport._is_echo("notas", repeated)
    for _ in range(100):
        transport.echoes.append(("notas", "Oi"))
    assert len(transport.echoes) == plugin.ECHOES
    transport.echoes.clear()

    # While it listens, a stop, a tap and an answer to hear don't wait, and Lifeboard knows that it is there.
    received.clear()
    answer_id = (await transport.send(Outbound("notas", "Pronto"))).message_id
    await request("POST", plugin.MESSAGES, json={"channel": "notas", "text": "", "questions": [
        {"key": "action:voz", "text": "Fazer voz", "options": [{"label": "Fazer", "value": "muda-0"}]}]})
    question = max((await feed())["messages"]["saved"], key=lambda message: message["id"])["questions"][0]
    asked = []

    async def count_requests(method, path, **options):
        asked.append((method, path))
        return await request(method, path, **options)

    (HOME / "barulho").touch()
    first = await write("Antes")
    voice = await record("Comprar pão")
    await true(lambda: len(lines("ouvidas")) == 3)
    transport._request = count_requests
    after = await write("Depois")
    await post(f"channels/{channel}/stop")
    await post(f"questions/{question['id']}/answer", {"option_id": question["options"][0]["id"]})
    await post(f"messages/{answer_id}/speech")
    await true(lambda: [message.text for message in received] == ["Antes", "/stop"] and "1 muda-0" in lines("feitas"))

    async def spoken():
        return any(file["kind"] == "voice" for file in (await shown(answer_id))["attachments"])
    await until(spoken)
    await true(lambda: asked.count(("GET", plugin.INBOX)) >= 3)
    assert [(await shown(message_id))["state"] for message_id in (first, voice, after)] == ["delivered", "waiting", "waiting"]
    assert await transcript_of(voice) is None
    (HOME / "barulho").unlink()
    await true(lambda: len(received) == 4)
    assert [(message.text, message.kind) for message in received[2:]] == [("", "voice"), ("Depois", "text")], received
    assert await transcript_of(voice) == run_inbound_transcription._take_gate_transcript(received[2].media[0].path) == "Comprar pão"
    transport._request = request

    # What can't be understood goes on, and he is told.
    received.clear()
    (HOME / "surdo").touch()
    deaf = await record("Nada")
    await true(lambda: received)
    assert (received[-1].kind, len(received[-1].media), await transcript_of(deaf)) == ("voice", 1, "")
    assert run_inbound_transcription._take_gate_transcript(received[-1].media[0].path) is None
    (HOME / "surdo").unlink()
    silent = await record("  ")
    await true(lambda: len(received) == 2)
    assert await transcript_of(silent) == ""
    download = transport._download

    async def lose(file):
        raise OSError("Lost")
    transport._download = lose
    lost = await record("Nada")
    await true(lambda: len(received) == 3)
    transport._download = download
    assert received[-1].text == "(O arquivo voz não pôde ser aberto.)" and await transcript_of(lost) == ""

    # Lifeboard stops in the middle, or doesn't know what this is.
    received.clear()
    transport.echoes.clear()
    answering(httpx.ConnectError(""), only="/transcript")
    again = await record("De novo")
    await true(lambda: received, 15)
    await asyncio.sleep(0.5)
    assert len(received) == 1 and await transcript_of(again) == "De novo" and len(transport.echoes) == 1
    answering(404, only="/transcript")
    await record("Versão antiga")
    await true(lambda: len(received) == 2)
    assert received[-1].kind == "voice" and len(transport.echoes) == 1
    transport._request = request

    # The wave, with a sound that starts silent and ends loud.
    def sound(expression):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"aevalsrc='{expression}':d=4:s=8000", str(HOME / "som.wav")], check=True)
        return plugin.wave_of(HOME / "som.wav")

    assert sound("0.9*sin(2*PI*440*t)*gte(t,2)") == sound("0.01*sin(2*PI*440*t)*gte(t,2)") == "0" * 32 + "f" * 32
    growing = sound("0.2*t*sin(2*PI*440*t)")
    assert list(growing) == sorted(growing) and (growing[0], growing[-1]) == ("0", "f"), growing
    assert sound("0") == "0" * 64

    async def voice_of(message_id, seconds=10):
        async def there():
            message = await shown(message_id)
            files = [file for file in message["attachments"] if file["kind"] == "voice"]
            return files if files and message["speech"] is None else None
        return (await until(there, seconds))[0]

    async def speech_became(message_id, speech):
        async def there():
            return (await shown(message_id))["speech"] == speech
        await until(there)

    async def turn(*texts, outcome="success", stop=False):
        """As Hermes does it: it says that it stopped typing before it sends the last text."""
        voice = await record("Me conta")
        await true(lambda: received and received[-1].message_id == str(voice))
        async def delivered():
            return (await shown(voice))["state"] == "delivered"
        await until(delivered)
        await transport.processing_started("notas", str(voice))
        for text in texts[:-1]:
            await transport.send(Outbound("notas", text, interim=True))
        if stop:
            await post(f"channels/{channel}/stop")
            await true(lambda: received[-1].text == "/stop")
            async def confirmed():
                return not (await request("GET", plugin.INBOX)).json()["stops"]
            await until(confirmed)
        await transport.typing("notas", False, thread_id=None)
        receipt = await transport.send(Outbound("notas", texts[-1]))
        await transport.processing_finished("notas", str(voice), outcome)
        await transport.typing("notas", False, thread_id=None)
        return int(receipt.message_id)

    # The end of a turn that he started by voice.
    before = lines("faladas")
    folders = set(Path(tempfile.gettempdir()).iterdir())
    answer_id = await turn("Vou procurar", "Achei **duas**. Quem é? ||Sirius||\n\n- [nota](https://example.com/a)")
    file = await voice_of(answer_id)
    assert (file["type"], file["name"], file["seconds"], len(file["wave"]), file["transcript"]) == ("audio/mp4", "resposta.m4a", 4, 64, None), file
    assert set(file["wave"][:30]) == {"0"} and set(file["wave"][34:62]) <= {"e", "f"}, file["wave"]
    heard = HOME / "ouvida.m4a"
    heard.write_bytes((await owner.get(f"/api/v1/attachments/{file['id']}/original")).content)
    codec = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", str(heard)], capture_output=True, check=True)
    assert codec.stdout.strip() == b"aac", codec.stdout
    said = " ".join(lines("faladas")[len(before):])
    assert "Achei duas" in said and "nota" in said and not any(sign in said for sign in ("Sirius", "▒", "|", "*", "procurar")), said
    await true(lambda: not transport.speeches)
    assert not {path for path in Path(tempfile.gettempdir()).iterdir() if path.is_dir()} - folders

    # Not when he stopped it, with the button or in any other way that ends it before its time.
    for options in ({"outcome": "cancelled"}, {"stop": True}):
        quiet = await turn("Parei", **options)
        assert (await shown(quiet))["speech"] is None, options
    # The next one is spoken again.
    await voice_of(await turn("Voltei"))

    # A failure is told, and he can ask again.
    broken = int((await transport.send(Outbound("notas", "Falha sempre"))).message_id)
    for _ in range(2):
        await post(f"messages/{broken}/speech")
        await speech_became(broken, "failed")
        await true(lambda: not transport.speeches)
    assert lines("faladas").count("Falha sempre") == 2
    make = tts_tool.text_to_speech_tool
    tts_tool.text_to_speech_tool = lambda text, output_path: json.dumps({"success": True, "file_path": "a.mp3", "file_paths": ["a.mp3", "b.mp3"]})
    await post(f"messages/{broken}/speech")
    await speech_became(broken, "failed")

    # Both services have the keys of his Hermes, although this is outside of a turn.
    (HOME / ".env").write_text("VOZ_API_KEY=inventada\n")
    hear, keys = transcriber.transcribe_audio, []

    def with_key(service):
        def run(*arguments, **options):
            keys.append(get_secret("VOZ_API_KEY"))
            return service(*arguments, **options)
        return run
    tts_tool.text_to_speech_tool, transcriber.transcribe_audio = with_key(make), with_key(hear)
    keyed = int((await transport.send(Outbound("notas", "Com a chave"))).message_id)
    await post(f"messages/{keyed}/speech")
    await true(lambda: len(keys) == 1 and not transport.speeches)
    count = len(received)
    await record("Com a chave também")
    await true(lambda: len(received) == count + 1)
    assert keys == ["inventada"] * 2, keys
    tts_tool.text_to_speech_tool, transcriber.transcribe_audio = make, hear

    # Without a wave it is still a voice.
    wave_of, plugin.wave_of = plugin.wave_of, lambda path: 1 / 0
    plain = int((await transport.send(Outbound("notas", "Sem desenho"))).message_id)
    await post(f"messages/{plain}/speech")
    file = await voice_of(plain)
    assert (file["wave"], file["seconds"]) == (None, 4), file
    plugin.wave_of = wave_of

    # It is made once, however many times the delivery fails, and it is one voice.
    for problems, address in (((httpx.ReadTimeout(""), 500, httpx.ConnectError("")), ""), ((500, httpx.ReadTimeout("")), "/speech")):
        text = f"Uma vez só {len(lines('faladas'))}"
        once = int((await transport.send(Outbound("notas", text))).message_id)
        await post(f"messages/{once}/speech")

        async def taken():
            return (await shown(once))["speech"] in ("making", None)
        await until(taken)
        answering(*problems, only=address)
        await voice_of(once, 20)
        await true(lambda: not transport.speeches)
        transport._request = request
        assert lines("faladas").count(text) == 1 and len((await shown(once))["attachments"]) == 1

    # One that never ends is given up. Messages go on arriving meanwhile.
    longest, plugin.LONGEST_SPEECH = plugin.LONGEST_SPEECH, 1
    slow = int((await transport.send(Outbound("notas", "Demora demais"))).message_id)
    await post(f"messages/{slow}/speech")
    await speech_became(slow, "making")
    received.clear()
    await write("Oi")
    await true(lambda: received, 0.9)
    await speech_became(slow, "failed")
    plugin.LONGEST_SPEECH = longest
    (HOME / "falem").touch()
    await true(lambda: not transport.speeches)

    # Hermes restarts in the middle of all of it. What he said comes again, and what he was going to hear failed.
    await asyncio.sleep(0.2)
    (HOME / "falem").unlink()
    slow, waiting = [int((await transport.send(Outbound("notas", text))).message_id) for text in ("Demora 1", "Demora 2")]
    for message_id in (slow, waiting):
        await post(f"messages/{message_id}/speech")
        await speech_became(message_id, "making")
    # Not when it was Lifeboard that stopped.
    await transport._start_over()
    assert [(await shown(message_id))["speech"] for message_id in (slow, waiting)] == ["making", "making"]
    received.clear()
    (HOME / "barulho").touch()
    count = len(lines("ouvidas"))
    voice = await record("Depois de tudo")
    await true(lambda: len(lines("ouvidas")) == count + 1)
    transport = await restart()
    for message_id in (slow, waiting):
        await speech_became(message_id, "failed")
    assert not received and await transcript_of(voice) is None
    (HOME / "barulho").unlink()
    (HOME / "falem").touch()
    await true(lambda: received)
    assert (received[0].message_id, await transcript_of(voice)) == (str(voice), "Depois de tudo")
    assert "Demora 2" not in lines("faladas")
    await post(f"messages/{waiting}/speech")
    await voice_of(waiting)

    # Only sizes and outcomes.
    assert any("characters" in line for line in logged) and any("wasn't spoken" in line for line in logged), logged
    for words in ("plantas", "pão", "Achei", "Falha", "Demora", "De novo"):
        assert not any(words in line for line in logged), logged
    plugin.logger.removeHandler(handler)
    plugin.logger.setLevel(level)
    plugin.PAUSE = pause


async def write_to(owner, path, text, **more):
    """What he writes or captures, or the first message of a temporary conversation."""
    message = {"text": text, "key": str(uuid.uuid4()), **more}
    answer = await owner.post(f"/api/v1/{path}", json={"kind": "temporary", "message": message} if path == "channels" else message)
    assert answer.status_code == 201, answer.text
    return answer.json()


async def send_file(owner, content, name, **headers):
    key = str(uuid.uuid4())
    answer = await owner.put(f"/api/v1/attachments/{key}", content=content, headers={"X-File-Name": name, **headers})
    assert answer.status_code == 201, answer.text
    return key


async def check_captures(transport, plugin, owner, channel, feed, received):
    """What he captures is done one by one, and never in the middle of something else."""
    received.clear()
    pause, starting = plugin.PAUSE, plugin.STARTING
    plugin.PAUSE = 0.1

    async def true(check, seconds=10):
        async def look():
            return check()
        await until(look, seconds)

    async def state(message_id):
        return next(message["state"] for message in (await feed())["messages"]["saved"] if message["id"] == message_id)

    async def became(message_id, expected):
        async def there():
            return await state(message_id) == expected
        await until(there)

    async def instruct(text):
        assert (await owner.patch(f"/api/v1/channels/{channel}", json={"instructions": text})).status_code == 204

    # The instructions of the channel come with each message, after what the settings say.
    await instruct("Responde em uma linha.")
    await write_to(owner, f"channels/{channel}/messages", "Oi")
    await true(lambda: received)
    assert received[0].channel_prompt == "Regras de notas\n\nResponde em uma linha.", received[0]
    await instruct("")
    await write_to(owner, f"channels/{channel}/messages", "/status")
    await true(lambda: len(received) == 2)
    assert (received[1].channel_prompt, received[1].kind, received[1].allow_gateway_control) == ("Regras de notas", "command", None), received[1]
    # Neither of them became a turn, and enough time has passed.
    transport.sent.clear()

    # The second one waits for the first, even in the moment when Lifeboard doesn't know of the turn yet.
    received.clear()
    task = (await write_to(owner, "captures", "/regar as plantas amanhã", intent="task"))["id"]
    event = (await write_to(owner, "captures", "Festa na estufa sábado às 15h", intent="event"))["id"]
    await true(lambda: received)
    first = received[0]
    assert (first.text, first.kind, first.message_id, first.allow_gateway_control) == ("/regar as plantas amanhã", "text", str(task), False), first
    assert first.channel_prompt.startswith("Regras de notas\n\n") and "**Tarefa criada**" in first.channel_prompt, first.channel_prompt
    assert "**Evento criado**" not in first.channel_prompt and "{" not in first.channel_prompt
    await asyncio.sleep(0.5)
    assert len(received) == 1 and await state(task) == "waiting", "It was confirmed before the turn started"
    await transport.processing_started("notas", str(task))
    await became(task, "delivered")
    await asyncio.sleep(0.5)
    assert len(received) == 1, "It interrupted a turn"
    # However it comes, as from a Lifeboard that didn't hear of the turn.
    asked = {"id": 0, "channel": "notas", "name": "Notas", "text": "Outra", "intent": "task"}
    news = {"messages": [asked], "answers": [], "stops": []}

    async def nowhere(message):
        raise AssertionError("It interrupted a turn")
    assert await transport._take(news, nowhere) is True
    # The stop button works meanwhile.
    await owner.post(f"/api/v1/channels/{channel}/stop")
    await true(lambda: len(received) == 2)
    assert received[1].text == "/stop"
    await transport.processing_finished("notas", str(task), "success")
    await true(lambda: len(received) == 3)
    second = received[2]
    assert (second.text, second.message_id) == ("Festa na estufa sábado às 15h", str(event)) and "**Evento criado**" in second.channel_prompt, second
    await transport.processing_started("notas", str(event))
    await became(event, "delivered")
    await transport.processing_finished("notas", str(event), "success")

    # Between a message of his and its turn it waits too.
    received.clear()
    said = (await write_to(owner, f"channels/{channel}/messages", "Oi"))["id"]
    await true(lambda: received)
    after = (await write_to(owner, "captures", "Comprar adubo", intent="task"))["id"]
    await asyncio.sleep(0.5)
    assert len(received) == 1, "It would interrupt the turn that is about to start"
    await transport.processing_started("notas", str(said))
    await transport.processing_finished("notas", str(said), "success")
    await true(lambda: len(received) == 2)
    assert received[1].message_id == str(after)

    # One that never becomes a turn doesn't hold the rest forever.
    await transport.processing_started("notas", str(after))
    await transport.processing_finished("notas", str(after), "success")
    plugin.STARTING = 0.5
    received.clear()
    for text in ("Podar a roseira", "Trocar a terra"):
        await write_to(owner, "captures", text, intent="task")
    await true(lambda: len(received) == 2)
    assert [message.text for message in received] == ["Podar a roseira", "Trocar a terra"]

    # Before there were kinds, instructions and captures.
    before = []

    async def dispatch(message):
        before.append(message)
    old = {"id": 0, "channel": "notas", "name": "Notas", "text": "/status", "attachments": []}
    assert not await transport._take({"messages": [old], "answers": [], "stops": []}, dispatch)
    assert [(message.kind, message.user_id, message.channel_prompt, message.allow_gateway_control) for message in before] == [
        ("command", "owner", "Regras de notas", None)], before

    # Without a gateway that says who would answer a temporary conversation, nobody does.
    received.clear()
    opened = await write_to(owner, "channels", "Qual é a capital da Islândia?")
    await refused(plugin, feed, opened)
    await owner.post(f"/api/v1/channels/{opened['id']}/stop")
    await asyncio.sleep(0.5)
    assert not received, received
    plugin.PAUSE, plugin.STARTING = pause, starting


async def check_doing(transport, plugin, feed):
    """What the tools say of a turn, through Hermes' own hooks, and only the kind of thing they do."""
    from agent.delegation_context import delegated_child_context
    from gateway.session_context import clear_session_vars, set_session_vars
    from hermes_cli.plugins import invoke_hook
    request, told, plugin.EVERY = transport._request, [], 0.05

    async def follow(method, path, **options):
        if path.endswith("/doing"):
            told.append((path, options["json"]))
        return await request(method, path, **options)
    transport._request = follow

    def tool(name, status=None, result="{}", chat="notas", platform="lifeboard"):
        """From another thread, as the tools of a turn."""
        tokens = set_session_vars(platform=platform, chat_id=chat)
        about = {"tool_name": name, "args": {"query": "segredo"}, "session_id": "s", "tool_call_id": "c"}
        invoke_hook("post_tool_call", **about, result=result, status=status) if status else invoke_hook("on_tool_start", **about)
        clear_session_vars(tokens)

    async def doing():
        found = next(channel for channel in (await feed())["channels"]["saved"] if channel["name"] == "Notas")
        return found["working"], found["doing"]

    async def becomes(what):
        async def there():
            return await doing() == (True, what)
        await until(there)

    async def nothing_new():
        count = len(told)
        await asyncio.sleep(0.3)
        assert len(told) == count, told

    # Outside of a turn it doesn't matter.
    await asyncio.to_thread(tool, "web_search")
    await nothing_new()

    await transport.processing_started("notas", None)
    for name in ("web_search", "read_file", "mcp__estufa__find_plants"):
        await asyncio.to_thread(tool, name)
        await becomes("searching")
        # It still reads what it found.
        await asyncio.to_thread(tool, name, "ok")
        await nothing_new()
        await asyncio.to_thread(tool, "terminal")
        await becomes(None)
    assert {json.dumps(body) for _, body in told} == {'{"doing": "searching"}', '{"doing": null}'}, told

    # A mistake is only shown when it tries again, and until it works.
    await asyncio.to_thread(tool, "web_search")
    await becomes("searching")
    await asyncio.to_thread(tool, "web_search", "error")
    await nothing_new()
    await asyncio.to_thread(tool, "web_search")
    await becomes("retrying")
    await asyncio.to_thread(tool, "web_search", "ok")
    await becomes("searching")
    await asyncio.to_thread(tool, "web_search")
    await nothing_new()
    # This isn't one, whatever its number is.
    await asyncio.to_thread(tool, "terminal")
    await becomes(None)
    await asyncio.to_thread(tool, "terminal", "error", json.dumps({"exit_code": 1, "exit_code_meaning": "No matches found (not an error)"}))
    await asyncio.to_thread(tool, "terminal", "blocked")
    await asyncio.to_thread(tool, "terminal")
    await nothing_new()

    # Neither what is done somewhere else, nor by who works for it in the background.
    def child():
        with delegated_child_context("filho"):
            tool("web_search")
    await asyncio.to_thread(child)
    await asyncio.to_thread(tool, "web_search", chat="blog")
    await asyncio.to_thread(tool, "web_search", platform="discord")
    await nothing_new()

    # Many at once are told as one.
    count = len(told)
    for name in ("web_search", "terminal") * 20 + ("web_search",):
        await asyncio.to_thread(tool, name)
    await becomes("searching")
    assert len(told) - count < 20, len(told) - count

    # The next turn starts without anything, a failure of this one included.
    await asyncio.to_thread(tool, "web_search", "error")
    await transport.processing_finished("notas", None, "success")
    assert await doing() == (False, None)
    await transport.processing_started("notas", None)
    await nothing_new()
    assert await doing() == (True, None)
    await asyncio.to_thread(tool, "web_search")
    await becomes("searching")
    await transport.processing_finished("notas", None, "success")
    assert not transport.showing, transport.showing
    transport._request = request


async def check_jobs(transport, plugin, feed, restart):
    """What the command writes and what Hermes says of its helpers, up to what the devices get."""
    from agent.delegation_context import delegated_child_context
    from gateway.session_context import clear_session_vars, set_session_vars
    from hermes_cli.plugins import invoke_hook
    plugin.LOOK_AT_JOBS = 0.05
    folder, command = HOME / "state/lifeboard/jobs", HOME / "plugins/lifeboard/jobs.py"
    warnings, sent = [], []
    plugin.logger.addHandler(handler := logging.Handler())
    handler.emit = lambda record: warnings.append(record.getMessage())

    def follow(transport):
        request = transport._request

        async def through(method, path, **options):
            if "/assistant/jobs/" in path:
                sent.append((path.partition("/jobs/")[2], options.get("json")))
            return await request(method, path, **options)
        transport._request = through
        return request
    request = follow(transport)

    async def run(*arguments):
        process = await asyncio.create_subprocess_exec(
            "/usr/bin/python3" if Path("/usr/bin/python3").exists() else sys.executable, str(command), *arguments, stderr=subprocess.PIPE,
            env={name: value for name, value in os.environ.items() if not name.startswith("PYTHON")})
        errors = (await process.communicate())[1].decode()
        assert process.returncode == 0, errors

    async def shown(title):
        return next((job for job in (await feed())["jobs"]["saved"] if job["title"] == title), None)

    async def becomes(title, check):
        async def there():
            job = await shown(title)
            return job if job and check(job) else None
        return await until(there)

    async def nothing_new():
        count = len(sent)
        await asyncio.sleep(0.4)
        assert len(sent) == count, sent[count:]

    def states(job):
        return {helper["name"]: (helper["state"], helper["now"]) for helper in job["helpers"]}

    def hook(name, session, chat="notas", platform="lifeboard", **about):
        """From another thread, as in a turn."""
        tokens = set_session_vars(platform=platform, chat_id=chat)
        invoke_hook(name, parent_session_id="segredo", parent_turn_id="t", child_session_id=session, child_role="leaf", **about)
        clear_session_vars(tokens)

    async def begins(session, goal="Descubra o segredo", **where):
        await asyncio.to_thread(hook, "subagent_start", session, child_goal=goal, child_subagent_id="sa", parent_subagent_id=None, **where)

    async def ends(session, status="completed"):
        # In the background, long after the turn, nothing says where it was.
        await asyncio.to_thread(hook, "subagent_stop", session, chat="", platform="", child_status=status, child_summary="segredo", tool_call_history=[], duration_ms=1)

    # Two of them write at the same time, and nothing is lost on the way.
    await run("start", "horta", "--channel", "notas", "--title", "Horta", "--helper", "Canteiros: Medir=20, Cavar=30", "--helper", "Mudas: Regar", "--after", "Dobby: Juntar=15")
    await asyncio.gather(run("now", "horta", "Canteiros", "Medindo"), run("now", "horta", "Mudas", "Regando"), run("step", "horta", "Canteiros"))
    job = await becomes("Horta", lambda job: states(job) == {"Canteiros": ("working", "Medindo"), "Mudas": ("working", "Regando"), "Dobby": ("waiting", None)}
                        and job["helpers"][0]["steps"][0]["done_at"])
    assert [(step["name"], step["minutes"]) for step in job["helpers"][0]["steps"]] == [("Medir", 20), ("Cavar", 30)], job
    await nothing_new()

    # Each picture goes once. One that is gone doesn't hold the rest, and isn't tried forever.
    picture = HOME / "tela.png"
    Image.new("RGB", (1200, 800), "green").save(picture)
    await run("shot", "horta", "Canteiros", str(picture))
    job = await becomes("Horta", lambda job: job["helpers"][0]["shots"])
    small = await transport.client.get(f"/api/v1/images/{job['helpers'][0]['shots'][0]}.webp")
    assert small.status_code == 200 and Image.open(io.BytesIO(small.content)).size == (960, 640)
    lost = HOME / "some.png"
    lost.write_bytes(picture.read_bytes())
    plugin.LOOK_AT_JOBS = 1
    await asyncio.sleep(0.2)
    await run("shot", "horta", "Mudas", str(lost))
    lost.unlink()
    plugin.LOOK_AT_JOBS = 0.05
    await run("note", "horta", "Quase lá.")
    await becomes("Horta", lambda job: job["note"] == "Quase lá.")
    await run("note", "horta", "")
    await becomes("Horta", lambda job: job["note"] is None)
    assert len([path for path, _ in sent if "/shots/" in path]) == 1 and len(warnings) == 1, (sent, warnings)
    warnings.clear()

    # What Hermes says of a helper that has a part of it. The line is found wherever it is.
    await begins("s1", "Regue o segredo.\n  Job: horta / Mudas \nE volte.")
    await ends("s1")
    assert (await becomes("Horta", lambda job: states(job)["Mudas"] == ("done", None)))["helpers"][1]["steps"][0]["done_at"]
    await begins("s2", "Job: horta / Canteiros")
    await ends("s2", "failed")
    await becomes("Horta", lambda job: states(job)["Canteiros"] == ("stopped", "Parou antes de terminar"))
    # It is delegated again, and what it says of itself is worth more than how Hermes saw it end.
    await begins("s3", "Job: horta / Canteiros")
    await becomes("Horta", lambda job: states(job)["Canteiros"] == ("working", None))
    await run("stop", "horta", "Canteiros", "Parado: disco cheio")
    await ends("s3")
    await asyncio.sleep(0.4)
    assert states(await shown("Horta"))["Canteiros"] == ("stopped", "Parado: disco cheio")
    await begins("s4", "Job: horta / Canteiros", platform="discord")
    await ends("s4")
    assert states(await becomes("Horta", lambda job: states(job)["Dobby"][0] == "working"))["Canteiros"] == ("done", None)
    # Neither a wrong name nor a job that isn't there disturbs who called.
    await begins("s5", "Job: horta / Ninguém")
    await begins("s6", "Job: nada / Mudas")
    await ends("s5")
    assert len(warnings) == 2, warnings
    warnings.clear()

    # Two or more at the same time in a conversation, without that line. One alone isn't a job.
    await begins("p1")
    await begins("d1", chat="receitas", platform="discord")
    await begins("d2", chat="receitas", platform="discord")
    with delegated_child_context("filho"):
        await begins("n1")
    await nothing_new()
    assert not await shown("Trabalho em paralelo")
    await begins("p2")
    job = await becomes("Trabalho em paralelo", lambda job: len(job["helpers"]) == 2)
    assert states(job) == {"Agente 1": ("working", None), "Agente 2": ("working", None)} and not any(helper["steps"] for helper in job["helpers"]), job
    assert job["started_at"] == job["helpers"][0]["started_at"] < job["helpers"][1]["started_at"], job
    await ends("p1", "interrupted")
    await begins("p3")
    await becomes("Trabalho em paralelo", lambda job: states(job) == {
        "Agente 1": ("stopped", "Parou antes de terminar"), "Agente 2": ("working", None), "Agente 3": ("working", None)} and not job["ended_at"])
    await ends("p2")
    await ends("p3")
    first = await becomes("Trabalho em paralelo", lambda job: job["ended_at"])
    await begins("p4")
    await nothing_new()
    await ends("p4")
    await nothing_new()

    # Only what the card shows ever leaves, and nothing of it is in the log or in the files.
    assert "segredo" not in json.dumps(sent) + "".join(warnings) + "".join(file.read_text() for file in folder.glob("*.json"))
    assert {name for path, body in sent if body for name in body} == {"channel", "title", "started_at", "ended_at", "note", "problem", "helpers"}
    assert str(HOME) not in json.dumps(sent)

    # A file that is broken, half written or somebody else's is left out, and the others go on.
    for name, content in (("quebrada", '{"title": "Hor'), ("lista", "[]"), ("vazia", ""), ("estranha", json.dumps({"helpers": [{**plugin.jobs.new_helper("a"), "steps": [3]}]})), ("Outra", "{}")):
        (folder / f"{name}.json").write_text(content)
    await run("now", "horta", "Dobby", "Juntando")
    await becomes("Horta", lambda job: states(job)["Dobby"] == ("working", "Juntando"))
    await nothing_new()
    assert len(warnings) == 4, warnings
    # So is one that Lifeboard doesn't take, until it changes.
    await run("start", "perdida", "--channel", "nenhum", "--title", "Perdida", "--helper", "Dobby")

    async def refused():
        return any("404" in warning for warning in warnings)
    await until(refused)
    await nothing_new()
    for file in folder.glob("*.json"):
        if file.stem in ("quebrada", "lista", "vazia", "estranha", "Outra", "perdida"):
            file.unlink()
    warnings.clear()

    # While Lifeboard is away it insists, and then sends how things are, not how they were.
    away, tries = transport._request, []

    async def unreachable(method, path, **options):
        if "/jobs/" in path:
            tries.append(path)
            raise httpx.ConnectError("Lifeboard stopped")
        return await away(method, path, **options)
    transport._request = unreachable
    count = len(sent)
    await run("now", "horta", "Dobby", "Colando")

    async def tried():
        return len(tries) > 3
    await until(tried)
    await run("now", "horta", "Dobby", "Conferindo")
    transport._request = away
    await becomes("Horta", lambda job: states(job)["Dobby"] == ("working", "Conferindo"))
    assert len(sent) == count + 1 and len(warnings) == 1, (sent[count:], warnings)

    # When the connection comes back it may be another Lifeboard, so it gets all of them.
    count = len(sent)
    await transport._start_over()

    async def told_again():
        return len({path for path, _ in sent[count:]}) == len(list(folder.glob("*.json")))
    await until(told_again)
    await nothing_new()

    # After a restart, the helpers that were running are gone, and only them. All the rest is sent again.
    await run("start", "estufa", "--channel", "notas", "--title", "Estufa", "--helper", "Vidros", "--helper", "Porta")
    await begins("r1", "Job: estufa / Vidros")
    await begins("r2")
    await begins("r3")
    await becomes("Estufa", lambda job: job)

    async def together():
        return [job for job in (await feed())["jobs"]["saved"] if job["title"] == "Trabalho em paralelo" and not job["ended_at"]]
    await until(together)
    # The connection alone isn't a restart.
    transport._request = request
    transport = await restart()
    request = follow(transport)

    async def all_again():
        return {"horta", "estufa"} <= {path for path, _ in sent[count:]} and not transport.tell_all_jobs
    await until(all_again)
    await nothing_new()
    assert states(await shown("Estufa")) == {"Vidros": ("working", None), "Porta": ("working", None)}
    # Ended long ago, so Lifeboard doesn't have it anymore.
    old = json.loads((folder / "estufa.json").read_text()) | {"ended_at": "2020-01-10T13:00:00.000Z", "title": "Velha"}
    (folder / "velha.json").write_text(json.dumps(old))
    plugin.RUN, plugin.HELPERS = "outro processo", plugin.Helpers()
    transport._request = request
    transport = await restart()
    gone = ("stopped", "Parou porque o Dobby reiniciou")
    await becomes("Estufa", lambda job: states(job) == {"Vidros": gone, "Porta": ("working", None)} and not job["ended_at"])

    async def ended():
        return [job for job in (await feed())["jobs"]["saved"] if job["title"] == "Trabalho em paralelo" and job["id"] != first["id"] and job["ended_at"]]
    assert states((await until(ended))[0]) == {"Agente 1": gone, "Agente 2": gone}
    assert not (folder / "velha.json").exists() and not await shown("Velha")
    plugin.logger.removeHandler(handler)
    return transport


async def refused(plugin, feed, opened):
    """He is told in the conversation, once, and the message doesn't come again."""
    async def told():
        messages = [message for message in (await feed())["messages"]["saved"] if message["channel_id"] == opened["id"]]
        return messages if len(messages) > 1 and messages[0]["state"] == "delivered" else None
    messages = await until(told)
    assert [message["text"] for message in messages[1:]] == [plugin.NOT_READY], messages


async def check_temporary(platform, plugin, owner, feed):
    """With the gateway itself, up to where a turn would start."""
    from agent.runtime_scope import bind_profile_scope
    from gateway.profile_routing import match_profile_route, parse_profile_routes
    from gateway.run_runtime import initialize_gateway_runtime
    from gateway.runtime_ownership import process_ownership
    from gateway.session import build_session_key
    from hermes_cli.profiles import profiles_to_serve
    lifeboard = Platform("lifeboard")
    plugin.PAUSE = 0.1
    homes = {name: HOME / "profiles" / name for name in ("temporary", "outra")}
    for home in homes.values():
        home.mkdir(parents=True)
        (home / "config.yaml").write_text("{}")

    def allow(*users):
        (HOME / ".env").write_text(f"LIFEBOARD_CHAT_ALLOWED_USERS={','.join(users)}\n")

    allow("owner", "temporary")
    config = load_gateway_config()
    routes, served = config.profile_routes, tuple(profiles_to_serve(multiplex=True))
    assert config.multiplex_profiles and {name for name, _ in served} == {"default", *homes}, served
    config._runtime_profile_homes = served
    process_ownership.reserve([home for _, home in served])
    runner = run.GatewayRunner(config)
    await initialize_gateway_runtime(runner)
    adapter = runner.adapters[lifeboard] = runner._create_adapter(lifeboard, platform)
    runner._wire_adapter_handlers(adapter)
    transport, events = adapter.transport, []

    async def handle(event):
        events.append(event)
    adapter.handle_message = handle

    async def true(check, seconds=10):
        async def look():
            return check()
        await until(look, seconds)

    async def arrived(message_id):
        await true(lambda: any(event.message_id == str(message_id) for event in events))
        return next(event for event in events if event.message_id == str(message_id))

    assert await adapter.connect()

    # Anything missing or wrong, and nobody answers. Above all, not the profile that can do everything.
    def route(**changes):
        return parse_profile_routes([ROUTE | changes])
    wrong = {
        "no route": {"profile_routes": []},
        "a route for someone else": {"profile_routes": route(user_id="owner")},
        "a route of another platform": {"profile_routes": route(platform="telegram")},
        "a route that is off": {"profile_routes": route(enabled=False)},
        "another profile": {"profile_routes": route(profile="outra")},
        "the default profile": {"profile_routes": route(profile="default")},
        "a profile that doesn't exist": {"profile_routes": route(profile="nenhuma")},
        "a profile that isn't served": {"_runtime_profile_homes": tuple(pair for pair in served if pair[0] != "temporary")},
        "one profile for everything": {"multiplex_profiles": False},
    }
    right = {name: getattr(config, name) for name in ("profile_routes", "_runtime_profile_homes", "multiplex_profiles")}
    for name, changes in wrong.items():
        for setting, value in (right | changes).items():
            setattr(config, setting, value)
        await refused(plugin, feed, await write_to(owner, "channels", f"Com {name}?"))
        assert not events, name
    for setting, value in right.items():
        setattr(config, setting, value)
    allow("owner")
    await refused(plugin, feed, await write_to(owner, "channels", "Sem permissão?"))
    allow("owner", "temporary")
    away = homes["temporary"].rename(HOME / "guardada")
    await refused(plugin, feed, await write_to(owner, "channels", "Sem o perfil?"))
    away.rename(homes["temporary"])
    # A channel doesn't need any of it.
    config.profile_routes = []
    notes = next(channel for channel in (await feed())["channels"]["saved"] if channel["main"])
    event = await arrived((await write_to(owner, f"channels/{notes['id']}/messages", "/restart"))["id"])
    assert event.get_command() == "restart"
    config.profile_routes = routes
    events.clear()

    # Each conversation has its own history, in the profile without powers. What looks like a command is text.
    def identity(event):
        return runner._canonicalize(event.source)

    def key_of(event):
        key = runner.session_store._generate_session_key(event.source)
        assert key == build_session_key(event.source, profile=event.source.profile)
        return key

    conversations = [await write_to(owner, "channels", text) for text in ("/restart agora", "/regar-plantas e depois?")]
    first, second = [await arrived(conversation["message_id"]) for conversation in conversations]
    for event in (first, second):
        assert (identity(event).runtime_profile, identity(event).runtime_home) == ("temporary", homes["temporary"]), identity(event)
        assert event.get_command() is None and event.message_type.value == "text" and runner._is_user_authorized_for_source(event.source)
        found = match_profile_route(routes, "lifeboard", chat_id=event.source.chat_id, user_id=event.source.user_id)
        assert found.profile == "temporary"
    assert first.text == "/restart agora" and key_of(first) != key_of(second)
    assert all(key_of(event).startswith("agent:temporary:") for event in (first, second)), key_of(first)
    again = await arrived((await write_to(owner, f"channels/{conversations[0]['id']}/messages", "E agora?"))["id"])
    assert key_of(again) == key_of(first)

    # The stop button stops that conversation, and is a command.
    events.clear()
    await owner.post(f"/api/v1/channels/{conversations[0]['id']}/stop")
    await true(lambda: events)
    assert events[0].get_command() == "stop" and key_of(events[0]) == key_of(first)
    # Even when Lifeboard hasn't said yet what it is, as after a restart.
    transport.kinds.clear()
    assert transport._inbound(first.source.chat_id, "/stop").user_id == "temporary"

    # A channel never goes there, whatever its name is.
    async def open_channel(name):
        answer = await owner.post("/api/v1/channels", json={"kind": "channel", "key": str(uuid.uuid4()), "name": name})
        assert answer.status_code == 201, answer.text
        return answer.json()["id"]
    channels = [await open_channel(name) for name in ("Receitas", "Receitas", "Temporary", "Temporary 0123456789ab")]
    in_channels = [await arrived((await write_to(owner, f"channels/{channel}/messages", "Oi"))["id"]) for channel in channels]
    assert [event.source.chat_id for event in in_channels] == ["receitas", "receitas-2", "temporary", "temporary-0123456789ab"]
    for event in in_channels:
        assert (identity(event).runtime_profile, identity(event).runtime_home) == ("default", HOME) and event.source.user_id == "owner"
        assert match_profile_route(routes, "lifeboard", chat_id=event.source.chat_id, user_id="owner") is None

    # Files are copied to the profile that answers, and what he said is only found there.
    photo = await send_file(owner, camera_photo(), "foto.jpg")
    # The same recording was already heard in a channel.
    run_inbound_transcription._GATE_TRANSCRIPTS.clear()
    (HOME / "dito").write_text("Que flor é essa?")
    voices = Path(__file__).parents[2] / "test/fixtures/voices"
    voice = await send_file(owner, (voices / "safari.mp4").read_bytes(), "voz", **{"X-Voice-Seconds": "1"})
    with_photo = await arrived((await write_to(owner, "channels", "", attachments=[photo]))["message_id"])
    with_voice = await arrived((await write_to(owner, "channels", "", attachments=[voice]))["message_id"])
    for event in (with_photo, with_voice):
        assert identity(event).runtime_profile == "temporary"
        with bind_profile_scope(homes["temporary"]):
            copies = capture_native_media(event.media_urls)
        assert len(copies) == 1 and Path(copies[0]["path"]).is_relative_to(homes["temporary"]) and copies[0]["size"], copies
        event.copy = copies[0]["path"]
    assert run_inbound_transcription._take_gate_transcript(with_voice.copy) is None
    with bind_profile_scope(homes["temporary"]):
        assert run_inbound_transcription._take_gate_transcript(with_voice.copy) == "Que flor é essa?"

    # Its name is the subject, as Hermes names its own sessions, with the keys of the profile that answers.
    asked = []

    def named(text):
        asked.append((text, get_hermes_home()))
        if "Falha" in text:
            raise RuntimeError("Sem conexão")
        return "Saudação de bom dia" if "Bom dia" in text else f"Assunto {len(asked)}"
    title_generator.generate_title = named

    async def name_of(conversation):
        return next(channel["name"] for channel in (await feed())["channels"]["saved"] if channel["id"] == conversation["id"])

    async def becomes(conversation, name):
        async def there():
            return await name_of(conversation) == name
        await until(there)

    async def say(conversation, text, **more):
        return await arrived((await write_to(owner, f"channels/{conversation['id']}/messages", text, **more))["id"])

    async def talk(text, **more):
        conversation = await write_to(owner, "channels", text, **more)
        return conversation, (await arrived(conversation["message_id"])).source.chat_id

    # What is covered isn't told, and the answer doesn't wait for the name.
    conversation, key = await talk("A senha ||girassol|| serve para regar?")
    await becomes(conversation, "Assunto 1")
    assert asked[0] == ("A senha   serve para regar?", homes["temporary"]), asked
    await say(conversation, "E outra coisa bem diferente?")
    await true(lambda: not transport.naming)
    assert len(asked) == 1, asked

    # A greeting has no subject yet. Neither has one that Hermes doesn't find, or can't look for.
    conversation, key = await talk("Oi")
    assert not transport.naming and await name_of(conversation) == "Oi"
    await say(conversation, "Quando podo a roseira?")
    await becomes(conversation, "Assunto 2")
    assert asked[1][0] == "Oi\n\nQuando podo a roseira?", asked
    for text in ("Bom dia para você", "Falha ao regar tudo"):
        conversation, key = await talk(text)
        await true(lambda: not transport.naming)
        assert await name_of(conversation) == text
    asked.clear()

    # The subject of a photo is in the answer, also when it grows on the screen.
    photo = await send_file(owner, camera_photo(), "foto.jpg")
    conversation, key = await talk("O que é isso?", attachments=[photo])
    assert not asked
    await transport.processing_started(key, "1")
    receipt = await transport.send(Outbound(key, "Uma" + plugin.CURSOR))
    await transport.edit(key, receipt.message_id, "Uma jiboia", final=True)
    await transport.processing_finished(key, "1", "success")
    await becomes(conversation, "Assunto 1")
    assert asked[0][0] == "O que é isso?\n\nUma jiboia", asked
    # And of a voice, in what was heard.
    run_inbound_transcription._GATE_TRANSCRIPTS.clear()
    voice = await send_file(owner, (voices / "safari.mp4").read_bytes(), "voz", **{"X-Voice-Seconds": "1"})
    conversation, key = await talk("", attachments=[voice])
    await becomes(conversation, "Assunto 2")
    assert asked[1][0] == "Que flor é essa?", asked
    title_generator.generate_title = lambda text: None

    # An answer there can be heard, with the voice of his Hermes.
    receipt = await transport.send(Outbound(first.source.chat_id, "Reykjavik"))
    assert (await owner.post(f"/api/v1/messages/{receipt.message_id}/speech")).status_code == 204

    async def spoken():
        message = next(message for message in (await feed())["messages"]["saved"] if message["id"] == int(receipt.message_id))
        assert message["speech"] != "failed"
        return any(file["kind"] == "voice" for file in message["attachments"])
    await until(spoken)

    await check_forgetting(transport, plugin, owner, runner, homes, first, second, in_channels, conversations, channels)
    await adapter.disconnect()


async def check_forgetting(transport, plugin, owner, runner, homes, first, second, in_channels, conversations, channels):
    """All the history of the conversation that he deleted, and nothing of any other."""
    from gateway.session import SessionSource
    from gateway.session_authorities import authority_for_home, owner_scope
    store = runner.session_store
    plugin.FORGET_AGAIN = 0.1
    recipes, more_recipes = in_channels[:2]
    elsewhere = SessionSource(platform=Platform("telegram"), chat_id="receitas", chat_type="dm", user_id="receitas")
    sources = {"first": first.source, "second": second.source, "recipes": recipes.source, "more": more_recipes.source, "elsewhere": elsewhere}
    sessions, places = {}, {}
    for name, source in sources.items():
        places[name] = home = homes["temporary"] if name in ("first", "second") else HOME
        authority = authority_for_home(runner, home)
        # The last one is going on, and the ones before it ended.
        entries = [store.get_or_create_session(source, force_new=number > 0) for number in range(3)]
        sessions[name] = [entry.session_id for entry in entries]
        assert len(set(sessions[name])) == 3
        with owner_scope(authority):
            for session_id in sessions[name]:
                authority.persistence.messages.append(session_id, NewMessage("user", f"Sobre {name}"))
                (home / "sessions").mkdir(exist_ok=True)
                (home / "sessions" / f"{session_id}.jsonl").write_text("{}")
            authority.persistence.sessions.set_archived(sessions[name][0], True)
            authority.persistence.sessions.set_pinned(sessions[name][1], True)

    def left(name):
        """What there still is of a conversation: sessions, files and what would continue it."""
        authority = authority_for_home(runner, places[name])
        with owner_scope(authority):
            rows = [session_id for session_id in sessions[name] if authority.persistence.sessions.get(session_id)]
        files = [session_id for session_id in sessions[name] if (places[name] / "sessions" / f"{session_id}.jsonl").exists()]
        return len(rows), len(files), sum(entry.session_id in sessions[name] for entry in store.list_sessions())
    assert all(left(name) == (3, 3, 1) for name in sources), {name: left(name) for name in sources}

    request, confirmed = transport._request, []

    async def follow(method, path, **options):
        answer = await request(method, path, **options)
        confirmed.extend((options.get("json") or {}).get("forgotten", ()) if method == "PUT" else ())
        return answer
    transport._request = follow

    async def forgotten(key, seconds=10):
        async def there():
            return key in confirmed
        await until(there, seconds)

    async def delete(channel):
        assert (await owner.delete(f"/api/v1/channels/{channel}")).status_code == 204

    # A temporary one, while something there is still being answered. It waits for the end.
    authority = authority_for_home(runner, homes["temporary"])
    lease = {"session_id": sessions["first"][-1], "holder": f"pid={os.getpid()}:teste"}
    assert authority.persistence.coordination.try_acquire_turn_lease(**lease, ttl_seconds=60)
    await delete(conversations[0]["id"])

    async def tried():
        return first.source.chat_id in transport.not_forgotten
    await until(tried)
    assert not confirmed and left("first")[0] >= 1
    authority.persistence.coordination.release_turn_lease(**lease)
    await forgotten(first.source.chat_id, 30)
    assert left("first") == (0, 0, 0), left("first")
    assert not (transport.not_forgotten or transport.forgetting)

    # A channel, when it fails at first. It isn't tried all the time.
    delete_sessions, tries = plugin.delete_sessions, []

    def fail_twice(*arguments):
        tries.append(arguments)
        if len(tries) < 3:
            raise OSError("The disk is full")
        return delete_sessions(*arguments)
    plugin.delete_sessions = fail_twice
    await delete(channels[0])
    await forgotten("receitas", 60)
    assert len(tries) == 2 + len(runner.session_authorities), tries
    assert left("recipes") == (0, 0, 0), left("recipes")
    # However many times Lifeboard asks meanwhile.
    tries.clear()
    plugin.FORGET_AGAIN = 60
    for _ in range(5):
        await transport._take({"messages": [], "answers": [], "stops": [], "forgotten": ["nada"]}, None)
        await asyncio.sleep(0.1)
    assert len(tries) == 1 and "nada" in transport.not_forgotten, tries
    transport.not_forgotten.clear()
    plugin.FORGET_AGAIN, plugin.delete_sessions = 0.1, delete_sessions

    # Nothing to delete is fine. And without a chat it never deletes anything.
    await delete(channels[3])
    await forgotten("temporary-0123456789ab")
    try:
        plugin.delete_sessions(authority.persistence, "")
        raise AssertionError("It would delete all of them")
    except ValueError:
        pass
    assert all(left(name) == (3, 3, 1) for name in ("second", "more", "elsewhere")), {name: left(name) for name in sources}

    # Without its profile nobody can know that there is nothing left.
    registry, runner.session_authorities = runner.session_authorities, None
    try:
        await transport._forget(second.source.chat_id)
        raise AssertionError("It wasn't forgotten")
    except plugin.NotForgotten:
        pass
    runner.session_authorities = registry
    assert left("second") == (3, 3, 1)
    transport._request = request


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

        # Permission to run something is said to be so, because its notification can't have buttons.
        # The rest that he is asked isn't.
        bodies.clear()
        transport._request = follow
        actions = (("Permitir", "once", "primary"), ("Negar", "deny", "danger"))
        for request_id in ("a1", None):
            assert (await transport.send(Outbound("notas", "Posso rodar isto?", payload=ApprovalCard("session", request_id, actions)))).success
        await transport.send(Outbound("notas", "Posso?", payload=ClarifyCard("session", "c5", ("Sim",), False)))
        transport._request = request
        assert [(body.get("permission"), "question" in body) for body in bodies] == [(True, True), (True, False), (None, True)], bodies
        for key in ("approval:a1", "clarify:c5"):
            await transport._close(key)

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
            before = {transport.listener, transport.teller, transport.runner, transport.speaker, transport.reporter}
            await transport.disconnect()
            assert all(task.done() for task in before) and asyncio.all_tasks() <= others - before, asyncio.all_tasks()
            transport = factory.create(platform)
            assert await transport.connect(dispatch, report_failure=report_failure, is_reconnect=False)
            return transport

        await check_voices(transport, plugin, adapter, owner, channel["id"], feed, received, restart)
        await check_actions(transport, plugin, owner, channel["id"], feed, received, restart)
        await check_captures(transport, plugin, owner, channel["id"], feed, received)
        await check_doing(transport, plugin, feed)
        transport = await check_jobs(transport, plugin, feed, restart)
        assert not failures, failures
        await transport.disconnect()
        await check_temporary(platform, plugin, owner, feed)
    print("adapter ok")


asyncio.run(main())
