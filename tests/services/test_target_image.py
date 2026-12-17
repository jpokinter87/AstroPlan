"""Tests unitaires pour TargetImageService et les relevés HD de SkyPreviewService."""

from __future__ import annotations

import io
from pathlib import Path

import httpx
import pytest
import respx
from PIL import Image

from astroplan.domain.models import ObjectType, Target
from astroplan.services.sky_preview import HIPS2FITS_URL, SkyPreviewService
from astroplan.services.target_image import (
    COMMONS_API_URL,
    WIKIPEDIA_API_URL,
    TargetImageService,
    build_wiki_candidates,
    build_wikimedia_thumb_url,
    is_allowed_wikimedia_url,
    recommended_fov_deg,
    recommended_survey,
    strip_html_text,
)


def _sample_target(
    tid: str = "NGC660",
    *,
    catalog_ids: list[str] | None = None,
    dec_deg: float = 13.645,
    size_major: float = 8.3,
) -> Target:
    return Target(
        id=tid,
        catalog_ids=catalog_ids or [tid],
        common_name_fr="Galaxie à anneau polaire",
        object_type=ObjectType.G,
        ra_deg=25.76,
        dec_deg=dec_deg,
        major_axis_arcmin=size_major,
        minor_axis_arcmin=max(1.0, size_major / 2.0),
        constellation="Psc",
    )


def test_build_wiki_candidates_expands_catalog_codes() -> None:
    m31 = _sample_target("M31", catalog_ids=["M31", "NGC224"])
    assert build_wiki_candidates(m31) == ["Messier 31", "NGC 224"]

    sh2 = _sample_target("SH2-101", catalog_ids=["SH2-101", "LBN168"])
    assert build_wiki_candidates(sh2) == ["Sh2-101", "LBN 168"]

    mel = _sample_target("MELOTTE15", catalog_ids=["MELOTTE15", "IC1805"])
    assert build_wiki_candidates(mel) == ["Melotte 15", "IC 1805"]


def test_strip_html_and_allowlist() -> None:
    raw = '<a href="//commons.wikimedia.org/wiki/User:Alice">Alice</a> &amp; <b>ESO</b>'
    assert strip_html_text(raw) == "Alice & ESO"
    assert strip_html_text("") is None

    assert is_allowed_wikimedia_url("https://upload.wikimedia.org/wikipedia/commons/a/ab/M31.jpg")
    assert is_allowed_wikimedia_url("https://thumb.wikimedia.org/wikipedia/commons/thumb/a.jpg")
    assert not is_allowed_wikimedia_url("http://upload.wikimedia.org/insecure.jpg")
    assert not is_allowed_wikimedia_url("https://evil.example.com/upload.wikimedia.org/a.jpg")
    assert not is_allowed_wikimedia_url(None)


def test_recommended_fov_and_survey() -> None:
    compact_north = _sample_target("NGC660", dec_deg=13.6, size_major=8.3)
    fov = recommended_fov_deg(compact_north)
    assert 0.25 <= fov <= 0.4
    assert recommended_survey(compact_north, fov) == "panstarrs"

    wide_nebula = _sample_target("M31", dec_deg=41.3, size_major=178.0)
    wide_fov = recommended_fov_deg(wide_nebula)
    assert wide_fov == 6.0
    assert recommended_survey(wide_nebula, wide_fov) == "dss2"

    south = _sample_target("NGC253", dec_deg=-40.0, size_major=10.0)
    assert recommended_survey(south, recommended_fov_deg(south)) == "dss2"


@pytest.mark.asyncio
async def test_target_image_resolves_caches_and_proxies(tmp_path: Path) -> None:
    svc = TargetImageService(tmp_path)
    target = _sample_target("NGC660")
    thumb = "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9d/NGC660.jpg"
    orig = "https://upload.wikimedia.org/wikipedia/commons/9/9d/NGC660.jpg"

    with respx.mock(assert_all_called=True) as mock:
        wiki_route = mock.get(WIKIPEDIA_API_URL).mock(
            return_value=httpx.Response(
                200,
                json={
                    "query": {
                        "pages": {
                            "123": {
                                "title": "NGC 660",
                                "fullurl": "https://en.wikipedia.org/wiki/NGC_660",
                                "pageimage": "NGC660.jpg",
                            }
                        }
                    }
                },
            )
        )
        commons_route = mock.get(COMMONS_API_URL).mock(
            return_value=httpx.Response(
                200,
                json={
                    "query": {
                        "pages": {
                            "456": {
                                "imageinfo": [
                                    {
                                        "url": orig,
                                        "thumburl": thumb,
                                        "descriptionurl": "https://commons.wikimedia.org/wiki/File:NGC660.jpg",
                                        "width": 3844,
                                        "height": 2298,
                                        "mime": "image/jpeg",
                                        "extmetadata": {
                                            "Artist": {"value": "<b>Gemini Observatory</b>"},
                                            "LicenseShortName": {"value": "Public domain"},
                                        },
                                    }
                                ]
                            }
                        }
                    }
                },
            )
        )
        img_route = mock.get(thumb).mock(
            return_value=httpx.Response(
                200,
                content=b"\xff\xd8\xff\xe0fakejpeg",
                headers={"content-type": "image/jpeg"},
            )
        )

        ref = await svc.get_reference_image(target)
        assert ref.available is True
        assert ref.author == "Gemini Observatory"
        assert ref.license == "Public domain"
        assert ref.width == 3844
        assert ref.original_url == orig
        assert ref.image_url == "/api/catalog/NGC660/reference-image/file"

        # 2e appel : cache disque (aucun appel réseau supplémentaire)
        ref2 = await svc.get_reference_image(target)
        assert ref2 == ref
        assert wiki_route.call_count == 1
        assert commons_route.call_count == 1
        # CORS : l'API MediaWiki n'accepte un navigateur (application mobile) qu'avec origin=*
        assert wiki_route.calls[0].request.url.params["origin"] == "*"
        assert commons_route.calls[0].request.url.params["origin"] == "*"

        # Téléchargement + mise en cache disque du fichier image
        file1 = await svc.fetch_image_file(target)
        assert file1.image_bytes == b"\xff\xd8\xff\xe0fakejpeg"
        assert file1.from_cache is False

        file2 = await svc.fetch_image_file(target)
        assert file2.image_bytes == b"\xff\xd8\xff\xe0fakejpeg"
        assert file2.from_cache is True
        assert img_route.call_count == 1


@pytest.mark.asyncio
async def test_target_image_rejects_svg_and_handles_offline(tmp_path: Path) -> None:
    svc = TargetImageService(tmp_path)
    target = _sample_target("NGC470")

    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(
            return_value=httpx.Response(
                200,
                json={
                    "query": {
                        "pages": {
                            "1": {
                                "title": "NGC 470",
                                "pageimage": "Pisces_constellation_map.svg",
                            }
                        }
                    }
                },
            )
        )
        ref = await svc.get_reference_image(target)
        assert ref.available is False
        assert ref.offline is False

    # Mode hors ligne sur une nouvelle cible : ne cache pas l'erreur et renvoie offline=True
    offline_target = _sample_target("NGC999")
    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(side_effect=httpx.ConnectError("offline"))
        ref_off = await svc.get_reference_image(offline_target)
        assert ref_off.available is False
        assert ref_off.offline is True


@pytest.mark.asyncio
async def test_sky_preview_supports_hd_surveys_and_cache(tmp_path: Path) -> None:
    svc = SkyPreviewService(tmp_path)
    png = io.BytesIO()
    Image.new("RGBA", (8, 8), (20, 20, 20, 255)).save(png, format="PNG")
    with respx.mock(assert_all_called=True) as mock:
        route = mock.get(HIPS2FITS_URL).mock(
            return_value=httpx.Response(
                200,
                content=png.getvalue(),
                headers={"content-type": "image/png"},
            )
        )
        r1 = await svc.fetch_cutout(25.76, 13.645, 0.3, size_px=1200, survey="panstarrs")
        assert r1.image_bytes is not None and r1.image_bytes.startswith(b"\xff\xd8")
        assert r1.from_cache is False
        assert "PanSTARRS" in str(route.calls[0].request.url)

        r2 = await svc.fetch_cutout(25.76, 13.645, 0.3, size_px=1200, survey="panstarrs")
        assert r2.from_cache is True
        assert route.call_count == 1


def test_build_wikimedia_thumb_url_follows_commons_scheme() -> None:
    orig = "https://upload.wikimedia.org/wikipedia/commons/9/9d/NGC660.jpg"
    assert (
        build_wikimedia_thumb_url(orig, 250)
        == "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/NGC660.jpg/250px-NGC660.jpg"
    )
    # Commons ajoute des paramètres de suivi à l'URL d'origine
    assert build_wikimedia_thumb_url(orig + "?utm_source=commons.wikimedia.org", 250) == (
        "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/NGC660.jpg/250px-NGC660.jpg"
    )
    assert build_wikimedia_thumb_url("https://evil.example.com/a/ab/x.jpg", 250) is None
    assert build_wikimedia_thumb_url(None, 250) is None


def _mock_wikimedia_found(mock: respx.MockRouter, orig: str, width: int = 3844) -> None:
    mock.get(WIKIPEDIA_API_URL).mock(
        return_value=httpx.Response(
            200,
            json={"query": {"pages": {"1": {"title": "NGC 660", "pageimage": "NGC660.jpg"}}}},
        )
    )
    mock.get(COMMONS_API_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "query": {
                    "pages": {
                        "2": {
                            "imageinfo": [
                                {
                                    "url": orig,
                                    "thumburl": orig,
                                    "width": width,
                                    "mime": "image/jpeg",
                                }
                            ]
                        }
                    }
                }
            },
        )
    )


@pytest.mark.asyncio
async def test_fetch_thumbnail_downloads_small_wikimedia_image_and_caches(tmp_path: Path) -> None:
    svc = TargetImageService(tmp_path)
    target = _sample_target("NGC660")
    orig = "https://upload.wikimedia.org/wikipedia/commons/9/9d/NGC660.jpg"
    small = "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9d/NGC660.jpg/250px-NGC660.jpg"
    with respx.mock(assert_all_called=True) as mock:
        _mock_wikimedia_found(mock, orig)
        thumb_route = mock.get(small).mock(
            return_value=httpx.Response(
                200, content=b"\xff\xd8small", headers={"content-type": "image/jpeg"}
            )
        )
        t1 = await svc.fetch_thumbnail(target)
        assert t1.image_bytes == b"\xff\xd8small"
        assert t1.from_cache is False

        t2 = await svc.fetch_thumbnail(target)
        assert t2.image_bytes == b"\xff\xd8small"
        assert t2.from_cache is True
        assert thumb_route.call_count == 1


@pytest.mark.asyncio
async def test_fetch_thumbnail_uses_original_when_already_small(tmp_path: Path) -> None:
    svc = TargetImageService(tmp_path)
    orig = "https://upload.wikimedia.org/wikipedia/commons/9/9d/NGC660.jpg"
    with respx.mock(assert_all_called=True) as mock:
        _mock_wikimedia_found(mock, orig, width=200)
        mock.get(orig).mock(
            return_value=httpx.Response(
                200, content=b"\xff\xd8tiny", headers={"content-type": "image/jpeg"}
            )
        )
        res = await svc.fetch_thumbnail(_sample_target("NGC660"))
        assert res.image_bytes == b"\xff\xd8tiny"


@pytest.mark.asyncio
async def test_fetch_thumbnail_returns_none_without_wikimedia_photo(tmp_path: Path) -> None:
    svc = TargetImageService(tmp_path)
    with respx.mock:
        respx.get(WIKIPEDIA_API_URL).mock(side_effect=httpx.ConnectError("offline"))
        res = await svc.fetch_thumbnail(_sample_target("NGC999"))
        assert res.image_bytes is None
