[English](README.md) | **Français**

# 🌸 Hanami

**Compagnon de chat LLM ultra-léger avec avatar 3D (VRM) — local-first, transparent, mobile.**

> **🚧 Travail en cours.** Hanami fonctionne — chaque fonctionnalité ci-dessous est réelle,
> mesurée et testée — mais son auteur est un perfectionniste et ce dépôt bouge vite. Attendez-vous
> à des angles rugueux, des commits fréquents, et un outil qui s'améliore de semaine en semaine.
> Les issues et retours sont bienvenus.

![Six captures d'écran de Hanami, en deux rangées. Rangée du haut, la scène 3D seule, panneau de
chat retiré du cadre : un garçon en tunique blanche, un grand bras mécanique dans le dos, debout
pieds nus entre les pupitres d'une salle de classe japonaise ; le même personnage assis sur un
tabouret au comptoir d'un café, les mains sur les genoux, une ardoise de menu derrière lui ; le
personnage dans une petite chambre aux murs roses, avec un lit mezzanine et un bureau à deux écrans.
Rangée du bas, l'interface : le face à face — le personnage à gauche, une conversation de trois
messages à droite ; le mode visual novel — le personnage plein écran au-dessus d'une boîte de
dialogue où on lit « Watching the rain, mostly. Sit down — I'll keep you company until you're
tired. » ; la vue 2D — un portrait plat devant un lac au crépuscule, la même conversation à
côté.](docs/images/collage.jpg)

<sub>Rangée du haut, la **scène 3D** seule : **debout dans la classe japonaise** — 75 m², la pièce
mesurée à l'import ; **assis au café**, de lui-même, dans la scène vivante ; **une petite chambre**.
Rangée du bas, l'**interface** : **le face à face**, avatar et conversation côte à côte ; **le mode
visual novel**, sa boîte de dialogue et sa colonne d'icônes ; **la vue 2D**, pour un personnage sans
aucun modèle 3D — un portrait devant une image de fond (ce paysage a été dessiné pour la capture ;
`backgrounds/` est livré vide, c'est à vous de le remplir). Les captures une à une, en grand, dans
[`docs/images/`](docs/images) — dont [Réglages ▸ Crédits](docs/images/07-credits.jpg). Personnage
d'exemple de toutes les captures : **Seed-san** par **VirtualCast, Inc.** —
[VRM Public License 1.0](https://vrm.dev/licenses/1.0/), issu des
[modèles d'exemple du VRM Consortium](https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san) ;
il est livré avec Hanami, voir les [crédits](#crédits). Le bras mécanique dans son dos fait partie du
modèle : il recopie son bras gauche, par les contraintes de rotation que le fichier porte.</sub>

Et la vue dans laquelle on vit vraiment — le personnage d'un côté, la conversation de l'autre :

![Le face à face en grand. À gauche, l'avatar 3D jusqu'à la ceinture, éclairé de face sur un dégradé
violet profond. À droite, la colonne de chat : le nom du personnage, le titre de la conversation,
puis trois messages — « Oh — hello. I wasn't expecting anyone this late. », « Couldn't sleep. What
are you up to? », « Watching the rain, mostly. Sit down — I'll keep you company until you're
tired. » — et, en bas, les boutons Regenerate et Continue et la zone de
saisie.](docs/images/04-face-to-face.jpg)

Hanami est une alternative minimaliste à SillyTavern, pensée pour une seule chose : discuter
avec un personnage, bien. Pas de macros, pas de 40 menus, pas de magie cachée.

## Principes

1. **Ton prompt, tel quel.** Ce que tu écris dans le system prompt est envoyé au backend
   **sans aucune modification**. Les seules choses que Hanami ajoute sont des blocs que tu peux
   lire toi-même — le bloc mémoire, le résumé de compaction, le bloc de date et d'heure — et le
   bouton 🔍 *Inspecteur* montre l'exact payload de ton prochain message, estimation de tokens
   comprise.
2. **Local-first.** Tout vit dans des fichiers lisibles (`data/`) : personnages, chats, mémoire,
   réglages, préférences d'interface. Pas de base de données, pas de cloud. Les seules requêtes
   sortantes de Hanami vont vers les URL que tu as toi-même configurées (le backend LLM, et le
   serveur TTS si tu l'actives).
3. **Un personnage = un dossier.** `data/characters/<id>/` contient `character.json`,
   `system-prompt.md`, `memory/` et `chats/`. Copiable, partageable, versionnable.
4. **Le serveur retient ton écran.** Langue, thème, mode visual novel, tailles des panneaux,
   cadrage de la caméra, dernier personnage et dernière conversation vivent dans `data/ui.json` :
   ton installation te suit du PC au téléphone au lieu de rester dans un seul navigateur.

## Fonctionnalités

### Conversation

- 💬 Chat en streaming avec n'importe quel backend **compatible OpenAI** (llama.cpp, KoboldCpp,
  Ollama, TabbyAPI, LM Studio, APIs cloud…). *Tester la connexion* liste les modèles annoncés par
  le backend en pastilles cliquables qui remplissent le champ *Modèle* — plus besoin de recopier un
  identifiant exact à la main.
- 📊 **Jauge de contexte** près du titre de la conversation, colorée par palier. 100 % signifie
  « point de compaction atteint » — pas la fenêtre brute du modèle (l'infobulle donne les vrais
  comptes de tokens). Elle est là dès l'ouverture de la conversation (le serveur estime le
  prochain envoi sans rien générer), puis suit l'usage réel du backend.
- 🗜️ **Compaction automatique**, dans l'esprit du `/compact` de Claude Code : quand la jauge
  atteint 100 %, les faits durables sont sauvés en mémoire, puis les anciens messages sont condensés en
  un résumé qui les remplace dans le payload. Le résumé reste visible et **modifiable** dans
  l'inspecteur — le vider annule la compaction. *Compacter maintenant* accepte une instruction
  optionnelle. Le fil affiché, lui, n'est jamais touché.
- 🔍 **Inspecteur de prompt** : prompt système, payload complet, résumé — avec un bouton copier.
- 🧠 **Pensées du modèle** : un modèle qui raisonne à voix haute a droit à un bloc repliable
  au-dessus de sa réponse (option). Le raisonnement n'est jamais renvoyé au backend.
- ♻️ **Régénérer**, **Continuer** (la dernière réponse est prolongée en place), modifier n'importe
  quel message, **répondre à un message** (la citation est écrite en tête de ton envoi — rien de
  caché), **épingler** un message par conversation (un bandeau, purement visuel, jamais dans le
  payload) et **Retiens ça** pour ranger un message dans la mémoire du personnage (`moments.md`).
- 🎭 **Impersonate** : le bouton juste avant Envoyer écrit *ton* prochain message à ta place, dans
  ta propre voix, à la suite de la conversation — déposé directement dans le composer, à toi de le
  modifier avant d'envoyer. Il n'envoie jamais tout seul.
- 🔀 **Variantes de réponse** : régénérer n'écrase rien, ça empile. Deux flèches ‹ › et un
  compteur *n/m* sous la réponse font défiler les versions ; celle qui est affichée au moment où
  tu envoies le message suivant est celle qui reste.
- 🎙️ **Dictée** : un bouton micro dans le champ de saisie, présent uniquement si le navigateur
  sait le faire et si la page est servie en HTTPS ou depuis `localhost`.
- 🔎 **Recherche dans la conversation** : Ctrl+F, ou la loupe de la barre au doigt — nombre de
  correspondances, précédente/suivante, Échap pour fermer.
- 🕰️ **Notion du temps** (option) : la date, l'heure et le temps écoulé depuis ton dernier message,
  injectés comme des faits bruts — visibles dans l'inspecteur comme tout le reste.
- 🖼️ **Images** pour les modèles à vision : détection auprès du backend (Ollama, ou llama.cpp lancé avec le `--mmproj` du modèle), ou forcée, ou
  désactivée. Le trombone n'existe que si le modèle sait vraiment lire une image ; les images sont
  redimensionnées dans le navigateur avant de le quitter, affichées en vignettes, et s'ouvrent en
  plein écran au clic.
- 💬 **Premier message** : plusieurs salutations écrites (une est tirée au hasard), ou le modèle
  ouvre la conversation, ou la question t'est posée à chaque fois.
- 🗣️ **Synthèse vocale** (option) : chaque réponse terminée est lue à voix haute par un serveur TTS
  compatible OpenAI. *Tester* rapporte ce que le serveur annonce et liste ses voix en pastilles
  cliquables ; *Réécouter* rejoue une réplique. Pendant la lecture, c'est l'audio qui pilote les
  lèvres. **Chaque personnage a sa voix** (et son interrupteur) : le serveur est un réglage de
  l'app, la voix appartient au personnage.
- 💌 **Messages spontanés** (opt-in) : pendant ton absence, le personnage écrit de lui-même — après
  environ 4 h, puis 10 h, puis 24 h, et enfin, vers 48 h, un dernier mot compréhensif avant de se
  taire jusqu'à ton retour. Quatre messages en tout, jamais en dehors de la plage horaire que tu
  fixes.
- ⏳ **Deux côtés : simple et autonome** (opt-in). Chaque personnage commence du côté *simple* :
  tu parles, il répond. Depuis sa fiche, tu peux envoyer UN personnage à la fois du côté
  *autonome* : sur un minuteur que tu règles (de 30 secondes à un jour), il a des tours à lui,
  sans attendre un message — dans sa dernière conversation, même quand tu parles à un autre
  personnage — et peut se servir de ses outils, t'écrire, ou laisser passer. Tu passes toujours
  avant lui : s'il joue un tour quand tu écris, le tour est abandonné ; après trois messages restés
  sans réponse, il se tait jusqu'à ton retour. Ses tours peuvent être mis en pause, et le ramener
  du côté simple garde tout (carte, corps 3D, conversations, mémoire, dossier de notes). Chaque
  tour laisse une entrée dans un journal propre à la conversation (onglet *Tours* de
  l'Inspecteur, à un clic de la pastille *autonome* à côté de son nom), qu'il relit lui-même pour
  se souvenir de ce qu'il a fait. Le personnage autonome n'a pas de messages spontanés ; les
  autres les gardent.
- 🎲 **Activités** (le menu *Activités*) : ce qu'on fait au-delà de la conversation. *À deux* : tu
  les lances avec le personnage affiché. *En solo* : le personnage autonome les lance lui-même
  pendant ses tours — seulement celles que tu autorises, une par une. Fournies : **Lire sur le
  web** et **Tenir son journal** (en solo, dans son dossier de notes), et **Fusion**, un jeu de
  tuiles à fusionner avec son plateau à l'écran — en solo (le plateau se masque ou se remet pour
  le regarder jouer) ou à deux, un coup chacun. Hanami garde le jeu honnête : le plateau, les
  tuiles neuves et les règles sont appliqués par l'app, jamais inventés par le modèle ; s'il ne
  joue pas, un coup au hasard est joué pour lui, et c'est dit. **Crée les tiennes** depuis le
  menu : un nom, qui la lance, les outils qu'elle demande, et ses règles en mots simples — un
  fichier texte dans `data/activities/`, qui se modifie à la main ou se partage.

### L'avatar et l'écran

- 🧍 **Avatar VRM 3D** : idle animé (respiration, clignements), expressions pilotées par le modèle
  via des tags `[happy]`… (filtrés de ce que tu lis), lipsync pendant la réponse — dépose tes
  `.vrm` dans `vrm/`. Ou, par personnage, les **émotions lues après coup** : on ne lui demande ni
  étiquettes ni gestes ; une fois sa réponse écrite, Hanami demande à part au modèle chargé
  laquelle des six émotions elle montre (réponse forcée à un mot, le personnage ne voit jamais la
  question), avec un petit lexique en repli. Glisser pour
  déplacer, molette ou pincement pour zoomer, clic droit pour tourner ; le cadrage est mémorisé par
  personnage **et par mode d'affichage**.
- 💃 **Animations gestuelles (`.vrma`)** : un idle en boucle, un geste joué une fois quand le
  personnage exprime une émotion, et un idle « qui parle » pendant qu'une réponse s'écrit. Le nom du
  fichier dans `vrma/` est toute la configuration — `idle`, les six noms d'émotion (`happy`, `sad`,
  `angry`, `surprised`, `relaxed`, `neutral`), un suffixe `-2`/`-3` pour des variantes tirées au
  hasard, et un préfixe `world-` pour les clips réservés à la scène 3D (allures, arrêts, gestes
  tenus, postures et émotes assises), qui ne sont donc même pas téléchargés ici ; tout autre nom
  est ignoré. La respiration
  et le sway de la tête continuent **par-dessus** l'animation, et le visage reste l'affaire du
  modèle. Les clips livrés avec l'app sont tous librement redistribuables — voir les
  [crédits](#crédits). Interrupteur dans *Réglages > Apparence > Scène*.
- 🎭 **Deux gestuelles au choix, par personnage** : deux bibliothèques complètes et **jamais
  mélangées** (leurs stations debout sont trop éloignées pour se raccorder), choisies au champ
  *Gestuelle* du personnage — **Overte** par défaut, ou **Rocketbox**, qui apporte un vocabulaire
  plus large et un **socle d'écoute** : le personnage change de posture pendant que tu tapes ton
  message. Marcher et s'asseoir restent d'Overte dans les deux cas, la scène vivante n'existant
  que là.
- 🏠 **Décor 3D** : une pièce `.glb` de `environments/`, posée autour de l'avatar à la place du fond
  2D — choisie par personnage, avec un sidecar `.json` optionnel pour l'échelle, la rotation, le
  point d'accueil et l'exposition. Un décor dont le sol n'est pas à l'origine du modèle ne pose
  plus le personnage **sous son plancher** : faute de point d'accueil écrit, l'analyse en cherche
  un praticable et le trouve. Interrupteur dans *Réglages > Apparence > Scène*.
- 🚶 **Scène vivante** : le personnage occupe la pièce — il se tourne vers vous, s'y déplace de
  lui-même, s'assoit sur ce qu'il y trouve, et répond assis si vous lui écrivez à ce moment-là. Un
  clic sur le sol l'y envoie, un clic sur un siège l'y assoit, un clic sur lui le fait acquiescer —
  une astuce le dit une fois, à la première scène vivante ; ses yeux suivent la caméra. Tout décor déposé dans `environments/` est **mesuré automatiquement à
  l'import** (sol praticable, obstacles, assises — voir
  [`environments/README.fr.md`](environments/README.fr.md)) : aucune préparation manuelle, et une
  cinématique inverse pose les pieds sur le sol réel et le bassin sur l'assise réelle, quelle que
  soit sa hauteur. Réservé au grand écran ; interrupteur dans *Réglages > Apparence > Scène*,
  éteint par défaut.
- 🎬 **Mode visual novel** : scène en plein écran, boîte de dialogue avec étiquette de nom, heure de
  la réplique, titre de la conversation et jauge de contexte dans sa bande basse, boîte
  redimensionnable (poignée dans le coin haut-gauche, double-clic pour réinitialiser) et icônes des
  menus en colonne dans le coin haut droit. Échap quitte le mode.
- 🖥️ **Affichage réglable** : la colonne de chat (desktop) et la boîte du mode visual novel se
  redimensionnent à des poignées discrètes ; un double-clic oublie la taille. Un seul bouton ⟲ —
  *Réinitialiser l'affichage* — recadre l'avatar du mode courant et rend aux panneaux leurs tailles
  par défaut.
- 🎨 **Thèmes** : cinq palettes complètes (Sakura, Minuit, Matcha, Braise, Encre) plus **Perso** —
  deux couleurs, tout le shading dérivé d'elles, et un code partageable (`#fond #accent`) à coller
  d'une instance à l'autre. Un personnage peut porter son propre thème, qui prend alors toute
  l'interface tant qu'il est actif.
- 🌄 **Fonds d'écran** : choisis dans `backgrounds/`, et ajoutés directement depuis l'interface
  (png, jpg, webp) — plus besoin d'atteindre l'explorateur de fichiers de la machine serveur.
- 🖼️ **Portrait 2D** : un personnage importé d'une carte SillyTavern garde l'image de la carte, qui
  tient lieu d'avatar tant qu'aucun `.vrm` n'est choisi.

### Mémoire et outils

- 🧠 **Mémoire persistante** : fichiers markdown injectés dans le contexte, plus des outils
  (`memory_save`, `memory_read`, `memory_update`, `memory_delete`) pour que le personnage
  retienne de lui-même — panneau d'édition inclus. `MEMORY.md` sert d'index.
- 🔦 **`chat_search`** : le modèle peut fouiller **toutes** les anciennes conversations avec toi
  (transcripts complets, pas seulement sa mémoire distillée) et citer le passage exact avec sa date.
- 🔍 **Recherche web** : le modèle peut chercher sur le Web de lui-même (`web_search`) quand une
  question s'y prête, ou tu forces une recherche avec `/search <requête>` dans le composer. Trois
  moteurs au choix, dans *Réglages > Fonctions > Recherche web* : **DuckDuckGo** (par défaut,
  aucun réglage, parfois limité), **SearXNG** (le plus privé et le plus fiable — un guide intégré,
  pas à pas, explique l'installation Docker), ou **Tavily** (une clé API gratuite). Les résultats
  apparaissent en petite puce dans le fil : clique la loupe pour déplier titres, liens et extraits
  complets, ou supprime la puce comme un message.
- 📖 **Lecture de pages web** (opt-in, un réglage à part de la recherche) : le modèle peut ouvrir
  une page et en lire le texte (`web_open`) — pour suivre un résultat de recherche, ou une adresse
  que tu lui donnes. Les longues pages viennent en parties, et il peut demander les liens d'une
  partie pour aller plus loin. Seules les pages publiques s'ouvrent : les adresses de ton réseau
  local, celles de ta machine et les ports autres que ceux du Web sont refusés, redirections
  comprises.
- 🚪 **La porte vers Internet reste à toi** : sous ces deux réglages, une **liste d'hôtes
  bloqués** (un fichier texte, `web/blocked-hosts.txt` dans le dossier de données, modifiable à la
  main ou depuis les Réglages) — un nom bloque aussi ses sous-domaines, une adresse IP (ou une plage,
  `198.51.100.0/24`) bloque ses adresses même atteintes par un nom ; un hôte bloqué n'est jamais atteint (ni en direct, ni par une
  redirection, ni depuis une page déjà lue), un moteur bloqué n'est pas appelé, un résultat qui y
  mène n'est pas montré. Et un **journal des accès** : chaque recherche et chaque page demandées
  par un personnage, servies ou refusées, avec qui, quand et pourquoi — consultable et filtrable
  depuis les Réglages. Utile surtout quand un personnage agit seul, pendant ses tours autonomes.
- 🛠️ **Outils fichiers** optionnels pour le modèle (`list_files`, `read_file`, `write_file`,
  `edit_file`, et `delete_file` derrière un toggle dédié), sandboxés dans un dossier de ton choix.
  Chaque personnage y a **son propre sous-dossier** et ne voit que lui : c'est là qu'il range ses
  notes et ce qu'il écrit, plutôt que de tout garder en mémoire. Le dossier d'un personnage
  supprimé est mis de côté, jamais effacé.
- 🐣 **Mode du modèle** : *Complet* expose les outils ; *Simple* n'en expose **aucun** — Hanami
  injecte lui-même la mémoire, extrait les faits durables côté serveur lors des compactions, et
  devine l'émotion à partir du texte. Pensé pour les petits modèles, dont le tool-calling est le
  talon d'Achille.

### Conversations, personnages, données

- 🏷️ **Les titres de conversation ont deux états** : automatique (re-rendu dans la langue de
  l'interface) ou voulu par toi (renommage, branche de fork) — un titre voulu n'est jamais traduit.
  Le renommage se fait sur place, au crayon de la liste.
- 🌿 **Fork** : duplique une conversation en une branche indépendante au même passé (résumé de
  compaction compris). L'original n'est jamais touché.
- 💗 **Notre histoire** : une ligne en pied de la liste des conversations — jours ensemble,
  messages, jours de conversation.
- 📥 **Import SillyTavern** : cartes de personnage (PNG V2/V3, les `alternate_greetings` devenant
  des variantes de salutation) et historiques de chat (`.jsonl`).
- 💾 **Sauvegarde et restauration** (*Réglages > Fonctions > Données*) : un `.zip` de tout `data/`
  et des portraits — conversations, mémoire, prompts, réglages, préférences d'écran. La
  restauration montre d'abord ce qu'elle changerait, et **archive l'état courant** dans `backups/`
  avant d'écrire quoi que ce soit : rien n'est jamais perdu sans filet. Les modèles 3D, les fonds,
  les décors et les animations n'y sont pas — ils ne sont pas des données.
- 📱 **Mobile/PWA** : interface responsive, installable sur l'écran d'accueil.
- 🔒 Mot de passe optionnel (recommandé si tu exposes Hanami via un tunnel Cloudflare).

## Démarrage

```bash
npm install
npm run dev
```

Ouvre <http://localhost:7788>. Dans ⚙️ *Réglages*, renseigne l'URL de ton backend
(ex. KoboldCpp : `http://127.0.0.1:5001/v1`) et clique *Tester la connexion*.

Sans backend sous la main ? `npm run mock-llm` lance un faux backend compatible OpenAI sur le
port 5199 (`http://127.0.0.1:5199/v1`) : de quoi voir le streaming, les émotions et l'avatar.

### Production

```bash
npm run build
npm start
```

Le serveur écoute sur le port `7788` par défaut ; la variable d'environnement `PORT` permet
d'en changer.

### Outils de mise au point

`devtools/` contient le banc d'essai des animations, celui qui a servi à choisir et régler les
`.vrma` : il rejoue les clips sur un vrai modèle, mesure comment ils s'emboîtent avec l'idle, et
sort des planches d'images qui montrent ce qu'un clip fait vraiment. À lancer pendant que l'app
tourne — double-clic sur `devtools/LANCER-LE-BANC.cmd` sous Windows, `node
devtools/anim-lab/serve.mjs` ailleurs — puis <http://localhost:7799>. Le détail est dans
[`devtools/LISEZMOI.md`](devtools/LISEZMOI.md).

## Réglages

Trois onglets, un seul formulaire — changer d'onglet ne perd rien et n'enregistre rien :

- **Apparence** — langue de l'interface, thème (et les deux couleurs du thème perso), scène (décor
  3D, animations gestuelles, scène vivante).
- **Modèle** — URL du backend, clé API, modèle, images (vision), température, tokens max, longueur
  d'historique, taille de contexte du modèle, mode du modèle, compaction automatique.
- **Fonctions** — notion du temps, pensées, synthèse vocale, messages spontanés, où se règlent les tours autonomes,
  mémoire, outils fichiers, dossier sandbox, recherche web, lecture de pages web, mot de passe
  d'accès, sauvegarde et restauration des données.

La langue et le thème s'appliquent immédiatement ; tout le reste prend effet à l'enregistrement.

## Langue / Language

- **Interface** : Hanami est livré en français et en anglais. La bascule se fait dans
  ⚙️ *Réglages* — ça ne change que les libellés de l'app, rien d'autre.
- **Le personnage** : il répond dans la langue de **son propre system prompt**. Hanami n'injecte
  jamais de consigne de langue, donc rien n'est imposé : tu veux du français, tu écris le prompt
  en français ; tu veux de l'anglais, tu l'écris en anglais. C'est le prompt qui décide.

## Accès distant & mobile

- `npm run dev` n'écoute que sur `127.0.0.1` (l'outillage Vite n'a rien à faire sur ton réseau).
  Utilise `HOST=0.0.0.0 npm run dev` pour l'ouvrir, ou `npm start`, qui écoute sur le réseau local
  et affiche l'adresse au démarrage : `http://<ip-du-pc>:7788`.
- Depuis l'extérieur : voir [docs/CLOUDFLARE.fr.md](docs/CLOUDFLARE.fr.md) (Cloudflare Tunnel,
  HTTPS gratuit).
- Installation sur téléphone : voir [docs/MOBILE.fr.md](docs/MOBILE.fr.md).

## Confidentialité

- **`data/` n'est jamais committé** (voir `.gitignore`). Tes conversations, tes fichiers mémoire,
  tes prompts édités, tes préférences d'interface et `config.json` — clé d'API et mot de passe
  éventuels compris — restent uniquement sur ton disque. `backups/`, où atterrissent les archives
  d'avant-restauration, non plus : c'est le même contenu.
- **Les modèles VRM, les fonds et les portraits non plus** : `vrm/`, `backgrounds/` et
  `portraits/` sont ignorés par git, sauf leur `README.md` — et sauf l'unique avatar d'exemple,
  `vrm/Seed-san.vrm`, dont la licence autorise explicitement la redistribution (la preuve, recopiée
  du fichier lui-même, est à côté dans `vrm/Seed-san.LICENCE.txt`). La plupart des modèles VRoid Hub
  / Booth interdisent la redistribution : pour tout le reste, chacun apporte les siens.
- **`environments/` et `vrma/` sont suivis VOLONTAIREMENT** : tout le monde doit avoir la même
  scène, donc seuls des assets librement redistribuables y vont. Animations et décors sont crédités
  dans les [crédits](#crédits) ; le détail juridique fichier par fichier est dans `vrma/NOTICE.md`
  et `environments/CREDITS.md`.
- `presets/hana/` est le seul personnage livré avec le dépôt — un exemple écrit pour n'être
  personnel à personne, bilingue, et portant l'avatar d'exemple pour qu'une installation neuve ait
  quelque chose à montrer dès le premier lancement (remplace-le par le tien en un menu). Au premier
  lancement, chaque dossier de `presets/` est copié dans `data/characters/` puis plus jamais
  écrasé — éditer ton personnage ne touche donc pas au dépôt, et un `git pull` ne touche pas à ton
  personnage. Tes propres presets restent locaux : tout `presets/` est ignoré par git sauf `hana/`.
- Poser un mot de passe protège toutes les routes `/api/` (hors la connexion elle-même) ; le
  changer révoque les sessions existantes. Les requêtes mutantes venues d'un autre site sont
  refusées.

## Arborescence

```
data/                  # TES données (jamais committées)
  config.json          # réglages
  ui.json              # préférences d'interface (langue, thème, affichage, dernière conversation)
  characters/<id>/     # un dossier par personnage
    character.json     # nom, modèle 3D, portrait, fond, décor, thème, messages d'accueil
    system-prompt.md   # LE prompt — édite-le librement
    memory/            # MEMORY.md (index) + un fait par fichier
    chats/             # un .jsonl par conversation
backups/               # archives d'avant-restauration (jamais committées, jamais purgées)
presets/               # personnages livrés avec l'app (copiés dans data/ au 1er lancement)
vrm/                   # tes modèles .vrm (+ Seed-san.vrm, l'avatar d'exemple, committé)
backgrounds/           # tes fonds d'écran
portraits/             # portraits 2D des cards importées (avatar sans VRM)
environments/          # pièces 3D (.glb) et leurs sidecars de placement optionnels
vrma/                  # animations humanoïdes (.vrma) — libres, livrées avec l'app
vrma/extra/            # clips convertis non retenus — jamais chargés (cf. vrma/README.fr.md)
client/                # front React (Vite)
server/                # serveur Express + API
shared/                # types partagés client/serveur
docs/                  # guides d'accès distant et mobile, et les captures du README
scripts/               # mock-llm (faux backend compatible OpenAI)
devtools/              # banc d'essai des animations + diagnostic biomécanique (hors app)
```

## Crédits

Hanami ne serait pas là sans le travail d'autres gens. Tout est réuni ici — **y compris ce
qu'aucune licence n'oblige à citer**, parce qu'un crédit caché n'honore personne.

### Animations

- **[Overte](https://github.com/overte-org/overte)** — *Apache-2.0*. **111 des 151 clips** de la
  bibliothèque active (plus les 15 clips de réserve de `vrma/extra/`, tous Overte eux aussi), et de
  loin la source principale : **tout le mode face à face de la famille par défaut** — cinq
  animations de repos, cinq repos
  « en train de parler », et vingt et un gestes (`neutral`, `happy` ×4, `sad`, `angry` ×2, `relaxed`
  ×3, `nod` ×5, `shake`, `think` ×2, `raise-hand` ×2) — plus l'intégralité de la locomotion, des
  gestes tenus et des postures assises de la scène 3D : vingt allures, cinq arrêts, pivots, départ,
  changements de posture debout, gestes tenus décomposés en intro-maintien-sortie, et le
  vocabulaire assis complet (maintiens, parole, micro-variations, pivots, accord, désaccord, joie,
  pointage, lever de main). Le **graphe d'animation** d'Overte est livré avec, sous la même licence
  (`vrma/transitions.json`) : 34 machines à états, 165 états, 392 transitions — la logique de
  comportement d'un avatar, déjà résolue. Ce ne sont ni des captures brutes ni du Mixamo recyclé :
  elles ont été **faites à la main dans Maya** par un animateur salarié de High Fidelity, et c'est
  ce soin d'animateur qui se voit — les doigts sont animés, les poses se raccordent entre elles, et
  les boucles se referment.
  Copyright High Fidelity (2013-2019), contributeurs Vircadia (2019-2021), Overte e.V. (2022-2026).

  Hanami reprend aussi d'Overte, **porté en TypeScript**, le cœur de son moteur d'animation de
  personnage : la cinématique inverse à deux os et le pole vector du genou, la table des limites
  articulaires humaines (contraintes swing/twist os par os), le système de regard — saccades, cible
  déplacée pendant le clignement, table de probabilités de conversation —, les jeux de poses de main
  détendue et de poing, et la boîte à outils mathématique qui porte le tout. Les fichiers concernés
  gardent l'avis de copyright d'origine et la mention de modification exigée par l'Apache-2.0 §4(b) ;
  le relevé complet est dans [`NOTICE.md`](NOTICE.md). Auteurs d'origine du code repris :
  Anthony J. Thibault, Andrew Meadows, Angus Antley, Luis Cuenca, Howard Stearns, Seth Alves,
  Stephen Birarda, Mark Peng. Sans eux, ce moteur n'existerait pas.
- **[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)** — *MIT*, © Microsoft
  Corporation (2020). **38 clips**, la **seconde famille de face à face** (préfixe `rb-`) : quatre
  repos, trois repos « en train de parler », **trois socles d'écoute** — un rôle qu'Overte n'a pas
  du tout, joué pendant que vous tapez — et vingt-huit gestes (`happy` ×3, `neutral` ×5, `relaxed`
  ×4, `angry` ×2, `sad`, plus six briques de conversation en réserve). Une famille se choisit par
  personnage et **ne se mélange jamais** à l'autre : le raccord croisé mesure 16,5 à 20,3 cm, deux
  fois et demie le seuil d'acceptation. Le convertisseur et son plan sont livrés
  ([`scripts/convert-rocketbox.mjs`](scripts/convert-rocketbox.mjs)), avec le commit source épinglé :
  les 38 clips se refabriquent à l'octet près. La MIT exige que l'avis de copyright accompagne toute
  redistribution — il est dans [`vrma/NOTICE.md`](vrma/NOTICE.md) §4. Une demande de confirmation
  que les animations relèvent bien de la MIT du dépôt a été posée en amont
  ([issue #24](https://github.com/microsoft/Microsoft-Rocketbox/issues/24)) et reste ouverte : elle
  est conservée comme trace de bonne foi, pas comme une condition de la licence.
- **[Quaternius](https://quaternius.com)**, *Universal Animation Library* — *CC0 1.0*, domaine
  public, **aucune attribution requise** : on la donne quand même. Deux clips, la seule famille
  qu'Overte n'a pas : s'asseoir et se lever. Leurs deux extrémités ont été ancrées sur les poses
  voisines pour que la séquence d'assise se referme (voir [`vrma/NOTICE.md`](vrma/NOTICE.md)). Les
  trois temps du saut venaient du même pack : ils ont été **retirés**, faute de raccorder — ni chez
  Quaternius ni chez Overte, dont la phase aérienne n'est pas une animation mais trois poses
  pilotées par le moteur physique.
- **[CMU Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu)**, conversion BVH
  « Daz-friendly » de **Bruce Hahne / cgspeed** (<https://www.cgspeed.com>). Cette base a fourni
  quinze gestes d'émotion à la première version de la bibliothèque ; **plus aucun fichier n'en
  dérive** — mesurés, ils s'accrochaient tous au retour vers le repos, et six ont été remplacés par
  des animations Overte, neuf retirés (voir [`vrma/NOTICE.md`](vrma/NOTICE.md)). Le crédit reste
  ici parce que le travail a servi, et les remerciements que la base exige avec :

  > The data used in this project was obtained from mocap.cs.cmu.edu.
  > The database was created with funding from NSF EIA-0196217.

### Décors 3D

Sept pièces d'intérieur, toutes en **CC BY 4.0** — la seule licence de ce projet qui *impose*
l'attribution. Via [Sketchfab](https://sketchfab.com) :

- « **Anime Class Room** » par **AnixMoonLight** ([profil](https://sketchfab.com/ani111)) — la salle
  de classe.
- « **Cute Isometric Room ✿** » par **JaDe.Dfr** ([profil](https://sketchfab.com/JaDe.Dfr)) — le
  loft cosy.
- « **Rustic Bedroom** » par **Bársh** ([profil](https://sketchfab.com/borsh_and)) — la chambre
  rustique.
- « **Low Poly Restaurant Interior Scene** » par **GameAssetsFin**
  ([profil](https://sketchfab.com/MarkoJantti)) — le restaurant.
- « **Small Cafe** » par **dylanheyes** ([profil](https://sketchfab.com/dylanheyes)) — le café.
- « **Japanese Classroom** » par **T I A N** ([profil](https://sketchfab.com/Tian96)) — la grande
  salle de classe japonaise.
- « **apartment floor plan** » par **SrMonteiro**
  ([profil](https://sketchfab.com/crispimrafael)) — l'appartement en plan de coupe.

### Avatar d'exemple

- « **Seed-san** » par **VirtualCast, Inc.** — *VRM Public License 1.0*
  ([licence](https://vrm.dev/licenses/1.0/),
  [modèle](https://github.com/vrm-c/vrm-specification/tree/master/samples/Seed-san)). Le seul
  modèle 3D livré avec Hanami : c'est lui que porte Hana au premier lancement, et lui qu'on voit sur
  toutes les captures ci-dessus. Il est là parce qu'il fait partie des très rares modèles VRM
  présentables qu'on a légalement le droit de **redistribuer** — ses conditions de licence, écrites
  DANS le fichier et lisibles par n'importe qui, portent `allowRedistribution: true` et
  `modification: allowModificationRedistribution`, là où la quasi-totalité des modèles gratuits
  VRoid Hub / Booth autorisent l'usage et interdisent la redistribution. Les mêmes conditions
  portent `creditNotation: required` : ce crédit n'est pas une politesse, c'est la condition. Le
  fichier est livré octet pour octet tel que publié, et les termes sont recopiés dans
  `vrm/Seed-san.LICENCE.txt`.

### Police

- **[Mulish](https://github.com/googlefonts/mulish)**, par The Mulish Project Authors — *SIL Open
  Font License 1.1* (texte intégral : `client/public/fonts/OFL-Mulish.txt`). Toute la typographie
  de l'interface. L'OFL n'exige pas d'attribution dans la documentation : on la donne quand même.

### Code

Rien de ce qui suit n'exige d'être cité. Tout y est quand même.

- **[vrm-c/bvh2vrma](https://github.com/vrm-c/bvh2vrma)** — *MIT*, VRM Consortium. Ses convertisseurs
  ont servi de référence pour écrire les nôtres : c'est de là que vient notre compréhension de
  l'écriture de l'extension `VRMC_vrm_animation` et du traitement de la translation du bassin.
- **[three.js](https://threejs.org)** (*MIT*, mrdoob et ses contributeurs) — tout le rendu 3D.
- **[@pixiv/three-vrm](https://github.com/pixiv/three-vrm)** et **@pixiv/three-vrm-animation**
  (*MIT*, pixiv) — le chargement des modèles VRM, le rig humanoïde normalisé et la lecture des
  `.vrma`. Sans eux il n'y a pas d'avatar.
- **[React](https://react.dev)** (*MIT*) — l'interface. **[Express](https://expressjs.com)** (*MIT*,
  TJ Holowaychuk) — le serveur. **[Vite](https://vite.dev)** (*MIT*, Evan You) — le build et le
  serveur de développement. **[TypeScript](https://www.typescriptlang.org)** (*Apache-2.0*,
  Microsoft) et **[tsx](https://github.com/privatenumber/tsx)** (*MIT*, Hiroki Osame) — le langage
  et son exécution directe côté serveur.

Le détail juridique — correspondance fichier par fichier, avis de licence intégraux, mentions à
conserver en cas de redistribution — est dans [`vrma/NOTICE.md`](vrma/NOTICE.md) pour les animations
et [`environments/CREDITS.md`](environments/CREDITS.md) pour les décors. Cette section donne le
crédit ; ces deux fichiers le documentent.

## Licence

AGPL-3.0. Les modèles VRM et les images ne sont pas inclus — respecte la licence de chaque
modèle que tu utilises. Les animations `.vrma` de `vrma/` et les décors de `environments/` portent
leurs propres licences : voir les [crédits](#crédits) ci-dessus.

## Soutenir

Hanami est gratuit et le restera — pas de paywall, pas de version premium, jamais. Si l'outil
t'apporte quelque chose et que tu as envie de laisser un pourboire, il y a un
[Ko-fi](https://ko-fi.com/undiai). Ça aide son auteur plus que tu ne le crois. 🌸
