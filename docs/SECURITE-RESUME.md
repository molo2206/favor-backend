# Favor Help — résumé des changements de sécurité (28/12/2026)

Détails : `docs/SECURITE-2026-12.md`, `docs/INVITATIONS-COLLABORATEURS.md`, `docs/ROUTES-A-REVOIR.md`.

## 1. Connexion et comptes
- **Limite de tentatives** sur la connexion, le mot de passe oublié et la vérification des codes :
  - 20 essais par IP en 10 minutes ;
  - après 5 échecs, le compte est bloqué 15 minutes ;
  - après 5 codes faux, les codes en cours sont annulés.
- **Codes OTP** à 6 chiffres, tirés au hasard de façon sûre (`OTP_DIGITS`).
- **Double authentification** (Google Authenticator, Microsoft Authenticator, Authy) pour ADMIN et SUPER_ADMIN (`ADMIN_2FA_MODE=required`) :
  - première activation : code e-mail, puis QR code, puis code de l'application ;
  - un même code n'est accepté qu'une fois ;
  - 5 codes faux bloquent 15 minutes ;
  - connexion Google / Apple refusée aux admins ;
  - réinitialisation par un SUPER_ADMIN.

  L'ancienne 2FA est corrigée : elle acceptait des codes vieux de 30 minutes et renvoyait le code valide.
- **Adresses e-mail jetables** (yopmail…) refusées pour les admins et le back-office des entreprises.
- **Rôles** :
  - seul un SUPER_ADMIN donne le rôle ADMIN ;
  - le changement de rôle et l'activation/désactivation d'un compte sont réservés au SUPER_ADMIN ;
  - un collaborateur sans rôle ADMIN ne modifie ni ne débloque jamais un compte administrateur.

## 2. Collaborateurs : invitations par e-mail (comme GitHub)
- Plus d'ajout direct : l'invité reçoit un e-mail Accepter / Refuser. Il crée son compte s'il n'en a pas. Le lien est à usage unique et valable 7 jours.
- L'acceptation ne passe plus le compte ADMIN : l'accès vient des **permissions d'entreprise**.
- `POST /company/assign` est désactivé. `POST /company/admin/permissions` ne modifie que les membres existants, et seulement par le propriétaire ou un SUPER_ADMIN.
- Les routes du back-office (colis admin, prix, collecte, utilisateurs, service client) acceptent le rôle ADMIN **ou** la permission d'entreprise :
  - un colis doit concerner l'entreprise du collaborateur ;
  - les routes de toute la plateforme sont réservées aux entreprises listées dans `PLATFORM_COMPANY_IDS`.

## 3. Routes fermées
- **Ouvertes sans connexion**, maintenant réservées :
  - suppression d'un compte → SUPER_ADMIN ;
  - liste de tous les utilisateurs, service client (dont l'envoi de SMS), e-mail de test → ADMIN ou permission.
- **Ouvertes à tout compte connecté**, maintenant ADMIN ou permission :
  - création et modification d'utilisateurs, déblocage ;
  - entreprises admin, statut d'entreprise, pays, villes ;
  - WhatsApp, PawaPay ;
  - types de transport, réindexation des images ;
  - colis admin.
- **Journal d'audit** réservé au SUPER_ADMIN.
- Environ 475 routes d'écriture restent protégées seulement par la connexion : liste dans `ROUTES-A-REVOIR.md`.
- ⚠️ Le garde existant `CompanyPermissionsGuard` ne vérifie rien (il lit une mauvaise clé de métadonnées) : il est à corriger.

## 4. Argent et F-Pay
- Fidélité : plus aucun versement vers F-Pay. Le compte fidélité n'est plus créé par Favor Help, il est créé côté admin F-Pay.
- Paiement par compte F-Pay gardé seulement pour les **commandes** et les **chauffeurs**. La recopie des paiements Mobile Money dans F-Pay est gardée seulement pour ces deux cas.
- Retirés : le parrainage des réservations et la paie RH par F-Pay.
- Routes désactivées :
  - `POST /fpay/pay/mobile-money` : créditait F-Pay sans paiement réel ;
  - `POST /fpay/send` : envoyait de l'argent du compte FAVOR LOGISTIQUE à n'importe qui.
- Chaque liaison et déliaison F-Pay est enregistrée, avec une alerte quand le compte lié change.

## 5. Réseau
- Refus des VPN, proxys et Tor : `PROXY_BLOCK_MODE=block`, limité à `PROXY_BLOCK_ONLY_PATHS` (ex. `auth,/api/v1/security,/api/v1/audit-logs`).
- À faire sur le serveur : ligne Apache `X-Real-IP` (adresse réelle du visiteur), ufw déjà actif.

## 6. Surveillance
- **Alertes immédiates** par e-mail (`SECURITY_ALERT_EMAILS`) et WhatsApp (`SECURITY_ALERT_WHATSAPP`) :
  - nouveau compte ADMIN, même créé directement en base ;
  - rafale de connexions, compte bloqué ;
  - codes 2FA faux, admin avec adresse jetable ;
  - changement de liaison F-Pay ;
  - invitation acceptée ;
  - journal d'audit vide.
- **Tableau de bord SUPER_ADMIN** : `/api/v1/security` (alertes, admins avec l'état de leur 2FA, liaisons F-Pay, réinitialisation de la 2FA).
- **Journal d'audit protégé** :
  - modification interdite en base, et effacement interdit pour les entrées de moins de 180 jours ;
  - copie chaque nuit, compressée avec son empreinte SHA-256, gardée sur le serveur (`AUDIT_EXPORT_DIR`) et envoyée hors du serveur (`AUDIT_EXPORT_EMAILS`).

## 7. À exécuter / régler
1. SQL (phpMyAdmin, root) :
   - `securite-favor-deux-bases.sql`
   - `invitations-collaborateurs-deux-bases.sql`
   - `incident-20261228-neutraliser-favor_db.sql`, s'il n'est pas encore passé
2. `.env` :
   - `SECURITY_ALERT_EMAILS`, `SECURITY_ALERT_WHATSAPP`
   - `PROXY_BLOCK_MODE=block`, `PROXY_BLOCK_ONLY_PATHS`, `PROXY_CHECK_API_KEY`
   - `AUDIT_EXPORT_EMAILS`
   - `INVITATION_URL`, `PLATFORM_COMPANY_IDS`
   - `PERM_*_RESOURCES` si les noms de vos ressources diffèrent des valeurs par défaut
   - `OTP_DIGITS=6`
   - `ADMIN_2FA_MODE=required`, une fois le back-office déployé
3. Serveur : ligne Apache `X-Real-IP`.
4. Changer :
   - les mots de passe et `JWT_SECRET` ;
   - les clés F-Pay ;
   - le mot de passe par défaut des comptes créés par un admin (`FavorHelp@2025`).

## 8. Liaison F-Pay (28/12/2026, soir)
- `POST /fpay/link-user` (rappel de F-Pay, sans connexion) permettait à **n'importe qui** de lier n'importe quel compte Favor à son propre compte F-Pay, et de détourner par exemple les retraits d'un chauffeur. Il est maintenant accepté seulement :
  - avec l'en-tête secret `x-fpay-link-secret`, égal à `FPAY_LINK_CALLBACK_SECRET` (la même valeur dans le `.env` de F-Pay) ;
  - pour un utilisateur qui a lancé la liaison depuis Favor Help, connecté, dans les 15 dernières minutes (`FPAY_LINK_PENDING_MINUTES`).
- La liaison par jeton ne se fait plus « en local » quand F-Pay ne confirme pas le jeton : un faux jeton était accepté (`FPAY_LINK_ALLOW_LOCAL=true` rétablit l'ancien comportement, déconseillé).

## 9. Double authentification selon l'application (28/12/2026, soir)
- La 2FA ne dépend plus du rôle mais de l'**application** (en-tête `x-platform`). Avec `ADMIN_2FA_MODE=required` et `ADMIN_2FA_PLATFORMS=group,admin` (défaut), **tout compte** qui se connecte au back-office Group ou Help doit la passer, quel que soit son rôle (collaborateurs invités compris).
- Sur ces applications, la connexion Google / Apple est refusée et les adresses e-mail jetables sont interdites.
- Les applications mobiles (`mobile`, `ios`, `android`, `driver`, `seller`) et le site `web` ne la demandent pas.
- `ADMIN_2FA_ROLES` (vide par défaut) exige en plus la 2FA pour certains rôles sur **toutes** les applications. Conseil : `ADMIN_2FA_ROLES=ADMIN,SUPER_ADMIN`. Sinon, un mot de passe admin volé peut se connecter en annonçant `x-platform: mobile`, et le jeton obtenu ouvre les mêmes routes.

## 10. Failles fermées le 28/12/2026 (soir)

### 10.1 Connexion Google / Apple vérifiée par le serveur
- `POST /users/google-login` : l'app envoie **`idToken`** (jeton Google). Le serveur vérifie la signature (clés Google), l'émetteur, l'audience (`GOOGLE_CLIENT_IDS`), l'expiration et `email_verified`, puis utilise **l'e-mail du jeton**. Un e-mail envoyé différent du jeton → 401.
- `POST /users/apple-login` : l'app envoie **`identityToken`** (jeton Apple). Vérifié avec les clés Apple et `APPLE_CLIENT_IDS` ; l'identifiant utilisé est le `sub` du jeton.
- `SOCIAL_LOGIN_TOKEN_MODE=required` (défaut) : sans jeton → 401 « Mettez à jour l'application ».
  `compat` (transition) : sans jeton, accepté seulement pour un simple compte client (rôle CUSTOMER, aucune entreprise, pas de F-Pay lié), jamais sur group / admin / driver / seller. Chaque refus crée l'alerte `SOCIAL_LOGIN_NO_TOKEN_REFUSED`.
- Fichier : `security/social-token-verifier.ts` (jwks-rsa + jsonwebtoken, déjà dans le projet).

### 10.2 La 2FA ne se contourne plus
- Le jeton contient maintenant `plt` (application d'origine) et `mfa` (vrai seulement si la connexion a passé la 2FA). Le renouvellement garde la valeur d'origine ; le changement d'entreprise la recopie.
- `CurrentUserMiddleware`, quand `ADMIN_2FA_MODE=required` :
  - requête du back-office (`x-platform` dans `ADMIN_2FA_PLATFORMS`) avec un jeton sans 2FA → **401 `TWO_FACTOR_REQUIRED`** (sauf signin, refresh-token, google-login, apple-login, logout) ;
  - ailleurs, un jeton sans 2FA perd les droits des rôles `ADMIN_RIGHTS_REQUIRE_2FA_ROLES` (défaut ADMIN,SUPER_ADMIN) : le compte est traité comme CUSTOMER sur la requête.
- Le rôle est relu en base à chaque requête (un rôle retiré prend effet tout de suite).
- `AdminOrCompanyPermissionGuard` : les droits d'entreprise exigent aussi un jeton 2FA.
- Conséquence : un ADMIN connecté sur l'app mobile (avec mot de passe, Google ou Apple) n'a plus aucun droit d'administration.

### 10.3 Routes qui étaient ouvertes
| Route | Maintenant |
|---|---|
| `operations` (tout) | ADMIN / SUPER_ADMIN ; `user/:userId` et `balance/:userId` : soi-même ou admin |
| `pricings`, `service-zones` POST/PATCH/DELETE | ADMIN / SUPER_ADMIN (lecture inchangée) |
| `files` upload | compte connecté ; DELETE : ADMIN / SUPER_ADMIN |
| `roles` DELETE, `type-companies` DELETE | ADMIN / SUPER_ADMIN |
| `taux-company` GET :id | compte connecté ; PATCH / DELETE : seulement un taux de son entreprise active (SUPER_ADMIN : tous) |

### 10.4 @AuthorizeRoles appliqué partout
`AuthorizeGuard` est enregistré en garde global (`APP_GUARD`) et lit la méthode et le contrôleur.
- liste avec CUSTOMER → tout compte connecté (comme avant, rien ne casse pour clients, chauffeurs, vendeurs) ;
- liste d'administration (ADMIN / SUPER_ADMIN sans CUSTOMER) → rôle obligatoire, SUPER_ADMIN passe toujours ;
- autre liste (ex. DELIVER seul) → inchangé ;
- route `@AllowCompanyPermission` → laissée à `AdminOrCompanyPermissionGuard`.
Routes désormais réellement protégées : company/transactions (création, modification, statut, payé, suppression), bookings (liste, suppression), roles, platforms, category, type-companies, app-setting, services (statut, suppression, prestataires), travel (statut, liste, suppression).

### 10.5 Liaison F-Pay
Sans `FPAY_LINK_CALLBACK_SECRET`, le rappel de liaison est maintenant **refusé** (503). `FPAY_LINK_ALLOW_NO_SECRET=true` le réautorise temporairement. Le corps du rappel n'est plus écrit dans les journaux.

### 10.6 Nouvelles clés .env
```
GOOGLE_CLIENT_IDS=<id client Android>,<id client iOS>,<id client Web>
APPLE_CLIENT_IDS=<bundle id iOS>,<service id web>
SOCIAL_LOGIN_TOKEN_MODE=required
ADMIN_RIGHTS_REQUIRE_2FA_ROLES=ADMIN,SUPER_ADMIN
FPAY_LINK_CALLBACK_SECRET=<même valeur que côté F-Pay>
```

### 10.7 Applications à adapter
- favor_mobile, favorSeller, favor_web : ajouter `idToken` (Google) au corps de `google-login`, `identityToken` (Apple) au corps de `apple-login`. Les autres champs ne changent pas.
- Back-offices Group et Help : sur une réponse 401 avec `code = TWO_FACTOR_REQUIRED`, vider la session et renvoyer à l'écran de connexion.

## 11. Compte F-Pay LOGISTIQUE retiré (29/12/2026)
- Favor Help n'utilise plus `FPAY_API_KEY_LOGISTIC` (plus exigée au démarrage, retirée des paramètres système avec `FPAY_SHIPMENT_ACCOUNT`).
- `makeSend` et `makeSendFavorhelp` (envois payés par LOGISTIQUE) renvoient 410.
- **Taxi** : avant, la course payée « par F-Pay » était payée par le compte LOGISTIQUE et le client n'était jamais débité. Maintenant le client paie avec son propre F-Pay (`access_token`) via `api/external/pay`, l'argent arrive sur le compte TAXI (`FAVOR_API_TAXI`, permission « pay » nécessaire côté F-Pay).
- Côté F-Pay : la route `api/external/send/taxi` renvoie 410 (`SEND_TAXI_ROUTE_ENABLED=true` la rouvre) ; SQL `fpay-retrait-logistique-wallet_db_f_pay.sql` : clés LOGISTIQUE désactivées, « pay » ajoutée à la clé TAXI.

## 12. Compléments du 29/12/2026
- **2FA selon la route** (plus seulement l'en-tête `x-platform`) : sur les routes du back-office
  (`backoffice/*` dont la comptabilité, `hr`, `payroll`, `commercial`, `positions`, `service-client`, `agency`,
  `ticketing`, `transfers`, `message-logs`, `ads/admin`, `security`, `audit`), un compte ADMIN / SUPER_ADMIN
  ou membre d'une entreprise doit avoir un jeton passé par la 2FA, sinon 401 `TWO_FACTOR_REQUIRED`.
  Exceptions clients : `POST service-client/tickets|complaints` et `GET service-client/tickets|complaints/me`.
  `BACKOFFICE_2FA_PATHS` remplace la liste des préfixes si besoin.
- **Mode compat Google/Apple** : en plus du rôle, un compte qui a des courses comme chauffeur, un véhicule,
  un profil chauffeur, un portefeuille de gains ou des retraits chauffeur exige le jeton.
- `jwks-rsa` est dans `package.json` et `package-lock.json` : `npm install` avant `npm run build`.

## 13. Page d'invitation et filtre VPN (29/12/2026)
- Page servie par le backend : `GET /api/v1/company/invitations/page?token=…` (même charte que les documents Word).
  Boutons Accepter / Refuser fonctionnels : création de compte (nom, téléphone, mot de passe) ou connexion
  (mot de passe + code Google Authenticator si demandé), puis bouton vers le site.
- `.env` : `INVITATION_PAGE_URL` = adresse publique de cette page ; `INVITATION_REDIRECT_URL` = site après l'action
  (test `http://localhost:3001/`, prod `https://www.favorhelp.com/`).
- E-mail d'invitation au même style (bandeau bleu, encadré, pied de page).
- Filtre VPN / proxy : désactivé par défaut (`PROXY_BLOCK_MODE` absent = off) ; `log` ou `block` pour le réactiver.

## 14. Contrôle des droits d'entreprise réparé (29/12/2026)
- `CompanyPermissionsGuard` lisait la mauvaise clé ('permission_required' au lieu de 'permissions') et `request.user`
  (jamais rempli) : il laissait passer tout membre d'une entreprise sur 163 routes. Corrigé : lit `permissions`
  (objet ou tableau) et l'ancienne clé, utilise `request.currentUser`, vérifie le droit dans `company_has_user_resource`
  (nom de ressource, branche active ou sans branche, can_manage = tout). Propriétaire et ADMIN/SUPER_ADMIN passent.
  `COMPANY_PERMISSIONS_MODE=warn` : refus seulement journalisés (transition). `COMPANY_PERMISSIONS_BYPASS_ROLES` modifiable.
- `delivery/pickups/:id/assign` : celui qui attribue doit avoir PICKUP can_manage sur une branche de la ville du colis.
- 2FA exigée aussi sur : company/invitations (sauf lien, page, « mes invitations »), company/collaborators, company/admin,
  work-schedules (sauf me / check), pickup-tariffs (écriture), delivery/pickups/:id/assign|deliverers, delivery/pickups/assigned,
  delivery/orders/:id/assign. `BACKOFFICE_2FA_EXTRA_OFF=true` les désactive.

## 15. Comptabilité saisie par le comptable seulement (29/12/2026)
- Plus aucune écriture automatique : le passage toutes les 5 minutes et `POST backoffice/accounting/sync` sont arrêtés
  (`ACCOUNTING_AUTO_POSTING=true` les réactiverait, déconseillé). Les écritures automatiques déjà passées restent dans les livres.
- Saisie libre : `POST entries` (brouillon, ou `validate: true`), `PATCH entries/:id` et `DELETE entries/:id` (brouillon),
  `POST entries/:id/validate`, `POST entries/:id/reverse { reason }` (contre-passation).
- Accès : inchangés (droits ACCOUNTING donnés dans le back-office Favor Group, comme avant).

## 16. Adresses e-mail jetables refusées partout (29/12/2026)
- Inscription (`users/signup`), changement d'e-mail (`users/me/email`), création et modification d'un compte par l'admin
  (tous rôles), invitations : une adresse jetable (yopmail, mailinator, guerrillamail et sa famille, temp-mail…) est refusée.
- Liste élargie dans `security/disposable-email.util.ts` ; `DISPOSABLE_EMAIL_EXTRA_DOMAINS` pour en ajouter sans redéployer.

## 17. Applications mobiles sans 2FA (29/12/2026 13:50)

- La 2FA n'est demandée qu'aux plateformes `admin` et `group` : `.env` → `ADMIN_2FA_ROLES=` (vide), `ADMIN_2FA_PLATFORMS=group,admin`.
- Les comptes ADMIN sur `x-platform: mobile` se connectent sans code. Pour qu'ils gardent leurs droits ADMIN sur mobile : `ADMIN_RIGHTS_REQUIRE_2FA_ROLES=` (vide).
- Garde-fou dans le code : les routes du back-office (RH, paie, comptabilité, commercial, sécurité, audit…) et les routes sensibles exigent TOUJOURS un jeton passé par la 2FA pour un compte ADMIN / SUPER_ADMIN ou un membre d'entreprise, quel que soit `x-platform`.
- `package.json` : ajout de `keyv` (dépendance de `@nestjs/cache-manager`, non installée avec `legacy-peer-deps`).

## 18. Pause temporaire de la 2FA sur le back-office Group (29/12/2026 14:45)

- `.env` : `ADMIN_2FA_PAUSED_PLATFORMS=group` → sur `x-platform: group`, aucun code à la connexion ; routes du back-office, routes sensibles et droits d'entreprise accessibles sans 2FA, si le jeton a été obtenu sur `group` et est utilisé par `group`.
- Le back-office Help (`admin`) garde la 2FA.
- Pour remettre la 2FA : supprimer la ligne `ADMIN_2FA_PAUSED_PLATFORMS` puis `pm2 restart … --update-env`. Aucun déploiement nécessaire.
- Risque pendant la pause : un mot de passe volé suffit pour entrer dans le back-office Group. Pause à garder la plus courte possible.

## 19. Seuls les sites de la liste passent (29/12/2026 15:40)

- `CORS_MODE=enforce` + `CORS_ALLOWED_ORIGINS=<liste>` : un navigateur sur un site hors liste reçoit 403 `ORIGIN_NOT_ALLOWED`.
- La liste par défaut ne contient plus aucun `localhost` (à ajouter dans `CORS_ALLOWED_ORIGINS` en TEST seulement).
- `ORIGIN_STRICT_MODE=block` : une requête SANS Origin qui se présente comme un site web (`x-platform` admin, group ou web) reçoit 403 `ORIGIN_REQUIRED` (ex. front local qui appelle l'API depuis son serveur). `warn` : journal `[ORIGIN-STRICT]` seulement.
- Toujours acceptés : applications mobiles (x-platform mobile, seller… ou absent), `ORIGIN_STRICT_EXCLUDE_PATHS` (défaut pawapay/callback, fpay/link-user), `ORIGIN_STRICT_ALLOW_IPS` (défaut 127.0.0.1).
- Un front web rendu côté serveur (Next.js SSR/server actions) qui appelle l'API sans Origin sera refusé : il doit appeler l'API depuis le navigateur.

## 20. Application cliente qui envoie x-platform « admin » (30/12/2026 05:40)

- Constat : l'application cliente Favor Help (Android okhttp, iPhone « favor_help/37 ») envoie `x-platform: admin`. Effets : demande de 2FA du back-office à la connexion des clients, refus Google / Apple sans jeton, refus ORIGIN_STRICT. 60 sessions « admin » de clients jusqu'au 28/12 12:52, plus aucune ensuite.
- Correction (security/native-app.util.ts) : requête SANS Origin, User-Agent d'application native (`NATIVE_APP_UA_REGEX`, défaut okhttp|CFNetwork|Dalvik|Dart/|favor_help), x-platform admin (`NATIVE_APP_PLATFORMS`, défaut admin), compte non ADMIN/SUPER_ADMIN → traitée comme `mobile`. L'application mobile Group (x-platform group) n'est PAS convertie : elle passe par `ADMIN_2FA_PAUSED_PLATFORMS=group` ; ORIGIN_STRICT ne la bloque pas (User-Agent natif) (connexion, Google/Apple, middleware, ORIGIN_STRICT).
- L'entreprise active et les jetons de notification gardent la valeur envoyée par l'application.
- Inchangé : navigateurs (Origin + Mozilla), comptes ADMIN/SUPER_ADMIN, routes du back-office et sensibles (2FA par route).
- `NATIVE_APP_PLATFORM_FIX=off` désactive la correction. À retirer quand l'application enverra `x-platform: mobile`.

## 21. Routes sensibles sans 2FA sur les applications mobiles (30/12/2026 14:15)

- Sur `x-platform` mobile, seller, driver (`MOBILE_APP_PLATFORMS`), les routes sensibles (company/collaborators, company/invitations, work-schedules, pickup-tariffs, affectations…) passent sans 2FA pour TOUS les comptes, ADMIN et SUPER_ADMIN compris (décision du propriétaire).
- Les routes du back-office (backoffice, hr, payroll, commercial, positions, service-client, agency, ticketing, transfers, message-logs, ads/admin, security, audit) gardent la 2FA pour les ADMIN et les membres d'entreprise.
- Risque accepté : un mot de passe ADMIN volé suffit, via x-platform seller, pour gérer collaborateurs et invitations. Chaque passage d'un ADMIN / SUPER_ADMIN est écrit au journal PM2 : `[MOBILE-SENSIBLE]`.

## 22. WhatsApp de création d'envoi pour tous les clients (30/12/2026 20:05)

- Le WhatsApp « shipment_created » (lien de la facture) part maintenant aussi aux clients qui n'ont jamais ouvert l'application.
- `WHATSAPP_SHIPMENT_REQUIRE_SESSION=true` remet l'ancienne règle.
- Rappel : `SHIPMENT_TRACKING_URL` doit être rempli dans le `.env` (PROD : `https://www.favorhelp.com/livraison/i.`), sinon aucun WhatsApp ne part (note « Lien de facture non configuré »).

## 23. WhatsApp de suivi des colis par template (30/12/2026 20:45)

- Le WhatsApp de suivi part par le template générique `notif` (`WHATSAPP_NOTIF_TEMPLATE`), {{1}} = texte du SMS de suivi :
  « Votre colis … est …. Suivez-le sur l'app FavorHelp. Besoin d'aide ? +243976902276 ». Actif par défaut dès que `WHATSAPP_NOTIF_TEMPLATE` est défini.
- Le relais texte libre du SMS est coupé pour le suivi (pas de doublon).
- Option : `WHATSAPP_SHIPMENT_STATUS_TEMPLATE=shipment_status` (template dédié, {{1}} = colis, {{2}} = statut) remplace `notif`.
- `WHATSAPP_TRACKING_WHATSAPP=off` désactive. `WHATSAPP_TRACKING_STATUSES` : statuts ou types d'étape (vide = tous, comme le SMS).
- Respecte `whatsappEnabled` du client ; indépendant du quota SMS. Échec Meta → journal `[LTA] WhatsApp de suivi refusé`.
- 21:10 : texte du SMS / WhatsApp de suivi corrigé (5 langues) : « Suivi du colis {{trackingNumber}} : {{status}}. … » (avant : « Votre colis … est a quitté … »).

## 24. Produits filtrés par la ville de la branche (31/12/2026 00:40)

- GET /products : un ADMIN (ou tout membre) ne voit que les produits des entreprises de la ville de sa branche active, même avec la permission « gérer ».
- Voient tout : SUPER_ADMIN et les membres transversaux (`user_has_company.isCrossBranch = 1`).
- Sans branche active, ou branche sans ville : refus avec message.

## 25. Modification d'une commande en attente (31/12/2026 11:10)

- `PATCH /orders/:id/edit` (client, sa commande) et `PATCH /orders/:id/edit-by-manager` (gestionnaire, motif obligatoire) ; `GET /orders/:id/edit-history`.
- Seulement si la commande est `PENDING` et non payée. Quantité, retrait, ajout d'articles de n'importe quelle boutique (client et gestionnaire ; une nouvelle boutique crée sa sous-commande), adresse.
- Recalcul : sous-commandes (une vide est supprimée), total articles, total général ; groupes d'expédition recalculés (entreprises déjà choisies gardées). Autre ville de livraison → frais de livraison remis à 0 et `readyToPay` à faux.
- Gestionnaire : SUPER_ADMIN, ou « modifier » / « gérer » sur ORDERS_SHOP / ORDERS_RESTAURANT / ORDERS_MARKET / ORDERS_CAR.
- Historique : table `order_edit_history` (SQL : db/sql/2026_12_31_order_edit_history.sql). Notifications : client (si gestionnaire), vendeurs, équipe de la ville.

## 26. Note pour le restaurant et programme de repas de la semaine (31/12/2026 13:00)

- Note client `customerNote` (500 car.) sur la commande et sur chaque article (`POST /orders`, `PATCH /orders/:id/edit`), recopiée sur la ligne du vendeur ; ajoutée à la notification du restaurant (« ⚠️ Note : … »). Facultative : les anciennes applications continuent de marcher.
- Programme de repas (`/meal-plans`) : le client programme jour, heure, restaurant, plats, note. Notification la veille à 19 h, heure limite le jour même à 9 h (ou 1 h avant le repas), rappel 1 h avant l'heure limite. Confirmer = vraie commande Restaurant créée et payée ce jour-là ; pas de réponse = repas annulé. Modifiable, refusable et confirmable jusqu'à l'heure limite. Option « répéter chaque semaine ». Prévision pour le restaurant : `GET /meal-plans/restaurant/:companyId/forecast`.
- SQL : db/sql/2026_12_31_restaurant_note_meal_plan.sql. Réglages facultatifs : MEAL_PLAN_ENABLED, MEAL_PLAN_NOTIFY_HOUR, MEAL_PLAN_DEADLINE_HOUR, MEAL_PLAN_MIN_LEAD_MINUTES, MEAL_PLAN_REMINDER_MINUTES, MEAL_PLAN_MAX_DAYS_AHEAD, MEAL_PLAN_UTC_OFFSET.
- 13:40 : messages du programme de repas et libellé « ⚠️ Note » du restaurant traduits en 5 langues (fr, en, es, sw, ar) : fichiers locales/<langue>/meal_plan.json et clé order.push_shop_customer_note. Langue = celle du profil du client (preferredLanguage).

## 27. Invitation d'un SUPER_ADMIN (01/01/2027 02:10)

- Un SUPER_ADMIN peut maintenant être invité comme collaborateur d'une entreprise. Il doit accepter lui-même ; son rôle ne change pas.
- Chaque invitation d'un SUPER_ADMIN lève une alerte WARNING `SUPER_ADMIN_INVITED` ; son acceptation passe `COMPANY_INVITATION_ACCEPTED` en WARNING.
- 02:40 : une invitation envoyée par un SUPER_ADMIN applique les droits choisis tels quels (plafond « none ») ; les ressources manquantes sont ajoutées à l'entreprise. Une invitation envoyée par un propriétaire reste limitée à ses propres droits.

## 28. Liste des shipments : des plus récents aux plus anciens (01/01/2027 11:35)

- `GET /shipment/all/by-agent` : trié par date de création (avant : date de collecte, les nouveaux non collectés tombaient à la fin).
- `GET /shipment` : ordre stable entre les pages (date de création puis id). `GET /shipment/my` et `all/without-lta` étaient déjà du plus récent au plus ancien.
