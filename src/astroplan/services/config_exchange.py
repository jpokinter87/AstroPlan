"""Échange de configuration entre deux installations (PC ⇄ téléphone).

Le fichier porte les sites (horizon compris), les rigs, les orientations du capteur et les
choix par défaut. L'import fusionne **par identifiant** et ne supprime jamais rien.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime

from pydantic import BaseModel, Field, ValidationError, model_validator

from astroplan.domain.horizon import normalize_horizon
from astroplan.domain.models import Rig, Site
from astroplan.storage.repositories import RigRepository, SiteRepository, detect_timezone

CONFIG_FORMAT = 1
# Identifiants créés par AstroPlan : uuid tronqué ; rien d'autre ne doit entrer par l'import.
_SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")


class ConfigFormatError(ValueError):
    """Fichier illisible, d'un format inconnu ou incohérent (message en français)."""


class Orientation(BaseModel):
    rig_id: str
    target_id: str
    camera_pa_deg: float = Field(ge=0.0, lt=180.0, allow_inf_nan=False)


class ConfigBundle(BaseModel):
    format: int = CONFIG_FORMAT
    app_version: str = ""
    exported_at: str = ""
    sites: list[Site] = Field(default_factory=list)
    rigs: list[Rig] = Field(default_factory=list)
    orientations: list[Orientation] = Field(default_factory=list)
    default_site_id: str | None = None
    default_rig_id: str | None = None

    @model_validator(mode="after")
    def _ids_are_usable(self) -> ConfigBundle:
        for label, ids in (
            ("site", [s.id for s in self.sites]),
            ("rig", [r.id for r in self.rigs]),
        ):
            if any(not i for i in ids):
                raise ValueError(f"un {label} n'a pas d'identifiant")
            if any(not _SAFE_ID.fullmatch(i) for i in ids):
                raise ValueError(f"identifiant de {label} invalide (lettres, chiffres, - et _)")
            if len(set(ids)) != len(ids):
                raise ValueError(f"deux {label}s portent le même identifiant")
        if self.default_site_id and self.default_site_id not in {s.id for s in self.sites}:
            raise ValueError("le site par défaut ne figure pas dans le fichier")
        if self.default_rig_id and self.default_rig_id not in {r.id for r in self.rigs}:
            raise ValueError("le rig par défaut ne figure pas dans le fichier")
        return self


class ImportReport(BaseModel):
    """Ce que l'import change (ou changerait, en aperçu)."""

    dry_run: bool
    sites_new: list[str] = Field(default_factory=list)
    sites_updated: list[str] = Field(default_factory=list)
    sites_unchanged: list[str] = Field(default_factory=list)
    rigs_new: list[str] = Field(default_factory=list)
    rigs_updated: list[str] = Field(default_factory=list)
    rigs_unchanged: list[str] = Field(default_factory=list)
    orientations_new: int = 0
    orientations_updated: int = 0
    # Renseignés seulement quand le choix par défaut change.
    default_site_name: str | None = None
    default_rig_name: str | None = None


def export_config(sites: SiteRepository, rigs: RigRepository, app_version: str) -> ConfigBundle:
    all_sites = sites.list_all()
    all_rigs = rigs.list_all()
    return ConfigBundle(
        app_version=app_version,
        exported_at=datetime.now(UTC).isoformat(timespec="seconds"),
        sites=all_sites,
        rigs=all_rigs,
        orientations=[
            Orientation(rig_id=r, target_id=t, camera_pa_deg=a) for r, t, a in rigs.list_camera_pa()
        ],
        default_site_id=next((s.id for s in all_sites if s.is_default), None),
        default_rig_id=next((r.id for r in all_rigs if r.is_default), None),
    )


def parse_config(raw: bytes) -> ConfigBundle:
    """Lit un fichier exporté ; lève `ConfigFormatError` avec un message lisible sinon."""
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ConfigFormatError(
            "Ce fichier n'est pas une configuration AstroPlan (JSON illisible)."
        ) from exc
    if not isinstance(data, dict) or "format" not in data:
        raise ConfigFormatError("Ce fichier n'est pas une configuration AstroPlan.")
    if data["format"] != CONFIG_FORMAT:
        raise ConfigFormatError(
            f"Format de configuration {data['format']!r} inconnu : mettez AstroPlan à jour."
        )
    try:
        return ConfigBundle.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise ConfigFormatError(f"Configuration invalide ({where} : {first['msg']}).") from exc


def _comparable_site(site: Site) -> dict[str, object]:
    tz = site.timezone or detect_timezone(site.latitude_deg, site.longitude_deg)
    normalized = site.model_copy(
        update={"timezone": tz, "horizon_points": normalize_horizon(site.horizon_points)}
    )
    return normalized.model_dump(exclude={"is_default"})


def import_config(
    bundle: ConfigBundle, sites: SiteRepository, rigs: RigRepository, dry_run: bool
) -> ImportReport:
    # Une seule transaction : un échec en cours de route n'écrit rien.
    with sites.db.transaction():
        return _import_config(bundle, sites, rigs, dry_run)


def _import_config(
    bundle: ConfigBundle, sites: SiteRepository, rigs: RigRepository, dry_run: bool
) -> ImportReport:
    report = ImportReport(dry_run=dry_run)
    # Relevés avant toute écriture, pour que l'aperçu et l'import disent la même chose.
    current_default_site = next((s.id for s in sites.list_all() if s.is_default), None)
    current_default_rig = next((r.id for r in rigs.list_all() if r.is_default), None)

    for site in bundle.sites:
        current = sites.get(site.id)
        if current is None:
            report.sites_new.append(site.name)
        elif _comparable_site(current) == _comparable_site(site):
            report.sites_unchanged.append(site.name)
            continue
        else:
            report.sites_updated.append(site.name)
        if not dry_run:
            sites.upsert(site)

    for rig in bundle.rigs:
        current_rig = rigs.get(rig.id)
        if current_rig is None:
            report.rigs_new.append(rig.name)
        elif current_rig.model_dump(exclude={"is_default"}) == rig.model_dump(
            exclude={"is_default"}
        ):
            report.rigs_unchanged.append(rig.name)
            continue
        else:
            report.rigs_updated.append(rig.name)
        if not dry_run:
            rigs.upsert(rig)

    # Une orientation n'a de sens que pour un rig présent après l'import.
    known_rigs = {r.id for r in bundle.rigs} | {r.id for r in rigs.list_all()}
    for o in bundle.orientations:
        if o.rig_id not in known_rigs:
            continue
        current_pa = rigs.get_camera_pa(o.rig_id, o.target_id)
        if current_pa == o.camera_pa_deg:
            continue
        if current_pa is None:
            report.orientations_new += 1
        else:
            report.orientations_updated += 1
        if not dry_run:
            rigs.set_camera_pa(o.rig_id, o.target_id, o.camera_pa_deg)

    if bundle.default_site_id and bundle.default_site_id != current_default_site:
        report.default_site_name = next(
            s.name for s in bundle.sites if s.id == bundle.default_site_id
        )
        if not dry_run:
            sites.set_default(bundle.default_site_id)

    if bundle.default_rig_id and bundle.default_rig_id != current_default_rig:
        report.default_rig_name = next(r.name for r in bundle.rigs if r.id == bundle.default_rig_id)
        if not dry_run:
            rigs.set_default(bundle.default_rig_id)

    return report
