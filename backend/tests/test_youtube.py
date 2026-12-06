import pytest

from app.errors import UserFacingError
from app.services.youtube import suggest_artist_title, validate_youtube_url


@pytest.mark.parametrize("url", [
    "https://www.youtube.com/watch?v=abc123",
    "https://youtu.be/abc123",
    "https://music.youtube.com/watch?v=abc123&list=RDxyz",
    "https://m.youtube.com/watch?v=abc123",
])
def test_valid_urls(url):
    assert validate_youtube_url(url) == url


@pytest.mark.parametrize("url", [
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/@canal",
    "https://www.youtube.com/channel/UC123",
    "https://www.youtube.com/watch?list=PL123",
])
def test_playlist_and_channel_rejected(url):
    with pytest.raises(UserFacingError, match="playlist"):
        validate_youtube_url(url)


@pytest.mark.parametrize("url", ["", "not a url", "https://vimeo.com/123", "ftp://youtube.com/watch?v=a", "https://evil.com/?youtube.com"])
def test_invalid_urls(url):
    with pytest.raises(UserFacingError):
        validate_youtube_url(url)


def test_prefers_artist_and_track_fields():
    assert suggest_artist_title({"artist": "Queen, X", "track": "Bohemian Rhapsody", "title": "ignored"}) == ("Queen", "Bohemian Rhapsody")


def test_splits_on_dash_and_strips_noise():
    info = {"title": "Legião Urbana - Tempo Perdido (Official Video) [HD]", "uploader": "x"}
    assert suggest_artist_title(info) == ("Legião Urbana", "Tempo Perdido")


def test_keeps_brackets_without_noise_words():
    info = {"title": "Artist - Song (feat. Someone)", "uploader": "x"}
    assert suggest_artist_title(info) == ("Artist", "Song (feat. Someone)")


def test_falls_back_to_uploader_without_topic_or_vevo():
    assert suggest_artist_title({"title": "Some Song (Lyrics)", "uploader": "Adele - Topic"}) == ("Adele", "Some Song")
    assert suggest_artist_title({"title": "Hello", "uploader": "AdeleVEVO"}) == ("Adele", "Hello")
