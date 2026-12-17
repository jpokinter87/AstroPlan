"""Résolution et cache local d'images haute résolution libres de droits (Wikimedia Commons).

Fournit les métadonnées (auteur, licence, résolution, lien Wikimedia) et proxifie
l'image HD en la mettant en cache sur disque (fonctionne ensuite hors ligne).
"""

from __future__ import annotations

import asyncio
import hashlib
import html
import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from urllib.parse import quote, urlparse

import httpx
from pydantic import BaseModel

from astroplan.domain.models import Target

WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php"
COMMONS_API_URL = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "AstroPlan/0.23 (https://github.com/jpokinter87/AstroPlan)"

ALLOWED_IMAGE_HOSTS = frozenset({"upload.wikimedia.org", "thumb.wikimedia.org"})
ALLOWED_MIMES = frozenset({"image/jpeg", "image/png", "image/webp"})
REJECTED_NAME_PARTS = ("constellation", "locator", "location_map", "finder", "chart", "diagram")
CACHE_TTL_FOUND_SEC = 30 * 86400
CACHE_TTL_MISSING_SEC = 7 * 86400
MAX_IMAGE_BYTES = 20 * 1024 * 1024  # 20 Mo max pour éviter toute surcharge mémoire
# Largeur standard Wikimedia (les tailles non standard sont refusées par les serveurs de vignettes)
THUMB_WIDTH_PX = 250
_COMMONS_ORIGINAL_RE = re.compile(
    r"^(https://upload\.wikimedia\.org/wikipedia/[^/]+/)([0-9a-f]/[0-9a-f]{2}/)([^/]+)$"
)

SurveyId = Literal["dss2", "panstarrs", "legacy"]


class TargetReferenceImage(BaseModel):
    """Métadonnées d'image HD pour une cible (photo libre Wikimedia + relevé HD recommandé)."""

    target_id: str
    available: bool = False
    image_url: str | None = None
    original_url: str | None = None
    page_url: str | None = None
    title: str | None = None
    author: str | None = None
    license: str | None = None
    license_url: str | None = None
    width: int | None = None
    height: int | None = None
    recommended_fov_deg: float
    recommended_survey: SurveyId
    aladin_url: str
    offline: bool = False


@dataclass(frozen=True)
class CachedImageFile:
    image_bytes: bytes | None
    content_type: str
    from_cache: bool


def strip_html_text(raw: str | None) -> str | None:
    """Nettoie les balises HTML des métadonnées Wikimedia Commons (Artist, Credit…)."""
    if not raw:
        return None
    text = re.sub(r"<[^>]+>", " ", raw)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text or None


def is_allowed_wikimedia_url(url: str | None) -> bool:
    """Vérifie qu'une URL pointe strictement vers un hôte Wikimedia autorisé en HTTPS."""
    if not url:
        return False
    parsed = urlparse(url)
    return parsed.scheme == "https" and (parsed.hostname or "").lower() in ALLOWED_IMAGE_HOSTS


def build_wikimedia_thumb_url(original_url: str | None, width_px: int) -> str | None:
    """URL de la vignette Wikimedia d'une image (schéma …/thumb/a/ab/F.jpg/250px-F.jpg)."""
    if not original_url:
        return None
    # Sans la requête (Commons y ajoute des paramètres de suivi utm_*)
    m = _COMMONS_ORIGINAL_RE.match(original_url.split("?", 1)[0])
    if m is None:
        return None
    base, hashdir, filename = m.groups()
    return f"{base}thumb/{hashdir}{filename}/{width_px}px-{filename}"


def build_wiki_candidates(target: Target) -> list[str]:
    """Construit la liste ordonnée des titres Wikipédia candidats pour une cible."""
    candidates: list[str] = []

    def add(title: str) -> None:
        cleaned = title.strip()
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)

    for code in [target.id, *target.catalog_ids]:
        c = code.strip().upper()
        if m := re.fullmatch(r"M(\d+)", c):
            add(f"Messier {int(m.group(1))}")
        elif m := re.fullmatch(r"(NGC|IC)\s*(\d+[A-Z]?)", c):
            add(f"{m.group(1)} {m.group(2)}")
        elif m := re.fullmatch(r"SH2-?(\d+)", c):
            add(f"Sh2-{int(m.group(1))}")
        elif m := re.fullmatch(r"MELOTTE\s*(\d+)", c):
            add(f"Melotte {int(m.group(1))}")
        elif m := re.fullmatch(r"C(\d+)", c):
            add(f"Caldwell {int(m.group(1))}")
        elif m := re.fullmatch(r"(LDN|LBN|BARNARD|B)\s*(\d+)", c):
            prefix = "Barnard" if m.group(1) in ("B", "BARNARD") else m.group(1)
            add(f"{prefix} {int(m.group(2))}")
    return candidates


def recommended_fov_deg(target: Target) -> float:
    """Champ recommandé (°) pour cadrer proprement l'objet sur un relevé HD."""
    major_arcmin = target.major_axis_arcmin or 15.0
    # Marge de ~2,2× la taille apparente pour voir le contexte, bornée entre 0,15° et 6°
    fov = (major_arcmin / 60.0) * 2.2
    return round(max(0.15, min(6.0, fov)), 3)


def recommended_survey(target: Target, fov_deg: float) -> SurveyId:
    """Choisit Pan-STARRS HD pour les cibles compactes Dec > -28°, sinon DSS2 couleur."""
    if target.dec_deg > -28.0 and fov_deg <= 1.2:
        return "panstarrs"
    return "dss2"


def build_aladin_url(target: Target, fov_deg: float) -> str:
    """Construit un lien direct vers Aladin Lite centré sur l'objet."""
    coords = quote(f"{target.ra_deg:.4f} {target.dec_deg:+.4f}", safe="")
    return f"https://aladin.cds.unistra.fr/AladinLite/?target={coords}&fov={fov_deg:.2f}&survey=P%2FDSS2%2Fcolor"


def _is_photo_candidate(filename: str | None, mime: str | None) -> bool:
    if not filename:
        return False
    low = filename.lower()
    if low.endswith(".svg") or any(bad in low for bad in REJECTED_NAME_PARTS):
        return False
    return mime is None or mime.lower() in ALLOWED_MIMES


class TargetImageService:
    """Résout et met en cache les images libres Wikimedia Commons d'une cible."""

    def __init__(self, cache_dir: Path, timeout_sec: float = 8.0) -> None:
        self.cache_dir = cache_dir / "wikimedia"
        self.timeout_sec = timeout_sec
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _meta_path(self, target_id: str) -> Path:
        digest = hashlib.sha256(target_id.strip().upper().encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{digest}.json"

    def _image_path(self, target_id: str, ext: str = "jpg") -> Path:
        digest = hashlib.sha256(target_id.strip().upper().encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{digest}.{ext}"

    def _thumb_path(self, target_id: str) -> Path:
        digest = hashlib.sha256(target_id.strip().upper().encode("utf-8")).hexdigest()[:20]
        return self.cache_dir / f"{digest}.thumb"

    @staticmethod
    def _read_json(path: Path) -> dict[str, object] | None:
        if not path.is_file():
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    @staticmethod
    def _write_atomic(path: Path, data: bytes) -> None:
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)

    def _base_response(self, target: Target, *, offline: bool = False) -> TargetReferenceImage:
        fov = recommended_fov_deg(target)
        return TargetReferenceImage(
            target_id=target.id,
            recommended_fov_deg=fov,
            recommended_survey=recommended_survey(target, fov),
            aladin_url=build_aladin_url(target, fov),
            offline=offline,
        )

    def _to_response(self, target: Target, meta: dict[str, object]) -> TargetReferenceImage:
        base = self._base_response(target)
        if not meta.get("found"):
            return base
        encoded_id = quote(target.id, safe="")
        return base.model_copy(
            update={
                "available": True,
                "image_url": f"/api/catalog/{encoded_id}/reference-image/file",
                "original_url": meta.get("original_url"),
                "page_url": meta.get("page_url"),
                "title": meta.get("title"),
                "author": meta.get("author"),
                "license": meta.get("license"),
                "license_url": meta.get("license_url"),
                "width": meta.get("width"),
                "height": meta.get("height"),
            }
        )

    async def _resolve_remote_metadata(self, target: Target) -> dict[str, object]:
        candidates = build_wiki_candidates(target)[:6]
        if not candidates:
            return {"found": False, "cached_at": time.time()}

        headers = {"User-Agent": USER_AGENT}
        async with httpx.AsyncClient(timeout=self.timeout_sec, headers=headers) as client:
            wiki_resp = await client.get(
                WIKIPEDIA_API_URL,
                params={
                    "action": "query",
                    "origin": "*",
                    "titles": "|".join(candidates),
                    "redirects": "1",
                    "prop": "pageimages|info|pageprops",
                    "piprop": "name",
                    "inprop": "url",
                    "format": "json",
                },
            )
            wiki_resp.raise_for_status()
            pages = (wiki_resp.json().get("query") or {}).get("pages") or {}

            chosen_page: dict[str, object] | None = None
            for page in pages.values():
                if not isinstance(page, dict) or "missing" in page:
                    continue
                props = page.get("pageprops")
                if isinstance(props, dict) and "disambiguation" in props:
                    continue
                img_name = page.get("pageimage")
                if isinstance(img_name, str) and _is_photo_candidate(img_name, None):
                    chosen_page = page
                    break

            if chosen_page is None:
                return {"found": False, "cached_at": time.time()}

            img_name = str(chosen_page["pageimage"])
            commons_resp = await client.get(
                COMMONS_API_URL,
                params={
                    "action": "query",
                    "origin": "*",
                    "titles": f"File:{img_name}",
                    "prop": "imageinfo",
                    "iiprop": "url|extmetadata|size|mime",
                    "iiurlwidth": "1600",
                    "format": "json",
                },
            )
            commons_resp.raise_for_status()
            cpages = (commons_resp.json().get("query") or {}).get("pages") or {}
            ii: dict[str, object] | None = None
            for cpage in cpages.values():
                if isinstance(cpage, dict) and isinstance(cpage.get("imageinfo"), list):
                    first = cpage["imageinfo"][0] if cpage["imageinfo"] else None
                    if isinstance(first, dict):
                        ii = first
                        break

            if ii is None:
                return {"found": False, "cached_at": time.time()}

            mime = str(ii.get("mime") or "")
            if not _is_photo_candidate(img_name, mime):
                return {"found": False, "cached_at": time.time()}

            raw_thumb = ii.get("thumburl")
            raw_orig = ii.get("url")
            thumb_url = raw_thumb if isinstance(raw_thumb, str) else None
            orig_url = raw_orig if isinstance(raw_orig, str) else None
            fetch_url = thumb_url if is_allowed_wikimedia_url(thumb_url) else orig_url
            if not is_allowed_wikimedia_url(fetch_url):
                return {"found": False, "cached_at": time.time()}

            raw_extmeta = ii.get("extmetadata")
            extmeta: dict[str, object] = raw_extmeta if isinstance(raw_extmeta, dict) else {}

            def meta_val(key: str) -> str | None:
                entry = extmeta.get(key)
                if isinstance(entry, dict):
                    val = entry.get("value")
                    if isinstance(val, str):
                        return val
                return None

            author = strip_html_text(meta_val("Artist")) or strip_html_text(meta_val("Credit"))
            lic = strip_html_text(meta_val("LicenseShortName"))
            lic_url = meta_val("LicenseUrl")
            if lic_url and not lic_url.startswith("https://"):
                lic_url = None
            desc_url = ii.get("descriptionurl")
            chosen_fullurl = chosen_page.get("fullurl")
            page_url = (
                desc_url
                if isinstance(desc_url, str) and desc_url.startswith("https://")
                else chosen_fullurl
                if isinstance(chosen_fullurl, str)
                else None
            )

            return {
                "found": True,
                "cached_at": time.time(),
                "title": str(chosen_page.get("title") or target.id),
                "fetch_url": fetch_url,
                "original_url": orig_url if is_allowed_wikimedia_url(orig_url) else fetch_url,
                "page_url": page_url,
                "author": author,
                "license": lic,
                "license_url": lic_url,
                "width": ii.get("width") if isinstance(ii.get("width"), int) else None,
                "height": ii.get("height") if isinstance(ii.get("height"), int) else None,
                "mime": mime,
            }

    async def get_reference_image(self, target: Target) -> TargetReferenceImage:
        """Retourne les métadonnées Wikimedia (avec cache disque) et le relevé HD recommandé."""
        meta_path = self._meta_path(target.id)
        cached = await asyncio.to_thread(self._read_json, meta_path)
        now = time.time()
        if cached is not None:
            cached_at = cached.get("cached_at")
            age = now - float(cached_at) if isinstance(cached_at, int | float) else float("inf")
            ttl = CACHE_TTL_FOUND_SEC if cached.get("found") else CACHE_TTL_MISSING_SEC
            if age < ttl:
                return self._to_response(target, cached)

        try:
            fresh = await self._resolve_remote_metadata(target)
        except (httpx.HTTPError, ValueError):
            if cached is not None:
                return self._to_response(target, cached)
            return self._base_response(target, offline=True)

        await asyncio.to_thread(
            self._write_atomic,
            meta_path,
            json.dumps(fresh, ensure_ascii=False).encode("utf-8"),
        )
        return self._to_response(target, fresh)

    async def fetch_image_file(self, target: Target) -> CachedImageFile:
        """Télécharge (ou lit en cache disque) l'image Wikimedia HD de la cible."""
        meta_path = self._meta_path(target.id)
        meta = await asyncio.to_thread(self._read_json, meta_path)
        if meta is None:
            await self.get_reference_image(target)
            meta = await asyncio.to_thread(self._read_json, meta_path)
        if not meta or not meta.get("found"):
            return CachedImageFile(image_bytes=None, content_type="image/jpeg", from_cache=False)

        mime = str(meta.get("mime") or "image/jpeg").lower()
        ext = "png" if mime == "image/png" else "webp" if mime == "image/webp" else "jpg"
        img_path = self._image_path(target.id, ext)
        if img_path.is_file() and img_path.stat().st_size > 0:
            data = await asyncio.to_thread(img_path.read_bytes)
            return CachedImageFile(image_bytes=data, content_type=mime, from_cache=True)

        fetch_url = meta.get("fetch_url")
        if not isinstance(fetch_url, str) or not is_allowed_wikimedia_url(fetch_url):
            return CachedImageFile(image_bytes=None, content_type=mime, from_cache=False)

        headers = {"User-Agent": USER_AGENT}
        try:
            async with httpx.AsyncClient(
                timeout=max(self.timeout_sec, 15.0),
                headers=headers,
                follow_redirects=False,
            ) as client:
                resp = await client.get(fetch_url)
                # Gère une redirection interne stricte uniquement vers un hôte Wikimedia autorisé
                if resp.is_redirect:
                    loc = resp.headers.get("location")
                    if isinstance(loc, str) and is_allowed_wikimedia_url(loc):
                        resp = await client.get(loc)
                resp.raise_for_status()
                ctype = resp.headers.get("content-type", mime).split(";")[0].strip().lower()
                if (
                    not resp.content
                    or ctype not in ALLOWED_MIMES
                    or len(resp.content) > MAX_IMAGE_BYTES
                ):
                    return CachedImageFile(image_bytes=None, content_type=mime, from_cache=False)
                await asyncio.to_thread(self._write_atomic, img_path, resp.content)
                return CachedImageFile(
                    image_bytes=resp.content, content_type=ctype, from_cache=False
                )
        except httpx.HTTPError:
            return CachedImageFile(image_bytes=None, content_type=mime, from_cache=False)

    async def fetch_thumbnail(self, target: Target) -> CachedImageFile:
        """Télécharge (ou lit en cache disque) la petite vignette Wikimedia de la cible.

        Renvoie ``image_bytes=None`` si la cible n'a pas de photo Wikimedia ou si le réseau
        est indisponible : l'appelant se replie alors sur un relevé du ciel.
        """
        none = CachedImageFile(image_bytes=None, content_type="image/jpeg", from_cache=False)
        thumb_path = self._thumb_path(target.id)
        if thumb_path.is_file() and thumb_path.stat().st_size > 0:
            data = await asyncio.to_thread(thumb_path.read_bytes)
            # Le type MIME est retrouvé par le navigateur (JPEG/PNG/WebP reniflés).
            return CachedImageFile(image_bytes=data, content_type="image/jpeg", from_cache=True)

        await self.get_reference_image(target)
        meta = await asyncio.to_thread(self._read_json, self._meta_path(target.id))
        if not meta or not meta.get("found"):
            return none
        orig = meta.get("original_url")
        orig_url = orig if isinstance(orig, str) and is_allowed_wikimedia_url(orig) else None
        width = meta.get("width")
        if isinstance(width, int) and width <= THUMB_WIDTH_PX:
            url = orig_url
        else:
            url = build_wikimedia_thumb_url(orig_url, THUMB_WIDTH_PX)
        if url is None:
            return none

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_sec,
                headers={"User-Agent": USER_AGENT},
                follow_redirects=False,
            ) as client:
                resp = await client.get(url)
                resp.raise_for_status()
        except httpx.HTTPError:
            return none
        ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
        if not resp.content or ctype not in ALLOWED_MIMES or len(resp.content) > MAX_IMAGE_BYTES:
            return none
        await asyncio.to_thread(self._write_atomic, thumb_path, resp.content)
        return CachedImageFile(image_bytes=resp.content, content_type=ctype, from_cache=False)
