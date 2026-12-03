// i18n maison — deux dictionnaires plats (fr/en), zéro dépendance.
// Le dictionnaire français est la source de vérité : le type des clés en dérive,
// donc une clé manquante côté anglais casse `tsc`.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { ChatMeta } from '../../shared/types'
import type { ErrorCode, ErrorParams } from '../../shared/errorCodes'
import { getPref, setPref } from './prefs'

export type Lang = 'fr' | 'en'

const FR = {
  // ── Commun ───────────────────────────────────────────────────────────────
  loading: 'Chargement…',
  save: 'Enregistrer',
  saving: 'Enregistrement…',
  saved: 'Enregistré.',
  cancel: 'Annuler',
  close: 'Fermer',
  create: 'Créer',
  edit: 'Modifier',
  copy: 'Copier',
  copied: 'Copié !',
  confirmDelete: 'Confirmer la suppression',
  confirmQuestion: 'Confirmer ?',
  unsavedConfirm: 'Modifications non enregistrées — fermer quand même ?',
  selectMenuOptions: 'Choix disponibles',
  selectMenuEmpty: 'Aucun choix',

  // ── Langue ───────────────────────────────────────────────────────────────
  language: 'Langue',
  langFr: 'Français',
  langEn: 'English',

  // ── Thèmes ───────────────────────────────────────────────────────────────
  theme: 'Thème',
  themeSakura: 'Sakura',
  themeMinuit: 'Minuit',
  themeMatcha: 'Matcha',
  themeBraise: 'Braise',
  themeEncre: 'Encre',
  themeCustom: 'Perso',
  themeAppDefault: 'Thème de l’app',
  customThemeBg: 'Fond',
  customThemeAccent: 'Accent',
  themeCode: 'Code du thème (partageable — collez-en un ici)',
  sectionScene: 'Scène',
  avatarVisible: 'Afficher l’avatar',
  avatarVisibleSub:
    'Masqué : toute la scène disparaît (avatar 3D, portrait 2D, fond, décor) et le chat prend toute la place — le moteur 3D est mis en pause, rien ne se rend à l’aveugle.',
  env3d: 'Décor 3D',
  env3dSub:
    'Affiche le décor du personnage autour de l’avatar. Éteint : fond 2D ou dégradé, comme avant.',
  vrmaOn: 'Animations gestuelles',
  vrmaOnSub:
    'Utilise les fichiers .vrma du dossier vrma/ : idle en boucle et gestes liés aux émotions. Éteint : respiration seule.',
  sceneLive: 'Scène vivante',
  sceneLiveSub:
    'Le personnage occupe la pièce : il se tourne vers vous, s’y déplace, s’assoit sur ce qu’il y trouve. Éteint : il reste à sa place, comme avant.',
  sceneLiveNoMobile:
    'Réservé au grand écran : sur un écran étroit la scène n’est qu’un bandeau, l’avatar reste posé devant le décor.',
  sceneLiveNoVrma: 'Demande les animations gestuelles : sans les fichiers .vrma, il n’y a aucun pas à jouer.',
  // Astuce montrée UNE SEULE FOIS, en surimpression basse de la scène, à la
  // première scène vivante réellement en service (préférence hint3dSeen). Rien
  // ne signalait ces trois gestes : ils s'apprenaient par accident, ou pas.
  scene3dHint:
    'Cliquez le sol pour l’y envoyer, un siège pour l’y asseoir, le personnage pour attirer son attention.',

  // ── Coquille de l’application ────────────────────────────────────────────
  collapseChat: 'Replier le chat pour voir l’avatar',
  expandChat: 'Déplier le chat',
  backendDown: 'Backend LLM injoignable — vérifiez l’URL dans les réglages.',
  openSettings: 'Réglages',
  welcomeTitle: 'Bienvenue dans Hanami',
  noCharacters: 'Aucun personnage pour l’instant. Créez-en un, ou importez une carte SillyTavern.',
  createCharacter: 'Créer un personnage',
  exportCharacter: 'Exporter en carte (PNG ou .json)',
  // Voix propre au personnage (dialog Personnages) — le serveur de synthèse,
  // lui, reste un réglage d'application.
  characterTts: 'Voix',
  characterTtsSub:
    'Ce personnage lit ses réponses à voix haute. Éteint par défaut : chaque personnage décide, la synthèse ne parle que pour ceux qui l’ont allumée.',
  characterTtsOffGlobally:
    'La synthèse vocale est éteinte dans les Réglages : allumez-la là-bas pour entendre ce personnage.',
  characterVoice: 'Sa voix',
  characterVoicePlaceholder: 'identifiant exact (ex. clone:Sakurav1)',
  characterVoiceHint:
    'Laissez vide pour la voix par défaut des Réglages. « Tester » interroge le serveur de synthèse configuré et propose ses voix.',
  characterTtsModel: 'Modèle de sa voix',
  characterTtsModelPlaceholder: 'identifiant exact chez le serveur de synthèse',
  characterTtsModelHint:
    'Laissez vide pour le modèle par défaut des Réglages. C’est le modèle qui produit la voix, pas le serveur — celui-ci reste un réglage d’application.',
  // Famille d'animations propre au personnage (dialog Personnages). Deux
  // bibliothèques complètes et étanches — cf. vrma/README.md.
  characterAnimations: 'Gestuelle',
  animOverte: 'Overte',
  animRocketbox: 'Rocketbox',
  characterAnimationsHint:
    'Deux bibliothèques complètes, jamais mélangées. Rocketbox apporte une gestuelle plus large et un socle d’écoute : le personnage change de posture pendant que vous tapez. Marcher et s’asseoir restent d’Overte dans les deux cas — la scène vivante 3D n’existe que là.',
  importTitle: 'Importer',
  settingsUnavailable: 'Réglages indisponibles (serveur injoignable).',
  responseInterrupted: 'Réponse interrompue par le serveur.',
  vrmLoadError: 'Le modèle 3D n’a pas pu être chargé.',
  environmentLoadError: 'Le décor 3D n’a pas pu être chargé.',
  environmentLoading: 'Chargement du décor…',
  // Décor affiché mais mal calé (bannière discrète, côté scène). L'analyse
  // recale toute seule les décors qu'elle peut ; il ne reste ici que ce qu'elle
  // n'a pas le droit de corriger — un `spawn` de sidecar, la parole de l'auteur
  // — ou ce qu'elle n'a pas su corriger. Sans ces phrases, l'écran est sombre
  // et muet, alors que la mesure existe dans le fichier d'analyse.
  envPlacementGround: 'Ce décor place son sol à {m} m des pieds du personnage.',
  envPlacementBlind: 'Ce décor enferme la caméra là où le personnage se tient.',
  envPlacementOutside: 'Ce décor pose le personnage hors de sa pièce praticable.',
  envPlacementFix: 'Ajoutez « "spawn": {spawn} » dans {file}, à côté du .glb.',
  resetLayout: 'Réinitialiser l’affichage (avatar et panneaux)',
  resizeChatPanel: 'Largeur du chat — glissez, double-clic pour réinitialiser',
  resizeVnBox: 'Taille de la boîte de dialogue — glissez, double-clic pour réinitialiser',
  sheetHandleHint: 'Toucher : replier · Glisser : hauteur · Double-toucher : réinitialiser',
  vnHideBox: 'Masquer le dialogue (la scène seule)',
  vnShowBox: 'Réafficher le dialogue',

  // ── Erreurs côté client (celles du serveur passent par SERVER_ERROR_I18N) ─
  authRequired: 'Authentification requise',
  serverError: 'Erreur serveur ({status})',
  serverUnreachable: 'Serveur Hanami injoignable',
  wrongPassword: 'Mot de passe incorrect',
  streamUnavailable: 'Flux de réponse indisponible',

  // ── Barre du haut ────────────────────────────────────────────────────────
  menus: 'Menus',
  chats: 'Conversations',
  characters: 'Personnages',
  memory: 'Mémoire',
  importMenu: 'Importer (SillyTavern)',
  promptInspectorTitle: 'Inspecteur de prompt',
  settings: 'Réglages',
  vnMode: 'Mode visual novel',

  // ── Saisie et fil de messages ────────────────────────────────────────────
  // Le libellé long reste le nom accessible du champ ; le champ, lui, affiche le
  // court. Mesuré (Segoe UI 15 px, la police de l'interface) : « Écrire un
  // message… » demande 130,4 px alors que le champ n'offre que 119 px utiles à
  // 320 px de panneau, 130 px en plein écran à 320 et 100 px en mode VN — il
  // passait à la ligne et la seconde ligne était coupée par la hauteur du champ
  // (21 px, une ligne entière), on ne lisait que « Écrire un ». « Message… » :
  // 69,3 px, il tient dans les trois cas avec 30 px de marge au pire.
  // « Votre message… » (108,2 px) ne tenait pas en mode VN.
  writeMessage: 'Écrire un message…',
  writeMessageShort: 'Message…',
  cmdMenuLabel: 'Commandes',
  cmdCompactHint: 'Compacter la conversation (instruction possible après la commande)',
  cmdCleanHint: 'Ouvrir une conversation vierge',
  cmdSearchHint: 'Forcer une recherche web sur ce sujet',
  vnYou: 'Vous',
  send: 'Envoyer',
  stop: 'Arrêter la génération',
  dictate: 'Dicter',
  dictateListening: 'Écoute…',
  impersonate: 'Écrire à ma place',
  replyInProgress: 'Réponse en cours',
  toolCall: '{name} : {args}',
  webSearchStatus: 'Recherche sur le Web : {query}',
  toolResultsHint: 'Cliquer pour voir les résultats',
  toolRunningHint: 'Action en cours…',
  toolTraceList: 'Liste les fichiers',
  toolTraceWebOpen: 'Lit la page : {target}',
  toolTraceRead: 'Lit {target}',
  toolTraceWrite: 'Écrit {target}',
  toolTraceEdit: 'Modifie {target}',
  toolTraceDelete: 'Supprime {target}',
  toolTraceMemSave: 'Mémoire : crée {target}',
  toolTraceMemUpdate: 'Mémoire : modifie {target}',
  toolTraceMemAppend: 'Mémoire : ajoute à {target}',
  toolTraceMemRead: 'Mémoire : lit {target}',
  toolTraceMemDelete: 'Mémoire : supprime {target}',
  regenerate: 'Régénérer',
  continueReply: 'Continuer',
  copyMessage: 'Copier le message',
  deleteMessage: 'Supprimer le message',
  deleteMessageArmed: 'Cliquer encore pour supprimer',
  editMessage: 'Modifier le message',
  replyToMessage: 'Répondre à ce message',
  replyingTo: 'En réponse à {name}',
  quotedLine: '{name} : {text}',
  rememberThis: 'Retenir ce message (mémoire)',
  remembered: 'Épinglé dans la mémoire (moments.md).',
  pinMessage: 'Épingler ce message',
  unpin: 'Retirer l’épingle',
  // Variantes de réponse : « Régénérer » les empile, ces flèches les feuillettent.
  // Le titre dit l'essentiel — au prochain message, seule celle qu'on lit reste.
  variantCount: '{n}/{m}',
  variantPrev: 'Variante précédente',
  variantNext: 'Variante suivante',
  variantTitle: 'Variante {n} sur {m} — seule celle qui est affichée sera conservée au prochain message',

  // ── Images (modèles à vision) ────────────────────────────────────────────
  attachImage: 'Joindre une image',
  removeImage: 'Retirer cette image',
  imageAlt: 'Image jointe',
  viewImage: 'Voir l’image en grand',
  closeImage: 'Fermer l’image',

  // ── Recherche dans la conversation (Ctrl+F, ou la loupe de la barre) ──────
  searchInChat: 'Rechercher dans la conversation',
  // Même règle que le composer : le champ affiche court, `searchInChat` reste son
  // nom accessible. « Rechercher dans la conversation… » demande 223,7 px pour
  // 183 px utiles à 320 px de large — 18,2 % du libellé était coupé, on lisait
  // « Rechercher dans la conversa ». « Rechercher… » : 84,3 px.
  searchPlaceholder: 'Rechercher…',
  searchCount: '{n}/{m}',
  searchPrev: 'Correspondance précédente',
  searchNext: 'Correspondance suivante',
  searchClose: 'Fermer la recherche',

  // ── Conversations ────────────────────────────────────────────────────────
  newChat: 'Nouvelle conversation',
  noChats: 'Aucune conversation pour l’instant.',
  filterChats: 'Filtrer par titre…',
  noChatsMatch: 'Aucune conversation ne porte ce titre.',
  defaultChatTitle: 'Conversation du {date}',
  renameChat: 'Renommer la conversation',
  renameChatHint: 'Entrée pour enregistrer, Échap pour annuler.',
  deleteChat: 'Supprimer',
  exportChat: 'Exporter la conversation (.md)',
  sceneNotesOpen: 'Notes de scène de cette conversation',
  sceneNotesOpenSet: 'Notes de scène (cette conversation en a)',
  exportChatHeader: '{character} · {messages} · commencée le {date}',
  forkChat: 'Dupliquer',
  forkSuffix: 'branche',
  messagesOne: '{n} message',
  messagesMany: '{n} messages',
  // Ligne posée à la place des images d'un message dans le fichier exporté : les
  // vignettes sont des data URLs, les recopier pèserait des mégaoctets par image.
  exportImagesOne: '{n} image jointe',
  exportImagesMany: '{n} images jointes',
  // « Notre histoire » : ligne unique en pied des conversations, montée à partir
  // des trois fragments ci-dessous (chacun accordé avec isPlural).
  statsLine: '💗 {days} · {messages} · {activeDays}',
  statsDaysOne: '{n} jour ensemble',
  statsDaysMany: '{n} jours ensemble',
  statsActiveDaysOne: '{n} jour de conversation',
  statsActiveDaysMany: '{n} jours de conversation',

  // ── Personnages ──────────────────────────────────────────────────────────
  newCharacter: 'Nouveau personnage',
  editCharacter: 'Modifier le personnage',
  charactersEmpty: 'Aucun personnage. Créez-en un, ou importez une carte SillyTavern via le menu Importer.',
  nameRequired: 'Le nom est requis.',
  name: 'Nom',
  vrmModel: 'Modèle 3D (VRM)',
  noModel: 'Aucun modèle',
  portrait: 'Portrait',
  portraitHint: 'Image de la carte importée — tient lieu d’avatar tant qu’aucun modèle 3D n’est choisi.',
  photo: 'Photo',
  photoHint:
    'Vignette du personnage dans la liste — et son avatar en scène quand il n’a ni modèle 3D ni portrait de carte. À défaut : le portrait de sa carte, puis son initiale.',
  photoCapture: 'Capturer le modèle 3D',
  photoCaptureHint: 'Cadrez l’avatar à l’écran, puis capturez : la photo est ce que vous voyez.',
  photoUpload: 'Envoyer une image',
  photoRemove: 'Retirer',
  photoNoModel: 'Aucun modèle 3D à capturer.',
  photoUnreadable: 'Image illisible.',
  photoTooLarge: 'Image trop lourde (8 Mo maximum).',
  background: 'Fond',
  defaultGradient: 'Dégradé par défaut',
  environment: 'Décor 3D',
  noEnvironment: 'Aucun décor',
  environmentHint:
    'Remplace le fond 2D — l’avatar est posé dans le décor. Fichiers .glb du dossier environments/.',
  envCompressed:
    'Décor compressé (Draco, meshopt ou KTX2) — non pris en charge : réexporte le .glb sans compression.',
  vrmNoData: 'Fichier sans données VRM : {file}',
  addBackground: 'Ajouter une image de fond',
  backgroundFormat: 'Format non pris en charge (png, jpg, webp).',
  backgroundTooLarge: 'Image trop lourde (15 Mo maximum).',
  greeting: 'Message d’accueil',
  greetingPlaceholder: '[happy] Bonjour ! …',
  greetingHint: 'Affiché en première bulle d’un nouveau chat — jamais envoyé au backend.',
  greetingMode: 'Premier message',
  greetingModeWritten: 'Écrit',
  greetingModeGenerated: 'Généré par le modèle',
  greetingModeAsk: 'Demander',
  greetingModeSub:
    'Écrit : une salutation est tirée au hasard. Généré : le modèle ouvre la conversation. Demander : le choix est proposé à chaque nouvelle conversation.',
  greetingVariants: 'Variantes',
  addGreetingVariant: '+ Ajouter une variante',
  removeVariant: 'Retirer cette variante',
  askGreetingTitle: 'Comment ouvrir cette conversation ?',
  askGreetingWritten: 'Écrit',
  askGreetingGenerated: 'Généré',
  systemPrompt: 'Prompt système',
  systemPromptCreateHint:
    'Le caractère du personnage. Écrivez-le maintenant : en accueil « généré » ou « demander », le modèle ouvre la conversation dès la création. Laissé vide, un prompt par défaut est écrit.',
  deleteCharacterWarn: 'Supprimer ce personnage supprime aussi tous ses chats et sa mémoire.',
  deleteCharacterArmed:
    'Dernière chance : cette action supprime le personnage, ses chats et sa mémoire. Irréversible.',
  deleteCharacter: 'Supprimer le personnage',
  // Overrides de génération par personnage : un champ vide retombe sur le
  // réglage global de l'app (le placeholder le dit). Le backend et la clé API
  // ne se surchargent PAS ici : c'est le moteur de la maison.
  llmSection: 'Modèle (ce personnage)',
  llmSectionHint:
    'Overrides pour ce personnage uniquement — un champ vide retombe sur le réglage global de l’app (indiqué en filigrane). Backend et clé API restent globaux : c’est le moteur, pas la propriété du personnage.',
  llmUseGlobal: 'Modèle global (réglages)',
  llmModeGlobal: 'Global',
  llmGlobal: 'Global : {value}',

  // ── Compression de contexte (chantier B) ─────────────────────────────────
  // Opt-in par personnage : le contexte part COMPRESSÉ au LLM (moins de
  // tokens, rappel et fidélité intacts). L'original n'est JAMAIS modifié.
  emotionsAfterToggle: 'Émotions lues après coup',
  emotionsAfterSub:
    'Hanami ne demande au personnage ni étiquettes d’émotion ni gestes. Une fois sa réponse écrite, il pose à part au modèle chargé « quelle émotion dans ce message ? » — le personnage ne voit jamais cette question. L’expression vient à la fin de la réponse ; si le serveur ne répond pas, un petit lexique décide.',
  emotionsAfterPromptHint:
    'Son prompt demande encore des étiquettes d’émotion : retirez cette consigne (par exemple la section « Expressions ») si vous n’en voulez plus.',
  compressToggle: 'Compression de contexte',
  compressToggleSub:
    'Réduit les tokens envoyés au LLM pour ce personnage : prompt et persona densifiés, mémoire compressée (bouton ci-dessous). L’original n’est jamais modifié — désactiver reprend le contexte tel quel.',
  compressBtn: 'Compresser la mémoire',
  compressBtnHint:
    'Un appel au modèle densifie chaque fichier de faits ; un vérifieur rejette toute perte de fait (repli sûr). Le résultat est mis en cache et exploité au prochain message.',
  compressBusy: 'Compression en cours…',
  compressResult: 'Mémoire : ≈ {before} → {after} tokens{gain} · {llm} par le LLM, {rejected} repli sûr',

  // ── Réglages ─────────────────────────────────────────────────────────────
  // Onglets du dialog : trois groupes, un seul formulaire.
  tabAppearance: 'Apparence',
  tabModel: 'Modèle',
  tabFeatures: 'Fonctions',
  tabCredits: 'Crédits',
  sectionConversation: 'Conversation',
  // Personas de l'utilisateur : une collection de « moi ». Le persona par
  // défaut s'applique à tous les personnages ; un personnage peut en épingler
  // un autre sur sa carte (dialog Personnages).
  sectionPersona: 'Vous',
  personaName: 'Votre nom',
  personaNamePlaceholder: 'comment le personnage vous appelle',
  personaDescription: 'Qui vous êtes (en deux lignes)',
  personaDescriptionPlaceholder: 'Ce que le personnage sait de vous : métier, goûts, façon d’être…',
  personaHint:
    'Injecté dans le prompt (visible dans l’Inspecteur) : le persona par défaut s’applique à tous vos personnages, et un personnage peut en épingler un autre sur sa carte. Le nom du persona actif remplace aussi {{user}} dans les cartes importées.',
  personasEmpty: 'Aucun persona : aucun bloc n’est injecté, et {{user}} reste « User ».',
  personasAdd: 'Ajouter un persona',
  personaDefault: 'Par défaut',
  personaDelete: 'Supprimer ce persona',
  charPersona: 'Persona (ce personnage)',
  charPersonaDefault: 'Défaut des Réglages',
  charPersonaHint: 'Qui vous êtes face à ce personnage. Vide = le persona par défaut des Réglages.',
  sectionBackend: 'Backend LLM',
  backendUrl: 'URL du backend (compatible OpenAI)',
  apiKey: 'Clé API',
  model: 'Modèle',
  modelPlaceholder: '(certains backends l’ignorent)',
  // Boutons de sonde (backend LLM et serveur TTS — même grammaire visuelle).
  probe: 'Tester',
  probing: '…',
  testOkOne: 'Connexion réussie — {n} modèle détecté.',
  testOkMany: 'Connexion réussie — {n} modèles détectés.',
  chooseDetectedModel: 'Modèles détectés — cliquez pour remplir le champ Modèle',
  visionMode: 'Images (vision)',
  visionModeAuto: 'Auto',
  visionModeOn: 'Activé',
  visionModeOff: 'Désactivé',
  visionModeSub:
    'Auto : détection auprès du backend (Ollama, ou llama.cpp lancé avec le --mmproj du modèle). Activé : forcer. Désactivé : jamais. Le trombone de la saisie n’apparaît que si le modèle sait lire une image.',
  sectionGeneration: 'Génération',
  modelMode: 'Mode du modèle',
  modelModeFull: 'Complet',
  modelModeSimple: 'Simple',
  modelModeSub:
    'Simple : aucun outil n’est exposé au modèle — Hanami gère la mémoire côté serveur (les faits sont extraits à la compaction) et devine l’émotion à partir du texte. À choisir pour les petits modèles, qui échouent souvent au tool-calling.',
  temperature: 'Température',
  maxTokens: 'Tokens max (réponse)',
  thinkingLevel: 'Raisonnement (niveau)',
  thinkingLevelSub:
    'Règle le raisonnement (« thinking ») des modèles qui réfléchissent, comme Qwen3. Envoyé en reasoning_effort. Auto : aucun paramètre n’est envoyé, le modèle décide — « Aucun » désactive le raisonnement. Les niveaux acceptés dépendent du backend et du modèle : avec llama.cpp, le gabarit de Qwen3.8 refuse « Maximal » (« Élevé » est son plus haut) ; un niveau refusé est signalé au premier message.',
  thinkingLevelAuto: 'Auto',
  thinkingLevelLow: 'Faible',
  thinkingLevelMedium: 'Moyen',
  thinkingLevelHigh: 'Élevé',
  thinkingLevelMax: 'Maximal',
  thinkingLevelNone: 'Aucun',
  maxHistory: 'Messages d’historique max envoyés',
  historyLimit: 'Limite de messages',
  historyLimitSub:
    'Activée : l’historique envoyé est coupé à « Messages d’historique max envoyés » (0 = aucun historique). Désactivée : tout l’historique est envoyé, sans coupure.',
  showThoughts: 'Afficher les pensées du modèle',
  showThoughtsSub: 'Montre le raisonnement (« thinking ») dans un bloc repliable au-dessus de la réponse.',
  thoughts: 'Pensées',
  notifySound: 'Son de notification',
  notifySoundSub: 'Un petit son à la fin de chaque réponse.',
  contextSize: 'Taille de contexte du modèle (tokens)',
  compactThreshold: 'Seuil de compaction (tokens)',
  compactThresholdSub:
    'Sert de limite d’auto-compaction quand la base est « Seuil de compaction ». 0 = pas de seuil : la limite devient la taille de contexte. Au-delà, un modèle local est plus lent, pas plus précis.',
  compactBasis: 'Base de la limite d’auto-compaction',
  compactBasisThreshold: 'Seuil de compaction',
  compactBasisContext: 'Taille de contexte',
  compactBasisSub:
    'La jauge et l’auto-compaction suivent la valeur choisie, pas les deux à la fois. « Seuil de compaction » = le seuil ci-dessus (à garder ≤ la taille de contexte) ; « Taille de contexte » = la taille du modèle (la compaction arrive plus tard).',
  autoCompact: 'Compaction automatique',
  timeAwareness: 'Notion du temps',
  timeAwarenessSub:
    'Le personnage sait la date, l’heure et le temps écoulé depuis votre dernier message (visible dans l’Inspecteur).',
  autoCompactSub:
    'Elle se déclenche sur le nombre de TOKENS dans le contexte (la jauge), pas sur le nombre de messages : quand la jauge atteint 100 %, les faits importants sont sauvés en mémoire, puis la conversation est résumée. Le résumé reste visible et modifiable. Le niveau auquel la jauge se remplit se règle dans « Seuil de compaction » ; « Messages d’historique max envoyés » ne coupe que l’historique envoyé, sans rien déclencher.',
  contextBadge: '{percent} %',
  contextBadgeTitle: 'Contexte utilisé : ~{tokens} / {limit} tokens',
  contextUsage: 'Prochain envoi : ~{tokens} tokens / {limit} ({percent} %)',
  compacting: 'Compactage de la conversation…',
  viewSummary: 'Résumé',
  summaryHint:
    'Ce résumé remplace les messages compactés dans le contexte envoyé au modèle. Corrigez-le librement — le vider annule la compaction (tout l’historique repart).',
  compactNow: 'Compacter maintenant',
  // Même règle que le composer et la recherche : le champ AFFICHE court et
  // s'ANNONCE long. Il partage une .row de 284 px avec « Compacter maintenant »
  // (157,7 px) et ne garde que 92 px utiles à 320 px de large — le libellé
  // complet en demande 421,7, soit 78,2 % coupé (on lisait « Instruction op »),
  // et 65,1 % encore à 375 px. « Instruction… » : 81,55 px, il tient partout.
  compactInstruction: 'Instruction optionnelle (ex. « garde tous les détails du voyage »)',
  compactInstructionPlaceholder: 'Instruction…',
  compactDone: 'Conversation compactée ({n} messages résumés).',
  // Pastille persistante au point de coupure (dérivée de summaryUpto) — à ne
  // pas confondre avec compactDone, la ligne éphémère « terminé » en bas du fil.
  compactDivider: 'Conversation résumée · {n} messages antérieurs condensés',
  // Échec de l'auto-compaction — plus jamais invisible : le 1ᵉʳ échec annonce
  // la relance, l'arrêt (après MAX) pointe vers le bouton manuel.
  autoCompactRetry: 'Auto-compaction : erreur — nouvel essai à la prochaine réponse.',
  autoCompactStopped:
    'Auto-compaction : {n} échecs d’affilée, plus tentée cette session (le bouton Compact de l’inspecteur reste là).',
  sectionTts: 'Synthèse vocale (TTS)',
  ttsEnabled: 'Lire les réponses à voix haute',
  ttsEnabledSub:
    'Interrupteur général de la voix, et serveur de synthèse pour tout le monde. Chaque personnage a ensuite le sien (Personnages → Modifier), éteint par défaut.',
  ttsUrl: 'URL du serveur TTS (compatible OpenAI)',
  ttsModel: 'Modèle TTS',
  ttsVoice: 'Voix',
  ttsHint:
    'Serveur exposant POST /audio/speech au format OpenAI — l’URL se termine souvent par /v1 (ex. http://127.0.0.1:8880/v1). Champs modèle/voix selon le serveur.',
  ttsProbeOk: 'Serveur joignable.',
  ttsProbeFail: 'Serveur injoignable.',
  ttsProbeNoVoices: 'aucune liste de voix exposée',
  ttsProbeVoices: 'Voix proposées par le serveur — cliquez pour remplir le champ Voix',
  ttsError: 'Synthèse vocale : {message}',
  replayTts: 'Réécouter',
  stopTts: 'Couper la voix',
  sectionSpontaneous: 'Messages spontanés',
  spontaneousEnabled: 'Le personnage peut écrire de lui-même',
  spontaneousEnabledSub:
    'Pendant vos absences : un petit mot après quelques heures, puis de plus en plus espacé, puis un dernier message compréhensif — et le silence jusqu’à votre retour. Jamais en dehors de la plage horaire.',
  spontaneousStart: 'Pas avant (heure)',
  spontaneousEnd: 'Pas après (heure)',
  sectionAutonomous: 'Tours autonomes',
  sectionMemoryTools: 'Mémoire & outils',
  memoryToggle: 'Mémoire',
  memoryToggleSub: 'Injecte le bloc mémoire dans le contexte et expose les outils mémoire.',
  memoryInjection: 'Injection mémoire',
  memoryInjectionAuto: 'Auto',
  memoryInjectionSelective: 'Pertinence',
  memoryInjectionSub:
    "Auto : tout ou rien (≤ 8000 caractères = tout, au-delà = index seul). Pertinence : classe les fichiers par rapport à la question courante et n'injecte que les plus utiles, le reste reste lisible à la demande.",
  fileTools: 'Outils fichiers',
  fileToolsSub:
    'Chaque personnage peut lire et écrire dans SON dossier : un sous-dossier à son nom, dans le dossier sandbox ci-dessous. Il ne voit ni ceux des autres personnages, ni ce qui est posé à la racine.',
  allowDelete: 'Autoriser la suppression de fichiers',
  allowDeleteSub: 'Danger : le personnage pourra supprimer des fichiers dans son dossier.',
  sandboxDir: 'Dossier sandbox des outils',
  sectionWebSearch: 'Recherche web',
  webSearchHelp: 'Choisissez ci-dessous le moteur de recherche du personnage. DuckDuckGo ne demande aucune configuration ; SearXNG et Tavily sont plus fiables.',
  webSearchToggle: 'Recherche web',
  webSearchToggleSub: 'Le personnage peut chercher sur le Web quand c’est utile — et /search force une recherche.',
  webSearchEngineLabel: 'Moteur de recherche',
  webSearchEngineDdg: 'DuckDuckGo',
  webSearchEngineSearxng: 'SearXNG',
  webSearchEngineTavily: 'Tavily',
  webSearchEngineDdgHint: 'Par défaut, aucune configuration — mais peut être temporairement limité (rate-limit) en cas d’usage intensif.',
  webSearchEngineSearxngHint: 'Recommandé : le plus privé et le plus fiable — demande une petite installation (voir le guide ci-dessous).',
  webSearchEngineTavilyHint: 'Fiable et simple : une clé API gratuite suffit.',
  webSearchUrlLabel: 'Instance SearXNG',
  webSearchUrlPlaceholder: 'http://127.0.0.1:8888',
  webSearchUrlHint: 'Adresse de votre instance SearXNG locale.',
  webOpenToggle: 'Lecture de pages web',
  webOpenToggleSub:
    'Le personnage peut ouvrir une page Web et en lire le texte — pour suivre un résultat de recherche, ou une adresse que vous lui donnez. Seules les pages publiques s’ouvrent : les adresses de votre réseau local sont refusées.',
  // ── Côté autonome (fiche du personnage) ──
  sideTitle: 'Côté',
  sideSimple: 'Simple',
  sideAutonomous: 'Autonome',
  sideSimpleHint:
    'Côté simple : vous parlez, {name} répond. Côté autonome : {name} a ses propres tours — dans sa dernière conversation, même quand vous parlez à un autre personnage — pour agir avec ses outils, vous écrire, ou laisser passer son tour. Un seul personnage à la fois vit de ce côté.',
  sideSendAutonomous: 'Envoyer vers le côté autonome',
  sideBackToSimple: 'Ramener en simple',
  sideConfirmSend:
    'Envoyer {name} vers le côté autonome ?\n\nSes tours démarrent : toutes les {pace}, {name} peut agir de son propre chef dans sa dernière conversation, même quand vous parlez à un autre personnage. Dès que vous écrivez, la main vous revient.\n\nRestent : sa carte, son corps 3D, ses conversations, sa mémoire et son dossier de notes.',
  sideConfirmReplace: '{other} vit déjà du côté autonome : ce personnage reviendra du côté simple, et ses tours s’arrêteront.',
  sideConfirmBack: 'Ramener {name} du côté simple ?\n\nSes tours s’arrêtent ; rien d’autre ne change (carte, corps 3D, conversations, mémoire, dossier de notes).',
  sideTurnsRunning: 'Ses tours : en marche',
  sideTurnsSub: 'En pause : toujours du côté autonome, mais plus aucun tour. En marche : ses tours s’arrêtent d’eux-mêmes après trois messages restés sans réponse, jusqu’à votre retour.',
  sidePace: 'Rythme de ses tours',
  sidePaceHint: 'Le temps entre la fin d’un tour et le début du suivant.',
  sideCreateHint: 'Le côté se choisit une fois le personnage créé.',
  charactersSectionAutonomous: 'Autonome',
  charactersSectionSimple: 'Simples',
  charactersAutonomousEmpty: 'Aucun personnage pour l’instant — ouvrez la fiche d’un personnage pour l’envoyer de ce côté.',
  charactersAutonomousPaused: 'en pause',
  autonomyPillOn: 'autonome',
  autonomyPillPaused: 'autonome · en pause',
  autonomyPillTitle: 'Ce que {name} a fait pendant ses tours',
  autonomousMovedHint:
    'Les tours autonomes appartiennent maintenant à un personnage : ouvrez Personnages, puis la fiche du personnage, et choisissez « Envoyer vers le côté autonome ». C’est là que se règlent ses tours et leur rythme.',
  autonomousMovedCurrent: 'Personnage autonome : {name} ({state}).',
  autonomousStateOn: 'tours en marche',
  autonomousStatePaused: 'tours en pause',
  paceSeconds: '{n} s',
  paceMinutes: '{n} min',
  paceHours: '{n} h',
  // ── Activités ──
  activities: 'Activités',
  activitiesSolo: 'En solo',
  activitiesSoloHint: 'Le personnage autonome les lance lui-même pendant ses tours — seulement celles que vous autorisez ici.',
  activitiesDuo: 'À deux',
  activitiesDuoHint: 'Vous les lancez avec le personnage affiché.',
  activitiesNoCharacter: 'Choisissez d’abord un personnage.',
  activityAllowSolo: 'Autorisée en solo',
  activityStartWith: 'Lancer avec {name}',
  activityCurrent: 'En cours avec {name} : {activity}',
  activityCurrentSolo: '{name} fait en solo : {activity}',
  activityStop: 'Terminer',
  activityMissing: 'Nécessite {needs} (Réglages > Fonctions).',
  activityNeedWebSearch: 'la recherche web',
  activityNeedWebOpen: 'la lecture de pages web',
  activityNeedFiles: 'les outils fichiers',
  activityNeedMemory: 'la mémoire',
  activityOwn: 'à vous',
  activityCreate: 'Créer une activité',
  activityEditTitle: 'Modifier l’activité',
  activityRemove: 'Retirer',
  activityRemoveConfirm: 'Retirer « {name} » de la liste ? Son fichier est mis de côté, pas effacé.',
  activityName: 'Nom',
  activityDescription: 'Description (une ligne)',
  activityModes: 'Qui la lance',
  activityModeSolo: 'Le personnage autonome, en solo (si vous l’autorisez)',
  activityModeDuo: 'Vous, à deux',
  activityNeeds: 'Outils nécessaires',
  activityRules: 'Règles',
  activityRulesHint: 'Ce que le personnage lit tant que l’activité dure : en mots simples, comme vous l’expliqueriez à quelqu’un. Le fichier est rangé dans {file}.',
  activityWebReadingName: 'Lire sur le web',
  activityWebReadingDesc: 'Choisir un sujet, lire sur le web, garder ce qu’on en retient.',
  activityJournalName: 'Tenir son journal',
  activityJournalDesc: 'Quelques lignes pour soi : la journée, les pensées, l’humeur.',
  activityFusionName: 'Fusion',
  activityFusionDesc: 'Faire glisser les tuiles, fusionner les égales, viser la plus grande. En solo ou à deux (un coup chacun).',
  fusionScore: 'Score {n}',
  fusionBest: 'Plus grande tuile {n}',
  fusionMoves: '{n} coups',
  fusionYourTurn: 'À vous de jouer',
  fusionTheirTurn: '{name} réfléchit…',
  fusionSolo: '{name} joue en solo',
  fusionOver: 'Partie finie — score {n}',
  fusionLastAuto: 'coup joué au hasard : le modèle n’a pas joué',
  fusionHide: 'Masquer',
  fusionShow: 'Fusion',
  fusionKeysHint: 'Flèches du clavier, ou les boutons.',
  fusionUp: 'Haut',
  fusionDown: 'Bas',
  fusionLeft: 'Gauche',
  fusionRight: 'Droite',
  fusionClose: 'Fermer la partie',
  webDoorTitle: 'La porte vers Internet',
  webDoorHelp:
    'Ces deux fonctions ouvrent au personnage une porte vers Internet, dans les deux sens. Ce qui sort : ses recherches et les adresses qu’il ouvre, y compris pendant ses tours autonomes, quand personne n’est devant l’écran. Ce qui entre : le texte des résultats et des pages, qu’il lit et qui peut l’influencer. La recherche passe par un moteur (DuckDuckGo sans installation, SearXNG recommandé, ou Tavily) ; lire une page n’en demande pas. Vous gardez la main : bloquez ci-dessous les sites qu’il ne doit jamais atteindre, et consultez le journal de tout ce qu’il a demandé.',
  webBlocklistLabel: 'Hôtes bloqués',
  webBlocklistHint:
    'Un hôte par ligne, « # » pour un commentaire. Un nom bloque aussi tous ses sous-domaines (exemple.com bloque www.exemple.com, mais www.exemple.com ne bloque pas exemple.com : écrivez le nom sans « www. » pour bloquer tout le site) ; une adresse IP bloque cette adresse, même atteinte par un nom, et une plage (198.51.100.0/24) toutes ses adresses. Une adresse collée en entier ne garde que son hôte. Le fichier {file} du dossier de données se modifie aussi à la main.',
  webBlocklistPlaceholder: '# Exemple :\nexemple.com\n203.0.113.7\n198.51.100.0/24',
  webBlocklistSave: 'Enregistrer la liste',
  webBlocklistSaved: 'Liste enregistrée.',
  webBlocklistStatus: '{n} entrée(s) en vigueur (noms, adresses, plages)',
  webBlocklistInvalid: 'Lignes non comprises, ignorées : {lines}',
  webBlocklistUnreadable: 'Le fichier de la liste est illisible ou trop gros : tant qu’il l’est, TOUT accès à Internet est bloqué.',
  webBlocklistDirty: 'Modifications non enregistrées',
  webLogButton: 'Journal des accès',
  webLogTitle: 'Journal des accès à Internet',
  webLogIntro:
    'Chaque recherche et chaque page demandées par un personnage, servies ou refusées, redirections comprises — la plus récente en haut. Le journal garde au moins les {keep} derniers accès, et plus longtemps ceux qui ont vraiment touché le réseau.',
  webLogProblemsOnly: 'Seulement les refus et les échecs',
  webLogRefresh: 'Actualiser',
  webLogClear: 'Vider le journal',
  webLogClearConfirm: 'Vider tout le journal des accès ? C’est définitif.',
  webLogEmpty: 'Aucun accès noté.',
  webLogShown: '{shown} sur {total}',
  webLogColWhen: 'Quand',
  webLogColWho: 'Qui',
  webLogColWhat: 'Quoi',
  webLogColResult: 'Résultat',
  webLogKindSearch: 'Recherche',
  webLogKindOpen: 'Page',
  webLogOutcomeOk: 'servi',
  webLogOutcomeEmpty: 'sans résultat',
  webLogOutcomeBlocked: 'bloqué',
  webLogOutcomeRefused: 'refusé',
  webLogOutcomeFailed: 'échec',
  tavilyApiKeyLabel: 'Clé API Tavily',
  tavilyApiKeyHint: 'Clé gratuite sur tavily.com — le plan gratuit suffit largement pour un usage personnel.',
  searxngGuideButton: 'Comment installer SearXNG ?',
  searxngGuideTitle: 'Installer SearXNG',
  searxngGuideIntro:
    'SearXNG est l’option la plus propre : vos recherches ne passent par aucun service tiers, restent privées, et ne sont jamais limitées. Ça demande une petite installation, mais rien de compliqué — même si vous n’avez jamais fait ça.',
  searxngGuideStep1: '1. Installez Docker Desktop (gratuit) : docker.com/products/docker-desktop — puis ouvrez-le une fois, il doit tourner en arrière-plan.',
  searxngGuideStep2:
    '2. Créez un dossier (par ex. « searxng » dans vos Documents), et dedans un fichier texte nommé settings.yml avec ce contenu — remplacez juste le texte secret par n’importe quelle suite de caractères à vous :',
  searxngGuideStep3: '3. Ouvrez un terminal DANS ce dossier, puis lancez cette commande (elle démarre SearXNG et le garde actif en arrière-plan) :',
  searxngGuideStep4: '4. Patientez quelques secondes, puis collez http://127.0.0.1:8888 dans le champ URL ci-dessus — c’est fait.',
  searxngGuideNote:
    'Le format JSON (déjà activé dans le fichier ci-dessus) est indispensable : sans lui, SearXNG répond mais Hanami ne peut pas lire les résultats (erreur 403).',
  sectionAccess: 'Accès',
  accessPassword: 'Mot de passe d’accès',
  accessPasswordHint: 'Utile si Hanami est exposé sur le réseau. Vide = accès libre en local.',
  secretConfiguredPlaceholder: '(configuré — laisser vide pour conserver)',
  secretNotConfiguredPlaceholder: '(non configuré)',
  secretWillClearPlaceholder: '(sera retiré à l’enregistrement)',
  removeSecret: 'Retirer',
  removePasswordConfirm: 'Retirer le mot de passe d’accès ? L’instance ne sera plus protégée.',
  sectionData: 'Données',
  backupDownload: 'Télécharger une sauvegarde',
  backupDownloading: 'Préparation…',
  backupHint:
    'Un zip de data/ et des portraits — modèles 3D, fonds, décors et animations non inclus.',

  // ── Crédits ──────────────────────────────────────────────────────────────
  // Cet onglet EST l'obligation CC BY des décors : « l'attribution doit rester
  // accessible aux utilisateurs de l'application ». Les libellés seuls sont
  // ici ; la liste, elle, vit dans shared/credits.ts (et, pour les décors, dans
  // les fichiers .glb eux-mêmes).
  creditsIntro:
    'Hanami repose sur le travail d’autres gens. Tout est réuni ici — y compris ce qu’aucune licence n’oblige à citer.',
  creditsEnvironments: 'Décors 3D',
  creditsEnvironmentsNote:
    'L’attribution ci-dessous est lue dans chaque fichier livré, jamais recopiée : un décor ajouté se crédite tout seul. La CC BY 4.0 l’impose et veut qu’elle reste accessible depuis l’application — la voici. L’échelle et le placement vivent à côté du modèle, pas dedans.',
  creditsEnvironmentsEmpty: 'Aucun décor installé.',
  creditsNoAttribution: 'Attribution absente du fichier — à retrouver avant toute redistribution.',
  creditsAnimations: 'Animations',
  creditsAvatar: 'Avatar d’exemple',
  creditsAvatarNote:
    'Le seul modèle 3D livré avec l’app, celui que porte Hana au premier lancement. Sa licence exige d’être citée, et elle autorise explicitement la redistribution — ce que la quasi-totalité des modèles VRM gratuits refusent. Vos propres modèles, déposés dans vrm/, ne regardent que vous.',
  creditsFont: 'Police',
  creditsCode: 'Code',
  creditsCodeNote: 'Rien de ce qui suit n’exige d’être cité. Tout y est quand même.',
  creditsBy: 'par',
  creditsAppLicense: 'Hanami lui-même est sous licence',
  creditsDocs:
    'Le détail juridique — correspondance fichier par fichier, avis de licence intégraux — vit dans NOTICE.md, vrma/NOTICE.md et environments/CREDITS.md. Cet écran donne le crédit ; ces fichiers le documentent.',

  // ── Restauration d'une sauvegarde ────────────────────────────────────────
  // Deux temps, toujours dans cet ordre : l'aperçu (qui n'écrit rien) puis la
  // confirmation armée. Les phrases disent ce qui sera REMPLACÉ, et surtout ce
  // qui ne le sera pas — une restauration ne supprime jamais.
  restoreTitle: 'Restaurer une sauvegarde',
  restoreChoose: 'Choisir une archive .zip',
  restoreReading: 'Lecture de l’archive…',
  restoreHint:
    'Un aperçu s’affiche avant toute écriture. Rien n’est supprimé : les personnages absents de l’archive sont conservés.',
  restoreFrom: 'Sauvegarde du {date}',
  restoreFromUnknown: 'Sauvegarde sans date',
  restoreFilesOne: '{n} fichier',
  restoreFilesMany: '{n} fichiers',
  restoreCharsOne: '{n} personnage',
  restoreCharsMany: '{n} personnages',
  restoreChatsOne: '{n} conversation',
  restoreChatsMany: '{n} conversations',
  restoreMemoryOne: '{n} fichier mémoire',
  restoreMemoryMany: '{n} fichiers mémoire',
  restorePortraitsOne: '{n} portrait',
  restorePortraitsMany: '{n} portraits',
  restoreConfigItem: 'les réglages',
  restoreUiItem: 'les préférences d’interface',
  restoreAddedOne: '{n} fichier ajouté',
  restoreAddedMany: '{n} fichiers ajoutés',
  restoreReplacedOne: '{n} fichier remplacé',
  restoreReplacedMany: '{n} fichiers remplacés',
  restoreIdenticalOne: '{n} fichier déjà identique',
  restoreIdenticalMany: '{n} fichiers déjà identiques',
  restoreStatusAdded: 'ajouté',
  restoreStatusReplaced: 'remplacé',
  restoreStatusIdentical: 'inchangé',
  restoreKept: 'Conservés tels quels (absents de l’archive) : {names}',
  restoreWarnConfig:
    'data/config.json sera remplacé : backend, clé API et mot de passe d’accès seront ceux de la sauvegarde.',
  restoreWarnPassword:
    'Le mot de passe d’accès de la sauvegarde est différent : toutes les sessions tomberont, il faudra se reconnecter avec CE mot de passe.',
  restoreWarnNoManifest:
    'Archive faite par une version d’Hanami antérieure au manifeste — reconnue à sa structure.',
  restoreWarnEmpty: 'Cette installation est vide : la restauration ne remplacera rien.',
  restoreArm: 'Restaurer…',
  restoreConfirm: 'Confirmer la restauration',
  restoreWarn:
    'La restauration écrase les fichiers que l’archive apporte. L’état actuel sera archivé juste avant, dans backups/.',
  restoreArmed: 'Confirmer : {added} et {replaced}. Cliquez une seconde fois pour écrire.',
  restoreBusy: 'Restauration…',
  restoreDone: 'Restauration faite — {files}.',
  restoreNet: 'L’état d’avant est archivé ici (jamais supprimé automatiquement) :',
  restoreNoRestart: 'Aucun redémarrage du serveur n’est nécessaire — rechargez simplement la page.',
  restorePasswordChanged: 'Le mot de passe d’accès a changé : reconnectez-vous après le rechargement.',
  restoreReload: 'Recharger Hanami',

  // ── Import SillyTavern ───────────────────────────────────────────────────
  importFromSt: 'Importer depuis SillyTavern',
  cardSection: 'Carte de personnage (PNG ou .json)',
  cardSectionHint:
    'Le personnage, son prompt et ses messages d’accueil sont extraits de la carte. Le PNG sert en plus de portrait ; un .json n’a pas d’image.',
  importing: 'Import…',
  choosePng: 'Choisir un PNG ou un .json',
  characterImported: 'Personnage « {name} » importé.',
  chatSection: 'Historique de chat (.jsonl)',
  importNeedCharacter: 'Importez ou créez d’abord un personnage cible.',
  targetCharacter: 'Personnage cible',
  chooseJsonl: 'Choisir des fichiers .jsonl',
  filesChosenOne: '{n} fichier choisi',
  filesChosenMany: '{n} fichiers choisis',
  importedOne: '{n} message importé',
  importedMany: '{n} messages importés',
  filesStayLocal: 'Vos fichiers ne quittent pas votre machine.',

  // ── Connexion ────────────────────────────────────────────────────────────
  loginHint: 'Cette instance est protégée par un mot de passe.',
  password: 'Mot de passe',
  loggingIn: 'Connexion…',
  // « Entrer » est le calque du bouton anglais « Enter » : en français, un bouton
  // de connexion dit « Se connecter » (cohérent avec « Connexion… » ci-dessus).
  login: 'Se connecter',

  // ── Mémoire ──────────────────────────────────────────────────────────────
  memoryHelp:
    'Ces fichiers sont injectés dans le contexte du personnage (si la mémoire est activée) et librement éditables. MEMORY.md sert d’index.',
  indexBadge: 'index',
  newMemoryFile: 'Nom du nouveau fichier mémoire',
  newMemoryFilePlaceholder: 'nouveau.md',
  memoryFileContent: 'Contenu de {name}',
  deleteFile: 'Supprimer',
  noMemoryFiles: 'Aucun fichier mémoire.',
  memoryTidy: 'Ranger la mémoire',
  memoryTidyArmed: 'Confirmer le rangement ?',
  memoryTidyHint:
    'Un seul appel au modèle fusionne et compresse les fichiers en gardant tous les faits. Une sauvegarde est prise avant, et restaurable ci-dessous.',
  memoryTidyRunning: 'Rangement en cours…',
  memoryTidyReport:
    'Rangé : {bf} fichiers / {bc} car. → {af} fichiers / {ac} car. (sauvegarde automatique faite)',
  memoryBackups: 'Sauvegardes mémoire',
  memoryBackupMeta: '{files} fichiers · {chars} car.',
  memoryBackupRestore: 'Restaurer',
  memoryBackupRestoreArmed: 'Confirmer ?',
  memoryBackupRestored: 'Sauvegarde {name} restaurée (l’état actuel a d’abord été sauvegardé).',
  memoryInjectFull: 'Injecté dans le prompt : toute la mémoire ({chars} car.)',
  memoryInjectSelective:
    'Injecté dans le prompt : les fichiers les plus pertinents (classement par la requête, dans un budget) — le reste reste lisible via memory_read ({chars} car. au total)',
  memoryInjectIndex:
    'Injecté dans le prompt : seul l’index — le modèle lit les fichiers via l’outil memory_read ({chars} car. au total)',
  memoryInjectCapped:
    'Injecté dans le prompt : mémoire coupée au-delà de la limite du mode simple ({chars} car.)',
  memoryInjectNone: 'Aucune mémoire injectée (mémoire désactivée ou vide)',

  // ── Inspecteur de prompt ─────────────────────────────────────────────────
  promptInspectorNote: 'Ceci est exactement ce que Hanami envoie au backend — rien d’autre.',
  systemPromptTab: 'Prompt système',
  payloadTab: 'Payload complet',
  sceneTab: 'Notes de scène',
  sceneHint:
    'Notes propres à cette conversation, ajoutées telles quelles au prompt système. Vide = rien n’est envoyé.',
  scenePlaceholder: 'Lieu, ambiance, contexte de la scène…',
  turnsTab: 'Tours',
  turnsHintOn:
    'Ce que le personnage a fait pendant ses tours à lui dans cette conversation, le plus récent en haut. Il relit lui-même les derniers à chaque message (bloc « Your own turns » du prompt système) — sans les résultats de ses outils : ce qu’il veut retrouver, il doit le déposer en mémoire.',
  turnsHintOff:
    'Ce que le personnage a fait pendant ses tours à lui dans cette conversation, le plus récent en haut. Il est du côté simple : ce journal n’est plus ajouté au prompt.',
  turnsEmpty: 'Aucun tour ne s’est encore joué dans cette conversation.',
  turnSilent: 'a laissé passer',
  turnSpoke: 'a écrit un message',
  turnMoved: 'abandonné : vous avez écrit',
  turnError: 'en erreur',
  turnCount: '{count} tours de suite',
  turnCountSince: '{count} tours de suite, depuis {since}',
  characterPromptHint:
    'Le prompt du personnage — écrivez-le ici, le prochain message envoyé s’en sert déjà (c’est le même champ que « Prompt système » dans Personnages). Seules {{char}} et {{user}} sont remplacées à l’envoi : l’onglet « Payload complet » montre le texte réellement transmis.',
  injectedHint:
    'Ajouté par Hanami à la suite du prompt, à chaque envoi : vous (persona), mémoire, résumé de compaction, notes de scène, heure. Chaque bloc s’édite là où il vit (panneau Mémoire, onglets Résumé et Scène, réglages).',

  // ── Erreurs serveur (contrat codes/phrases — shared/errorCodes.ts) ───────
  // Une clé par code, même nom que le code : la table SERVER_ERROR_I18N (fin
  // de fichier) est indexée sur les deux, tsc force la couverture complète.
  // Deux codes réutilisent une clé existante : authRequired et badPassword
  // (→ wrongPassword).
  configUnreadable: 'Le fichier de configuration est illisible',
  configUnreadableSave: 'Le fichier de configuration ne peut pas être sauvegardé',
  corsBlocked: 'Origine refusée par le navigateur (CORS)',
  badOrigin: 'Origine de la requête non autorisée',
  accessDenied: 'Accès refusé',
  characterNotFound: 'Personnage introuvable : {id}',
  chatNotFound: 'Conversation introuvable : {id}',
  bgNameExhausted: 'Trop de fonds portant ce nom — impossible de trouver un nom libre',
  invalidId: 'Identifiant invalide : {id}',
  chatCorrupt: 'Conversation corrompue : {id}',
  invalidFileName: 'Nom de fichier invalide',
  memoryIndexProtected: 'L’index de mémoire est protégé et ne peut pas être modifié à la main',
  memoryFileExists: 'Le fichier « {name} » existe déjà — ouvrez-le dans la liste pour le modifier',
  apiNotFound: 'Route inconnue du serveur : {path} (client et serveur de versions différentes ?)',
  badJson: 'Requête illisible (JSON invalide)',
  bodyTooLarge: 'Requête trop volumineuse',
  badRequest: 'Requête refusée par le serveur (HTTP {status})',
  internalError: 'Erreur interne du serveur (le détail est dans sa console)',
  invalidBackupName: 'Nom de sauvegarde invalide',
  backupNotFound: 'Sauvegarde introuvable : {name}',
  fieldNameRequired: 'Champ requis : {field}',
  charChatRequired: 'Un personnage et une conversation sont requis',
  chatPayloadRequired: 'Corps de requête requis (conversation)',
  editMessageRequired: 'Message à modifier requis',
  variantRequired: 'Variante requise',
  deleteMessageRequired: 'Message à supprimer requis',
  summaryRequired: 'Résumé requis',
  sceneNotesRequired: 'Notes de scène requises',
  pinRequired: 'Épinglage requis',
  characterIdRequired: 'Identifiant de personnage requis',
  uiBodyExpected: 'Corps JSON attendu (réglages d’interface)',
  uiTooLarge: 'Réglages trop volumineux ({maxKo} Ko maximum)',
  webBlocklistExpected: 'Corps attendu : { text } (liste des hôtes bloqués)',
  webBlocklistTooLarge: 'Liste trop volumineuse ({maxKo} Ko maximum)',
  autonomousTaken: '{name} vit déjà du côté autonome : un seul personnage à la fois.',
  autonomousNoCharacter: 'Aucun personnage n’est du côté autonome.',
  autonomousPaceInvalid: 'Rythme invalide : entre {min} et {max} secondes.',
  activityNotFound: 'Activité introuvable : {id}',
  activityBuiltin: 'Cette activité est fournie avec Hanami : elle ne se modifie pas.',
  activityModeInvalid: 'Cette activité ne se fait pas de cette façon (solo ou à deux).',
  activityNotAllowed: 'Cette activité n’est pas autorisée en solo.',
  activityBusy: 'Une activité est déjà en cours.',
  activityMissingTools: 'Cette activité a besoin d’outils éteints dans les Réglages.',
  activityNone: 'Aucune partie en cours.',
  activityNotYourTurn: 'Ce n’est pas votre tour.',
  activityInvalid: 'Activité incomplète : il faut un nom, au moins un mode et des règles.',
  activityMoveBlocked: 'Ce coup ne bouge rien.',
  cardBodyRequired: 'Corps de requête requis (PNG ou .json de card)',
  noReadableCard:
    'Aucune character card lisible (PNG sans chunk chara/ccv3, ou .json qui n’est pas une card)',
  imageBodyRequired: 'Corps de requête image requis',
  imageFormatUnsupported: 'Format non pris en charge (png, jpg, webp)',
  notAnImage: 'Ce fichier n’est pas une image PNG, JPEG ou WebP',
  backupPreviewToken: 'Jeton d’aperçu requis (stagedId)',
  nothingToRegenerate: 'Rien à régénérer',
  nothingToContinue: 'Rien à continuer',
  nothingToImpersonate: 'Rien à imiter',
  openAlreadyRunning: 'Une ouverture de conversation est déjà en cours',
  openNotEmpty: 'La conversation n’est pas vide',
  compactionAlreadyRunning: 'Une compaction est déjà en cours',
  toolBudgetExhausted: 'Budget d’outils épuisé — la réponse se poursuit sans nouvel outil',
  variantNotFound: 'Variante introuvable',
  variantStale: 'Variante périmée — la conversation a changé',
  messageNotFound: 'Message introuvable (index {index})',
  messageNoVariants: 'Aucune variante pour ce message (index {index})',
  noSummaryYet: 'Aucun résumé pour l’instant',
  responseTruncated: 'Réponse tronquée (limite de longueur atteinte)',
  responseLengthLimit: 'Limite de longueur de la réponse atteinte',
  emptyResponse: 'Réponse vide — le modèle n’a produit ni texte ni action',
  nothingToCompact: 'Pas assez de messages à compacter (minimum {min})',
  windowTooSmallForCompact: 'Fenêtre de contexte trop petite pour la compaction',
  compactNoSummary: 'La compaction n’a pas produit de résumé (fin : {finish})',
  imagesNotArray: 'Les images doivent être envoyées en liste',
  tooManyImages: 'Trop d’images (maximum {max})',
  imageNotDataUrl: 'Image invalide (data URL attendue)',
  imageTooLarge: 'Image trop volumineuse (maximum {maxMo} Mo)',
  llmHttpError: 'Erreur du backend LLM (HTTP {status}) : {detail}',
  llmReasoningLevelRejected:
    'Le backend refuse le niveau de raisonnement « {level} » ({detail}). Choisissez un autre niveau dans les Réglages, ou « Auto ».',
  llmNoBody: 'Le backend LLM n’a renvoyé aucun corps de réponse',
  llmNoSseChunk: 'Réponse du backend LLM illisible (aucun chunk SSE exploitable)',
  llmUnreachable: 'Backend LLM injoignable : {detail}',
  backendProbeFailed: 'Sonde du backend échouée ({url}) : {detail}',
  ttsDisabled: 'TTS désactivé (serveur TTS non configuré)',
  ttsTextRequired: 'Texte à prononcer requis',
  ttsNoUrl: 'Aucune URL de serveur TTS configurée',
  ttsHttpError: 'Erreur du serveur TTS (HTTP {status}) : {detail}',
  ttsUnreachable: 'Serveur TTS injoignable ({url}) : {detail}',
  ttsProbeUrlInvalid: 'URL du serveur TTS invalide',
  ttsProbeTimeout: 'Sonde du serveur TTS expirée',
  tidyNeedsTwoFiles: 'Le rangement a besoin des deux fichiers (index et mémoire)',
  tidyAlreadyRunning: 'Un rangement de mémoire est déjà en cours',
  tidyNoJson: 'Index de mémoire introuvable',
  tidyBadJson: 'Index de mémoire illisible',
  tidyNoIndex: 'Aucun fichier mémoire à indexer',
  tidyNoFiles: 'Aucun fichier mémoire trouvé',
  tidyFileNoName: 'Fichier mémoire {n} sans nom dans l’index',
  tidyIndexInFiles: 'L’index apparaît dans la liste des fichiers mémoire',
  tidyDuplicateFile: 'Fichier mémoire en double : {name}',
  tidyEmptyFile: 'Fichier mémoire vide : {name}',
  tidyTooBig: 'Mémoire trop volumineuse pour la fenêtre de contexte ({k} k tokens, fenêtre {window} k)',
  tidyNoAnswer: 'Le modèle n’a pas renvoyé de réponse exploitable',
  compressAlreadyRunning: 'Une compression de mémoire est déjà en cours',
  compressNoAnswer: 'Le modèle n’a pas renvoyé de réponse exploitable pour la compression',
  restoreZipExpected: 'Archive .zip attendue dans le corps de la requête',
  restoreEntryRefused: 'Nom d’entrée refusé : {name}',
  restoreEntryControl: 'Nom d’entrée refusé (caractère de contrôle) : {name}',
  restoreEntryBackslash: 'Nom d’entrée refusé (antislash) : {name}',
  restoreEntryAbsolute: 'Nom d’entrée refusé (chemin absolu) : {name}',
  restoreEntryTraversal: 'Nom d’entrée refusé (traversée de dossier) : {name}',
  restoreEntryForbidden: 'Nom d’entrée refusé (caractère interdit) : {name}',
  restoreEntryReserved: 'Nom d’entrée refusé (nom réservé) : {name}',
  restoreEntryTrailing: 'Nom d’entrée refusé (point ou espace final) : {name}',
  restoreEntryOutside: 'Entrée refusée (sortie du dossier cible) : {name}',
  restoreManifestCorrupt: 'Manifeste illisible — archive Hanami abîmée',
  restoreNotHanami: 'Ce zip n’est pas une sauvegarde Hanami',
  restoreVersionUnreadable: 'Version de sauvegarde illisible',
  restoreVersionTooNew:
    'Sauvegarde en version {version} — cette installation d’Hanami ne lit que la version {max}. Mettez Hanami à jour.',
  restoreUnrecognizable:
    'Ce zip n’est pas une sauvegarde Hanami (ni manifeste, ni dossier data/ reconnaissable)',
  restoreNoData: 'Archive sans données restaurables (ni data/, ni portraits/)',
  restoreInterrupted: 'Restauration interrompue ({detail}). L’état d’avant est intact dans : {file}',
  restoreStagedIdInvalid: 'Jeton d’archive invalide',
  restorePreviewExpired: 'Aperçu expiré — redéposez l’archive et vérifiez-la à nouveau',
  zipTooShort: 'Fichier trop court pour être un .zip',
  zipNotZip: 'Ce fichier n’est pas un .zip (fin d’archive introuvable)',
  zipZip64: 'Archive zip64 — non gérée par Hanami',
  zipZip64Entry: 'Archive zip64 — non gérée par Hanami ({name})',
  zipTruncatedIndex: 'Archive tronquée (index hors du fichier)',
  zipTruncatedCd: 'Archive tronquée (index incomplet)',
  zipTruncatedEntry: 'Archive tronquée ({name})',
  zipTooManyEntries: 'Archive refusée : {count} entrées (maximum {max})',
  zipCorruptIndex: 'Archive corrompue (entrée d’index invalide)',
  zipCorruptHeader: 'Archive corrompue (en-tête de {name})',
  zipCorruptSizes: 'Archive corrompue (tailles incohérentes : {name})',
  zipCorruptSize: 'Archive corrompue (taille inattendue : {name})',
  zipCorruptCrc: 'Archive corrompue (CRC invalide : {name})',
  zipEncrypted: 'Entrée chiffrée — non gérée ({name})',
  zipEntryTooLarge: 'Entrée trop volumineuse : {name} ({size} octets)',
  zipContentTooLarge: 'Archive refusée : contenu décompressé trop volumineux',
  zipEntryUnreadable: 'Entrée illisible : {name} ({detail})',
  zipMethodUnsupported: 'Compression non gérée (méthode {method}) : {name}',
}

export type Key = keyof typeof FR

const EN: Record<Key, string> = {
  // ── Common ───────────────────────────────────────────────────────────────
  loading: 'Loading…',
  save: 'Save',
  saving: 'Saving…',
  saved: 'Saved.',
  cancel: 'Cancel',
  close: 'Close',
  create: 'Create',
  edit: 'Edit',
  copy: 'Copy',
  copied: 'Copied!',
  confirmDelete: 'Confirm deletion',
  confirmQuestion: 'Confirm?',
  unsavedConfirm: 'Unsaved changes — close anyway?',
  selectMenuOptions: 'Available choices',
  selectMenuEmpty: 'No choices',

  // ── Language ─────────────────────────────────────────────────────────────
  language: 'Language',
  langFr: 'Français',
  langEn: 'English',

  // ── Themes ───────────────────────────────────────────────────────────────
  theme: 'Theme',
  themeSakura: 'Sakura',
  themeMinuit: 'Midnight',
  themeMatcha: 'Matcha',
  themeBraise: 'Ember',
  themeEncre: 'Ink',
  themeCustom: 'Custom',
  themeAppDefault: 'App theme',
  customThemeBg: 'Background',
  customThemeAccent: 'Accent',
  themeCode: 'Theme code (shareable — paste one here)',
  sectionScene: 'Scene',
  avatarVisible: 'Show avatar',
  avatarVisibleSub:
    'Hidden: the whole scene disappears (3D avatar, 2D portrait, background, environment) and the chat takes the full space — the 3D engine is paused, nothing renders blind.',
  env3d: '3D environment',
  env3dSub:
    'Shows the character’s environment around the avatar. Off: 2D background or gradient, as before.',
  vrmaOn: 'Gesture animations',
  vrmaOnSub:
    'Uses the .vrma files from the vrma/ folder: looping idle and gestures tied to emotions. Off: breathing only.',
  sceneLive: 'Living scene',
  sceneLiveSub:
    'The character inhabits the room: turns to face you, walks around, sits on whatever it finds. Off: it stays put, as before.',
  sceneLiveNoMobile:
    'Large screens only: on a narrow screen the scene is just a strip, and the avatar stays in front of the environment.',
  sceneLiveNoVrma: 'Needs gesture animations: without the .vrma files it has no steps to play.',
  scene3dHint:
    'Click the floor to send it there, a seat to sit it down, the character to get its attention.',

  // ── App shell ────────────────────────────────────────────────────────────
  collapseChat: 'Collapse the chat to see the avatar',
  expandChat: 'Expand the chat',
  backendDown: 'LLM backend unreachable — check the URL in the settings.',
  openSettings: 'Settings',
  welcomeTitle: 'Welcome to Hanami',
  noCharacters: 'No characters yet. Create one, or import a SillyTavern card.',
  createCharacter: 'Create a character',
  exportCharacter: 'Export as a card (PNG or .json)',
  characterTts: 'Voice',
  characterTtsSub:
    'This character reads their replies out loud. Off by default: each character decides, and speech only happens for those switched on.',
  characterTtsOffGlobally:
    'Text-to-speech is off in Settings: turn it on there to hear this character.',
  characterVoice: 'Their voice',
  characterVoicePlaceholder: 'exact id (e.g. clone:Sakurav1)',
  characterVoiceHint:
    'Leave empty for the default voice from Settings. “Test” asks the configured speech server for its voices.',
  characterTtsModel: 'Their voice model',
  characterTtsModelPlaceholder: 'exact id on the speech server',
  characterTtsModelHint:
    'Leave empty for the default model from Settings. This is the model that produces the voice, not the server — the server stays an app setting.',
  characterAnimations: 'Body language',
  animOverte: 'Overte',
  animRocketbox: 'Rocketbox',
  characterAnimationsHint:
    'Two complete libraries, never mixed. Rocketbox brings a wider range of gestures and a listening idle: the character shifts posture while you type. Walking and sitting down come from Overte either way — the living 3D scene only exists there.',
  importTitle: 'Import',
  settingsUnavailable: 'Settings unavailable (server unreachable).',
  responseInterrupted: 'The server cut the response short.',
  vrmLoadError: 'The 3D model could not be loaded.',
  environmentLoadError: 'The 3D environment could not be loaded.',
  environmentLoading: 'Loading the environment…',
  envPlacementGround: 'This environment puts its floor {m} m away from the character’s feet.',
  envPlacementBlind: 'This environment boxes the camera in where the character stands.',
  envPlacementOutside: 'This environment puts the character outside its walkable room.',
  envPlacementFix: 'Add “"spawn": {spawn}” to {file}, next to the .glb.',
  resetLayout: 'Reset the layout (avatar and panels)',
  resizeChatPanel: 'Chat width — drag, double-click to reset',
  resizeVnBox: 'Dialogue box size — drag, double-click to reset',
  sheetHandleHint: 'Tap: collapse · Drag: height · Double-tap: reset',
  vnHideBox: 'Hide the dialogue (scene only)',
  vnShowBox: 'Show the dialogue again',

  // ── Client-side errors (server errors are shown verbatim) ────────────────
  authRequired: 'Authentication required',
  serverError: 'Server error ({status})',
  serverUnreachable: 'Hanami server unreachable',
  wrongPassword: 'Wrong password',
  streamUnavailable: 'Response stream unavailable',

  // ── Top bar ──────────────────────────────────────────────────────────────
  menus: 'Menus',
  chats: 'Conversations',
  characters: 'Characters',
  memory: 'Memory',
  importMenu: 'Import (SillyTavern)',
  promptInspectorTitle: 'Prompt inspector',
  settings: 'Settings',
  vnMode: 'Visual novel mode',

  // ── Composer and message feed ────────────────────────────────────────────
  writeMessage: 'Write a message…',
  writeMessageShort: 'Message…',
  cmdMenuLabel: 'Commands',
  cmdCompactHint: 'Compact the conversation (an instruction may follow the command)',
  cmdCleanHint: 'Open a fresh conversation',
  cmdSearchHint: 'Force a web search on this topic',
  vnYou: 'You',
  send: 'Send',
  stop: 'Stop generating',
  dictate: 'Dictate',
  dictateListening: 'Listening…',
  impersonate: 'Write for me',
  replyInProgress: 'Reply in progress',
  toolCall: '{name}: {args}',
  webSearchStatus: 'Searching the web: {query}',
  toolResultsHint: 'Click to see the results',
  toolRunningHint: 'Action in progress…',
  toolTraceList: 'Listing files',
  toolTraceWebOpen: 'Reading the page: {target}',
  toolTraceRead: 'Reading {target}',
  toolTraceWrite: 'Writing {target}',
  toolTraceEdit: 'Editing {target}',
  toolTraceDelete: 'Deleting {target}',
  toolTraceMemSave: 'Memory: creating {target}',
  toolTraceMemUpdate: 'Memory: updating {target}',
  toolTraceMemAppend: 'Memory: appending to {target}',
  toolTraceMemRead: 'Memory: reading {target}',
  toolTraceMemDelete: 'Memory: deleting {target}',
  regenerate: 'Regenerate',
  continueReply: 'Continue',
  copyMessage: 'Copy message',
  deleteMessage: 'Delete message',
  deleteMessageArmed: 'Click again to delete',
  editMessage: 'Edit message',
  replyToMessage: 'Reply to this message',
  replyingTo: 'Replying to {name}',
  quotedLine: '{name}: {text}',
  rememberThis: 'Remember this message (memory)',
  remembered: 'Pinned to memory (moments.md).',
  pinMessage: 'Pin this message',
  unpin: 'Remove the pin',
  variantCount: '{n}/{m}',
  variantPrev: 'Previous variant',
  variantNext: 'Next variant',
  variantTitle: 'Variant {n} of {m} — only the one shown is kept once you send the next message',

  // ── Images (vision models) ───────────────────────────────────────────────
  attachImage: 'Attach an image',
  removeImage: 'Remove this image',
  imageAlt: 'Attached image',
  viewImage: 'View the image full-size',
  closeImage: 'Close the image',

  // ── In-conversation search (Ctrl+F, or the magnifier in the bar) ─────────
  searchInChat: 'Search the conversation',
  searchPlaceholder: 'Search…',
  searchCount: '{n}/{m}',
  searchPrev: 'Previous match',
  searchNext: 'Next match',
  searchClose: 'Close search',

  // ── Conversations ────────────────────────────────────────────────────────
  newChat: 'New conversation',
  noChats: 'No conversations yet.',
  filterChats: 'Filter by title…',
  noChatsMatch: 'No conversation matches that title.',
  defaultChatTitle: 'Conversation from {date}',
  renameChat: 'Rename conversation',
  renameChatHint: 'Enter to save, Esc to cancel.',
  deleteChat: 'Delete',
  exportChat: 'Export conversation (.md)',
  sceneNotesOpen: 'Scene notes for this conversation',
  sceneNotesOpenSet: 'Scene notes (this conversation has some)',
  exportChatHeader: '{character} · {messages} · started on {date}',
  forkChat: 'Duplicate',
  forkSuffix: 'branch',
  messagesOne: '{n} message',
  messagesMany: '{n} messages',
  exportImagesOne: '{n} attached image',
  exportImagesMany: '{n} attached images',
  statsLine: '💗 {days} · {messages} · {activeDays}',
  statsDaysOne: '{n} day together',
  statsDaysMany: '{n} days together',
  statsActiveDaysOne: '{n} day of conversation',
  statsActiveDaysMany: '{n} days of conversation',

  // ── Characters ───────────────────────────────────────────────────────────
  newCharacter: 'New character',
  editCharacter: 'Edit character',
  charactersEmpty: 'No characters yet. Create one, or import a SillyTavern card from the Import menu.',
  nameRequired: 'A name is required.',
  name: 'Name',
  vrmModel: '3D model (VRM)',
  noModel: 'No model',
  portrait: 'Portrait',
  portraitHint: 'Image from the imported card — stands in as the avatar until a 3D model is chosen.',
  photo: 'Photo',
  photoHint:
    'The character’s thumbnail in the list — and its avatar in the scene when it has no 3D model and no card portrait. Otherwise: the card portrait, then its initial.',
  photoCapture: 'Capture the 3D model',
  photoCaptureHint: 'Frame the avatar on screen, then capture: the photo is what you see.',
  photoUpload: 'Upload an image',
  photoRemove: 'Remove',
  photoNoModel: 'No 3D model to capture.',
  photoUnreadable: 'Unreadable image.',
  photoTooLarge: 'Image too large (8 MB maximum).',
  background: 'Background',
  defaultGradient: 'Default gradient',
  environment: '3D environment',
  noEnvironment: 'No environment',
  environmentHint:
    'Replaces the 2D background — the avatar stands inside the room. .glb files from the environments/ folder.',
  envCompressed:
    'Compressed environment (Draco, meshopt or KTX2) — unsupported: re-export the .glb without compression.',
  vrmNoData: 'File has no VRM data: {file}',
  addBackground: 'Add a background image',
  backgroundFormat: 'Unsupported format (png, jpg, webp).',
  backgroundTooLarge: 'Image too large (15 MB maximum).',
  greeting: 'Greeting',
  greetingPlaceholder: '[happy] Hi there! …',
  greetingHint: 'Shown as the first bubble of a new chat — never sent to the backend.',
  greetingMode: 'First message',
  greetingModeWritten: 'Written',
  greetingModeGenerated: 'Generated by the model',
  greetingModeAsk: 'Ask',
  greetingModeSub:
    'Written: one greeting is picked at random. Generated: the model opens the conversation. Ask: the choice is offered for every new conversation.',
  greetingVariants: 'Variants',
  addGreetingVariant: '+ Add a variant',
  removeVariant: 'Remove this variant',
  askGreetingTitle: 'How should this conversation open?',
  askGreetingWritten: 'Written',
  askGreetingGenerated: 'Generated',
  systemPrompt: 'System prompt',
  systemPromptCreateHint:
    'Who the character is. Write it now: with the “generated” or “ask” greeting, the model opens the conversation the moment the character is created. Left empty, a default prompt is written.',
  deleteCharacterWarn: 'Deleting this character also deletes all of its chats and its memory.',
  deleteCharacterArmed: 'Last chance: this deletes the character, its chats and its memory. There is no undo.',
  deleteCharacter: 'Delete character',
  // Per-character generation overrides: an empty field falls back to the app's
  // global setting (the placeholder says which one). Backend and API key are
  // NOT overridable here: that is the house engine, not a character property.
  llmSection: 'Model (this character)',
  llmSectionHint:
    'Overrides for this character only — an empty field uses the app’s global setting (shown as a placeholder). Backend and API key stay global: that is the engine, not a property of the character.',
  llmUseGlobal: 'Global model (settings)',
  llmModeGlobal: 'Global',
  llmGlobal: 'Global: {value}',

  // ── Context compression (workstream B) ───────────────────────────────────
  // Per-character opt-in: the context goes COMPRESSED to the LLM (fewer
  // tokens, recall and fidelity intact). The original is NEVER modified.
  emotionsAfterToggle: 'Emotions read afterwards',
  emotionsAfterSub:
    'Hanami asks the character for no emotion tags and no gestures. Once the reply is written, it asks the loaded model separately “which emotion is in this message?” — the character never sees that question. The expression comes at the end of the reply; if the server does not answer, a small word list decides.',
  emotionsAfterPromptHint:
    'Their prompt still asks for emotion tags: remove that instruction (for example the “Expressions” section) if you no longer want it.',
  compressToggle: 'Context compression',
  compressToggleSub:
    'Cuts the tokens sent to this character’s LLM: system prompt and persona are densified, memory is compressed (button below). The original is never modified — turning this off restores the context as-is.',
  compressBtn: 'Compress memory',
  compressBtnHint:
    'One model call densifies each fact file; a verifier rejects any lost fact (safe fallback). The result is cached and used on the next message.',
  compressBusy: 'Compressing…',
  compressResult: 'Memory: ≈ {before} → {after} tokens{gain} · {llm} by LLM, {rejected} safe fallback',

  // ── Settings ─────────────────────────────────────────────────────────────
  tabAppearance: 'Appearance',
  tabModel: 'Model',
  tabFeatures: 'Features',
  tabCredits: 'Credits',
  sectionConversation: 'Conversation',
  sectionPersona: 'You',
  personaName: 'Your name',
  personaNamePlaceholder: 'what the character calls you',
  personaDescription: 'Who you are (in two lines)',
  personaDescriptionPlaceholder: 'What the character knows about you: work, tastes, the way you are…',
  personaHint:
    'Injected into the prompt (visible in the Inspector): the default persona applies to every character, and a character can pin another one on its card. The active persona’s name also replaces {{user}} in imported cards.',
  personasEmpty: 'No persona: no block is injected, and {{user}} stays “User”.',
  personasAdd: 'Add a persona',
  personaDefault: 'Default',
  personaDelete: 'Delete this persona',
  charPersona: 'Persona (this character)',
  charPersonaDefault: 'Settings default',
  charPersonaHint: 'Who you are in front of this character. Empty = the settings default persona.',
  sectionBackend: 'LLM backend',
  backendUrl: 'Backend URL (OpenAI-compatible)',
  apiKey: 'API key',
  model: 'Model',
  modelPlaceholder: '(some backends ignore this)',
  probe: 'Test',
  probing: '…',
  testOkOne: 'Connected — {n} model detected.',
  testOkMany: 'Connected — {n} models detected.',
  chooseDetectedModel: 'Detected models — click one to fill the Model field',
  visionMode: 'Images (vision)',
  visionModeAuto: 'Auto',
  visionModeOn: 'On',
  visionModeOff: 'Off',
  visionModeSub:
    'Auto: detected from the backend (Ollama, or llama.cpp started with the model’s --mmproj). On: force it. Off: never. The paperclip in the composer only shows up when the model can read an image.',
  sectionGeneration: 'Generation',
  modelMode: 'Model mode',
  modelModeFull: 'Full',
  modelModeSimple: 'Simple',
  modelModeSub:
    'Simple: no tools are exposed to the model — Hanami handles memory server-side (facts are extracted during compaction) and guesses the emotion from the text. Pick this for small models, which often fail at tool calling.',
  temperature: 'Temperature',
  maxTokens: 'Max tokens (reply)',
  thinkingLevel: 'Reasoning (level)',
  thinkingLevelSub:
    'Sets the reasoning (“thinking”) of models that think, like Qwen3. Sent as reasoning_effort. Auto: no parameter is sent, the model decides — “None” turns reasoning off. Accepted levels depend on the backend and the model: with llama.cpp, the Qwen3.8 template refuses “Max” (“High” is its top level); a refused level is reported on the first message.',
  thinkingLevelAuto: 'Auto',
  thinkingLevelLow: 'Low',
  thinkingLevelMedium: 'Medium',
  thinkingLevelHigh: 'High',
  thinkingLevelMax: 'Max',
  thinkingLevelNone: 'None',
  maxHistory: 'Max history messages sent',
  historyLimit: 'Message limit',
  historyLimitSub:
    'On: the sent history is cut at “Max history messages sent” (0 = no history at all). Off: the whole history is sent, uncapped.',
  showThoughts: 'Show the model’s thoughts',
  showThoughtsSub: 'Shows the reasoning (“thinking”) in a collapsible block above the reply.',
  thoughts: 'Thoughts',
  notifySound: 'Notification sound',
  notifySoundSub: 'A soft chime at the end of each reply.',
  contextSize: 'Model context size (tokens)',
  compactThreshold: 'Compaction threshold (tokens)',
  compactThresholdSub:
    'Used as the auto-compaction limit when the basis is “Compaction threshold”. 0 = no threshold: the limit becomes the context size. Past it, a local model is just slower, not smarter.',
  compactBasis: 'Auto-compaction limit basis',
  compactBasisThreshold: 'Compaction threshold',
  compactBasisContext: 'Context size',
  compactBasisSub:
    'The gauge and auto-compaction follow the chosen value, not both at once. “Compaction threshold” = the value above (keep it at or below the context size); “Context size” = the model’s context (compaction happens later).',
  autoCompact: 'Automatic compaction',
  timeAwareness: 'Sense of time',
  timeAwarenessSub:
    'The character knows the date, the time, and how long since your last message (visible in the Inspector).',
  autoCompactSub:
    'Triggered by the TOKEN COUNT in the context (the gauge), not by the message count: when the gauge reaches 100%, important facts are saved to memory, then the conversation is summarized. The summary stays visible and editable. How fast the gauge fills is set in the compaction threshold; “Max history messages sent” only trims the sent history, it triggers nothing.',
  contextBadge: '{percent}%',
  contextBadgeTitle: 'Context used: ~{tokens} / {limit} tokens',
  contextUsage: 'Next request: ~{tokens} tokens / {limit} ({percent}%)',
  compacting: 'Compacting the conversation…',
  viewSummary: 'Summary',
  summaryHint:
    'This summary replaces the compacted messages in the context sent to the model. Edit it freely — clearing it undoes the compaction (the full history is sent again).',
  compactNow: 'Compact now',
  compactInstruction: 'Optional instruction (e.g. “keep every detail of the trip”)',
  compactInstructionPlaceholder: 'Instruction…',
  compactDone: 'Conversation compacted ({n} messages summarized).',
  // Persistent marker at the cut point (derived from summaryUpto) — distinct
  // from compactDone, the ephemeral "done" line at the bottom of the feed.
  compactDivider: 'Conversation summarized · {n} earlier messages condensed',
  // Auto-compaction failure — never silent again: the first failure announces
  // the retry, the stop (after MAX) points to the manual button.
  autoCompactRetry: 'Auto-compaction: error — will retry on the next reply.',
  autoCompactStopped:
    'Auto-compaction: {n} failures in a row, no more attempts this session (the Inspector’s Compact button still works).',
  sectionTts: 'Text-to-speech (TTS)',
  ttsEnabled: 'Read replies out loud',
  ttsEnabledSub:
    'Master switch for speech, and the synthesis server for everyone. Each character then has its own switch (Characters → Edit), off by default.',
  ttsUrl: 'TTS server URL (OpenAI-compatible)',
  ttsModel: 'TTS model',
  ttsVoice: 'Voice',
  ttsHint:
    'Server exposing POST /audio/speech in the OpenAI format — the URL usually ends with /v1 (e.g. http://127.0.0.1:8880/v1). Model/voice fields depend on the server.',
  ttsProbeOk: 'Server reachable.',
  ttsProbeFail: 'Server unreachable.',
  ttsProbeNoVoices: 'no voice list exposed',
  ttsProbeVoices: 'Voices offered by the server — click one to fill the Voice field',
  ttsError: 'Text-to-speech: {message}',
  replayTts: 'Listen again',
  stopTts: 'Stop the voice',
  sectionSpontaneous: 'Spontaneous messages',
  spontaneousEnabled: 'The character can write on their own',
  spontaneousEnabledSub:
    'While you are away: a little message after a few hours, then more and more spaced out, then a final note of understanding — and silence until you return. Never outside the time window.',
  spontaneousStart: 'Not before (hour)',
  spontaneousEnd: 'Not after (hour)',
  sectionAutonomous: 'Autonomous turns',
  sectionMemoryTools: 'Memory & tools',
  memoryToggle: 'Memory',
  memoryToggleSub: 'Injects the memory block into the context and exposes the memory tools.',
  memoryInjection: 'Memory injection',
  memoryInjectionAuto: 'Auto',
  memoryInjectionSelective: 'Relevance',
  memoryInjectionSub:
    "Auto: all or nothing (≤ 8000 chars = all, beyond = index only). Relevance: ranks files against the current question and injects only the most useful ones, the rest staying readable on demand.",
  fileTools: 'File tools',
  fileToolsSub:
    'Each character can read and write in THEIR OWN folder: a subfolder named after them, inside the sandbox folder below. They see neither the other characters’ folders nor what sits at its root.',
  allowDelete: 'Allow file deletion',
  allowDeleteSub: 'Danger: the character will be able to delete files in their folder.',
  sandboxDir: 'Tools sandbox folder',
  sectionWebSearch: 'Web search',
  webSearchHelp: 'Pick the character’s search engine below. DuckDuckGo needs no setup; SearXNG and Tavily are more reliable.',
  webSearchToggle: 'Web search',
  webSearchToggleSub: 'The character can search the Web when it helps — and /search forces a search.',
  webSearchEngineLabel: 'Search engine',
  webSearchEngineDdg: 'DuckDuckGo',
  webSearchEngineSearxng: 'SearXNG',
  webSearchEngineTavily: 'Tavily',
  webSearchEngineDdgHint: 'No setup needed by default — but may be temporarily rate-limited under heavy use.',
  webSearchEngineSearxngHint: 'Recommended: the most private and reliable — needs a small setup (see the guide below).',
  webSearchEngineTavilyHint: 'Reliable and easy: a free API key is enough.',
  webSearchUrlLabel: 'SearXNG instance',
  webSearchUrlPlaceholder: 'http://127.0.0.1:8888',
  webSearchUrlHint: 'Address of your local SearXNG instance.',
  webOpenToggle: 'Web page reading',
  webOpenToggleSub:
    'The character can open a Web page and read its text — to follow a search result, or an address you give them. Only public pages open: addresses on your local network are refused.',
  // ── Autonomous side (character sheet) ──
  sideTitle: 'Side',
  sideSimple: 'Simple',
  sideAutonomous: 'Autonomous',
  sideSimpleHint:
    'Simple side: you talk, {name} answers. Autonomous side: {name} has turns of their own — in their latest conversation, even while you talk to another character — to act with their tools, write to you, or let the turn pass. Only one character at a time lives on that side.',
  sideSendAutonomous: 'Send to the autonomous side',
  sideBackToSimple: 'Bring back to simple',
  sideConfirmSend:
    'Send {name} to the autonomous side?\n\nTheir turns start: every {pace}, {name} may act on their own in their latest conversation, even while you talk to another character. As soon as you write, control comes back to you.\n\nKept: their card, 3D body, conversations, memory and notes folder.',
  sideConfirmReplace: '{other} already lives on the autonomous side: that character will go back to the simple side, and their turns will stop.',
  sideConfirmBack: 'Bring {name} back to the simple side?\n\nTheir turns stop; nothing else changes (card, 3D body, conversations, memory, notes folder).',
  sideTurnsRunning: 'Their turns: running',
  sideTurnsSub: 'Paused: still on the autonomous side, but no more turns. Running: their turns stop by themselves after three messages left unanswered, until you come back.',
  sidePace: 'Pace of their turns',
  sidePaceHint: 'The time between the end of one turn and the start of the next.',
  sideCreateHint: 'The side can be chosen once the character is created.',
  charactersSectionAutonomous: 'Autonomous',
  charactersSectionSimple: 'Simple',
  charactersAutonomousEmpty: 'No character yet — open a character’s sheet to send it to this side.',
  charactersAutonomousPaused: 'paused',
  autonomyPillOn: 'autonomous',
  autonomyPillPaused: 'autonomous · paused',
  autonomyPillTitle: 'What {name} did during their turns',
  autonomousMovedHint:
    'Autonomous turns now belong to one character: open Characters, then that character’s sheet, and choose “Send to the autonomous side”. Their turns and their pace are set there.',
  autonomousMovedCurrent: 'Autonomous character: {name} ({state}).',
  autonomousStateOn: 'turns running',
  autonomousStatePaused: 'turns paused',
  paceSeconds: '{n} s',
  paceMinutes: '{n} min',
  paceHours: '{n} h',
  // ── Activities ──
  activities: 'Activities',
  activitiesSolo: 'Solo',
  activitiesSoloHint: 'The autonomous character starts these on their own during their turns — only those you allow here.',
  activitiesDuo: 'Together',
  activitiesDuoHint: 'You start these with the character on screen.',
  activitiesNoCharacter: 'Pick a character first.',
  activityAllowSolo: 'Allowed solo',
  activityStartWith: 'Start with {name}',
  activityCurrent: 'In progress with {name}: {activity}',
  activityCurrentSolo: '{name} is doing, solo: {activity}',
  activityStop: 'Finish',
  activityMissing: 'Needs {needs} (Settings > Features).',
  activityNeedWebSearch: 'web search',
  activityNeedWebOpen: 'web page reading',
  activityNeedFiles: 'file tools',
  activityNeedMemory: 'memory',
  activityOwn: 'yours',
  activityCreate: 'Create an activity',
  activityEditTitle: 'Edit the activity',
  activityRemove: 'Remove',
  activityRemoveConfirm: 'Remove “{name}” from the list? Its file is set aside, not erased.',
  activityName: 'Name',
  activityDescription: 'Description (one line)',
  activityModes: 'Who starts it',
  activityModeSolo: 'The autonomous character, solo (if you allow it)',
  activityModeDuo: 'You, together',
  activityNeeds: 'Tools needed',
  activityRules: 'Rules',
  activityRulesHint: 'What the character reads while the activity lasts: in plain words, as you would explain it to someone. The file is kept in {file}.',
  activityWebReadingName: 'Reading the web',
  activityWebReadingDesc: 'Pick a subject, read about it on the web, keep what was learned.',
  activityJournalName: 'Keeping a journal',
  activityJournalDesc: 'A few lines for oneself: the day, thoughts, mood.',
  activityFusionName: 'Fusion',
  activityFusionDesc: 'Slide the tiles, merge equal ones, aim for the biggest. Solo or together (one move each).',
  fusionScore: 'Score {n}',
  fusionBest: 'Biggest tile {n}',
  fusionMoves: '{n} moves',
  fusionYourTurn: 'Your move',
  fusionTheirTurn: '{name} is thinking…',
  fusionSolo: '{name} plays solo',
  fusionOver: 'Game over — score {n}',
  fusionLastAuto: 'move played at random: the model did not play',
  fusionHide: 'Hide',
  fusionShow: 'Fusion',
  fusionKeysHint: 'Arrow keys, or the buttons.',
  fusionUp: 'Up',
  fusionDown: 'Down',
  fusionLeft: 'Left',
  fusionRight: 'Right',
  fusionClose: 'Close the game',
  webDoorTitle: 'The door to the Internet',
  webDoorHelp:
    'These two functions open a door to the Internet for the character, both ways. What goes out: its searches and the addresses it opens, including during its autonomous turns, when nobody is at the screen. What comes in: the text of results and pages, which it reads and which can influence it. Search goes through an engine (DuckDuckGo with no setup, SearXNG recommended, or Tavily); reading a page needs none. You stay in control: block below the sites it must never reach, and check the log of everything it asked for.',
  webBlocklistLabel: 'Blocked hosts',
  webBlocklistHint:
    'One host per line, “#” for a comment. A name also blocks all its subdomains (example.com blocks www.example.com, but www.example.com does not block example.com: write the name without “www.” to block the whole site); an IP address blocks that address, even when reached through a name, and a range (198.51.100.0/24) every address in it. A full address pasted in keeps only its host. The file {file} in the data folder can also be edited by hand.',
  webBlocklistPlaceholder: '# Example:\nexample.com\n203.0.113.7\n198.51.100.0/24',
  webBlocklistSave: 'Save the list',
  webBlocklistSaved: 'List saved.',
  webBlocklistStatus: '{n} entr(y/ies) in force (names, addresses, ranges)',
  webBlocklistInvalid: 'Lines not understood, ignored: {lines}',
  webBlocklistUnreadable: 'The list file is unreadable or too large: as long as it is, ALL Internet access is blocked.',
  webBlocklistDirty: 'Unsaved changes',
  webLogButton: 'Access log',
  webLogTitle: 'Internet access log',
  webLogIntro:
    'Every search and every page a character asked for, served or refused, redirects included — most recent first. The log keeps at least the last {keep} accesses, and keeps longer those that actually reached the network.',
  webLogProblemsOnly: 'Only refusals and failures',
  webLogRefresh: 'Refresh',
  webLogClear: 'Clear the log',
  webLogClearConfirm: 'Clear the whole access log? This cannot be undone.',
  webLogEmpty: 'No access recorded.',
  webLogShown: '{shown} of {total}',
  webLogColWhen: 'When',
  webLogColWho: 'Who',
  webLogColWhat: 'What',
  webLogColResult: 'Result',
  webLogKindSearch: 'Search',
  webLogKindOpen: 'Page',
  webLogOutcomeOk: 'served',
  webLogOutcomeEmpty: 'no result',
  webLogOutcomeBlocked: 'blocked',
  webLogOutcomeRefused: 'refused',
  webLogOutcomeFailed: 'failed',
  tavilyApiKeyLabel: 'Tavily API key',
  tavilyApiKeyHint: 'Free key from tavily.com — the free tier is plenty for personal use.',
  searxngGuideButton: 'How do I install SearXNG?',
  searxngGuideTitle: 'Install SearXNG',
  searxngGuideIntro:
    'SearXNG is the cleanest option: your searches never go through a third-party service, stay private, and are never rate-limited. It needs a small setup, but nothing complicated — even if you’ve never done this before.',
  searxngGuideStep1: '1. Install Docker Desktop (free): docker.com/products/docker-desktop — open it once, it needs to be running in the background.',
  searxngGuideStep2:
    '2. Create a folder (e.g. “searxng” in your Documents), and inside it a text file named settings.yml with this content — just replace the secret text with any random string of your own:',
  searxngGuideStep3: '3. Open a terminal INSIDE that folder, then run this command (it starts SearXNG and keeps it running in the background):',
  searxngGuideStep4: '4. Wait a few seconds, then paste http://127.0.0.1:8888 into the URL field above — you’re done.',
  searxngGuideNote:
    'The JSON format (already enabled in the file above) is required: without it, SearXNG responds but Hanami can’t read the results (403 error).',
  sectionAccess: 'Access',
  accessPassword: 'Access password',
  accessPasswordHint: 'Useful if Hanami is exposed on your network. Empty = open access on your machine.',
  secretConfiguredPlaceholder: '(configured — leave empty to keep)',
  secretNotConfiguredPlaceholder: '(not set)',
  secretWillClearPlaceholder: '(will be removed on save)',
  removeSecret: 'Remove',
  removePasswordConfirm: 'Remove the access password? This instance will no longer be protected.',
  sectionData: 'Data',
  backupDownload: 'Download a backup',
  backupDownloading: 'Preparing…',
  backupHint:
    'A zip of data/ and the portraits — 3D models, backgrounds, environments and animations not included.',

  // ── Credits ──────────────────────────────────────────────────────────────
  creditsIntro:
    'Hanami stands on other people’s work. It is all gathered here — including what no licence obliges us to name.',
  creditsEnvironments: '3D environments',
  creditsEnvironmentsNote:
    'The attribution below is read from each shipped file, never retyped: a new environment credits itself. CC BY 4.0 requires it and wants it reachable from inside the application — here it is. Scale and placement live beside the model, not inside it.',
  creditsEnvironmentsEmpty: 'No environment installed.',
  creditsNoAttribution: 'Attribution missing from the file — track it down before redistributing.',
  creditsAnimations: 'Animations',
  creditsAvatar: 'Example avatar',
  creditsAvatarNote:
    'The only 3D model shipped with the app, the one Hana wears on first launch. Its licence requires being named, and it explicitly allows redistribution — which almost no free VRM model does. Your own models, dropped into vrm/, are nobody’s business but yours.',
  creditsFont: 'Typeface',
  creditsCode: 'Code',
  creditsCodeNote: 'None of the following requires being named. All of it is named anyway.',
  creditsBy: 'by',
  creditsAppLicense: 'Hanami itself is licensed under',
  creditsDocs:
    'The legal detail — file-by-file mapping, full licence notices — lives in NOTICE.md, vrma/NOTICE.md and environments/CREDITS.md. This screen gives the credit; those files document it.',

  // ── Restoring a backup ───────────────────────────────────────────────────
  restoreTitle: 'Restore a backup',
  restoreChoose: 'Choose a .zip archive',
  restoreReading: 'Reading the archive…',
  restoreHint:
    'A preview is shown before anything is written. Nothing is deleted: characters missing from the archive are kept.',
  restoreFrom: 'Backup from {date}',
  restoreFromUnknown: 'Backup with no date',
  restoreFilesOne: '{n} file',
  restoreFilesMany: '{n} files',
  restoreCharsOne: '{n} character',
  restoreCharsMany: '{n} characters',
  restoreChatsOne: '{n} conversation',
  restoreChatsMany: '{n} conversations',
  restoreMemoryOne: '{n} memory file',
  restoreMemoryMany: '{n} memory files',
  restorePortraitsOne: '{n} portrait',
  restorePortraitsMany: '{n} portraits',
  restoreConfigItem: 'the settings',
  restoreUiItem: 'the interface preferences',
  restoreAddedOne: '{n} file added',
  restoreAddedMany: '{n} files added',
  restoreReplacedOne: '{n} file replaced',
  restoreReplacedMany: '{n} files replaced',
  restoreIdenticalOne: '{n} file already identical',
  restoreIdenticalMany: '{n} files already identical',
  restoreStatusAdded: 'added',
  restoreStatusReplaced: 'replaced',
  restoreStatusIdentical: 'unchanged',
  restoreKept: 'Kept as they are (missing from the archive): {names}',
  restoreWarnConfig:
    'data/config.json will be replaced: backend, API key and access password will be the ones from the backup.',
  restoreWarnPassword:
    'The backup carries a different access password: every session will drop, and you will have to sign in with THAT password.',
  restoreWarnNoManifest: 'Archive made by an older build of Hanami, before the manifest — recognised by its structure.',
  restoreWarnEmpty: 'This installation is empty: the restore will not replace anything.',
  restoreArm: 'Restore…',
  restoreConfirm: 'Confirm the restore',
  restoreWarn:
    'Restoring overwrites the files the archive carries. The current state is archived right before, into backups/.',
  restoreArmed: 'Confirm: {added} and {replaced}. Click again to write.',
  restoreBusy: 'Restoring…',
  restoreDone: 'Restore done — {files}.',
  restoreNet: 'The previous state is archived here (never removed automatically):',
  restoreNoRestart: 'No server restart needed — just reload the page.',
  restorePasswordChanged: 'The access password changed: sign in again after reloading.',
  restoreReload: 'Reload Hanami',

  // ── SillyTavern import ───────────────────────────────────────────────────
  importFromSt: 'Import from SillyTavern',
  cardSection: 'Character card (PNG or .json)',
  cardSectionHint:
    'The character, its prompt and its greetings are read from the card. A PNG doubles as the portrait; a .json carries no image.',
  importing: 'Importing…',
  choosePng: 'Choose a PNG or .json',
  characterImported: 'Character “{name}” imported.',
  chatSection: 'Chat history (.jsonl)',
  importNeedCharacter: 'Import or create a target character first.',
  targetCharacter: 'Target character',
  chooseJsonl: 'Choose .jsonl files',
  filesChosenOne: '{n} file selected',
  filesChosenMany: '{n} files selected',
  importedOne: '{n} message imported',
  importedMany: '{n} messages imported',
  filesStayLocal: 'Your files never leave your machine.',

  // ── Login ────────────────────────────────────────────────────────────────
  loginHint: 'This instance is password-protected.',
  password: 'Password',
  loggingIn: 'Signing in…',
  login: 'Sign in',

  // ── Memory ───────────────────────────────────────────────────────────────
  memoryHelp:
    'These files are injected into the character’s context (when memory is enabled) and are freely editable. MEMORY.md acts as the index.',
  indexBadge: 'index',
  newMemoryFile: 'Name of the new memory file',
  newMemoryFilePlaceholder: 'new-file.md',
  memoryFileContent: 'Contents of {name}',
  deleteFile: 'Delete',
  noMemoryFiles: 'No memory files.',
  memoryTidy: 'Tidy memory',
  memoryTidyArmed: 'Confirm tidying?',
  memoryTidyHint:
    'One model call merges and compresses the files, keeping every fact. A backup is taken first and can be restored below.',
  memoryTidyRunning: 'Tidying…',
  memoryTidyReport: 'Tidied: {bf} files / {bc} chars → {af} files / {ac} chars (automatic backup taken)',
  memoryBackups: 'Memory backups',
  memoryBackupMeta: '{files} files · {chars} chars',
  memoryBackupRestore: 'Restore',
  memoryBackupRestoreArmed: 'Confirm?',
  memoryBackupRestored: 'Backup {name} restored (the current state was backed up first).',
  memoryInjectFull: 'Injected into the prompt: full memory ({chars} chars)',
  memoryInjectSelective:
    'Injected into the prompt: the most relevant files (ranked by the query, within a budget) — the rest stays readable via memory_read ({chars} chars total)',
  memoryInjectIndex:
    'Injected into the prompt: index only — the model reads files via the memory_read tool ({chars} chars total)',
  memoryInjectCapped: 'Injected into the prompt: memory capped by the simple-mode limit ({chars} chars)',
  memoryInjectNone: 'No memory injected (memory disabled or empty)',

  // ── Prompt inspector ─────────────────────────────────────────────────────
  promptInspectorNote: 'This is exactly what Hanami sends to the backend — nothing else.',
  systemPromptTab: 'System prompt',
  payloadTab: 'Full payload',
  sceneTab: 'Scene notes',
  sceneHint:
    'Notes for this conversation only, added as-is to the system prompt. Empty = nothing is sent.',
  scenePlaceholder: 'Place, mood, context of the scene…',
  turnsTab: 'Turns',
  turnsHintOn:
    'What the character did during their own turns in this conversation, most recent first. They re-read the latest ones with every message (the “Your own turns” block of the system prompt) — without their tools’ results: what they want to find again must be saved to memory.',
  turnsHintOff:
    'What the character did during their own turns in this conversation, most recent first. They are on the simple side: this log is no longer added to the prompt.',
  turnsEmpty: 'No turn has been played in this conversation yet.',
  turnSilent: 'let the turn pass',
  turnSpoke: 'wrote a message',
  turnMoved: 'dropped: you wrote',
  turnError: 'failed',
  turnCount: '{count} turns in a row',
  turnCountSince: '{count} turns in a row, since {since}',
  characterPromptHint:
    'The character’s prompt — write it here, the very next message already uses it (same field as “System prompt” in Characters). Only {{char}} and {{user}} are replaced on send: the “Full payload” tab shows the text actually transmitted.',
  injectedHint:
    'Appended by Hanami after the prompt on every request: you (persona), memory, compaction summary, scene notes, time. Each block is edited where it lives (Memory panel, Summary and Scene tabs, settings).',

  // ── Server errors (codes/phrases contract — shared/errorCodes.ts) ────────
  configUnreadable: 'The configuration file is unreadable',
  configUnreadableSave: 'The configuration file cannot be saved',
  corsBlocked: 'Origin refused by the browser (CORS)',
  badOrigin: 'Request origin not allowed',
  accessDenied: 'Access denied',
  characterNotFound: 'Character not found: {id}',
  chatNotFound: 'Conversation not found: {id}',
  bgNameExhausted: 'Too many backgrounds with this name — no free name left',
  invalidId: 'Invalid identifier: {id}',
  chatCorrupt: 'Corrupt conversation: {id}',
  invalidFileName: 'Invalid file name',
  memoryIndexProtected: 'The memory index is protected and cannot be modified manually',
  memoryFileExists: 'The file “{name}” already exists — open it from the list to edit it',
  apiNotFound: 'Unknown server route: {path} (client and server versions differ?)',
  badJson: 'Unreadable request (invalid JSON)',
  bodyTooLarge: 'Request too large',
  badRequest: 'Request refused by the server (HTTP {status})',
  internalError: 'Internal server error (details are in its console)',
  invalidBackupName: 'Invalid backup name',
  backupNotFound: 'Backup not found: {name}',
  fieldNameRequired: 'Required field: {field}',
  charChatRequired: 'A character and a conversation are required',
  chatPayloadRequired: 'Request body required (conversation)',
  editMessageRequired: 'Message to edit required',
  variantRequired: 'Variant required',
  deleteMessageRequired: 'Message to delete required',
  summaryRequired: 'Summary required',
  sceneNotesRequired: 'Scene notes required',
  pinRequired: 'Pinning required',
  characterIdRequired: 'Character identifier required',
  uiBodyExpected: 'JSON body expected (interface settings)',
  uiTooLarge: 'Settings too large (max {maxKo} KB)',
  webBlocklistExpected: 'Body expected: { text } (blocked hosts list)',
  webBlocklistTooLarge: 'List too large (max {maxKo} KB)',
  autonomousTaken: '{name} already lives on the autonomous side: one character at a time.',
  autonomousNoCharacter: 'No character is on the autonomous side.',
  autonomousPaceInvalid: 'Invalid pace: between {min} and {max} seconds.',
  activityNotFound: 'Activity not found: {id}',
  activityBuiltin: 'This activity comes with Hanami: it cannot be changed.',
  activityModeInvalid: 'This activity is not played that way (solo or together).',
  activityNotAllowed: 'This activity is not allowed solo.',
  activityBusy: 'An activity is already in progress.',
  activityMissingTools: 'This activity needs tools that are off in Settings.',
  activityNone: 'No game in progress.',
  activityNotYourTurn: 'It is not your move.',
  activityInvalid: 'Incomplete activity: it needs a name, at least one mode, and rules.',
  activityMoveBlocked: 'That move changes nothing.',
  cardBodyRequired: 'Request body required (card PNG or .json)',
  noReadableCard: 'No readable character card (PNG without chara/ccv3 chunk, or .json that is not a card)',
  imageBodyRequired: 'Image request body required',
  imageFormatUnsupported: 'Unsupported format (png, jpg, webp)',
  notAnImage: 'This file is not a PNG, JPEG or WebP image',
  backupPreviewToken: 'Preview token required (stagedId)',
  nothingToRegenerate: 'Nothing to regenerate',
  nothingToContinue: 'Nothing to continue',
  nothingToImpersonate: 'Nothing to impersonate',
  openAlreadyRunning: 'An opening is already running',
  openNotEmpty: 'The conversation is not empty',
  compactionAlreadyRunning: 'A compaction is already running',
  toolBudgetExhausted: 'Tool budget exhausted — the reply continues without new tools',
  variantNotFound: 'Variant not found',
  variantStale: 'Variant stale — the conversation has changed',
  messageNotFound: 'Message not found (index {index})',
  messageNoVariants: 'No variants for this message (index {index})',
  noSummaryYet: 'No summary yet',
  responseTruncated: 'Response truncated (length limit reached)',
  responseLengthLimit: 'Response length limit reached',
  emptyResponse: 'Empty response — the model produced neither text nor action',
  nothingToCompact: 'Not enough messages to compact (minimum {min})',
  windowTooSmallForCompact: 'Context window too small for compaction',
  compactNoSummary: 'Compaction produced no summary (finish: {finish})',
  imagesNotArray: 'Images must be sent as a list',
  tooManyImages: 'Too many images (maximum {max})',
  imageNotDataUrl: 'Invalid image (data URL expected)',
  imageTooLarge: 'Image too large (maximum {maxMo} MB)',
  llmHttpError: 'LLM backend error (HTTP {status}): {detail}',
  llmReasoningLevelRejected:
    'The backend refuses the reasoning level “{level}” ({detail}). Pick another level in Settings, or “Auto”.',
  llmNoBody: 'The LLM backend returned no response body',
  llmNoSseChunk: 'Unreadable LLM backend response (no usable SSE chunk)',
  llmUnreachable: 'LLM backend unreachable: {detail}',
  backendProbeFailed: 'Backend probe failed ({url}): {detail}',
  ttsDisabled: 'TTS disabled (no TTS server configured)',
  ttsTextRequired: 'Text to speak required',
  ttsNoUrl: 'No TTS server URL configured',
  ttsHttpError: 'TTS server error (HTTP {status}): {detail}',
  ttsUnreachable: 'TTS server unreachable ({url}): {detail}',
  ttsProbeUrlInvalid: 'Invalid TTS server URL',
  ttsProbeTimeout: 'TTS server probe timed out',
  tidyNeedsTwoFiles: 'Tidying needs both files (index and memory)',
  tidyAlreadyRunning: 'A memory tidy is already running',
  tidyNoJson: 'Memory index not found',
  tidyBadJson: 'Unreadable memory index',
  tidyNoIndex: 'No memory files to index',
  tidyNoFiles: 'No memory files found',
  tidyFileNoName: 'Memory file {n} has no name in the index',
  tidyIndexInFiles: 'The index appears in the memory file list',
  tidyDuplicateFile: 'Duplicate memory file: {name}',
  tidyEmptyFile: 'Empty memory file: {name}',
  tidyTooBig: 'Memory too large for the context window ({k}k tokens, window {window}k)',
  tidyNoAnswer: 'The model returned no usable answer',
  compressAlreadyRunning: 'A memory compression is already running',
  compressNoAnswer: 'The model returned no usable answer for compression',
  restoreZipExpected: 'A .zip archive is expected in the request body',
  restoreEntryRefused: 'Refused entry name: {name}',
  restoreEntryControl: 'Refused entry name (control character): {name}',
  restoreEntryBackslash: 'Refused entry name (backslash): {name}',
  restoreEntryAbsolute: 'Refused entry name (absolute path): {name}',
  restoreEntryTraversal: 'Refused entry name (directory traversal): {name}',
  restoreEntryForbidden: 'Refused entry name (forbidden character): {name}',
  restoreEntryReserved: 'Refused entry name (reserved name): {name}',
  restoreEntryTrailing: 'Refused entry name (trailing dot or space): {name}',
  restoreEntryOutside: 'Refused entry (outside the target folder): {name}',
  restoreManifestCorrupt: 'Unreadable manifest — damaged Hanami archive',
  restoreNotHanami: 'This zip is not a Hanami backup',
  restoreVersionUnreadable: 'Unreadable backup version',
  restoreVersionTooNew:
    'Backup is version {version} — this Hanami installation reads version {max} only. Update Hanami.',
  restoreUnrecognizable: 'This zip is not a Hanami backup (no manifest, no recognizable data/ folder)',
  restoreNoData: 'Archive has no restorable data (no data/, no portraits/)',
  restoreInterrupted: 'Restore interrupted ({detail}). The previous state is intact in: {file}',
  restoreStagedIdInvalid: 'Invalid archive token',
  restorePreviewExpired: 'Preview expired — re-upload the archive and check it again',
  zipTooShort: 'File too short to be a .zip',
  zipNotZip: 'This file is not a .zip (end of archive not found)',
  zipZip64: 'zip64 archive — not supported by Hanami',
  zipZip64Entry: 'zip64 archive — not supported by Hanami ({name})',
  zipTruncatedIndex: 'Truncated archive (index outside the file)',
  zipTruncatedCd: 'Truncated archive (incomplete index)',
  zipTruncatedEntry: 'Truncated archive ({name})',
  zipTooManyEntries: 'Archive refused: {count} entries (maximum {max})',
  zipCorruptIndex: 'Corrupt archive (invalid index entry)',
  zipCorruptHeader: 'Corrupt archive (header of {name})',
  zipCorruptSizes: 'Corrupt archive (inconsistent sizes: {name})',
  zipCorruptSize: 'Corrupt archive (unexpected size: {name})',
  zipCorruptCrc: 'Corrupt archive (invalid CRC: {name})',
  zipEncrypted: 'Encrypted entry — not supported ({name})',
  zipEntryTooLarge: 'Entry too large: {name} ({size} bytes)',
  zipContentTooLarge: 'Archive refused: decompressed content too large',
  zipEntryUnreadable: 'Unreadable entry: {name} ({detail})',
  zipMethodUnsupported: 'Unsupported compression (method {method}): {name}',
}

const DICT: Record<Lang, Record<Key, string>> = { fr: FR, en: EN }

export type Vars = Record<string, string | number>

/** Remplace les jetons `{nom}` par les variables fournies. */
function interpolate(text: string, vars?: Vars): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : token,
  )
}

/**
 * Langue initiale : préférence enregistrée (cache synchrone de prefs.ts, donc
 * aucun flash au chargement), sinon langue du navigateur. La valeur du serveur
 * arrive au boot et s'applique via setLang si elle diffère.
 */
export function detectLang(): Lang {
  const saved = getPref('lang')
  if (saved === 'fr' || saved === 'en') return saved
  const nav = typeof navigator === 'undefined' ? '' : navigator.language
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

// Langue courante au niveau module : permet aux modules non-React (api.ts) de
// traduire sans passer par le contexte.
let currentLang: Lang = detectLang()

export function getLang(): Lang {
  return currentLang
}

/** Traduction hors React (couche API). Dans un composant, préférer `useI18n().t`. */
export function translate(key: Key, vars?: Vars): string {
  return interpolate(DICT[currentLang][key], vars)
}

/**
 * Chaque code du contrat codes/phrases a SA phrase dans les deux langues.
 * `Record<ErrorCode, Key>` : un code ajouté dans shared/errorCodes.ts sans
 * entrée ici (et sans clé FR/EN) casse le typecheck — aucune phrase ne peut
 * disparaître. Deux codes réutilisent des clés existantes.
 */
export const SERVER_ERROR_I18N: Record<ErrorCode, Key> = {
  authRequired: 'authRequired',
  badPassword: 'wrongPassword',
  configUnreadable: 'configUnreadable',
  configUnreadableSave: 'configUnreadableSave',
  corsBlocked: 'corsBlocked',
  badOrigin: 'badOrigin',
  accessDenied: 'accessDenied',
  characterNotFound: 'characterNotFound',
  chatNotFound: 'chatNotFound',
  bgNameExhausted: 'bgNameExhausted',
  invalidId: 'invalidId',
  chatCorrupt: 'chatCorrupt',
  invalidFileName: 'invalidFileName',
  memoryIndexProtected: 'memoryIndexProtected',
  memoryFileExists: 'memoryFileExists',
  apiNotFound: 'apiNotFound',
  badJson: 'badJson',
  bodyTooLarge: 'bodyTooLarge',
  badRequest: 'badRequest',
  internalError: 'internalError',
  invalidBackupName: 'invalidBackupName',
  backupNotFound: 'backupNotFound',
  fieldNameRequired: 'fieldNameRequired',
  charChatRequired: 'charChatRequired',
  chatPayloadRequired: 'chatPayloadRequired',
  editMessageRequired: 'editMessageRequired',
  variantRequired: 'variantRequired',
  deleteMessageRequired: 'deleteMessageRequired',
  summaryRequired: 'summaryRequired',
  sceneNotesRequired: 'sceneNotesRequired',
  pinRequired: 'pinRequired',
  characterIdRequired: 'characterIdRequired',
  uiBodyExpected: 'uiBodyExpected',
  uiTooLarge: 'uiTooLarge',
  webBlocklistExpected: 'webBlocklistExpected',
  webBlocklistTooLarge: 'webBlocklistTooLarge',
  autonomousTaken: 'autonomousTaken',
  autonomousNoCharacter: 'autonomousNoCharacter',
  autonomousPaceInvalid: 'autonomousPaceInvalid',
  activityNotFound: 'activityNotFound',
  activityBuiltin: 'activityBuiltin',
  activityModeInvalid: 'activityModeInvalid',
  activityNotAllowed: 'activityNotAllowed',
  activityBusy: 'activityBusy',
  activityMissingTools: 'activityMissingTools',
  activityNone: 'activityNone',
  activityNotYourTurn: 'activityNotYourTurn',
  activityInvalid: 'activityInvalid',
  activityMoveBlocked: 'activityMoveBlocked',
  cardBodyRequired: 'cardBodyRequired',
  noReadableCard: 'noReadableCard',
  imageBodyRequired: 'imageBodyRequired',
  imageFormatUnsupported: 'imageFormatUnsupported',
  notAnImage: 'notAnImage',
  backupPreviewToken: 'backupPreviewToken',
  nothingToRegenerate: 'nothingToRegenerate',
  nothingToContinue: 'nothingToContinue',
  nothingToImpersonate: 'nothingToImpersonate',
  openAlreadyRunning: 'openAlreadyRunning',
  openNotEmpty: 'openNotEmpty',
  compactionAlreadyRunning: 'compactionAlreadyRunning',
  toolBudgetExhausted: 'toolBudgetExhausted',
  variantNotFound: 'variantNotFound',
  variantStale: 'variantStale',
  messageNotFound: 'messageNotFound',
  messageNoVariants: 'messageNoVariants',
  noSummaryYet: 'noSummaryYet',
  responseTruncated: 'responseTruncated',
  responseLengthLimit: 'responseLengthLimit',
  emptyResponse: 'emptyResponse',
  nothingToCompact: 'nothingToCompact',
  windowTooSmallForCompact: 'windowTooSmallForCompact',
  compactNoSummary: 'compactNoSummary',
  imagesNotArray: 'imagesNotArray',
  tooManyImages: 'tooManyImages',
  imageNotDataUrl: 'imageNotDataUrl',
  imageTooLarge: 'imageTooLarge',
  llmHttpError: 'llmHttpError',
  llmReasoningLevelRejected: 'llmReasoningLevelRejected',
  llmNoBody: 'llmNoBody',
  llmNoSseChunk: 'llmNoSseChunk',
  llmUnreachable: 'llmUnreachable',
  backendProbeFailed: 'backendProbeFailed',
  ttsDisabled: 'ttsDisabled',
  ttsTextRequired: 'ttsTextRequired',
  ttsNoUrl: 'ttsNoUrl',
  ttsHttpError: 'ttsHttpError',
  ttsUnreachable: 'ttsUnreachable',
  ttsProbeUrlInvalid: 'ttsProbeUrlInvalid',
  ttsProbeTimeout: 'ttsProbeTimeout',
  tidyNeedsTwoFiles: 'tidyNeedsTwoFiles',
  tidyAlreadyRunning: 'tidyAlreadyRunning',
  tidyNoJson: 'tidyNoJson',
  tidyBadJson: 'tidyBadJson',
  tidyNoIndex: 'tidyNoIndex',
  tidyNoFiles: 'tidyNoFiles',
  tidyFileNoName: 'tidyFileNoName',
  tidyIndexInFiles: 'tidyIndexInFiles',
  tidyDuplicateFile: 'tidyDuplicateFile',
  tidyEmptyFile: 'tidyEmptyFile',
  tidyTooBig: 'tidyTooBig',
  tidyNoAnswer: 'tidyNoAnswer',
  compressAlreadyRunning: 'compressAlreadyRunning',
  compressNoAnswer: 'compressNoAnswer',
  restoreZipExpected: 'restoreZipExpected',
  restoreEntryRefused: 'restoreEntryRefused',
  restoreEntryControl: 'restoreEntryControl',
  restoreEntryBackslash: 'restoreEntryBackslash',
  restoreEntryAbsolute: 'restoreEntryAbsolute',
  restoreEntryTraversal: 'restoreEntryTraversal',
  restoreEntryForbidden: 'restoreEntryForbidden',
  restoreEntryReserved: 'restoreEntryReserved',
  restoreEntryTrailing: 'restoreEntryTrailing',
  restoreEntryOutside: 'restoreEntryOutside',
  restoreManifestCorrupt: 'restoreManifestCorrupt',
  restoreNotHanami: 'restoreNotHanami',
  restoreVersionUnreadable: 'restoreVersionUnreadable',
  restoreVersionTooNew: 'restoreVersionTooNew',
  restoreUnrecognizable: 'restoreUnrecognizable',
  restoreNoData: 'restoreNoData',
  restoreInterrupted: 'restoreInterrupted',
  restoreStagedIdInvalid: 'restoreStagedIdInvalid',
  restorePreviewExpired: 'restorePreviewExpired',
  zipTooShort: 'zipTooShort',
  zipNotZip: 'zipNotZip',
  zipZip64: 'zipZip64',
  zipZip64Entry: 'zipZip64Entry',
  zipTruncatedIndex: 'zipTruncatedIndex',
  zipTruncatedCd: 'zipTruncatedCd',
  zipTruncatedEntry: 'zipTruncatedEntry',
  zipTooManyEntries: 'zipTooManyEntries',
  zipCorruptIndex: 'zipCorruptIndex',
  zipCorruptHeader: 'zipCorruptHeader',
  zipCorruptSizes: 'zipCorruptSizes',
  zipCorruptSize: 'zipCorruptSize',
  zipCorruptCrc: 'zipCorruptCrc',
  zipEncrypted: 'zipEncrypted',
  zipEntryTooLarge: 'zipEntryTooLarge',
  zipContentTooLarge: 'zipContentTooLarge',
  zipEntryUnreadable: 'zipEntryUnreadable',
  zipMethodUnsupported: 'zipMethodUnsupported',
}

/**
 * Traduit un code d'erreur du serveur (corps REST ou événement SSE « error »)
 * dans la langue courante. Code inconnu (client plus ancien que le serveur) :
 * renvoyé tel quel — aucune erreur ne disparaît. Code vide : chaîne vide,
 * l'appelant retombe alors sur son message brut (erreur non codée).
 */
export function serverErrorText(code: string | undefined, params?: ErrorParams): string {
  if (!code) return ''
  const key = SERVER_ERROR_I18N[code as ErrorCode]
  return key ? translate(key, params) : code
}

/** Locale Intl associée à une langue (formats de date/heure). */
export function localeOf(lang: Lang): string {
  return lang === 'fr' ? 'fr-FR' : 'en-US'
}

// ── Titre affiché d'une conversation ───────────────────────────────────────
// Deux états, et deux seulement :
//  1. titre AUTOMATIQUE (titleCustom absent) → re-rendu dans la langue courante ;
//  2. titre VOULU par l'utilisateur (titleCustom) → affiché tel quel, jamais traduit.
// Les titres stockés le sont dans la langue de leur création (« Conversation du
// 29/07/2026 ») : c'est la DATE DE CRÉATION, reformatée dans la locale courante,
// qui fait foi pour l'état 1.

/** Ce que l'affichage du titre a besoin de connaître d'une conversation. */
export type ChatTitleSource = Pick<ChatMeta, 'id' | 'title' | 'createdAt' | 'titleCustom'>

// Motif d'un titre par défaut (les deux langues) : sert de REPLI pour les
// conversations d'avant titleCustom, qui n'ont aucun drapeau. La date doit être
// SEULE (chiffres et séparateurs) — un titre composé comme « Conversation du
// 29/07/2026 (branche) » ne matche pas, et passe donc intact.
const DEFAULT_TITLE_RE = /^Conversation (?:du|from) ([\d/.-]+)$/

/** Repli sans date de création exploitable : la date capturée dans le titre est reprise telle quelle. */
function localizeChatTitle(title: string, t: (key: 'defaultChatTitle', vars: Vars) => string): string {
  const m = DEFAULT_TITLE_RE.exec(title)
  return m ? t('defaultChatTitle', { date: m[1] }) : title
}

/** Date de création : `createdAt`, sinon le préfixe AAAA-MM-JJ de l'identifiant. */
function chatCreatedAt(chat: ChatTitleSource): Date | null {
  const created = new Date(chat.createdAt)
  if (!Number.isNaN(created.getTime())) return created
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(chat.id)
  if (!m) return null
  const fromId = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(fromId.getTime()) ? null : fromId
}

/**
 * Titre à afficher pour une conversation (null = aucune → chaîne vide).
 * UNE seule source de vérité, partagée par la barre du haut, la bande VN et la
 * liste des conversations.
 */
export function chatDisplayTitle(
  chat: ChatTitleSource | null,
  lang: Lang,
  t: (key: Key, vars?: Vars) => string,
): string {
  if (!chat) return ''
  // Titre voulu par l'utilisateur : intouchable.
  if (chat.titleCustom) return chat.title
  // Sans drapeau : titre automatique SEULEMENT s'il suit le motif par défaut —
  // un chat importé ou une vieille branche de fork garde son nom intact.
  if (!DEFAULT_TITLE_RE.test(chat.title)) return chat.title
  const created = chatCreatedAt(chat)
  if (!created) return localizeChatTitle(chat.title, t)
  return t('defaultChatTitle', { date: created.toLocaleDateString(localeOf(lang)) })
}

/** Accord du pluriel : le français ne pluralise qu’au-delà de 1, l’anglais dès 0. */
export function isPlural(lang: Lang, n: number): boolean {
  return lang === 'fr' ? n > 1 : n !== 1
}

export interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: Key, vars?: Vars) => string
}

const I18nContext = createContext<I18nValue>({
  lang: currentLang,
  setLang: () => {
    /* hors provider : la langue n’est pas modifiable */
  },
  t: translate,
})

export function I18nProvider({ children }: { children: ReactNode }): ReactElement {
  const [lang, setLangState] = useState<Lang>(() => currentLang)

  const setLang = useCallback((next: Lang) => {
    currentLang = next
    setPref({ lang: next }) // cache local + PUT débouncé (le serveur fait foi)
    setLangState(next)
  }, [])

  useEffect(() => {
    currentLang = lang
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo<I18nValue>(
    () => ({ lang, setLang, t: (key, vars) => interpolate(DICT[lang][key], vars) }),
    [lang, setLang],
  )

  return createElement(I18nContext.Provider, { value }, children)
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}
