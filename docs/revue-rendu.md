# ARÊTE · Revue du rendu du 23 décembre 2026

Cette version locale reprend le sentier encaissé et le temps dégagé de la [V2](https://github.com/lgcarrier/arete-climb/commit/843be6481a2287de576832dc283b2c35a32e085f). Elle conserve l’ombre du grimpeur de la [V3](https://github.com/lgcarrier/arete-climb/commit/f035c69cecab2abbbb7515ba556df523358ef661), point de départ du travail. Le parcours garde ses cinq relais, son sommet et ses commandes.

## Comparaison visuelle

Les dix captures fournies ont servi de références visuelles. Les vues 2 et 5 montrent la trace continue dans une arête entourée de hauts massifs. Les vues 3 et 6 montrent les pointes des crampons à l’ombre. Les autres montrent la traversée, le gant et la pointe du piolet dans une neige éclairée de côté. Les commandes du lecteur vidéo ne font pas partie de la scène. Aucune capture fournie ne sert de décor dans le jeu.

Les fichiers de comparaison sont locaux, sous `output/playwright/`, hors Git. Ouvrir `comparatif.html` dans ce dossier pour déplacer la séparation entre la version actuelle et chaque référence Git. Les trois vues correspondent au même emplacement sur le parcours, à 40 m, avec les mêmes angles relatifs au sentier. L’altitude géométrique et la position exacte de l’œil varient avec le relief et la flexion du grimpeur. La case de champ de vision identique permet de comparer à 68° plutôt qu’aux angles par défaut de 68° et 54°.

| Vue | Observation initiale | Correction vérifiée | Limite visible |
| --- | --- | --- | --- |
| Arête et départ | Les grands cônes et les flocons de la V3 recouvrent la trace. La première variante laisse une surface brune lisse au-dessus du flanc droit. | Chenal de neige compactée, corniches, éclairage latéral, roches fendues sur les flancs, titre en bas à gauche. Voir `final/ridge.png` et `inputs/keyboard-intro.png`. | La trace reste plus régulière et plus étroite par endroits que sur les références. |
| Piolet | La main tient le manche plus bas dans les versions précédentes. Le premier cadrage portrait coupe le gant. | Prise à la tête, lame dentée et panne ajourée, pointe fixée au relief, regard ajusté à la largeur de l’écran. Voir `final/plant.png`, `final/traverse.png` et `inputs/touch-hold.png`. | Les plis et les articulations du gant restent simplifiés en gros plan. |
| Bottes | Le piolet masquait les pieds et une sangle semblait détachée de la guêtre. | Le bras passe sur le côté. La sangle est resserrée, le talon et l’avant-pied suivent la pente. Voir `final/boots.png` et `final/shade.png`. | Les contacts ponctuels ne simulent pas la déformation complète du manteau neigeux. |
| Vues latérale et arrière | Coupure verticale dans le massif, lisière rectangulaire du glacier, roche sans base visible. | Raccord du panorama sur une crête irrégulière, brume au fond de la vallée, profondeur des dalles augmentée. Voir `final/back.png` et `final/40_1.17_0.35.png`. | Les lointains sont panoramiques. Certains raccords et la transition vers le maillage simplifié restent perceptibles. |

Deux revues visuelles indépendantes par le même agent ont porté sur les captures intermédiaires. Après les corrections, les vues touchées ont été reprises et inspectées. La comparaison est qualitative. La parité photoréaliste avec les images de référence reste à évaluer en jeu par une personne.

## Vérifications

Le serveur HTTP local sert les mêmes fichiers statiques que le projet. La commande de lancement figure dans le [README](../README.md). Le serveur de vérification sur le port 8630 utilisait HTTP/1.1 avec une file de connexions élargie après une déconnexion du serveur temporaire précédent. Aucun déploiement externe.

- **Chargement et rendu.** Chrome 159.0.8154.113 sans interface, Apple M1 Max, ANGLE Metal, WebGL 2. Aucun échec de chargement, de compilation de shader ou de script signalé lors des essais finaux. Délai observé de 1,4 à 5,1 s jusqu’aux textures prêtes et à la troisième image de la version actuelle, selon la session. État des caches non contrôlé. Mémoire non mesurée.
- **Captures fixes.** `qa/views.cjs`, graine 9213, pas de 1/60 s, exposition 0,74, MSAA 4×, ombres locales de 2 048 pixels sur la version actuelle, DPR 1. Chaque pose est placée par le banc de test. Rafales neutralisées pour les poses. Les particules et le chargement initial peuvent dépendre des images précédentes. Les fichiers `views.json` contiennent les angles, positions et réglages. L’option `FOV=68` ne s’applique qu’aux poses du banc de test.
- **Mouvement.** `arete.mp4` provient du canevas WebGL de la démonstration. 480 images à 1 440 × 810, 30 images/s, 16 s sans son. Le rendu se fait à pas fixe et couvre la marche, l’appui, les bottes et le retour du regard sur l’arête. Les mesures de fluidité ci-dessous proviennent d’exécutions distinctes en temps réel.
- **Commandes en temps réel.** `qa/inputs.cjs` a vérifié dans Chrome la marche, le maintien et le retrait du piolet, la rotation à la souris avec ancrage inchangé, le masquage des indicateurs, la sourdine, la reprise et le retour à la démonstration. Clavier et souris automatisés à 1 280 × 720. Toucher émulé à 390 × 844 avec les commandes de marche et de piolet. Voir `inputs/live.json`. Ni téléphone physique ni manette testés.
- **Ascension et échec.** `qa/traverse.cjs` utilise des événements clavier synthétiques et corrige l’équilibre dix fois par seconde. Il accélère la simulation à 120 Hz sans rendu ni audio. Départ de la démo à 40 m, redémarrage à la base, glissade arrêtée, chute et reprise au relais, cinq relais, sommet à 619,73 m, nouvelle ascension sans ancien relais. Graine 62449, 82 rafales, 130 982 pas simulés. Aucun déplacement forcé au sommet. L’ascension complète n’a pas été jouée manuellement. Le jeu n’offre pas de pause distincte de la démo.
- **Appuis.** `node qa/contacts.mjs` compare par lancer de rayons le relief calculé et le maillage détaillé sur 620 m. Pour 2 482 appuis de semelle et 1 241 points d’ancrage, l’écart absolu au 95ᵉ centile atteint respectivement 4,30 et 2,83 mm. Maximum de 13,98 et 14,25 mm. Écart maximal de 0,026 mm sur le raccord aux flancs. Mesure en position centrée, hors éclats décoratifs et déplacements latéraux.
- **Audio.** Le contexte Web Audio est passé à l’état actif. Une dérivation après le compresseur a fourni un signal RMS de 0,0187 au clavier et 0,0191 au toucher pendant l’appui. Sortie de Chrome en sourdine. Aucune écoute ni validation physique de la vibration.

## Mesure des images en temps réel

Chaque essai de marche utilise W, avec corrections de la balance par A et D, sur les premiers mètres de la démonstration après prise en main. Web Audio activé. Deux secondes de stabilisation suivies de dix secondes de mesure par `requestAnimationFrame`. Une exécution par ligne. Les versions utilisent leurs champs de vision de jeu respectifs. Ce sont des mesures locales de l’ensemble du rendu, sensibles au navigateur, à la charge et à la limite de rafraîchissement de 60 Hz.

| Version et résolution interne | Images | Images/s | Médiane | 95ᵉ | 99ᵉ | Intervalles > 34 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| V2 élevée · 1 440 × 810 | 442 | 44,1 | 16,7 ms | 33,4 ms | 33,4 ms | 0 |
| V3 élevée · 1 440 × 810 | 293 | 29,2 | 33,3 ms | 50,0 ms | 50,1 ms | 36 |
| Actuelle élevée · 1 440 × 810 | 600 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 |
| Actuelle automatique · 2 304 × 1 296 | 600 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 |

L’essai automatique a conservé le réglage élevé. Un autre essai à pas artificiel de 80 ms a déclenché les transitions vers les réglages moyen puis bas. Le nombre d’échantillons MSAA est passé de 4 à 2 puis à 0. Les fichiers bruts sont dans `v2/bench.json`, `v3/bench.json`, `final/bench.json` et `adaptive/live.json`.

## Provenance du décor

Le nouveau fichier [cirque.jpg](../assets/cirque.jpg) est une image originale générée avec ImageGen et encodée en JPEG. Elle complète le panorama existant. Les rochers proches, la neige, les bottes et le piolet sont construits en 3D par le jeu. Les autres cartes de surface proviennent du dépôt existant.

<details>
<summary>Consigne de génération exacte du panorama</summary>

Photorealistic-natural. Create a single very wide 2:1 high-resolution RECTILINEAR alpine landscape photograph for a panoramic environment texture in a real-time mountaineering game. Pure nature. An extraordinary, intimate view from the air at 3900 metres above a very deep glacier basin in the Mont Blanc granite massif at clear morning. No foreground whatsoever, just the view across the chasm. A huge steep striated grey-brown granite mountain wall streaked by white snow gullies rises high at the LEFT, with creamy warm sun on the upper rock and a very distinct irregular angular diagonal large shadow cutting across its halfway point. A saddle in the middle with layers of much smaller distant jagged snowy crags. On the RIGHT, spectacular vertical darker granite aiguille towers at different depths very close across the valley, rimmed by the sun with strongly contrasted crevices and deep blue-grey shadows, broken chunky hanging glaciers and white fluted snow aprons clinging to the rock, beautiful complex geology. Walls towering on both sides, asymmetric peaks rise MUCH higher on the sides than in the middle. Bottom edge a bird's eye view down at a distant blue-shadowed white alpine glacier with thin dark crevasses. The highest mountaintops are 10% from top, far peaks at center start 34% from top. Upper quarter muted medium slate blue sky with barely visible thin wisps of cirrus. Light from the right behind camera, warm ivory whites and cool desaturated slate shadow, natural colors, crystal clear contrast, tactile detailed fine texture, absolutely convincing authentic outdoor sports photograph, crisp natural focus. No foreground ridge, no trees, no person, no rope, no text, no interface, no logos, no watermark, no border, no panels, no structures. No sunset, no visible sun, no heavy fog, no saturated cyan. Horizontal landscape image.

</details>
