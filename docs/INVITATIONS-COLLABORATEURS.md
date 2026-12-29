# Invitations des collaborateurs (comme GitHub)

## Mise en place
1. Exécuter `invitations-collaborateurs-deux-bases.sql` (favor_db + favor_db1).
2. Dans le `.env` :
   - `INVITATION_URL` : adresse de la page du back-office qui ouvre le lien, ex. `https://admin.favorhelp.com/invitation`. À défaut, `${FRONTEND_URL}/invitation` est utilisé.
   - `INVITATION_TTL_DAYS=7` : durée de validité du lien.
   - `INVITATION_DAILY_LIMIT=30` : invitations par entreprise et par jour.

## Fonctionnement
- **Plus d'ajout direct** :
  - `POST /company/admin/assign-user` envoie maintenant une invitation (mêmes champs : `email`, `branchId`, `resources`) ;
  - `POST /company/assign` répond 410 ;
  - `POST /company/admin/permissions` ne modifie que les permissions d'un membre existant, et seulement par le propriétaire ou un SUPER_ADMIN.
- **Le rôle du compte ne change plus** à l'acceptation : il ne devient pas ADMIN.
- **Lien reçu par e-mail** : `INVITATION_URL?token=…&action=accept` (ou `action=decline`). Le jeton est à usage unique, stocké haché, et un renvoi annule l'ancien lien.

## Routes (préfixe `/api/v1/company`)
| Route | Qui | Rôle |
|---|---|---|
| `POST invitations` ou `POST admin/assign-user` | propriétaire / SUPER_ADMIN | Inviter `{ email, branchId?, resources? }` |
| `GET invitations?status=` | propriétaire / SUPER_ADMIN | Liste (PENDING, ACCEPTED, DECLINED, REVOKED, EXPIRED) |
| `POST invitations/:id/resend` | propriétaire / SUPER_ADMIN | Nouveau lien, nouvel e-mail |
| `DELETE invitations/:id` | propriétaire / SUPER_ADMIN | Annuler |
| `GET invitations/me` | connecté | Mes invitations en attente |
| `GET invitations/token/:token` | public | Aperçu : entreprise, invitant, `accountExists`, `nextStep` |
| `POST invitations/token/:token/accept` | public ou connecté | Accepter |
| `POST invitations/token/:token/decline` | public | Refuser |

## Page `/invitation` du front
1. Lire `token` et `action` dans l'URL, puis appeler `GET invitations/token/:token`.
2. Si `action=decline` → bouton « Refuser » → `POST …/decline`.
3. Si `nextStep = CREATE_ACCOUNT` → formulaire nom complet, téléphone, mot de passe (8 caractères minimum, lettres et chiffres) → `POST …/accept` avec `{ fullName, phone, password }`. Ensuite, connexion normale (`nextStep: LOGIN`).
4. Si `nextStep = LOGIN_THEN_ACCEPT` → se connecter avec l'adresse invitée, puis `POST …/accept` avec le jeton de connexion (en-tête `Authorization`). Ensuite, recharger le profil (`nextStep: REFRESH_PROFILE`).

Erreurs :
- 409 `LOGIN_REQUIRED` : un compte existe pour cette adresse, il faut se connecter ;
- 403 : l'invitation est destinée à une autre adresse ;
- 410 : invitation expirée, refusée ou annulée.

## Accès des collaborateurs (sans rôle ADMIN)
Les routes du back-office que j'avais réservées au rôle ADMIN acceptent aussi un collaborateur qui a la permission voulue dans son entreprise active, sur sa branche active (garde `AdminOrCompanyPermissionGuard`).

| Routes | Ressource (`.env`, noms séparés par des virgules) | Droit | Portée |
|---|---|---|---|
| `POST /shipments/admin` | `PERM_SHIPMENT_RESOURCES` (défaut `SHIPMENT,SHIPMENTS,LOGISTICS,COLIS,EXPEDITION`) | créer | — |
| `PATCH /shipments/admin/:id`, `PATCH /shipments/:id/prices`, `POST /shipments/:id/collect/admin` | idem | modifier | le colis doit concerner son entreprise (ramassage, expédition ou livraison) |
| `GET /users/get/all-users*` | `PERM_USERS_RESOURCES` (défaut `USERS,USER,UTILISATEURS,COLLABORATORS`) | lire | entreprises de la plateforme |
| `POST /users/admin/create` | idem | créer | entreprises de la plateforme |
| `PATCH /users/:id/admin-update`, `PATCH /users/users/:id/unblock` | idem | modifier | entreprises de la plateforme ; jamais un compte ADMIN / SUPER_ADMIN |
| `/users/service-client/*` (listes) | `PERM_SUPPORT_RESOURCES` (défaut `SUPPORT_CLIENTS,SERVICE_CLIENT,CLIENTS`) | lire | entreprises de la plateforme |
| `/users/service-client/send-sms` | idem | créer | entreprises de la plateforme |

Le droit « gérer » (`can_manage`) donne tous les droits.

**Entreprises de la plateforme** : `PLATFORM_COMPANY_IDS`, ids des entreprises de Favor séparés par des virgules (ex. Favor logistique `d88e39b7-…`). Un collaborateur d'une autre entreprise n'accède jamais à ces routes.

Les noms des ressources de votre base s'affichent avec :
```sql
SELECT `name`, `label` FROM `favor_db`.`resources` WHERE COALESCE(`deleted`, 0) = 0 ORDER BY `name`;
```
Si vos noms diffèrent des valeurs par défaut, mettez-les dans `PERM_SHIPMENT_RESOURCES`, `PERM_USERS_RESOURCES` et `PERM_SUPPORT_RESOURCES`.

Restent **réservés au rôle ADMIN** (réglages de toute la plateforme) :
- pays et villes, réseaux PawaPay ;
- modèles WhatsApp, types de transport ;
- création et statut des entreprises, réindexation des images.

Restent **réservés au SUPER_ADMIN** : changement de rôle, désactivation et suppression de comptes, journal d'audit, tableau de bord sécurité.
