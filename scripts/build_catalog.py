"""Construit les fichiers catalogue embarqués (OpenNGC + enrichissement curaté FR).

Source astronomique : OpenNGC (https://github.com/mattiaverga/OpenNGC), licence CC-BY-SA-4.0.
Exécution ponctuelle (non requise au runtime) :
    uv run python scripts/build_catalog.py
"""

from __future__ import annotations

import csv
import gzip
import io
import json
from pathlib import Path
from typing import Any

import httpx
from scripts.advanced_targets import ADVANCED_EXTRA_TARGETS, ADVANCED_OPENNGC_OVERRIDES
from scripts.stellarium_catalog import enrich_curated_with_stellarium

NGC_URL = "https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv"
ADDENDUM_URL = (
    "https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/addendum.csv"
)

TYPE_MAP: dict[str, str] = {
    "G": "G",
    "GPair": "G",
    "GTrpl": "G",
    "GGroup": "G",
    "HII": "HII",
    "EmN": "HII",
    "SNR": "SNR",
    "PN": "PN",
    "RfN": "RN",
    "RN": "RN",
    "DrkN": "DN",
    "GCl": "GCl",
    "OCl": "OCl",
    "Cl+N": "MIX",
    "Neb": "MIX",
}

# Cibles phares curatées : (clé_lookup, nom_fr, type_override, maj_arcmin, min_arcmin, pa, diff, rank, desc_fr)
# Si une cible n'existe pas dans OpenNGC, un bloc EXTRA_TARGETS fournit ses coordonnées J2000.
CURATED_OVERRIDES: dict[str, dict[str, Any]] = {
    "M1": {
        "common_name_fr": "Nébuleuse du Crabe",
        "object_type": "SNR",
        "major_axis_arcmin": 6.0,
        "minor_axis_arcmin": 4.0,
        "difficulty": "intermediaire",
        "curated_rank": 15,
        "description_fr": "Rémanent de la supernova de 1054 dans le Taureau. Filaments Hα et OIII très fins qui récompensent les focales moyennes à longues.",
    },
    "M8": {
        "common_name_fr": "Nébuleuse de la Lagune",
        "object_type": "HII",
        "major_axis_arcmin": 90.0,
        "minor_axis_arcmin": 40.0,
        "difficulty": "facile",
        "curated_rank": 6,
        "description_fr": "Immense nébuleuse en émission d'été dans le Sagittaire, très brillante. Souvent cadrée avec la Trifide (M20) aux courtes focales.",
    },
    "M13": {
        "common_name_fr": "Grand Amas d'Hercule",
        "object_type": "GCl",
        "major_axis_arcmin": 20.0,
        "minor_axis_arcmin": 20.0,
        "difficulty": "facile",
        "curated_rank": 18,
        "description_fr": "Le plus célèbre amas globulaire boréal. Prévoir des poses courtes (30–60 s) pour ne pas saturer le cœur et conserver la couleur des étoiles.",
    },
    "M16": {
        "common_name_fr": "Nébuleuse de l'Aigle (Piliers de la Création)",
        "object_type": "HII",
        "major_axis_arcmin": 35.0,
        "minor_axis_arcmin": 28.0,
        "difficulty": "facile",
        "curated_rank": 9,
        "description_fr": "Région HII emblématique abritant les Piliers de la Création. Spectaculaire en Dual-Band Ha/OIII comme en palette SHO.",
    },
    "M17": {
        "common_name_fr": "Nébuleuse Oméga (du Cygne)",
        "object_type": "HII",
        "major_axis_arcmin": 40.0,
        "minor_axis_arcmin": 30.0,
        "difficulty": "facile",
        "curated_rank": 14,
        "description_fr": "Nébuleuse en émission très lumineuse dans le Sagittaire, riche en volutes sombres et extensions faibles autour du cœur.",
    },
    "M20": {
        "common_name_fr": "Nébuleuse Trifide",
        "object_type": "MIX",
        "major_axis_arcmin": 28.0,
        "minor_axis_arcmin": 28.0,
        "difficulty": "facile",
        "curated_rank": 12,
        "description_fr": "Superbe contraste entre nébuleuse en émission rouge divisée en trois lobes sombres et nébuleuse par réflexion bleue. Idéale en spectre large.",
    },
    "M27": {
        "common_name_fr": "Nébuleuse de l'Haltère (Dumbbell)",
        "object_type": "PN",
        "major_axis_arcmin": 8.0,
        "minor_axis_arcmin": 5.7,
        "difficulty": "facile",
        "curated_rank": 16,
        "description_fr": "Grande nébuleuse planétaire brillante du Petit Renard. De longues poses en OIII/Ha révèlent une coquille externe très étendue.",
    },
    "M31": {
        "common_name_fr": "Galaxie d'Andromède",
        "object_type": "G",
        "major_axis_arcmin": 178.0,
        "minor_axis_arcmin": 63.0,
        "position_angle_deg": 35.0,
        "difficulty": "facile",
        "curated_rank": 1,
        "min_sky": "SUBURBAN",  # noyau très brillant : accessible en périurbain (audit I4)
        "description_fr": "Notre grande voisine spirale accompagnée de M32 et M110. Très étendue (3°) : idéale aux courtes focales ou en mosaïque, avec poses HDR pour le noyau.",
    },
    "M33": {
        "common_name_fr": "Galaxie du Triangle",
        "object_type": "G",
        "major_axis_arcmin": 68.0,
        "minor_axis_arcmin": 42.0,
        "position_angle_deg": 23.0,
        "difficulty": "intermediaire",
        "curated_rank": 10,
        "description_fr": "Spirale vue de face de faible brillance de surface mais riche en nébuleuses HII (NGC 604). Nécessite un ciel sombre sans Lune.",
    },
    "M42": {
        "common_name_fr": "Grande Nébuleuse d'Orion",
        "object_type": "MIX",
        "major_axis_arcmin": 85.0,
        "minor_axis_arcmin": 60.0,
        "position_angle_deg": 0.0,
        "difficulty": "facile",
        "curated_rank": 2,
        "description_fr": "La reine du ciel d'hiver. Dynamique extrême : combiner poses courtes (10–15 s) pour le Trapèze et poses longues (120–300 s) pour les poussières périphériques.",
    },
    "M45": {
        "common_name_fr": "Les Pléiades",
        "object_type": "RN",
        "major_axis_arcmin": 120.0,
        "minor_axis_arcmin": 100.0,
        "difficulty": "facile",
        "curated_rank": 4,
        "description_fr": "Célèbre amas ouvert baigné de nébulosités bleues par réflexion. À photographier en spectre large (UV/IR Cut / LRGB) sous ciel sans Lune.",
    },
    "M51": {
        "common_name_fr": "Galaxie du Tourbillon",
        "object_type": "G",
        "major_axis_arcmin": 11.2,
        "minor_axis_arcmin": 6.9,
        "difficulty": "facile",
        "curated_rank": 8,
        "description_fr": "Spirale en interaction avec NGC 5195 dans les Chiens de Chasse. Bras spiraux très contrastés et pont de marée spectaculaire.",
    },
    "M57": {
        "common_name_fr": "Nébuleuse de la Lyre (Anneau)",
        "object_type": "PN",
        "major_axis_arcmin": 1.5,
        "minor_axis_arcmin": 1.1,
        "difficulty": "intermediaire",
        "curated_rank": 35,
        "description_fr": "Nébuleuse planétaire compacte et très brillante. Demande une longue focale pour révéler l'anneau et son faible halo externe.",
    },
    "M63": {
        "common_name_fr": "Galaxie du Tournesol",
        "object_type": "G",
        "major_axis_arcmin": 12.6,
        "minor_axis_arcmin": 7.5,
        "position_angle_deg": 105.0,
        "difficulty": "intermediaire",
        "curated_rank": 29,
        "description_fr": "Galaxie spirale floculente aux nombreux bras finement découpés et halo de marée faible pour les longues intégrations.",
    },
    "M64": {
        "common_name_fr": "Galaxie de l'Œil Noir",
        "object_type": "G",
        "major_axis_arcmin": 10.0,
        "minor_axis_arcmin": 5.4,
        "position_angle_deg": 115.0,
        "difficulty": "intermediaire",
        "curated_rank": 38,
        "description_fr": "Célèbre bande de poussière sombre entourant le noyau brillant dans la Chevelure de Bérénice.",
    },
    "M65": {
        "common_name_fr": "Triplet du Lion (M65 / M66 / NGC 3628)",
        "object_type": "G",
        "major_axis_arcmin": 42.0,
        "minor_axis_arcmin": 32.0,
        "difficulty": "facile",
        "curated_rank": 13,
        "description_fr": "Trio de galaxies emblématique du printemps. Cadrer légèrement vers l'Est pour réunir M65, M66 et la galaxie du Hamburger (NGC 3628).",
    },
    "M78": {
        "common_name_fr": "Nébuleuse M78 (Orion)",
        "object_type": "RN",
        "major_axis_arcmin": 20.0,
        "minor_axis_arcmin": 15.0,
        "difficulty": "difficile",
        "curated_rank": 24,
        "description_fr": "La plus brillante nébuleuse par réflexion d'Orion, entourée de sombres nuages moléculaires. Exige un bon ciel noir sans Lune.",
    },
    "M81": {
        "common_name_fr": "Galaxie de Bode (couple M81 / M82)",
        "object_type": "G",
        "major_axis_arcmin": 26.9,
        "minor_axis_arcmin": 14.1,
        "position_angle_deg": 157.0,
        "difficulty": "facile",
        "curated_rank": 7,
        "description_fr": "Superbe spirale de la Grande Ourse, souvent cadrée avec la galaxie du Cigare (M82) et entourée de cirrus galactiques (IFN) sous ciel noir.",
    },
    "M82": {
        "common_name_fr": "Galaxie du Cigare",
        "object_type": "G",
        "major_axis_arcmin": 11.2,
        "minor_axis_arcmin": 4.3,
        "position_angle_deg": 65.0,
        "difficulty": "facile",
        "curated_rank": 17,
        "description_fr": "Galaxie à sursaut de formation d'étoiles éjectant d'impressionnants filaments Hα perpendiculaires à son disque.",
    },
    "M97": {
        "common_name_fr": "Nébuleuse du Hibou",
        "object_type": "PN",
        "major_axis_arcmin": 3.4,
        "minor_axis_arcmin": 3.3,
        "difficulty": "intermediaire",
        "curated_rank": 33,
        "description_fr": "Nébuleuse planétaire bleutée de la Grande Ourse, souvent photographiée en duo avec la galaxie spirale M108 juste à côté.",
    },
    "M101": {
        "common_name_fr": "Galaxie du Moulinet",
        "object_type": "G",
        "major_axis_arcmin": 28.8,
        "minor_axis_arcmin": 26.9,
        "difficulty": "intermediaire",
        "curated_rank": 11,
        "description_fr": "Grande galaxie spirale vue de face dans la Grande Ourse, ponctuée de nombreuses régions HII roses. Demande un bon temps de pose total.",
    },
    "M104": {
        "common_name_fr": "Galaxie du Sombrero",
        "object_type": "G",
        "major_axis_arcmin": 8.7,
        "minor_axis_arcmin": 3.5,
        "position_angle_deg": 89.0,
        "difficulty": "intermediaire",
        "curated_rank": 22,
        "description_fr": "Disque de poussière très net vu presque par la tranche devant un halo lumineux impressionnant.",
    },
    "M106": {
        "common_name_fr": "Galaxie M106",
        "object_type": "G",
        "major_axis_arcmin": 18.6,
        "minor_axis_arcmin": 7.2,
        "position_angle_deg": 150.0,
        "difficulty": "intermediaire",
        "curated_rank": 21,
        "description_fr": "Grande spirale active des Chiens de Chasse possédant deux bras anomaux riches en Hα émanant de son noyau.",
    },
    "NGC7000": {
        "common_name_fr": "Nébuleuse de l'Amérique du Nord",
        "object_type": "HII",
        "major_axis_arcmin": 120.0,
        "minor_axis_arcmin": 100.0,
        "difficulty": "facile",
        "curated_rank": 3,
        "description_fr": "Immense région HII du Cygne dominée par le Mur du Cygne (Cygnus Wall). Parfaite en Dual-Band / SHO, souvent associée au Pélican (IC 5070).",
    },
    "IC5070": {
        "common_name_fr": "Nébuleuse du Pélican",
        "object_type": "HII",
        "major_axis_arcmin": 70.0,
        "minor_axis_arcmin": 55.0,
        "difficulty": "facile",
        "curated_rank": 19,
        "description_fr": "Voisine immédiate de NGC 7000, riche en piliers de poussière ionisés et fronts d'ionisation très photogéniques en bande étroite.",
    },
    "NGC6960": {
        "common_name_fr": "Petite Dentelle du Cygne (Balai de la Sorcière)",
        "object_type": "SNR",
        "major_axis_arcmin": 70.0,
        "minor_axis_arcmin": 25.0,
        "position_angle_deg": 15.0,
        "difficulty": "facile",
        "curated_rank": 5,
        "description_fr": "Arc ouest du rémanent de supernova des Dentelles du Cygne traversant l'étoile 52 Cygni. Filaments Ha et OIII d'une finesse exceptionnelle.",
    },
    "NGC6992": {
        "common_name_fr": "Grande Dentelle du Cygne (Est)",
        "object_type": "SNR",
        "major_axis_arcmin": 75.0,
        "minor_axis_arcmin": 25.0,
        "position_angle_deg": 155.0,
        "difficulty": "facile",
        "curated_rank": 7,
        "description_fr": "Arc oriental brillant des Dentelles du Cygne. Superbe en HOO / Dual-Band Ha-OIII, même sous une Lune modérée.",
    },
    "IC1805": {
        "common_name_fr": "Nébuleuse du Cœur",
        "object_type": "HII",
        "major_axis_arcmin": 150.0,
        "minor_axis_arcmin": 130.0,
        "difficulty": "intermediaire",
        "curated_rank": 6,
        "description_fr": "Vaste nébuleuse en émission de Cassiopée entourant l'amas Melotte 15. Excellente cible d'automne en Dual-Band ou SHO (mosaïque aux focales > 500 mm).",
    },
    "IC1848": {
        "common_name_fr": "Nébuleuse de l'Âme",
        "object_type": "HII",
        "major_axis_arcmin": 150.0,
        "minor_axis_arcmin": 75.0,
        "position_angle_deg": 90.0,
        "difficulty": "intermediaire",
        "curated_rank": 14,
        "description_fr": "Compagne de la nébuleuse du Cœur dans Cassiopée. Très riche en Hα et OIII, superbe en grand champ ou mosaïque.",
    },
    "NGC2237": {
        "common_name_fr": "Nébuleuse de la Rosette",
        "object_type": "HII",
        "major_axis_arcmin": 80.0,
        "minor_axis_arcmin": 80.0,
        "difficulty": "facile",
        "curated_rank": 5,
        "description_fr": "Incontournable couronne HII hivernale dans la Licorne entourant NGC 2244. Globules de Bok et superbe palette SHO / HOO.",
    },
    "IC434": {
        "common_name_fr": "Nébuleuse de la Tête de Cheval & Flamme",
        "object_type": "HII",
        "major_axis_arcmin": 90.0,
        "minor_axis_arcmin": 60.0,
        "difficulty": "facile",
        "curated_rank": 4,
        "description_fr": "Silhouette obscure B33 devant le rideau Hα IC 434, à côté de la Flamme (NGC 2024). Attention aux reflets de l'étoile brillante Alnitak.",
    },
    "NGC1499": {
        "common_name_fr": "Nébuleuse Californie",
        "object_type": "HII",
        "major_axis_arcmin": 145.0,
        "minor_axis_arcmin": 45.0,
        "position_angle_deg": 135.0,
        "difficulty": "facile",
        "curated_rank": 11,
        "description_fr": "Grand nuage Hα très étendu dans Persée, presque purement Hα. Idéale en grand champ ou mosaïque 2 panneaux.",
    },
    "IC1396": {
        "common_name_fr": "Nébuleuse de la Trompe d'Éléphant",
        "object_type": "HII",
        "major_axis_arcmin": 170.0,
        "minor_axis_arcmin": 140.0,
        "difficulty": "intermediaire",
        "curated_rank": 9,
        "description_fr": "Gigantesque complexe HII de Céphée abritant le célèbre globule de la Trompe d'Éléphant (IC 1396A). Cible reine de l'été/automne.",
    },
    "NGC281": {
        "common_name_fr": "Nébuleuse Pacman",
        "object_type": "HII",
        "major_axis_arcmin": 35.0,
        "minor_axis_arcmin": 30.0,
        "difficulty": "facile",
        "curated_rank": 16,
        "description_fr": "Nébuleuse en émission compacte de Cassiopée découpée par une bande sombre et parsemée de globules de Bok.",
    },
    "NGC7635": {
        "common_name_fr": "Nébuleuse de la Bulle",
        "object_type": "HII",
        "major_axis_arcmin": 15.0,
        "minor_axis_arcmin": 10.0,
        "difficulty": "intermediaire",
        "curated_rank": 20,
        "description_fr": "Bulle soufflée par une étoile massive de Cassiopée, souvent cadrée avec l'amas ouvert M52 et la nébuleuse voisine NGC 7538.",
    },
    "NGC6888": {
        "common_name_fr": "Nébuleuse du Croissant",
        "object_type": "HII",
        "major_axis_arcmin": 18.0,
        "minor_axis_arcmin": 12.0,
        "position_angle_deg": 35.0,
        "difficulty": "intermediaire",
        "curated_rank": 15,
        "description_fr": "Coquille d'une étoile Wolf-Rayet au cœur du Cygne. Superbe enveloppe bleutée en OIII autour des filaments Ha rouges.",
    },
    "NGC2264": {
        "common_name_fr": "Nébuleuse du Cône & Arbre de Noël",
        "object_type": "MIX",
        "major_axis_arcmin": 60.0,
        "minor_axis_arcmin": 40.0,
        "difficulty": "intermediaire",
        "curated_rank": 18,
        "description_fr": "Complexe hivernal fascinant mêlant émission Hα (Fourrure de Renard, Cône) et réflexion bleutée dans la Licorne.",
    },
    "NGC7380": {
        "common_name_fr": "Nébuleuse du Sorcier",
        "object_type": "HII",
        "major_axis_arcmin": 25.0,
        "minor_axis_arcmin": 20.0,
        "difficulty": "intermediaire",
        "curated_rank": 21,
        "description_fr": "Région HII très structurée de Céphée, magnifique en palette SHO ou Dual-Band Ha/OIII.",
    },
    "NGC7023": {
        "common_name_fr": "Nébuleuse de l'Iris",
        "object_type": "RN",
        "major_axis_arcmin": 18.0,
        "minor_axis_arcmin": 18.0,
        "difficulty": "intermediaire",
        "curated_rank": 19,
        "description_fr": "Cœur bleu lumineux enchâssé dans de riches nuages de poussière brune dans Céphée. Exige un ciel noir sans Lune en large bande.",
    },
    "IC405": {
        "common_name_fr": "Nébuleuse de l'Étoile Flamboyante",
        "object_type": "MIX",
        "major_axis_arcmin": 45.0,
        "minor_axis_arcmin": 30.0,
        "difficulty": "intermediaire",
        "curated_rank": 22,
        "description_fr": "Mélange d'émission Hα et de réflexion bleue autour de AE Aurigae dans le Cocher, souvent cadrée avec les Têtards (IC 410).",
    },
    "IC410": {
        "common_name_fr": "Nébuleuse des Têtards",
        "object_type": "HII",
        "major_axis_arcmin": 40.0,
        "minor_axis_arcmin": 35.0,
        "difficulty": "intermediaire",
        "curated_rank": 23,
        "description_fr": "Nébuleuse en émission du Cocher célèbre pour ses deux têtards de gaz ionisé. Superbe en SHO et Dual-Band.",
    },
    "IC443": {
        "common_name_fr": "Nébuleuse de la Méduse",
        "object_type": "SNR",
        "major_axis_arcmin": 50.0,
        "minor_axis_arcmin": 45.0,
        "difficulty": "intermediaire",
        "curated_rank": 20,
        "description_fr": "Rémanent de supernova hivernal dans les Gémeaux. Riche en filaments Hα et OIII délicats.",
    },
    "NGC2359": {
        "common_name_fr": "Casque de Thor",
        "object_type": "HII",
        "major_axis_arcmin": 10.0,
        "minor_axis_arcmin": 8.0,
        "difficulty": "intermediaire",
        "curated_rank": 25,
        "description_fr": "Bulle Wolf-Rayet spectaculaire dans le Grand Chien, très brillante en OIII. Basse sur l'horizon en France : surveiller l'horizon Sud.",
    },
    "NGC7293": {
        "common_name_fr": "Nébuleuse de l'Hélice",
        "object_type": "PN",
        "major_axis_arcmin": 25.0,
        "minor_axis_arcmin": 20.0,
        "difficulty": "intermediaire",
        "curated_rank": 24,
        "description_fr": "La plus grande nébuleuse planétaire brillante du ciel (Verseau). Basse en France métropolitaine : prévoir un horizon Sud dégagé.",
    },
    "NGC253": {
        "common_name_fr": "Galaxie du Sculpteur",
        "object_type": "G",
        "major_axis_arcmin": 27.5,
        "minor_axis_arcmin": 6.8,
        "position_angle_deg": 52.0,
        "difficulty": "intermediaire",
        "curated_rank": 27,
        "description_fr": "Superbe spirale lumineuse très structurée, basse au Sud en automne depuis l'Europe.",
    },
    "NGC891": {
        "common_name_fr": "Galaxie NGC 891 (par la tranche)",
        "object_type": "G",
        "major_axis_arcmin": 13.5,
        "minor_axis_arcmin": 2.5,
        "position_angle_deg": 22.0,
        "difficulty": "intermediaire",
        "curated_rank": 28,
        "description_fr": "Galaxie spirale vue exactement par la tranche dans Andromède, barrée d'une fine bande de poussière sombre.",
    },
    "NGC4565": {
        "common_name_fr": "Galaxie de l'Aiguille",
        "object_type": "G",
        "major_axis_arcmin": 15.9,
        "minor_axis_arcmin": 1.9,
        "position_angle_deg": 135.0,
        "difficulty": "facile",
        "curated_rank": 23,
        "description_fr": "Archétype de la galaxie vue par la tranche au printemps dans la Chevelure de Bérénice.",
    },
    "NGC4631": {
        "common_name_fr": "Galaxie de la Baleine",
        "object_type": "G",
        "major_axis_arcmin": 15.5,
        "minor_axis_arcmin": 2.7,
        "position_angle_deg": 86.0,
        "difficulty": "intermediaire",
        "curated_rank": 30,
        "description_fr": "Grande spirale déformée accompagnée de la galaxie de la Crosse (NGC 4656) toute proche.",
    },
    "NGC6946": {
        "common_name_fr": "Galaxie du Feu d'Artifice",
        "object_type": "G",
        "major_axis_arcmin": 11.5,
        "minor_axis_arcmin": 9.8,
        "difficulty": "intermediaire",
        "curated_rank": 31,
        "description_fr": "Spirale vue de face à la frontière Cygne/Céphée, souvent cadrée avec le riche amas ouvert NGC 6939.",
    },
    "NGC2024": {
        "common_name_fr": "Nébuleuse de la Flamme",
        "object_type": "HII",
        "major_axis_arcmin": 30.0,
        "minor_axis_arcmin": 30.0,
        "difficulty": "facile",
        "curated_rank": 26,
        "description_fr": "Nébuleuse dorée découpée par des chenaux de poussière juste à côté d'Alnitak dans Orion.",
    },
    "NGC1977": {
        "common_name_fr": "Nébuleuse du Coureur (Running Man)",
        "object_type": "RN",
        "major_axis_arcmin": 25.0,
        "minor_axis_arcmin": 20.0,
        "difficulty": "facile",
        "curated_rank": 32,
        "description_fr": "Nébuleuse par réflexion bleue juste au nord de M42 dans l'épée d'Orion.",
    },
    "NGC2174": {
        "common_name_fr": "Nébuleuse de la Tête de Singe",
        "object_type": "HII",
        "major_axis_arcmin": 40.0,
        "minor_axis_arcmin": 35.0,
        "difficulty": "facile",
        "curated_rank": 25,
        "description_fr": "Région HII lumineuse d'Orion idéale en Dual-Band / SHO, accessible même avec une Lune modérée.",
    },
    "IC1318": {
        "common_name_fr": "Nébuleuse du Papillon (région Sadr)",
        "object_type": "HII",
        "major_axis_arcmin": 160.0,
        "minor_axis_arcmin": 120.0,
        "difficulty": "facile",
        "curated_rank": 10,
        "description_fr": "Vaste région HII autour de l'étoile Sadr au cœur du Cygne, sillonnée de chenaux sombres très contrastés.",
    },
    "IC5146": {
        "common_name_fr": "Nébuleuse du Cocon",
        "object_type": "MIX",
        "major_axis_arcmin": 18.0,
        "minor_axis_arcmin": 15.0,
        "difficulty": "intermediaire",
        "curated_rank": 27,
        "description_fr": "Nébuleuse rosée au bout du long filament sombre Barnard 168 dans le Cygne.",
    },
    "NGC7822": {
        "common_name_fr": "Nébuleuse NGC 7822 (Point d'Interrogation)",
        "object_type": "HII",
        "major_axis_arcmin": 75.0,
        "minor_axis_arcmin": 45.0,
        "difficulty": "intermediaire",
        "curated_rank": 26,
        "description_fr": "Piliers poussiéreux spectaculaires en bande étroite dans Céphée, magnifique en palette SHO.",
    },
    "NGC6820": {
        "common_name_fr": "Nébuleuse NGC 6820 (Petit Renard)",
        "object_type": "HII",
        "major_axis_arcmin": 30.0,
        "minor_axis_arcmin": 25.0,
        "difficulty": "intermediaire",
        "curated_rank": 34,
        "description_fr": "Région HII entourant l'amas NGC 6823 avec un grand pilier sombre pointant vers le centre.",
    },
    "NGC1333": {
        "common_name_fr": "Nébuleuse NGC 1333 (Persée)",
        "object_type": "RN",
        "major_axis_arcmin": 25.0,
        "minor_axis_arcmin": 20.0,
        "difficulty": "difficile",
        "curated_rank": 36,
        "description_fr": "Pouponnière d'étoiles noyée dans les poussières brunes et reflets bleus du nuage moléculaire de Persée. Ciel noir requis.",
    },
    "NGC2403": {
        "common_name_fr": "Galaxie NGC 2403 (Girafe)",
        "object_type": "G",
        "major_axis_arcmin": 21.9,
        "minor_axis_arcmin": 12.3,
        "position_angle_deg": 127.0,
        "difficulty": "intermediaire",
        "curated_rank": 37,
        "description_fr": "Grande spirale brillante proche de la Voie Lactée, riche en grumeaux HII, circumpolaire en France.",
    },
    "NGC3718": {
        "common_name_fr": "Galaxie NGC 3718 & Groupe Hickson 56",
        "object_type": "G",
        "major_axis_arcmin": 8.1,
        "minor_axis_arcmin": 4.0,
        "difficulty": "difficile",
        "curated_rank": 40,
        "description_fr": "Galaxie spirale tordue en S par interaction gravitationnelle, accompagnée de NGC 3729 et de la chaîne Hickson 56.",
    },
    "NGC7331": {
        "common_name_fr": "Galaxie NGC 7331 & Quintette de Stephan",
        "object_type": "G",
        "major_axis_arcmin": 10.5,
        "minor_axis_arcmin": 3.7,
        "position_angle_deg": 167.0,
        "difficulty": "intermediaire",
        "curated_rank": 29,
        "description_fr": "Grande spirale de Pégase entourée de galaxies d'arrière-plan ; le Quintette de Stephan se trouve à seulement 30' au sud-ouest.",
    },
    "NGC3372": {
        "common_name_fr": "Nébuleuse de la Carène (Eta Carinae)",
        "object_type": "HII",
        "major_axis_arcmin": 120.0,
        "minor_axis_arcmin": 120.0,
        "difficulty": "facile",
        "curated_rank": 8,
        "description_fr": "Colossale nébuleuse de l'hémisphère Sud, encore plus grande et brillante qu'Orion.",
    },
    "NGC5128": {
        "common_name_fr": "Centaurus A",
        "object_type": "G",
        "major_axis_arcmin": 25.7,
        "minor_axis_arcmin": 20.0,
        "difficulty": "facile",
        "curated_rank": 22,
        "description_fr": "Galaxie active spectaculaire de l'hémisphère Sud barrée d'une épaisse bande de poussière sombre.",
    },
}

# Cibles majeures hors OpenNGC (Sharpless / Barnard / complexes grand champ)
EXTRA_TARGETS: list[dict[str, Any]] = [
    {
        "id": "SH2-155",
        "catalog_ids": ["SH2-155", "Sh2-155", "C9"],
        "common_name_fr": "Nébuleuse de la Caverne",
        "constellation": "Cep",
        "ra_deg": 344.208,
        "dec_deg": 62.617,
        "major_axis_arcmin": 50.0,
        "minor_axis_arcmin": 30.0,
        "position_angle_deg": 10.0,
        "magnitude": 7.7,
        "object_type": "MIX",
        "difficulty": "difficile",
        "curated_rank": 28,
        "description_fr": "Complexe émission/réflexion/poussières dans Céphée. Très photogénique en HaLRGB ou Dual-Band avec un temps de pose conséquent.",
    },
    {
        "id": "SH2-129",
        "catalog_ids": ["SH2-129", "Sh2-129", "Ou4"],
        "common_name_fr": "Nébuleuse de la Chauve-Souris & du Calamar (Ou4)",
        "constellation": "Cep",
        "ra_deg": 317.95,
        "dec_deg": 60.15,
        "major_axis_arcmin": 140.0,
        "minor_axis_arcmin": 110.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "HII",
        "difficulty": "difficile",
        "curated_rank": 30,
        "description_fr": "Vaste nébuleuse Hα abritant le célèbre Calamar (Ou4), extrêmement faible en OIII : prévoir plusieurs nuits d'intégration.",
    },
    {
        "id": "IC2118",
        "catalog_ids": ["IC2118", "NGC1909"],
        "common_name_fr": "Nébuleuse de la Tête de Sorcière",
        "constellation": "Eri",
        "ra_deg": 75.5,
        "dec_deg": -7.25,
        "major_axis_arcmin": 180.0,
        "minor_axis_arcmin": 60.0,
        "position_angle_deg": 150.0,
        "magnitude": None,
        "object_type": "RN",
        "difficulty": "difficile",
        "curated_rank": 31,
        "description_fr": "Nébuleuse par réflexion très faible illuminée par Rigel. Demande un ciel très noir sans Lune et une courte focale (ou mosaïque).",
    },
    {
        "id": "LDN1251",
        "catalog_ids": ["LDN1251", "LBN558"],
        "common_name_fr": "Nébuleuse du Poisson Pourri (Rotten Fish)",
        "constellation": "Cep",
        "ra_deg": 339.15,
        "dec_deg": 75.2,
        "major_axis_arcmin": 45.0,
        "minor_axis_arcmin": 25.0,
        "position_angle_deg": 80.0,
        "magnitude": None,
        "object_type": "DN",
        "difficulty": "difficile",
        "curated_rank": 39,
        "description_fr": "Nuage moléculaire sombre très esthétique dans Céphée, parsemé de petites galaxies d'arrière-plan. Requiert un ciel noir sans Lune.",
    },
    {
        "id": "SH2-101",
        "catalog_ids": ["SH2-101", "Sh2-101"],
        "common_name_fr": "Nébuleuse de la Tulipe",
        "constellation": "Cyg",
        "ra_deg": 299.98,
        "dec_deg": 35.28,
        "major_axis_arcmin": 20.0,
        "minor_axis_arcmin": 15.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "HII",
        "difficulty": "intermediaire",
        "curated_rank": 29,
        "description_fr": "Jolie nébuleuse en émission du Cygne juste à côté du microquasar Cygnus X-1 et de son choc d'arc OIII.",
    },
    {
        "id": "SH2-171",
        "catalog_ids": ["SH2-171", "NGC7822", "Ced214"],
        "common_name_fr": "Complexe Sh2-171 / Ced 214",
        "constellation": "Cep",
        "ra_deg": 0.85,
        "dec_deg": 67.15,
        "major_axis_arcmin": 120.0,
        "minor_axis_arcmin": 90.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "HII",
        "difficulty": "intermediaire",
        "curated_rank": 33,
        "description_fr": "Vaste région HII de Céphée riche en piliers sombres, complément naturel de NGC 7822 en grand champ.",
    },
    {
        "id": "SH2-240",
        "catalog_ids": ["SH2-240", "Simeis147"],
        "common_name_fr": "Nébuleuse du Spaghetti (Simeis 147)",
        "constellation": "Tau",
        "ra_deg": 84.75,
        "dec_deg": 27.83,
        "major_axis_arcmin": 180.0,
        "minor_axis_arcmin": 180.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "SNR",
        "difficulty": "difficile",
        "curated_rank": 34,
        "description_fr": "Immense et très faible rémanent de supernova (3°) à la frontière Taureau/Cocher. Exige bande étroite Ha/OIII et mosaïque ou très courte focale.",
    },
    {
        "id": "RHO_OPH",
        "catalog_ids": ["IC4604", "IC4603", "M4"],
        "common_name_fr": "Complexe de Rho Ophiuchi",
        "constellation": "Oph",
        "ra_deg": 246.4,
        "dec_deg": -24.5,
        "major_axis_arcmin": 240.0,
        "minor_axis_arcmin": 180.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "RN",
        "difficulty": "intermediaire",
        "curated_rank": 12,
        "description_fr": "L'une des régions les plus colorées du ciel (poussières dorées autour d'Antarès, réflexion bleue, nébuleuses obscures et M4). Très basse au Sud en France.",
    },
    {
        "id": "IC1318",
        "catalog_ids": ["IC1318", "IC1318A", "IC1318B", "Sh2-108"],
        "common_name_fr": "Nébuleuse du Papillon (région Sadr)",
        "constellation": "Cyg",
        "ra_deg": 305.557,
        "dec_deg": 40.257,
        "major_axis_arcmin": 160.0,
        "minor_axis_arcmin": 120.0,
        "position_angle_deg": 0.0,
        "magnitude": None,
        "object_type": "HII",
        "difficulty": "facile",
        "curated_rank": 10,
        "description_fr": "Vaste région HII autour de l'étoile Sadr au cœur du Cygne, sillonnée de chenaux sombres très contrastés.",
    },
    {
        "id": "M24",
        "catalog_ids": ["M24", "IC4715"],
        "common_name_fr": "Nuage stellaire du Sagittaire",
        "constellation": "Sgr",
        "ra_deg": 274.225,
        "dec_deg": -18.55,
        "major_axis_arcmin": 120.0,
        "minor_axis_arcmin": 60.0,
        "position_angle_deg": 0.0,
        "magnitude": 4.6,
        "object_type": "OCl",
        "difficulty": "facile",
        "curated_rank": 74,
        "description_fr": "Fenêtre spectaculaire sur la Voie Lactée dans le Sagittaire, riche en poussières sombres (B92/B93).",
    },
    {
        "id": "VEIL_FULL",
        "catalog_ids": ["NGC6960", "NGC6992", "NGC6979"],
        "common_name_fr": "Boucle complète des Dentelles du Cygne",
        "constellation": "Cyg",
        "ra_deg": 312.75,
        "dec_deg": 30.7,
        "major_axis_arcmin": 185.0,
        "minor_axis_arcmin": 165.0,
        "position_angle_deg": 0.0,
        "magnitude": 7.0,
        "object_type": "SNR",
        "difficulty": "facile",
        "curated_rank": 4,
        "description_fr": "Ensemble complet des Dentelles du Cygne (Petite Dentelle, Triangle de Pickering et Grande Dentelle). Grand champ < 300 mm ou mosaïque 2×2.",
    },
]

# Noms français pour les autres Messier non encore listés ci-dessus
MESSIER_FR_NAMES: dict[str, tuple[str, str]] = {
    "M2": ("Amas globulaire M2", "Grand amas globulaire dense et lumineux dans le Verseau."),
    "M3": (
        "Amas globulaire M3",
        "L'un des plus beaux amas globulaires du printemps dans les Chiens de Chasse.",
    ),
    "M4": ("Amas globulaire M4", "Amas globulaire proche d'Antarès, facilement résolu en étoiles."),
    "M5": ("Amas globulaire M5", "Riche amas globulaire du Serpent rivalisant avec M13."),
    "M6": (
        "Amas du Papillon",
        "Amas ouvert brillant du Scorpion aux étoiles orangées et bleutées.",
    ),
    "M7": (
        "Amas de Ptolémée",
        "Vaste amas ouvert brillant sur fond riche de Voie Lactée dans le Scorpion.",
    ),
    "M9": ("Amas globulaire M9", "Amas globulaire d'Ophiuchus bordé par la nébuleuse obscure B64."),
    "M10": ("Amas globulaire M10", "Amas globulaire lumineux d'Ophiuchus, voisin de M12."),
    "M11": (
        "Amas des Canards Sauvages",
        "Amas ouvert très dense et spectaculaire dans l'Écu de Sobieski.",
    ),
    "M12": ("Amas globulaire M12", "Amas globulaire assez lâche et bien résolu dans Ophiuchus."),
    "M15": (
        "Amas globulaire M15",
        "Amas globulaire très concentré de Pégase au cœur extrêmement brillant.",
    ),
    "M22": (
        "Amas globulaire M22",
        "Immense amas globulaire brillant du Sagittaire, très spectaculaire.",
    ),
    "M24": (
        "Nuage stellaire du Sagittaire",
        "Fenêtre spectaculaire sur la Voie Lactée riche en nébuleuses obscures.",
    ),
    "M34": (
        "Amas ouvert M34",
        "Bel amas ouvert brillant de Persée, bien adapté aux focales moyennes.",
    ),
    "M35": (
        "Amas ouvert M35 & NGC 2158",
        "Duo superbe dans les Gémeaux : grand amas bleu M35 collé au lointain amas doré NGC 2158.",
    ),
    "M36": ("Amas ouvert M36", "Jeune amas ouvert brillant au cœur du Cocher."),
    "M37": ("Amas ouvert M37", "Le plus riche des trois amas ouverts du Cocher, superbe en RGB."),
    "M38": ("Amas ouvert M38", "Amas ouvert en croix du Cocher accompagné de NGC 1907."),
    "M44": (
        "Amas de la Crèche (Praesepe)",
        "Vaste amas ouvert brillant du Cancer, idéal aux courtes focales.",
    ),
    "M46": (
        "Amas ouvert M46 & NGC 2438",
        "Riche amas de la Poupe contenant en avant-plan la nébuleuse planétaire NGC 2438.",
    ),
    "M52": (
        "Amas ouvert M52",
        "Riche amas ouvert de Cassiopée, voisin immédiat de la nébuleuse de la Bulle.",
    ),
    "M53": ("Amas globulaire M53", "Amas globulaire compact de la Chevelure de Bérénice."),
    "M61": ("Galaxie spirale M61", "Belle spirale vue de face dans l'amas de la Vierge."),
    "M66": (
        "Galaxie M66 (Triplet du Lion)",
        "Spirale brillante et asymétrique du Triplet du Lion.",
    ),
    "M67": ("Amas ouvert M67", "Très vieil amas ouvert du Cancer aux nombreuses géantes orangées."),
    "M74": (
        "Galaxie du Fantôme",
        "Spirale grand-design vue parfaitement de face dans les Poissons ; faible brillance de surface.",
    ),
    "M76": (
        "Petite Haltère",
        "Nébuleuse planétaire bipolaire compacte de Persée, riche en Ha/OIII.",
    ),
    "M83": (
        "Galaxie du Moulinet Austral",
        "Magnifique spirale barrée très riche en HII dans l'Hydre (basse au Sud en France).",
    ),
    "M84": (
        "Chaîne de Markarian (M84 / M86)",
        "Cœur de l'amas de la Vierge : dizaines de galaxies dans un seul champ grand/moyen.",
    ),
    "M86": (
        "Galaxie M86 (Chaîne de Markarian)",
        "Grande galaxie lenticulaire au centre de la Chaîne de Markarian.",
    ),
    "M87": (
        "Galaxie M87 (Vierge)",
        "Géante elliptique célèbre pour son jet relativiste et son trou noir supermassif.",
    ),
    "M88": ("Galaxie spirale M88", "Élégante spirale inclinée de la Chevelure de Bérénice."),
    "M90": ("Galaxie spirale M90", "L'une des plus grandes spirales de l'amas de la Vierge."),
    "M92": (
        "Amas globulaire M92",
        "Superbe amas globulaire d'Hercule, presque aussi brillant que M13.",
    ),
    "M94": (
        "Galaxie de l'Œil de Chat",
        "Spirale très brillante dotée d'un anneau interne de formation d'étoiles et d'un halo externe faible.",
    ),
    "M95": ("Galaxie spirale barrée M95", "Belle spirale barrée du Lion formant un duo avec M96."),
    "M96": ("Galaxie spirale M96", "Spirale lumineuse asymétrique au cœur du groupe du Lion."),
    "M99": (
        "Galaxie du Moulinet de la Vierge",
        "Spirale asymétrique vue de face dans la Chevelure de Bérénice.",
    ),
    "M100": (
        "Galaxie spirale M100",
        "Grande spirale symétrique vue de face dans la Chevelure de Bérénice.",
    ),
    "M102": (
        "Galaxie du Fuseau (NGC 5866)",
        "Galaxie lenticulaire vue par la tranche avec une très fine ligne de poussière.",
    ),
    "M105": (
        "Trio M105 / NGC 3384 / NGC 3389",
        "Joli trio de galaxies elliptiques et spirales dans le Lion.",
    ),
    "M108": (
        "Galaxie de la Planche de Surf",
        "Galaxie spirale par la tranche très grumeleuse, voisine de la nébuleuse du Hibou (M97).",
    ),
    "M109": (
        "Galaxie spirale barrée M109",
        "Belle spirale barrée juste à côté de Phecda dans la Grande Ourse.",
    ),
    "M110": ("Galaxie satellite M110", "Galaxie elliptique naine satellite de M31 dans Andromède."),
}


def normalize_catalog_id(raw: str) -> str:
    """Supprime les zéros non significatifs (ex. NGC0253 -> NGC253, IC0434 -> IC434)."""
    t = raw.strip().upper().replace(" ", "")
    for prefix in ("NGC", "IC", "M"):
        if t.startswith(prefix) and len(t) > len(prefix):
            rest = t[len(prefix) :]
            # Garde un éventuel suffixe alphabétique (ex. IC1318A)
            digits = ""
            suffix = ""
            for ch in rest:
                if ch.isdigit() and not suffix:
                    digits += ch
                else:
                    suffix += ch
            if digits:
                return f"{prefix}{int(digits)}{suffix}"
    return t


def parse_ra_hms(text: str) -> float | None:
    if not text or ":" not in text:
        return None
    h, m, s = text.strip().split(":")
    return (float(h) + float(m) / 60.0 + float(s) / 3600.0) * 15.0


def parse_dec_dms(text: str) -> float | None:
    if not text or ":" not in text:
        return None
    t = text.strip()
    sign = -1.0 if t.startswith("-") else 1.0
    t = t.lstrip("+-")
    d, m, s = t.split(":")
    return sign * (float(d) + float(m) / 60.0 + float(s) / 3600.0)


def parse_float(text: str) -> float | None:
    t = text.strip()
    if not t:
        return None
    try:
        return float(t)
    except ValueError:
        return None


def main() -> None:
    out_dir = Path("src/astroplan/catalog/data")
    out_dir.mkdir(parents=True, exist_ok=True)

    rows: list[dict[str, str]] = []
    with httpx.Client(timeout=30.0) as client:
        for url in (NGC_URL, ADDENDUM_URL):
            resp = client.get(url)
            resp.raise_for_status()
            reader = csv.DictReader(io.StringIO(resp.text), delimiter=";")
            rows.extend(reader)

    all_overrides = {**ADVANCED_OPENNGC_OVERRIDES, **CURATED_OVERRIDES}
    all_extras = [*EXTRA_TARGETS, *ADVANCED_EXTRA_TARGETS]

    compact_targets: dict[str, dict[str, Any]] = {}
    curated_targets: list[dict[str, Any]] = []
    seen_curated_ids: set[str] = set()

    for row in rows:
        raw_name = normalize_catalog_id(row.get("Name") or "")
        raw_type = (row.get("Type") or "").strip()
        mapped_type = TYPE_MAP.get(raw_type)
        if not raw_name or not mapped_type:
            continue

        ra_deg = parse_ra_hms(row.get("RA", ""))
        dec_deg = parse_dec_dms(row.get("Dec", ""))
        if ra_deg is None or dec_deg is None:
            continue

        messier_num = (row.get("M") or "").strip()
        messier_id = f"M{int(messier_num)}" if messier_num.isdigit() else None
        if raw_name == "NGC5866" and messier_id is None:
            messier_id = "M102"
            messier_num = "102"

        primary_id = messier_id or raw_name
        aliases: list[str] = [raw_name]
        if messier_id and messier_id not in aliases:
            aliases.insert(0, messier_id)
        for col in ("NGC", "IC"):
            val = (row.get(col) or "").strip()
            if val:
                prefixed = normalize_catalog_id(f"{col}{val}" if not val.startswith(col) else val)
                if prefixed not in aliases:
                    aliases.append(prefixed)

        maj = parse_float(row.get("MajAx", ""))
        min_ax = parse_float(row.get("MinAx", ""))
        pa = parse_float(row.get("PosAng", ""))
        v_mag = parse_float(row.get("V-Mag", ""))
        b_mag = parse_float(row.get("B-Mag", ""))
        mag = v_mag if v_mag is not None else b_mag
        sb = parse_float(row.get("SurfBr", ""))
        const = (row.get("Const") or "").strip()
        common_en = (row.get("Common names") or "").split(",")[0].strip()

        override = all_overrides.get(primary_id) or all_overrides.get(raw_name)
        is_messier = messier_id is not None

        # Filtre pour la base OpenNGC embarquée : garder tous les Messier, curatés, ou objets accessibles
        keep_in_compact = (
            is_messier
            or override is not None
            or (mag is not None and mag <= 13.5)
            or (maj is not None and maj >= 2.5)
            or mapped_type in {"HII", "SNR", "PN", "RN", "DN", "MIX"}
        )
        if not keep_in_compact:
            continue

        final_maj = (override or {}).get("major_axis_arcmin") or maj or 5.0
        final_min = (override or {}).get("minor_axis_arcmin") or min_ax or final_maj
        final_min = min(final_min, final_maj)
        final_pa = (override or {}).get("position_angle_deg")
        if final_pa is None and pa is not None:
            final_pa = pa % 360.0
        final_type = (override or {}).get("object_type") or mapped_type

        entry: dict[str, Any] = {
            "id": primary_id,
            "catalog_ids": aliases,
            "common_name_fr": common_en,
            "constellation": const,
            "ra_deg": round(ra_deg % 360.0, 5),
            "dec_deg": round(dec_deg, 5),
            "major_axis_arcmin": round(max(0.2, float(final_maj)), 2),
            "minor_axis_arcmin": round(max(0.2, float(final_min)), 2),
            "position_angle_deg": round(float(final_pa), 1) if final_pa is not None else None,
            "magnitude": round(float(mag), 2) if mag is not None else None,
            "surface_brightness": round(float(sb), 2) if sb is not None else None,
            "object_type": final_type,
            "description_fr": "",
            "difficulty": "intermediaire",
            "curated_rank": None,
        }

        if override is not None:
            entry["common_name_fr"] = override["common_name_fr"]
            entry["description_fr"] = override["description_fr"]
            entry["difficulty"] = override["difficulty"]
            entry["curated_rank"] = override["curated_rank"]
            if "min_sky" in override:
                entry["min_sky"] = override["min_sky"]
            curated_targets.append(entry)
            seen_curated_ids.add(primary_id)
        elif is_messier and messier_id is not None:
            fr_name, fr_desc = MESSIER_FR_NAMES.get(
                messier_id,
                (
                    common_en or f"Objet Messier {messier_id}",
                    f"Objet du catalogue Messier ({messier_id}) dans la constellation {const}.",
                ),
            )
            entry["common_name_fr"] = fr_name
            entry["description_fr"] = fr_desc
            entry["difficulty"] = "facile" if (mag is not None and mag <= 8.5) else "intermediaire"
            entry["curated_rank"] = 50 + int(messier_num)
            curated_targets.append(entry)
            seen_curated_ids.add(primary_id)

        # Éviter d'écraser une entrée curatée par un doublon
        if primary_id not in compact_targets or primary_id in seen_curated_ids:
            compact_targets[primary_id] = entry

    # Ajouter les cibles phares hors OpenNGC
    for extra in all_extras:
        if extra["id"] in seen_curated_ids:
            continue
        curated_targets.append(extra)
        compact_targets[extra["id"]] = extra
        seen_curated_ids.add(extra["id"])

    # Compléter la sélection curatée jusqu'à ~360-380 objets avec les meilleures cibles OpenNGC
    # (galaxies étendues, nébuleuses, planétaires et amas remarquables sur toutes les saisons)
    target_curated_total = 370
    if len(curated_targets) < target_curated_total:
        needed = target_curated_total - len(curated_targets)
        type_fr = {
            "G": "Galaxie",
            "HII": "Nébuleuse en émission",
            "SNR": "Rémanent de supernova",
            "PN": "Nébuleuse planétaire",
            "RN": "Nébuleuse par réflexion",
            "DN": "Nébuleuse obscure",
            "GCl": "Amas globulaire",
            "OCl": "Amas ouvert",
            "MIX": "Nébuleuse mixte",
        }
        advice_fr = {
            "G": "Cible de galaxie en spectre large (LRGB ou UV/IR Cut) idéale sous ciel sombre sans Lune.",
            "HII": "Région HII adaptée aux filtres Dual-Band Ha/OIII ou bande étroite SHO.",
            "SNR": "Rémanent filamenteux recommandé en bande étroite Ha/OIII.",
            "PN": "Nébuleuse planétaire contrastée en OIII/Ha, intéressante aux focales moyennes à longues.",
            "RN": "Nébuleuse par réflexion à photographier en large bande sous ciel noir sans Lune.",
            "DN": "Nébuleuse obscure à révéler par contraste en LRGB sous ciel bien noir.",
            "GCl": "Amas globulaire dense : poses courtes à modérées en RGB/UV-IR Cut pour préserver le cœur.",
            "OCl": "Amas ouvert brillant aux couleurs stellaires variées, accessible même sous ciel périurbain.",
            "MIX": "Complexe émission/réflexion très photogénique en LRGB + Ha ou UV/IR Cut.",
        }

        def _photo_interest(t: dict[str, Any]) -> float:
            otype = t["object_type"]
            maj_v = float(t["major_axis_arcmin"])
            mag_v = t["magnitude"]
            dec_v = float(t["dec_deg"])
            # Favorise les cibles bien observables aux latitudes tempérées tout en gardant de belles australes
            dec_bonus = 15.0 if dec_v >= -25.0 else 0.0
            if otype in {"HII", "SNR", "RN", "MIX", "DN"}:
                return 80.0 + min(40.0, maj_v * 1.2) + dec_bonus
            if otype == "PN":
                if maj_v < 0.8:
                    return -1.0
                return 70.0 + min(35.0, maj_v * 8.0) + dec_bonus
            if otype == "G":
                if mag_v is None or mag_v > 11.4 or maj_v < 4.5:
                    return -1.0
                return 65.0 + (12.0 - mag_v) * 8.0 + min(30.0, maj_v * 1.5) + dec_bonus
            if otype == "GCl":
                if mag_v is None or mag_v > 9.2 or maj_v < 4.0:
                    return -1.0
                return 55.0 + (10.0 - mag_v) * 6.0 + dec_bonus
            if otype == "OCl":
                if mag_v is None or mag_v > 7.8 or maj_v < 8.0:
                    return -1.0
                return 45.0 + (8.5 - mag_v) * 6.0 + dec_bonus
            return -1.0

        candidates_extra: list[tuple[float, dict[str, Any]]] = []
        for tid, t in compact_targets.items():
            if tid in seen_curated_ids:
                continue
            sc = _photo_interest(t)
            if sc > 0:
                candidates_extra.append((sc, t))

        candidates_extra.sort(key=lambda x: x[0], reverse=True)
        # Équilibrer par type pour ne pas saturer uniquement en galaxies ou en amas
        quotas = {
            "G": 55,
            "HII": 20,
            "MIX": 15,
            "PN": 15,
            "RN": 10,
            "GCl": 12,
            "OCl": 18,
            "SNR": 10,
        }
        counts_by_type: dict[str, int] = {}
        rank_cursor = 165
        for _, cand in candidates_extra:
            if len(curated_targets) >= target_curated_total:
                break
            ot = cand["object_type"]
            if counts_by_type.get(ot, 0) >= quotas.get(ot, 15):
                continue
            counts_by_type[ot] = counts_by_type.get(ot, 0) + 1
            label = type_fr.get(ot, "Objet du ciel profond")
            const = cand["constellation"]
            mag_txt = f"mag {cand['magnitude']:.1f}, " if cand["magnitude"] is not None else ""
            if not cand["common_name_fr"]:
                cand["common_name_fr"] = f"{label} {cand['id']}"
            cand["description_fr"] = (
                f"{label} dans {const} ({mag_txt}{cand['major_axis_arcmin']:.1f}' × "
                f"{cand['minor_axis_arcmin']:.1f}'). {advice_fr.get(ot, '')}"
            )
            cand["difficulty"] = (
                "facile"
                if (cand["magnitude"] is not None and cand["magnitude"] <= 8.5)
                else ("difficile" if ot in {"RN", "DN", "SNR"} else "intermediaire")
            )
            cand["curated_rank"] = rank_cursor
            rank_cursor += 1
            curated_targets.append(cand)
            seen_curated_ids.add(cand["id"])
        _ = needed

    # Enrichir la base avec les catalogues spécialisés complets (Caldwell, Sharpless Sh2,
    # VdB, Barnard, Arp, Hickson HCG, Lynds LBN/LDN, Cederblad, SNR) depuis Stellarium v3.23
    added_stellarium = enrich_curated_with_stellarium(
        curated_targets,
        compact_targets,
        seen_curated_ids,
        rank_start=len(curated_targets) + 1,
    )
    print(f"Specialized catalog targets added from Stellarium: {added_stellarium}")

    curated_targets.sort(key=lambda t: (t["curated_rank"] or 9999, t["id"]))
    all_compact = [t for tid, t in sorted(compact_targets.items()) if tid not in seen_curated_ids]

    curated_path = out_dir / "curated_fr.json"
    curated_path.write_text(
        json.dumps(curated_targets, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    compact_path = out_dir / "openngc_compact.json.gz"
    with gzip.open(compact_path, "wt", encoding="utf-8") as fh:
        json.dump(all_compact, fh, ensure_ascii=False, separators=(",", ":"))

    print(f"Curated targets written: {len(curated_targets)} -> {curated_path}")
    print(
        f"OpenNGC fallback targets written: {len(all_compact)} -> {compact_path} "
        f"({compact_path.stat().st_size / 1024:.1f} KiB)"
    )


if __name__ == "__main__":
    main()
