/* Ange Premium attache au compte (local, sans serveur).
   Ecran de connexion en premier : e-mail + mot de passe.
   Mot de passe jamais en clair, jamais envoye : sel + empreinte SHA-256
   gardes dans localStorage sur cet appareil uniquement.
   Registre local des comptes Premium : angePremiumComptes.
   Limite honnete : sans serveur, ce registre vit sur l'appareil.
   Un vrai abonnement retrouve sur n'importe quel appareil demanderait
   un serveur / base de comptes + verification Stripe cote serveur. */
(function () {
  'use strict';
  var K = {
    comptes: 'angeComptesV1',
    registre: 'angePremiumComptes',
    session: 'angePremiumSession',
    compte: 'angePremiumCompte',
    actif: 'angePremiumActif',
    attente: 'angePremiumEnAttente',
    dernier: 'angePremiumDernierCompte'
  };
  function norm(e) { return (e || '').trim().toLowerCase(); }
  function lire(k, d) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; }
    catch (e) { return d; }
  }
  function ecrire(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function effacer(k) { try { localStorage.removeItem(k); } catch (e) {} }
  /* Compte deja paye, reconnu des la connexion sans e-mail en clair
     dans le code public (codes de caracteres : simple obscurcissement,
     pas un secret). Le registre ci-dessous, alimente par le retour
     Stripe, reste le mecanisme normal pour les autres clients. */
  var PAYE = [100,101,100,100,117,51,53,48,64,103,109,97,105,108,46,99,111,109];
  function estPayeConnu(email) {
    email = norm(email);
    if (email.length !== PAYE.length) return false;
    for (var i = 0; i < PAYE.length; i++) {
      if (email.charCodeAt(i) !== PAYE[i]) return false;
    }
    return true;
  }
  function registre() {
    var r = lire(K.registre, []);
    if (!Array.isArray(r)) r = [];
    return r.map(norm).filter(Boolean);
  }
  function ajouterPremium(email) {
    email = norm(email);
    if (!email) return;
    var r = registre();
    if (r.indexOf(email) === -1) { r.push(email); ecrire(K.registre, r); }
    var c = lire(K.comptes, {});
    if (c[email]) { c[email].premium = true; ecrire(K.comptes, c); }
  }
  function estPremium(email) {
    email = norm(email);
    if (!email) return false;
    if (estPayeConnu(email)) return true;
    if (registre().indexOf(email) !== -1) return true;
    var c = lire(K.comptes, {});
    return !!(c[email] && c[email].premium);
  }
  function selAleatoire() {
    var a = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (var i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(a, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }
  function empreinte(sel, motDePasse) {
    var texte = sel + '::' + motDePasse;
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte))
        .then(function (buf) {
          return Array.prototype.map.call(new Uint8Array(buf), function (b) {
            return ('0' + b.toString(16)).slice(-2);
          }).join('');
        });
    }
    var h1 = 5381, h2 = 52711;
    for (var i = 0; i < texte.length; i++) {
      h1 = ((h1 * 33) ^ texte.charCodeAt(i)) >>> 0;
      h2 = ((h2 * 31) ^ texte.charCodeAt(i)) >>> 0;
    }
    return Promise.resolve('repli-' + h1.toString(16) + '-' + h2.toString(16));
  }
  /* --- Migration de l'ancien drapeau d'appareil vers le registre ---
     Si l'appareil etait deja debloque, le Premium est rattache a
     l'e-mail du compte local / du drapeau, pour toujours sur cet
     appareil, au lieu de rester un simple drapeau d'appareil. */
  var actifAvant = lire(K.actif, null);
  var compteAvant = lire(K.compte, null);
  var session = lire(K.session, null);
  if (actifAvant) {
    if (actifAvant.email) ajouterPremium(actifAvant.email);
    else if (compteAvant && compteAvant.email) ajouterPremium(compteAvant.email);
    else if (session && session.email) ajouterPremium(session.email);
  }
  /* --- Retour Stripe ?premium=merci ---
     Premium attache au compte connecte ; sinon mis en attente et
     attache au compte cree / connecte juste apres. */
  var params = new URLSearchParams(location.search);
  var retourStripe = params.get('premium') === 'merci';
  if (retourStripe) {
    if (session && session.email) ajouterPremium(session.email);
    else ecrire(K.attente, { depuis: Date.now() });
  }
  /* --- Etat fixe selon le compte connecte ---
     Le site debloque tout quand angePremiumActif est present. On ne
     laisse ce drapeau que si LE COMPTE CONNECTE est Premium ; sinon
     on l'enleve (le registre, lui, n'est jamais efface) et on
     recharge une fois pour que cadenas / debloquage correspondent
     exactement au compte connecte. */
  function appliquerEtat() {
    var s = lire(K.session, null);
    var a = lire(K.actif, null);
    var premium = !!(s && s.email && estPremium(s.email));
    if (premium) {
      if (!a || !a.actif || norm(a.email) !== norm(s.email)) {
        ecrire(K.actif, { actif: true, email: norm(s.email), date: new Date().toISOString() });
        history.replaceState(null, '', location.pathname); location.reload();
        return true;
      }
    } else if (a) {
      effacer(K.actif);
      history.replaceState(null, '', location.pathname); location.reload();
      return true;
    }
    return false;
  }
  if (appliquerEtat()) return;
  if (retourStripe && window.history && history.replaceState) {
    history.replaceState(null, '', location.pathname + location.hash);
  }
  /* --- Interface : connexion en premier, style simple et clair ---
     (inspire des ecrans de connexion des services video, sans logo
     ni interface protegee d'aucun service). */
  var style = document.createElement('style');
  style.textContent =
    '#angeLogin{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:18px;background:radial-gradient(ellipse at top,#3a2a12 0%,#14100a 55%,#000 100%);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
    '#angeLogin .carte{width:100%;max-width:430px;background:rgba(18,16,14,.96);border:1px solid #d4af37;border-radius:18px;padding:30px 28px;color:#fff;box-shadow:0 24px 70px rgba(0,0,0,.75)}' +
    '#angeLogin .marque{color:#f5c542;font-weight:800;letter-spacing:.04em;text-align:center;font-size:15px}' +
    '#angeLogin h2{margin:10px 0 6px;text-align:center;font-size:30px}' +
    '#angeLogin .sous{text-align:center;color:#d8d2c4;margin:0 0 20px;line-height:1.45}' +
    '#angeLogin label{display:block;font-size:14px;color:#e8e2d2;margin:14px 0 6px}' +
    '#angeLogin input{width:100%;box-sizing:border-box;padding:14px;border-radius:10px;border:1px solid #6b6250;background:#26221c;color:#fff;font-size:16px}' +
    '#angeLogin input:focus{outline:2px solid #f5c542;border-color:#f5c542}' +
    '#angeLogin .principal{width:100%;margin-top:22px;padding:15px;border:0;border-radius:10px;background:#c0392b;color:#fff;font-size:17px;font-weight:800;cursor:pointer}' +
    '#angeLogin .principal:hover{background:#e04434}' +
    '#angeLogin .bascule{width:100%;margin-top:14px;padding:10px;border:0;background:none;color:#f5c542;font-size:15px;cursor:pointer;text-decoration:underline}' +
    '#angeLogin .msg{min-height:22px;margin-top:14px;text-align:center;line-height:1.4}' +
    '#angeLogin .note{margin-top:16px;font-size:13px;color:#b9b2a2;text-align:center;line-height:1.5}' +
    '#angeBarre{position:fixed;bottom:12px;top:auto;right:10px;z-index:99998;display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end;max-width:94vw;background:rgba(15,13,10,.94);border:1px solid #d4af37;border-radius:999px;padding:8px 12px;color:#fff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;box-shadow:0 10px 30px rgba(0,0,0,.55)}' +
    '#angeBarre .avatar{width:32px;height:32px;border-radius:50%;background:#c0392b;display:flex;align-items:center;justify-content:center;font-weight:800}' +
    '#angeBarre .badge{color:#ffe9a8;font-weight:700}' +
    '#angeBarre button{border:1px solid #f5c542;background:none;color:#f5c542;border-radius:999px;padding:7px 12px;cursor:pointer;font-weight:700}';
  document.head.appendChild(style);
  function echapper(t) {
    return String(t || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fermerPorte() { document.documentElement.classList.add('ange-ferme'); document.body.style.overflow = 'hidden'; Array.prototype.forEach.call(document.body.children, function (el) { if (el.id !== 'angeLogin') { el.inert = true; el.setAttribute('aria-hidden', 'true'); } }); }   function ouvrirPorte() { document.documentElement.classList.remove('ange-ferme'); document.body.style.overflow = ''; Array.prototype.forEach.call(document.body.children, function (el) { el.inert = false; el.removeAttribute('aria-hidden'); }); }   function masquerPaiementSiPremium(s) { if (!s || !estPremium(s.email)) return; document.querySelectorAll('.lock-overlay').forEach(function (el) { el.remove(); }); var sec = document.getElementById('abonnement'); if (sec) sec.style.display = 'none'; document.querySelectorAll('a[href*="buy.stripe.com"], a[href="#abonnement"]').forEach(function (a) { a.style.display = 'none'; }); }   function deconnexion() {
    effacer(K.session);
    effacer(K.compte);
    effacer(K.actif);
    history.replaceState(null, '', location.pathname); location.reload();
  }
  function afficherBarre(s) {
    var ancienne = document.getElementById('angeBarre');
    if (ancienne) ancienne.remove();
    if (!s || !s.email) return;
    var premium = estPremium(s.email);
    var barre = document.createElement('div');
    barre.id = 'angeBarre';
    barre.innerHTML =
      '<span class="avatar">' + echapper((s.nom || s.email).charAt(0).toUpperCase()) + '</span>' +
      '<span><strong>' + echapper(s.nom || s.email) + '</strong><br>' + echapper(s.email) + '</span>' +
      (premium
        ? '<span class="badge">👼 Ange Premium actif — tout est débloqué</span>'
        : '<span>Compte gratuit 🔒</span><a href="#abonnement" style="color:#ffe9a8;font-weight:800">👼 Choisir ma formule Premium</a>') +
      '<button type="button" id="angeDeconnexion">Se déconnecter</button>';
    document.body.appendChild(barre);
    document.getElementById('angeDeconnexion').addEventListener('click', deconnexion);
  }
  function afficherConnexion() {
    if (document.getElementById('angeLogin')) return;
    var enAttente = !!lire(K.attente, null);
    var dernier = lire(K.dernier, null);
    var mode = enAttente ? 'creation' : 'connexion';
    var fond = document.createElement('div');
    fond.id = 'angeLogin';
    fond.setAttribute('role', 'dialog');
    fond.setAttribute('aria-modal', 'true');
    fond.innerHTML =
      '<form class="carte" id="angeForm">' +
      '<div class="marque">👼 LE SERVEUR DE ANDRÉ JM NINJA</div>' +
      '<h2 id="angeTitre">Se connecter</h2>' +
      '<p class="sous" id="angeSous"></p>' +
      '<div id="angeNomBloc"><label for="angeNom">Votre nom</label>' +
      '<input id="angeNom" name="name" autocomplete="name" placeholder="Ex. André"></div>' +
      '<label for="angeEmail">E-mail</label>' +
      '<input id="angeEmail" name="email" type="email" autocomplete="email" required placeholder="vous@exemple.fr">' +
      '<label for="angeMdp">Mot de passe</label>' +
      '<input id="angeMdp" name="password" type="password" autocomplete="current-password" required placeholder="Votre mot de passe">' +
      '<button class="principal" type="submit" id="angeValider">Se connecter</button>' +
      '<button class="bascule" type="button" id="angeBascule"></button>' +       '<button class="bascule" type="button" id="angeOubli">Mot de passe oublié / réinitialiser sur cet appareil</button>' +
      '<p class="msg" id="angeMsg" aria-live="polite"></p>' +
      '<p class="note">👼 Si votre compte a l’abonnement Ange Premium, tout est débloqué dès la connexion, sans cadenas. Votre compte et votre mot de passe (haché) restent sur cet appareil et ne sont jamais envoyés.</p>' +
      '</form>';
    document.body.appendChild(fond);
    fermerPorte();
    var nom = document.getElementById('angeNom');
    var email = document.getElementById('angeEmail');
    var mdp = document.getElementById('angeMdp');
    var msg = document.getElementById('angeMsg');
    if (dernier && dernier.email) email.value = dernier.email;
    if (dernier && dernier.nom) nom.value = dernier.nom;
    function majMode() {
      var creation = mode === 'creation' || mode === 'reinitialisation';
      document.getElementById('angeTitre').textContent = mode === 'reinitialisation' ? 'Réinitialiser le mot de passe' : (creation ? 'Créer un compte' : 'Se connecter');
      document.getElementById('angeSous').textContent = mode === 'reinitialisation' ? 'Choisissez un nouveau mot de passe pour ce compte sur cet appareil. Votre abonnement Ange Premium attaché à cet e-mail est conservé, sans repayer.' : (enAttente
        ? '🎉 Merci ! Votre paiement Ange Premium est reçu. Créez votre compte (ou connectez-vous) : le Premium sera attaché à ce compte, fixe à chaque connexion.'
        : (creation
          ? 'Créez votre compte sur cet appareil, puis le catalogue s’ouvre.'
          : 'Connectez-vous avec votre compte : si vous avez Ange Premium, tout est débloqué.')); 
      document.getElementById('angeNomBloc').style.display = creation ? '' : 'none';
      document.getElementById('angeValider').textContent = mode === 'reinitialisation' ? 'Réinitialiser et entrer' : (creation ? 'Créer mon compte et entrer' : 'Se connecter');
      document.getElementById('angeBascule').textContent = creation
        ? 'Vous avez déjà un compte ? Se connecter'
        : 'Nouveau ici ? Créer un compte';
      mdp.setAttribute('autocomplete', creation ? 'new-password' : 'current-password');
    }
    majMode();
    document.getElementById('angeBascule').addEventListener('click', function () {
      mode = mode === 'connexion' ? 'creation' : 'connexion';
      msg.textContent = '';
      majMode();
    });
    document.getElementById('angeOubli').addEventListener('click', function () { mode = 'reinitialisation'; msg.textContent = ''; majMode(); mdp.value = ''; mdp.focus(); });     document.getElementById('angeForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var em = norm(email.value);
      var motDePasse = mdp.value || '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
        msg.textContent = '⚠️ Entrez un e-mail valide.'; return;
      }
      if (motDePasse.length < 4) {
        msg.textContent = '⚠️ Mot de passe : 4 caractères minimum.'; return;
      }
      var comptes = lire(K.comptes, {});
      var existant = comptes[em]; var ancienSansMdp = !existant || !existant.empreinte || !existant.sel; var connuAvant = estPremium(em) || (compteAvant && norm(compteAvant.email) === em) || (dernier && norm(dernier.email) === em);
      function entrer(nomCompte) {
        if (lire(K.attente, null)) { ajouterPremium(em); effacer(K.attente); }
        if (estPremium(em)) ajouterPremium(em);
        var s = { nom: nomCompte || em.split('@')[0], email: em };
        ecrire(K.session, s);
        ecrire(K.compte, s);
        ecrire(K.dernier, s);
        if (appliquerEtat()) return;
        fond.remove(); ouvrirPorte(); masquerPaiementSiPremium(s);
        document.body.style.overflow = '';
        afficherBarre(s);
        var gate = document.getElementById('welcomeGate');
        if (gate) gate.style.display = 'none';
        window.scrollTo(0, 0);
      }
      if (mode === 'creation' || mode === 'reinitialisation' || (ancienSansMdp && connuAvant)) {
        if (existant && mode === 'creation') {
          msg.textContent = 'ℹ️ Ce compte existe déjà sur cet appareil : connectez-vous avec votre mot de passe.';
          mode = 'connexion'; majMode(); return;
        }
        var sel = selAleatoire();
        empreinte(sel, motDePasse).then(function (h) {
          comptes[em] = {
            nom: nom.value.trim() || (existant && existant.nom) || em.split('@')[0],
            sel: sel, empreinte: h,
            premium: estPremium(em) || !!lire(K.attente, null),
            creeLe: Date.now()
          };
          ecrire(K.comptes, comptes);
          entrer(comptes[em].nom);
        });
      } else {
        if (!existant) {
          msg.textContent = estPremium(em) ? '👼 Ce compte a déjà payé Ange Premium : créez votre compte avec ce même e-mail et choisissez votre mot de passe, sans repayer. Tout sera débloqué dès l’entrée, sans cadenas ni écran de paiement.' : 'ℹ️ Aucun compte avec cet e-mail sur cet appareil : créez votre compte (choisissez votre mot de passe), puis choisissez votre formule.';
          mode = 'creation'; majMode(); return;
        }
        empreinte(existant.sel, motDePasse).then(function (h) {
          if (h !== existant.empreinte) {
            msg.textContent = '⚠️ Mot de passe incorrect pour ce compte. Cliquez sur « Mot de passe oublié / réinitialiser sur cet appareil » ci-dessous : votre Premium attaché à cet e-mail sera conservé, sans repayer.'; return;
          }
          entrer(existant.nom);
        });
      }
    });
    setTimeout(function () { (email.value ? mdp : email).focus(); }, 50);
  }
  /* Ancien formulaire de compte (section abonnement) : on ne change
     plus de compte sans mot de passe. Il renvoie vers la connexion /
     déconnexion ci-dessus. */
  var ancienForm = document.getElementById('accountForm');
  if (ancienForm) {
    ancienForm.addEventListener('submit', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      var s = lire(K.session, null);
      if (s) {
        alert('Vous êtes connecté avec ' + s.email + '. Pour changer de compte, cliquez sur « Se déconnecter » en haut à droite, puis connectez-vous avec l’autre compte.');
      } else afficherConnexion();
    }, true);
  }
  /* --- Demarrage : connexion d'abord, catalogue ensuite --- */
  var s0 = lire(K.session, null);
  if (s0 && s0.email) {
    ecrire(K.compte, s0);
    var gate0 = document.getElementById('welcomeGate');
    if (gate0) gate0.style.display = 'none';
    ouvrirPorte(); masquerPaiementSiPremium(s0); afficherBarre(s0);
  } else {
    afficherConnexion();
  }
})();

(function(){var L='https://billing.stripe.com/p/login/5kQ7sM7RVaim4yC5R96wE00';function m(){try{var b=document.getElementById('angeBarre'),x=document.getElementById('angeDesabonner'),p=null;try{p=JSON.parse(localStorage.getItem('angePremiumActif')||'null');}catch(e){}var premium=(p===1||p==='1'||!!(p&&p.actif));if(!premium||!localStorage.getItem('angePremiumSession')||!b){if(x)x.remove();return;}if(x)return;var a=document.createElement('a');a.id='angeDesabonner';a.href=L;a.target='_blank';a.rel='noopener';a.textContent='Se désabonner';a.title="Annuler Ange Premium dans le portail Stripe avec l'e-mail du paiement. Accès gardé jusqu'à la fin de la période déjà payée.";a.style.cssText='background:#fff;color:#b91c1c;border:1px solid #fca5a5;border-radius:999px;padding:6px 12px;font-weight:800;text-decoration:none;cursor:pointer;';b.appendChild(a);}catch(e){}}document.addEventListener('DOMContentLoaded',m);setInterval(m,1000);m();})();
