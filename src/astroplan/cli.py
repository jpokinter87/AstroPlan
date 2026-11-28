"""Point d'entrée CLI `astroplan` pour démarrer le serveur local."""

from __future__ import annotations

import argparse
import threading
import time
import webbrowser
from pathlib import Path

import uvicorn

from astroplan.api.app import create_app
from astroplan.config import AppConfig


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="astroplan",
        description="Démarre l'application web locale AstroPlan.",
    )
    parser.add_argument("--host", default="127.0.0.1", help="Adresse d'écoute (défaut: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port HTTP (défaut: 8000)")
    parser.add_argument("--data-dir", type=Path, default=None, help="Répertoire de données SQLite")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Ne pas ouvrir automatiquement le navigateur",
    )
    args = parser.parse_args(argv)

    cfg = AppConfig.from_env(data_dir=args.data_dir)
    app = create_app(config=cfg, seed_starter=True)

    url = f"http://{args.host}:{args.port}"
    if not args.no_browser:

        def _open() -> None:
            time.sleep(0.8)
            webbrowser.open(url)

        threading.Thread(target=_open, daemon=True).start()

    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
