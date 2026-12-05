#!/bin/bash
# Crée sur le bureau macOS un raccourci « AstroPlan.command » qui lance AstroPlan d'un double-clic.
# À exécuter une seule fois depuis le dossier AstroPlan :  bash scripts/creer_raccourci_macos.sh
# AstroPlan installé sur une autre machine (ex. le Pi de l'observatoire) : donner son adresse,
#   bash scripts/creer_raccourci_macos.sh 192.168.1.71
# crée alors « AstroPlan.webloc », qui ouvre http://192.168.1.71:8765 dans le navigateur.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="${HOME}/Desktop"
LAUNCHER="${DESKTOP_DIR}/AstroPlan.command"
DISTANT="${1:-}"

if [ ! -f "${REPO_DIR}/pyproject.toml" ]; then
  echo "Dossier AstroPlan introuvable (${REPO_DIR})." >&2
  exit 1
fi
mkdir -p "${DESKTOP_DIR}"
# Chemin échappé pour le script généré (espaces, $, guillemets, accents…)
REPO_DIR_Q="$(printf '%q' "${REPO_DIR}")"

if [ -n "${DISTANT}" ]; then
  LAUNCHER="${DESKTOP_DIR}/AstroPlan.webloc"
  cat > "${LAUNCHER}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>URL</key>
  <string>http://${DISTANT}:8765</string>
</dict>
</plist>
EOF
else
cat > "${LAUNCHER}" <<EOF
#!/bin/bash
# Lanceur AstroPlan (généré par scripts/creer_raccourci_macos.sh).
# Fermer cette fenêtre du Terminal arrête AstroPlan.
export PATH="\${HOME}/.local/bin:\${HOME}/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:\${PATH}"
URL="http://127.0.0.1:8765"

if curl -s -o /dev/null --max-time 2 "\${URL}/api/health"; then
  echo "AstroPlan tourne déjà : ouverture du navigateur."
  open "\${URL}"
  exit 0
fi

cd ${REPO_DIR_Q} || { echo "Dossier AstroPlan introuvable : "${REPO_DIR_Q}; read -r -p "Entrée pour fermer…"; exit 1; }
if ! command -v uv >/dev/null 2>&1; then
  echo "uv est introuvable. Installez-le (voir README), puis relancez."
  read -r -p "Entrée pour fermer…"
  exit 1
fi
uv run astroplan || read -r -p "AstroPlan s'est arrêté avec une erreur. Entrée pour fermer…"
EOF

chmod +x "${LAUNCHER}"
fi

ICON_PATH="${REPO_DIR}/src/astroplan/assets/icons/astroplan.png"
if [ -f "${ICON_PATH}" ] && command -v osascript >/dev/null 2>&1; then
  if ! osascript -l JavaScript - "${ICON_PATH}" "${LAUNCHER}" <<'JXA' >/dev/null 2>&1
ObjC.import("AppKit");
function run(argv) {
  const img = $.NSImage.alloc.initWithContentsOfFile(argv[0]);
  if (img && !img.isNil()) {
    $.NSWorkspace.sharedWorkspace.setIconForFileOptions(img, argv[1], 0);
  }
}
JXA
  then
    echo "Note : impossible d'appliquer l'icône Finder automatiquement (le raccourci fonctionne quand même)."
  fi
fi

echo "Raccourci créé : ${LAUNCHER}"
if [ -n "${DISTANT}" ]; then
  echo "Double-cliquez dessus pour ouvrir AstroPlan (http://${DISTANT}:8765) dans le navigateur."
else
  echo "Double-cliquez dessus pour lancer AstroPlan (le Terminal s'ouvrira)."
fi
