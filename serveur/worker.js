// worker.js = le petit serveur, hébergé chez Cloudflare.
// Il fait le lien entre le site (les visiteurs) et le groupe Telegram (l'équipe).
//
// AUCUN MOT DE PASSE ICI : ce fichier sera public. Les secrets se règlent chez Cloudflare :
//   TELEGRAM_TOKEN  le code donné par BotFather
//   SECRET          une phrase au hasard, prouve que les messages viennent bien de Telegram
//   CHAT_ID         l'identifiant du groupe (envoyer /id dans le groupe pour le connaître)
//   ORIGINES        les adresses autorisées du site, séparées par des virgules
//   DB              la base de données D1 (tables dans tables.sql)

// Les clés doivent être les mêmes que les « value » dans index.html.
const LIEUX = {
  fraternite: "La Fraternité",
  romettes: "Les Romettes",
  scotchinn: "Le Scotch Inn",
  murat: "Chez Murat",
  chouchou: "Chez Chou-chou",
  cathedrale: "Cathédrale",
  albert: "Place Albert",
};
const BESOINS = {
  retouche: "Une petite retouche",
  couche: "Une deuxième couche",
  avis: "Un avis d'expert sur un mur",
  soif: "Un pinceau à humidifier",
};

const MINUTE = 60 * 1000;
const DELAI = 10 * MINUTE;   // sans « J'arrive » après ce délai, la demande est refusée
const FENETRE = 5 * MINUTE;  // après le premier « J'arrive », les autres ont ce délai pour répondre
const MAX_DEMANDES = 30;     // maximum de demandes par tranche de 10 minutes, tous visiteurs confondus

// ----- Point d'entrée : appelé à chaque requête reçue -----
export default {
  async fetch(requete, env) {
    const chemin = new URL(requete.url).pathname;
    if (chemin === "/telegram" && requete.method === "POST") return recevoirTelegram(requete, env);

    // CORS : le navigateur n'autorise que nos adresses à lire les réponses.
    const origine = requete.headers.get("Origin");
    const autorisees = (env.ORIGINES || "").split(",").map((o) => o.trim());
    const entetes = { "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    if (autorisees.includes(origine)) entetes["Access-Control-Allow-Origin"] = origine;
    const json = (donnees, status = 200) => Response.json(donnees, { status, headers: entetes });

    if (requete.method === "OPTIONS") return new Response(null, { status: 204, headers: entetes });
    try {
      if (chemin === "/demande" && requete.method === "POST") return json(...(await creerDemande(requete, env)));
      if (chemin === "/demande" && requete.method === "GET") return json(...(await lireDemande(requete, env)));
    } catch (erreur) {
      console.error(erreur);
      return json({ erreur: "panne" }, 500);
    }
    return json({ erreur: "inconnu" }, 404);
  },

  // Appelé chaque minute par le Cron Trigger réglé chez Cloudflare.
  async scheduled(evenement, env) {
    await fermerLesVieilles(env);
    await faireLeMenage(env);
  },
};

// ----- Côté visiteurs -----

async function creerDemande(requete, env) {
  const { lieu, besoin, nom } = (await requete.json().catch(() => null)) || {};
  // Pour le lieu et le besoin, on n'accepte que les valeurs de nos listes.
  if (!Object.hasOwn(LIEUX, lieu) || !Object.hasOwn(BESOINS, besoin)) return [{ erreur: "invalide" }, 400];

  const pause = await env.DB.prepare("SELECT valeur FROM reglages WHERE cle = 'pause'").first();
  if (pause?.valeur === "oui") return [{ erreur: "pause" }, 503];

  const maintenant = Date.now();
  await faireLeMenage(env);

  const recentes = await env.DB.prepare("SELECT COUNT(*) AS n FROM demandes WHERE creee > ?").bind(maintenant - DELAI).first();
  if (recentes.n >= MAX_DEMANDES) return [{ erreur: "trop" }, 429];

  // Les « ? » sont remplacés par bind() : cela évite les injections SQL.
  const demande = { id: crypto.randomUUID(), lieu, besoin, nom: nettoyerNom(nom) };
  await env.DB.prepare("INSERT INTO demandes (id, lieu, besoin, nom, etat, creee) VALUES (?, ?, ?, ?, 'attente', ?)")
    .bind(demande.id, lieu, besoin, demande.nom, maintenant).run();

  const envoi = await telegram(env, "sendMessage", {
    chat_id: env.CHAT_ID,
    text: texteDemande(demande, []),
    reply_markup: boutons(demande.id),
  });
  if (!envoi.ok) {
    await env.DB.prepare("DELETE FROM demandes WHERE id = ?").bind(demande.id).run();
    return [{ erreur: "panne" }, 502];
  }
  await env.DB.prepare("UPDATE demandes SET message = ? WHERE id = ?").bind(envoi.result.message_id, demande.id).run();
  return [{ id: demande.id }];
}

async function lireDemande(requete, env) {
  const demande = await chercher(env, new URL(requete.url).searchParams.get("id") || "");
  if (!demande) return [{ erreur: "inconnu" }, 404];
  // Le site ne reçoit que les pseudos choisis avec /pseudo, jamais les prénoms Telegram.
  const arrivent = (await lireReponses(env, demande.id)).filter((r) => r.choix === "oui");
  const etat = demande.etat === "terminee" ? "acceptee" : demande.etat; // pour le visiteur, c'est pareil
  return [{ etat, nombre: arrivent.length, pseudos: arrivent.map((r) => r.pseudo).filter(Boolean) }];
}

// Pour les textes libres (nom du visiteur, pseudos) : on ne garde que lettres, chiffres, espaces, tirets et
// apostrophes, 20 caractères au maximum. Donc pas de lien ni de @mention dans le groupe.
function nettoyerNom(nom) {
  if (typeof nom !== "string") return "";
  const propre = nom.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} '’-]/gu, " ").replace(/\s+/g, " ").trim();
  return [...propre].slice(0, 20).join("").trim();
}

// ----- Côté équipe -----

async function recevoirTelegram(requete, env) {
  // Sans le bon secret, n'importe qui pourrait se faire passer pour Telegram.
  if (!env.SECRET || requete.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.SECRET) {
    return new Response("Interdit", { status: 403 });
  }
  const evenement = await requete.json();
  try {
    if (evenement.callback_query) await traiterBouton(evenement.callback_query, env);
    else if (evenement.message?.text) await traiterCommande(evenement.message, env);
  } catch (erreur) {
    console.error(erreur);
  }
  return new Response("ok"); // toujours « ok », sinon Telegram renvoie le message en boucle
}

async function traiterCommande(message, env) {
  const commande = message.text.split(/[\s@]/)[0]; // « /pause@NomDuRobot » devient « /pause »
  const repondre = (text) => telegram(env, "sendMessage", { chat_id: message.chat.id, text });

  if (commande === "/id") return repondre(`CHAT_ID de ce groupe : ${message.chat.id}`);
  if (String(message.chat.id) !== env.CHAT_ID) return; // les autres commandes : dans notre groupe seulement

  if (commande === "/pause" || commande === "/reprise") {
    const pause = commande === "/pause" ? "oui" : "non";
    await env.DB.prepare("INSERT OR REPLACE INTO reglages (cle, valeur) VALUES ('pause', ?)").bind(pause).run();
    return repondre(pause === "oui" ? "⏸️ Demandes coupées. /reprise pour rouvrir." : "▶️ Les demandes sont rouvertes.");
  }

  if (commande === "/pseudo") {
    // Ce qui suit la commande : « /pseudo Rouleau » donne « Rouleau ».
    const pseudo = nettoyerNom(message.text.replace(/^\S+/, ""));
    if (!pseudo) return repondre("Exemple : /pseudo Rouleau\nIl sera visible sur le site quand tu réponds « J'arrive ». Pour l'enlever : /pseudo off");
    if (pseudo.toLowerCase() === "off") {
      await env.DB.prepare("DELETE FROM membres WHERE id = ?").bind(message.from.id).run();
      return repondre("Pseudo effacé. Le site affichera « peintre mystère ».");
    }
    await env.DB.prepare("INSERT OR REPLACE INTO membres (id, pseudo) VALUES (?, ?)").bind(message.from.id, pseudo).run();
    return repondre(`🎨 C'est noté, ${pseudo}. Ce pseudo sera visible sur le site.`);
  }
}

async function traiterBouton(clic, env) {
  if (String(clic.message?.chat.id) !== env.CHAT_ID) return;
  const [choix, id] = clic.data.split(":");
  const demande = await chercher(env, id);
  // La petite bulle affichée à la personne qui vient de toucher le bouton.
  const bulle = (text) => telegram(env, "answerCallbackQuery", { callback_query_id: clic.id, text });

  if (!demande) return bulle("Trop tard, cette demande est close.");
  if (estClose(demande)) {
    // On en profite pour retirer les boutons, si le réveil automatique ne l'a pas encore fait.
    return Promise.all([bulle("Trop tard, cette demande est close."), terminer(env, id)]);
  }

  // Une seule réponse par personne : appuyer sur l'autre bouton la remplace.
  await env.DB.prepare("INSERT OR REPLACE INTO reponses (demande, membre, prenom, choix) VALUES (?, ?, ?, ?)")
    .bind(id, clic.from.id, clic.from.first_name.slice(0, 30), choix === "oui" ? "oui" : "non").run();

  // Nombre de personnes dans le groupe, sans compter le robot.
  const groupe = await telegram(env, "getChatMemberCount", { chat_id: env.CHAT_ID });
  const membres = groupe.ok ? groupe.result - 1 : 1000;

  // Tout est recalculé en une seule instruction SQL, donc deux clics simultanés ne se gênent pas :
  // au moins un « oui » = acceptée ; que des « non » de tout le monde = refusée ; sinon, on attend.
  await env.DB.prepare(`UPDATE demandes SET etat = CASE
      WHEN EXISTS (SELECT 1 FROM reponses WHERE demande = ?1 AND choix = 'oui') THEN 'acceptee'
      WHEN (SELECT COUNT(*) FROM reponses WHERE demande = ?1) >= ?2 THEN 'refusee'
      ELSE 'attente' END
    WHERE id = ?1 AND etat IN ('attente', 'acceptee')`).bind(id, membres).run();
  // Heure du premier « J'arrive », gardée si elle existe déjà, effacée si tout le monde se désiste.
  await env.DB.prepare("UPDATE demandes SET acceptee = CASE WHEN etat = 'acceptee' THEN COALESCE(acceptee, ?) END WHERE id = ?")
    .bind(Date.now(), id).run();

  await Promise.all([
    bulle(choix === "oui" ? "C'est noté, en route !" : "Refus enregistré."),
    actualiserMessage(env, id),
  ]);
}

// Réécrit le message du groupe avec la liste des réponses. Si quelqu'un a répondu
// pendant l'envoi, on recommence pour ne pas afficher une liste périmée.
async function actualiserMessage(env, id) {
  let affiche = null;
  for (let essai = 0; essai < 3; essai++) {
    const demande = await env.DB.prepare("SELECT * FROM demandes WHERE id = ?").bind(id).first();
    const texte = texteDemande(demande, await lireReponses(env, id));
    if (texte === affiche) return;
    await telegram(env, "editMessageText", {
      chat_id: env.CHAT_ID,
      message_id: demande.message,
      text: texte,
      // Si la demande est close, on n'envoie pas de reply_markup : les boutons disparaissent.
      ...(estClose(demande) ? {} : { reply_markup: boutons(id) }),
    });
    affiche = texte;
  }
}

// ----- Fonctions communes -----

// Lit une demande et la refuse si personne n'est venu à temps.
async function chercher(env, id) {
  const lire = () => env.DB.prepare("SELECT * FROM demandes WHERE id = ?").bind(id).first();
  const demande = await lire();
  if (demande?.etat !== "attente" || Date.now() - demande.creee <= DELAI) return demande;

  // « AND etat = 'attente' » : si quelqu'un accepte à la même seconde, c'est lui qui gagne.
  const { meta } = await env.DB.prepare("UPDATE demandes SET etat = 'refusee' WHERE id = ? AND etat = 'attente'").bind(id).run();
  if (meta.changes > 0) await actualiserMessage(env, id);
  return lire();
}

// Les états d'une demande :
//   attente -> acceptee -> terminee (5 minutes après le premier « J'arrive »)
//   attente -> refusee  (refus unanime, ou personne en 10 minutes)
function estClose({ etat, acceptee }) {
  return etat === "refusee" || etat === "terminee" || (etat === "acceptee" && Date.now() - acceptee > FENETRE);
}

async function terminer(env, id) {
  await env.DB.prepare("UPDATE demandes SET etat = 'terminee' WHERE id = ? AND etat = 'acceptee'").bind(id).run();
  await actualiserMessage(env, id);
}

// Ferme les demandes dont le délai est passé, ce qui retire leurs boutons.
// 5 par minute au maximum, pour rester sous les limites de l'offre gratuite.
async function fermerLesVieilles(env) {
  const maintenant = Date.now();
  const { results } = await env.DB.prepare(`SELECT id, etat FROM demandes
    WHERE (etat = 'attente' AND creee < ?1) OR (etat = 'acceptee' AND acceptee < ?2)
    ORDER BY creee LIMIT 5`).bind(maintenant - DELAI, maintenant - FENETRE).all();
  for (const { id, etat } of results) {
    if (etat === "acceptee") await terminer(env, id);
    else await chercher(env, id); // chercher() refuse les demandes restées sans réponse
  }
}

// On ne garde rien plus de 24 heures.
async function faireLeMenage(env) {
  const hier = Date.now() - 24 * 60 * MINUTE;
  await env.DB.prepare("DELETE FROM reponses WHERE demande IN (SELECT id FROM demandes WHERE creee < ?)").bind(hier).run();
  await env.DB.prepare("DELETE FROM demandes WHERE creee < ?").bind(hier).run();
}

// LEFT JOIN : on complète chaque réponse avec le pseudo du membre, s'il en a choisi un.
async function lireReponses(env, id) {
  const { results } = await env.DB.prepare(`SELECT r.prenom, r.choix, m.pseudo
    FROM reponses r LEFT JOIN membres m ON m.id = r.membre
    WHERE r.demande = ? ORDER BY r.rowid`).bind(id).all();
  return results;
}

function texteDemande({ lieu, besoin, nom, etat }, reponses) {
  const prenoms = (choix) => reponses.filter((r) => r.choix === choix).map((r) => r.pseudo || r.prenom);
  const oui = prenoms("oui");
  const non = prenoms("non");
  const lignes = [
    "🎨 Nouvelle demande",
    `De : ${nom || "quelqu'un de mystérieux"}`,
    `Lieu : ${LIEUX[lieu]}`,
    `Besoin : ${BESOINS[besoin]}`,
  ];
  if (oui.length || non.length || etat === "refusee") lignes.push("");
  if (oui.length) lignes.push(`✅ Arrivent (${oui.length}) : ${oui.join(", ")}`);
  if (non.length) lignes.push(`❌ Refusent (${non.length}) : ${non.join(", ")}`);
  if (etat === "refusee") lignes.push("🚫 Demande close, personne n'y va.");
  if (etat === "terminee") lignes.push("🔒 Demande close.");
  return lignes.join("\n");
}

function boutons(id) {
  return { inline_keyboard: [[
    { text: "✅ J'arrive", callback_data: `oui:${id}` },
    { text: "❌ Je refuse", callback_data: `non:${id}` },
  ]] };
}

async function telegram(env, methode, donnees) {
  const reponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${methode}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(donnees),
  });
  return reponse.json();
}
