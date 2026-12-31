/**
 * The sign-in + consent page for `/oauth/authorize`, for both resources.
 *
 * ## Why it looks like this
 *
 * The page is served by the backend so a partner can connect an app even when
 * the partner web app is down or mid-deploy. That rules out importing
 * `@medusajs/ui`, so the look is rebuilt from that package's own design tokens
 * (`@medusajs/ui-preset`): the same colours, type sizes, 32px inputs and
 * buttons, focus rings and shadows as the Medusa admin and partner sign-in
 * screens, in light and dark. Dark follows the device setting, which is the
 * only signal a standalone page has.
 *
 * ## One page, two flows
 *
 *   admin    email + password + access level → (second step) → code.
 *   partner  email + password → (second step) → "Allow <app> to access
 *            <partner>?" → code. The partner is only known after sign-in, so
 *            the question is a separate step.
 *
 * The second step is the same for both: core's
 * `POST /auth/mfa/challenges/:id/verify`. It runs whenever the sign-in
 * response asks for it; the consent endpoints refuse a code without it.
 *
 * ⚠️ Every value interpolated here is attacker-controlled, `client_name` and
 * `state` included. HTML goes through `esc`; the parameter object goes through
 * `scriptJson`, because `JSON.stringify` alone leaves `</script>` intact and a
 * crafted `state` would then run script on a page with a password field.
 */
import { loginOutcome } from "./login-outcome"
import { isLoopbackUri } from "../../../lib/mcp-oauth"

export const esc = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

/** JSON that is safe inside an inline `<script>`. */
export const scriptJson = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    // The two line separators JSON allows raw but a script does not. Built from
    // char codes so this source file never contains the characters themselves.
    .split(String.fromCharCode(0x2028))
    .join("\\u2028")
    .split(String.fromCharCode(0x2029))
    .join("\\u2029")

/** Medusa UI tokens (`@medusajs/ui-preset`), light then dark. */
const STYLES = `
:root{
  color-scheme:light dark;
  --bg-subtle:rgba(250,250,250,1);--bg-base:rgba(255,255,255,1);--bg-component:rgba(250,250,250,1);
  --bg-field:rgba(250,250,250,1);--bg-field-hover:rgba(244,244,245,1);--bg-highlight:rgba(239,246,255,1);
  --fg-base:rgba(24,24,27,1);--fg-subtle:rgba(82,82,91,1);--fg-muted:rgba(113,113,122,1);
  --fg-error:rgba(225,29,72,1);--fg-interactive:rgba(59,130,246,1);--fg-on-inverted:rgba(255,255,255,1);
  --border-base:rgba(228,228,231,1);
  --button-inverted:rgba(39,39,42,1);--button-inverted-hover:rgba(63,63,70,1);--button-inverted-pressed:rgba(82,82,91,1);
  --button-neutral:rgba(255,255,255,1);--button-neutral-hover:rgba(244,244,245,1);
  --borders-base:0px 1px 2px 0px rgba(0,0,0,.12),0px 0px 0px 1px rgba(0,0,0,.08);
  --borders-active:0px 0px 0px 4px rgba(37,99,235,.2),0px 0px 0px 1px rgba(37,99,235,1);
  --borders-error:0px 0px 0px 1px rgba(225,29,72,1),0px 0px 0px 3px rgba(225,29,72,.15);
  --buttons-inverted:0px .75px 0px 0px rgba(255,255,255,.2) inset,0px 1px 2px 0px rgba(0,0,0,.4),0px 0px 0px 1px rgba(24,24,27,1);
  --buttons-inverted-focus:0px .75px 0px 0px rgba(255,255,255,.2) inset,0px 1px 2px 0px rgba(0,0,0,.4),0px 0px 0px 1px rgba(24,24,27,1),0px 0px 0px 2px rgba(255,255,255,1),0px 0px 0px 4px rgba(59,130,246,.6);
  --buttons-neutral:0px 1px 2px 0px rgba(0,0,0,.12),0px 0px 0px 1px rgba(0,0,0,.08);
  --card:0px 0px 0px 1px rgba(0,0,0,.08),0px 1px 2px -1px rgba(0,0,0,.08),0px 2px 4px 0px rgba(0,0,0,.04);
}
@media(prefers-color-scheme:dark){:root{
  --bg-subtle:rgba(24,24,27,1);--bg-base:rgba(33,33,36,1);--bg-component:rgba(39,39,42,1);
  --bg-field:rgba(255,255,255,.04);--bg-field-hover:rgba(255,255,255,.08);--bg-highlight:rgba(23,37,84,1);
  --fg-base:rgba(244,244,245,1);--fg-subtle:rgba(161,161,170,1);--fg-muted:rgba(113,113,122,1);
  --fg-error:rgba(251,113,133,1);--fg-interactive:rgba(96,165,250,1);--fg-on-inverted:rgba(24,24,27,1);
  --border-base:rgba(255,255,255,.08);
  --button-inverted:rgba(82,82,91,1);--button-inverted-hover:rgba(113,113,122,1);--button-inverted-pressed:rgba(161,161,170,1);
  --button-neutral:rgba(255,255,255,.04);--button-neutral-hover:rgba(255,255,255,.08);
  --borders-base:0px -1px 0px 0px rgba(255,255,255,.06),0px 0px 0px 1px rgba(255,255,255,.06),0px 0px 0px 1px rgba(39,39,42,1),0px 0px 1px 1.5px rgba(0,0,0,.24),0px 2px 2px 0px rgba(0,0,0,.24);
  --borders-active:0px 0px 0px 1px rgba(96,165,250,1),0px 0px 0px 4px rgba(59,130,246,.25);
  --borders-error:0px 0px 0px 1px rgba(244,63,94,1),0px 0px 0px 3px rgba(225,29,72,.25);
  --buttons-inverted:0px -1px 0px 0px rgba(255,255,255,.12),0px 0px 0px 1px rgba(255,255,255,.1),0px 0px 0px 1px rgba(82,82,91,1),0px 0px 1px 1.5px rgba(0,0,0,.24),0px 2px 2px 0px rgba(0,0,0,.24);
  --buttons-inverted-focus:0px -1px 0px 0px rgba(255,255,255,.12),0px 0px 0px 1px rgba(255,255,255,.12),0px 0px 0px 1px rgba(82,82,91,1),0px 0px 0px 2px rgba(24,24,27,1),0px 0px 0px 4px rgba(96,165,250,.8);
  --buttons-neutral:0px -1px 0px 0px rgba(255,255,255,.06),0px 0px 0px 1px rgba(255,255,255,.06),0px 0px 0px 1px rgba(39,39,42,1),0px 0px 1px 1.5px rgba(0,0,0,.24),0px 2px 2px 0px rgba(0,0,0,.24);
  --card:0px -1px 0px 0px rgba(255,255,255,.06),0px 0px 0px 1px rgba(255,255,255,.06),0px 0px 0px 1px rgba(39,39,42,1),0px 1px 2px 0px rgba(0,0,0,.32),0px 2px 4px 0px rgba(0,0,0,.32);
}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg-subtle);color:var(--fg-base);
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  font-size:13px;line-height:20px;-webkit-font-smoothing:antialiased;
  display:flex;align-items:center;justify-content:center;min-height:100dvh}
main{width:100%;max-width:344px;margin:16px;display:flex;flex-direction:column;align-items:center}
.logo{width:50px;height:50px;border-radius:12px;background:var(--button-neutral);box-shadow:var(--buttons-neutral);
  display:flex;align-items:center;justify-content:center;margin-bottom:16px}
.logo span{width:36px;height:36px;border-radius:8px;background:var(--button-inverted);box-shadow:var(--buttons-inverted);
  color:rgba(255,255,255,.88);font-size:11px;font-weight:600;letter-spacing:.04em;display:flex;align-items:center;justify-content:center}
h1{margin:0;font-size:18px;line-height:28px;font-weight:500;text-align:center}
.sub{margin:0 0 16px;color:var(--fg-subtle);text-align:center}
form{width:100%;display:flex;flex-direction:column;gap:12px}
.stack{display:flex;flex-direction:column;gap:8px}
[hidden]{display:none!important}
label.lbl{font-weight:500;line-height:20px}
input[type=email],input[type=password],input[type=text],select{
  width:100%;height:32px;padding:6px 8px;border:0;border-radius:6px;outline:none;appearance:none;
  background:var(--bg-field);box-shadow:var(--borders-base);color:var(--fg-base);font:inherit;line-height:20px;
  transition:box-shadow .15s,background-color .15s}
input::placeholder{color:var(--fg-muted)}
input:hover,select:hover{background:var(--bg-field-hover)}
input:focus,select:focus{box-shadow:var(--borders-active)}
input[aria-invalid=true]{box-shadow:var(--borders-error)}
button{width:100%;height:32px;padding:6px 12px;border:0;border-radius:6px;font:inherit;font-weight:500;line-height:20px;
  cursor:pointer;outline:none;transition:background-color .15s,box-shadow .15s}
button.primary{background:var(--button-inverted);box-shadow:var(--buttons-inverted);color:rgba(255,255,255,.88)}
button.primary:hover{background:var(--button-inverted-hover)}
button.primary:active{background:var(--button-inverted-pressed)}
button.primary:focus-visible{box-shadow:var(--buttons-inverted-focus)}
button.secondary{background:var(--button-neutral);box-shadow:var(--buttons-neutral);color:var(--fg-base)}
button.secondary:hover{background:var(--button-neutral-hover)}
button[disabled]{opacity:.5;cursor:default}
.card{width:100%;background:var(--bg-base);box-shadow:var(--card);border-radius:8px;padding:12px 16px}
.card b{display:block;font-weight:500}
.card small,.muted{color:var(--fg-subtle);font-size:12px;line-height:20px;word-break:break-all}
.sect{font-weight:500;margin:4px 0 0}
label.opt{display:flex;gap:12px;align-items:flex-start;background:var(--bg-base);box-shadow:var(--borders-base);
  border-radius:8px;padding:12px;cursor:pointer;transition:box-shadow .15s}
label.opt.sel{box-shadow:var(--borders-active)}
label.opt input{margin:3px 0 0;accent-color:rgb(59,130,246)}
label.opt strong{font-weight:500}
label.opt small{display:block;color:var(--fg-subtle);font-size:12px;line-height:18px}
ul.can{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
ul.can li{position:relative;padding-left:18px;color:var(--fg-subtle)}
ul.can li:before{content:"";position:absolute;left:4px;top:8px;width:5px;height:5px;border-radius:50%;background:var(--fg-muted)}
.err{color:var(--fg-error);min-height:20px;text-align:center}
.foot{color:var(--fg-muted);font-size:12px;line-height:18px;text-align:center;margin:0}
a.link{color:var(--fg-interactive);text-decoration:none;font-weight:500;text-align:center}
a.link:hover{text-decoration:underline}
code{background:var(--bg-component);border-radius:4px;padding:1px 4px;font-size:12px}
`

const shell = (title: string, body: string): string =>
  `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>${STYLES}</style>
<main>
  <div class="logo" aria-hidden="true"><span>JYT</span></div>
${body}
</main>
</html>`

/** A hard stop: nothing to sign in to, and nowhere safe to send the browser. */
export const renderErrorPage = (title: string, detail: string): string =>
  shell(
    title,
    `  <h1>${esc(title)}</h1>
  <p class="sub">${esc(detail)}</p>`
  )

export type AuthorizePageInput = {
  kind: "admin" | "partner"
  clientName: string
  redirectUri: string
  /** Echoed to the consent endpoint. Never trusted there. */
  params: {
    client_id: string
    redirect_uri: string
    code_challenge: string
    code_challenge_method: "S256"
    state: string
    resource: string
  }
  /** Admin only: the access-level radio group, already escaped. */
  levelOptionsHtml?: string
}

/** What a connected app can do as a partner, in the partner's words. */
const PARTNER_CAN = [
  "See your orders, production jobs, designs, stock, products and payments.",
  "Make changes for you, such as updating a job, a product or your stock.",
  "Anything that sends a message, ships goods or cannot be undone asks for a clear yes first.",
  "It only ever sees this one partner account. You can disconnect it at any time.",
]

export const renderAuthorizePage = (input: AuthorizePageInput): string => {
  const partner = input.kind === "partner"
  const config = {
    kind: input.kind,
    loginUrl: partner ? "/auth/partner/emailpass" : "/auth/user/emailpass",
    consentUrl: partner
      ? "/oauth/authorize/partner-consent"
      : "/oauth/authorize/consent",
    partnersUrl: "/oauth/authorize/partner",
    clientName: input.clientName,
    firstLabel: partner ? "Continue" : "Approve",
  }

  const title = partner
    ? `Connect ${input.clientName} to JYT`
    : `Connect ${input.clientName} — JYT Admin MCP`

  const body = `  <h1 id="heading">${partner ? "Sign in to JYT" : "Authorize an MCP client"}</h1>
  <p class="sub" id="subheading">${
    partner
      ? `to connect <strong>${esc(input.clientName)}</strong> to your partner account`
      : "It will act on the JYT platform as you."
  }</p>

  <form id="f" novalidate>
    <div class="card">
      <b>${esc(input.clientName)}</b>
      <small>redirects to <code>${esc(input.redirectUri)}</code></small>
${
  isLoopbackUri(input.redirectUri)
    ? `      <small>This app runs on a computer, not on a website, so its name cannot be checked. Continue only if you just started it yourself.</small>\n`
    : ""
}    </div>

    <div id="credentials" class="stack">
      <input type="email" id="email" placeholder="${partner ? "Email" : "Admin email"}" autocomplete="username" aria-label="Email" required>
      <input type="password" id="password" placeholder="Password" autocomplete="current-password" aria-label="Password" required>
${
  partner
    ? ""
    : `      <p class="sect">Access level</p>
      ${input.levelOptionsHtml ?? ""}`
}
    </div>

    <!-- Second step. Hidden until the sign-in response asks for one. Anything
         chosen before it (the admin access level) is kept and sent after. -->
    <div id="mfa" class="stack" hidden>
      <p class="sub" id="mfaHint" style="margin:0">Enter the 6-digit code from your authenticator app.</p>
      <div id="mfaMethodField" hidden>
        <select id="mfaMethod" aria-label="Verification method"></select>
      </div>
      <input type="text" id="mfaCode" placeholder="Verification code" inputmode="numeric"
             autocomplete="one-time-code" autocapitalize="off" spellcheck="false" aria-label="Verification code">
    </div>

    <!-- Partner only: the question, asked once we know which partner. -->
    <div id="review" class="stack" hidden>
      <div id="partnerOne" class="card" hidden>
        <b id="partnerName"></b>
        <small id="partnerWho"></small>
      </div>
      <div id="partnerMany" class="stack" hidden>
        <p class="sect">Which partner account?</p>
        <div id="partnerList" class="stack"></div>
      </div>
      <p class="sect">This app will be able to</p>
      <ul class="can">${PARTNER_CAN.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
    </div>

    <button type="submit" class="primary" id="go">${esc(config.firstLabel)}</button>
    <div class="err" id="err" role="alert"></div>
    <a class="link" href="#" id="deny">Cancel</a>
    <p class="foot">${
      partner
        ? "You can disconnect this app at any time in the partner app, under Settings, Connected apps."
        : "You can revoke this at any time from Settings &rsaquo; MCP access. The level you pick is enforced per request, on the tool surface and on the underlying admin routes alike."
    }</p>
  </form>

<script>
  var P = ${scriptJson(input.params)};
  var C = ${scriptJson(config)};
  // Embedded verbatim from src/api/oauth/authorize/login-outcome.ts so the rule
  // the unit tests exercise is the rule the browser runs — see that file.
  ${loginOutcome.toString()}
  var $ = function (id) { return document.getElementById(id); };
  var f = $('f'), err = $('err'), go = $('go');
  var credentials = $('credentials'), mfaBox = $('mfa'), review = $('review');
  var mfaCode = $('mfaCode'), mfaMethod = $('mfaMethod'), mfaMethodField = $('mfaMethodField'), mfaHint = $('mfaHint');

  document.addEventListener('change', function (e) {
    if (e.target.name !== 'level' && e.target.name !== 'partner') return;
    Array.prototype.forEach.call(document.querySelectorAll('label.opt'), function (l) {
      if (l.querySelector('input[name=' + e.target.name + ']')) l.classList.toggle('sel', l.contains(e.target));
    });
  });
  $('deny').addEventListener('click', function (e) {
    e.preventDefault();
    var u = new URL(P.redirect_uri);
    u.searchParams.set('error', 'access_denied');
    if (P.state) u.searchParams.set('state', P.state);
    location.href = u.toString();
  });

  // Set once the first factor passes and a second is required. Its 'token' is
  // the ACTORLESS token from the sign-in response: it carries no actor_id, so
  // the consent endpoints refuse it, and it is good for exactly one thing —
  // authorizing the challenge verification.
  var pending = null;
  // Partner flow: the full sign-in token, held while the question is on screen.
  var session = null;

  var METHOD_LABEL = { totp: 'Authenticator app', recovery_code: 'Recovery code' };
  var hintFor = function (m) {
    return m === 'recovery_code'
      ? 'Enter one of your unused recovery codes.'
      : 'Enter the 6-digit code from your authenticator app.';
  };
  var idleLabel = function () { return session ? 'Allow' : pending ? 'Verify' : C.firstLabel; };

  function enterMfa(challenge, token) {
    pending = { challenge: challenge, token: token };
    var methods = (challenge && challenge.methods) || [];
    credentials.hidden = true;
    mfaBox.hidden = false;
    mfaMethod.innerHTML = '';
    methods.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m; o.textContent = METHOD_LABEL[m] || m;
      mfaMethod.appendChild(o);
    });
    // Only worth a control when there is a genuine choice to make.
    mfaMethodField.hidden = methods.length < 2;
    mfaHint.textContent = hintFor(methods[0]);
    $('heading').textContent = 'Two-step sign-in';
    mfaCode.value = '';
    mfaCode.focus();
  }

  // Drop back to the credential step: a challenge is single-use and time-boxed,
  // so once it is spent or expired the only way forward is a fresh sign-in.
  function resetToCredentials(message) {
    pending = null; session = null;
    mfaBox.hidden = true; review.hidden = true;
    credentials.hidden = false;
    $('heading').textContent = C.kind === 'partner' ? 'Sign in to JYT' : 'Authorize an MCP client';
    err.textContent = message || '';
  }

  mfaMethod.addEventListener('change', function () {
    mfaHint.textContent = hintFor(mfaMethod.value);
    mfaCode.value = '';
    mfaCode.focus();
  });

  // Partner flow: show who the app would act for. Built with textContent only;
  // partner names are data, never markup.
  function enterReview(token, partners) {
    session = { token: token, partners: partners };
    credentials.hidden = true; mfaBox.hidden = true; review.hidden = false;
    $('heading').textContent = 'Allow ' + C.clientName + '?';
    $('subheading').textContent = 'It is asking to use your JYT partner account.';
    if (partners.length === 1) {
      $('partnerOne').hidden = false;
      $('partnerName').textContent = partners[0].name;
      $('partnerWho').textContent = partners[0].admin_email ? 'Signed in as ' + partners[0].admin_email : '';
    } else {
      $('partnerMany').hidden = false;
      var list = $('partnerList');
      list.innerHTML = '';
      partners.forEach(function (p, i) {
        var l = document.createElement('label');
        l.className = 'opt' + (i === 0 ? ' sel' : '');
        var r = document.createElement('input');
        r.type = 'radio'; r.name = 'partner'; r.value = p.id; r.checked = i === 0;
        var s = document.createElement('span');
        var b = document.createElement('strong');
        b.textContent = p.name;
        s.appendChild(b);
        l.appendChild(r); l.appendChild(s);
        list.appendChild(l);
      });
    }
  }

  async function signIn() {
    if (pending) {
      // Second step. 'method' is required by the API even when the challenge
      // offers only one.
      var code = (mfaCode.value || '').trim();
      if (!code) throw new Error('Enter your verification code.');
      var method = mfaMethodField.hidden
        ? ((pending.challenge.methods || [])[0] || 'totp')
        : mfaMethod.value;
      var verify = await fetch('/auth/mfa/challenges/' + encodeURIComponent(pending.challenge.id) + '/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pending.token },
        body: JSON.stringify({ method: method, code: code })
      });
      var verifyBody = await verify.json().catch(function () { return {}; });
      if (!verify.ok || !verifyBody.token) {
        var msg = verifyBody.message || 'That code was not accepted.';
        // A spent or expired challenge cannot be retried in place.
        if (verify.status === 404 || /expired|not found/i.test(msg)) {
          resetToCredentials(msg + ' Please sign in again.');
          return null;
        }
        throw new Error(msg);
      }
      pending = null;
      return verifyBody.token;
    }
    var login = await fetch(C.loginUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: $('email').value, password: $('password').value })
    });
    var loginBody = await login.json().catch(function () { return {}; });
    var outcome = loginOutcome(login.ok, loginBody);
    if (outcome.kind === 'error') throw new Error(outcome.message);
    if (outcome.kind === 'mfa') { enterMfa(outcome.challenge, outcome.token); return null; }
    return outcome.token;
  }

  async function approve(token, extra) {
    var payload = {
      client_id: P.client_id, redirect_uri: P.redirect_uri,
      code_challenge: P.code_challenge, code_challenge_method: P.code_challenge_method,
      state: P.state, resource: P.resource
    };
    Object.keys(extra).forEach(function (k) { payload[k] = extra[k]; });
    var consent = await fetch(C.consentUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(payload)
    });
    var out = await consent.json().catch(function () { return {}; });
    if (!consent.ok || !out.redirect_to) throw new Error(out.error_description || out.message || 'Could not authorize.');
    location.href = out.redirect_to;
  }

  f.addEventListener('submit', async function (e) {
    e.preventDefault();
    err.textContent = ''; go.disabled = true;
    go.textContent = session ? 'Allowing…' : pending ? 'Verifying…' : 'Signing in…';
    try {
      if (session) {
        var picked = (document.querySelector('input[name=partner]:checked') || {}).value || session.partners[0].id;
        await approve(session.token, { partner_id: picked });
        return;
      }
      var token = await signIn();
      if (token) {
        if (C.kind === 'partner') {
          var who = await fetch(C.partnersUrl, { headers: { authorization: 'Bearer ' + token } });
          var whoBody = await who.json().catch(function () { return {}; });
          if (!who.ok) throw new Error(whoBody.error_description || whoBody.message || 'Could not load your partner account.');
          var partners = whoBody.partners || [];
          if (!partners.length) throw new Error('This sign-in is not an active admin of a partner account.');
          enterReview(token, partners);
        } else {
          var level = (document.querySelector('input[name=level]:checked') || {}).value || 'read';
          await approve(token, { level: level });
          return;
        }
      }
    } catch (e2) {
      var message = e2.message || String(e2);
      // Signed in (second step done) but the approval failed: there is no step
      // left on screen to retry, so start again from the sign-in.
      if (!pending && !session && credentials.hidden) resetToCredentials(message);
      else err.textContent = message;
    }
    go.disabled = false;
    go.textContent = idleLabel();
  });
</script>`

  return shell(title, body)
}
