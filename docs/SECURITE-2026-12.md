# Sécurité Favor Help — décembre 2026 (après l'incident du 28/12)

## 1. Base de données
Exécuter `securite-favor-deux-bases.sql` (favor_db + favor_db1) dans phpMyAdmin, en root.
Il crée :
- `security_alerts`
- `security_state`
- `loyalty_payouts` (les anciennes fidélités sont reprises : un colis déjà payé ne l'est pas une 2e fois)
- `fpay_link_history`
- des déclencheurs : `audit_logs` et `security_alerts` ne peuvent être ni modifiés ni vidés (rien de moins de 180 jours ne s'efface).

## 2. Variables `.env`
| Variable | Conseil | Rôle |
|---|---|---|
| `ADMIN_2FA_MODE` | `required` (dès que le back-office gère l'écran) | Double authentification obligatoire ADMIN / SUPER_ADMIN |
| `ADMIN_2FA_ROLES` | `ADMIN,SUPER_ADMIN` | Rôles concernés |
| `OTP_DIGITS` | `6` | Longueur des codes OTP (4 = dangereux) |
| `PROXY_BLOCK_MODE` | `block` | Refus VPN / proxy / Tor |
| `PROXY_BLOCK_ONLY_PATHS` | `auth,/api/v1/security,/api/v1/audit-logs` | Blocage seulement sur la connexion et le back-office sensible (`auth` = routes de connexion) |
| `PROXY_CHECK_PROVIDER` / `PROXY_CHECK_API_KEY` | `proxycheck` + clé | Service de réputation d'IP |
| `SECURITY_ALERT_EMAILS` | vos adresses | Alertes immédiates par e-mail |
| `SECURITY_ALERT_WHATSAPP` | vos numéros (243…) | Alertes WhatsApp (modèle `WHATSAPP_NOTIF_TEMPLATE`) |
| `SECURITY_ALERT_MIN_SEVERITY` | `WARNING` | En dessous : seulement enregistrées |
| `LOYALTY_PAYOUTS_ENABLED` | `true` quand vous rouvrez | Interrupteur général de la fidélité |
| `LOYALTY_MAX_PER_SHIPMENT` | `USD:5,CDF:15000` | Plafond par colis et par bénéficiaire |
| `LOYALTY_MAX_PCT` | `20` | % maximum de l'argent réellement encaissé |
| `LOYALTY_MIN_LINK_DAYS` | `7` | Ancienneté minimale du lien F-Pay |
| `LOYALTY_ALERT_AMOUNT` | `USD:5,CDF:15000` | Alerte au-delà |
| `LOYALTY_REQUIRE_DELIVERED` / `LOYALTY_REQUIRE_PAID` | `true` | Colis livré / payé |
| `AUDIT_EXPORT_DIR` | `/var/backups/favor-audit` | Copie nocturne locale |
| `AUDIT_EXPORT_EMAILS` | une adresse hors serveur | Copie nocturne envoyée en pièce jointe |
| `DISPOSABLE_EMAIL_EXTRA_DOMAINS` | — | Domaines jetables en plus |

## 3. Front (back-office)
**Connexion** `POST /api/v1/users/signin` `{ email, password, totpCode?, setupCode? }` :
- réponse `{ twoFactorRequired: true }` → demander le code de l'application, puis renvoyer avec `totpCode` ;
- réponse `{ twoFactorSetupRequired: true, setupCodeSent: true }` → demander le code reçu par e-mail, puis renvoyer avec `setupCode` ;
- réponse `{ twoFactorSetupRequired: true, secret, otpauthUrl, qrCode }` → afficher le QR code (`qrCode` est une image data:), puis renvoyer `setupCode` + `totpCode` ;
- en cas d'erreur, `401` avec `attemptsLeft`, ou `429` après 5 codes faux.

Google / Apple sont refusés (403) pour les admins quand la 2FA est obligatoire.

**Tableau de bord** (SUPER_ADMIN), préfixe `/api/v1/security` :
- `GET overview`
- `GET alerts?type&severity&page&limit`
- `GET loyalty-payouts?status=REFUSED`
- `GET fpay-links`
- `POST admins/:id/reset-2fa`
- `POST audit-export { day }`

Le journal d'audit `/api/v1/audit-logs` est maintenant réservé au SUPER_ADMIN.

Les codes OTP ont 6 chiffres : les écrans de saisie doivent accepter 6 cases.

## 4. Routes corrigées (revue « connexion seulement »)
Ces routes étaient ouvertes sans connexion :
- `DELETE /users/:id` → SUPER_ADMIN ;
- `GET /users/get/all-users*`, `/users/service-client/*` (dont l'envoi de SMS), `POST /users/send` → ADMIN.

Ces routes étaient ouvertes à tout compte connecté et sont passées à ADMIN :
- `/users/admin/create`, `/users/:id/admin-update`, `/users/users/:id/unblock` ;
- `/company/admin*`, `/company/:id/status`, pays et villes ;
- WhatsApp `send-text` / `send-otp` et modèles ;
- pays et réseaux PawaPay, `resolve` des tentatives ;
- types de transport, réindexation des images ;
- `PATCH /shipments/admin/:id`, `/shipments/:id/prices`, `/shipments/:id/collect/admin`.

Seul un SUPER_ADMIN peut donner le rôle ADMIN. Une adresse jetable ne peut être ni admin ni dans le back-office d'une entreprise.

Il reste environ 500 routes d'écriture protégées seulement par la connexion. La plupart vérifient l'entreprise active dans le service, mais elles sont à revoir module par module (liste fournie séparément).

## 5. Périmètre F-Pay réduit (28/12/2026, soir)
- **Fidélité** : plus aucun versement de fidélité vers F-Pay pour les colis (création admin, modification admin, collecte). Les champs `loyaltyCode` restent acceptés mais ne versent plus rien. Le compte fidélité (points, code) créé à la connexion est gardé.
- **Paiement par compte F-Pay** : gardé pour les **commandes** et les **chauffeurs / taxi**. Retiré ailleurs :
  - colis (ramassage et paiement à la collecte) ;
  - publicités, petites annonces, réquisitions ;
  - réservations de véhicules, abonnements, colis logistique.

  Ces modules répondent 400 avec « Le paiement par compte F-Pay n'est plus disponible ici. Payez par Mobile Money. » ; le front doit cacher l'option F-Pay.
- **Mobile Money recopié dans F-Pay** : retiré pour les colis, publicités, annonces, réquisitions et réservations. Gardé pour les commandes et le taxi : le compte TAXI paie les retraits des chauffeurs.
- **Routes désactivées** (410) :
  - `POST /fpay/pay/mobile-money` : créditait F-Pay sans paiement réel ;
  - `POST /fpay/send` : envoyait de l'argent du compte FAVOR LOGISTIQUE à n'importe quel compte lié.
- **Parrainage des réservations de véhicules** : retiré. Le parrainage des commandes reste.
- **Liaison** `/fpay/link-user`, `link-with-token`, `unlink-user` : gardée, pour les commandes et les chauffeurs.
- Pas de SQL pour ce changement.
- **Paie RH par F-Pay** : retirée. `method = FPAY` sur le paiement d'une paie → 400 « La paie par F-Pay n'est plus disponible ». Les autres modes de paiement ne changent pas.
- **Compte fidélité** : Favor Help n'en crée plus (inscription, connexion, Google, Apple, création par un admin). Il est créé côté admin F-Pay. Un compte existant est toujours lu et renvoyé ; sans compte, `loyalty` est une liste vide.
