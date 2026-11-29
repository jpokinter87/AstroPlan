"""Point d'entrée CLI `astroplan` pour démarrer le serveur local."""

from __future__ import annotations

import argparse
import socket
import threading
import time
import webbrowser
from collections.abc import Callable, Sequence
from pathlib import Path

import uvicorn

from astroplan.api.app import LOOPBACK_HOSTS, create_app
from astroplan.config import AppConfig

WILDCARD_HOSTS = {"0.0.0.0", "::", ""}


def detect_lan_ip() -> str | None:
    """Adresse locale de la route par défaut (socket UDP non connectée : aucun paquet envoyé)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 9))  # adresse de documentation, jamais contactée
            ip: str = sock.getsockname()[0]
    except OSError:
        return None
    return None if ip.startswith("127.") else ip


def build_allowed_hosts(
    listen_host: str,
    extra_hosts: Sequence[str],
    detect_lan_ip: Callable[[], str | None] = detect_lan_ip,
    hostname: str | None = None,
) -> list[str]:
    """Noms acceptés dans l'en-tête Host (protection DNS rebinding) selon l'adresse d'écoute."""
    hosts = list(LOOPBACK_HOSTS)
    if listen_host in WILDCARD_HOSTS:
        lan_ip = detect_lan_ip()
        name = hostname if hostname is not None else socket.gethostname()
        mdns = name if name.endswith(".local") else f"{name}.local" if name else None
        hosts += [h for h in (lan_ip, name, mdns) if h]
        if listen_host == "::":
            hosts.append("[::1]")  # Starlette compare l'hôte IPv6 avec ses crochets
    elif listen_host not in hosts:
        hosts.append(listen_host)
    hosts += extra_hosts
    return list(dict.fromkeys(hosts))


def browser_url(listen_host: str, port: int) -> str:
    """Adresse à ouvrir sur cette machine : boucle locale pour une écoute joker, IPv6 entre []."""
    host = "127.0.0.1" if listen_host in WILDCARD_HOSTS else listen_host
    if ":" in host:
        host = f"[{host}]"
    return f"http://{host}:{port}"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="astroplan",
        description="Démarre l'application web locale AstroPlan.",
    )
    parser.add_argument("--host", default="127.0.0.1", help="Adresse d'écoute (défaut: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Port HTTP (défaut: 8765)")
    parser.add_argument(
        "--allowed-host",
        action="append",
        default=[],
        metavar="NOM_OU_IP",
        help="Nom ou adresse accepté pour joindre AstroPlan depuis le réseau local "
        "(répétable ; ex. --allowed-host 192.168.1.20 --allowed-host monpc.local)",
    )
    parser.add_argument("--data-dir", type=Path, default=None, help="Répertoire de données SQLite")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Ne pas ouvrir automatiquement le navigateur",
    )
    args = parser.parse_args(argv)

    cfg = AppConfig.from_env(data_dir=args.data_dir)
    allowed_hosts = build_allowed_hosts(args.host, args.allowed_host)
    app = create_app(config=cfg, seed_starter=True, allowed_hosts=allowed_hosts)
    if allowed_hosts != LOOPBACK_HOSTS:
        print(
            "Attention : AstroPlan est joignable depuis le réseau local, sans authentification. "
            f"Noms acceptés : {', '.join(allowed_hosts)}. "
            "Ajoute --allowed-host <nom-ou-ip> pour une autre adresse.",
            flush=True,
        )

    url = browser_url(args.host, args.port)
    if not args.no_browser:

        def _open() -> None:
            time.sleep(0.8)
            webbrowser.open(url)

        threading.Thread(target=_open, daemon=True).start()

    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
