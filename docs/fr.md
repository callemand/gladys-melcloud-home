# MELCloud Home

Pilotez vos climatisations Mitsubishi Electric via le cloud MELCloud Home.

## Prérequis

- Un compte **MELCloud Home** (`melcloudhome.com`) — la nouvelle plateforme
  Mitsubishi Electric. Si votre compte a été créé sur l'ancien MELCloud
  (`app.melcloud.com`), il ne fonctionnera **pas** ici : les deux plateformes
  sont distinctes.
- Vos climatisations déjà ajoutées à votre compte MELCloud Home (via
  l'application mobile MELCloud Home).

## Configuration

1. Saisissez l'**email** et le **mot de passe** de votre compte MELCloud Home.
   Ils sont stockés chiffrés par Gladys et servent uniquement à s'authentifier
   auprès de MELCloud Home.
2. Enregistrez. L'état de la connexion s'affiche directement sur cet écran.

L'état de vos unités est rafraîchi toutes les minutes ; il n'y a rien d'autre à
configurer.

## Ajouter vos appareils

Vos unités sont publiées dès que l'intégration se connecte : elles apparaissent
donc déjà dans l'écran Découverte — lancez un scan pour rafraîchir la liste.

- Les **unités air-air (climatisations)** exposent **Marche/Arrêt**, **Mode**
  (chaud / froid / déshumidification / ventilation / auto), **Température de
  consigne** et une **Température ambiante** en lecture seule, ainsi qu'une
  **Vitesse de ventilation** (auto, ou seulement les vitesses que l'unité
  possède réellement). Les unités
  équipées de volets ajoutent **Balayage vertical** et **Balayage horizontal**
  (auto, balayage ou une position fixe). Deux informations en lecture seule
  aident à diagnostiquer la liaison : le **Signal Wi-Fi** de l'adaptateur (en
  dBm, de -90 à -30 ; lu toutes les 30 minutes et daté de sa mesure ; une
  lecture ratée est retentée 2 minutes après) et le **Code d'erreur** que
  l'unité signale (« OK », ou son code d'erreur). Dans la carte « Appareils »
  d'un tableau de bord, Gladys affiche ce code sous le nom de son type,
  « Texte », et non sous son nom : c'est ce que Gladys fait pour une
  fonctionnalité qui est la seule de son type sur l'appareil.
- Les **unités air-eau (pompes à chaleur Ecodan)** exposent **Marche/Arrêt**,
  une consigne **Température zone 1** et la **Température ambiante zone 1** en
  lecture seule, un capteur **Température extérieure**, et — si un ballon d'eau
  chaude est présent — **Température eau chaude** (consigne), une **Température
  du ballon** en lecture seule et un interrupteur **Eau chaude forcée**.

Créez celles que vous souhaitez piloter. Pour un appareil déjà créé avant la
version 1.7.0, cliquez sur **Mettre à jour** dans l'écran Découverte pour lui
ajouter le signal Wi-Fi et le code d'erreur (Gladys garde alors les noms des
fonctionnalités déjà créées).

## Widget PAC MELCloud

Sur un tableau de bord, ajoutez le widget **PAC MELCloud** et choisissez une
PAC air-air. Il affiche :

- les températures de la pièce et de consigne, et leur courbe sur 24 h (le
  réglage **Graphique** du widget permet de la masquer). La légende reprend la
  pièce de l'appareil dans Gladys, par exemple « Temp. salon » et « Consigne »,
  sur une version de Gladys qui sait nommer les courbes d'un widget ;
  ailleurs, elle affiche les noms des fonctionnalités ;
- l'état : marche, mode, ventilation, balayage vertical et horizontal, et le
  signal Wi-Fi, avec une icône verte au-dessus de −67 dBm, orange jusqu'à
  −80 dBm et rouge en dessous. Quand l'unité signale une panne, une ligne
  **Erreur** rouge affiche son code ; elle n'apparaît pas sinon ;
- quatre boutons : **Allumer / Éteindre**, **−** et **+** sur la consigne (par
  0,5 °C quand la PAC le permet), et **Réglages**, qui ouvre un formulaire pour
  changer le mode, la ventilation et les deux balayages en une fois.

## Être prévenu d'une panne

Dans une scène, choisissez le déclencheur **Changement d'état de l'appareil**,
la fonctionnalité **Code d'erreur** de la PAC (« Texte » dans la liste), la
condition **différent** et la valeur `OK`. Cochez **Exécuter seulement lorsque
le seuil est passé** : la scène part une fois quand la panne apparaît, et non à
chaque relevé.

## Remarques

- Les unités air-air (climatisations) et air-eau (pompes à chaleur Ecodan) sont
  prises en charge. Les VMC double flux sont ignorées.
- Le mode de fonctionnement de zone (loi d'eau, consigne sur départ d'eau ou
  thermostat d'ambiance) n'est pas encore pilotable sur les unités air-eau.
- L'état de la connexion est affiché sur cet écran ; en cas d'échec de
  connexion, vérifiez votre email et votre mot de passe.
