import { INVITATION_LOGO_DATA_URI } from './invitation-logo';

/**
 * Page d'invitation collaborateur, servie par le backend : GET /api/v1/company/invitations/page?token=…
 * Interface inspirée de GitHub (carte centrée, avatars, bouton principal, refus discret), couleurs Favor Help
 * (#0118D8 bleu, #0A1060 bleu nuit, #EEF0FD bleu clair).
 *
 * Le jeton est lu dans l'adresse par le navigateur (jamais inséré dans le HTML par le serveur).
 *   - Refuser  → POST invitations/token/:token/decline
 *   - Accepter → sans compte : nom, téléphone, mot de passe puis POST …/accept
 *                compte existant : mot de passe (+ code 2FA) → signin, puis POST …/accept avec le jeton
 * Après l'action : bouton vers INVITATION_REDIRECT_URL.
 */
export function invitationPageHtml(apiBase: string, redirectUrl: string): string {
  const cfg = JSON.stringify({ api: apiBase, redirect: redirectUrl }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Invitation · Favor Help</title>
<style>
  :root {
    --blue:#0118D8; --blue-hover:#0012A8; --navy:#0A1060; --light:#EEF0FD; --soft:#969FEF;
    --fg:#1F2328; --muted:#59636E; --border:#D1D9E0; --canvas:#F6F8FA; --white:#FFFFFF;
    --ok:#1A7F37; --ok-bg:#DAFBE1; --err:#D1242F; --err-bg:#FFEBE9;
  }
  * { box-sizing:border-box; }
  html,body { margin:0; }
  body { font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif; font-size:14px; line-height:1.5; color:var(--fg); background:var(--canvas); min-height:100vh; display:flex; flex-direction:column; }
  header { background:var(--navy); padding:14px 24px; display:flex; align-items:center; gap:12px; }
  header .mark { background:#fff; border-radius:8px; padding:4px 8px; display:flex; }
  header .mark img { height:26px; display:block; }
  header span { color:#C9CEF7; font-size:14px; }
  main { flex:1; width:100%; max-width:560px; margin:0 auto; padding:48px 16px; }
  .avatars { display:flex; align-items:center; justify-content:center; gap:14px; margin-bottom:22px; }
  .avatar { width:72px; height:72px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:26px; font-weight:600; color:#fff; background:var(--blue); box-shadow:0 0 0 1px rgba(31,35,40,.15); overflow:hidden; }
  .avatar.company { border-radius:14px; background:var(--navy); }
  .avatar img { width:100%; height:100%; object-fit:cover; background:#fff; }
  .plus { color:var(--muted); font-size:22px; font-weight:300; }
  h1 { font-size:24px; font-weight:400; text-align:center; margin:0 0 6px; letter-spacing:-.2px; }
  h1 b { font-weight:600; }
  .lead { text-align:center; color:var(--muted); margin:0 0 24px; }
  .card { background:var(--white); border:1px solid var(--border); border-radius:12px; }
  .card + .card { margin-top:16px; }
  .card-body { padding:20px 24px; }
  .row { display:flex; justify-content:space-between; gap:12px; padding:10px 0; border-bottom:1px solid #EEF1F4; }
  .row:last-child { border-bottom:0; }
  .row span:first-child { color:var(--muted); }
  .row span:last-child { font-weight:600; text-align:right; word-break:break-all; }
  .actions { display:flex; flex-direction:column; gap:10px; margin-top:20px; }
  .btn { appearance:none; display:block; width:100%; text-align:center; border-radius:6px; padding:9px 16px; font:600 14px/20px inherit; font-family:inherit; cursor:pointer; text-decoration:none; border:1px solid transparent; transition:background .15s, border-color .15s; }
  .btn-primary { background:var(--blue); color:#fff; border-color:rgba(31,35,40,.15); }
  .btn-primary:hover { background:var(--blue-hover); }
  .btn-default { background:var(--canvas); color:var(--fg); border-color:var(--border); }
  .btn-default:hover { background:#EFF2F5; }
  .btn-danger { background:var(--canvas); color:var(--err); border-color:var(--border); }
  .btn-danger:hover { background:var(--err); color:#fff; border-color:var(--err); }
  .btn[disabled] { opacity:.6; cursor:progress; }
  .link { background:none; border:0; color:var(--blue); font:inherit; cursor:pointer; padding:0; }
  .link:hover { text-decoration:underline; }
  .note { color:var(--muted); font-size:12px; text-align:center; margin-top:16px; }
  h2 { font-size:16px; font-weight:600; margin:0 0 4px; }
  .sub { color:var(--muted); margin:0 0 16px; }
  label { display:block; font-weight:600; margin:14px 0 6px; }
  input { width:100%; padding:6px 12px; min-height:36px; font:inherit; color:var(--fg); background:#fff; border:1px solid var(--border); border-radius:6px; }
  input:focus { outline:none; border-color:var(--blue); box-shadow:0 0 0 3px rgba(1,24,216,.18); }
  .hint { color:var(--muted); font-size:12px; margin-top:4px; }
  .flash { border:1px solid; border-radius:6px; padding:12px 16px; margin-bottom:16px; }
  .flash.info { background:var(--light); border-color:var(--soft); color:var(--navy); }
  .flash.ok { background:var(--ok-bg); border-color:#4AC26B66; color:#0F5323; }
  .flash.err { background:var(--err-bg); border-color:#FF818266; color:#82071E; }
  .state { text-align:center; padding:28px 24px; }
  .state .icon { width:56px; height:56px; border-radius:50%; margin:0 auto 14px; display:flex; align-items:center; justify-content:center; font-size:28px; }
  .state.ok .icon { background:var(--ok-bg); color:var(--ok); }
  .state.err .icon { background:var(--err-bg); color:var(--err); }
  .state.neutral .icon { background:var(--light); color:var(--blue); }
  .state p { color:var(--muted); margin:6px 0 20px; }
  .skeleton { height:12px; border-radius:6px; background:linear-gradient(90deg,#EEF1F4,#F6F8FA,#EEF1F4); background-size:200% 100%; animation:sh 1.2s infinite; margin:10px auto; }
  @keyframes sh { to { background-position:-200% 0; } }
  footer { text-align:center; color:var(--muted); font-size:12px; padding:24px 16px 32px; }
  footer b { color:var(--blue); font-weight:600; }
  .hidden { display:none !important; }
</style>
</head>
<body>
<header>
  <div class="mark"><img src="${INVITATION_LOGO_DATA_URI}" alt="Favor Help"></div>
  <span>Invitation</span>
</header>

<main>
  <div id="loading">
    <div class="avatars"><div class="avatar" style="background:#EEF1F4"></div><span class="plus">+</span><div class="avatar company" style="background:#EEF1F4"></div></div>
    <div class="skeleton" style="width:70%"></div><div class="skeleton" style="width:45%"></div>
  </div>

  <div id="intro" class="hidden">
    <div class="avatars">
      <div class="avatar" id="avInviter" title=""></div>
      <span class="plus">+</span>
      <div class="avatar company" id="avCompany" title=""></div>
    </div>
    <h1 id="headline"></h1>
    <p class="lead" id="lead"></p>
  </div>

  <div id="flash"></div>

  <!-- Choix -->
  <div class="card hidden" id="cardChoice">
    <div class="card-body">
      <div class="row"><span>Adresse invitée</span><span id="email"></span></div>
      <div class="row"><span>Entreprise</span><span id="companyName"></span></div>
      <div class="row"><span>Expire le</span><span id="expires"></span></div>
      <div class="actions">
        <button class="btn btn-primary" id="btnAccept">Accepter l'invitation</button>
        <button class="btn btn-danger" id="btnDecline">Refuser</button>
      </div>
    </div>
  </div>

  <!-- Confirmation du refus -->
  <div class="card hidden" id="cardDecline">
    <div class="card-body">
      <h2>Refuser l'invitation ?</h2>
      <p class="sub">Vous ne rejoindrez pas <b id="declineCompany"></b>. L'entreprise devra vous inviter à nouveau si vous changez d'avis.</p>
      <div class="actions">
        <button class="btn btn-danger" id="btnDeclineConfirm">Oui, refuser l'invitation</button>
        <button class="btn btn-default" data-back>Annuler</button>
      </div>
    </div>
  </div>

  <!-- Création de compte -->
  <div class="card hidden" id="cardCreate">
    <div class="card-body">
      <h2>Créez votre compte Favor Help</h2>
      <p class="sub">Pour <b id="createEmail"></b>. L'invitation sera acceptée dès la création.</p>
      <form id="formCreate" autocomplete="on" novalidate>
        <label for="fullName">Nom complet</label>
        <input id="fullName" autocomplete="name" required>
        <label for="phone">Téléphone</label>
        <input id="phone" autocomplete="tel" inputmode="tel" placeholder="+243990000000" required>
        <label for="password">Mot de passe</label>
        <input id="password" type="password" autocomplete="new-password" required>
        <div class="hint">8 caractères minimum, avec des lettres et des chiffres.</div>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Créer mon compte et rejoindre</button>
          <button class="btn btn-default" type="button" data-back>Retour</button>
        </div>
      </form>
    </div>
  </div>

  <!-- Connexion -->
  <div class="card hidden" id="cardLogin">
    <div class="card-body">
      <h2>Connectez-vous pour accepter</h2>
      <p class="sub">Un compte existe déjà pour <b id="loginEmail"></b>.</p>
      <form id="formLogin" autocomplete="on" novalidate>
        <input type="email" id="lemail" autocomplete="username" class="hidden" readonly>
        <label for="lpass">Mot de passe</label>
        <input id="lpass" type="password" autocomplete="current-password" required>
        <div id="totpRow" class="hidden">
          <label for="totp">Code d'authentification</label>
          <input id="totp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456">
          <div class="hint">Ouvrez Google Authenticator et saisissez le code à 6 chiffres.</div>
        </div>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Se connecter et rejoindre</button>
          <button class="btn btn-default" type="button" data-back>Retour</button>
        </div>
      </form>
    </div>
  </div>

  <!-- Résultat -->
  <div class="card hidden" id="cardDone">
    <div class="state" id="state">
      <div class="icon" id="stateIcon"></div>
      <h2 id="stateTitle"></h2>
      <p id="stateText"></p>
      <a class="btn btn-primary" id="goApp" href="#" style="max-width:280px;margin:0 auto">Aller sur Favor Help</a>
    </div>
  </div>

  <p class="note hidden" id="note">Vous n'attendiez pas cette invitation ? Vous pouvez simplement la refuser ou ignorer ce lien.</p>
</main>

<footer><b>Favor Help</b> · Un seul écosystème pour tous vos besoins</footer>

<script>
(function () {
  var CFG = ${cfg};
  if (!CFG.api) CFG.api = location.pathname.split('/company/invitations/page')[0];
  var qs = new URLSearchParams(location.search);
  var token = qs.get('token') || '';
  var action = qs.get('action') || '';
  var inv = null;
  var $ = function (id) { return document.getElementById(id); };
  var CARDS = ['cardChoice', 'cardDecline', 'cardCreate', 'cardLogin', 'cardDone'];
  function only(id) { CARDS.forEach(function (c) { $(c).classList.toggle('hidden', c !== id); }); flash(); }
  function flash(kind, text) { var f = $('flash'); f.innerHTML = ''; if (!text) return; var d = document.createElement('div'); d.className = 'flash ' + (kind || 'info'); d.textContent = text; f.appendChild(d); }
  function busy(scope, on) { Array.prototype.forEach.call(scope.querySelectorAll('button'), function (b) { b.disabled = on; }); }
  function initials(s) { return String(s || '?').trim().split(/\\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase() || '?'; }
  function api(path, method, body, bearer) {
    var h = { 'Content-Type': 'application/json', 'lang': 'fr' };
    if (bearer) h['Authorization'] = 'Bearer ' + bearer;
    return fetch(CFG.api + path, { method: method || 'GET', headers: h, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var m = j && j.message; throw new Error(Array.isArray(m) ? m.join(' ') : (m || 'Erreur ' + r.status)); }
        return j; }); });
  }
  function done(kind, title, text) {
    $('loading').classList.add('hidden');
    $('state').className = 'state ' + kind;
    $('stateIcon').textContent = kind === 'ok' ? '\\u2713' : kind === 'err' ? '!' : '\\u2014';
    $('stateTitle').textContent = title; $('stateText').textContent = text || '';
    $('goApp').href = CFG.redirect; $('note').classList.add('hidden');
    only('cardDone');
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (b) { b.onclick = function () { only('cardChoice'); }; });

  if (!token) { done('err', 'Lien incomplet', "Ouvrez le lien reçu par e-mail en entier, ou demandez à l'entreprise de renvoyer l'invitation."); return; }

  api('/company/invitations/token/' + encodeURIComponent(token)).then(function (r) {
    inv = r.data || {};
    var company = inv.companyName || 'une entreprise';
    $('loading').classList.add('hidden'); $('intro').classList.remove('hidden');
    $('avInviter').textContent = initials(inv.inviterName || 'F'); $('avInviter').title = inv.inviterName || '';
    if (inv.companyLogo) { var im = document.createElement('img'); im.src = inv.companyLogo; im.alt = company; $('avCompany').appendChild(im); }
    else $('avCompany').textContent = initials(company);
    $('avCompany').title = company;
    var h = $('headline'); h.textContent = '';
    if (inv.inviterName) { var b1 = document.createElement('b'); b1.textContent = inv.inviterName; h.appendChild(b1); h.appendChild(document.createTextNode(' vous invite à rejoindre ')); }
    else h.appendChild(document.createTextNode('Vous êtes invité(e) à rejoindre '));
    var b2 = document.createElement('b'); b2.textContent = company; h.appendChild(b2);
    $('lead').textContent = 'En acceptant, vous travaillerez avec cette entreprise sur Favor Help, avec les accès qu\\'elle vous a donnés.';
    $('email').textContent = inv.email || ''; $('companyName').textContent = company;
    $('createEmail').textContent = inv.email || ''; $('loginEmail').textContent = inv.email || ''; $('lemail').value = inv.email || '';
    $('declineCompany').textContent = company;
    $('expires').textContent = inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
    if (inv.status !== 'PENDING') {
      var M = { ACCEPTED: ['ok', 'Invitation déjà acceptée', 'Vous faites déjà partie de ' + company + '.'],
                DECLINED: ['neutral', 'Invitation refusée', 'Cette invitation a été refusée.'],
                EXPIRED: ['err', 'Invitation expirée', "Demandez à l'entreprise de vous renvoyer une invitation."],
                REVOKED: ['err', 'Invitation annulée', "L'entreprise a annulé cette invitation."] }[inv.status] || ['err', 'Invitation non valable', ''];
      done(M[0], M[1], M[2]); return;
    }
    only('cardChoice'); $('note').classList.remove('hidden');
    if (action === 'accept') $('btnAccept').click();
    if (action === 'decline') only('cardDecline');
  }).catch(function (e) { done('err', 'Invitation introuvable', e.message || 'Le lien est invalide ou a expiré.'); });

  $('btnAccept').onclick = function () {
    if (inv && inv.accountExists) { only('cardLogin'); $('lpass').focus(); } else { only('cardCreate'); $('fullName').focus(); }
  };
  $('btnDecline').onclick = function () { only('cardDecline'); };
  $('btnDeclineConfirm').onclick = function () {
    var card = $('cardDecline'); busy(card, true);
    api('/company/invitations/token/' + encodeURIComponent(token) + '/decline', 'POST', {})
      .then(function () { done('neutral', 'Invitation refusée', 'Vous ne rejoindrez pas ' + (inv.companyName || "l'entreprise") + '. Vous pouvez fermer cette page.'); })
      .catch(function (e) { flash('err', e.message); busy(card, false); });
  };

  $('formCreate').onsubmit = function (ev) {
    ev.preventDefault(); var f = this;
    var name = $('fullName').value.trim(), phone = $('phone').value.trim(), pw = $('password').value;
    if (name.length < 2) return flash('err', 'Indiquez votre nom complet.');
    if (!/^\\+?\\d[\\d\\s()-]{7,}$/.test(phone)) return flash('err', 'Numéro de téléphone invalide (ex. +243990000000).');
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\\d/.test(pw)) return flash('err', 'Le mot de passe doit contenir au moins 8 caractères, dont des lettres et des chiffres.');
    busy(f, true); flash();
    api('/company/invitations/token/' + encodeURIComponent(token) + '/accept', 'POST', { fullName: name, phone: phone, password: pw })
      .then(function (r) { done('ok', 'Bienvenue chez ' + (inv.companyName || ''), r.message || 'Votre compte est créé et l\\'invitation acceptée.'); })
      .catch(function (e) { flash('err', e.message); busy(f, false); });
  };

  $('formLogin').onsubmit = function (ev) {
    ev.preventDefault(); var f = this;
    if (!$('lpass').value) return flash('err', 'Saisissez votre mot de passe.');
    var body = { email: inv.email, password: $('lpass').value };
    if ($('totp').value.trim()) body.totpCode = $('totp').value.trim();
    busy(f, true); flash();
    api('/users/signin', 'POST', body).then(function (r) {
      var d = (r && r.data) || {};
      if (r.twoFactorRequired || d.twoFactorRequired) { $('totpRow').classList.remove('hidden'); $('totp').focus(); flash('info', 'Saisissez le code de votre application d\\'authentification.'); busy(f, false); return; }
      if (r.twoFactorSetupRequired || d.twoFactorSetupRequired) { flash('err', "Activez d'abord la double authentification depuis le back-office, puis revenez sur ce lien."); busy(f, false); return; }
      var at = r.access_token || r.accessToken || d.access_token || d.accessToken;
      if (!at) throw new Error('Connexion impossible.');
      return api('/company/invitations/token/' + encodeURIComponent(token) + '/accept', 'POST', {}, at)
        .then(function (a) { done('ok', 'Vous avez rejoint ' + (inv.companyName || ''), a.message || 'Invitation acceptée.'); });
    }).catch(function (e) { flash('err', e.message); busy(f, false); });
  };
})();
</script>
</body>
</html>`;
}
