"use strict";
/* Capa de dashboard: indicadores en vivo, arrastrar y soltar, estado del flujo.
   No modifica la lógica de app.js: solo lee su estado (original, convertido)
   y observa la tabla de resultados. */
(function(){
  const $ = id => document.getElementById(id);
  const TOTAL = 11, CIRC = 2 * Math.PI * 50;
  const PATRON = /^[0-9]{9}[A-Za-z]$/;

  const el = {
    codigo: $("codigo"), archivo: $("archivo"), zona: $("zonaCarga"), zonaTitulo: $("zonaTitulo"),
    codigoEstado: $("codigoEstado"), tabla: $("tabla"), tablaVacia: $("tablaVacia"),
    veredicto: $("veredicto"), zonaDescarga: $("zonaDescarga"), btnValidar: $("btnValidar"),
    btnConvertir: $("btnConvertir"), nota: $("notaConversion"),
    vistaOriginal: $("vistaOriginal"), vistaJpg: $("vistaJpg"), infoJpg: $("infoJpg"),
    chip: $("chipEstado"), chipTexto: $("chipTexto"),
    anillo: $("anillo"), score: $("kpiScore"), scoreSub: $("kpiScoreSub"),
    cntPasa: $("cntPasa"), cntFalla: $("cntFalla"), cntManual: $("cntManual"),
    progPasa: $("progPasa"), progFalla: $("progFalla"), progManual: $("progManual")
  };
  const tablaEl = el.tabla.closest("table");
  let autoValidarPendiente = false;

  // Estado compartido de app.js (variables globales declaradas con let).
  const leer = nombre => {
    try {
      if(nombre === "original") return typeof original !== "undefined" ? original : null;
      if(nombre === "convertido") return typeof convertido !== "undefined" ? convertido : null;
    } catch(e){}
    return null;
  };
  const kb = b => (b / 1024).toFixed(1);

  function kpi(id, estado){ $(id).dataset.estado = estado; }

  /* ---------- código de estudiante ---------- */
  function revisarCodigo(){
    const v = el.codigo.value.trim();
    const s = el.codigoEstado;
    if(!v){ s.textContent = ""; s.className = "codigo-estado"; }
    else if(PATRON.test(v)){ s.textContent = "Válido"; s.className = "codigo-estado ok"; }
    else { s.textContent = v.length + "/10"; s.className = "codigo-estado mal"; }
    intentarAutoValidar();
    actualizarFlujo();
  }
  el.codigo.addEventListener("input", () => {
    // Mejora: fuerza la letra final en mayúscula sin mover el cursor.
    const v = el.codigo.value;
    if(/[a-z]$/.test(v) && v.length === 10){
      el.codigo.value = v.toUpperCase();
      el.codigo.dispatchEvent(new Event("input"));
      return;
    }
    revisarCodigo();
  });

  /* ---------- arrastrar y soltar ---------- */
  ["dragenter","dragover"].forEach(t => el.zona.addEventListener(t, e => {
    e.preventDefault(); el.zona.classList.add("arrastrando");
  }));
  ["dragleave","drop"].forEach(t => el.zona.addEventListener(t, e => {
    e.preventDefault(); el.zona.classList.remove("arrastrando");
  }));
  el.zona.addEventListener("drop", e => {
    const f = e.dataTransfer.files;
    if(!f || !f.length || !f[0].type.startsWith("image/")) return;
    const dt = new DataTransfer(); dt.items.add(f[0]);
    el.archivo.files = dt.files;
    el.archivo.dispatchEvent(new Event("change"));
  });

  /* Al cambiar de foto se limpia el resultado anterior, que ya no aplica. */
  el.archivo.addEventListener("change", () => {
    const f = el.archivo.files[0];
    if(!f) return;
    el.zona.classList.add("cargada");
    el.zonaTitulo.textContent = f.name;
    el.tabla.innerHTML = "";
    el.veredicto.className = ""; el.veredicto.style.display = "none";
    el.zonaDescarga.style.display = "none";
    el.btnConvertir.style.display = "none";
    el.nota.style.display = "none";
    autoValidarPendiente = true;
  });

  /* ---------- vistas previas ---------- */
  function marcarMarco(img){
    new MutationObserver(() => {
      img.parentElement.classList.toggle("con-imagen", !!img.getAttribute("src"));
    }).observe(img, {attributes: true, attributeFilter: ["src"]});
  }
  marcarMarco(el.vistaOriginal); marcarMarco(el.vistaJpg);

  /* ---------- KPIs técnicos (desde el JPG entregable) ---------- */
  function actualizarKpis(){
    const c = leer("convertido"), o = leer("original");
    if(!c){ return; }
    const dimOk = c.width === 240 && c.height === 288;
    $("kpiDim").textContent = c.width + " × " + c.height;
    $("kpiDimBadge").textContent = dimOk ? "Exacta" : "Requiere ajuste";
    kpi("kpiDimCard", dimOk ? "ok" : "mal");

    const pesoOk = c.bytes < 50 * 1024;
    $("kpiPeso").innerHTML = kb(c.bytes) + "<small> kb</small>";
    $("kpiPesoBarra").style.width = Math.min(100, c.bytes / (50 * 1024) * 100) + "%";
    kpi("kpiPesoCard", pesoOk ? "ok" : "mal");

    const objetos = c.objetos > 0;
    const pct = c.analisis ? c.analisis.pctBlanco : 0;
    $("kpiFondo").innerHTML = (objetos ? "Objetos" : pct.toFixed(0) + "<small> %</small>");
    $("kpiFondoBarra").style.width = Math.min(100, pct) + "%";
    kpi("kpiFondoCard", !objetos && pct >= 70 ? "ok" : "mal");

    const dOrig = o && o.dpi;
    $("kpiDpi").innerHTML = "300<small> dpi</small>";
    $("kpiDpiSub").textContent = "Original: " + (dOrig ? dOrig + " dpi" : "no declarado");
    if(dOrig && dOrig >= 300){ $("kpiDpiBadge").textContent = "Cumple"; kpi("kpiDpiCard", "ok"); }
    else if(c.adapta){ $("kpiDpiBadge").textContent = "Grabado en salida"; kpi("kpiDpiCard", "ok"); }
    else if(!dOrig){ $("kpiDpiBadge").textContent = "Revisar nitidez"; kpi("kpiDpiCard", "aviso"); }
    else { $("kpiDpiBadge").textContent = "Requiere ajuste"; kpi("kpiDpiCard", "mal"); }

    intentarAutoValidar();
    actualizarFlujo();
  }
  /* Mejora: con código válido y foto cargada, valida sola (una vez por foto). */
  function intentarAutoValidar(){
    if(!autoValidarPendiente) return;
    const o = leer("original"), f = el.archivo.files[0];
    if(!o || !f || o.name !== f.name) return;              // la foto nueva aún carga
    if(!/^JPG convertido/.test(el.infoJpg.textContent)) return;
    if(!PATRON.test(el.codigo.value.trim()) || el.btnValidar.disabled) return;
    autoValidarPendiente = false;
    el.btnValidar.click();
  }
  new MutationObserver(actualizarKpis).observe(el.infoJpg, {childList: true, characterData: true, subtree: true});

  /* ---------- resultado: anillo, contadores y progreso ---------- */
  function actualizarResultado(){
    const filas = el.tabla.querySelectorAll(".estado");
    const n = {pasa: 0, falla: 0, manual: 0};
    filas.forEach(s => {
      if(s.classList.contains("pasa")) n.pasa++;
      else if(s.classList.contains("falla")) n.falla++;
      else n.manual++;
    });
    const total = filas.length || TOTAL;
    const hay = filas.length > 0;

    tablaEl.classList.toggle("oculta", !hay);
    el.tablaVacia.classList.toggle("visible", !hay);

    el.cntPasa.textContent = n.pasa; el.cntFalla.textContent = n.falla; el.cntManual.textContent = n.manual;
    el.progPasa.style.width = (n.pasa / total * 100) + "%";
    el.progManual.style.width = (n.manual / total * 100) + "%";
    el.progFalla.style.width = (n.falla / total * 100) + "%";

    el.score.innerHTML = n.pasa + "<small>/" + total + "</small>";
    el.anillo.style.strokeDashoffset = CIRC * (1 - n.pasa / total);
    const tarjeta = el.anillo.closest(".kpi");
    if(!hay){ tarjeta.dataset.estado = "neutro"; }
    else tarjeta.dataset.estado = (n.pasa === total && el.veredicto.classList.contains("ok")) ? "ok" : "mal";

    if(!hay) el.scoreSub.textContent = leer("original") ? "Pulsa Validar foto" : "Sube una foto para empezar";
    else if(el.veredicto.classList.contains("ok")) el.scoreSub.textContent = "Lista para descargar";
    else {
      const pend = n.falla + n.manual;
      el.scoreSub.textContent = pend + (pend === 1 ? " punto por corregir" : " puntos por corregir");
    }
    actualizarFlujo();
  }
  new MutationObserver(actualizarResultado).observe(el.tabla, {childList: true});
  new MutationObserver(actualizarResultado).observe(el.veredicto, {attributes: true, attributeFilter: ["class"]});

  /* Mejora: cambiar una casilla de verificación revalida al instante. */
  ["c1","c2","c3","c4"].forEach(id => $(id).addEventListener("change", () => {
    if(el.tabla.children.length && !el.btnValidar.disabled) el.btnValidar.click();
    else actualizarFlujo();
  }));

  /* ---------- estado general y pasos de la barra lateral ---------- */
  function paso(id, estado){
    const n = $(id); n.classList.remove("activo","hecho","error");
    if(estado) n.classList.add(estado);
  }
  function actualizarFlujo(){
    const hayFoto = !!leer("original");
    const codigoOk = PATRON.test(el.codigo.value.trim());
    const validado = el.tabla.children.length > 0;
    const ok = el.veredicto.classList.contains("ok");
    const checksOk = ["c1","c2","c3","c4"].every(id => $(id).checked);

    paso("nav1", hayFoto && codigoOk ? "hecho" : "activo");
    paso("nav2", !validado ? (hayFoto && codigoOk ? "activo" : "") : (ok ? "hecho" : "error"));
    paso("nav3", checksOk ? (validado ? "hecho" : "") : "error");
    paso("nav4", ok ? "activo" : "");

    let estado = "vacio", texto = "Esperando foto";
    if(hayFoto && !validado){ estado = "listo"; texto = codigoOk ? "Lista para validar" : "Falta el código"; }
    else if(validado && ok){ estado = "ok"; texto = "Foto válida"; }
    else if(validado){ estado = "revisar"; texto = "Requiere correcciones"; }
    else if(codigoOk){ estado = "listo"; texto = "Falta la foto"; }
    el.chip.dataset.estado = estado; el.chipTexto.textContent = texto;
  }

  revisarCodigo();
  actualizarResultado();
})();
