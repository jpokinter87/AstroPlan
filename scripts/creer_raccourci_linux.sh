#!/bin/bash
# Crée sur Linux un lanceur « AstroPlan » (bureau + menu d'applications) avec son icône.
# À exécuter une seule fois depuis le dossier AstroPlan :  bash scripts/creer_raccourci_linux.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ ! -f "${REPO_DIR}/pyproject.toml" ]; then
  echo "Dossier AstroPlan introuvable (${REPO_DIR})." >&2
  exit 1
fi

ICON_PATH="${REPO_DIR}/src/astroplan/assets/icons/astroplan.png"
XDG_DATA_DIR="${XDG_DATA_HOME:-${HOME}/.local/share}"
LAUNCH_DIR="${XDG_DATA_DIR}/astroplan"
LAUNCH_SCRIPT="${LAUNCH_DIR}/launch.sh"
APPS_DIR="${XDG_DATA_DIR}/applications"
APP_ENTRY="${APPS_DIR}/astroplan.desktop"

if command -v xdg-user-dir >/dev/null 2>&1; then
  DESKTOP_DIR="$(xdg-user-dir DESKTOP)"
elif [ -d "${HOME}/Bureau" ]; then
  DESKTOP_DIR="${HOME}/Bureau"
else
  DESKTOP_DIR="${HOME}/Desktop"
fi
DESKTOP_ENTRY="${DESKTOP_DIR}/AstroPlan.desktop"

mkdir -p "${LAUNCH_DIR}" "${APPS_DIR}" "${DESKTOP_DIR}"

# Chemin échappé pour le script généré (espaces, $, guillemets, accents…)
REPO_DIR_Q="$(printf '%q' "${REPO_DIR}")"

cat > "${LAUNCH_SCRIPT}" <<EOF
#!/bin/bash
# Lanceur AstroPlan (généré par scripts/creer_raccourci_linux.sh).
# Fermer ce terminal arrête AstroPlan.
export PATH="\${HOME}/.local/bin:\${HOME}/.cargo/bin:/usr/local/bin:\${PATH}"
URL="http://127.0.0.1:8765"

if curl -s -o /dev/null --max-time 2 "\${URL}/api/health"; then
  echo "AstroPlan tourne déjà : ouverture du navigateur."
  # Fenêtre à part : un Firefox déjà ouvert (ex. kiosque DriftApp du Pi) recevrait sinon
  # l'adresse dans un onglet invisible.
  CHROMIUM="\$(command -v chromium || command -v chromium-browser || true)"
  FIREFOX="\$(command -v firefox || command -v firefox-esr || true)"
  if [ -n "\${CHROMIUM}" ]; then
    setsid -f "\${CHROMIUM}" --app="\${URL}" >/dev/null 2>&1
  elif [ -n "\${FIREFOX}" ]; then
    mkdir -p "\${HOME}/.local/share/astroplan/firefox"
    setsid -f "\${FIREFOX}" --new-instance --profile "\${HOME}/.local/share/astroplan/firefox" "\${URL}" >/dev/null 2>&1
  elif command -v gio >/dev/null 2>&1; then
    gio open "\${URL}" >/dev/null 2>&1 || setsid -f xdg-open "\${URL}" >/dev/null 2>&1
  else
    setsid -f xdg-open "\${URL}" >/dev/null 2>&1
  fi
  sleep 1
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
chmod +x "${LAUNCH_SCRIPT}"

# Échappement conforme à la spécification Desktop Entry (dans une chaîne entre guillemets)
escape_desktop_exec() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/`/\\`/g' -e 's/\$/\\$/g'
}
EXEC_PATH_ESC="$(escape_desktop_exec "${LAUNCH_SCRIPT}")"

cat > "${APP_ENTRY}" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=AstroPlan
GenericName=Planificateur d'astrophotographie
Comment=Planifier une soirée d'astrophotographie en ciel profond (horizon, météo, Lune, mosaïques)
Exec=/bin/bash "${EXEC_PATH_ESC}"
Icon=${ICON_PATH}
Terminal=true
Categories=Science;Astronomy;
StartupNotify=false
EOF

cp "${APP_ENTRY}" "${DESKTOP_ENTRY}"
chmod +x "${DESKTOP_ENTRY}"

# Sur GNOME / Ubuntu, marque le raccourci bureau comme fiable pour afficher l'icône immédiatement
if command -v gio >/dev/null 2>&1; then
  gio set "${DESKTOP_ENTRY}" metadata::trusted true >/dev/null 2>&1 || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APPS_DIR}" >/dev/null 2>&1 || true
fi

echo "Raccourci menu créé   : ${APP_ENTRY}"
echo "Raccourci bureau créé : ${DESKTOP_ENTRY}"
echo "Double-cliquez sur AstroPlan (sous GNOME, faites clic droit → « Autoriser le lancement » la première fois si demandé)."
