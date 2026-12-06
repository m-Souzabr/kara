import httpx
import pytest

from app.errors import MissingConfigError, UserFacingError
from app.services.replicate_client import ReplicateClient


def make(handler):
    return ReplicateClient("tok", "ryan5453/demucs", client=httpx.Client(transport=httpx.MockTransport(handler)), sleep=lambda _: None)


def test_requires_token():
    with pytest.raises(MissingConfigError, match="REPLICATE_API_TOKEN"):
        ReplicateClient("", "m")


def test_auth_header_and_error_mapping():
    seen = {}

    def handler(req):
        seen["auth"] = req.headers["authorization"]
        return httpx.Response(401)

    with pytest.raises(UserFacingError, match="inválido"):
        make(handler).latest_version()
    assert seen["auth"] == "Bearer tok"


@pytest.mark.parametrize("code,text", [(402, "Créditos"), (429, "Limite")])
def test_billing_errors(code, text):
    with pytest.raises(UserFacingError, match=text):
        make(lambda r: httpx.Response(code)).latest_version()


def test_create_prediction_only_sends_schema_params():
    sent = {}

    def handler(req):
        sent.update(__import__("json").loads(req.content))
        return httpx.Response(201, json={"id": "p1"})

    c = make(handler)
    c.create_prediction("v1", {"model": {"enum": ["htdemucs"]}, "format": {}}, "https://f/x")
    assert sent == {"version": "v1", "input": {"audio": "https://f/x", "model": "htdemucs", "format": "mp3"}}
    sent.clear()
    c.create_prediction("v1", {}, "https://f/x")
    assert sent["input"] == {"audio": "https://f/x"}


def test_stem_urls_dict_ignores_no_stems():
    out = {"vocals": "u1", "drums": "u2", "bass": "u3", "other": "u4", "no_vocals": "u5"}
    assert ReplicateClient.stem_urls(out) == {"vocals": "u1", "drums": "u2", "bass": "u3", "other": "u4"}


def test_stem_urls_list_and_missing():
    lst = [f"https://x/{s}.mp3" for s in ("vocals", "drums", "bass", "other")]
    assert set(ReplicateClient.stem_urls(lst)) == {"vocals", "drums", "bass", "other"}
    with pytest.raises(UserFacingError, match="faltam"):
        ReplicateClient.stem_urls({"vocals": "u"})


def test_wait_for_polls_until_success_and_reports_failure():
    states = iter(["starting", "processing", "succeeded"])
    c = make(lambda r: httpx.Response(200, json={"status": next(states), "output": {}}))
    assert c.wait_for("p")["status"] == "succeeded"
    with pytest.raises(UserFacingError, match="falhou"):
        make(lambda r: httpx.Response(200, json={"status": "failed"})).wait_for("p")


def test_download_decodes_data_uri(tmp_path):
    import base64

    client = ReplicateClient("tok", "m/x", client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    dest = tmp_path / "a.bin"
    client.download("data:audio/mpeg;base64," + base64.b64encode(b"abc" * 5000).decode(), dest)
    assert dest.read_bytes() == b"abc" * 5000
