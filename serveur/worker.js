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
const DELAI = 10 * MINUTE;   // sans réponse après ce délai, la demande est refusée
const MAX_DEMANDES = 8;      // maximum de demandes par tranche de 10 minutes, tous visiteurs confondus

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
};

// ----- Côté visiteurs -----

async function creerDemande(requete, env) {
  const { lieu, besoin } = (await requete.json().catch(() => null)) || {};
  // On n'accepte que les valeurs de nos listes : impossible d'envoyer un texte libre au groupe.
  if (!Object.hasOwn(LIEUX, lieu) || !Object.hasOwn(BESOINS, besoin)) return [{ erreur: "invalide" }, 400];

  const pause = await env.DB.prepare("SELECT valeur FROM reglages WHERE cle = 'pause'").first();
  if (pause?.valeur === "oui") return [{ erreur: "pause" }, 503];

  const maintenant = Date.now();
  // Ménage : on ne garde rien plus de 24 heures.
  const hier = maintenant - 24 * 60 * MINUTE;
  await env.DB.prepare("DELETE FROM refus WHERE demande IN (SELECT id FROM demandes WHERE creee < ?)").bind(hier).run();
  await env.DB.prepare("DELETE FROM demandes WHERE creee < ?").bind(hier).run();

  const recentes = await env.DB.prepare("SELECT COUNT(*) AS n FROM demandes WHERE creee > ?").bind(maintenant - DELAI).first();
  if (recentes.n >= MAX_DEMANDES) return [{ erreur: "trop" }, 429];

  // Les « ? » sont remplacés par bind() : cela évite les injections SQL.
  const demande = { id: crypto.randomUUID(), lieu, besoin };
  await env.DB.prepare("INSERT INTO demandes (id, lieu, besoin, etat, creee) VALUES (?, ?, ?, 'attente', ?)")
    .bind(demande.id, lieu, besoin, maintenant).run();

  const envoi = await telegram(env, "sendMessage", {
    chat_id: env.CHAT_ID,
    text: texteDemande(demande),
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
  return [{ etat: demande.etat }];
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
}

async function traiterBouton(clic, env) {
  if (String(clic.message?.chat.id) !== env.CHAT_ID) return;
  const [choix, id] = clic.data.split(":");
  const demande = await chercher(env, id);
  // La petite bulle affichée à la personne qui vient de toucher le bouton.
  const bulle = (text) => telegram(env, "answerCallbackQuery", { callback_query_id: clic.id, text });

  if (!demande || demande.etat !== "attente") return bulle("Trop tard, cette demande est close.");

  if (choix === "oui") {
    if (!(await cloturer(env, demande, "acceptee", `✅ ${clic.from.first_name} arrive !`))) return bulle("Trop tard !");
    return bulle("C'est noté, en route !");
  }

  await env.DB.prepare("INSERT OR REPLACE INTO refus (demande, membre) VALUES (?, ?)").bind(id, clic.from.id).run();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM refus WHERE demande = ?").bind(id).first();
  // Nombre de personnes dans le groupe, sans compter le robot.
  const groupe = await telegram(env, "getChatMemberCount", { chat_id: env.CHAT_ID });
  const membres = groupe.ok ? groupe.result - 1 : Infinity;

  if (n >= membres) {
    await cloturer(env, demande, "refusee", "❌ Refusé à l'unanimité.");
  } else {
    await telegram(env, "editMessageText", {
      chat_id: env.CHAT_ID,
      message_id: demande.message,
      text: `${texteDemande(demande)}\n\n❌ Refus : ${n}${groupe.ok ? ` sur ${membres}` : ""}`,
      reply_markup: boutons(id),
    });
  }
  return bulle("Refus enregistré.");
}

// ----- Fonctions communes -----

// Lit une demande et la refuse si le délai est dépassé.
async function chercher(env, id) {
  const demande = await env.DB.prepare("SELECT * FROM demandes WHERE id = ?").bind(id).first();
  if (demande?.etat === "attente" && Date.now() - demande.creee > DELAI) {
    await cloturer(env, demande, "refusee", "⌛ Personne n'a répondu à temps.");
    return env.DB.prepare("SELECT * FROM demandes WHERE id = ?").bind(id).first();
  }
  return demande;
}

// Termine une demande. « AND etat = 'attente' » garantit qu'une seule personne gagne
// si deux membres appuient en même temps. Renvoie true si c'est bien nous qui l'avons close.
async function cloturer(env, demande, etat, conclusion) {
  const { meta } = await env.DB.prepare("UPDATE demandes SET etat = ? WHERE id = ? AND etat = 'attente'")
    .bind(etat, demande.id).run();
  if (meta.changes === 0) return false;
  // Sans reply_markup, les boutons disparaissent du message.
  await telegram(env, "editMessageText", {
    chat_id: env.CHAT_ID,
    message_id: demande.message,
    text: `${texteDemande(demande)}\n\n${conclusion}`,
  });
  return true;
}

function texteDemande({ lieu, besoin }) {
  return `🎨 Nouvelle demande\nLieu : ${LIEUX[lieu]}\nBesoin : ${BESOINS[besoin]}`;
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
