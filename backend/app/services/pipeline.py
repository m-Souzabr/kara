"""Background processing pipeline: one song at a time, idempotent steps (plan section 6)."""
from __future__ import annotations

import logging
import queue
import shutil
import threading
from collections.abc import Callable
from pathlib import Path

from sqlalchemy.orm import Session

from .. import db
from ..config import settings
from ..errors import UserFacingError
from ..models import Song
from . import audio_utils, settings_store, youtube
from .analyze_step import needs_analysis, run_analyzing_step
from .lyrics_step import needs_alignment, run_aligning_step, run_lyrics_step
from .sync_step import needs_sync, run_syncing_step
from .replicate_client import STEMS, ReplicateClient

log = logging.getLogger("karaoke.pipeline")

INTERRUPTED = "Processamento interrompido"
SYNC_PREFIX = "sync:"


from .pipeline_paths import song_dir  # noqa: E402,F401  (re-exported for callers)


def stems_present(folder: Path) -> bool:
    return all((folder / f"{s}.mp3").exists() and (folder / f"{s}.mp3").stat().st_size > 0 for s in STEMS)


def _looks_like_mp3(path: Path) -> bool:
    head = path.read_bytes()[:3]
    return head[:3] == b"ID3" or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)


class PredictionFailed(UserFacingError):
    pass


class Pipeline:
    def __init__(
        self,
        replicate_factory: Callable[[], ReplicateClient] | None = None,
        downloader: Callable[[str, Path], Path] = youtube.download_audio,
        probe: Callable[[Path], float] = audio_utils.probe_duration,
    ):
        self._queue: queue.Queue[str | None] = queue.Queue()
        self._thread: threading.Thread | None = None
        self._replicate_factory = replicate_factory or (
            lambda: ReplicateClient(settings.replicate_api_token, settings.replicate_demucs_model)
        )
        self._downloader = downloader
        self._probe = probe
        # Steps appended by later stages (lyrics, aligning, analyzing).
        # (name, function, optional predicate deciding whether the step applies)
        self.extra_steps: list[tuple[str, Callable[[Session, Song], None], Callable[[Song], bool] | None]] = [
            ("lyrics", run_lyrics_step, None),
            ("aligning", run_aligning_step, needs_alignment),
            ("analyzing", run_analyzing_step, needs_analysis),
            ("syncing", run_syncing_step, needs_sync),
        ]
        self.sync_pending: set[str] = set()

    # -- lifecycle ---------------------------------------------------------
    def start(self) -> None:
        self._recover_interrupted()
        self._thread = threading.Thread(target=self._worker, name="pipeline", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._queue.put(None)

    def enqueue(self, song_id: str) -> None:
        self._queue.put(song_id)

    def enqueue_sync(self, song_id: str) -> bool:
        """Letter-level lyrics sync for a song that is already ready (e.g. added before this step existed)."""
        if song_id in self.sync_pending:
            return False
        self.sync_pending.add(song_id)
        self._queue.put(SYNC_PREFIX + song_id)
        return True

    def run_sync(self, song_id: str) -> None:
        try:
            with db.session_factory()() as session:
                song = session.get(Song, song_id)
                if song is not None and song.status == "ready" and needs_sync(song):
                    run_syncing_step(session, song)
        finally:
            self.sync_pending.discard(song_id)

    def _recover_interrupted(self) -> None:
        with db.session_factory()() as session:
            for song in session.query(Song).filter(Song.status == "processing"):
                song.status, song.step, song.error_message = "error", None, INTERRUPTED
            session.commit()

    def _worker(self) -> None:
        while True:
            song_id = self._queue.get()
            if song_id is None:
                return
            try:
                if song_id.startswith(SYNC_PREFIX):
                    self.run_sync(song_id[len(SYNC_PREFIX):])
                else:
                    self.run_song(song_id)
            except Exception:  # noqa: BLE001
                log.exception("Unexpected pipeline failure for %s", song_id)

    # -- processing --------------------------------------------------------
    def run_song(self, song_id: str) -> None:
        with db.session_factory()() as session:
            song = session.get(Song, song_id)
            if song is None:
                return
            try:
                self._set_step(session, song, "downloading")
                self._download(song)
                self._set_step(session, song, "separating")
                self._separate(session, song)
                for name, func, applies in self.extra_steps:
                    if applies is not None and not applies(song):
                        continue
                    self._set_step(session, song, name)
                    func(session, song)
            except UserFacingError as exc:
                session.rollback()
                self._fail(session, song_id, exc.message)
                return
            except Exception:  # noqa: BLE001
                log.exception("Step failed for %s", song_id)
                session.rollback()
                self._fail(session, song_id, "Erro inesperado no processamento. Veja os logs do servidor.")
                return
            song = session.get(Song, song_id)
            if song is None:
                return
            song.status, song.step, song.error_message = "ready", None, None
            song.mix_json = _initial_mix(song.mix_json, settings_store.get(session, "default_vocals_volume"))
            session.commit()

    @staticmethod
    def _set_step(session: Session, song: Song, step: str) -> None:
        song.step = step
        session.commit()

    @staticmethod
    def _fail(session: Session, song_id: str, message: str) -> None:
        song = session.get(Song, song_id)
        if song is not None:
            song.status, song.step, song.error_message = "error", None, message
            session.commit()

    def _download(self, song: Song) -> None:
        folder = song_dir(song.id)
        if stems_present(folder) or (folder / "source.mp3").exists():
            return
        self._downloader(song.youtube_url, folder)

    def _separate(self, session: Session, song: Song) -> None:
        folder = song_dir(song.id)
        if stems_present(folder):
            return
        client = self._replicate_factory()
        if song.replicate_prediction_id:
            prediction_id = song.replicate_prediction_id  # resume: already paid for
        else:
            source = folder / "source.mp3"
            if not source.exists():
                raise UserFacingError("Arquivo de áudio original não encontrado. Tente novamente.")
            version, props = client.latest_version()
            audio_url = client.upload_file(source)
            prediction_id = client.create_prediction(version, props, audio_url)
            song.replicate_prediction_id = prediction_id
            session.commit()
        try:
            body = client.wait_for(prediction_id)
        except UserFacingError as exc:
            if "falhou no Replicate" in exc.message:  # failed/canceled: next retry must start fresh
                song.replicate_prediction_id = None
                session.commit()
            raise
        urls = client.stem_urls(body.get("output"))
        # Download immediately: output URLs expire.
        for stem in STEMS:
            tmp = folder / f"{stem}.download"
            client.download(urls[stem], tmp)
            final = folder / f"{stem}.mp3"
            if tmp.stat().st_size == 0:
                raise UserFacingError("Uma das faixas veio vazia. Tente novamente.")
            if _looks_like_mp3(tmp):
                tmp.replace(final)
            else:
                audio_utils.convert_to_mp3(tmp, final)
                tmp.unlink(missing_ok=True)
        self._validate_stems(folder, song.duration_sec)
        (folder / "source.mp3").unlink(missing_ok=True)

    def _validate_stems(self, folder: Path, expected: float) -> None:
        for stem in STEMS:
            path = folder / f"{stem}.mp3"
            if not path.exists() or path.stat().st_size == 0:
                raise UserFacingError("Faltam faixas após a separação. Tente novamente.")
            if expected and abs(self._probe(path) - expected) > 1.0:
                raise UserFacingError("A duração de uma faixa não bate com a do vídeo. Tente novamente.")


def _initial_mix(current: str, default_vocals_percent: int) -> str:
    import json

    mix = json.loads(current)
    # Only seed the vocals volume while the song still has the factory default.
    if mix == {"vocals": 0, "drums": 1, "bass": 1, "other": 1}:
        mix["vocals"] = default_vocals_percent / 100
    return json.dumps(mix)


def delete_song_files(song_id: str) -> None:
    shutil.rmtree(song_dir(song_id), ignore_errors=True)


pipeline = Pipeline()
