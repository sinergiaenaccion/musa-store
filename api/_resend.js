// Envío de mails con Resend.
// Prueba primero RESEND_API_KEY y, si falta o Resend la rechaza (401/403),
// usa RESEND_CONTACTS_API_KEY, que es la clave completa con la que la tienda
// ya lee y guarda las anotadas de MUSA CLUB.
function resendKeys() {
  return [...new Set([process.env.RESEND_API_KEY, process.env.RESEND_CONTACTS_API_KEY].filter(Boolean))];
}

function contactsKey() {
  return process.env.RESEND_CONTACTS_API_KEY || process.env.RESEND_API_KEY || "";
}

async function sendEmail(payload, { idempotencyKey } = {}) {
  const keys = resendKeys();
  if (!keys.length) {
    console.error("Resend sin clave: falta RESEND_API_KEY y RESEND_CONTACTS_API_KEY.");
    return { ok: false, status: 503, detail: "sin clave" };
  }

  let last = { ok: false, status: 0, detail: "" };
  for (const key of keys) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
      },
      body: JSON.stringify(payload)
    });

    if (response.ok || response.status === 409) {
      return { ok: true, status: response.status };
    }

    const detail = (await response.text()).slice(0, 300);
    console.error("Resend no pudo enviar el email.", response.status, detail);
    last = { ok: false, status: response.status, detail };
    if (response.status !== 401 && response.status !== 403) break;
  }
  return last;
}

module.exports = { resendKeys, contactsKey, sendEmail };
