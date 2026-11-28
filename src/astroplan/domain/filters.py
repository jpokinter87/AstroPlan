"""Moteur de recommandation de filtres selon l'objet, le capteur, la Lune et le Bortle."""

from __future__ import annotations

from collections.abc import Sequence

from astroplan.domain.models import (
    FilterCode,
    FilterRecommendation,
    ObjectType,
    SensorType,
)

NARROWBAND_TYPES = {ObjectType.HII, ObjectType.SNR, ObjectType.PN}
BROADBAND_FAINT_TYPES = {ObjectType.G, ObjectType.RN, ObjectType.DN}
CLUSTER_TYPES = {ObjectType.GCL, ObjectType.OCL}


def compute_moon_severity(
    moon_illumination_pct: float,
    moon_separation_deg: float | None,
    moon_up: bool,
) -> float:
    """Retourne une sévérité lunaire dans [0.0, 1.0] (0 = aucun impact, 1 = critique)."""
    if not moon_up or moon_illumination_pct < 5.0:
        return 0.0
    illum_factor = moon_illumination_pct / 100.0
    if moon_separation_deg is None:
        sep_factor = 0.6
    elif moon_separation_deg < 25.0:
        sep_factor = 1.0
    elif moon_separation_deg < 50.0:
        sep_factor = 0.85
    elif moon_separation_deg < 90.0:
        sep_factor = 0.6
    else:
        sep_factor = 0.4
    return min(1.0, round(illum_factor * sep_factor, 3))


def recommend_filters(
    target_type: ObjectType,
    sensor_type: SensorType,
    bortle_class: int,
    moon_illumination_pct: float = 0.0,
    moon_separation_deg: float | None = None,
    moon_up: bool = False,
    owned_filters: Sequence[FilterCode] = (),
) -> FilterRecommendation:
    """Recommande la stratégie de filtres optimale et indique la correspondance matériel."""
    owned_set = set(owned_filters)
    severity = compute_moon_severity(moon_illumination_pct, moon_separation_deg, moon_up)
    high_pl = bortle_class >= 5
    moon_warning: str | None = None

    if target_type in NARROWBAND_TYPES:
        if sensor_type == SensorType.OSC:
            if severity >= 0.25 or high_pl:
                ideal = [FilterCode.DUAL_HA_OIII, FilterCode.DUAL_SII_OIII]
                strategy = "Dual-Band Ha/OIII (3–7 nm)"
                rationale = (
                    "Nébuleuse en émission / rémanent : le Dual-Band Ha/OIII isole les raies "
                    "principales et rejette efficacement la Lune et la pollution lumineuse."
                )
            else:
                ideal = [FilterCode.DUAL_HA_OIII, FilterCode.CLS_UHC, FilterCode.UV_IR_CUT]
                strategy = "Dual-Band Ha/OIII (ou UV/IR Cut sous ciel noir)"
                rationale = (
                    "Sous ciel sombre sans Lune, un Dual-Band booste le contraste des nébuleuses "
                    "tandis qu'un UV/IR Cut préserve les couleurs naturelles des étoiles."
                )
            if moon_up and moon_separation_deg is not None and moon_separation_deg < 25.0:
                moon_warning = (
                    f"Lune très proche ({moon_separation_deg:.0f}°, "
                    f"{moon_illumination_pct:.0f} %) : fort gradient de fond de ciel "
                    "même en bande étroite."
                )
        else:  # MONO
            ideal = [FilterCode.HA, FilterCode.OIII, FilterCode.SII]
            strategy = "Bande étroite SHO (Ha / OIII / SII) ou HOO"
            rationale = (
                "Caméra monochrome sur cible d'émission : la bande étroite (Ha/OIII/SII) offre "
                "un rapport signal/bruit maximal même avec Lune ou pollution lumineuse."
            )
            if moon_up and moon_separation_deg is not None and moon_separation_deg < 30.0:
                moon_warning = (
                    f"Lune proche ({moon_separation_deg:.0f}°) : privilégier la couche Ha cette "
                    "nuit et reporter OIII."
                )

    elif target_type == ObjectType.MIX:
        if sensor_type == SensorType.OSC:
            if severity >= 0.45:
                ideal = [FilterCode.DUAL_HA_OIII]
                strategy = "Dual-Band Ha/OIII (compromis sous Lune)"
                rationale = (
                    "Nébuleuse mixte sous forte Lune : le Dual-Band sauve la composante Hα/OIII, "
                    "au prix de la nébuleuse par réflexion bleue."
                )
                moon_warning = (
                    f"Lune à {moon_illumination_pct:.0f} % : les parties par réflexion seront "
                    "noyées ; privilégier une nuit sans Lune pour le spectre complet."
                )
            elif high_pl:
                ideal = [FilterCode.L_PRO, FilterCode.UV_IR_CUT]
                strategy = "Anti-PL large bande (L-Pro) ou UV/IR Cut"
                rationale = (
                    "Préserve à la fois les zones en émission et la poussière par réflexion tout "
                    "en atténuant la pollution lumineuse."
                )
            else:
                ideal = [FilterCode.UV_IR_CUT]
                strategy = "UV/IR Cut (spectre large naturel)"
                rationale = (
                    "Sous ciel noir, l'UV/IR Cut capture fidèlement les régions HII rouges et "
                    "les nébuleuses par réflexion bleues."
                )
        else:
            ideal = [FilterCode.L, FilterCode.R, FilterCode.G, FilterCode.B, FilterCode.HA]
            strategy = "LRGB + couche Ha"
            rationale = (
                "LRGB pour la réflexion et les couleurs stellaires, renforcé par une couche Ha "
                "pour les filaments d'émission."
            )
            if severity >= 0.45:
                moon_warning = (
                    f"Lune à {moon_illumination_pct:.0f} % : shooter la couche Ha ce soir et "
                    "réserver le LRGB à une nuit sans Lune."
                )

    elif target_type in BROADBAND_FAINT_TYPES:
        if sensor_type == SensorType.OSC:
            if high_pl:
                ideal = [FilterCode.L_PRO, FilterCode.UV_IR_CUT]
                strategy = "Anti-PL large bande (L-Pro) ou UV/IR Cut"
                rationale = (
                    "Objet à spectre continu (galaxie/réflexion/poussière) : éviter les filtres "
                    "bande étroite qui coupent le signal utile."
                )
            else:
                ideal = [FilterCode.UV_IR_CUT]
                strategy = "UV/IR Cut (large bande)"
                rationale = (
                    "Objet à spectre continu : un simple filtre UV/IR Cut maximise la lumière "
                    "collectée sans altérer l'équilibre chromatique."
                )
        else:
            ideal = [FilterCode.L, FilterCode.R, FilterCode.G, FilterCode.B]
            strategy = "LRGB" + (" (+ Ha optionnel)" if target_type == ObjectType.G else "")
            rationale = (
                "Spectre continu en mono : la luminance L maximise le signal des faibles "
                "extensions, complétée par RGB."
            )

        if severity >= 0.35:
            sep_txt = f" à {moon_separation_deg:.0f}°" if moon_separation_deg is not None else ""
            moon_warning = (
                f"Conditions défavorables pour cet objet large bande "
                f"(Lune {moon_illumination_pct:.0f} %{sep_txt}) : contraste fortement dégradé."
            )

    else:  # Amas globulaires / ouverts
        if sensor_type == SensorType.OSC:
            ideal = [FilterCode.UV_IR_CUT, FilterCode.L_PRO] if high_pl else [FilterCode.UV_IR_CUT]
            strategy = "UV/IR Cut" + (" ou L-Pro" if high_pl else "")
            rationale = "Les amas d'étoiles émettent en spectre continu : filtre UV/IR Cut idéal."
        else:
            ideal = [FilterCode.L, FilterCode.R, FilterCode.G, FilterCode.B]
            strategy = "RGB ou LRGB"
            rationale = (
                "Couleurs stellaires fidèles en RGB/LRGB avec poses courtes "
                "pour ne pas saturer le cœur."
            )
        if severity >= 0.65:
            moon_warning = (
                f"Lune lumineuse ({moon_illumination_pct:.0f} %) : les amas restent faisables "
                "mais avec un fond de ciel plus brillant."
            )

    matched = [f for f in ideal if f in owned_set]
    missing_hint: str | None = None
    if owned_set and not matched:
        missing_hint = (
            f"Aucun de tes filtres enregistrés ne correspond exactement à « {strategy} ». "
            f"Filtre conseillé : {ideal[0].value}."
        )
    elif not owned_set:
        missing_hint = (
            "Ajoute tes filtres dans la configuration du rig pour voir les correspondances."
        )

    return FilterRecommendation(
        strategy_name=strategy,
        ideal_filters=ideal,
        matched_owned_filters=matched,
        missing_filter_hint=missing_hint,
        moon_warning=moon_warning,
        rationale_fr=rationale,
    )
