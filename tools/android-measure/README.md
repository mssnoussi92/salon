# The measuring app (AND-00)

The brief is `docs/briefs/AND-00.md` (main). This branch is **never merged**, and nothing in it ships.
Everything it shows is made up: test patterns, plain shapes, a fixture catalogue.

- `measure.ts` is the one command, `on-tv.sh` what runs on the TV, `table.ts` the results. With the
  app's file (`salon-measure.apk`) beside them, `measure.ts`, `adb.ts`, `table.ts` and `on-tv.sh` need
  nothing else than Node 26.
- `prepare.ts`, `media.sh` and `page/` make the app's content. The workflow `android-measure.yml`
  builds the app and tries the whole session on an emulator (`dry-run.ts`).
- **Part 3** (`measure.ts --part 3 --apk <file>`, 30 minutes at most, nobody needed): how fast can a
  page be on this TV? `light` is Salon's page under one more style sheet (`page/measure-light.css`),
  `bare` a page without any of Salon's code (`page/bare.*`); the page as it is and Compose come back
  on the wall. It replaces the app by the given one and keeps the results of parts 1 and 2.
- **Part 4** (`measure.ts --part 4 --apk <file>`, 30 minutes at most, nobody needed): the lists and
  walls drawn again for the TV (UI-21, `docs/briefs/UI-21.md`), with the real look. `next` is that page,
  `flat` the same without the lamp's light, the arch window, the halo and the slide
  (`page/measure-flat.css`: the difference is what they cost), `none` the film with the page hidden;
  the bare page and `page`, today's (without the build's switch, `?stage=on`), come back on the wall, and
  both pages of Salon walk the rail of 1,800 categories. For a held arrow the table also says how many
  pictures a second it gives: on a list or a wall `page` steps 8 times a second, `next` 20 after the first
  half second (`BRISK`, UI-21). In the rail `next` runs too, and reads no category while the arrow is held.
  App 4 (`versionCode`) is the first with that rhythm: `measure.ts` refuses app 3 for parts 4 and 5.
  Limits: focus P50 ≤ 100 ms and P90 ≤ 150; a held arrow stops within 100 ms of the last repeat, 100
  rows or more; 1 dropped frame per 1,000 more than the film alone, by the decoder's count.
- **Part 5** (`--part 5`, 2 hours, nobody needed): the same page over the film, list and wall in turn.
  Limits: 350 MB on the highest reading, 98 % of the film played, no failure.
- **Part 6** (`--part 6 --apk <file>`, 30 minutes at most, nobody needed; app 5): what parts 4 and 5 left
  open (UI-21b). Five minutes over the film three times: the page with no reading of `on-tv.sh`, the
  same with all of them, the film alone; the page, a worker of it and the app say when they stood still
  for more than 200 ms. The rail of 1,800 categories, full ones now, at a press every 400 ms and every
  1,500. The list and the wall with their pictures and with none. How the web view hands over the repeats
  of a held key. No limit is new.
- `measure.test.ts` plays the command against a fake TV (`fake-adb.sh`).
- Never written anywhere: the TV's address. The full table, with the exact versions, stays on the
  owner's computer; `public/resultat.txt` has major versions only.

## Pour le propriétaire

Le même texte est dans `LISEZ-MOI.txt`, à côté des scripts.

```text
MESURER LA TÉLÉ

La télé reste à toi : tu peux la reprendre à tout moment, avec Accueil ou Retour.
Ce qui est fini est gardé, et tu continues plus tard.

Pas de compte, pas de chaîne, pas de son : seulement des images de test.
Il faut 25 minutes avec toi, puis la télé travaille seule environ 40 minutes.
Une deuxième partie dure 2 heures : tu la lances quand tu veux, le soir par exemple.

Les noms des menus sont écrits de mémoire : sur ta télé, ils peuvent changer un peu.


1. PRÉPARE LA TÉLÉ (5 minutes)

   - Paramètres > Préférences relatives à l'appareil > À propos :
     appuie 7 fois sur la ligne « Build ». La télé dit que tu es développeur.
   - Reviens en arrière, ouvre « Options pour les développeurs »
     et active « Débogage USB ».
     S'il y a aussi « Débogage réseau » ou « Débogage sans fil », active-le et
     retiens-le : il faudra le couper à la fin.
   - Dans « Économiseur d'énergie » : note le réglage, puis choisis « Jamais ».
   - L'adresse de la télé est dans Paramètres > Réseau et Internet, sur ton réseau.
     C'est une suite de quatre nombres séparés par des points. Note-la sur un papier :
     chaque commande te la redemande.


2. LANCE LA MESURE SUR L'ORDINATEUR (3 minutes)

   Ouvre un terminal, colle cette ligne et appuie sur Entrée :

       node ~/salon-mesure/outil/measure.ts

   Elle te demande l'adresse de la télé : tape-la, puis Entrée.

   - La télé montre une adresse qui finit par « : » et un nombre ? Tape tout.
   - Elle montre aussi un code ? Utilise plutôt cette ligne :

       node ~/salon-mesure/outil/measure.ts --pair

   Garde cette adresse pour toi : ne l'envoie pas dans la conversation.


3. DIS OUI SUR LA TÉLÉ (1 minute)

   Elle demande si elle autorise l'ordinateur : coche « Toujours autoriser sur cet
   ordinateur », puis OK. La question a disparu trop vite ? Relance la même ligne,
   elle revient. Si la télé pose une question sur l'application, accepte.


4. ATTENDS (6 minutes)

   L'application s'installe et se prépare toute seule. Ne touche à rien.


5. PRENDS LA TÉLÉCOMMANDE (8 minutes)

   Suis ce que la télé écrit. Une image bouge derrière une liste : est-ce fluide,
   vois-tu un trou ou un éclair ? Puis deux listes, A et B : appuie sur les flèches
   dans chacune, vite, lentement, puis en gardant le doigt dessus. Laquelle répond le
   mieux ? À la fin, appuie une fois sur chaque touche que l'écran te montre.

   Une touche ouvre autre chose ? Ce n'est pas grave, tes réponses sont gardées.
   Continue avec cette ligne :

       node ~/salon-mesure/outil/measure.ts --part 1


6. LAISSE LA TÉLÉ TRAVAILLER (environ 40 minutes, 50 si elle est lente)

   Ça commence tout seul après l'étape 5. Tu peux fermer l'ordinateur.
   Quand la télé reste plus d'une minute à son accueil, c'est fini, ou arrêté.
   Pour le savoir :

       node ~/salon-mesure/outil/measure.ts --collect

   Vers la fin, elle écrit « Partie 1 : complète ». Si elle écrit « à relancer », la
   même ligne avec --part 1 refait seulement ce qui manque.


7. LA DEUXIÈME PARTIE (2 heures, quand tu veux)

       node ~/salon-mesure/outil/measure.ts --part 2

   Ne touche pas à la télé pendant ces 2 heures : si tu l'arrêtes, elle recommence du
   début la fois suivante. Après, la télé ne s'éteint pas toute seule, puisque
   l'économiseur d'énergie est sur « Jamais » : éteins-la avec la télécommande.


8. QUAND LES DEUX PARTIES SONT FINIES (2 minutes)

       node ~/salon-mesure/outil/measure.ts --remove

   Elle garde les résultats sur l'ordinateur et enlève l'application de la télé.

   Puis, sur la télé :
   - coupe « Débogage USB », et « Débogage réseau » ou « sans fil » si tu l'avais
     activé : sinon la télé reste ouverte au réseau ;
   - remets « Économiseur d'énergie » comme avant.

   Envoie-moi le fichier resultat.txt, qui est dans le dossier salon-mesure/public.
   Pas une photo du terminal : l'adresse de la télé y est écrite.


ÇA NE MARCHE PAS ?

   L'ordinateur dit toujours quoi faire. Si ça ne suffit pas, copie-moi sa phrase,
   sans l'adresse.
```
