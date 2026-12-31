// script.js = le COMPORTEMENT : le devis, le tir de peinture et les demandes en direct.
// Le devis se calcule dans le navigateur, sans rien envoyer.
// Seule la demande d'intervention envoie le nom, le lieu et le besoin à notre serveur.
//
// Repères si tu viens de Python :
//   const x = 3;             ->  x = 3 (et on ne pourra pas réaffecter x)
//   { cle: valeur }          ->  un dictionnaire
//   `Bonjour ${nom}`         ->  f"Bonjour {nom}"
//   function f(a) { ... }    ->  def f(a): ...

// ----- Réglage : adresse du compte Instagram -----
// À remplir quand le compte existera, par exemple "https://www.instagram.com/nom_du_compte/"
const INSTAGRAM = "";

// ----- Réglages : demandes en direct -----
// Mettre false pour retirer complètement « Faites-nous venir » du site.
const INTERVENTIONS = true;
// Adresse du serveur Cloudflare, sans / à la fin. Vide = mode démo, rien n'est envoyé.
const SERVEUR = "https://peintres.lucaswarland18.workers.dev";

// ----- Les données : c'est ici qu'on ajoute des blagues -----
// Les clés (salon, toilettes...) correspondent aux « value » dans index.html.

const PIECES = {
  chambre:   { texte: "Chambre, porte fermée",                   bieres: 9 },
  salon:     { texte: "Salon, meubles compris dans la peinture", bieres: 12 },
  toilettes: { texte: "Toilettes, sans déranger l'occupant",     bieres: 6 },
  facade:    { texte: "Façade, jusqu'où l'échelle arrive",       bieres: 24 },
  voisin:    { texte: "Mur du voisin, de nuit",                  bieres: 18 },
};

const COULEURS = {
  blanc:    { texte: "Blanc cassé, réparation non incluse", bieres: 2 },
  beige:    { texte: "Beige belle-mère, avec remarques",    bieres: 5 },
  gris:     { texte: "Gris ciel de Malmedy, déjà mouillé",  bieres: 3 },
  surprise: { texte: "Fond de camionnette, millésimé",      bieres: 1 },
};

const URGENCES = {
  vite:   { texte: "Supplément marques sur le mur",   bieres: 3 },
  hier:   { texte: "Supplément voyage dans le temps", bieres: 10 },
  cwarme: { texte: "Supplément peintre introuvable",  bieres: 7 },
  jamais: { texte: "Remise pour réalisme",            bieres: -2 },
};

const METHODES = {
  peins: {
    texte: "Vous peignez, nous regardons",
    bieres: 4,
    bonus: "et une échelle",
    remarques: [
      "Vous peignez, nous regardons. Certains clients paient un supplément pour ça.",
      "Allez-y lentement et soignez les bords. Le mur vous le rendra.",
      "Montez, descendez, gardez le rythme. Et pensez à respirer.",
    ],
  },
  tire: {
    texte: "Vous tirez, nous nous écartons",
    bieres: 8,
    bonus: "et un nouveau mur",
    remarques: [
      "Vous avez tiré trop tôt. Ça arrive à tout le monde.",
      "C'est sorti d'un coup, personne n'était prêt. Surtout pas le tapis.",
      "Trois secondes. Mais quelles secondes.",
      "Vous avez tiré, puis vous vous êtes endormi. Le mur est vexé.",
    ],
  },
};

const ATTENTES = [
  "Consultation du cousin...",
  "Recherche du pinceau...",
  "Mesure du manche, puis deuxième mesure...",
  "Le patron remonte son pantalon...",
  "Secouage du pot...",
  "Vérification que ça rentre...",
];

const TAMPONS = ["REFUSÉ PAR LE PATRON", "ACCEPTÉ SANS LIRE", "VU ET IGNORÉ", "À REFAIRE, MAIS PLUS FORT"];

// ----- Petites fonctions utiles -----

// Équivalent de random.choice(liste) en Python.
function auHasard(liste) {
  return liste[Math.floor(Math.random() * liste.length)];
}

// Crée une balise avec sa classe et son texte, par exemple <p class="remarque">...</p>
function creer(balise, classe, texte = "") {
  const element = document.createElement(balise);
  element.className = classe;
  element.textContent = texte;
  return element;
}

// Crée une ligne du ticket : description à gauche, prix à droite.
function creerLigne(texte, prix, classe = "ligne") {
  const ligne = creer("div", classe);
  ligne.append(creer("span", "", texte), creer("span", "", prix));
  return ligne;
}

// Équivalent de asyncio.sleep : attend un certain nombre de millisecondes.
function attendre(ms) {
  return new Promise((fini) => setTimeout(fini, ms));
}

// ----- Instagram -----
// Sans adresse, les boutons gardent leur texte « peinture fraîche » et ne sont pas cliquables.
if (INSTAGRAM) {
  for (const lien of document.querySelectorAll(".lien-insta")) {
    lien.href = INSTAGRAM;
    lien.textContent = "Voir nos têtes sur Instagram";
  }
}

// ----- Le tir de peinture -----

const COULEURS_TIR = ["#ffd100", "#00843d", "#1a1a1a", "#e2483d"];
const MESSAGES_TIR = [
  "On avait dit de ne pas toucher.",
  "Déjà ? Bon.",
  "C'est parti tout seul, comme d'habitude.",
  "Visez mieux, il y en a partout.",
  "Doucement, il est sensible.",
  "Encore ? Quelle santé.",
  "Gardez-en un peu pour ce soir.",
];
let nombreDeTirs = 0; // let = une variable qu'on pourra modifier, contrairement à const

// Dessine une tache : un gros rond, des gouttes autour et des coulures.
function tirer() {
  const couleur = auHasard(COULEURS_TIR);
  let formes = '<circle cx="110" cy="110" r="52"/>';
  for (let i = 0; i < 14; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const distance = 40 + Math.random() * 55;
    const x = 110 + distance * Math.cos(angle);
    const y = 110 + distance * Math.sin(angle);
    // Plus la goutte est loin du centre, plus elle est petite.
    formes += `<circle cx="${x}" cy="${y}" r="${26 - distance / 4.5}"/>`;
  }
  formes += '<rect x="82" y="110" width="12" height="105" rx="6"/><rect x="118" y="110" width="9" height="80" rx="4"/>';

  const tache = creer("div", "tache");
  tache.setAttribute("aria-hidden", "true");
  tache.style.left = `${15 + Math.random() * 70}%`;
  tache.style.top = `${15 + Math.random() * 60}%`;
  tache.innerHTML = `<svg viewBox="0 0 220 260" fill="${couleur}">${formes}</svg>`;
  document.body.append(tache);
  setTimeout(() => tache.remove(), 2400); // on nettoie après l'animation
}

const gachette = document.getElementById("gachette");
gachette.addEventListener("click", () => {
  // Pour rejouer une animation CSS : on retire la classe, on force le navigateur
  // à recalculer la page (offsetWidth), puis on la remet.
  gachette.classList.remove("tir");
  void gachette.offsetWidth;
  gachette.classList.add("tir");
  setTimeout(tirer, 280); // la peinture gicle pendant que le logo tremble
  // % = modulo, comme en Python : après le dernier message, on revient au premier.
  document.getElementById("message-tir").textContent = MESSAGES_TIR[nombreDeTirs % MESSAGES_TIR.length];
  nombreDeTirs += 1;
});

// ----- Partager le devis -----

async function partager({ prix, remarque, verdict }, bouton) {
  // \n = retour à la ligne, comme en Python.
  const message = `🎨 Mon devis Tupeind-Oututir : ${prix}.\nVerdict : ${verdict}.\n« ${remarque} »\nEt toi, tu peins ou tu tires ?`;
  // L'adresse n'a de sens qu'une fois le site en ligne, pas depuis un fichier du PC.
  const adresse = location.protocol.startsWith("http") ? location.origin + location.pathname : "";
  try {
    if (navigator.share) {
      // Ouvre le menu de partage du téléphone (WhatsApp, Messenger...).
      await navigator.share(adresse ? { text: message, url: adresse } : { text: message });
    } else {
      // Pas de menu de partage sur cet appareil : on copie le texte.
      await navigator.clipboard.writeText(`${message} ${adresse}`.trim());
      bouton.textContent = "Copié, à coller où vous voulez";
    }
  } catch (erreur) {
    // AbortError = la personne a simplement fermé le menu : rien à signaler.
    if (erreur.name !== "AbortError") bouton.textContent = "Partage impossible, faites une capture";
  }
}

// ----- Le devis -----

// On retrouve les éléments de la page grâce à leur id.
const formulaire = document.getElementById("formulaire-devis");
const resultat = document.getElementById("resultat");

// async / await : comme en Python, permet d'attendre sans bloquer la page.
async function afficherDevis(evenement) {
  // Par défaut, valider un formulaire recharge la page : on l'en empêche.
  evenement.preventDefault();

  // On lit les choix et on récupère les données correspondantes.
  const methode = METHODES[formulaire.elements.methode.value];
  const lignes = [
    PIECES[formulaire.elements.piece.value],
    COULEURS[formulaire.elements.couleur.value],
    URGENCES[formulaire.elements.urgence.value],
    methode,
  ];

  // En Python : total = sum(ligne["bieres"] for ligne in lignes)
  const total = lignes.reduce((somme, ligne) => somme + ligne.bieres, 0);

  const prix = `${total} bières ${methode.bonus}`;

  // Faux chargement : trois messages différents, tirés au hasard.
  // Le bouton est désactivé pour éviter deux calculs en même temps.
  const boutonCalcul = formulaire.querySelector("button");
  boutonCalcul.disabled = true;
  resultat.hidden = false;
  const melange = [...ATTENTES].sort(() => Math.random() - 0.5);
  for (const texte of melange.slice(0, 3)) {
    resultat.replaceChildren(creer("p", "", texte));
    resultat.scrollIntoView({ block: "nearest" });
    await attendre(800);
  }
  boutonCalcul.disabled = false;

  // Tirés au sort ici pour que le ticket et le message partagé disent la même chose.
  const devis = { prix, remarque: auHasard(methode.remarques), verdict: auHasard(TAMPONS) };

  const boutonPartage = creer("button", "bouton", "Partager mon devis");
  boutonPartage.type = "button";
  boutonPartage.addEventListener("click", () => partager(devis, boutonPartage));

  // On remplace le chargement par le ticket.
  resultat.replaceChildren(
    creer("h3", "", "Devis Tupeind-Oututir"),
    ...lignes.map((ligne) => creerLigne(ligne.texte, `${ligne.bieres} 🍺`)),
    creerLigne("TOTAL", prix, "ligne total"),
    creer("p", "remarque", devis.remarque),
    creer("p", "tampon", devis.verdict),
    boutonPartage,
  );
  if (methode === METHODES.tire) tirer();
  resultat.scrollIntoView({ block: "nearest" });
}

// « Quand le formulaire est validé, appelle afficherDevis. »
formulaire.addEventListener("submit", afficherDevis);

// ----- Demande d'intervention -----
// Le site envoie le nom, le lieu et le besoin au serveur (serveur/worker.js), qui prévient
// le groupe Telegram. Ensuite, on redemande la réponse toutes les 5 secondes.

const ACCEPTES = [
  "Une équipe titube vers vous. Direction : ",
  "On remonte nos pantalons et on arrive. Direction : ",
  "Les rouleaux sont chauds, on est en route. Direction : ",
];
const REFUS = [
  "Tous nos peintres ont refusé. Même le stagiaire.",
  "Personne n'est en état de tenir un manche. Réessayez plus tard.",
  "On a la migraine. Tous les dix.",
];
const ERREURS = {
  pause: "L'équipe est en pause syndicale. Repassez plus tard.",
  trop: "Trop de demandes d'un coup, on n'a que deux mains. Réessayez dans dix minutes.",
  panne: "Le pot s'est renversé sur le standard. Réessayez dans un instant.",
};

const sectionIntervention = document.getElementById("intervention");
const formulaireIntervention = document.getElementById("formulaire-intervention");
const reponse = document.getElementById("reponse");

function afficherReponse(tampon, texte) {
  reponse.hidden = false;
  reponse.replaceChildren(creer("p", "", texte));
  if (tampon) reponse.prepend(creer("p", "tampon", tampon));
  if (!SERVEUR) reponse.append(creer("p", "remarque", "(Démo : rien n'est envoyé.)"));
  reponse.scrollIntoView({ block: "nearest" });
}

// Envoie la demande et renvoie son numéro. En cas de souci, « throw » = raise en Python.
async function envoyerDemande(nom, lieu, besoin) {
  const retour = await fetch(`${SERVEUR}/demande`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nom, lieu, besoin }),
  });
  const donnees = await retour.json();
  if (!donnees.id) throw new Error(donnees.erreur);
  return donnees.id;
}

// Demande au serveur où en est l'équipe. Renvoie null si le réseau est coupé un instant.
async function lireDecision(id) {
  await attendre(SERVEUR ? 5000 : 3000);
  if (!SERVEUR) return { etat: Math.random() < 0.6 ? "acceptee" : "refusee", nombre: 3, pseudos: ["Rouleau", "Pinceau"] };
  try {
    const donnees = await (await fetch(`${SERVEUR}/demande?id=${id}`)).json();
    if (donnees.erreur === "inconnu") return { etat: "refusee" };
    return donnees.etat ? donnees : null;
  } catch {
    return null;
  }
}

const ATTENTE = "On réveille l'équipe... Elle a dix minutes pour répondre, gardez cette page ouverte.";
let demandeSuivie = null; // le numéro de la demande affichée à l'écran

// ["Rouleau", "Pinceau"] et 3 peintres donnent « Rouleau, Pinceau et 1 peintre mystère ».
function listerEquipe(nombre, pseudos) {
  const noms = [...pseudos];
  const mysteres = nombre - pseudos.length;
  if (mysteres > 0) noms.push(`${mysteres} peintre${mysteres > 1 ? "s" : ""} mystère`);
  const dernier = noms.pop();
  return noms.length ? `${noms.join(", ")} et ${dernier}` : dernier;
}

// Suit une demande et met l'écran à jour quand un peintre de plus arrive.
// sessionStorage garde la demande dans l'onglet : si la page se recharge, le visiteur
// retrouve sa réponse. Tout s'efface à la fermeture de l'onglet.
async function suivreDemande({ id, lieu, debut }) {
  const bouton = formulaireIntervention.querySelector("button");
  const phrase = auHasard(ACCEPTES) + lieu + ".";
  let fin = debut + 11 * 60 * 1000; // le serveur tranche à 10 minutes, on garde une marge
  let affiche = "attente";
  demandeSuivie = id;
  bouton.disabled = true;
  afficherReponse("", ATTENTE);

  while (affiche !== "refusee" && Date.now() < fin) {
    const decision = await lireDecision(id);
    if (demandeSuivie !== id) return; // une nouvelle demande a remplacé celle-ci
    if (!decision) continue;

    // On ne touche à l'écran que si quelque chose a changé.
    const nouveau = decision.etat === "acceptee" ? `acceptee ${decision.nombre} ${decision.pseudos}` : decision.etat;
    if (nouveau === affiche) continue;
    // Au premier « J'arrive », les autres peintres ont encore 5 minutes pour se joindre.
    if (affiche === "attente" && decision.etat === "acceptee") fin = Date.now() + 5.5 * 60 * 1000;
    affiche = nouveau;
    bouton.disabled = decision.etat === "attente";
    if (decision.etat === "acceptee") {
      const equipe = decision.nombre ? ` En route : ${listerEquipe(decision.nombre, decision.pseudos || [])}.` : "";
      afficherReponse("ON ARRIVE", phrase + equipe);
    } else if (decision.etat === "attente") {
      afficherReponse("", "Fausse alerte, il s'est rassis. On cherche quelqu'un d'autre...");
    }
    if (!SERVEUR) break;
  }
  if (!affiche.startsWith("acceptee")) afficherReponse("REFUSÉ", auHasard(REFUS));
  sessionStorage.removeItem("demande");
  bouton.disabled = false;
}

formulaireIntervention.addEventListener("submit", async (evenement) => {
  evenement.preventDefault();
  const { nom, lieu, besoin } = formulaireIntervention.elements;
  const bouton = formulaireIntervention.querySelector("button");
  bouton.disabled = true;
  try {
    const demande = {
      id: SERVEUR ? await envoyerDemande(nom.value, lieu.value, besoin.value) : `demo ${Date.now()}`,
      lieu: lieu.selectedOptions[0].textContent, // le texte affiché, par exemple « Chez Murat »
      debut: Date.now(),
    };
    if (SERVEUR) sessionStorage.setItem("demande", JSON.stringify(demande));
    // Demande bien partie : on vide le formulaire. Il faudra tout remplir pour recommencer.
    formulaireIntervention.reset();
    await suivreDemande(demande);
  } catch (erreur) {
    afficherReponse("", ERREURS[erreur.message] || ERREURS.panne);
    bouton.disabled = false;
  }
});

if (!INTERVENTIONS) {
  sectionIntervention.hidden = true;
  document.querySelector('a[href="#intervention"]').hidden = true;
} else if (SERVEUR && sessionStorage.getItem("demande")) {
  suivreDemande(JSON.parse(sessionStorage.getItem("demande")));
}
