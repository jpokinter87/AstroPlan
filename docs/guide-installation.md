# Guide d'installation d'AstroPlan

Ce guide explique, pas à pas, comment installer AstroPlan sur un ordinateur **Windows**,
**macOS** ou **Linux**. Lisez la partie 1, puis **uniquement la partie de votre système**
(2, 3 ou 4), puis la partie 5.

Comptez 15 à 20 minutes et une connexion Internet. Une fois installé, AstroPlan fonctionne sans
Internet sur le terrain.

## 1. Avant de commencer

AstroPlan s'installe une seule fois à l'aide de **trois outils gratuits** :

| Outil | À quoi il sert |
|---|---|
| **Git** | Télécharge AstroPlan, puis ses mises à jour (bouton **↻ MAJ**). |
| **uv** | Installe Python et le moteur de calcul d'AstroPlan. Inutile d'installer Python vous-même. |
| **Node.js** (version 20 ou plus) | Prépare l'interface affichée dans le navigateur. |

Toutes les commandes se tapent dans un **terminal** : une fenêtre où l'on écrit une commande puis
on appuie sur **Entrée**. Le plus simple est de **copier-coller** chaque ligne. Attendez que la
commande ait fini (le curseur revient) avant de taper la suivante.

> Les lignes encadrées en gris sont à taper telles quelles, une à la fois. Les messages en anglais
> qui défilent sont normaux.

## 2. Windows (10 ou 11)

### Étape 1 : installer Git

1. Ouvrez **https://git-scm.com/download/win** : le téléchargement démarre (sinon, cliquez sur
   « Click here to download »).
2. Lancez le fichier téléchargé et acceptez de laisser l'application modifier l'appareil.
3. Cliquez sur **Next** à chaque écran, sans rien changer, puis sur **Install** et **Finish**.

### Étape 2 : installer Node.js

1. Ouvrez **https://nodejs.org** et téléchargez la version **LTS** (fichier **.msi** pour Windows).
2. Lancez le fichier et cliquez sur **Next**, acceptez la licence, puis **Next** jusqu'à
   **Install**, puis **Finish**.
3. Si un écran propose « Automatically install the necessary tools », **laissez la case décochée**
   : ce n'est pas utile pour AstroPlan.

### Étape 3 : ouvrir PowerShell et installer uv

1. Cliquez sur le menu **Démarrer**, tapez **PowerShell**, puis ouvrez **Windows PowerShell**
   (pas besoin du mode administrateur).
2. Copiez-collez cette ligne (clic droit dans la fenêtre pour coller), puis **Entrée** :

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

3. **Fermez PowerShell, puis rouvrez-le** : c'est indispensable pour qu'il trouve les nouveaux
   outils.

### Étape 4 : vérifier les trois outils

Dans le nouveau PowerShell, tapez ces trois lignes, une par une :

```powershell
git --version
uv --version
node --version
```

Chacune doit afficher un numéro de version (pour Node.js, **v20** ou plus). Si l'une répond
« n'est pas reconnu », reprenez l'étape correspondante puis fermez et rouvrez PowerShell.

### Étape 5 : installer AstroPlan

Toujours dans PowerShell, tapez ces lignes une par une. AstroPlan s'installe dans votre dossier
personnel (par exemple `C:\Users\VotreNom\AstroPlan`). Les commandes `uv sync` et `npm ci`
prennent une à deux minutes.

```powershell
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan
uv sync
cd frontend
npm ci
npm run build
cd ..
```

> Tapez bien `npm ci` et non `npm install` : sinon le bouton de mise à jour ↻ MAJ refusera plus
> tard de fonctionner.

### Étape 6 : créer l'icône sur le Bureau

Toujours dans PowerShell, dans le dossier AstroPlan :

```powershell
powershell -ExecutionPolicy Bypass -File scripts\creer_raccourci_windows.ps1
```

Une icône **AstroPlan** apparaît sur le Bureau et dans le menu Démarrer. Vous pouvez fermer
PowerShell : l'installation est terminée. Passez à la partie 5.

## 3. macOS

### Étape 1 : ouvrir le Terminal

Ouvrez le **Terminal** : touches **Cmd + Espace**, tapez **Terminal**, puis **Entrée**.

### Étape 2 : installer Git

Tapez cette ligne puis **Entrée** :

```bash
xcode-select --install
```

Une fenêtre s'ouvre : cliquez sur **Installer** et acceptez la licence (quelques minutes). Si le
Terminal répond que les outils sont « already installed », Git est déjà là : passez à la suite.

### Étape 3 : installer Node.js

1. Ouvrez **https://nodejs.org** et téléchargez la version **LTS** pour macOS (fichier **.pkg**).
2. Ouvrez le fichier et suivez l'installation (**Continuer**, **Accepter**, **Installer**, mot de
   passe du Mac).

### Étape 4 : installer uv

Dans le Terminal :

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Puis **quittez le Terminal (Cmd + Q) et rouvrez-le**.

### Étape 5 : vérifier les trois outils

```bash
git --version
uv --version
node --version
```

Chacune doit afficher un numéro de version (pour Node.js, **v20** ou plus).

### Étape 6 : installer AstroPlan

Tapez ces lignes une par une. AstroPlan s'installe dans votre dossier personnel
(`/Users/VotreNom/AstroPlan`).

```bash
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan
uv sync
cd frontend
npm ci
npm run build
cd ..
```

> Tapez bien `npm ci` et non `npm install` : sinon le bouton de mise à jour ↻ MAJ refusera plus
> tard de fonctionner.

### Étape 7 : créer l'icône sur le Bureau

```bash
bash scripts/creer_raccourci_macos.sh
```

Une icône **AstroPlan** apparaît sur le Bureau. L'installation est terminée : passez à la partie 5.

## 4. Linux (Debian, Ubuntu, Linux Mint, Raspberry Pi OS)

### Étape 1 : ouvrir un terminal et installer Git

Ouvrez un **terminal** (sous Ubuntu : touches **Ctrl + Alt + T**), puis tapez (votre mot de
passe vous sera demandé ; il ne s'affiche pas pendant la frappe, c'est normal) :

```bash
sudo apt update
sudo apt install -y git curl
```

### Étape 2 : installer Node.js

Regardez d'abord la version proposée par votre système :

```bash
apt policy nodejs
```

Si la ligne **Candidat** (ou **Candidate**) indique **20** ou plus, installez-la simplement :

```bash
sudo apt install -y nodejs npm
```

Sinon (par exemple Ubuntu 24.04, qui propose la version 18), ouvrez **https://nodejs.org**,
cliquez sur **Download**, choisissez **Linux** et la version **LTS**, puis copiez-collez dans le
terminal les commandes affichées sur la page.

### Étape 3 : installer uv

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Puis **fermez le terminal et rouvrez-le**.

### Étape 4 : vérifier les trois outils

```bash
git --version
uv --version
node --version
```

Chacune doit afficher un numéro de version (pour Node.js, **v20** ou plus).

### Étape 5 : installer AstroPlan

AstroPlan s'installe dans votre dossier personnel (`~/AstroPlan`).

```bash
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan
uv sync
cd frontend
npm ci
npm run build
cd ..
```

> Tapez bien `npm ci` et non `npm install` : sinon le bouton de mise à jour ↻ MAJ refusera plus
> tard de fonctionner.

### Étape 6 : créer l'icône sur le Bureau

```bash
bash scripts/creer_raccourci_linux.sh
```

Une icône **AstroPlan** apparaît sur le Bureau et dans le menu des applications. L'installation
est terminée : passez à la partie 5.

> Sous Ubuntu (GNOME), au tout premier lancement depuis le Bureau, faites un clic droit sur
> l'icône puis **Autoriser le lancement** si le système le demande.

## 5. Utiliser AstroPlan au quotidien

| Je veux… | Je fais… |
|---|---|
| **Lancer** AstroPlan | Double-clic sur l'icône **AstroPlan**. Une fenêtre de terminal s'ouvre, puis le navigateur affiche AstroPlan (adresse http://127.0.0.1:8765). |
| **Arrêter** AstroPlan | Fermer la fenêtre de terminal ouverte par l'icône. |
| **Mettre à jour** | Cliquer sur **↻ MAJ** en haut à droite d'AstroPlan, puis arrêter et relancer AstroPlan. |
| Lancer **sans l'icône** | Dans un terminal : `cd AstroPlan` puis `uv run astroplan` (arrêt : Ctrl+C). |

Vos sites, votre matériel et votre journal sont rangés dans le dossier `AstroPlan/data/`. Les
mises à jour n'y touchent pas.

> Après une mise à jour, tant qu'AstroPlan n'a pas été relancé, la page affiche « Redémarrage
> d'AstroPlan nécessaire ». C'est normal : fermez la fenêtre de terminal et relancez l'icône.

Pour bien démarrer (déclarer son site, son matériel, préparer une première soirée), suivez le
**manuel d'utilisation** : https://github.com/jpokinter87/AstroPlan/blob/main/docs/manuel-utilisation.pdf

## 6. En cas de problème

| Ce que je vois | Ce que je fais |
|---|---|
| « git », « uv » ou « node » n'est pas reconnu / command not found | Fermez et rouvrez le terminal. Si le message persiste, refaites l'installation de cet outil. |
| La version de Node.js affichée est v18 ou moins | Installez la version LTS depuis https://nodejs.org, puis rouvrez le terminal. |
| `git clone` répond que le dossier AstroPlan existe déjà | AstroPlan est déjà téléchargé : tapez `cd AstroPlan` et reprenez à `uv sync`. |
| Le navigateur ne s'ouvre pas | Ouvrez-le vous-même à l'adresse http://127.0.0.1:8765, en laissant la fenêtre de terminal ouverte. |
| L'icône a disparu ou ne marche plus après avoir déplacé le dossier AstroPlan | Relancez la commande de création de l'icône depuis le nouveau dossier. |
| Une erreur ou un résultat bizarre dans AstroPlan | Cliquez sur **↓ Logs** en haut à droite et envoyez le fichier `.zip` obtenu avec deux ou trois lignes d'explication. |

Pour signaler un problème : https://github.com/jpokinter87/AstroPlan/issues
