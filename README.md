# tryhard.app

> [!CAUTION]
> # ⚠️ FAITES-EN CE QUE VOUS VOULEZ, CE N'EST PAS MON PROBLÈME ⚠️
>
> **Le code est à vous.** Utilisez-le, modifiez-le, cassez-le, republiez-le, vendez-le : pas besoin de me demander. Seule condition : laisser le fichier [LICENSE](LICENSE) dedans.
>
> **Les problèmes aussi sont à vous.** Ça plante ? Ça supprime vos vidéos ? Riot refuse votre clé ? Débrouillez-vous. Pas de support, pas de garantie, pas de mises à jour promises.

Application Windows pour progresser en jungle sur League of Legends : récupération et analyse des parties, carnet d'erreurs, cartes, lecteur vidéo synchronisé, planning et CV joueur. Toutes les données restent sur ton PC.

## Installation

1. Télécharge le fichier `.zip` de la [dernière version](https://github.com/loupiotmia/tryhard-lol/releases/latest) (rubrique **Assets**).
2. Décompresse-le où tu veux, puis lance `tryhard.exe`.
3. Suis l'assistant : Riot ID, serveur, clé API, champions, axes de travail, planning, vidéos. Les exemples sont modifiables, et tout se change ensuite dans l'application.

Windows peut afficher « éditeur inconnu » : l'application n'est pas signée. Clique sur **Informations complémentaires**, puis **Exécuter quand même**, seulement si le fichier vient de cette page.

Pour mettre à jour, remplace le dossier par celui de la nouvelle version : tes données sont ailleurs et restent en place.

### Depuis le code source

1. Télécharge le projet (bouton vert **Code**, puis **Download ZIP**) et décompresse-le.
2. Installe [Node.js](https://nodejs.org) (version LTS, 22 ou plus récente).
3. Double-clique sur `1 - Premier lancement.bat`. L'installation prend quelques minutes, puis l'application s'ouvre.

Les fois suivantes, utilise `2 - Lancer tryhard.bat`. Pour fabriquer toi-même la version Windows : `npm run release`.

## Obtenir ta clé API Riot

Chacun utilise sa propre clé, gratuite.

1. Va sur <https://developer.riotgames.com> et connecte-toi avec ton compte Riot.
2. Choisis une clé :
   - **Pour essayer tout de suite :** copie la « Development API Key » affichée sur la page d'accueil. Elle expire au bout de 24 h, il faut alors en régénérer une.
   - **Pour l'utiliser au quotidien :** clique sur « Register Product », choisis « Personal API Key » et décris précisément l'usage, en anglais. Par exemple : « Personal desktop app to review my own League of Legends games ».
3. Colle la clé dans l'assistant, ou plus tard dans Réglages → Clé API Riot, en choisissant le bon type.

La clé est chiffrée sur ton PC. Ne la donne à personne et ne la mets pas dans un fichier du projet.

L'application tourne entièrement sur ton PC, avec ta clé et pour tes propres stats. Si tu veux l'héberger pour d'autres joueurs, Riot demande une clé de production ([règles de Riot](https://developer.riotgames.com/docs/portal)).

## Vidéos (facultatif)

Enregistre tes parties avec OBS, puis choisis le dossier dans Réglages → Dossiers. L'application relie chaque vidéo à sa partie. Elle crée ensuite une copie compressée en 720p pour la review. L'original est gardé par défaut. Tu peux demander sa suppression après compression dans l'assistant ou dans Réglages → Dossiers et affichage : elle est définitive.

## Tes données

Elles sont dans `%APPDATA%\tryhard-public` : base, clé chiffrée, sauvegardes, vidéos compressées et clips. Pour repartir de zéro, ferme l'application et supprime ce dossier.

## Limites

- L'analyse est conçue pour le rôle jungle.
- L'interface est en français, pour Windows.
- Riot ne fournit que les derniers mois de parties, et aucun historique de LP : la courbe se construit à partir du premier lancement.

## Licence

[MIT](LICENSE) : fais-en ce que tu veux. L'application est fournie telle quelle, sans garantie ni support. La version Windows contient aussi des composants tiers, dont FFmpeg (GPL v3) : leurs licences sont dans son dossier `licences`.

---

tryhard.app n'est pas approuvée par Riot Games et ne reflète pas les opinions de Riot Games ni de quiconque participant officiellement à la production ou à la gestion des propriétés de Riot Games. Riot Games et toutes les propriétés associées sont des marques commerciales ou des marques déposées de Riot Games, Inc.
