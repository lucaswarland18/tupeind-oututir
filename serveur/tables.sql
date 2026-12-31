-- À exécuter une seule fois dans la console de la base D1.
CREATE TABLE demandes (id TEXT PRIMARY KEY, lieu TEXT, besoin TEXT, nom TEXT, etat TEXT, creee INTEGER, message INTEGER);
CREATE TABLE reponses (demande TEXT, membre INTEGER, prenom TEXT, choix TEXT, PRIMARY KEY (demande, membre));
CREATE TABLE reglages (cle TEXT PRIMARY KEY, valeur TEXT);
