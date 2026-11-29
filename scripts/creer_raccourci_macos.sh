#!/bin/bash
# Crée sur le bureau macOS un raccourci « AstroPlan.command » qui lance AstroPlan d'un double-clic.
# À exécuter une seule fois depuis le dossier AstroPlan :  bash scripts/creer_raccourci_macos.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DESKTOP_DIR="${HOME}/Desktop"
LAUNCHER="${DESKTOP_DIR}/AstroPlan.command"

if [ ! -f "${REPO_DIR}/pyproject.toml" ]; then
  echo "Dossier AstroPlan introuvable (${REPO_DIR})." >&2
  exit 1
fi
mkdir -p "${DESKTOP_DIR}"
# Chemin échappé pour le script généré (espaces, $, guillemets, accents…)
REPO_DIR_Q="$(printf '%q' "${REPO_DIR}")"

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
echo "Raccourci créé : ${LAUNCHER}"
echo "Double-cliquez dessus pour lancer AstroPlan (le Terminal s'ouvrira)."
