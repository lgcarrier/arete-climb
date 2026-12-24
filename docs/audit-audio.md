# ARÊTE · Audit sonore

Référence écoutée dans Chrome à partir de la révision `6266a03`. La comparaison porte sur les sons isolés et sur la sortie du jeu pendant la marche, une rafale, un dérapage, un arrêt au piolet et une chute.

## Ce qui a changé

| Situation | Problème relevé | Résultat recherché et changement |
|---|---|---|
| Marche sur la trace | Le grave descendant, les petits clics aigus et leur réverbération donnaient un « tchp » humide à chaque appui. | Huit prises de neige tassée. On entend la charge de la botte, puis la croûte qui se brise. Les pointes les plus sèches ont été atténuées au montage. |
| Marche hors de la trace | Les six anciens sons avaient la même enveloppe, partout sur l’arête. | Six prises de poudreuse, plus feutrées. Le champ `track` du relief au point d’appui détermine la famille. Le pied alterne de gauche à droite dans le champ stéréo. Toutes les variantes d’une famille passent avant la reprise du cycle. |
| Piolet et arrêt d’urgence | Une résonance métallique prolongée dominait le vent et les bottes. | Quatre coups brefs avec une pointe métallique amortie. Le volume monte de 30 % lors de l’arrêt d’urgence. La neige projetée, la vibration et le son partent du même événement, environ 160 ms après la commande. |
| Glissade et chute | Le filtre étouffait tous les sons sans préciser le moment de la perte d’appui. | Le raclement commence au dérapage, du côté de la glissade. Au contact du piolet, il s’estompe en 30 ms. En chute libre, le vent prend le relais. Seul le vent est filtré. |
| Vent et rafales | Le sifflement aigu montait très vite et ne donnait aucune indication de direction. | Boucle stéréo de 15 s avec fondu croisé. La rafale reste plus présente du côté d’où elle vient et tient compte de l’orientation de la caméra. Le raccord a été déplacé près d’un passage à zéro sur les deux canaux. |
| Souffle | À effort et altitude maximum, l’expiration chevauchait d’environ 170 ms chacune des inspirations voisines. La minuterie continuait même en arrière-plan. | Trois cycles complets de respiration. La cadence passe d’environ 15 à 27 cycles par minute. Une pause d’au moins 170 ms sépare les cycles, même au sommet. |
| Silence, reprise et commandes | La sourdine dépendait du stockage local. Une interruption pouvait laisser repartir un ancien son. Le premier coup à la manette pouvait être ignoré au sortir de la démo. | La touche M coupe le volume en douceur et fonctionne aussi si le stockage est bloqué. La perte de focus coupe les sons ponctuels. Le retour au relais annule les sons en attente. La simulation tient compte de la prise de contrôle à la manette avant de traiter le coup. |

L’interface, les relais, le sommet et le retrait du piolet restent sans signal sonore dédié. Le vent et le souffle demeurent audibles au sommet. Aucun fond musical n’a été ajouté.

## Mesures

Chrome 159 sur macOS, sortie Web Audio stéréo à 48 kHz. Deux analyseurs lisent les canaux après le compresseur. Le tableau donne un passage du test `qa/audio.cjs`. Les valeurs changent légèrement selon la variante tirée et la position dans la boucle de vent.

| Scène | Niveau efficace (dBFS) | Crête (dBFS) |
|---|---:|---:|
| Vent calme | −37,7 | −22,8 |
| Appui sur la trace avec vent calme | −27,8 | −11,4 |
| Appui dans la poudreuse avec vent calme | −28,5 | −13,1 |
| Rafale maximale | −28,2 | −15,5 |
| Dérapage dans la rafale | −22,9 | −10,5 |
| Rafale, souffle, appui et arrêt simultanés | −20,1 | −2,8 |
| Sourdine après 280 ms, avec commandes de pas et de piolet | < −100 | < −100 |

Le dernier cas de superposition est volontairement sévère. Sur les deux essais complets, la plus haute crête relevée est de −2,6 dBFS. La capture de jeu de 21,36 s mesure −26,0 LUFS intégrés et −4,7 dBTP après enregistrement par Chrome et export WAV. Aucun écrêtage observé dans ces passages.

## Fichiers et vérifications

Les effets proviennent de prises générées avec Sound. Les appuis, impacts et respirations ont été découpés, filtrés et équilibrés. La banque de pas contient une couche d’appui grave. Le piolet associe un coup dans la neige et un bref contact d’acier. Les quatre WAV locaux occupent 1,90 Mo, soit 9,31 Mo de PCM une fois décodés à 48 kHz. La lecture n’exige aucun service externe.

| Fichier | Contenu | Format |
|---|---|---|
| `assets/audio/steps.wav` | 8 appuis sur la trace et 6 dans la poudreuse | Mono, 32 kHz, 7 s |
| `assets/audio/ice.wav` | 4 impacts et un dérapage | Mono, 32 kHz, 4 s |
| `assets/audio/breath.wav` | 3 respirations | Mono, 16 kHz, 7,5 s |
| `assets/audio/wind.wav` | Vent en boucle | Stéréo, 16 kHz, 15 s |

Avec le serveur et les dépendances indiqués dans le [README](../README.md), les commandes suivantes permettent de refaire les contrôles.

- `node qa/audio.cjs` vérifie les WAV décodés, le raccord du vent, les niveaux, la direction des rafales, 100 rotations de chaque famille, le silence, la suspension réelle du contexte audio, une perte de focus simulée, le retour au jeu, le stockage bloqué et le redémarrage. Les mesures vont dans `output/audio/measurements.json`.
- `node qa/inputs.cjs` vérifie les appuis alternés et le déclenchement unique du piolet au clavier et en émulation tactile, puis la touche M au clavier.
- `node qa/traverse.cjs` valide la traversée de 620 m et les cinq relais sans Web Audio. Ce trajet accéléré ne constitue pas une écoute complète de la montée.

Les contrôles sonores portent sur la sortie numérique du navigateur. Safari, les haut-parleurs d’un téléphone, les écouteurs Bluetooth et une manette physique restent à vérifier. Si le décodage n’est toujours pas terminé 90 ms après un contact, le jeu abandonne ce son pour éviter un appui en retard sur un réseau lent.
