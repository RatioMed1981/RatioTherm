// ═══════════════════════════════════════════════════════
//  GOOGLE APPS SCRIPT – RatioTherm
//
//  Fogli gestiti:
//  - YYYY-MM   → dati mensili (es. "2026-03")
//  - Settimanale → programmazione fasce orarie
//  - Controllo   → comandi da periferiche esterne
//
//  Endpoint:
//  POST → scriviDati | scriviSettimanale
//  GET  → getControllo | getFasce | getStorico
//
//  Installazione:
//  1. Apri Google Sheets → Estensioni → Apps Script
//  2. Incolla questo codice
//  3. Distribuisci → Nuova distribuzione
//     Tipo: App web | Esegui come: Me | Accesso: Chiunque
//  4. Copia URL → inserisci in RatioTherm pagina HTML
// ═══════════════════════════════════════════════════════

var MAX_MESI = 12;   // quanti mesi mantenere

// ── Intestazioni fogli ────────────────────────────────
var HEADERS_DATI = [
  "Data/Ora","T (°C)","H (%)","P (hPa)",
  "Setpoint","Risc.","Modo","Batt.S","Batt.M","Sorgente"
];
var HEADERS_SETT = ["Giorno","F1 Ora","F1 T","F2 Ora","F2 T","F3 Ora","F3 T","F4 Ora","F4 T","F5 Ora","F5 T"];
var GIORNI_NOMI  = ["Domenica","Lunedì","Martedì","Mercoledì","Giovedì","Venerdì","Sabato"];

// ═══════════════════════════════════════════════════════
//  POST
// ═══════════════════════════════════════════════════════
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    // Scrittura settimanale
    if (data.foglio === "Settimanale") {
      return scriviSettimanale(data);
    }

    // Scrittura dati mensili
    return scriviDati(data);

  } catch(err) {
    return risposta({status:"error", msg:err.message});
  }
}

// ── Scrivi riga dati sul foglio del mese ──────────────
function scriviDati(data) {
  var nomeFoglio = data.foglio || nomeMeseCorrente();
  var sheet = getOCreaFoglioDati(nomeFoglio);

  sheet.appendRow([
    new Date(),
    arrotonda(data.t),
    arrotonda(data.h),
    arrotonda(data.p),
    arrotonda(data.s),
    data.r  ? "ON"  : "OFF",
    data.modo ? "Sett." : "Manuale",
    data.bS ? "SCARICA" : "OK",
    data.bM ? "SCARICA" : "OK",
    data.src || "gw"
  ]);

  // Pulizia mesi vecchi
  pulisciMesiVecchi();

  return risposta({status:"ok"});
}

// ── Scrivi programmazione settimanale ─────────────────
function scriviSettimanale(data) {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Settimanale");
  if (!sheet) {
    sheet = ss.insertSheet("Settimanale");
    sheet.appendRow(HEADERS_SETT);
    formattaIntestazione(sheet, HEADERS_SETT.length);
    sheet.setFrozenRows(1);
  }

  // Cancella dati precedenti (mantieni intestazione)
  var last = sheet.getLastRow();
  if (last > 1) sheet.deleteRows(2, last - 1);

  var fasce = data.fasce;
  for (var g = 0; g < 7; g++) {
    var gg = fasce[g];
    var riga = [GIORNI_NOMI[g]];
    for (var f = 0; f < 5; f++) {
      riga.push(String(gg[f].h).padStart(2,"0") + ":" + String(gg[f].m).padStart(2,"0"));
      riga.push(gg[f].t);
    }
    sheet.appendRow(riga);
  }

  // Segna che le fasce sono state aggiornate dal gateway
  setControlloFlag("fasceChanged", false);

  return risposta({status:"ok"});
}

// ═══════════════════════════════════════════════════════
//  GET
// ═══════════════════════════════════════════════════════
function doGet(e) {
  var action = e.parameter.action || "";

  try {
    if (action === "getControllo")  return getControllo();
    if (action === "getFasce")      return getFasce();
    if (action === "getStorico")    return getStorico(e.parameter.mese);
    if (action === "getMesi")       return getMesiDisponibili();
    return risposta({status:"error", msg:"action non riconosciuta"});
  } catch(err) {
    return risposta({status:"error", msg:err.message});
  }
}

// ── Restituisce stato foglio Controllo ────────────────
// Il campo "changed" indica se c'è stata una modifica
// da periferica esterna che il Gateway non ha ancora letto
function getControllo() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOCreaFoglioControllo(ss);

  var vals  = sheet.getRange("A2:B10").getValues();
  var obj   = {};
  for (var i = 0; i < vals.length; i++) {
    if (vals[i][0]) obj[vals[i][0]] = vals[i][1];
  }

  var result = {
    changed:      obj["changed"]      === true,
    fasceChanged: obj["fasceChanged"] === true,
    s:            parseFloat(obj["s"])  || 18.0,
    modo:         obj["modo"]          === true
  };

  // Resetta il flag changed dopo la lettura
  if (result.changed) setControlloFlag("changed", false);

  return risposta(result);
}

// ── Restituisce programmazione settimanale ────────────
function getFasce() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Settimanale");
  if (!sheet || sheet.getLastRow() < 2) {
    return risposta({status:"error", msg:"Foglio Settimanale non trovato"});
  }

  var rows  = sheet.getRange(2, 1, 7, 11).getValues();
  var fasce = [];
  for (var g = 0; g < 7; g++) {
    var gg = [];
    for (var f = 0; f < 5; f++) {
      var orario = String(rows[g][1 + f*2]).split(":");
      gg.push({
        h: parseInt(orario[0]) || 0,
        m: parseInt(orario[1]) || 0,
        t: parseFloat(rows[g][2 + f*2]) || 18.0
      });
    }
    fasce.push(gg);
  }
  return risposta({fasce: fasce});
}

// ── Restituisce dati di un mese per grafici ───────────
function getStorico(mese) {
  if (!mese) mese = nomeMeseCorrente();
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(mese);
  if (!sheet || sheet.getLastRow() < 2) {
    return risposta({mese:mese, rows:[]});
  }

  var numRighe = sheet.getLastRow() - 1;
  var data = sheet.getRange(2, 1, numRighe, 10).getValues();
  var rows = data.map(function(r) {
    return {
      ts:   r[0] ? new Date(r[0]).toISOString() : "",
      t:    r[1],
      h:    r[2],
      p:    r[3],
      s:    r[4],
      r:    r[5],
      modo: r[6],
      bS:   r[7],
      bM:   r[8],
      src:  r[9]
    };
  });

  return risposta({mese:mese, rows:rows});
}

// ── Restituisce lista mesi disponibili ────────────────
function getMesiDisponibili() {
  var ss     = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var mesi   = [];
  var re     = /^\d{4}-\d{2}$/;
  sheets.forEach(function(s) {
    if (re.test(s.getName())) mesi.push(s.getName());
  });
  mesi.sort().reverse();   // più recente prima
  return risposta({mesi: mesi});
}

// ═══════════════════════════════════════════════════════
//  FOGLIO CONTROLLO (comandi da app/Sheets esterna)
// ═══════════════════════════════════════════════════════

function getOCreaFoglioControllo(ss) {
  var sheet = ss.getSheetByName("Controllo");
  if (!sheet) {
    sheet = ss.insertSheet("Controllo");
    sheet.getRange("A1:B1").setValues([["Chiave","Valore"]]);
    formattaIntestazione(sheet, 2);
    // Valori iniziali
    sheet.getRange("A2:B6").setValues([
      ["changed",      false],
      ["fasceChanged", false],
      ["s",            18.0],
      ["modo",         false],
      ["ultimaModifica",""]
    ]);
  }
  return sheet;
}

// Imposta un flag nel foglio Controllo
function setControlloFlag(chiave, valore) {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOCreaFoglioControllo(ss);
  var vals  = sheet.getRange("A2:A10").getValues();
  for (var i = 0; i < vals.length; i++) {
    if (vals[i][0] === chiave) {
      sheet.getRange(i + 2, 2).setValue(valore);
      return;
    }
  }
}

// Chiamata dall'app Android / da Sheets manualmente
// per segnalare una modifica esterna
// Esempio: scrivi "changed" = true nella colonna B del foglio Controllo
// Oppure usa questa funzione da Apps Script
function segnalaModificaEsterna(nuovoS, nuovoModo) {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = getOCreaFoglioControllo(ss);
  var mappa = {changed:true, s:nuovoS, modo:nuovoModo,
               ultimaModifica: new Date().toISOString()};
  var vals  = sheet.getRange("A2:A10").getValues();
  for (var i = 0; i < vals.length; i++) {
    if (mappa.hasOwnProperty(vals[i][0])) {
      sheet.getRange(i + 2, 2).setValue(mappa[vals[i][0]]);
    }
  }
}

// ═══════════════════════════════════════════════════════
//  UTILITY
// ═══════════════════════════════════════════════════════

function nomeMeseCorrente() {
  var d = new Date();
  return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM");
}

function getOCreaFoglioDati(nome) {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(nome);
  if (!sheet) {
    sheet = ss.insertSheet(nome);
    sheet.appendRow(HEADERS_DATI);
    formattaIntestazione(sheet, HEADERS_DATI.length);
    sheet.setFrozenRows(1);
    // Formatta colonna data
    sheet.getRange("A:A").setNumberFormat("dd/MM/yyyy HH:mm:ss");
  }
  return sheet;
}

function formattaIntestazione(sheet, nCol) {
  var range = sheet.getRange(1, 1, 1, nCol);
  range.setBackground("#1565C0");
  range.setFontColor("#ffffff");
  range.setFontWeight("bold");
}

function arrotonda(val) {
  return Math.round(parseFloat(val) * 10) / 10;
}

function risposta(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── Pulizia mesi vecchi (mantieni MAX_MESI) ───────────
function pulisciMesiVecchi() {
  var ss     = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var re     = /^\d{4}-\d{2}$/;
  var mesi   = [];

  sheets.forEach(function(s) {
    if (re.test(s.getName())) mesi.push(s.getName());
  });

  mesi.sort();   // ordine crescente: il più vecchio è in testa

  while (mesi.length > MAX_MESI) {
    var vecchio = mesi.shift();
    var foglio  = ss.getSheetByName(vecchio);
    if (foglio && ss.getSheets().length > 1) {
      ss.deleteSheet(foglio);
      Logger.log("Eliminato foglio: " + vecchio);
    }
  }
}
