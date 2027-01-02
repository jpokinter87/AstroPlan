"""Moteur de recommandation de filtres selon l'objet, le capteur, la Lune et le Bortle."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from astroplan.domain.models import (
    FilterCode,
    FilterRecommendation,
    FilterShare,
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


def compute_filter_split(
    target_type: ObjectType,
    sensor_type: SensorType,
    owned_filters: Sequence[FilterCode],
    severity: float,
    high_pl: bool,
    slot_minutes: float | None = None,
    logged_minutes_by_filter: Mapping[str, float] | None = None,
) -> tuple[list[FilterShare], str | None]:
    """Répartition conseillée du temps entre filtres + couche prioritaire si journal renseigné."""
    owned = set(owned_filters)
    ratios: list[tuple[FilterCode, int]] = []
    hint: str | None = None

    if sensor_type == SensorType.MONO:
        if target_type in NARROWBAND_TYPES:
            has_sii = FilterCode.SII in owned or not owned
            if severity >= 0.35:
                if has_sii:
                    ratios = [(FilterCode.HA, 60), (FilterCode.SII, 40)]
                    hint = "Sous Lune, concentrer sur Ha/SII et reporter OIII aux heures sans Lune."
                else:
                    ratios = [(FilterCode.HA, 100)]
                    hint = "Sous Lune, privilégier Ha et reporter OIII aux heures sans Lune."
            elif has_sii:
                ratios = [(FilterCode.HA, 40), (FilterCode.OIII, 35), (FilterCode.SII, 25)]
            else:
                ratios = [(FilterCode.HA, 55), (FilterCode.OIII, 45)]
        elif target_type == ObjectType.MIX:
            if severity >= 0.45:
                ratios = [(FilterCode.HA, 100)]
                hint = "Sous forte Lune, concentrer sur Ha et garder LRGB pour les nuits noires."
            else:
                ratios = [
                    (FilterCode.L, 35),
                    (FilterCode.HA, 25),
                    (FilterCode.R, 14),
                    (FilterCode.G, 13),
                    (FilterCode.B, 13),
                ]
        elif target_type in BROADBAND_FAINT_TYPES:
            if target_type == ObjectType.G and FilterCode.HA in owned:
                ratios = [
                    (FilterCode.L, 40),
                    (FilterCode.R, 15),
                    (FilterCode.G, 15),
                    (FilterCode.B, 15),
                    (FilterCode.HA, 15),
                ]
            else:
                ratios = [
                    (FilterCode.L, 50),
                    (FilterCode.R, 17),
                    (FilterCode.G, 16),
                    (FilterCode.B, 17),
                ]
        else:  # Amas
            if FilterCode.L in owned or not owned:
                ratios = [
                    (FilterCode.L, 40),
                    (FilterCode.R, 20),
                    (FilterCode.G, 20),
                    (FilterCode.B, 20),
                ]
            else:
                ratios = [(FilterCode.R, 34), (FilterCode.G, 33), (FilterCode.B, 33)]
    else:  # OSC
        if target_type in NARROWBAND_TYPES:
            if FilterCode.DUAL_HA_OIII in owned and FilterCode.DUAL_SII_OIII in owned:
                ratios = [(FilterCode.DUAL_HA_OIII, 65), (FilterCode.DUAL_SII_OIII, 35)]
                hint = "Palette SHO couleur : combiner Dual Ha/OIII et Dual SII/OIII."
            elif (
                FilterCode.DUAL_HA_OIII in owned
                and FilterCode.UV_IR_CUT in owned
                and severity < 0.35
            ):
                ratios = [(FilterCode.DUAL_HA_OIII, 85), (FilterCode.UV_IR_CUT, 15)]
                hint = "15 % en UV/IR Cut pour des couleurs d'étoiles naturelles."
        elif target_type == ObjectType.MIX and severity < 0.45:
            bb = (
                FilterCode.L_PRO
                if (high_pl and FilterCode.L_PRO in owned)
                else FilterCode.UV_IR_CUT
            )
            if FilterCode.DUAL_HA_OIII in owned and bb in owned:
                ratios = [(bb, 65), (FilterCode.DUAL_HA_OIII, 35)]
                hint = "Large bande pour la réflexion + Dual Ha/OIII pour les filaments Hα."

    if len(ratios) < 2:
        return [], hint

    logged = logged_minutes_by_filter or {}
    shares: list[FilterShare] = []
    for code, pct in ratios:
        mins = round(slot_minutes * pct / 100.0, 0) if slot_minutes is not None else None
        logged_min = round(float(logged.get(code.value, 0.0)), 1)
        shares.append(
            FilterShare(filter_code=code, pct=pct, minutes=mins, logged_minutes=logged_min)
        )

    total_logged = sum(s.logged_minutes for s in shares)
    if total_logged > 0.0:
        # Couche la plus en retard par rapport à sa part cible
        lagging = max(shares, key=lambda s: (s.pct / 100.0) - (s.logged_minutes / total_logged))
        actual_pct = round((lagging.logged_minutes / total_logged) * 100.0)
        if actual_pct + 8 < lagging.pct:
            lag_txt = (
                f"Couche en retard au journal : {lagging.filter_code.value} "
                f"({lagging.logged_minutes:.0f} min consignées, {actual_pct} % vs {lagging.pct} %)."
            )
            hint = f"{lag_txt} {hint}".strip() if hint else lag_txt

    return shares, hint


def recommend_filters(
    target_type: ObjectType,
    sensor_type: SensorType,
    bortle_class: int,
    moon_illumination_pct: float = 0.0,
    moon_separation_deg: float | None = None,
    moon_up: bool = False,
    owned_filters: Sequence[FilterCode] = (),
    slot_minutes: float | None = None,
    logged_minutes_by_filter: Mapping[str, float] | None = None,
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

    elif target_type in BROADBAND_FAINT_TYPES or target_type == ObjectType.COMET:
        is_comet = target_type == ObjectType.COMET
        if sensor_type == SensorType.OSC:
            if high_pl:
                ideal = [FilterCode.L_PRO, FilterCode.UV_IR_CUT]
                strategy = "Anti-PL large bande (L-Pro) ou UV/IR Cut"
                rationale = (
                    "Comète : spectre continu (poussière) et raies C2/CN — utiliser un filtre "
                    "large bande et éviter la bande étroite Hα/OIII."
                    if is_comet
                    else (
                        "Objet à spectre continu (galaxie/réflexion/poussière) : éviter les "
                        "filtres bande étroite qui coupent le signal utile."
                    )
                )
            else:
                ideal = [FilterCode.UV_IR_CUT]
                strategy = "UV/IR Cut (large bande)"
                rationale = (
                    "Comète : un filtre UV/IR Cut préserve la coma verte (C2) et la queue de "
                    "poussière ; éviter les filtres bande étroite."
                    if is_comet
                    else "Objet à spectre continu : un simple filtre UV/IR Cut maximise la lumière "
                    "collectée sans altérer l'équilibre chromatique."
                )
        else:
            ideal = [FilterCode.L, FilterCode.R, FilterCode.G, FilterCode.B]
            strategy = "LRGB" + (" (+ Ha optionnel)" if target_type == ObjectType.G else "")
            rationale = (
                "Comète en monochrome : LRGB avec poses courtes pour éviter le filé dû au "
                "déplacement propre de la comète."
                if is_comet
                else "Spectre continu en mono : la luminance L maximise le signal des faibles "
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

    shares, split_hint = compute_filter_split(
        target_type=target_type,
        sensor_type=sensor_type,
        owned_filters=owned_filters,
        severity=severity,
        high_pl=high_pl,
        slot_minutes=slot_minutes,
        logged_minutes_by_filter=logged_minutes_by_filter,
    )

    return FilterRecommendation(
        strategy_name=strategy,
        ideal_filters=ideal,
        matched_owned_filters=matched,
        missing_filter_hint=missing_hint,
        moon_warning=moon_warning,
        rationale_fr=rationale,
        filter_shares=shares,
        split_hint_fr=split_hint,
    )
