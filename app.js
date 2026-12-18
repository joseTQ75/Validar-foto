"use strict";
/* Validador de foto — Carné universitario (requisitos SUNEDU).
   Sin dependencias: todo el análisis y la conversión ocurren en el navegador. */
const $ = id => document.getElementById(id);
const codigoEl = $("codigo"), archivoEl = $("archivo");
const btnValidar = $("btnValidar"), btnConvertir = $("btnConvertir");
const vistaOriginal = $("vistaOriginal"), vistaJpg = $("vistaJpg");
const infoOriginal = $("infoOriginal"), infoJpg = $("infoJpg");
const tabla = $("tabla"), veredicto = $("veredicto");
const zonaDescarga = $("zonaDescarga"), btnDescargar = $("btnDescargar");
const nombreFinal = $("nombreFinal"), notaConversion = $("notaConversion");

const ANCHO = 240, ALTO = 288, MAX_KB = 50, DPI_OBJETIVO = 300;

let original = null;   // {img, width, height, bytes, name, ext, dpi}
let convertido = null; // {blob, dataUrl, bytes, width, height, adapta, analisis, blanqueado, fondoRechazado, objetos}
let ultimoFalloAuto = false; // ¿hay fallos que la conversión automática puede corregir?

/* ---------- utilidades ---------- */
function fila(req, estado, textoEstado, detalle){
  const tr = document.createElement("tr");
  tr.innerHTML = "<td></td><td></td><td></td>";
  tr.children[0].textContent = req;
  const e = document.createElement("span");
  e.className = "estado " + estado; e.textContent = textoEstado;
  tr.children[1].appendChild(e);
  tr.children[2].textContent = detalle;
  tabla.appendChild(tr);
}

function leerDpiJpeg(buf){
  try{
    const v = new DataView(buf);
    if(v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while(off < v.byteLength - 8){
      if(v.getUint8(off) !== 0xFF) break;
      const marca = v.getUint8(off+1), len = v.getUint16(off+2);
      if(marca === 0xE0){
        const id = String.fromCharCode(v.getUint8(off+4), v.getUint8(off+5),
                                       v.getUint8(off+6), v.getUint8(off+7));
        if(id === "JFIF"){
          const unidad = v.getUint8(off+11);
          const xd = v.getUint16(off+12), yd = v.getUint16(off+14);
          if(unidad === 1) return Math.min(xd, yd);
          if(unidad === 2) return Math.round(Math.min(xd, yd) * 2.54);
        }
      }
      off += 2 + len;
    }
  }catch(e){ /* sin metadatos legibles */ }
  return null;
}

function leerDpiPng(buf){
  try{
    const v = new DataView(buf);
    let off = 8;
    while(off < v.byteLength - 12){
      const len = v.getUint32(off);
      const tipo = String.fromCharCode(v.getUint8(off+4), v.getUint8(off+5),
                                       v.getUint8(off+6), v.getUint8(off+7));
      if(tipo === "pHYs"){
        const ppx = v.getUint32(off+8), ppy = v.getUint32(off+12);
        if(v.getUint8(off+16) === 1) return Math.round(Math.min(ppx, ppy) * 0.0254);
      }
      off += 12 + len;
    }
  }catch(e){}
  return null;
}

// Graba los dpi en la cabecera JFIF del JPG generado por el canvas.
// Si el JPG ya trae JFIF lo parchea a 300 dpi; si no lo trae (canvas de
// Chrome/Edge) inserta un segmento JFIF nuevo justo tras el SOI para que
// Windows muestre 300 ppp en vez de 96 ppp.
function fijarDpiJpeg(dataUrl, dpi){
  const bin = atob(dataUrl.split(",")[1]);
  const bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const aBytes = b => {
    let s = "";
    const trozo = 8192;
    for(let i = 0; i < b.length; i += trozo)
      s += String.fromCharCode.apply(null, b.subarray(i, i + trozo));
    return "data:image/jpeg;base64," + btoa(s);
  };
  if(!(bytes[0] === 0xFF && bytes[1] === 0xD8)) return dataUrl;
  const esJfif = bytes.length > 17 && bytes[2] === 0xFF && bytes[3] === 0xE0 &&
    bytes[6] === 0x4A && bytes[7] === 0x46 && bytes[8] === 0x49 &&
    bytes[9] === 0x46 && bytes[10] === 0x00;
  if(esJfif){
    const dv = new DataView(bytes.buffer);
    dv.setUint8(13, 1); // unidades = dpi (tras SOI+APP0+JFIF+version)
    dv.setUint16(14, dpi); dv.setUint16(16, dpi);
    return aBytes(bytes);
  }
  // Sin JFIF: insertar APP0 con 300 dpi tras el SOI.
  const hi = (dpi >> 8) & 0xFF, lo = dpi & 0xFF;
  const jfif = new Uint8Array([0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01, 0x01, hi, lo, hi, lo, 0x00, 0x00]);
  const nuevo = new Uint8Array(bytes.length + jfif.length);
  nuevo[0] = 0xFF; nuevo[1] = 0xD8;
  nuevo.set(jfif, 2);
  nuevo.set(bytes.subarray(2), 2 + jfif.length);
  return aBytes(nuevo);
}

function dataUrlABlob(dataUrl){
  const partes = dataUrl.split(",");
  const bin = atob(partes[1]);
  const arr = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], {type: "image/jpeg"});
}

/* Analiza color y fondo sobre los píxeles dados.
   - pctColor: % de píxeles con saturación real (una foto a color de una
     persona supera el 3%; una gris, no).
   - pctBlanco: % de la zona de fondo que es blanco. La zona de fondo es la
     franja superior y los laterales en su mitad superior, porque abajo está
     el torso y eso no es fondo. */
function analizarDatos(d, w, h){
  const n = w * h;
  const paso = Math.max(1, Math.floor(n / 30000));
  let conColor = 0, muestras = 0;
  for(let i = 0; i < n; i += paso){
    const r = d[i*4], g = d[i*4+1], b = d[i*4+2];
    if(Math.max(r, g, b) - Math.min(r, g, b) > 30) conColor++;
    muestras++;
  }
  const fx = Math.max(1, Math.floor(w * 0.08)), fy = Math.max(1, Math.floor(h * 0.08));
  const limY = Math.floor(h * 0.6);
  let blancos = 0, total = 0;
  for(let y = 0; y < limY; y += 2){
    for(let x = 0; x < w; x += 2){
      if(!(y < fy || x < fx || x >= w - fx)) continue;
      const k = (y * w + x) * 4;
      total++;
      if(d[k] >= 235 && d[k+1] >= 235 && d[k+2] >= 235) blancos++;
    }
  }
  return {
    pctColor: muestras ? (conColor / muestras * 100) : 0,
    pctBlanco: total ? (blancos / total * 100) : 0
  };
}

/* Blanquea el fondo sin importar su color (gris, beige, celeste, etc.),
   siempre que la pared esté vacía: pinta de blanco los píxeles conectados al
   borde exterior, siguiendo incluso degradados de luz o sombra, sin tocar a
   la persona. Si detecta contornos fuertes (objetos, muebles, cuadros, otras
   personas) o la mancha invadiría la zona del rostro, devuelve ok:false y la
   foto debe repetirse sobre una pared vacía. */
function blanquearFondo(imgData, w, h){
  const d = imgData.data;
  const fx = Math.max(1, Math.floor(w * 0.08)), fy = Math.max(1, Math.floor(h * 0.08));
  const limY = Math.floor(h * 0.6);
  const esZona = (x, y) => (y < fy || x < fx || x >= w - fx);
  // Color de la pared: se estima solo en las esquinas superiores, donde
  // siempre hay pared (la persona está al centro y el torso abajo). Así el
  // cabello o la ropa cerca del borde no contaminan la estimación.
  // Vale cualquier color: gris, beige, celeste, etc.
  const bw = Math.max(8, Math.floor(w * 0.15)), bh = Math.max(8, Math.floor(h * 0.22));
  const mediaBloque = x0 => {
    let nn = 0, r = 0, g = 0, b = 0;
    for(let y = 0; y < bh; y++){
      for(let x = x0; x < x0 + bw; x++){
        const k = (y * w + x) * 4;
        r += d[k]; g += d[k+1]; b += d[k+2]; nn++;
      }
    }
    return [r / nn, g / nn, b / nn];
  };
  const izq = mediaBloque(0), der = mediaBloque(w - bw);
  const difEsquinas = Math.sqrt((izq[0]-der[0]) * (izq[0]-der[0]) +
                                (izq[1]-der[1]) * (izq[1]-der[1]) +
                                (izq[2]-der[2]) * (izq[2]-der[2]));
  if(difEsquinas > 80) return {ok: false}; // cada lado un color: hay algo en la pared
  const mr = (izq[0] + der[0]) / 2, mg = (izq[1] + der[1]) / 2, mb = (izq[2] + der[2]) / 2;
  // ¿Pared vacía u objetos? Se mide solo en las esquinas (pared pura, sin la
  // persona): los objetos dejan contornos fuertes; una pared lisa solo varía
  // suave con la luz, sea del color que sea.
  let bordes = 0, total = 0;
  const medirBordes = x0 => {
    for(let y = 0; y < bh - 1; y++){
      for(let x = x0; x < x0 + bw - 1; x++){
        const k = (y * w + x) * 4;
        const g1 = Math.abs(d[k]-d[k+4]) + Math.abs(d[k+1]-d[k+5]) + Math.abs(d[k+2]-d[k+6]);
        const g2 = Math.abs(d[k]-d[k+w*4]) + Math.abs(d[k+1]-d[k+w*4+1]) + Math.abs(d[k+2]-d[k+w*4+2]);
        total++;
        if(g1 > 60 || g2 > 60) bordes++;
      }
    }
  };
  medirBordes(0); medirBordes(w - bw);
  if(total && bordes / total > 0.04) return {ok: false};
  // Crecimiento de región: sigue el degradado de luz (tolerancia local con el
  // vecino ya aceptado) con un tope global respecto al color dominante.
  const T_LOCAL = 40 * 40, T_GLOBAL = 100 * 100;
  const dist2 = (k, r, g, b) => {
    const a = d[k]-r, c = d[k+1]-g, e = d[k+2]-b;
    return a*a + c*c + e*e;
  };
  const visitado = new Uint8Array(w * h), esFondo = new Uint8Array(w * h);
  const pila = [];
  const sembrar = (x, y) => {
    if(dist2((y * w + x) * 4, mr, mg, mb) < T_GLOBAL) pila.push(y * w + x);
  };
  for(let x = 0; x < w; x++) sembrar(x, 0);
  for(let y = 0; y < limY; y++){ sembrar(0, y); sembrar(w - 1, y); }
  while(pila.length){
    const i = pila.pop();
    if(visitado[i]) continue;
    visitado[i] = 1;
    esFondo[i] = 1;
    const xk = i * 4;
    const r = d[xk], g = d[xk+1], b = d[xk+2];
    const x = i % w, y = (i - x) / w;
    const probar = j => {
      if(!visitado[j] && dist2(j * 4, r, g, b) < T_LOCAL &&
         dist2(j * 4, mr, mg, mb) < T_GLOBAL) pila.push(j);
    };
    if(x > 0) probar(i - 1);
    if(x < w - 1) probar(i + 1);
    if(y > 0) probar(i - w);
    if(y < h - 1) probar(i + w);
  }
  // Blindaje: si lo blanqueado llega al centro del rostro, se aborta.
  // (La caja es estrecha y justo al centro: ahí siempre está la nariz,
  // nunca pared, así la pared junto a las mejillas no dispara el blindaje.)
  let invade = 0, zona = 0;
  for(let y = Math.floor(h * 0.35); y < Math.floor(h * 0.5); y++){
    for(let x = Math.floor(w * 0.44); x < Math.floor(w * 0.56); x++){
      zona++;
      if(esFondo[y * w + x]) invade++;
    }
  }
  if(zona && invade / zona > 0.1) return {ok: false};
  let pintados = 0;
  for(let i = 0; i < w * h; i++){
    if(!esFondo[i]) continue;
    const k = i * 4;
    d[k] = d[k+1] = d[k+2] = 255;
    pintados++;
  }
  if(!pintados) return {ok: false};
  return {ok: true};
}

/* Recorta bandas negras de carta (fotos con franjas negras arriba/abajo o a
   los lados). Devuelve el recuadro útil o null si no hay bordes marcados. */
function recortarBordesOscuros(d, w, h){
  const oscuro = k => (d[k] + d[k+1] + d[k+2]) / 3 < 30;
  const filaNegra = y => {
    let n = 0;
    for(let x = 0; x < w; x++) if(oscuro((y * w + x) * 4)) n++;
    return n > w * 0.9;
  };
  const colNegra = x => {
    let n = 0;
    for(let y = 0; y < h; y++) if(oscuro((y * w + x) * 4)) n++;
    return n > h * 0.9;
  };
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  while(y0 < h && filaNegra(y0)) y0++;
  while(y1 > y0 && filaNegra(y1 - 1)) y1--;
  while(x0 < w && colNegra(x0)) x0++;
  while(x1 > x0 && colNegra(x1 - 1)) x1--;
  if(x0 === 0 && y0 === 0 && x1 === w && y1 === h) return null;
  if((x1 - x0) < w * 0.5 || (y1 - y0) < h * 0.5) return null;
  return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}

/* Detecta objetos en el fondo: componentes de píxeles no blancos que no
   tocan ningún borde. La persona siempre toca algún borde con el torso o la
   cabeza, así que una forma grande flotando es un objeto, un mueble, un
   cuadro o una persona detrás. */
function contarObjetosFlotantes(d, w, h){
  const n = w * h;
  const visto = new Uint8Array(n);
  const contenido = i => {
    const k = i * 4;
    return d[k] < 235 || d[k+1] < 235 || d[k+2] < 235;
  };
  const pila = [];
  let objetos = 0;
  for(let s = 0; s < n; s++){
    if(visto[s] || !contenido(s)) continue;
    let tam = 0, tocaBorde = false;
    pila.push(s); visto[s] = 1;
    while(pila.length){
      const i = pila.pop();
      tam++;
      const x = i % w, y = (i - x) / w;
      if(x === 0 || x === w - 1 || y === 0 || y === h - 1) tocaBorde = true;
      if(x > 0){ const j = i-1; if(!visto[j] && contenido(j)){ visto[j] = 1; pila.push(j); } }
      if(x < w-1){ const j = i+1; if(!visto[j] && contenido(j)){ visto[j] = 1; pila.push(j); } }
      if(y > 0){ const j = i-w; if(!visto[j] && contenido(j)){ visto[j] = 1; pila.push(j); } }
      if(y < h-1){ const j = i+w; if(!visto[j] && contenido(j)){ visto[j] = 1; pila.push(j); } }
    }
    if(!tocaBorde && tam > n * 0.015) objetos++;
  }
  return objetos;
}

/* ---------- carga ---------- */
archivoEl.addEventListener("change", () => {
  const f = archivoEl.files[0];
  if(!f) return;
  const url = URL.createObjectURL(f);
  const img = new Image();
  img.onload = () => {
    f.arrayBuffer().then(buf => {
      const ext = (f.name.split(".").pop() || "").toLowerCase();
      let dpi = null;
      if(ext === "jpg" || ext === "jpeg") dpi = leerDpiJpeg(buf);
      else if(ext === "png") dpi = leerDpiPng(buf);
      original = {img, width: img.naturalWidth, height: img.naturalHeight,
                  bytes: f.size, name: f.name, ext, dpi};
      vistaOriginal.src = url;
      infoOriginal.textContent = f.name + " — " + img.naturalWidth + "×" +
        img.naturalHeight + " px, " + (f.size/1024).toFixed(1) + " kb" +
        (dpi ? ", " + dpi + " dpi" : ", dpi no declarado");
      convertirSoloFormato();
    });
  };
  img.onerror = () => { infoOriginal.textContent = "No se pudo leer la imagen."; };
  img.src = url;
});
codigoEl.addEventListener("input", () => {
  btnValidar.disabled = !(original && codigoEl.value.trim());
  nombreFinal.textContent = (codigoEl.value.trim() || "CODIGO") + ".jpg";
});

/* Conversión simple: cambia solo el formato a JPG (mismos píxeles),
   graba 300 dpi. No toca el fondo ni el tamaño. */
function convertirSoloFormato(){
  const c = document.createElement("canvas");
  c.width = original.width; c.height = original.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(original.img, 0, 0);
  const datos = ctx.getImageData(0, 0, c.width, c.height).data;
  const url = fijarDpiJpeg(c.toDataURL("image/jpeg", 0.92), DPI_OBJETIVO);
  const blob = dataUrlABlob(url);
  convertido = {blob, dataUrl: url, bytes: blob.size,
                width: original.width, height: original.height,
                adapta: false, blanqueado: false, fondoRechazado: false,
                analisis: analizarDatos(datos, c.width, c.height),
                objetos: contarObjetosFlotantes(datos, c.width, c.height)};
  vistaJpg.src = url;
  infoJpg.textContent = "JPG convertido — " + original.width + "×" +
    original.height + " px, " + (blob.size/1024).toFixed(1) + " kb, 300 dpi";
  btnValidar.disabled = !(codigoEl.value.trim());
}

/* ---------- validación ---------- */
btnValidar.addEventListener("click", () => {
  tabla.innerHTML = "";
  veredicto.style.display = "none"; veredicto.className = "";
  zonaDescarga.style.display = "none";
  btnConvertir.style.display = "none";
  notaConversion.style.display = "none";
  const codigo = codigoEl.value.trim();
  let ok = true;
  ultimoFalloAuto = false;
  const mal = auto => { ok = false; if(auto) ultimoFalloAuto = true; };

  // 1. Formato
  if(original.ext === "jpg" || original.ext === "jpeg"){
    fila("Formato .jpg", "pasa", "Pasa",
      "El archivo ya está en JPG y se entrega en JPG.");
  } else {
    fila("Formato .jpg", "pasa", "Pasa (convertido)",
      "Se subió ." + original.ext + " y se convirtió a JPG sin cambiar la foto, solo el formato.");
  }

  // 2. Nombre = código (9 dígitos + letra, ej. 012345678A)
  const patron = /^[0-9]{9}[A-Za-z]$/;
  if(!patron.test(codigo)){
    fila("Nombre = código de estudiante", "falla", "Falla",
      "El código debe tener 9 dígitos más una letra, como 012345678A.");
    mal(false);
  } else if(original.name.toLowerCase() === (codigo + ".jpg").toLowerCase()){
    fila("Nombre = código de estudiante", "pasa", "Pasa",
      "El archivo ya se llama " + original.name + ".");
  } else {
    fila("Nombre = código de estudiante", "pasa", "Pasa al descargar",
      "El archivo se descargará como " + codigo + ".jpg, que cumple el requisito.");
  }

  // 3. Dimensiones exactas 240×288 (las corrige la conversión automática)
  if(convertido.width === ANCHO && convertido.height === ALTO){
    fila("Dimensión 240×288 píxeles", "pasa", "Pasa",
      "La imagen mide exactamente 240×288 px.");
  } else {
    fila("Dimensión 240×288 píxeles", "falla", "Falla",
      "La imagen mide " + convertido.width + "×" + convertido.height +
      " px. Debe ser 240×288 px exactos. Usa el botón de conversión automática.");
    mal(true);
  }

  // 4. Peso < 50 kb sobre el JPG entregable
  if(convertido.bytes < MAX_KB * 1024){
    fila("Peso menor a 50 kb", "pasa", "Pasa",
      "El JPG pesa " + (convertido.bytes/1024).toFixed(1) + " kb.");
  } else {
    fila("Peso menor a 50 kb", "falla", "Falla",
      "El JPG pesa " + (convertido.bytes/1024).toFixed(1) +
      " kb. La conversión automática lo deja bajo 50 kb.");
    mal(true);
  }

  // 5. Color verdadero 24 bits (se mide sobre el JPG entregable)
  const a = convertido.analisis;
  if(a.pctColor > 3){
    fila("Color verdadero de 24 bits mínimo", "pasa", "Pasa",
      "Imagen a color detectada (" + a.pctColor.toFixed(0) +
      "% de píxeles con color). El JPG generado es de 24 bits.");
  } else {
    fila("Color verdadero de 24 bits mínimo", "falla", "Falla",
      "La imagen parece en escala de grises. Debe ser a color.");
    mal(false);
  }

  // 6. Fondo blanco (se mide sobre el JPG entregable)
  if(convertido.objetos > 0){
    fila("Fondo blanco", "falla", "Falla",
      "Hay un objeto, mueble u otra persona en el fondo: repite la foto sobre una " +
      "pared vacía (del color que sea). No se puede corregir automáticamente.");
    mal(false);
  } else if(a.pctBlanco >= 70){
    fila("Fondo blanco", "pasa", "Pasa",
      "Fondo blanco en un " + a.pctBlanco.toFixed(0) + "% de la zona de fondo" +
      (convertido.blanqueado ? " (blanqueado automáticamente)." : "."));
  } else if(convertido.fondoRechazado){
    fila("Fondo blanco", "falla", "Falla",
      "El fondo trae otros colores, objetos o personas: repite la foto sobre una " +
      "pared blanca y vacía. No se puede corregir automáticamente.");
    mal(false);
  } else {
    fila("Fondo blanco", "falla", "Falla",
      "Solo un " + a.pctBlanco.toFixed(0) + "% de la zona de fondo es blanco. " +
      "La conversión automática lo blanquea si la pared está vacía.");
    mal(true);
  }

  // 7. Resolución 300 dpi: se evalúa el JPG entregable, que siempre sale con 300 dpi grabados.
  if(original.dpi && original.dpi >= 300){
    fila("Resolución mínima 300 dpi", "pasa", "Pasa",
      "La imagen declara " + original.dpi + " dpi y el JPG de salida lleva 300 dpi.");
  } else if(convertido.adapta){
    fila("Resolución mínima 300 dpi", "pasa", "Pasa",
      "La foto original declaraba " + (original.dpi || "sin dato") + " dpi; " +
      "el JPG entregable lleva 300 dpi grabados.");
  } else if(!original.dpi){
    fila("Resolución mínima 300 dpi", "manual", "Revisar",
      "La imagen no declara sus dpi (habitual en PNG/WEBP). El JPG convertido sale con " +
      "300 dpi grabados, pero confirma que la foto original sea nítida.");
  } else {
    fila("Resolución mínima 300 dpi", "falla", "Falla",
      "La imagen declara " + original.dpi + " dpi. La conversión automática graba " +
      "300 dpi en el JPG entregable.");
    mal(true);
  }

  // 8-11. Verificación visual obligatoria
  const ids = ["c1", "c2", "c3", "c4"];
  const nombres = ["Rostro de frente, sin gorra", "Sin gafas o lentes oscuros",
                   "Sin sellos ni enmendaduras", "No escaneada ni foto de otra foto"];
  ids.forEach((id, i) => {
    if($(id).checked)
      fila(nombres[i], "pasa", "Pasa", "Confirmado visualmente por el estudiante.");
    else {
      fila(nombres[i], "manual", "Pendiente",
        "Marca la casilla del punto 3 tras comprobarlo en la vista previa.");
      mal(false);
    }
  });

  if(ok){
    veredicto.className = "ok";
    veredicto.textContent = "Foto válida. Descárgala y envíala como adjunto al " +
      "correo indicado, solicitando la actualización de tu fotografía.";
    zonaDescarga.style.display = "block";
  } else {
    veredicto.className = "no";
    veredicto.textContent = "La foto aún no cumple todos los requisitos. " +
      "Corrige los puntos marcados como Falla o Pendiente y vuelve a validar.";
    if(ultimoFalloAuto) btnConvertir.style.display = "inline-block";
  }
  veredicto.style.display = "block";
});

/* ---------- conversión automática a foto válida ----------
   Recorta centrado a proporción 5:6, redimensiona a 240×288, blanquea el
   fondo si la pared está vacía, codifica a JPG con 300 dpi y baja la calidad
   por pasos hasta pesar menos de 50 kb. Guarda el resultado y revalida. */
btnConvertir.addEventListener("click", () => {
  const w = original.img.naturalWidth, h = original.img.naturalHeight;
  const propObj = ANCHO / ALTO;
  // Si la foto trae bandas negras en los bordes, se recortan primero.
  const t = document.createElement("canvas");
  t.width = w; t.height = h;
  const tctx = t.getContext("2d", {willReadFrequently: true});
  tctx.drawImage(original.img, 0, 0);
  const td = tctx.getImageData(0, 0, w, h).data;
  const bb = recortarBordesOscuros(td, w, h) || {x: 0, y: 0, w, h};
  const huboBandas = bb.w !== w || bb.h !== h;
  let cw = bb.w, ch = bb.h;
  if(cw / ch > propObj) cw = ch * propObj;   // sobra ancho: recorta lados
  else ch = cw / propObj;                    // sobra alto: recorta arriba/abajo
  const sx = bb.x + (bb.w - cw) / 2, sy = bb.y + (bb.h - ch) / 2;
  const c = document.createElement("canvas");
  c.width = ANCHO; c.height = ALTO;
  const ctx = c.getContext("2d", {willReadFrequently: true});
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(original.img, sx, sy, cw, ch, 0, 0, ANCHO, ALTO);
  const imgData = ctx.getImageData(0, 0, ANCHO, ALTO);
  let analisis = analizarDatos(imgData.data, ANCHO, ALTO);
  let blanqueado = false, fondoRechazado = false;
  if(analisis.pctBlanco < 70){
    if(blanquearFondo(imgData, ANCHO, ALTO).ok){
      ctx.putImageData(imgData, 0, 0);
      blanqueado = true;
      analisis = analizarDatos(imgData.data, ANCHO, ALTO);
    } else {
      fondoRechazado = true;
    }
  }
  let cal = 0.92, url = "", blob = null;
  while(cal >= 0.4){
    url = fijarDpiJpeg(c.toDataURL("image/jpeg", +cal.toFixed(2)), DPI_OBJETIVO);
    blob = dataUrlABlob(url);
    if(blob.size < MAX_KB * 1024) break;
    cal -= 0.07;
  }
  convertido = {blob, dataUrl: url, bytes: blob.size,
                width: ANCHO, height: ALTO, adapta: true,
                blanqueado, fondoRechazado, analisis,
                objetos: contarObjetosFlotantes(imgData.data, ANCHO, ALTO)};
  vistaJpg.src = url;
  infoJpg.textContent = "JPG adaptado — 240×288 px, " +
    (blob.size/1024).toFixed(1) + " kb, 300 dpi, calidad " + cal.toFixed(2) +
    (blanqueado ? ", fondo blanqueado" : "");
  let nota = "Conversión automática aplicada: " +
    (huboBandas ? "recorte de bandas negras, " : "") +
    "recorte centrado a proporción 5:6, " +
    "tamaño 240×288 px, formato JPG con 300 dpi y peso menor a 50 kb. ";
  if(blanqueado)
    nota += "El fondo (pared vacía) se puso en blanco sin tocar a la persona. ";
  else if(fondoRechazado)
    nota += "El fondo trae objetos o no es uniforme: no se blanqueó, repite la foto " +
      "sobre una pared blanca y vacía. ";
  nota += "Revisa la vista previa y la tabla, que ya se revalidó sola.";
  notaConversion.textContent = nota;
  notaConversion.style.display = "block";
  btnValidar.click();
});

/* ---------- descarga del JPG final con nombre = código ---------- */
btnDescargar.addEventListener("click", () => {
  const codigo = codigoEl.value.trim() || "foto";
  const a = document.createElement("a");
  a.href = convertido.dataUrl;
  a.download = codigo + ".jpg";
  a.click();
});
