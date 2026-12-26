<div align="center">

<img src="icon.png" width="96" alt="">

# QwenAgent

**Un agent de code 35B qui tourne sur ton PC, à environ 120 tokens/s avec une carte graphique de 8 Go.**

[Installer](#installer) · [Installer avec un agent IA](#installer-avec-un-agent-ia) · [Vitesse](#vitesse) · [Problèmes](#problèmes) · [English](README.md)

<img src="docs/screenshot.png" width="900" alt="QwenAgent ajoute un bouton de réservation au site d’une boulangerie et le teste dans le navigateur intégré">

</div>

QwenAgent lit et modifie tes fichiers, lance des commandes, teste les pages web qu'il écrit et retient ce qu'il a appris. Le modèle tourne chez toi : pas de compte, pas de clé, pas de facture.

## Ce qu'il fait

- **Travaille dans un dossier :** lit, écrit, modifie, cherche, lance PowerShell, et demande avant d'agir sauf si tu lui dis le contraire.
- **Vérifie son travail :** ouvre la page qu'il vient d'écrire dans un vrai navigateur et lit les erreurs JavaScript.
- **Tout dans une fenêtre :** à côté de la conversation, un navigateur qui reprend tes connexions, tes favoris et ton historique de Firefox (jamais tes mots de passe enregistrés), des terminaux, les fichiers du projet, ce qui a changé et les tâches. L'agent peut se servir du navigateur et lire ton terminal.
- **Revient en arrière :** il garde chaque fichier tel qu'il était avant une demande, et un clic y ramène. Mode plan, sous-agents, tâches prévues, commandes « / » et crochets y sont aussi.
- **Tient la distance :** 64k tokens de contexte, résumés tout seuls quand ça se remplit.
- **S'étend :** connecteurs MCP, skills (un dossier avec un `SKILL.md`) et leçons gardées pour la prochaine fois.
- **Te suit :** la même interface sur ton téléphone, navigateur et terminal compris, sur le même Wi-Fi.
- **Reste léger :** un serveur Node.js sans paquet npm et une petite fenêtre native. Le modèle se décharge après 10 minutes sans rien faire.

## Installer

| Il te faut | Testé avec |
|---|---|
| Windows 10 ou 11 | Windows 11 |
| Carte NVIDIA, 8 Go ou plus | RTX 3070 Ti portable, 8 Go |
| 16 Go de RAM | 16 Go DDR5 |
| 60 Go libres, sur un SSD | SSD NVMe |
| [Node.js](https://nodejs.org) 22.13 ou plus | Node.js 26 |

**1.** Récupère le code, ou fais **Code > Download ZIP** et décompresse.

```powershell
git clone https://github.com/azer103/QwenAgent.git
```

**2.** Ouvre un terminal dans le dossier et vérifie ton PC. Ça ne change rien.

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1 -Check
```

**3.** Installe. Il demande avant de télécharger environ 36 Go.

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

**4.** Ouvre **QwenAgent** depuis le bureau.

L'installateur compile la fenêtre, installe le moteur [Strata](https://github.com/Niko1221/Strata), télécharge le modèle et son prédicteur depuis Hugging Face, puis écrit les réglages rapides. Pas besoin des droits administrateur. S'il s'arrête, relance-le : ce qui est fini est gardé.

## Installer avec un agent IA

Colle ça dans Claude Code, Codex, Cursor ou tout agent capable de lancer des commandes sur ton PC :

```text
Installe QwenAgent sur ce PC depuis https://github.com/azer103/QwenAgent
Lis d'abord AGENTS.md dans ce dépôt et suis-le. Lance la vérification avant tout le reste,
dis-moi ce qu'elle donne, et demande-moi avant de télécharger les 36 Go.
```

## Vitesse

<img src="docs/speed.svg" width="800" alt="Vitesse moyenne de 56 à 120 tokens par seconde, texte long en français de 73 à 104">

« Before », c'est le même moteur et le même modèle sans ces réglages. Le code va plus vite que le texte : un fichier HTML de 2 500 tokens est sorti à 152 tokens/s. La vitesse dépend aussi de la mémoire graphique libre et des changements de sujet :

- Une installation neuve faite avec `install.ps1` a donné 103 à 106 tokens/s de moyenne sur un petit test de trois demandes.
- En alternant code et français à chaque message, avec environ 1 Go de la carte pris par d'autres programmes : 79 tokens/s, contre 44 avant.

Un autre PC donnera d'autres chiffres.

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

## Bon à savoir

- **Le modèle n'est pas censuré** (« abliterated ») : il refuse très peu de choses. Ce que tu en fais est sous ta responsabilité.
- **Un agent lance de vraies commandes.** Garde le mode qui demande la permission tant que tu ne lui fais pas confiance sur un dossier.
- **Le lien du téléphone contient ta clé.** L'accès est coupé par défaut. Il passe en HTTP simple : active-le seulement sur un réseau de confiance et ne partage pas le lien.
- Les conversations et les réglages restent dans `data/`, que Git ignore.

## Utiliser un autre modèle

- Tout `.gguf` placé dans `~/.lmstudio/models` apparaît dans le menu des modèles. Ceux-là tournent avec llama.cpp : dans `data/settings.json`, mets les chemins de ton LM Studio dans `serverDir` et `cudaVendorDir`.
- Pour un serveur que tu as déjà, installe avec `-AppOnly`. Ensuite, dans **Réglages > Moteur**, décoche **Lancer le modèle local** et mets son adresse compatible OpenAI.

## Problèmes

| Ce que tu vois | Quoi faire |
|---|---|
| Le modèle ne démarre pas | Lis `data/app.log` et `data/strata.log`. Ferme les jeux et les programmes qui utilisent la carte. |
| C'est plus lent que prévu | Navigateurs, Discord et fonds d'écran animés prennent de la mémoire graphique. Ferme-les, puis redémarre le modèle. |
| Un téléchargement n'avance plus | Fais Ctrl+C et relance `install.ps1`. Il reprend où il s'était arrêté. |
| Le port 8080 est pris | Change l'adresse dans **Réglages > Moteur**, par exemple `http://127.0.0.1:8085`. |
| Les réponses se répètent | Coupe l'approximation, voir [Vitesse](#vitesse). |
| Tout enlever | Supprime ce dossier, `%LOCALAPPDATA%\Strata`, `~/.lmstudio/dflash2`, et `qwen4-35b-a3b*` dans `~/.lmstudio/models` et `~/.lmstudio/packs`. |

L'installation complète a été faite de zéro dans un dossier utilisateur vide, sur le PC décrit plus haut, mais pas encore sur un autre. Si la tienne échoue, ouvre une issue avec les dernières lignes affichées.

## Crédits

[Strata](https://github.com/Niko1221/Strata) est le moteur qui rend tout ça possible. Modèle par Qwen, version non censurée par [SC117](https://huggingface.co/SC117), prédicteur par [RadixArk](https://huggingface.co/RadixArk/Qwen4-35B-A3B-Dflash2). Licences : [THIRD_PARTY.md](THIRD_PARTY.md).

QwenAgent est un projet indépendant sous [licence MIT](LICENSE), sans lien avec Qwen ni Alibaba.
