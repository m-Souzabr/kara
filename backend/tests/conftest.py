import os
import tempfile

# Must run before `app.config` is imported so tests never touch the real data dir.
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="karaoke-test-")
os.environ["REPLICATE_API_TOKEN"] = ""
os.environ["OPENAI_API_KEY"] = ""
