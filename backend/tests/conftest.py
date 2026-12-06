import os
import tempfile

# Must run before `app.config` is imported so tests never touch the real data dir.
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="karaoke-test-")
os.environ["REPLICATE_API_TOKEN"] = ""
os.environ["OPENAI_API_KEY"] = ""

import pytest


@pytest.fixture()
def database(tmp_path):
    from app import db

    db.init_db(f"sqlite:///{tmp_path / 'test.db'}")
    return db
