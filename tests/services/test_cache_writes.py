"""m10 : écritures de cache concurrentes sur un même fichier (fils de asyncio.to_thread)."""

from __future__ import annotations

import json
import threading
from collections.abc import Callable
from pathlib import Path

import pytest

from astroplan.services.sky_preview import SkyPreviewService
from astroplan.services.target_image import TargetImageService
from astroplan.services.weather import WeatherService

WRITERS: dict[str, Callable[[Path, int], None]] = {
    "weather": lambda p, i: WeatherService._write_cache_raw(p, {"writer": i, "pad": "x" * 50_000}),
    "sky_preview": lambda p, i: SkyPreviewService._write_atomic(p, f"{i:08d}".encode() * 10_000),
    "target_image": lambda p, i: TargetImageService._write_atomic(p, f"{i:08d}".encode() * 10_000),
}


@pytest.mark.parametrize("name", sorted(WRITERS))
def test_concurrent_writes_to_the_same_cache_file(tmp_path: Path, name: str) -> None:
    write = WRITERS[name]
    path = tmp_path / "cache.bin"
    errors: list[BaseException] = []

    def run(i: int, barrier: threading.Barrier) -> None:
        barrier.wait()
        try:
            write(path, i)
        except BaseException as exc:  # noqa: BLE001 - on collecte pour l'assertion
            errors.append(exc)

    for _ in range(30):
        barrier = threading.Barrier(8)
        threads = [threading.Thread(target=run, args=(i, barrier)) for i in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

    assert errors == []
    # Le fichier final est l'écriture complète d'un seul écrivain, jamais un mélange.
    data = path.read_bytes()
    if name == "weather":
        assert json.loads(data)["pad"] == "x" * 50_000
    else:
        assert len(data) == 80_000 and data == data[:8] * 10_000
    assert [p.name for p in tmp_path.iterdir()] == ["cache.bin"]
