-- À exécuter une seule fois dans la console de la base D1.
CREATE TABLE demandes (id TEXT PRIMARY KEY, lieu TEXT, besoin TEXT, etat TEXT, creee INTEGER, message INTEGER);
CREATE TABLE refus (demande TEXT, membre INTEGER, PRIMARY KEY (demande, membre));
CREATE TABLE reglages (cle TEXT PRIMARY KEY, valeur TEXT);
