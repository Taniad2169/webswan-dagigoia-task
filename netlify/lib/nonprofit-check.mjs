// Grace's free "is your nonprofit website compliant and ready?" check (Tania, Dec 24 2026), built from the four-pillar
// checklist she pasted: legal and tax disclosures, financial and donor-trust proof, donation set-up, and privacy, security and
// accessibility. The score is computed by code from what is really on the homepage and its links (never invented by an AI),
// then explained item by item in English, Spanish or Brazilian Portuguese. It is a readiness check, not legal advice, and it
// says honestly what it could not see.
import dns from "node:dns/promises";
import net from "node:net";

// ---- safe fetching of a public website (this endpoint is public, so it must never reach private networks) -------------------
export function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (v === 6) { const x = ip.toLowerCase(); return x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80") || x.startsWith("::ffff:") && isPrivateIp(x.slice(7)); }
  return true;
}
export async function assertPublicUrl(raw, lookup = (h) => dns.lookup(h, { all: true })) {
  let u; try { u = new URL(raw); } catch (e) { throw new Error("That does not look like a web address."); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http and https addresses can be checked.");
  if (u.port && !["80", "443"].includes(u.port)) throw new Error("That address cannot be checked.");
  const host = u.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost") || !host.includes(".") && !net.isIP(host)) throw new Error("That address cannot be checked.");
  if (net.isIP(host)) { if (isPrivateIp(host)) throw new Error("That address cannot be checked."); return u; }
  const addrs = await lookup(host);
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("That address cannot be checked.");
  return u;
}
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; WebSwanReadinessCheck/1.0; +https://www.thewebswan.com)", accept: "text/html,application/xhtml+xml" };
export async function fetchSiteHtml(raw, deps = {}) {
  const f = deps.fetch || fetch, check = deps.assert || assertPublicUrl;
  let url = String(raw || "").trim().replace(/[).,;]+$/, ""); if (!/^https?:\/\//i.test(url)) url = "https://" + url;
  for (let hop = 0; hop < 4; hop++) {
    const u = await check(url);
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await f(u.href, { signal: ctl.signal, redirect: "manual", headers: HEADERS });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), u.href).href; continue; }
      if (!r.ok) throw new Error("The website answered with an error (" + r.status + ").");
      return { url: u.href, html: (await r.text()).slice(0, 800000) };
    } finally { clearTimeout(t); }
  }
  throw new Error("The website sent us in a circle of redirects.");
}

// ---- the scoring (pure, tested) -------------------------------------------------------------------------------------------
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<svg[\s\S]*?<\/svg>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
function links(html) { const out = []; const re = /<a\b[^>]*?href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi; let m; while ((m = re.exec(html))) out.push({ href: m[1], text: strip(m[2]) }); return out; }

// Each item: weight, area, a check returning 0..1, and the words (label, why) in three languages.
const ITEMS = [
  { k: "ein", w: 8, area: "legal", f: (c) => (/\bEIN\b|employer identification|tax id/i.test(c.text) && /\b\d{2}-\d{7}\b/.test(c.text) ? 1 : /\b\d{2}-\d{7}\b/.test(c.text) ? 0.5 : 0),
    en: ["EIN shown", "Funders and donors look for your legal name and EIN in the footer and on the donation page so they can verify you with the IRS."],
    es: ["EIN visible", "Donantes y fundaciones buscan su nombre legal y su EIN en el pie de pagina y en la pagina de donaciones para verificarle con el IRS."],
    pt: ["EIN visivel", "Doadores e fundacoes procuram seu nome legal e seu EIN no rodape e na pagina de doacoes para verificar voce no IRS."] },
  { k: "taxstatus", w: 8, area: "legal", f: (c) => ((/501\s*\(?c\)?\s*\(?3\)?/i.test(c.text) ? 0.5 : 0) + (/tax[- ]deductible/i.test(c.text) ? 0.5 : 0)),
    en: ["501(c)(3) status and a tax-deductibility statement", "Donors need to see your tax-exempt status and a clear tax-deductible statement before they give. Only registered nonprofits can say gifts are tax-deductible."],
    es: ["Estatus 501(c)(3) y declaracion de deducibilidad", "Los donantes necesitan ver su estatus exento de impuestos y una declaracion clara de deducibilidad antes de donar. Solo las organizaciones registradas pueden decir que las donaciones son deducibles."],
    pt: ["Status 501(c)(3) e declaracao de dedutibilidade", "Os doadores precisam ver seu status isento de impostos e uma declaracao clara de dedutibilidade antes de doar. Somente organizacoes registradas podem dizer que as doacoes sao dedutiveis."] },
  { k: "statedisc", w: 6, area: "legal", f: (c) => (c.has(/state (nonprofit |charitable )?disclosure|charitable solicitation|attorney general|charities (bureau|registry|division)|registration (no|number)|registered with the (state|department)|consumer services/i) ? 1 : 0),
    en: ["State charitable-solicitation disclosures", "Many states want a registration notice, or exact wording, on pages where you ask the public for money. A 'State Disclosures' page linked from the footer is the usual fix. A nonprofit attorney should confirm the wording for your states."],
    es: ["Avisos estatales de solicitud de donaciones", "Muchos estados exigen un aviso de registro, o un texto exacto, en las paginas donde se piden donaciones. Una pagina de 'Divulgaciones estatales' enlazada desde el pie de pagina es la solucion comun. Un abogado de organizaciones sin fines de lucro debe confirmar el texto."],
    pt: ["Avisos estaduais de solicitacao de doacoes", "Muitos estados exigem um aviso de registro, ou um texto exato, nas paginas em que se pedem doacoes. Uma pagina de 'Divulgacoes estaduais' ligada no rodape e a solucao comum. Um advogado de organizacoes sem fins lucrativos deve confirmar o texto."] },
  { k: "contact", w: 8, area: "legal", f: (c) => ((c.address ? 0.5 : 0) + (c.phone ? 0.25 : 0) + (c.orgEmail ? 0.25 : 0)),
    en: ["Real contact details: street address, phone and an organization email", "A mailing address, a working phone number and an email on your own domain (not Gmail or Yahoo) show there are real people behind the cause."],
    es: ["Datos de contacto reales: direccion, telefono y correo de la organizacion", "Una direccion postal, un telefono que funcione y un correo con su propio dominio (no Gmail ni Yahoo) muestran que hay personas reales detras de la causa."],
    pt: ["Contatos reais: endereco, telefone e e-mail da organizacao", "Um endereco postal, um telefone que funcione e um e-mail com o seu proprio dominio (nao Gmail ou Yahoo) mostram que ha pessoas reais por tras da causa."] },
  { k: "board", w: 6, area: "trust", f: (c) => (c.has(/board of directors|our board|board members|leadership|our team|meet the team|executive director|staff/i) ? 1 : 0),
    en: ["Board and leadership shown", "Naming your board and leaders proves real oversight, and many funders will not look at a group that does not show who runs it."],
    es: ["Junta directiva y liderazgo visibles", "Mostrar a su junta y a sus lideres demuestra supervision real, y muchos financiadores no consideran a un grupo que no muestra quien lo dirige."],
    pt: ["Diretoria e lideranca visiveis", "Mostrar sua diretoria e seus lideres prova supervisao real, e muitos financiadores nao consideram um grupo que nao mostra quem o dirige."] },
  { k: "financials", w: 8, area: "trust", f: (c) => (c.has(/form 990|\b990\b|annual report|financials?\b|financial statements?|audited|determination letter|transparency/i) ? 1 : 0),
    en: ["Financial transparency: Form 990, annual report or financials", "Funders check how money is spent. Publishing your recent Form 990, your IRS determination letter and an annual report builds trust quickly."],
    es: ["Transparencia financiera: Formulario 990, informe anual o finanzas", "Los financiadores revisan como se gasta el dinero. Publicar su Formulario 990 reciente, su carta de determinacion del IRS y un informe anual genera confianza rapidamente."],
    pt: ["Transparencia financeira: Formulario 990, relatorio anual ou financas", "Os financiadores verificam como o dinheiro e gasto. Publicar seu Formulario 990 recente, sua carta de determinacao do IRS e um relatorio anual gera confianca rapidamente."] },
  { k: "seals", w: 4, area: "trust", f: (c) => (c.has(/candid|guidestar|charity navigator|wise giving|better business bureau|\bbbb\b/i) ? 1 : 0),
    en: ["Third-party trust seal (only if earned)", "A real Candid (GuideStar), Charity Navigator or BBB Wise Giving seal helps donors trust you. Never show a seal you have not earned."],
    es: ["Sello de confianza de terceros (solo si lo ha ganado)", "Un sello real de Candid (GuideStar), Charity Navigator o BBB Wise Giving ayuda a los donantes a confiar. Nunca muestre un sello que no haya obtenido."],
    pt: ["Selo de confianca de terceiros (somente se conquistado)", "Um selo real da Candid (GuideStar), Charity Navigator ou BBB Wise Giving ajuda os doadores a confiar. Nunca mostre um selo que voce nao conquistou."] },
  { k: "impact", w: 6, area: "trust", f: (c) => (c.has(/our impact|impact report|results|outcomes|testimonials?|success stor|how (your|we) (gift|donation|funds)|where your (money|donation)/i) ? 1 : 0),
    en: ["Proof of impact", "Specific, measurable results with real photos or stories show what a gift actually does. 'Your $25 provides ...' beats general claims."],
    es: ["Prueba del impacto", "Resultados especificos y medibles con fotos o historias reales muestran lo que realmente logra una donacion. 'Con $25 se logra ...' supera las afirmaciones generales."],
    pt: ["Prova de impacto", "Resultados especificos e mensuraveis com fotos ou historias reais mostram o que uma doacao realmente faz. 'Com $25 voce garante ...' vale mais do que afirmacoes gerais."] },
  { k: "mission", w: 6, area: "trust", f: (c) => (c.has(/\bour mission\b|\bmission\b|who we serve|about us|\babout\b/i) ? 1 : 0),
    en: ["A clear mission and About page", "Visitors decide in seconds whether you are real and what you do. A short mission statement and an About page answer both."],
    es: ["Mision clara y pagina 'Quienes somos'", "Los visitantes deciden en segundos si usted es real y que hace. Una mision breve y una pagina 'Quienes somos' responden ambas cosas."],
    pt: ["Missao clara e pagina 'Sobre nos'", "Os visitantes decidem em segundos se voce e real e o que faz. Uma missao curta e uma pagina 'Sobre nos' respondem as duas coisas."] },
  { k: "donate", w: 8, area: "donate", f: (c) => (c.links.some((l) => /donat|give|contribut|support us/i.test(l.text + " " + l.href)) || /<button[^>]*>[^<]*(donat|give)/i.test(c.html) ? 1 : 0),
    en: ["A clear Donate button or link", "If a visitor cannot find how to give in a few seconds, the gift is lost. A Donate button should be visible on every page."],
    es: ["Un boton o enlace de Donar claro", "Si un visitante no encuentra como donar en pocos segundos, se pierde la donacion. El boton de Donar debe verse en todas las paginas."],
    pt: ["Um botao ou link de Doar claro", "Se um visitante nao encontra como doar em poucos segundos, a doacao e perdida. O botao de Doar deve aparecer em todas as paginas."] },
  { k: "processor", w: 4, area: "donate", f: (c) => (c.has(/givebutter|donorbox|give ?lively|stripe|paypal|classy|zeffy|network for good|bloomerang|neon ?one|keela|every\.org|gofundme/i) ? 1 : 0),
    en: ["An established, secure payment processor", "Use a known donation platform (for example Givebutter, Donorbox, Give Lively, Stripe or PayPal Giving Fund) so card data is never handled on your own site."],
    es: ["Un procesador de pagos conocido y seguro", "Use una plataforma de donaciones reconocida (por ejemplo Givebutter, Donorbox, Give Lively, Stripe o PayPal Giving Fund) para que los datos de tarjetas nunca pasen por su propio sitio."],
    pt: ["Um processador de pagamentos conhecido e seguro", "Use uma plataforma de doacoes conhecida (por exemplo Givebutter, Donorbox, Give Lively, Stripe ou PayPal Giving Fund) para que os dados de cartao nunca passem pelo seu proprio site."] },
  { k: "recurring", w: 3, area: "donate", f: (c) => (c.has(/monthly|recurring|every month|sustainer|matching gift|employer match/i) ? 1 : 0),
    en: ["Monthly giving or employer matching offered", "A monthly option, and an employer-match lookup, raise the size and the lifetime value of gifts."],
    es: ["Donacion mensual o aporte equivalente del empleador", "Una opcion mensual, y una busqueda de aporte equivalente del empleador, aumentan el tamano y el valor de las donaciones."],
    pt: ["Doacao mensal ou contrapartida do empregador", "Uma opcao mensal, e uma consulta de contrapartida do empregador, aumentam o tamanho e o valor das doacoes."] },
  { k: "https", w: 6, area: "privacy", f: (c) => (/^https:\/\//i.test(c.finalUrl) ? 1 : 0),
    en: ["Secure connection (HTTPS)", "The whole site, not only the donation page, should load over HTTPS. Browsers warn visitors about sites that do not."],
    es: ["Conexion segura (HTTPS)", "Todo el sitio, no solo la pagina de donaciones, debe cargar con HTTPS. Los navegadores advierten a los visitantes sobre los sitios que no lo hacen."],
    pt: ["Conexao segura (HTTPS)", "O site inteiro, nao apenas a pagina de doacoes, deve carregar com HTTPS. Os navegadores alertam os visitantes sobre sites que nao o fazem."] },
  { k: "privacy", w: 5, area: "privacy", f: (c) => (c.links.some((l) => /privacy/i.test(l.text + " " + l.href)) ? 1 : 0),
    en: ["Privacy policy", "A privacy policy that says how donor information is collected and protected, and that you never sell or trade donor lists, is expected by donors and by payment platforms."],
    es: ["Politica de privacidad", "Donantes y plataformas de pago esperan una politica de privacidad que explique como se recopila y protege la informacion de los donantes, y que nunca vende ni intercambia listas de donantes."],
    pt: ["Politica de privacidade", "Doadores e plataformas de pagamento esperam uma politica de privacidade que explique como as informacoes dos doadores sao coletadas e protegidas, e que voce nunca vende nem troca listas de doadores."] },
  { k: "donorprivacy", w: 2, area: "privacy", f: (c) => (c.has(/donor privacy|never sell|do not sell|we (do not|don't) (sell|share|rent)/i) ? 1 : 0),
    en: ["Donor-privacy promise", "A plain promise that donor lists are never sold, rented or traded is one of the strongest trust signals you can add."],
    es: ["Promesa de privacidad del donante", "Una promesa clara de que las listas de donantes nunca se venden, alquilan ni intercambian es una de las senales de confianza mas fuertes."],
    pt: ["Promessa de privacidade do doador", "Uma promessa clara de que as listas de doadores nunca sao vendidas, alugadas ou trocadas e um dos sinais de confianca mais fortes."] },
  { k: "cookies", w: 3, area: "privacy", f: (c) => (/cookie[-_ ]?(consent|banner|notice|bar)|cookiebot|onetrust|termly|iubenda|cookieyes|we use cookies|usercentrics/i.test(c.html) ? 1 : 0),
    en: ["Cookie notice and privacy controls", "If your site uses analytics or ad pixels, a cookie notice and a way to opt out help with state privacy laws."],
    es: ["Aviso de cookies y controles de privacidad", "Si su sitio usa analitica o pixeles publicitarios, un aviso de cookies y una forma de no participar ayudan con las leyes estatales de privacidad."],
    pt: ["Aviso de cookies e controles de privacidade", "Se o seu site usa analise ou pixels de anuncios, um aviso de cookies e uma forma de recusar ajudam com as leis estaduais de privacidade."] },
  { k: "a11ystatement", w: 3, area: "privacy", f: (c) => (c.links.some((l) => /accessib/i.test(l.text + " " + l.href)) || /accessibility statement/i.test(c.text) ? 1 : 0),
    en: ["Accessibility statement", "An accessibility statement shows you take ADA and WCAG seriously and tells visitors how to ask for help. Real fixes matter more than an add-on widget alone."],
    es: ["Declaracion de accesibilidad", "Una declaracion de accesibilidad muestra que toma en serio la ADA y las WCAG, e indica a los visitantes como pedir ayuda. Las correcciones reales importan mas que un widget por si solo."],
    pt: ["Declaracao de acessibilidade", "Uma declaracao de acessibilidade mostra que voce leva a serio a ADA e as WCAG, e diz aos visitantes como pedir ajuda. Correcoes reais importam mais do que apenas um widget."] },
  { k: "alt", w: 3, area: "privacy", f: (c) => (c.imgs === 0 ? 1 : c.imgsWithAlt / c.imgs >= 0.9 ? 1 : c.imgsWithAlt / c.imgs >= 0.5 ? 0.5 : 0),
    en: ["Images have descriptive alt text", "Screen-reader users, and search engines, rely on alt text. Missing alt text is one of the most common accessibility complaints."],
    es: ["Las imagenes tienen texto alternativo descriptivo", "Los usuarios de lectores de pantalla, y los buscadores, dependen del texto alternativo. Su ausencia es una de las quejas de accesibilidad mas comunes."],
    pt: ["As imagens tem texto alternativo descritivo", "Usuarios de leitores de tela, e os buscadores, dependem do texto alternativo. A falta dele e uma das reclamacoes de acessibilidade mais comuns."] },
  { k: "structure", w: 3, area: "privacy", f: (c) => ((c.h1 === 1 ? 0.5 : 0) + (c.viewport ? 0.5 : 0)),
    en: ["Clear page structure and a mobile-ready layout", "One main heading (H1) per page and a mobile viewport setting help accessibility, search ranking and the many donors who give from a phone."],
    es: ["Estructura de pagina clara y diseno para moviles", "Un encabezado principal (H1) por pagina y la configuracion para moviles ayudan a la accesibilidad, al posicionamiento y a los muchos donantes que dan desde el telefono."],
    pt: ["Estrutura de pagina clara e layout para celular", "Um titulo principal (H1) por pagina e a configuracao para celular ajudam a acessibilidade, o posicionamento e os muitos doadores que doam pelo telefone."] },
];
export const NP_AREAS = { legal: { en: "Legal and tax disclosures", es: "Divulgaciones legales y fiscales", pt: "Divulgacoes legais e fiscais" }, trust: { en: "Donor trust and governance", es: "Confianza del donante y gobierno", pt: "Confianca do doador e governanca" }, donate: { en: "Donations", es: "Donaciones", pt: "Doacoes" }, privacy: { en: "Privacy, security and accessibility", es: "Privacidad, seguridad y accesibilidad", pt: "Privacidade, seguranca e acessibilidade" } };
export const NP_TOTAL = ITEMS.reduce((a, i) => a + i.w, 0); // 100
const L = (l) => (l === "es" || l === "pt" ? l : "en");

export function ratingFor(score, lang = "en") {
  const key = score >= 85 ? 0 : score >= 65 ? 1 : score >= 40 ? 2 : 3;
  return { en: ["Strong", "Needs some work", "Needs real work", "Not ready yet"], es: ["Solido", "Necesita algo de trabajo", "Necesita trabajo real", "Todavia no esta listo"], pt: ["Solido", "Precisa de algum trabalho", "Precisa de trabalho real", "Ainda nao esta pronto"] }[L(lang)][key];
}
export function scoreNonprofitSite({ url, html }, lang = "en") {
  const h = String(html || ""); const text = strip(h); const lk = links(h);
  const hay = text + " " + lk.map((l) => l.text + " " + l.href).join(" ");
  const imgs = (h.match(/<img\b[^>]*>/gi) || []);
  const emails = (h.match(/mailto:([^"'?\s>]+)/gi) || []).map((m) => m.slice(7).toLowerCase());
  const c = { html: h, text, links: lk, finalUrl: String(url || ""), has: (re) => re.test(hay),
    address: /\b\d{1,6}\s+[A-Za-z0-9.' -]{2,40}\s(?:street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|drive|dr\.?|lane|ln\.?|way|court|ct\.?|suite|ste\.?|plaza|pkwy|parkway)\b|P\.?\s?O\.?\s?Box\s*\d+/i.test(text),
    phone: /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(text) || /href=["']tel:/i.test(h),
    orgEmail: emails.some((e) => !/@(gmail|yahoo|hotmail|outlook|aol|icloud|live|msn)\./i.test(e)),
    imgs: imgs.length, imgsWithAlt: imgs.filter((i) => /\balt=["'][^"']+["']/i.test(i)).length,
    h1: (h.match(/<h1\b/gi) || []).length, viewport: /<meta[^>]+name=["']viewport["']/i.test(h) };
  const lg = L(lang); let total = 0; const items = [];
  for (const it of ITEMS) {
    const frac = Math.max(0, Math.min(1, Number(it.f(c)) || 0)); total += it.w * frac;
    items.push({ key: it.k, area: it.area, areaLabel: NP_AREAS[it.area][lg], weight: it.w, earned: Math.round(it.w * frac * 10) / 10, status: frac >= 1 ? "ok" : frac > 0 ? "partial" : "missing", label: it[lg][0], why: it[lg][1] });
  }
  const score = Math.round(total);
  return { score, rating: ratingFor(score, lg), items, missing: items.filter((i) => i.status !== "ok").sort((a, b) => b.weight - a.weight), pagesChecked: 1, finalUrl: c.finalUrl };
}
export const NP_NOTE = {
  en: "We read your homepage and the links on it. Pages you must log in to, content built only by scripts, and text inside images may not be visible to us, so 'missing' means we could not find it, not always that it does not exist. This is a readiness check, not legal advice: have a nonprofit attorney confirm your disclosures for the states where you ask for gifts.",
  es: "Leimos su pagina principal y los enlaces que tiene. Las paginas que requieren iniciar sesion, el contenido creado solo con scripts y el texto dentro de imagenes pueden no ser visibles para nosotros, asi que 'falta' significa que no lo encontramos, no siempre que no exista. Es una revision de preparacion, no asesoria legal: pida a un abogado de organizaciones sin fines de lucro que confirme sus divulgaciones en los estados donde pide donaciones.",
  pt: "Lemos sua pagina inicial e os links dela. Paginas que exigem login, conteudo criado apenas por scripts e texto dentro de imagens podem nao ser visiveis para nos, entao 'falta' significa que nao encontramos, nem sempre que nao exista. E uma verificacao de preparacao, nao aconselhamento juridico: peca a um advogado de organizacoes sem fins lucrativos que confirme suas divulgacoes nos estados onde voce pede doacoes."
};
