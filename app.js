let products = [];
let bag = JSON.parse(localStorage.getItem('musaBag') || '[]');
const FREE_SHIPPING_MIN = 50000; // envío gratis en compras de más de $50.000
let appliedCoupon = localStorage.getItem('musaCoupon') || '';
let appliedCouponDiscount = Number(localStorage.getItem('musaCouponDiscount') || 0);
let buyerEmail = localStorage.getItem('musaBuyerEmail') || '';

const money = n => new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(n);

async function loadProducts(){
  const response=await fetch('data/products.json', {cache:'no-store'});
  if(!response.ok) throw new Error('No se pudo cargar el catálogo');
  const all = await response.json();
  products = all.filter(p=>p.active);
  // Packs: el stock sale de sus productos. Si falta uno, el pack queda agotado.
  products.forEach(p=>{
    if(!Array.isArray(p.bundle)) return;
    const parts=p.bundle.map(id=>all.find(x=>x.id===id&&x.active));
    p.stock=parts.every(Boolean)?Math.min(...parts.map(x=>Math.max(0,Number(x.stock)||0))):0;
  });
  syncFavorites();
  renderCatalog();
  renderHome();
  renderBag();
  const addId=new URLSearchParams(location.search).get('add');
  if(addId && products.some(p=>p.id===addId)){
    addToBag(addId);
    openBag();
    history.replaceState(null,'',location.pathname+location.hash);
  }
}

function syncFavorites(){
  const favs=JSON.parse(localStorage.getItem('musaFavorites')||'[]');
  products.forEach(p=>p.favorite=favs.includes(p.id));
}

function saveFavorites(){
  localStorage.setItem('musaFavorites',JSON.stringify(products.filter(p=>p.favorite).map(p=>p.id)));
}

const catalogState={
  query:'',
  category:'Todos',
  collection:'Todos',
  sort:'recommended',
  minPrice:0,
  maxPrice:Infinity,
  onlyStock:false
};

function getCategories(){
  return ['Todos',...new Set(products.map(p=>p.category).filter(Boolean))];
}

function getVisibleProducts(){
  let list=products.filter(p=>{
    const text=[p.name,p.sub,p.description,...(p.includes||[]),...(p.tags||[])].join(' ').toLowerCase();
    const queryOk=!catalogState.query||text.includes(catalogState.query.toLowerCase());
    const catOk=catalogState.category==='Todos'||p.category===catalogState.category;
    const collectionOk=
      catalogState.collection==='Todos' ||
      (catalogState.collection==='Novedades'&&p.newDrop) ||
      (catalogState.collection==='Seleccionados MUSA'&&p.musaPick) ||
      (catalogState.collection==='Outlet'&&p.outlet) ||
      (catalogState.collection==='Favoritos'&&p.favorite);
    const priceOk=p.price>=catalogState.minPrice && p.price<=catalogState.maxPrice;
    const stockOk=!catalogState.onlyStock || p.stock>0;
    return queryOk&&catOk&&collectionOk&&priceOk&&stockOk;
  });
  list.sort((a,b)=>{
    if(catalogState.sort==='priceAsc') return a.price-b.price;
    if(catalogState.sort==='priceDesc') return b.price-a.price;
    if(catalogState.sort==='newest') return Number(b.newDrop)-Number(a.newDrop);
    if(catalogState.sort==='favorites') return Number(b.favorite)-Number(a.favorite);
    return Number(b.musaPick)-Number(a.musaPick)||Number(b.newDrop)-Number(a.newDrop)||Number(b.featured)-Number(a.featured);
  });
  return list;
}

function displayName(p){return p.variantLabel?`${p.name} · ${p.variantLabel}`:p.name}
function variantsOf(p){const key=p.group||p.id;return products.filter(x=>(x.group||x.id)===key)}
function groupVariants(list){
  const seen=new Map();
  list.forEach(p=>{const key=p.group||p.id;if(!seen.has(key)) seen.set(key,p);});
  return [...seen.values()].map(first=>{
    const all=variantsOf(first);
    const visible=list.filter(x=>(x.group||x.id)===(first.group||first.id));
    const main=visible.find(x=>x.stock>0)||visible[0];
    return {main,all};
  });
}
function selectVariant(btn){
  const v=products.find(p=>p.id===btn.dataset.id);
  if(!v) return;
  const cardEl=btn.closest('.product-card');
  cardEl.querySelectorAll('.variant-chip').forEach(b=>{const on=b===btn;b.classList.toggle('is-active',on);b.setAttribute('aria-pressed',on?'true':'false');});
  const label=cardEl.querySelector('.variant-current'); if(label) label.textContent=v.variantLabel;
  const price=cardEl.querySelector('.product-price'); if(price) price.textContent=money(v.price);
  const cover=cardEl.querySelector('.product-cover'); if(cover&&v.image) cover.src=v.image;
  const pill=cardEl.querySelector('.stock-pill');
  if(pill){pill.hidden=!(v.stock>0&&v.stock<=3);pill.textContent=v.stock===1?'ÚLTIMA UNIDAD':`${v.stock} DISPONIBLES`;}
  const add=cardEl.querySelector('.add-btn'); if(add){add.dataset.id=v.id;add.disabled=v.stock<=0;add.textContent=v.stock<=0?'AGOTADO':'AGREGAR A LA BOLSA ♡';}
  const link=cardEl.querySelector('.product-name a'); if(link&&!v.digital) link.href=`producto/ficha.html?id=${v.id}`;
}

// Promo 3x2: en los productos marcados con promo "3x2" (se pueden mezclar),
// cada 3 unidades la más barata va de regalo. No se suma con otros descuentos:
// el 10% (cupón o transferencia) se aplica solo al resto de la bolsa.
function promo3x2(lines){
  const units=[];
  lines.forEach(({p,qty})=>{ if(p && p.promo==='3x2') for(let i=0;i<qty;i++) units.push(p.price); });
  units.sort((a,b)=>b-a);
  const trios=Math.floor(units.length/3);
  let discount=0, trioValue=0;
  for(let t=0;t<trios;t++){ const g=units.slice(t*3,t*3+3); trioValue+=g[0]+g[1]+g[2]; discount+=g[2]; }
  return {discount, trioValue, units:units.length, missing:units.length%3===2?1:0};
}
function bagLines(){ return bag.map(x=>({p:products.find(p=>p.id===x.id),qty:x.qty})).filter(l=>l.p); }

// Cuántas unidades de cada producto real pide la bolsa (sueltos + dentro de packs).
function componentDemand(list){
  const need={};
  list.forEach(x=>{
    const p=products.find(p=>p.id===x.id); if(!p) return;
    (Array.isArray(p.bundle)?p.bundle:[p.id]).forEach(id=>{ need[id]=(need[id]||0)+x.qty; });
  });
  return need;
}
function fitsStock(list){
  const need=componentDemand(list);
  return Object.entries(need).every(([id,q])=>{ const p=products.find(p=>p.id===id); return !p || p.digital || q<=p.stock; });
}

function slugify(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}

function swapCover(btn,src){
  const cover=btn.closest('.product-card').querySelector('.product-cover');
  if(cover) cover.src=src;
  btn.parentElement.querySelectorAll('.gallery-thumb').forEach(b=>b.classList.toggle('is-active',b===btn));
}

function card(p,variants){
  variants=variants||variantsOf(p);
  const isPhysical=!p.digital;
  const image=p.image
    ? `<img class="product-cover" src="${p.image}" alt="${p.name}" loading="lazy">`
    : `<div class="product-placeholder" aria-label="${p.name}"><span>${p.category==="Beauty"?"♡":"◉"}</span></div>`;
  const gallery=(p.gallery||[]).length>1
    ? `<div class="product-gallery" aria-label="Más fotos de ${p.name}">${p.gallery.map((src,i)=>`<button type="button" class="gallery-thumb${i===0?' is-active':''}" aria-label="Ver foto ${i+1}" onclick="swapCover(this,'${src}')"><img src="${src}" alt="" loading="lazy"></button>`).join('')}</div>`
    : "";
  return `<article class="product-card ${isPhysical?"physical-product-card":"digital-product-card"}">
    <div class="product-image" style="background:${p.bg||'#f3edf0'}">
      <span class="product-badge">${p.badge||p.category}</span>${p.promo==='3x2'?'<span class="promo-3x2 promo-3x2-card">LLEVÁ 3, PAGÁ 2</span>':''}
      <button class="product-like ${p.favorite?'is-favorite':''}" aria-label="${p.favorite?'Quitar de favoritos':'Agregar a favoritos'}" onclick="toggleFavorite('${p.id}')">${p.favorite?'♥':'♡'}</button>
      ${image}
    </div>
    ${gallery}
    <div class="product-info digital-info">
      <div>
        <div class="product-name">${p.digital?`<a href="producto/${slugify(p.name)}.html">${p.name}</a>`:`<a href="producto/ficha.html?id=${p.id}">${p.name}</a>`}</div>
        <div class="product-sub">${p.sub}${p.pages ? ` · ${p.pages} páginas` : ""}</div>
      </div>
      <div class="product-price">${p.compareAt?`<s class="compare-at">${money(p.compareAt)}</s>`:''}${money(p.price)}</div>
    </div>
    ${variants.length>1?`<div class="variant-picker"><span class="variant-title">${p.variantType||'Variante'}: <b class="variant-current">${p.variantLabel||''}</b></span><div class="variant-chips" role="group" aria-label="Elegí ${String(p.variantType||'variante').toLowerCase()}">${variants.map(v=>`<button type="button" class="variant-chip${v.id===p.id?' is-active':''}${v.stock<=0?' is-out':''}" data-id="${v.id}" aria-pressed="${v.id===p.id}" onclick="selectVariant(this)">${v.variantLabel}</button>`).join('')}</div></div>`:''}
    ${isPhysical ? `<div class="stock-pill"${p.stock>0&&p.stock<=3?'':' hidden'}>${p.stock === 1 ? "ÚLTIMA UNIDAD" : `${p.stock} DISPONIBLES`}</div>` : ""}
    <p class="product-description">${p.description}</p>
    ${isPhysical ? `
      <details class="product-details physical-details">
        <summary>Ver detalles <span>＋</span></summary>
        ${p.usage?`<p><strong>Modo de uso:</strong> ${p.usage}</p>`:""}
        ${p.note?`<p><strong>Importante:</strong> ${p.note}</p>`:""}
        <ul>${(p.includes||[]).map(item=>`<li>${item}</li>`).join('')}</ul>
      </details>
    ` : `
      ${p.usage?`<p class="product-usage"><strong>Modo de uso:</strong> ${p.usage}</p>`:""}
      <details class="product-details">
        <summary>¿Qué incluye? <span>＋</span></summary>
        <ul>${(p.includes||[]).map(item=>`<li>${item}</li>`).join('')}</ul>
      </details>
    `}
    <button class="add-btn digital-add" data-id="${p.id}" onclick="addToBag(this.dataset.id)"${isPhysical&&p.stock<=0?' disabled':''}>${isPhysical&&p.stock<=0?'AGOTADO':'AGREGAR A LA BOLSA ♡'}</button>
  </article>`;
}
function renderGrid(target,list){
  const el=document.querySelector(target);
  if(!el) return;
  el.innerHTML=list.length ? groupVariants(list).map(g=>card(g.main,g.all)).join('') : '<p class="empty-results">No encontramos productos con estos filtros ♡</p>';
}

function renderCatalog(){
  const visible=getVisibleProducts();
  const digital=visible.filter(p=>p.digital);
  const physical=visible.filter(p=>!p.digital);
  renderGrid('#digitalProducts',digital);
  renderGrid('#physicalProducts',physical);
  const physicalEl=document.querySelector('#physicalProducts');
  if(physicalEl && physical.length && physical.length<6 && catalogState.category!=='Digital'){
    physicalEl.insertAdjacentHTML('beforeend','<article class="product-card coming-soon-card"><div class="coming-soon-inner"><span aria-hidden="true">✦</span><h3>Más productos muy pronto ♡</h3><p>Estamos sumando piezas seleccionadas por MUSA. Escribinos y te avisamos primero.</p><a class="btn btn-pink" href="https://wa.me/5493513394174?text=Hola%20MUSA%20quiero%20saber%20cuando%20llegan%20nuevos%20productos" target="_blank" rel="noopener">AVISAME POR WHATSAPP ♡</a></div></article>');
  }
  const count=document.querySelector('#catalogCount');
  if(count) count.textContent=`${visible.length} producto${visible.length===1?'':'s'}`;
  const categories=document.querySelector('#categoryFilters');
  if(categories) categories.innerHTML=getCategories().map(c=>`<button class="filter-chip ${catalogState.category===c?'active':''}" onclick="setCategory('${c}')">${c}</button>`).join('');
}

function setCategory(category){
  catalogState.category=category;
  renderCatalog();
}
function filterByCategory(category){
  catalogState.category=category;
  renderCatalog();
  const destination=category==='Digital'?'#shop':'#physical';
  document.querySelector(destination)?.scrollIntoView({behavior:'smooth',block:'start'});
  const panel=document.querySelector('#catalogFiltersPanel');
  if(panel) panel.hidden=false;
  const toggle=document.querySelector('#filterToggle');
  if(toggle){toggle.setAttribute('aria-expanded','true');toggle.innerHTML='<span>×</span> CERRAR FILTROS';}
}
function toggleCatalogFilters(){
  const panel=document.querySelector('#catalogFiltersPanel');
  const button=document.querySelector('#filterToggle');
  if(!panel||!button) return;
  const opening=panel.hidden;
  panel.hidden=!opening;
  button.setAttribute('aria-expanded',String(opening));
  button.innerHTML=opening?'<span>×</span> CERRAR FILTROS':'<span>☷</span> FILTRAR';
}

function setCollection(collection){
  catalogState.collection=collection;
  renderCatalog();
}

function setSort(sort){
  catalogState.sort=sort;
  renderCatalog();
}

function setPriceRange(max){
  catalogState.maxPrice=max===0?Infinity:Number(max);
  renderCatalog();
}

function setOnlyStock(checked){
  catalogState.onlyStock=checked;
  renderCatalog();
}

function toggleFavorite(id){
  const p=products.find(x=>x.id===id);
  if(!p) return;
  p.favorite=!p.favorite;
  saveFavorites();
  renderCatalog();
}

function rememberSearch(q){
  q=q.trim();
  if(!q) return;
  let searches=JSON.parse(localStorage.getItem('musaRecentSearches')||'[]');
  searches=[q,...searches.filter(x=>x.toLowerCase()!==q.toLowerCase())].slice(0,5);
  localStorage.setItem('musaRecentSearches',JSON.stringify(searches));
}

function renderRecentSearches(){
  const el=document.querySelector('#recentSearches');
  if(!el) return;
  const searches=JSON.parse(localStorage.getItem('musaRecentSearches')||'[]');
  el.innerHTML=searches.length ? searches.map(q=>`<button onclick="useRecentSearch('${q.replace(/'/g,"&#39;")}')">${q}</button>`).join('') : '<span>Sin búsquedas recientes</span>';
}

function useRecentSearch(q){
  catalogState.query=q;
  renderCatalog();
  renderRecentSearches();
  document.querySelector('#shop')?.scrollIntoView({behavior:'smooth'});
}

function renderBag(){
  bag = bag.filter(x=>products.some(p=>p.id===x.id));
  const count=bag.reduce((s,x)=>s+x.qty,0);
  document.querySelector('#bagCount').textContent=count;
  const items=document.querySelector('#bagItems');
  if(!bag.length){
    items.innerHTML='<p class="empty-bag">Tu bolsa está esperando algo lindo ✦</p>';
    document.querySelector('#bagSubtotal').textContent=money(0);
    document.querySelector('#bagTotal').textContent=money(0);
    const shippingSummaryEmpty=document.querySelector('#shippingSummaryText');
    if(shippingSummaryEmpty) shippingSummaryEmpty.textContent='—';
    document.querySelector('#discountRow').hidden=true;
    localStorage.setItem('musaBag',JSON.stringify(bag));
    return;
  }
  let total=0;
  items.innerHTML=bag.map(x=>{
    const p=products.find(p=>p.id===x.id);
    const qty=Math.max(1,Math.min(x.qty,p.stock));
    x.qty=qty;
    total+=p.price*qty;
    return `<div class="bag-item">
      <div class="bag-thumb"><img src="${p.image}" alt=""></div>
      <div><h4>${displayName(p)}</h4><small>${qty} × ${money(p.price)}</small></div>
      <button class="remove" onclick="removeFromBag('${p.id}')">×</button>
    </div>`;
  }).join('');
  document.querySelector('#bagSubtotal').textContent=money(total);
  const emailInput=document.querySelector('#buyerEmail');
  if(emailInput) emailInput.value=buyerEmail;
  const promo=promo3x2(bagLines());
  const promoRow=document.querySelector('#promoRow');
  if(promoRow){ promoRow.hidden=!promo.discount; document.querySelector('#bagPromo').textContent=money(-promo.discount); }
  const promoHint=document.querySelector('#promoHint');
  if(promoHint) promoHint.hidden=!promo.missing;
  const couponDiscount = appliedCoupon ? Math.round((total-promo.trioValue) * (appliedCouponDiscount || 0.20)) : 0;
  const discount = promo.discount + couponDiscount;
  document.querySelector('#discountRow').hidden=!appliedCoupon;
  document.querySelector('#bagDiscount').textContent=money(-couponDiscount);
  document.querySelector('#bagTotal').textContent=money(total-discount);
  const hasPhysical=bag.some(x=>{
    const p=products.find(p=>p.id===x.id);
    return p && !p.digital;
  });
  const shippingSummaryText=document.querySelector('#shippingSummaryText');
  if(shippingSummaryText) shippingSummaryText.textContent=!hasPhysical ? 'DESCARGA DIGITAL' : ((total-discount)>FREE_SHIPPING_MIN ? 'ENVÍO GRATIS · ANDREANI' : 'LINK DE ANDREANI · GRATIS DESDE $50.000');
  localStorage.setItem('musaBag',JSON.stringify(bag));
  localStorage.setItem('musaCoupon',appliedCoupon);
  const couponInput=document.querySelector('#couponInput');
  if(couponInput) couponInput.value='';
}

function addToBag(id){
  const p=products.find(p=>p.id===id);
  if(!p) return;
  if(!p.digital && p.stock<=0) return;
  const next=bag.map(x=>({...x}));
  const f=next.find(x=>x.id===id);
  if(f){ f.qty=Math.min(f.qty+1,p.digital?10:p.stock); } else { next.push({id,qty:1}); }
  if(!p.digital && !fitsStock(next)){
    alert('Ya tenés en la bolsa todas las unidades que quedan de ese producto (suelto o dentro de un pack). ♡');
    openBag(); return;
  }
  bag=next;
  renderBag();
  openBag();
}

function removeFromBag(id){
  bag=bag.filter(x=>x.id!==id);
  renderBag();
}

const drawer=document.querySelector('#bagDrawer'),backdrop=document.querySelector('#backdrop');
function openBag(){drawer.classList.add('open');backdrop.classList.add('open');drawer.setAttribute('aria-hidden','false')}
function closeBag(){drawer.classList.remove('open');backdrop.classList.remove('open');drawer.setAttribute('aria-hidden','true')}
document.querySelector('#bagBtn').onclick=openBag;
document.querySelector('#closeBag').onclick=closeBag;
backdrop.onclick=closeBag;

const overlay=document.querySelector('#searchOverlay');
document.querySelector('#searchBtn').onclick=()=>{overlay.classList.add('open');overlay.setAttribute('aria-hidden','false');renderRecentSearches();setTimeout(()=>document.querySelector('#searchInput').focus(),100)};
document.querySelector('#closeSearch').onclick=()=>{overlay.classList.remove('open');overlay.setAttribute('aria-hidden','true')};
document.querySelector('#searchInput').addEventListener('keydown',e=>{if(e.key==='Enter'){const q=e.target.value.trim();if(q){rememberSearch(q);renderRecentSearches();}}});
document.querySelector('#searchInput').addEventListener('input',e=>{
  const q=e.target.value.toLowerCase().trim();
  const hint=document.querySelector('#searchHint');
  if(!q){hint.textContent='Probá: glow, study, relax, planner...';return}
    catalogState.query=q;
  const found=getVisibleProducts();
  hint.textContent=found.length?`${found.length} resultado${found.length===1?'':'s'} encontrado${found.length===1?'':'s'} ♡`:'Todavía no encontramos eso — quizás en el próximo drop ✦';
  if(found.length) document.querySelector('#shop')?.scrollIntoView({behavior:'smooth',block:'start'});
  renderCatalog();
});

document.querySelector('#applyCoupon').onclick=async()=>{
  const input=document.querySelector('#couponInput');
  const message=document.querySelector('#couponMessage');
  const button=document.querySelector('#applyCoupon');
  const code=(input.value||'').trim().toUpperCase();
  if(!code){
    appliedCoupon='';
    localStorage.removeItem('musaCoupon');
    message.textContent='Ingresá tu código para aplicar el beneficio. ♡';
    renderBag();
    return;
  }
  button.disabled=true;
  message.textContent='Verificando código…';
  try{
    const response=await fetch('/api/validate-coupon',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code,email:buyerEmail})
    });
    const data=await response.json();
    if(!response.ok || !data.valid) throw new Error(data.error || 'coupon_invalid');
    appliedCoupon=code;
    appliedCouponDiscount=Number(data.discount || 0);
    localStorage.setItem('musaCoupon',appliedCoupon);
    localStorage.setItem('musaCouponDiscount',String(appliedCouponDiscount));
    message.textContent=`Código aplicado · ${Math.round(appliedCouponDiscount*100)}% OFF. ✦`;
    input.value='';
    renderBag();
  }catch(error){
    appliedCoupon='';
    appliedCouponDiscount=0;
    localStorage.removeItem('musaCoupon');
    localStorage.removeItem('musaCouponDiscount');
    message.textContent=error.message || 'Ese código no está disponible. ♡';
    renderBag();
  }finally{
    button.disabled=false;
  }
};

document.querySelector('#buyerEmail')?.addEventListener('input',e=>{
  buyerEmail=e.target.value.trim().toLowerCase();
  localStorage.setItem('musaBuyerEmail',buyerEmail);
});

document.querySelector('#voucherBtn').onclick=()=>{
  const text=encodeURIComponent('Hola MUSA 🎁 Quiero regalar un voucher MUSA. ¿Me cuentan las opciones y cómo puedo comprarlo?');
  window.open('https://wa.me/5493513394174?text='+text,'_blank','noopener');
};

document.querySelector('#transferBtn').onclick=()=>{
  if(!bag.length){openBag();return;}
  const subtotal=bag.reduce((sum,x)=>{
    const p=products.find(p=>p.id===x.id);
    return sum+(p?p.price*x.qty:0);
  },0);
  const promo=promo3x2(bagLines());
  const discount=Math.round((subtotal-promo.trioValue)*0.10);
  const total=subtotal-promo.discount-discount;
  const selected=bag.map(x=>{
    const p=products.find(p=>p.id===x.id);
    return p?`${x.qty} × ${displayName(p)} — ${money(p.price*x.qty)}`:null;
  }).filter(Boolean).join('\n');
  const text=encodeURIComponent(
    'Hola MUSA 💗 Quiero comprar por transferencia:\n\n'+
    selected+
    '\n\nSubtotal: '+money(subtotal)+
    (promo.discount?'\nPromo 3x2: -'+money(promo.discount):'')+
    '\n10% OFF transferencia'+(promo.discount?' (en el resto de la bolsa)':'')+': -'+money(discount)+
    '\nTOTAL A TRANSFERIR: '+money(total)+
    '\n\nAlias Mercado Pago: armar.caer.cauces.mp'+
    '\n\nYa realicé la transferencia. Les envío el comprobante por acá para confirmar la compra. '+
    (total>FREE_SHIPPING_MIN && bag.some(x=>{const p=products.find(p=>p.id===x.id);return p && !p.digital;})
      ? 'Mi compra supera $50.000, así que el envío es gratis. ♡'
      : 'Si hay productos físicos, coordinamos por este medio el link de Andreani para abonar el envío. ♡')
  );
  window.open('https://wa.me/5493513394174?text='+text,'_blank','noopener');
};

document.querySelector('#checkoutBtn').onclick=async()=>{
  if(!bag.length){openBag();return;}
  const button=document.querySelector('#checkoutBtn');
  button.disabled=true;
  button.textContent='ABRIENDO PAGO…';
  try{
    if(appliedCoupon==='BIENVENIDA10' && !buyerEmail){
      throw new Error('Para usar BIENVENIDA10 necesitamos el email con el que te sumaste a MUSA CLUB. ♡');
    }
    const response=await fetch('/api/create-preference',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({items:bag,coupon:appliedCoupon,buyerEmail})
    });
    const data=await response.json();
    if(!response.ok || !data.initPoint) throw new Error(data.error || 'checkout_unavailable');
    window.location.href=data.initPoint;
  }catch(error){
    console.warn('Checkout no disponible todavía:',error);
    const selected=bag.map(x=>{
      const p=products.find(p=>p.id===x.id);
      return p?`${x.qty} × ${displayName(p)}`:null;
    }).filter(Boolean).join('%0A');
    const hasPhysical=bag.some(x=>{
      const p=products.find(p=>p.id===x.id);
      return p && !p.digital;
    });
    const text=encodeURIComponent(
      'Hola MUSA 💗 Quiero comprar:\n'+selected+
      (hasPhysical
        ? '\n\nTengo productos físicos. ¿Me confirman el pago y luego me envían el link de Andreani para completar mis datos y abonar el envío?'
        : '\n\n¿Me pasan el medio de pago y cómo recibo los workbooks?')
    );
    window.open('https://wa.me/5493513394174?text='+text,'_blank','noopener');
  }finally{
    button.disabled=false;
    button.textContent='CONTINUAR CON MERCADO PAGO ✦';
  }
};

document.querySelector('#newsletterForm')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  const input=form.querySelector('input[type="email"]');
  const button=form.querySelector('button');
  const email=input.value.trim();
  if(!email) return;
  button.disabled=true;
  button.textContent='SUMANDO…';
  try{
    const response=await fetch('/api/newsletter',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email})
    });
    const data=await response.json();
    if(!response.ok) throw new Error(data.error || 'newsletter_error');
    form.innerHTML=data.welcomeSent===false
      ? '<strong>YA FORMÁS PARTE DE MUSA CLUB ♡</strong><span style="display:block;margin-top:8px;color:#665b63">Te damos la bienvenida. Tu código de 10% OFF para la primera compra es <strong>BIENVENIDA10</strong>. ✦</span>'
      : '<strong>YA FORMÁS PARTE DE MUSA CLUB ♡</strong><span style="display:block;margin-top:8px;color:#665b63">Te damos la bienvenida. Revisá tu mail: acabamos de enviarte un mensaje de bienvenida con todo lo que vas a recibir.</span>';
  }catch(error){
    console.warn('No se pudo completar MUSA CLUB:',error);
    button.disabled=false;
    button.textContent='ME SUMO ✦';
    let msg=form.querySelector('.newsletter-error');
    if(!msg){msg=document.createElement('small');msg.className='newsletter-error';msg.style.cssText='display:block;margin-top:10px;color:#b42318';form.appendChild(msg);}
    msg.textContent=error.message || 'No pudimos completar la suscripción. Probá nuevamente en unos segundos. ♡';
  }
});



const businessFriendsForm=document.querySelector('#businessFriendsForm');
const businessFriendsMessage=document.querySelector('#businessFriendsMessage');

businessFriendsForm?.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  const button=form.querySelector('button[type="submit"]');
  const message=businessFriendsMessage;
  button.disabled=true;
  button.textContent='ENVIANDO…';
  if(message) message.textContent='';
  const payload=Object.fromEntries(new FormData(form).entries());

  try{
    const response=await fetch('/api/business-friends',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    });
    const data=await response.json();
    if(!response.ok) throw new Error(data.error || 'No pudimos enviar la solicitud.');
    form.innerHTML='<div class="business-success"><strong>¡Solicitud recibida! ♡</strong><p>Gracias. Vamos a verificar tus datos y la vinculación con tu empresa. Te escribiremos al email que nos dejaste.</p><span>El proceso puede demorar hasta 5 días hábiles.</span></div>';
  }catch(error){
    button.disabled=false;
    button.textContent='QUIERO ACTIVAR MI BENEFICIO ✦';
    if(message) message.textContent=error.message || 'No pudimos completar la solicitud. Probá nuevamente.';
  }
});





const clubPopup=document.querySelector('#clubPopup');
const clubPopupForm=document.querySelector('#clubPopupForm');
const clubPopupClose=document.querySelector('#clubPopupClose');
const clubTab=document.querySelector('#clubTab');

function openClubPopup(){
  if(!clubPopup) return;
  clubPopup.classList.add('open');
  clubPopup.setAttribute('aria-hidden','false');
}
function closeClubPopup(){
  if(!clubPopup) return;
  clubPopup.classList.remove('open');
  clubPopup.setAttribute('aria-hidden','true');
}
clubTab?.addEventListener('click',openClubPopup);
clubPopupClose?.addEventListener('click',closeClubPopup);
clubPopup?.addEventListener('click',e=>{if(e.target===clubPopup) closeClubPopup();});
(function initClubPrompt(){
  // Si entran desde una Story o un link del club (?club=1, utm de Instagram o
  // referencia de Instagram), el cartel sale enseguida, aunque ya lo hayan visto.
  let joined=false; try{joined=localStorage.getItem('musaClubJoined')==='1'}catch(e){}
  const q=new URLSearchParams(location.search);
  const fromStory=q.get('club')==='1' || /instagram|^ig$|story/i.test((q.get('utm_source')||'')+' '+(q.get('utm_medium')||'')) || /instagram\.com/i.test(document.referrer||'');
  if(fromStory && !joined){
    try{localStorage.setItem('musaClubPromptAt',String(Date.now()))}catch(e){}
    setTimeout(()=>openClubPopup(),600);
    return;
  }
  let last=0; try{last=Number(localStorage.getItem('musaClubPromptAt')||0)}catch(e){}
  if(Date.now()-last<7*864e5) return;
  let shown=false;
  const show=()=>{ if(shown) return; shown=true; try{localStorage.setItem('musaClubPromptAt',String(Date.now()))}catch(e){} openClubPopup(); };
  document.addEventListener('mouseout',e=>{ if(!e.relatedTarget && e.clientY<8) show(); });
  if(window.matchMedia && window.matchMedia('(max-width:900px)').matches) setTimeout(show,12000);
  const club=document.querySelector('#club');
  if(club && 'IntersectionObserver' in window){
    const io=new IntersectionObserver(entries=>{ if(entries.some(en=>en.isIntersecting)){ io.disconnect(); setTimeout(show,1500); } },{threshold:.6});
    io.observe(club);
  }
})();

clubPopupForm?.addEventListener('submit',async e=>{
  e.preventDefault();
  const input=clubPopupForm.querySelector('input[type="email"]');
  const button=clubPopupForm.querySelector('button');
  const email=input.value.trim().toLowerCase();
  if(!email) return;
  button.disabled=true;
  button.textContent='SUMANDO…';
  try{
    const response=await fetch('/api/newsletter',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email})
    });
    const data=await response.json();
    if(!response.ok) throw new Error(data.error || 'No pudimos completar la suscripción.');
    buyerEmail=email;
    localStorage.setItem('musaBuyerEmail',email);
    try{localStorage.setItem('musaClubJoined','1')}catch(e){}
    clubPopupForm.innerHTML=data.welcomeSent===false
      ? '<strong class="club-success">YA SOS PARTE DE MUSA CLUB ♡</strong><span>Tu código de 10% OFF es <strong>BIENVENIDA10</strong>. Usalo en tu primera compra ✦</span>'
      : '<strong class="club-success">YA SOS PARTE DE MUSA CLUB ♡</strong><span>Revisá tu mail: te enviamos tu bienvenida y tu beneficio de 10% OFF.</span>';
    setTimeout(closeClubPopup,data.welcomeSent===false?7000:2200);
  }catch(error){
    button.disabled=false;
    button.textContent='QUIERO MI BENEFICIO ✦';
    let msg=clubPopupForm.querySelector('.club-popup-error');
    if(!msg){msg=document.createElement('small');msg.className='club-popup-error';clubPopupForm.appendChild(msg);}
    msg.textContent=error.message || 'No pudimos completar la suscripción. Probá nuevamente.';
  }
});

const nav=document.querySelector('.desktop-nav');
document.querySelector('#menuBtn').addEventListener('click',()=>nav.classList.toggle('mobile-open'));
nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>nav.classList.remove('mobile-open')));

loadProducts().catch(error=>{
  console.error(error);
  document.querySelector('#digitalProducts').innerHTML='<p class="empty-results">Estamos actualizando MUSA. Volvemos enseguida ♡</p>';
});

// Banner Día de la Madre: visible hasta mañana 19/10/2026 a las 20:00 (hora de Argentina), después se oculta solo.
(function initMomBanner(){
  const banner=document.getElementById('momBanner');
  if(!banner) return;
  const END=new Date('2026-10-19T20:00:00-03:00');
  if(new Date()<END) banner.hidden=false;
})();


/* Portada de Navidad y Reyes: carrusel, nuevos ingresos e ideas de regalo.
   Todo sale de data/products.json, así precios y stock quedan siempre al día. */
const HERO_SLIDES = [
  ['MUSA-J01','Joyas doradas'],['MUSA-G01','Para dormir'],['MUSA-E01','Para la cartera'],
  ['MUSA-PF01','Para la cartera'],['MUSA-A02','30 pares'],['MUSA-L01','Para el verano'],
  ['MUSA-P01','Set de 5'],['MUSA-PL01','Con espejo'],['MUSA-C01','Satén'],
  ['MUSA-TR01','Para el calor'],['MUSA-J02','Set de 5'],['MUSA-F02','Calor que abraza'],['MUSA-D01','Digital']
];
const NEW_IN = ['MUSA-J01','MUSA-G01','MUSA-E01','MUSA-PF01','MUSA-A02','MUSA-L01','MUSA-PL01','MUSA-C01','MUSA-P01','MUSA-TR01','MUSA-J02','MUSA-H01','MUSA-A03','MUSA-J03','MUSA-P02','MUSA-AJ01','MUSA-HP01-ROSA'];
const GIFT_IDS = ['MUSA-P02','MUSA-AJ01','MUSA-PF01','MUSA-G01','MUSA-C01','MUSA-J03','MUSA-A03','MUSA-TR01','MUSA-PL01','MUSA-E01','MUSA-H01','MUSA-L01','MUSA-P01','MUSA-J02','MUSA-A02','MUSA-J01','MUSA-HP01-ROSA'];
let heroIndex = 0, heroTimer = null;

function findMain(key){
  const list = products.filter(p => (p.group === key || p.id === key) && p.image);
  return list.find(p => Number(p.stock) > 0 || p.digital) || list[0] || null;
}
function baseName(p){ return p.name.replace(/\s+[—-]\s+.*$/,''); }
function fichaUrl(p){ return p.digital ? `producto/${slugify(p.name)}.html` : `producto/ficha.html?id=${encodeURIComponent(p.id)}`; }

function renderHome(){
  renderHeroCarousel();
  const newIn = document.querySelector('#newInProducts');
  if(newIn){
    const ids = new Set();
    NEW_IN.forEach(k => products.filter(p => p.group === k || p.id === k).forEach(p => ids.add(p.id)));
    renderGrid('#newInProducts', products.filter(p => ids.has(p.id)).slice(0, 40));
    [...newIn.children].slice(8).forEach(el => el.classList.add('new-in-extra'));
    if(newIn.children.length > 8) newIn.insertAdjacentHTML('afterend','<div class="new-in-more"><button class="btn btn-dark" type="button" onclick="this.parentElement.remove();document.querySelectorAll(\'.new-in-extra\').forEach(e=>e.classList.remove(\'new-in-extra\'))">VER TODOS LOS NUEVOS ♡</button></div>');
  }
  renderGifts(7000, document.querySelector('.gift-tabs .filter-chip'));
}

function renderHeroCarousel(){
  const track = document.querySelector('#heroTrack');
  const dots = document.querySelector('#heroDots');
  if(!track) return;
  const slides = HERO_SLIDES.map(([k, tag]) => [findMain(k), tag]).filter(([p]) => p);
  track.innerHTML = slides.map(([p, tag], i) => `
    <a class="xc-slide" href="${fichaUrl(p)}" aria-roledescription="diapositiva" aria-label="${i+1} de ${slides.length}: ${baseName(p)}">
      <div class="xc-photo"><img src="${p.image}" alt="${baseName(p)}" ${i ? 'loading="lazy"' : 'loading="eager"'}>
        <span class="xc-badge">${p.digital ? 'DIGITAL ♡' : (p.group || p.id).startsWith('MUSA-F02') ? 'FAVORITO ♡' : 'NUEVO ✦'}</span>
        <span class="xc-price">${money(p.price)}</span></div>
      <div class="xc-info"><small>${tag}</small><strong>${baseName(p)}</strong><em>Ver producto →</em></div>
    </a>`).join('');
  if(dots) dots.innerHTML = slides.map((_, i) => `<button type="button" class="xc-dot${i ? '' : ' active'}" aria-label="Ver producto ${i+1}" onclick="heroGo(${i}, true)"></button>`).join('');
  let ticking = false;
  track.addEventListener('scroll', () => {
    if(ticking) return; ticking = true;
    requestAnimationFrame(() => {
      heroIndex = Math.round(track.scrollLeft / track.clientWidth);
      document.querySelectorAll('.xc-dot').forEach((d, i) => d.classList.toggle('active', i === heroIndex));
      ticking = false;
    });
  }, { passive: true });
  const box = document.querySelector('#heroCarousel');
  ['mouseenter','touchstart','focusin'].forEach(ev => box.addEventListener(ev, stopHero, { passive: true }));
  box.addEventListener('mouseleave', startHero);
  startHero();
}
function heroGo(n, absolute){
  const track = document.querySelector('#heroTrack');
  if(!track || !track.children.length) return;
  const total = track.children.length;
  heroIndex = absolute ? n : (heroIndex + n + total) % total;
  track.scrollTo({ left: heroIndex * track.clientWidth, behavior: 'smooth' });
}
function startHero(){
  stopHero();
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  heroTimer = setInterval(() => heroGo(1), 3800);
}
function stopHero(){ if(heroTimer){ clearInterval(heroTimer); heroTimer = null; } }

function renderGifts(max, btn){
  const grid = document.querySelector('#giftGrid');
  if(!grid) return;
  document.querySelectorAll('.gift-tabs .filter-chip').forEach(b => { const on = b === btn; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  const min = max === Infinity ? 10001 : (max === 10000 ? 7001 : 0);
  const list = GIFT_IDS.map(findMain).filter(p => p && p.price >= min && p.price <= max);
  grid.innerHTML = list.map(p => `<a class="gift-card" href="${fichaUrl(p)}"><img src="${p.image}" alt="" loading="lazy"><strong>${baseName(p)}</strong><span>${money(p.price)}</span></a>`).join('');
}

// Accesibilidad de las ventanas (MUSA Club, búsqueda y bolsa):
// Escape las cierra, el foco entra al abrirlas, no se escapa con Tab
// y vuelve al botón que las abrió al cerrarlas.
(function(){
  const FOCUSABLE='a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const dialogs=[
    {el:document.querySelector('#clubPopup'),close:()=>{if(typeof closeClubPopup==='function') closeClubPopup();}},
    {el:document.querySelector('#searchOverlay'),close:()=>document.querySelector('#closeSearch')?.click()},
    {el:document.querySelector('#bagDrawer'),close:()=>{if(typeof closeBag==='function') closeBag();}}
  ].filter(d=>d.el);
  const visible=el=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
  const focusables=el=>[...el.querySelectorAll(FOCUSABLE)].filter(visible);
  const openDialog=()=>dialogs.find(d=>d.el.classList.contains('open'));
  dialogs.forEach(d=>{
    let opener=null, wasOpen=d.el.classList.contains('open');
    new MutationObserver(()=>{
      const isOpen=d.el.classList.contains('open');
      if(isOpen===wasOpen) return;
      wasOpen=isOpen;
      if(isOpen){
        opener=document.activeElement;
        setTimeout(()=>{ if(!d.el.contains(document.activeElement)){ const f=focusables(d.el); (f[0]||d.el).focus(); } },120);
      }else if(opener && document.contains(opener)){
        opener.focus(); opener=null;
      }
    }).observe(d.el,{attributes:true,attributeFilter:['class']});
  });
  document.addEventListener('keydown',e=>{
    const d=openDialog(); if(!d) return;
    if(e.key==='Escape'){ e.preventDefault(); d.close(); return; }
    if(e.key!=='Tab') return;
    const f=focusables(d.el); if(!f.length) return;
    const first=f[0], last=f[f.length-1];
    if(e.shiftKey && (document.activeElement===first || !d.el.contains(document.activeElement))){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && (document.activeElement===last || !d.el.contains(document.activeElement))){ e.preventDefault(); first.focus(); }
  });
})();
