<div align="center">

<img src="icon.png" width="96" alt="">

# QwenAgent

**Qwen4 35B sur ton propre ordinateur, à environ 120 tokens/s avec une carte graphique de 8 Go. Gratuit, privé, non censuré.**

[Installer](#installer) · [Mon ordinateur suffit-il ?](#mon-ordinateur-suffit-il-) · [Vitesse](#vitesse) · [Questions](#questions) · [Problèmes](#problèmes) · [English](README.md)

<img src="docs/screenshot.png" width="900" alt="QwenAgent ajoute un bouton de réservation au site d’une boulangerie et le teste dans le navigateur intégré">

</div>

QwenAgent lit et modifie tes fichiers, lance des commandes, teste les pages web qu'il écrit et retient ce qu'il a appris. Le modèle tourne chez toi : pas de compte, pas de clé, pas de facture. L'appli est en français ou en anglais, selon la langue de ton ordinateur.

## Ce qu'il fait

- **Travaille dans un dossier :** lit, écrit, modifie, cherche, lance PowerShell, et demande avant d'agir sauf si tu lui dis le contraire.
- **Vérifie son travail :** ouvre la page qu'il vient d'écrire dans un vrai navigateur et lit les erreurs JavaScript.
- **Tout dans une fenêtre :** à côté de la conversation, un navigateur qui reprend tes connexions, tes favoris et ton historique de Firefox (jamais tes mots de passe enregistrés), des terminaux, les fichiers du projet, ce qui a changé et les tâches. L'agent peut se servir du navigateur et lire ton terminal.
- **Revient en arrière :** il garde chaque fichier tel qu'il était avant une demande, et un clic y ramène. Mode plan, sous-agents, tâches prévues, commandes « / » et crochets y sont aussi.
- **Tient la distance :** 64k tokens de contexte, résumés tout seuls quand ça se remplit.
- **Prend le modèle que tu veux :** Réglages > Ajouter un modèle cherche sur Hugging Face, conseille la version qui va à ta carte et l'installe. Un bouton retrouve aussi les modèles déjà sur ton disque (Ollama, LM Studio, Jan…), sans les copier. Chacun reçoit ses réglages : longueur de conversation, mémoire, accélération.
- **S'étend :** connecteurs MCP, skills (un dossier avec un `SKILL.md`) et leçons gardées pour la prochaine fois.
- **Te suit :** la même interface sur ton téléphone, navigateur et terminal compris, sur le même Wi-Fi.
- **Reste léger :** un serveur Node.js sans paquet npm et une petite fenêtre native. Le modèle se décharge après 10 minutes sans rien faire.

## Installer

| | Télécharger | Ensuite |
|---|---|---|
| **Windows** | [QwenAgent-Setup.exe](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Setup.exe) | Double-clique. Si une fenêtre bleue dit que Windows a protégé ton PC : **Informations complémentaires**, puis **Exécuter quand même**. |
| **Mac** | [QwenAgent-Mac.dmg](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Mac.dmg) | Ouvre-le et double-clique sur **Install QwenAgent**. Si macOS le bloque : **Réglages Système > Confidentialité et sécurité > Ouvrir quand même**. |
| **Linux** | [QwenAgent-Linux.sh](https://github.com/azer103/QwenAgent/releases/latest/download/QwenAgent-Linux.sh) | Dans un terminal : `sh QwenAgent-Linux.sh` |

Ces avertissements viennent de ce que les fichiers ne sont pas signés (un certificat se paie chaque année). GitHub les fabrique à partir du code de ce dépôt et les essaie sur une machine neuve avant de les publier.

### Ou colle une ligne

Elle fait la même chose, sans ces avertissements.

**Windows.** Ouvre PowerShell (touche Windows, tape `powershell`, Entrée), colle cette ligne et valide :

```powershell
irm https://raw.githubusercontent.com/azer103/QwenAgent/main/install.ps1 | iex
```

**Mac et Linux.** Dans un terminal :

```sh
curl -fsSL https://raw.githubusercontent.com/azer103/QwenAgent/main/install.sh | sh
```

C'est tout. L'installateur regarde ta carte graphique et ta mémoire, te dit quel modèle il va prendre, et demande avant de télécharger. Il met l'appli dans le dossier `QwenAgent` de ton utilisateur, avec un raccourci. Pas besoin des droits administrateur. S'il s'arrête, relance-le : ce qui est fini est gardé.

**Pour choisir le dossier (Windows) :** [télécharge le ZIP](https://github.com/azer103/QwenAgent/archive/refs/heads/main.zip), décompresse-le dans un dossier que tu garderas, puis double-clique sur `Install.cmd`.

<details><summary><b>Avec un agent IA</b> (Claude Code, Codex, Cursor…)</summary>

```text
Installe QwenAgent sur cet ordinateur depuis https://github.com/azer103/QwenAgent
Lis d'abord AGENTS.md dans ce dépôt et suis-le. Lance la vérification avant tout le reste,
dis-moi ce qu'elle donne, et demande-moi avant de télécharger le modèle.
```

</details>

### Mises à jour

L'appli te prévient quand une nouvelle version sort. Un clic l'installe ; tes conversations, tes réglages et le modèle restent.

**Installé avant le 1er janvier 2027 ?** Ta version ne sait pas encore prévenir. Colle cette ligne une fois dans PowerShell, les suivantes viendront toutes seules :

```powershell
irm https://raw.githubusercontent.com/azer103/QwenAgent/main/install/maj.mjs -OutFile "$env:TEMP\maj.mjs"; node "$env:TEMP\maj.mjs"
```

## Mon ordinateur suffit-il ?

L'installateur prend Qwen4 35B partout où il peut tourner, et un modèle plus petit ailleurs.

| Ton ordinateur | Modèle | Vitesse | Testé par l'auteur |
|---|---|---|---|
| NVIDIA RTX 8 Go ou plus, 16 Go de RAM | **Qwen4 35B** | environ 120 tokens/s avec 8 Go | oui, sur une RTX 3070 Ti portable |
| NVIDIA RTX 6 Go, 16 Go de RAM | **Qwen4 35B** | environ 25 | sur la même carte, bridée à 6 Go |
| NVIDIA RTX 12 Go, 32 Go de RAM | **Qwen4 35B**, version plus précise | 170 (prose) à 360 (code) sur une RTX 3080 Ti, avec Strata seul | non |
| NVIDIA RTX 16 Go ou plus | **Qwen4 35B**, version plus précise | pas mesurée | non |
| AMD Radeon RX 6600 à 6900, 7600 à 7900, 9060 et 9070 | **Qwen4 35B** | 120 à 130 [mesurés par Strata](https://github.com/Niko1221/Strata/blob/v0.2.41/docs/AMD_HIP.md) sur une RX 6800 XT de 16 Go | non |
| Intel Arc série B, NVIDIA GTX 10 | **Qwen4 35B** | pas mesurée | non |
| Mac M1 ou plus récent, 24 Go ou plus, macOS 15 | **Qwen4 35B**, version plus précise | pas mesurée | non |
| Carte de 6 Go ou plus sans assez de RAM, Mac 16 Go | Ornith 1.5 9B | 35 avec 6 Go, 54 avec 8 Go | bridée, en Vulkan |
| Carte de 4 Go | Qwen3.5 4B | environ 50 | bridée, en Vulkan |
| Pas de carte graphique | Qwen3.5 4B | environ 12 | oui, sur un Core i5-12500H |

« Pas testé » veut dire que le moteur annonce cette carte, mais que personne n'a encore confirmé QwenAgent dessus. Si Qwen4 35B ne démarre pas, l'installateur passe tout seul au 9B.

Il faut 60 Go libres sur un SSD pour Qwen4 35B (36 à télécharger), 9 Go pour le 9B, 6 Go pour le 4B. Pour choisir toi-même : `install.ps1 -Model qwen4`, `ornith` ou `petit` (`install.sh --model` sur Mac et Linux).

Sur Mac et Linux, l'appli s'ouvre dans ton navigateur. Le navigateur intégré et le tri des photos n'existent que sur Windows.

## Vitesse

<img src="docs/speed.svg" width="800" alt="Vitesse moyenne de 56 à 120 tokens par seconde, texte long en français de 73 à 104">

« Before », c'est le même moteur et le même modèle sans ces réglages. Le code va plus vite que le texte : un fichier HTML de 2 500 tokens est sorti à 152 tokens/s. La vitesse dépend aussi de la mémoire graphique libre et des changements de sujet :

- Une installation neuve faite avec `install.ps1` a donné 103 à 106 tokens/s de moyenne sur un petit test de trois demandes.
- En alternant code et français à chaque message, avec environ 1 Go de la carte pris par d'autres programmes : 79 tokens/s, contre 44 avant.

**Ce qui change tout : la mémoire libre.** Le même PC, le même modèle, le même test :

| Situation | Code | Texte |
|---|---|---|
| Carte et mémoire libres | 130 à 170 | 104 |
| Navigateur, Discord, Steam et fond animé ouverts (2,2 Go de la carte pris, 3 Go de RAM libres) | 81 | 41 |
| Carte bridée à 6 Go, mêmes programmes ouverts | 25 | 25 |

Pour approcher les 120 : ferme les jeux, les fonds d'écran animés et les navigateurs, branche le PC portable, mets le modèle sur un SSD. 32 Go de RAM aident beaucoup les petites cartes, parce que les experts qui ne tiennent pas dessus attendent en RAM au lieu du disque.

**Mesure ton PC** (QwenAgent ouvert, une minute, rien n'est envoyé) :

```powershell
node install/vitesse.mjs
```

Poste la ligne qu'il affiche dans [les discussions de vitesse](https://github.com/azer103/QwenAgent/issues/1) : elle aidera ceux qui ont la même carte.

Le modèle a 10 240 experts, et environ un tiers seulement tient dans 8 Go. Trois choses compensent :

1. **Un prédicteur devine plusieurs mots d'avance** (DFlash2) et le modèle les vérifie en une passe.
2. **Les experts arrivent sur la carte en arrière-plan,** au lieu de bloquer chaque passe. Rien que ça fait passer de 86 à 134 tokens/s sur trois textes de test.
3. **Le modèle préfère les experts déjà sur la carte** et saute les moins importants quand ils n'y sont pas.

Le troisième point est une approximation, donc la qualité a été mesurée aussi :

| | Avant | Maintenant |
|---|---|---|
| Code, calcul et outils, réglages de l'appli | 21/26 | 21/26 |
| Même test, température 0 | 24/26 | 22/26 |
| Fautes de français pour 1 000 mots | 6,1 | 6,5 |
| Réponses parties en boucle | 0 sur 12 | 0 sur 60 |

C'est un petit test : il ne montrerait pas une petite baisse. Avec les deux réglages, ce modèle en 2 bits glisse parfois un caractère chinois dans un texte français ; avec les réglages rapides, une réponse donnée juste après du code s'est terminée en chinois. Les très longues sessions d'agent n'ont pas été testées, et Strata prévient que ce type de réglage peut y causer des répétitions. Pour couper l'approximation, mets `STRATA_ROUTE_PRIOR` et `STRATA_ROUTE_TAIL_SKIP` à `"0"` dans le `strata.json` à côté du modèle. Le texte en français tourne alors à environ 71 tokens/s.

## Questions

**J'ai une carte AMD, ça marche moins bien ?** Elle doit marcher, sans un des trois accélérateurs : le prédicteur DFlash2 n'existe que pour NVIDIA RTX, Strata en utilise un autre (MTP). Strata a mesuré 120 à 130 tokens/s sur une RX 6800 XT et 121 à 128 sur une RX 7900 XTX, avec des versions voisines de ce modèle. Avec 8 Go, attends-toi à moins. Je n'ai pas de carte AMD : dis-moi ce que ça donne chez toi.

**Et un processeur AMD Ryzen ?** Aucun problème, c'est la carte graphique qui compte.

**J'ai 8 Go de RAM.** Qwen4 35B en demande 16. L'installateur prendra le 9B ou le 4B.

**J'ai une grosse carte (16, 24, 32 Go).** Tu auras une version plus précise du modèle, sans l'approximation décrite plus haut.

**Mes données partent quelque part ?** Non. Le modèle tourne chez toi. L'appli va sur Internet quand l'agent cherche ou ouvre une page, et lit un petit fichier sur GitHub pour savoir s'il y a une mise à jour (Réglages > Application pour l'arrêter).

**Ça marche sans Internet ?** Oui, une fois installé.

**C'est aussi bon que ChatGPT ou Claude ?** Non. C'est un modèle de 35 milliards de paramètres compressé à 2,75 bits. Il écrit des pages, des scripts et des petits jeux, corrige du code et explique ; il se trompe plus souvent sur les gros projets et les faits.

**C'est vraiment gratuit ?** Oui, l'appli est en licence MIT et le modèle en Apache-2.0. Tu paies l'électricité.

**Comment changer la langue ?** Réglages > Général > Langue.

**Je peux l'utiliser depuis mon téléphone ?** Oui, sur le même Wi-Fi : Réglages > iPhone donne un lien, qui s'ouvre aussi dans le navigateur d'un Android.

## Bon à savoir

- **Le modèle n'est pas censuré** (« abliterated ») : il refuse très peu de choses. Ce que tu en fais est sous ta responsabilité.
- **Un agent lance de vraies commandes.** Garde le mode qui demande la permission tant que tu ne lui fais pas confiance sur un dossier.
- **Le lien du téléphone contient ta clé.** L'accès est coupé par défaut. Il passe en HTTP simple : active-le seulement sur un réseau de confiance et ne partage pas le lien.
- Les conversations et les réglages restent dans `data/`, que Git ignore.

## Utiliser un autre modèle

- Tout `.gguf` placé dans `~/.lmstudio/models` apparaît dans le menu des modèles. Ceux-là tournent avec llama.cpp : `node install/leger.mjs --model ornith` l'installe et règle l'appli.
- Pour un serveur que tu as déjà, installe avec `-AppOnly`. Ensuite, dans **Réglages > Modèle**, décoche **Lancer le modèle sur ce PC** et mets son adresse compatible OpenAI.

## Problèmes

| Ce que tu vois | Quoi faire |
|---|---|
| La ligne d'installation ou `QwenAgent-Setup.exe` est refusé | Télécharge le ZIP et double-clique sur `Install.cmd`. |
| Windows affiche « éditeur inconnu » | L'appli n'est pas signée : l'installateur la compile sur ton PC à partir du code de ce dépôt. |
| Le modèle ne démarre pas | Lis `data/app.log` et `data/strata.log`. Ferme les jeux et les programmes qui utilisent la carte. |
| C'est plus lent que prévu | Navigateurs, Discord et fonds d'écran animés prennent de la mémoire graphique. Ferme-les, puis redémarre le modèle. |
| Un téléchargement n'avance plus | Fais Ctrl+C et relance l'installation. Il reprend où il s'était arrêté. |
| Le port 8080 est pris | Change l'adresse dans **Réglages > Modèle**, par exemple `http://127.0.0.1:8085`. |
| Les réponses se répètent | Coupe l'approximation, voir [Vitesse](#vitesse). |
| Tout enlever | Supprime ce dossier, `%LOCALAPPDATA%\Strata`, `~/.lmstudio/dflash2`, et `qwen4-35b-a3b*` dans `~/.lmstudio/models` et `~/.lmstudio/packs`. |

L'installation de Qwen4 35B a été faite de zéro sur le PC décrit plus haut. À chaque changement, l'appli et le petit modèle sont installés et essayés automatiquement sur Windows, macOS et Linux. Si la tienne échoue, ouvre une [issue](https://github.com/azer103/QwenAgent/issues) avec les dernières lignes affichées.

## Crédits

[Strata](https://github.com/Niko1221/Strata) est le moteur qui rend tout ça possible. Modèle par Qwen, version non censurée par [SC117](https://huggingface.co/SC117), prédicteur par [RadixArk](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2). Licences : [THIRD_PARTY.md](THIRD_PARTY.md).

QwenAgent est un projet indépendant sous [licence MIT](LICENSE), sans lien avec Qwen ni Alibaba.
