
const SESSION_DURATION = 30 * 24 * 60 * 60;

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/")
    + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  return new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(value)
  ));
}

async function validSession(request, secret) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|;\s*)toggl_session=([^;]+)/);
  if (!match) return false;

  try {
    const [payload, signature] = match[1].split(".");
    if (!payload || !signature) return false;

    const data = new TextDecoder().decode(fromBase64url(payload));
    const expires = Number(data);
    if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;

    const expected = await sign(payload, secret);
    const received = fromBase64url(signature);
    if (expected.length !== received.length) return false;

    return crypto.subtle.verify(
      "HMAC",
      await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"]
      ),
      received,
      new TextEncoder().encode(payload)
    );
  } catch {
    return false;
  }
}

function loginPage(error = false) {
  return new Response(`<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0d0f13">
<title>TOGGL — Connexion</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;
background:#0d0f13;color:#eceef3;font:16px system-ui}
main{width:min(90%,380px);padding:28px;background:#161a21;
border:1px solid #2b313c;border-radius:16px}
h1{margin-top:0}
input,button{width:100%;padding:13px;border-radius:9px;font:inherit}
input{background:#0d0f13;color:white;border:1px solid #555;margin:12px 0}
button{background:#facc15;color:#111;border:0;font-weight:700;cursor:pointer}
.err{color:#ff8585}
</style>
</head>
<body>
<main>
<h1>TOGGL</h1>
<p>Entre ton mot de passe pour accéder à ton application.</p>
${error ? '<p class="err">Mot de passe incorrect.</p>' : ''}
<form method="POST" action="/__login">
<input type="password" name="password" placeholder="Mot de passe"
autocomplete="current-password" required autofocus>
<button type="submit">Se connecter</button>
</form>
</main>
</body>
</html>`, {
  status: 200,
  headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" }
});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!env.TOGGL_PASSWORD || !env.TOGGL_SESSION_SECRET) {
      return new Response("Configuration d'authentification manquante.", { status: 503 });
    }

    if (url.pathname === "/__login" && request.method === "POST") {
      const form = await request.formData();
      const password = String(form.get("password") || "");

      if (password !== env.TOGGL_PASSWORD) {
        return loginPage(true);
      }

      const expires = Math.floor(Date.now() / 1000) + SESSION_DURATION;
      const payload = base64url(new TextEncoder().encode(String(expires)));
      const signature = base64url(await sign(payload, env.TOGGL_SESSION_SECRET));

      return new Response(null, {
        status: 303,
        headers: {
          "Location": "/",
          "Set-Cookie": `toggl_session=${payload}.${signature}; Path=/; Max-Age=${SESSION_DURATION}; HttpOnly; Secure; SameSite=Lax`,
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/__logout") {
      return new Response(null, {
        status: 303,
        headers: {
          "Location": "/",
          "Set-Cookie": "toggl_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"
        }
      });
    }

    if (!(await validSession(request, env.TOGGL_SESSION_SECRET))) {
      return loginPage();
    }

    const response = await env.ASSETS.fetch(request); 
    const headers = new Headers(response.headers);  
    headers.set("X-TOGGL-Authenticated", "yes");  
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
};
