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
HOME = Path(os.environ["HERMES_HOME"])
assert not (HOME / "config.yaml").exists(), "HERMES_HOME has to be an empty directory"
shutil.copytree(Path(__file__).parent, HOME / "plugins/lifeboard", ignore=shutil.ignore_patterns("test_*", "__pycache__"))
(HOME / "config.yaml").write_text(json.dumps({
    "plugins": {"enabled": ["lifeboard", "estufa"]},
    "streaming": {"enabled": True},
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

from agent.i18n import t
from agent.secret_scope import get_secret
from agent.skill_bundles import resolve_bundle_command_key
from agent.skill_commands import resolve_skill_command_key
from approval import clarify_gateway
from gateway import run_inbound, run_inbound_transcription
from gateway.config import Platform, load_gateway_config
from gateway.platform_adapter import ClarifyCard, Media, Outbound
from gateway.platform_registry import platform_registry
from gateway.platforms import base
from gateway.session_ingress_media import capture_native_media
from hermes_cli.commands import COMMAND_REGISTRY, is_gateway_known_command
from hermes_cli.plugins import discover_plugins
from speech.transcription import transcriber
from tools import tts_tool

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
            before = {transport.listener, transport.teller, transport.runner, transport.speaker}
            await transport.disconnect()
            assert all(task.done() for task in before) and asyncio.all_tasks() <= others - before, asyncio.all_tasks()
            transport = factory.create(platform)
            assert await transport.connect(dispatch, report_failure=report_failure, is_reconnect=False)
            return transport

        await check_voices(transport, plugin, adapter, owner, channel["id"], feed, received, restart)
        await check_actions(transport, plugin, owner, channel["id"], feed, received, restart)
        assert not failures, failures
        await transport.disconnect()
    print("adapter ok")


asyncio.run(main())
