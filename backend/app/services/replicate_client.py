"""Replicate client: Files API upload, predictions, polling and stem download.

Verified against the live ryan5453/demucs schema: input `audio` (uri), `model`
(htdemucs), `format` (any ffmpeg format); output is an object `stem -> url`
(plus `no_<stem>` entries which we ignore).
"""
from __future__ import annotations

import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from ..errors import MissingConfigError, UserFacingError

API = "https://api.replicate.com/v1"
STEMS = ("vocals", "drums", "bass", "other")
POLL_SECONDS = 3
TIMEOUT_SECONDS = 15 * 60


class ReplicateClient:
    def __init__(self, token: str, model: str, client: httpx.Client | None = None, sleep: Callable[[float], None] = time.sleep):
        if not token:
            raise MissingConfigError("REPLICATE_API_TOKEN")
        self.model = model
        self._sleep = sleep
        self._http = client or httpx.Client(timeout=httpx.Timeout(60.0, read=300.0))
        self._headers = {"Authorization": f"Bearer {token}"}

    # -- helpers -----------------------------------------------------------
    def _request(self, method: str, url: str, **kw: Any) -> httpx.Response:
        try:
            res = self._http.request(method, url, headers=self._headers, **kw)
        except httpx.HTTPError as exc:
            raise UserFacingError("Falha de rede ao falar com o Replicate.") from exc
        if res.status_code == 401:
            raise UserFacingError("Token do Replicate inválido. Confira REPLICATE_API_TOKEN no arquivo .env")
        if res.status_code == 402:
            raise UserFacingError("Créditos insuficientes no Replicate.")
        if res.status_code == 429:
            raise UserFacingError("Limite de uso do Replicate atingido. Tente novamente em alguns minutos.")
        if res.status_code >= 400:
            raise UserFacingError(f"Erro do Replicate ({res.status_code}).")
        return res

    # -- API ---------------------------------------------------------------
    def latest_version(self) -> tuple[str, dict[str, Any]]:
        """Return (version_id, input_properties) for the configured model."""
        body = self._request("GET", f"{API}/models/{self.model}").json()
        version = body.get("latest_version") or {}
        vid = version.get("id")
        if not vid:
            raise UserFacingError("Não foi possível descobrir a versão do modelo no Replicate.")
        schema = (version.get("openapi_schema") or {}).get("components", {}).get("schemas", {})
        return vid, (schema.get("Input") or {}).get("properties", {})

    def upload_file(self, path: Path) -> str:
        with path.open("rb") as fh:
            res = self._request("POST", f"{API}/files", files={"content": (path.name, fh, "audio/mpeg")})
        url = (res.json().get("urls") or {}).get("get")
        if not url:
            raise UserFacingError("O Replicate não devolveu a URL do arquivo enviado.")
        return url

    def create_prediction(self, version: str, props: dict[str, Any], audio_url: str) -> str:
        """Build input from the real schema: only send params the model declares."""
        inp: dict[str, Any] = {"audio": audio_url}
        if "model" in props:
            allowed = props["model"].get("enum") or []
            if not allowed or "htdemucs" in allowed:
                inp["model"] = "htdemucs"
        if "format" in props:
            inp["format"] = "mp3"
        res = self._request("POST", f"{API}/predictions", json={"version": version, "input": inp})
        return res.json()["id"]

    def wait_for(self, prediction_id: str) -> dict[str, Any]:
        deadline = time.monotonic() + TIMEOUT_SECONDS
        while True:
            body = self._request("GET", f"{API}/predictions/{prediction_id}").json()
            status = body.get("status")
            if status == "succeeded":
                return body
            if status in ("failed", "canceled"):
                raise UserFacingError("A separação das faixas falhou no Replicate. Tente novamente.")
            if time.monotonic() > deadline:
                raise UserFacingError("A separação das faixas demorou demais (mais de 15 min).")
            self._sleep(POLL_SECONDS)

    @staticmethod
    def stem_urls(output: Any) -> dict[str, str]:
        """Normalise output (dict stem->url, or list of urls) into {stem: url}."""
        if isinstance(output, dict):
            urls = {s: output[s] for s in STEMS if isinstance(output.get(s), str)}
        elif isinstance(output, list):
            urls = {}
            for item in output:
                if isinstance(item, str):
                    stem = Path(item.split("?")[0]).stem.lower()
                    if stem in STEMS:
                        urls[stem] = item
        else:
            urls = {}
        missing = [s for s in STEMS if s not in urls]
        if missing:
            raise UserFacingError(f"O Replicate não devolveu todas as faixas (faltam: {', '.join(missing)}).")
        return urls

    def download(self, url: str, dest: Path) -> None:
        """Download an output file (replicate.delivery URLs need no auth).

        Replicate may also inline small outputs as `data:` URIs (base64).
        """
        if url.startswith("data:"):
            import base64
            import binascii
            from urllib.parse import unquote_to_bytes

            header, _, payload = url.partition(",")
            try:
                data = base64.b64decode(payload) if header.endswith(";base64") else unquote_to_bytes(payload)
            except (binascii.Error, ValueError) as exc:
                raise UserFacingError("Uma faixa veio corrompida do Replicate. Tente novamente.") from exc
            dest.write_bytes(data)
            return
        try:
            with self._http.stream("GET", url, follow_redirects=True) as res:
                if res.status_code >= 400:
                    raise UserFacingError("Falha ao baixar uma faixa do Replicate.")
                with dest.open("wb") as fh:
                    for chunk in res.iter_bytes():
                        fh.write(chunk)
        except httpx.HTTPError as exc:
            raise UserFacingError("Falha de rede ao baixar as faixas.") from exc
