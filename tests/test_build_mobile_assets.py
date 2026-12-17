"""Tests du script de préparation des fichiers Pyodide embarqués dans l'APK."""

from __future__ import annotations

from pathlib import Path

import pytest
from scripts.build_mobile_assets import locked_wheel, resolve_packages

LOCK = {
    "packages": {
        "fastapi": {"depends": ["starlette", "pydantic"]},
        "starlette": {"depends": ["anyio"]},
        "anyio": {"depends": ["sniffio"]},
        "sniffio": {"depends": []},
        "pydantic": {"depends": ["pydantic_core"]},
        "pydantic-core": {},
        "numpy": {"depends": []},
        "scipy": {"depends": ["numpy"]},
    }
}


def test_resolve_packages_follows_dependencies_without_extras() -> None:
    assert resolve_packages(LOCK, ("fastapi", "NumPy")) == [
        "anyio",
        "fastapi",
        "numpy",
        "pydantic",
        "pydantic-core",
        "sniffio",
        "starlette",
    ]


def test_resolve_packages_refuses_unknown_package() -> None:
    with pytest.raises(SystemExit):
        resolve_packages(LOCK, ("timezonefinder",))


def test_locked_wheel_reads_url_and_hash_from_uv_lock() -> None:
    uv_lock = (Path(__file__).resolve().parents[1] / "uv.lock").read_text(encoding="utf-8")
    url, sha = locked_wheel(uv_lock, "reportlab")
    assert url.startswith("https://files.pythonhosted.org/") and url.endswith("-py3-none-any.whl")
    assert len(sha) == 64


@pytest.mark.parametrize(
    ("name", "filename_start"), [("openpyxl", "openpyxl-"), ("et-xmlfile", "et_xmlfile-")]
)
def test_locked_wheel_accepts_py2_py3_tag_and_normalized_name(
    name: str, filename_start: str
) -> None:
    uv_lock = (Path(__file__).resolve().parents[1] / "uv.lock").read_text(encoding="utf-8")
    url, sha = locked_wheel(uv_lock, name)
    assert url.rsplit("/", 1)[1].startswith(filename_start) and url.endswith("-none-any.whl")
    assert len(sha) == 64
