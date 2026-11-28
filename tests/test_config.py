"""Tests de configuration de base."""

from pathlib import Path

from astroplan import __version__, get_app_version
from astroplan.config import AppConfig


def test_app_config_ensure_dirs(tmp_path: Path) -> None:
    cfg = AppConfig.from_env(data_dir=tmp_path / "astro_data")
    assert __version__ == get_app_version()
    assert len(__version__.split(".")) == 3
    cfg.ensure_dirs()
    assert cfg.data_dir.is_dir()
    assert cfg.sky_cache_dir.is_dir()
    assert cfg.weather_cache_dir.is_dir()
    assert cfg.db_path == cfg.data_dir / "astroplan.db"
