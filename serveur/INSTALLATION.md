# Installer les demandes en direct

À faire une seule fois, environ 30 minutes. Les intitulés de Cloudflare peuvent légèrement changer.

**Ne jamais mettre le code du robot ni le secret dans un fichier du projet :** le dépôt sera public.

## 1. Telegram
1. Écrire `/newbot` à `@BotFather`, choisir un nom, garder le code reçu (`TELEGRAM_TOKEN`).
2. Créer le groupe et y ajouter les membres et le robot, **personne d'autre** : le « refus unanime » compte tous les membres.

## 2. Cloudflare (compte gratuit)
1. Créer une base **D1**, ouvrir sa console et y exécuter le contenu de `tables.sql`.
2. Créer un **Worker**, remplacer son code par celui de `worker.js`, déployer.
3. Dans les réglages du Worker, ajouter la liaison (binding) D1 nommée `DB` vers la base.
4. Ajouter ces variables, les deux premières de type « Secret » :
   - `TELEGRAM_TOKEN` : le code du robot
   - `SECRET` : le résultat de `python -c "import secrets; print(secrets.token_hex(16))"`
   - `ORIGINES` : `https://COMPTE.github.io,http://localhost:8000`
   - `CHAT_ID` : à remplir à l'étape 3

5. Dans les réglages, ajouter un **Cron Trigger** `* * * * *` : chaque minute, il retire les boutons des demandes closes.

## 3. Relier les deux
1. Ouvrir cette adresse dans le navigateur, avec les vraies valeurs :
   `https://api.telegram.org/botTELEGRAM_TOKEN/setWebhook?url=https://ADRESSE_DU_WORKER/telegram&secret_token=SECRET`
   Réponse attendue : `"ok":true`.
2. Envoyer `/id` dans le groupe, copier le nombre (avec le signe moins) dans `CHAT_ID`.
   Si Telegram transforme plus tard le groupe en « supergroupe », ce nombre change : refaire `/id`.

## 4. Brancher et essayer
1. Dans `script.js`, mettre l'adresse du Worker dans `SERVEUR`.
2. Dans le dossier du projet, lancer `python -m http.server 8000` et ouvrir `http://localhost:8000`.
3. Envoyer une demande et y répondre depuis Telegram.

## Le jour même
- `/pseudo Rouleau` choisit le pseudo affiché sur le site, `/pseudo off` l'efface.
- `/pause` coupe les demandes, `/reprise` les rouvre.
- Si personne n'utilise Telegram : `INTERVENTIONS = false` dans `script.js` retire la section du site.
