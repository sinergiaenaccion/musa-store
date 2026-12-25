// El catálogo sale de data/products.json, así cada producto nuevo (y cada variante)
// se puede pagar con Mercado Pago sin tocar este archivo. El precio y el stock
// siempre se toman del catálogo, nunca de lo que manda el navegador.
const CATALOG = require("../data/products.json");

function rawStock(p) { return p.digital ? 10 : Math.max(0, Number(p.stock) || 0); }

function getProduct(id) {
  const p = CATALOG.find(x => x.id === id && x.active);
  if (!p) return null;
  // Pack: su stock es el del producto que menos queda; si falta uno, no se vende.
  const parts = Array.isArray(p.bundle) ? p.bundle.map(b => CATALOG.find(x => x.id === b && x.active)) : null;
  if (parts && !parts.every(Boolean)) return null;
  return {
    name: p.variantLabel ? `${p.name} · ${p.variantLabel}` : p.name,
    price: Number(p.price),
    promo: p.promo || "",
    physical: !p.digital,
    stock: parts ? Math.min(...parts.map(rawStock)) : rawStock(p),
    components: parts ? p.bundle : [id]
  };
}

const COUPONS = {
  MUSAWEEK: { discount: 0.20, start: "2026-10-03T00:00:00-03:00", end: "2026-10-12T00:00:00-03:00" },
  MAMA2026: { discount: 0.20, start: "2026-10-12T00:00:00-03:00", end: "2026-10-19T00:00:00-03:00" },
  BIENVENIDA10: { discount: 0.10, welcome: true }
};

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function getCoupon(code) {
  const coupon = COUPONS[String(code || "").trim().toUpperCase()];
  if (!coupon) return null;
  if (coupon.welcome) return coupon;
  const now = Date.now();
  if (now < Date.parse(coupon.start) || now >= Date.parse(coupon.end)) return null;
  return coupon;
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function validateWelcomeCoupon(email) {
  if (!validEmail(email)) return { ok: false, error: "Ingresá el email con el que te sumaste a MUSA CLUB." };
  const apiKey = process.env.RESEND_CONTACTS_API_KEY || process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "MUSA CLUB todavía no está conectado." };
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const contactResponse = await fetch("https://api.resend.com/contacts/" + encodeURIComponent(email), { headers });
  if (!contactResponse.ok) return { ok: false, error: "Ese email no figura en MUSA CLUB. Sumate primero. ♡" };
  const contact = await contactResponse.json();

  const segmentResponse = await fetch("https://api.resend.com/contacts/" + encodeURIComponent(email) + "/segments", { headers });
  if (!segmentResponse.ok) return { ok: false, error: "No pudimos verificar MUSA CLUB en este momento." };
  const segmentData = await segmentResponse.json();
  const segments = Array.isArray(segmentData?.data) ? segmentData.data : Array.isArray(segmentData) ? segmentData : [];
  const member = segments.some(segment => String(segment.id || "") === (process.env.MUSA_CLUB_SEGMENT_ID || "6f8be3ee-a58a-4b21-8d17-b891eacc3d88") || String(segment.name || "").toUpperCase() === "MUSA CLUB");
  if (!member) return { ok: false, error: "Ese email no figura en MUSA CLUB. Sumate primero. ♡" };

  const used = String(contact?.properties?.welcome_coupon_used || "no").toLowerCase();
  if (used === "yes") return { ok: false, error: "Este beneficio de bienvenida ya fue utilizado." };
  return { ok: true };
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "Método no permitido" });
  if (!process.env.MP_ACCESS_TOKEN) return json(res, 503, { error: "Mercado Pago todavía no está configurado." });

  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = rawItems
      .map(item => ({ productId: String(item.id || ""), product: getProduct(String(item.id || "")), qty: Number(item.qty) || 1 }))
      .filter(item => item.product && item.product.price > 0 && item.product.stock > 0)
      .map(item => ({ productId: item.productId, product: item.product, quantity: Math.max(1, Math.min(10, item.product.stock, item.qty)) }));

    if (items.length < rawItems.length) return json(res, 409, { error: "Algún producto de tu bolsa ya no está disponible. Revisá la bolsa y probá de nuevo. ♡" });

    if (!items.length) return json(res, 400, { error: "No hay productos válidos." });

    // Que no se venda más de lo que hay, sumando productos sueltos y dentro de packs.
    const need = {};
    items.forEach(item => item.product.components.forEach(c => { need[c] = (need[c] || 0) + item.quantity; }));
    const overSold = Object.entries(need).some(([c, q]) => {
      const p = CATALOG.find(x => x.id === c);
      return p && !p.digital && q > rawStock(p);
    });
    if (overSold) return json(res, 409, { error: "Algún producto de tu bolsa (suelto o dentro de un pack) ya no tiene stock suficiente. Revisá la bolsa y probá de nuevo. ♡" });
    const hasPhysical = items.some(item => item.product.physical);

    const couponCode = String(req.body?.coupon || "").trim().toUpperCase();
    const buyerEmail = String(req.body?.buyerEmail || "").trim().toLowerCase();
    const coupon = couponCode ? getCoupon(couponCode) : null;
    if (couponCode && !coupon) return json(res, 400, { error: "El cupón no está disponible o ya venció." });
    if (coupon?.welcome) {
      const welcome = await validateWelcomeCoupon(buyerEmail);
      if (!welcome.ok) return json(res, 403, { error: welcome.error });
    }

    const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
    // Promo 3x2: cada 3 unidades marcadas con promo "3x2", la más barata va de regalo.
    // No se suma con cupones: el cupón se aplica solo al resto de la bolsa.
    const promoUnits = [];
    items.forEach(item => { if (item.product.promo === "3x2") for (let i = 0; i < item.quantity; i++) promoUnits.push(item.product.price); });
    promoUnits.sort((a, b) => b - a);
    let promoDiscount = 0, trioValue = 0;
    for (let t = 0; t < Math.floor(promoUnits.length / 3); t++) {
      const g = promoUnits.slice(t * 3, t * 3 + 3);
      trioValue += g[0] + g[1] + g[2];
      promoDiscount += g[2];
    }
    const couponDiscount = coupon ? Math.round((subtotal - trioValue) * coupon.discount) : 0;
    const discount = promoDiscount + couponDiscount;
    const total = subtotal - discount;

    const mpItems = items.map(item => {
      const product = item.product;
      return {
        id: item.productId,
        title: product.name,
        description: `${product.physical ? "Producto físico MUSA" : "Producto digital MUSA"} · ${product.name}`,
        quantity: item.quantity,
        currency_id: "ARS",
        unit_price: product.price
      };
    });

    if (promoDiscount > 0) {
      mpItems.push({
        id: "PROMO-3X2",
        title: "Promo MUSA · Llevá 3, pagá 2",
        description: "Descuento promo 3x2",
        quantity: 1,
        currency_id: "ARS",
        unit_price: -promoDiscount
      });
    }

    if (couponDiscount > 0) {
      mpItems.push({
        id: `DISCOUNT-${couponCode}`,
        title: `Descuento MUSA · ${couponCode}`,
        description: "Descuento promocional MUSA",
        quantity: 1,
        currency_id: "ARS",
        unit_price: -couponDiscount
      });
    }

    const siteUrl = (process.env.MUSA_SITE_URL || "https://musa-store-nine.vercel.app").replace(/\/$/, "");
    const orderId = `MUSA-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const productIds = items.map(item => item.productId);

    const preference = {
      items: mpItems,
      external_reference: orderId,
      metadata: {
        product_ids: productIds.join(","),
        coupon: couponCode || "",
        discount_ars: String(discount),
        promo_3x2_ars: String(promoDiscount),
        buyer_email: buyerEmail,
        has_physical: hasPhysical ? "true" : "false",
        shipping_method: hasPhysical ? "andreani_link" : "digital"
      },
      back_urls: {
        success: `${siteUrl}/${hasPhysical ? "physical-success" : "digital-success"}.html?order=${encodeURIComponent(orderId)}`,
        pending: `${siteUrl}/${hasPhysical ? "physical-success" : "digital-success"}.html?order=${encodeURIComponent(orderId)}&state=pending`,
        failure: `${siteUrl}/${hasPhysical ? "physical-success" : "digital-success"}.html?order=${encodeURIComponent(orderId)}&state=failure`
      },
      auto_return: "approved",
      ...(validEmail(buyerEmail) ? { payer: { email: buyerEmail } } : {}),
      notification_url: `${(process.env.MUSA_API_BASE_URL || "https://musa-store-nine.vercel.app").replace(/\/$/, "")}/api/webhook`
    };

    const mp = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.MP_ACCESS_TOKEN}`
      },
      body: JSON.stringify(preference)
    });

    const data = await mp.json();
    if (!mp.ok) {
      console.error("Mercado Pago preference error", data);
      return json(res, 502, { error: "No se pudo crear el pago." });
    }

    return json(res, 200, {
      orderId,
      preferenceId: data.id,
      initPoint: data.init_point,
      subtotal,
      discount,
      total,
      coupon: couponCode || null
    });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: "Error interno al iniciar el pago." });
  }
};