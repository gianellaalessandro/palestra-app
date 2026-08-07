import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from './supabase.js';
import { computeLoggedIntakeAverages, assessWeeklyDietReport, generateMealSuggestions } from './coachAdvisor.js';

// Decodifica barcode lato JS (funziona su tutti i browser, incluso Safari/iOS dove l'API
// nativa BarcodeDetector non esiste) invece di affidarsi solo a window.BarcodeDetector.
// Caricata dinamicamente solo quando si apre davvero lo scanner: è una libreria pesante
// e non deve appesantire il caricamento del resto del contacalorie.
async function createBarcodeReader() {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);
  const hints = new Map([
    [DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128,
    ]],
  ]);
  return new BrowserMultiFormatReader(hints);
}

// Ogni alimento: n(ome), cat(egoria), valori per 100g su base cruda/così come venduta:
// kcal, p(roteine), c(arboidrati), sugars (di cui zuccheri), f (grassi), sat (di cui saturi),
// fiber (fibre), salt (sale). Fonte: tabelle di composizione standard italiane/UE (stesso
// riferimento già usato per i valori kcal/p/c/f preesistenti) — alimenti generici non di marca,
// non dati di prodotti commerciali specifici (per quelli si usa la ricerca Open Food Facts sotto).
export const FOODS = [
  { n: 'Pasta di semola (cruda)', cat: 'cereali', kcal: 353, p: 11, c: 71, sugars: 3.2, f: 1.5, sat: 0.3, fiber: 3, salt: 0.01 },
  { n: 'Pasta integrale (cruda)', cat: 'cereali', kcal: 345, p: 13, c: 66, sugars: 2.5, f: 2.5, sat: 0.4, fiber: 8.5, salt: 0.01 },
  { n: 'Riso bianco (crudo)', cat: 'cereali', kcal: 358, p: 6.7, c: 80, sugars: 0.1, f: 0.4, sat: 0.1, fiber: 1.3, salt: 0.01 },
  { n: 'Riso integrale (crudo)', cat: 'cereali', kcal: 357, p: 7.5, c: 77, sugars: 0.9, f: 2.5, sat: 0.6, fiber: 3.5, salt: 0.01 },
  { n: 'Pane bianco', cat: 'cereali', kcal: 271, p: 8.6, c: 56, sugars: 3, f: 0.5, sat: 0.1, fiber: 2.7, salt: 1.4 },
  { n: 'Pane integrale', cat: 'cereali', kcal: 224, p: 7.5, c: 48, sugars: 2.6, f: 1.3, sat: 0.3, fiber: 7, salt: 1.2 },
  { n: 'Fette biscottate', cat: 'cereali', kcal: 408, p: 11, c: 79, sugars: 8, f: 6, sat: 1.5, fiber: 3.5, salt: 1 },
  { n: 'Crackers', cat: 'cereali', kcal: 428, p: 9, c: 70, sugars: 2, f: 12, sat: 5, fiber: 3, salt: 2 },
  { n: 'Avena / fiocchi', cat: 'cereali', kcal: 389, p: 16.9, c: 66, sugars: 1, f: 6.9, sat: 1.2, fiber: 10, salt: 0.01 },
  { n: 'Cornflakes', cat: 'cereali', kcal: 361, p: 7, c: 84, sugars: 8, f: 0.9, sat: 0.2, fiber: 3, salt: 1 },
  { n: 'Farina 00', cat: 'cereali', kcal: 343, p: 11, c: 72, sugars: 0.3, f: 1, sat: 0.2, fiber: 2.7, salt: 0.01 },
  { n: 'Cous cous (crudo)', cat: 'cereali', kcal: 376, p: 13, c: 77, sugars: 0.2, f: 0.6, sat: 0.1, fiber: 5, salt: 0.01 },
  { n: 'Gnocchi di patate', cat: 'cereali', kcal: 159, p: 3.6, c: 33, sugars: 1, f: 1, sat: 0.3, fiber: 1.5, salt: 0.5 },
  { n: 'Pizza margherita', cat: 'piatti_pronti', kcal: 271, p: 11, c: 33, sugars: 3, f: 10, sat: 4, fiber: 2, salt: 1.2 },
  { n: 'Piadina', cat: 'cereali', kcal: 300, p: 8, c: 50, sugars: 2, f: 8, sat: 3, fiber: 2, salt: 1.3 },
  { n: 'Biscotti secchi', cat: 'dolci', kcal: 416, p: 7, c: 75, sugars: 20, f: 10, sat: 3, fiber: 2.5, salt: 0.5 },
  { n: 'Petto di pollo', cat: 'carne', kcal: 110, p: 23, c: 0, sugars: 0, f: 1.5, sat: 0.4, fiber: 0, salt: 0.1 },
  { n: 'Coscia di pollo', cat: 'carne', kcal: 120, p: 19, c: 0, sugars: 0, f: 5, sat: 1.5, fiber: 0, salt: 0.15 },
  { n: 'Petto di tacchino', cat: 'carne', kcal: 107, p: 24, c: 0, sugars: 0, f: 1, sat: 0.3, fiber: 0, salt: 0.1 },
  { n: 'Coniglio', cat: 'carne', kcal: 118, p: 22, c: 0, sugars: 0, f: 3.5, sat: 1.2, fiber: 0, salt: 0.1 },
  { n: 'Manzo magro', cat: 'carne', kcal: 130, p: 21, c: 0, sugars: 0, f: 5, sat: 2, fiber: 0, salt: 0.15 },
  { n: 'Filetto di manzo', cat: 'carne', kcal: 127, p: 22, c: 0, sugars: 0, f: 4, sat: 1.6, fiber: 0, salt: 0.1 },
  { n: 'Controfiletto / bistecca', cat: 'carne', kcal: 140, p: 22, c: 0, sugars: 0, f: 6, sat: 2.4, fiber: 0, salt: 0.15 },
  { n: 'Macinato di manzo', cat: 'carne', kcal: 200, p: 19, c: 0, sugars: 0, f: 14, sat: 5.5, fiber: 0, salt: 0.15 },
  { n: 'Vitello', cat: 'carne', kcal: 107, p: 21, c: 0, sugars: 0, f: 2.5, sat: 1, fiber: 0, salt: 0.1 },
  { n: 'Agnello', cat: 'carne', kcal: 160, p: 18, c: 0, sugars: 0, f: 9, sat: 4, fiber: 0, salt: 0.15 },
  { n: 'Maiale (lonza)', cat: 'carne', kcal: 146, p: 21, c: 0, sugars: 0, f: 7, sat: 2.5, fiber: 0, salt: 0.1 },
  { n: 'Filetto di maiale', cat: 'carne', kcal: 120, p: 21, c: 0, sugars: 0, f: 4, sat: 1.5, fiber: 0, salt: 0.1 },
  { n: 'Salsiccia', cat: 'salumi', kcal: 300, p: 15, c: 1, sugars: 0, f: 26, sat: 9, fiber: 0, salt: 1.8 },
  { n: 'Bresaola', cat: 'salumi', kcal: 151, p: 32, c: 0, sugars: 0, f: 2, sat: 0.7, fiber: 0, salt: 3.5 },
  { n: 'Prosciutto crudo', cat: 'salumi', kcal: 268, p: 26, c: 0, sugars: 0, f: 18, sat: 6, fiber: 0, salt: 4.5 },
  { n: 'Prosciutto cotto', cat: 'salumi', kcal: 215, p: 20, c: 1, sugars: 0.5, f: 14, sat: 4.5, fiber: 0, salt: 2.5 },
  { n: 'Speck', cat: 'salumi', kcal: 290, p: 28, c: 0, sugars: 0, f: 20, sat: 7, fiber: 0, salt: 4.8 },
  { n: 'Mortadella', cat: 'salumi', kcal: 317, p: 15, c: 1, sugars: 0.5, f: 28, sat: 10, fiber: 0, salt: 2.2 },
  { n: 'Salame', cat: 'salumi', kcal: 425, p: 26, c: 1, sugars: 0.5, f: 35, sat: 13, fiber: 0, salt: 3.5 },
  { n: 'Tonno fresco', cat: 'pesce', kcal: 144, p: 23, c: 0, sugars: 0, f: 5, sat: 1.3, fiber: 0, salt: 0.1 },
  { n: 'Tonno in scatola (naturale)', cat: 'pesce', kcal: 103, p: 25, c: 0, sugars: 0, f: 0.8, sat: 0.2, fiber: 0, salt: 0.5 },
  { n: "Tonno sott'olio (sgocciolato)", cat: 'pesce', kcal: 190, p: 25, c: 0, sugars: 0, f: 10, sat: 1.8, fiber: 0, salt: 0.6 },
  { n: 'Salmone', cat: 'pesce', kcal: 185, p: 20, c: 0, sugars: 0, f: 12, sat: 2.5, fiber: 0, salt: 0.1 },
  { n: 'Salmone affumicato', cat: 'pesce', kcal: 117, p: 18.3, c: 0, sugars: 0, f: 4, sat: 1, fiber: 0, salt: 1.7 },
  { n: 'Merluzzo / nasello', cat: 'pesce', kcal: 71, p: 17, c: 0, sugars: 0, f: 0.3, sat: 0.1, fiber: 0, salt: 0.2 },
  { n: 'Orata', cat: 'pesce', kcal: 121, p: 20, c: 0, sugars: 0, f: 4, sat: 1, fiber: 0, salt: 0.15 },
  { n: 'Branzino / spigola', cat: 'pesce', kcal: 82, p: 17, c: 0, sugars: 0, f: 1.5, sat: 0.4, fiber: 0, salt: 0.15 },
  { n: 'Sgombro', cat: 'pesce', kcal: 170, p: 19, c: 0, sugars: 0, f: 11, sat: 2.5, fiber: 0, salt: 0.15 },
  { n: 'Sardine', cat: 'pesce', kcal: 130, p: 21, c: 0, sugars: 0, f: 5, sat: 1.3, fiber: 0, salt: 0.4 },
  { n: "Alici / acciughe (sott'olio)", cat: 'pesce', kcal: 210, p: 28.9, c: 0, sugars: 0, f: 9.7, sat: 2, fiber: 0, salt: 9.2 },
  { n: 'Gamberi', cat: 'pesce', kcal: 71, p: 13, c: 0, sugars: 0, f: 1, sat: 0.2, fiber: 0, salt: 0.5 },
  { n: 'Calamari', cat: 'pesce', kcal: 92, p: 16, c: 3, sugars: 0, f: 1.5, sat: 0.3, fiber: 0, salt: 0.3 },
  { n: 'Polpo', cat: 'pesce', kcal: 82, p: 15, c: 2, sugars: 0, f: 1, sat: 0.2, fiber: 0, salt: 0.4 },
  { n: 'Cozze', cat: 'pesce', kcal: 86, p: 12, c: 4, sugars: 0, f: 2, sat: 0.4, fiber: 0, salt: 0.6 },
  // sizes: pesi medi della sola parte edibile (guscio escluso) per taglia, coerenti con i valori
  // per 100g qui sopra (riferiti anch'essi al solo albume+tuorlo). Le taglie normative UE
  // (Reg. CE 589/2008: S<53g, M53-63g, L63-73g, XL>=73g) sono invece pesate CON il guscio: usarle
  // direttamente sovrastimerebbe le calorie del ~10% (peso medio del guscio).
  { n: 'Uovo intero', cat: 'uova', kcal: 143, p: 13, c: 0.7, sugars: 0.7, f: 9.5, sat: 3.1, fiber: 0, salt: 0.3, sizes: [
    { label: 'Piccolo', grams: 40 },
    { label: 'Medio', grams: 50 },
    { label: 'Grande', grams: 60 },
    { label: 'Extra grande', grams: 70 },
  ] },
  { n: 'Albume', cat: 'uova', kcal: 52, p: 11, c: 0.7, sugars: 0.7, f: 0.2, sat: 0, fiber: 0, salt: 0.3 },
  { n: 'Latte parz. scremato', cat: 'latticini', kcal: 46, p: 3.3, c: 5, sugars: 5, f: 1.5, sat: 0.9, fiber: 0, salt: 0.13 },
  { n: 'Yogurt greco', cat: 'latticini', kcal: 97, p: 9, c: 4, sugars: 4, f: 5, sat: 3.2, fiber: 0, salt: 0.1 },
  { n: 'Yogurt magro', cat: 'latticini', kcal: 36, p: 3.3, c: 5, sugars: 5, f: 0.1, sat: 0.1, fiber: 0, salt: 0.1 },
  { n: 'Mozzarella', cat: 'latticini', kcal: 253, p: 19, c: 1, sugars: 1, f: 19, sat: 12, fiber: 0, salt: 0.6 },
  { n: 'Parmigiano', cat: 'latticini', kcal: 392, p: 33, c: 0, sugars: 0, f: 28, sat: 18, fiber: 0, salt: 1.4 },
  { n: 'Ricotta', cat: 'latticini', kcal: 146, p: 8.8, c: 4, sugars: 3, f: 11, sat: 7, fiber: 0, salt: 0.2 },
  { n: 'Fiocchi di latte', cat: 'latticini', kcal: 98, p: 11, c: 3.4, sugars: 3, f: 4, sat: 2.5, fiber: 0, salt: 0.6 },
  { n: 'Lenticchie (cotte)', cat: 'legumi', kcal: 116, p: 9, c: 20, sugars: 1.5, f: 0.4, sat: 0.1, fiber: 8, salt: 0.01 },
  { n: 'Ceci (cotti)', cat: 'legumi', kcal: 164, p: 9, c: 27, sugars: 3, f: 2.6, sat: 0.3, fiber: 7.6, salt: 0.3 },
  { n: 'Fagioli (cotti)', cat: 'legumi', kcal: 91, p: 6.4, c: 17, sugars: 0.3, f: 0.5, sat: 0.1, fiber: 6.5, salt: 0.01 },
  { n: 'Patate', cat: 'verdura', kcal: 77, p: 2, c: 17, sugars: 0.8, f: 0.1, sat: 0.02, fiber: 2.2, salt: 0.01 },
  { n: 'Patata dolce', cat: 'verdura', kcal: 86, p: 1.6, c: 20, sugars: 4.2, f: 0.1, sat: 0.02, fiber: 3, salt: 0.06 },
  { n: 'Pomodoro', cat: 'verdura', kcal: 18, p: 0.9, c: 3.5, sugars: 2.6, f: 0.2, sat: 0.03, fiber: 1.2, salt: 0.01 },
  { n: 'Zucchine', cat: 'verdura', kcal: 17, p: 1.2, c: 3, sugars: 2.5, f: 0.3, sat: 0.1, fiber: 1.1, salt: 0.01 },
  { n: 'Spinaci', cat: 'verdura', kcal: 23, p: 2.9, c: 3.6, sugars: 0.4, f: 0.4, sat: 0.06, fiber: 2.2, salt: 0.08 },
  { n: 'Broccoli', cat: 'verdura', kcal: 34, p: 2.8, c: 7, sugars: 1.7, f: 0.4, sat: 0.1, fiber: 2.6, salt: 0.03 },
  { n: 'Insalata / lattuga', cat: 'verdura', kcal: 15, p: 1.4, c: 2.9, sugars: 0.8, f: 0.2, sat: 0.02, fiber: 1.3, salt: 0.01 },
  { n: 'Carote', cat: 'verdura', kcal: 41, p: 0.9, c: 10, sugars: 4.7, f: 0.2, sat: 0.04, fiber: 2.8, salt: 0.07 },
  { n: 'Peperoni', cat: 'verdura', kcal: 26, p: 1, c: 6, sugars: 4.2, f: 0.3, sat: 0.05, fiber: 1.7, salt: 0.003 },
  { n: 'Funghi', cat: 'verdura', kcal: 22, p: 3.1, c: 3.3, sugars: 1.7, f: 0.3, sat: 0.05, fiber: 1, salt: 0.005 },
  { n: 'Banana', cat: 'frutta', kcal: 89, p: 1.1, c: 23, sugars: 12, f: 0.3, sat: 0.1, fiber: 2.6, salt: 0.001 },
  { n: 'Mela', cat: 'frutta', kcal: 52, p: 0.3, c: 14, sugars: 10, f: 0.2, sat: 0.03, fiber: 2.4, salt: 0.001 },
  { n: 'Arancia', cat: 'frutta', kcal: 47, p: 0.9, c: 12, sugars: 9, f: 0.1, sat: 0.02, fiber: 2.4, salt: 0.001 },
  { n: 'Mandarino', cat: 'frutta', kcal: 53, p: 0.8, c: 13.3, sugars: 10.6, f: 0.3, sat: 0.04, fiber: 1.8, salt: 0.005 },
  { n: 'Fragole', cat: 'frutta', kcal: 32, p: 0.7, c: 7.7, sugars: 4.9, f: 0.3, sat: 0.03, fiber: 2, salt: 0.001 },
  { n: 'Kiwi', cat: 'frutta', kcal: 61, p: 1.1, c: 15, sugars: 9, f: 0.5, sat: 0.05, fiber: 3, salt: 0.003 },
  { n: 'Avocado', cat: 'frutta', kcal: 160, p: 2, c: 9, sugars: 0.7, f: 15, sat: 2.1, fiber: 6.7, salt: 0.007 },
  { n: 'Mandorle', cat: 'frutta_secca', kcal: 579, p: 21, c: 22, sugars: 4.4, f: 50, sat: 3.7, fiber: 12.5, salt: 0.001 },
  { n: 'Noci', cat: 'frutta_secca', kcal: 654, p: 15, c: 14, sugars: 2.6, f: 65, sat: 6, fiber: 6.7, salt: 0.002 },
  { n: 'Arachidi', cat: 'frutta_secca', kcal: 567, p: 26, c: 16, sugars: 4, f: 49, sat: 7, fiber: 8.5, salt: 0.02 },
  { n: 'Burro di arachidi', cat: 'frutta_secca', kcal: 588, p: 25, c: 20, sugars: 6, f: 50, sat: 10, fiber: 6, salt: 0.5 },
  { n: "Olio d'oliva", cat: 'frutta_secca', kcal: 884, p: 0, c: 0, sugars: 0, f: 100, sat: 14, fiber: 0, salt: 0 },
  { n: 'Miele', cat: 'dolci', kcal: 304, p: 0.3, c: 82, sugars: 82, f: 0, sat: 0, fiber: 0.2, salt: 0.01 },
  { n: 'Cioccolato fondente', cat: 'dolci', kcal: 546, p: 8, c: 46, sugars: 24, f: 31, sat: 18, fiber: 7, salt: 0.02 },
  { n: 'Proteine in polvere (whey)', cat: 'integratori', kcal: 380, p: 80, c: 8, sugars: 4, f: 5, sat: 2, fiber: 1, salt: 0.6 },

  { n: 'Farro (crudo)', cat: 'cereali', kcal: 335, p: 13, c: 67, sugars: 1, f: 2.5, sat: 0.4, fiber: 8, salt: 0.01 },
  { n: 'Orzo perlato (crudo)', cat: 'cereali', kcal: 352, p: 10, c: 73, sugars: 0.8, f: 2, sat: 0.3, fiber: 6, salt: 0.01 },
  { n: 'Quinoa (cruda)', cat: 'cereali', kcal: 368, p: 14, c: 64, sugars: 1.6, f: 6, sat: 0.7, fiber: 7, salt: 0.01 },
  { n: 'Polenta (farina di mais)', cat: 'cereali', kcal: 353, p: 8, c: 77, sugars: 1, f: 3, sat: 0.5, fiber: 4.5, salt: 0.01 },
  { n: 'Semolino', cat: 'cereali', kcal: 348, p: 12, c: 72, sugars: 0.5, f: 1, sat: 0.2, fiber: 2.8, salt: 0.01 },
  { n: 'Riso basmati (crudo)', cat: 'cereali', kcal: 349, p: 8, c: 77, sugars: 0.1, f: 1, sat: 0.2, fiber: 1.5, salt: 0.01 },
  { n: 'Riso venere (crudo)', cat: 'cereali', kcal: 343, p: 8.5, c: 71, sugars: 0.5, f: 3, sat: 0.5, fiber: 2.5, salt: 0.01 },
  { n: "Pasta all'uovo (cruda)", cat: 'cereali', kcal: 368, p: 13, c: 72, sugars: 3, f: 3.5, sat: 1, fiber: 3, salt: 0.05 },
  { n: 'Pane di segale', cat: 'cereali', kcal: 259, p: 8.5, c: 48, sugars: 2, f: 1.5, sat: 0.3, fiber: 6, salt: 1.3 },
  { n: 'Pane azzimo', cat: 'cereali', kcal: 275, p: 9, c: 57, sugars: 2, f: 1.5, sat: 0.3, fiber: 3, salt: 0.5 },
  { n: 'Tortilla di grano', cat: 'cereali', kcal: 310, p: 8, c: 50, sugars: 1.5, f: 8, sat: 2, fiber: 2.5, salt: 1.1 },
  { n: 'Taralli', cat: 'dolci', kcal: 460, p: 9, c: 60, sugars: 2, f: 20, sat: 6, fiber: 3, salt: 2 },
  { n: 'Grissini', cat: 'cereali', kcal: 400, p: 11, c: 75, sugars: 2, f: 6, sat: 1, fiber: 3, salt: 1.8 },
  { n: 'Muesli', cat: 'cereali', kcal: 370, p: 10, c: 66, sugars: 20, f: 6, sat: 1.5, fiber: 8, salt: 0.1 },
  { n: 'Riso soffiato', cat: 'cereali', kcal: 387, p: 7, c: 85, sugars: 6, f: 1, sat: 0.3, fiber: 2, salt: 0.7 },
  { n: 'Patatine fritte', cat: 'piatti_pronti', kcal: 312, p: 3.4, c: 41, sugars: 0.3, f: 15, sat: 2, fiber: 3, salt: 0.7 },
  { n: 'Purè di patate', cat: 'piatti_pronti', kcal: 105, p: 2, c: 16, sugars: 1.5, f: 4, sat: 2.5, fiber: 1.5, salt: 0.6 },
  { n: 'Wafer alla nocciola', cat: 'dolci', kcal: 510, p: 6, c: 60, sugars: 40, f: 28, sat: 12, fiber: 2, salt: 0.3 },

  { n: 'Fesa di tacchino', cat: 'carne', kcal: 104, p: 24, c: 0, sugars: 0, f: 1, sat: 0.3, fiber: 0, salt: 0.1 },
  { n: 'Hamburger di manzo (crudo)', cat: 'carne', kcal: 215, p: 18, c: 0, sugars: 0, f: 16, sat: 6.5, fiber: 0, salt: 0.15 },
  { n: 'Wurstel', cat: 'salumi', kcal: 260, p: 12, c: 2, sugars: 1, f: 22, sat: 8, fiber: 0, salt: 1.8 },
  { n: 'Pancetta', cat: 'salumi', kcal: 380, p: 14, c: 0, sugars: 0, f: 36, sat: 13, fiber: 0, salt: 2.5 },
  { n: 'Guanciale', cat: 'salumi', kcal: 656, p: 8, c: 0, sugars: 0, f: 68, sat: 26, fiber: 0, salt: 2 },
  { n: 'Coppa', cat: 'salumi', kcal: 380, p: 24, c: 0, sugars: 0, f: 32, sat: 12, fiber: 0, salt: 3.5 },
  { n: 'Culatello', cat: 'salumi', kcal: 200, p: 28, c: 0, sugars: 0, f: 10, sat: 3.5, fiber: 0, salt: 4 },
  { n: "Petto d'anatra", cat: 'carne', kcal: 135, p: 19, c: 0, sugars: 0, f: 6.5, sat: 2, fiber: 0, salt: 0.1 },
  { n: 'Cotechino', cat: 'salumi', kcal: 320, p: 14, c: 2, sugars: 0.5, f: 28, sat: 10, fiber: 0, salt: 1.8 },
  { n: 'Bocconcini di pollo impanati', cat: 'piatti_pronti', kcal: 250, p: 14, c: 18, sugars: 1.5, f: 14, sat: 3, fiber: 1, salt: 1.2 },

  { n: 'Merluzzo surgelato', cat: 'surgelati', kcal: 76, p: 17, c: 0, sugars: 0, f: 0.5, sat: 0.1, fiber: 0, salt: 0.3 },
  { n: 'Aringa', cat: 'pesce', kcal: 158, p: 18, c: 0, sugars: 0, f: 9, sat: 2, fiber: 0, salt: 0.15 },
  { n: "Acciughe sott'olio", cat: 'pesce', kcal: 210, p: 25, c: 0, sugars: 0, f: 12, sat: 2, fiber: 0, salt: 5 },
  { n: 'Seppia', cat: 'pesce', kcal: 72, p: 14, c: 1.3, sugars: 0, f: 1, sat: 0.3, fiber: 0, salt: 0.4 },
  { n: 'Vongole', cat: 'pesce', kcal: 72, p: 12, c: 2.5, sugars: 0, f: 1.5, sat: 0.2, fiber: 0, salt: 0.6 },
  { n: 'Capesante', cat: 'pesce', kcal: 88, p: 17, c: 3, sugars: 0, f: 0.8, sat: 0.1, fiber: 0, salt: 0.4 },
  { n: 'Surimi', cat: 'pesce', kcal: 95, p: 12, c: 10, sugars: 5, f: 0.5, sat: 0.1, fiber: 0, salt: 1.2 },
  { n: 'Pesce spada', cat: 'pesce', kcal: 109, p: 20, c: 0, sugars: 0, f: 3, sat: 0.8, fiber: 0, salt: 0.15 },
  { n: 'Trota', cat: 'pesce', kcal: 120, p: 20, c: 0, sugars: 0, f: 4, sat: 0.9, fiber: 0, salt: 0.1 },

  { n: 'Latte intero', cat: 'latticini', kcal: 64, p: 3.2, c: 4.8, sugars: 4.8, f: 3.6, sat: 2.3, fiber: 0, salt: 0.13 },
  { n: 'Latte scremato', cat: 'latticini', kcal: 35, p: 3.4, c: 5, sugars: 5, f: 0.2, sat: 0.05, fiber: 0, salt: 0.13 },
  { n: 'Latte di soia', cat: 'vegano', kcal: 33, p: 3, c: 1, sugars: 0.5, f: 1.8, sat: 0.2, fiber: 0.5, salt: 0.1 },
  { n: "Latte d'avena", cat: 'vegano', kcal: 47, p: 1, c: 7, sugars: 4, f: 1.5, sat: 0.2, fiber: 0.8, salt: 0.1 },
  { n: 'Latte di mandorla', cat: 'vegano', kcal: 24, p: 0.5, c: 2.5, sugars: 2, f: 1.1, sat: 0.1, fiber: 0.3, salt: 0.1 },
  { n: 'Philadelphia', cat: 'latticini', kcal: 253, p: 5.5, c: 4, sugars: 3, f: 24, sat: 15, fiber: 0, salt: 0.6 },
  { n: 'Stracchino', cat: 'latticini', kcal: 254, p: 17, c: 1, sugars: 1, f: 21, sat: 13, fiber: 0, salt: 1 },
  { n: 'Gorgonzola', cat: 'latticini', kcal: 330, p: 19, c: 0, sugars: 0, f: 27, sat: 17, fiber: 0, salt: 1.8 },
  { n: 'Emmental', cat: 'latticini', kcal: 380, p: 28, c: 0, sugars: 0, f: 30, sat: 19, fiber: 0, salt: 0.7 },
  { n: 'Provolone', cat: 'latticini', kcal: 351, p: 26, c: 2, sugars: 1, f: 27, sat: 17, fiber: 0, salt: 1.7 },
  { n: 'Caciotta', cat: 'latticini', kcal: 320, p: 22, c: 1, sugars: 0.5, f: 25, sat: 16, fiber: 0, salt: 1.5 },
  { n: 'Burrata', cat: 'latticini', kcal: 300, p: 14, c: 2, sugars: 1, f: 26, sat: 16, fiber: 0, salt: 0.5 },
  { n: 'Kefir', cat: 'latticini', kcal: 41, p: 3.3, c: 4.5, sugars: 4, f: 1, sat: 0.6, fiber: 0, salt: 0.1 },
  { n: 'Panna da cucina', cat: 'latticini', kcal: 340, p: 2.5, c: 3, sugars: 3, f: 35, sat: 22, fiber: 0, salt: 0.1 },
  { n: 'Burro', cat: 'latticini', kcal: 758, p: 0.7, c: 0.1, sugars: 0.1, f: 84, sat: 51, fiber: 0, salt: 0.02 },

  { n: 'Piselli (cotti)', cat: 'legumi', kcal: 81, p: 5.4, c: 14, sugars: 3.5, f: 0.4, sat: 0.1, fiber: 5, salt: 0.01 },
  { n: 'Fave (cotte)', cat: 'legumi', kcal: 88, p: 7.6, c: 12, sugars: 2, f: 0.7, sat: 0.1, fiber: 5, salt: 0.01 },
  { n: 'Soia (edamame)', cat: 'legumi', kcal: 122, p: 11, c: 9, sugars: 3, f: 5, sat: 0.6, fiber: 5, salt: 0.01 },
  { n: 'Hummus', cat: 'condimenti', kcal: 166, p: 8, c: 14, sugars: 0.6, f: 9.6, sat: 1.4, fiber: 6, salt: 0.6 },
  { n: 'Tofu', cat: 'vegano', kcal: 76, p: 8, c: 1.9, sugars: 0.6, f: 4.8, sat: 0.7, fiber: 0.4, salt: 0.01 },
  { n: 'Tempeh', cat: 'vegano', kcal: 195, p: 20, c: 8, sugars: 0, f: 11, sat: 2, fiber: 5, salt: 0.01 },
  { n: 'Seitan', cat: 'vegano', kcal: 370, p: 75, c: 14, sugars: 1, f: 1.9, sat: 0.3, fiber: 0.6, salt: 1.5 },

  { n: 'Cavolfiore', cat: 'verdura', kcal: 25, p: 1.9, c: 5, sugars: 2, f: 0.3, sat: 0.05, fiber: 2, salt: 0.03 },
  { n: 'Cavolo cappuccio', cat: 'verdura', kcal: 25, p: 1.3, c: 6, sugars: 3.2, f: 0.1, sat: 0.03, fiber: 2.5, salt: 0.02 },
  { n: 'Verza', cat: 'verdura', kcal: 27, p: 2, c: 5, sugars: 2.8, f: 0.2, sat: 0.03, fiber: 3, salt: 0.02 },
  { n: 'Melanzane', cat: 'verdura', kcal: 25, p: 1.2, c: 6, sugars: 3.2, f: 0.2, sat: 0.02, fiber: 3, salt: 0.001 },
  { n: 'Cetrioli', cat: 'verdura', kcal: 12, p: 0.7, c: 2, sugars: 1.7, f: 0.2, sat: 0.05, fiber: 0.5, salt: 0.002 },
  { n: 'Sedano', cat: 'verdura', kcal: 16, p: 0.8, c: 3, sugars: 1.3, f: 0.2, sat: 0.04, fiber: 1.6, salt: 0.1 },
  { n: 'Cipolla', cat: 'verdura', kcal: 26, p: 1.1, c: 6, sugars: 4.2, f: 0.1, sat: 0.02, fiber: 1.7, salt: 0.004 },
  { n: 'Porri', cat: 'verdura', kcal: 61, p: 1.5, c: 14, sugars: 3.9, f: 0.3, sat: 0.04, fiber: 1.8, salt: 0.05 },
  { n: 'Aglio', cat: 'verdura', kcal: 149, p: 6.4, c: 33, sugars: 1, f: 0.5, sat: 0.1, fiber: 2.1, salt: 0.02 },
  { n: 'Asparagi', cat: 'verdura', kcal: 24, p: 2.4, c: 3.9, sugars: 1.9, f: 0.2, sat: 0.04, fiber: 2.1, salt: 0.002 },
  { n: 'Radicchio', cat: 'verdura', kcal: 13, p: 1.4, c: 1.7, sugars: 0.7, f: 0.2, sat: 0.02, fiber: 2, salt: 0.02 },
  { n: 'Rucola', cat: 'verdura', kcal: 25, p: 2.6, c: 3.7, sugars: 2, f: 0.7, sat: 0.1, fiber: 1.6, salt: 0.03 },
  { n: 'Finocchi', cat: 'verdura', kcal: 9, p: 1.2, c: 1.8, sugars: 1.6, f: 0.2, sat: 0.03, fiber: 3.1, salt: 0.06 },
  { n: 'Barbabietola', cat: 'verdura', kcal: 43, p: 1.6, c: 10, sugars: 7, f: 0.2, sat: 0.03, fiber: 2.8, salt: 0.08 },
  { n: 'Zucca', cat: 'verdura', kcal: 26, p: 1, c: 6.5, sugars: 2.8, f: 0.1, sat: 0.05, fiber: 1.1, salt: 0.001 },
  { n: 'Fagiolini', cat: 'verdura', kcal: 24, p: 1.8, c: 4.5, sugars: 3.3, f: 0.2, sat: 0.05, fiber: 2.7, salt: 0.001 },
  { n: 'Mais dolce', cat: 'verdura', kcal: 86, p: 3.3, c: 19, sugars: 3.2, f: 1.2, sat: 0.6, fiber: 2.7, salt: 0.01 },
  { n: 'Olive verdi', cat: 'condimenti', kcal: 145, p: 1, c: 4, sugars: 0.5, f: 15, sat: 2, fiber: 3.3, salt: 3.5 },
  { n: 'Olive nere', cat: 'condimenti', kcal: 349, p: 2.2, c: 6, sugars: 0, f: 36, sat: 4.7, fiber: 4, salt: 4 },

  { n: 'Pera', cat: 'frutta', kcal: 57, p: 0.4, c: 15, sugars: 10, f: 0.1, sat: 0.02, fiber: 3.1, salt: 0.001 },
  { n: 'Pesca', cat: 'frutta', kcal: 39, p: 0.9, c: 9.5, sugars: 8.4, f: 0.3, sat: 0.02, fiber: 1.5, salt: 0.001 },
  { n: 'Albicocca', cat: 'frutta', kcal: 48, p: 1.4, c: 11, sugars: 9.2, f: 0.4, sat: 0.03, fiber: 2, salt: 0.001 },
  { n: 'Susina', cat: 'frutta', kcal: 46, p: 0.7, c: 11, sugars: 9.9, f: 0.3, sat: 0.02, fiber: 1.4, salt: 0.001 },
  { n: 'Uva', cat: 'frutta', kcal: 67, p: 0.6, c: 17, sugars: 16, f: 0.4, sat: 0.05, fiber: 0.9, salt: 0.002 },
  { n: 'Anguria', cat: 'frutta', kcal: 30, p: 0.6, c: 8, sugars: 6, f: 0.2, sat: 0.03, fiber: 0.4, salt: 0.001 },
  { n: 'Melone', cat: 'frutta', kcal: 34, p: 0.8, c: 8, sugars: 8, f: 0.2, sat: 0.05, fiber: 0.9, salt: 0.016 },
  { n: 'Ananas', cat: 'frutta', kcal: 50, p: 0.5, c: 13, sugars: 10, f: 0.1, sat: 0.02, fiber: 1.4, salt: 0.001 },
  { n: 'Mango', cat: 'frutta', kcal: 60, p: 0.8, c: 15, sugars: 14, f: 0.4, sat: 0.1, fiber: 1.6, salt: 0.001 },
  { n: 'Ciliegie', cat: 'frutta', kcal: 63, p: 1, c: 16, sugars: 13, f: 0.2, sat: 0.03, fiber: 1.6, salt: 0 },
  { n: 'Pompelmo', cat: 'frutta', kcal: 42, p: 0.8, c: 11, sugars: 7, f: 0.1, sat: 0.02, fiber: 1.6, salt: 0 },
  { n: 'Mirtilli', cat: 'frutta', kcal: 57, p: 0.7, c: 14, sugars: 10, f: 0.3, sat: 0.03, fiber: 2.4, salt: 0.001 },
  { n: 'Lamponi', cat: 'frutta', kcal: 52, p: 1.2, c: 12, sugars: 4.4, f: 0.7, sat: 0.03, fiber: 6.5, salt: 0.001 },
  { n: 'More', cat: 'frutta', kcal: 43, p: 1.4, c: 10, sugars: 4.9, f: 0.5, sat: 0.05, fiber: 5.3, salt: 0.001 },
  { n: 'Cachi', cat: 'frutta', kcal: 70, p: 0.6, c: 18, sugars: 16, f: 0.2, sat: 0.05, fiber: 3.6, salt: 0.001 },
  { n: 'Fichi', cat: 'frutta', kcal: 74, p: 0.8, c: 19, sugars: 16, f: 0.3, sat: 0.1, fiber: 2.9, salt: 0.001 },
  { n: 'Datteri', cat: 'frutta', kcal: 282, p: 2.5, c: 75, sugars: 63, f: 0.4, sat: 0.1, fiber: 8, salt: 0.001 },
  { n: 'Prugne secche', cat: 'frutta', kcal: 240, p: 2.2, c: 64, sugars: 38, f: 0.4, sat: 0.1, fiber: 7, salt: 0.01 },
  { n: 'Uvetta', cat: 'frutta', kcal: 299, p: 3, c: 79, sugars: 59, f: 0.5, sat: 0.1, fiber: 3.7, salt: 0.03 },
  { n: 'Limone', cat: 'frutta', kcal: 29, p: 1.1, c: 9, sugars: 2.5, f: 0.3, sat: 0.02, fiber: 2.8, salt: 0.002 },

  { n: 'Nocciole', cat: 'frutta_secca', kcal: 628, p: 15, c: 17, sugars: 4.3, f: 61, sat: 4.5, fiber: 9.7, salt: 0.001 },
  { n: 'Pistacchi', cat: 'frutta_secca', kcal: 562, p: 21, c: 28, sugars: 7.7, f: 45, sat: 5.4, fiber: 10, salt: 0.001 },
  { n: 'Anacardi', cat: 'frutta_secca', kcal: 553, p: 18, c: 30, sugars: 5.9, f: 44, sat: 7.8, fiber: 3.3, salt: 0.015 },
  { n: 'Semi di zucca', cat: 'frutta_secca', kcal: 559, p: 30, c: 11, sugars: 1.4, f: 49, sat: 8.7, fiber: 6, salt: 0.02 },
  { n: 'Semi di girasole', cat: 'frutta_secca', kcal: 584, p: 21, c: 20, sugars: 2.6, f: 51, sat: 5.4, fiber: 8.6, salt: 0.01 },
  { n: 'Semi di chia', cat: 'frutta_secca', kcal: 486, p: 17, c: 42, sugars: 0, f: 31, sat: 3.3, fiber: 34, salt: 0.02 },
  { n: 'Semi di lino', cat: 'frutta_secca', kcal: 534, p: 18, c: 29, sugars: 0.3, f: 42, sat: 3.7, fiber: 27, salt: 0.03 },
  { n: 'Cocco (polpa)', cat: 'frutta_secca', kcal: 354, p: 3.3, c: 15, sugars: 6.2, f: 33, sat: 30, fiber: 9, salt: 0.02 },
  { n: 'Olio di semi di girasole', cat: 'frutta_secca', kcal: 884, p: 0, c: 0, sugars: 0, f: 100, sat: 11, fiber: 0, salt: 0 },
  { n: 'Olio di cocco', cat: 'frutta_secca', kcal: 862, p: 0, c: 0, sugars: 0, f: 99, sat: 87, fiber: 0, salt: 0 },
  { n: 'Margarina', cat: 'condimenti', kcal: 717, p: 0.2, c: 1, sugars: 0.5, f: 80, sat: 22, fiber: 0, salt: 1 },
  { n: 'Tahin (crema di sesamo)', cat: 'condimenti', kcal: 595, p: 17, c: 21, sugars: 0.5, f: 54, sat: 7.5, fiber: 9, salt: 0.03 },

  { n: 'Gelato alla crema', cat: 'dolci', kcal: 216, p: 3.8, c: 24, sugars: 22, f: 11, sat: 6.5, fiber: 0.5, salt: 0.15 },
  { n: 'Gelato al cioccolato', cat: 'dolci', kcal: 216, p: 4, c: 24, sugars: 22, f: 11, sat: 6.5, fiber: 1.5, salt: 0.15 },
  { n: 'Croissant', cat: 'dolci', kcal: 406, p: 8, c: 46, sugars: 12, f: 21, sat: 10, fiber: 2, salt: 0.6 },
  { n: 'Biscotti frollini', cat: 'dolci', kcal: 470, p: 6, c: 65, sugars: 25, f: 20, sat: 9, fiber: 2, salt: 0.5 },
  { n: 'Merendina farcita', cat: 'dolci', kcal: 440, p: 5, c: 55, sugars: 32, f: 22, sat: 10, fiber: 1.5, salt: 0.5 },
  { n: 'Patatine in busta (chips)', cat: 'dolci', kcal: 536, p: 6.5, c: 53, sugars: 0.5, f: 34, sat: 4, fiber: 4.5, salt: 1.5 },
  { n: 'Popcorn', cat: 'dolci', kcal: 480, p: 9, c: 58, sugars: 1, f: 24, sat: 3, fiber: 9, salt: 1.5 },
  { n: 'Marmellata', cat: 'dolci', kcal: 250, p: 0.4, c: 62, sugars: 60, f: 0.1, sat: 0, fiber: 1, salt: 0.02 },
  { n: 'Crema alla nocciola spalmabile', cat: 'dolci', kcal: 539, p: 6, c: 57, sugars: 56, f: 31, sat: 10.5, fiber: 3.5, salt: 0.1 },
  { n: 'Zucchero', cat: 'dolci', kcal: 400, p: 0, c: 100, sugars: 100, f: 0, sat: 0, fiber: 0, salt: 0 },
  { n: 'Caramelle gommose', cat: 'dolci', kcal: 340, p: 3, c: 77, sugars: 46, f: 0, sat: 0, fiber: 0, salt: 0.05 },
  { n: 'Barretta di cioccolato', cat: 'dolci', kcal: 480, p: 7, c: 60, sugars: 55, f: 24, sat: 14, fiber: 3, salt: 0.2 },

  { n: "Succo di frutta (arancia)", cat: 'bevande', kcal: 45, p: 0.5, c: 10, sugars: 10, f: 0, sat: 0, fiber: 0.2, salt: 0.01 },
  { n: 'Bevanda energetica', cat: 'bevande', kcal: 45, p: 0, c: 11, sugars: 11, f: 0, sat: 0, fiber: 0, salt: 0.05 },
  { n: 'Birra', cat: 'bevande', kcal: 43, p: 0.5, c: 3.5, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Vino rosso', cat: 'bevande', kcal: 85, p: 0.1, c: 0.3, sugars: 0.3, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Vino bianco', cat: 'bevande', kcal: 82, p: 0.1, c: 0.6, sugars: 0.6, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Cola', cat: 'bevande', kcal: 42, p: 0, c: 10.6, sugars: 10.6, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Cappuccino (con latte)', cat: 'bevande', kcal: 40, p: 2, c: 3, sugars: 3, f: 2, sat: 1.3, fiber: 0, salt: 0.05 },

  { n: 'Lasagna al forno', cat: 'piatti_pronti', kcal: 145, p: 7, c: 14, sugars: 3, f: 7, sat: 3.5, fiber: 1.5, salt: 0.6 },
  { n: 'Pasta al pesto', cat: 'piatti_pronti', kcal: 175, p: 5, c: 24, sugars: 1.5, f: 7, sat: 2, fiber: 2, salt: 0.5 },
  { n: 'Pasta al ragù', cat: 'piatti_pronti', kcal: 140, p: 7, c: 18, sugars: 2.5, f: 4.5, sat: 1.8, fiber: 1.5, salt: 0.5 },
  { n: 'Risotto ai funghi', cat: 'piatti_pronti', kcal: 130, p: 3, c: 22, sugars: 1, f: 3, sat: 1.2, fiber: 1, salt: 0.5 },
  { n: 'Hamburger completo', cat: 'piatti_pronti', kcal: 295, p: 15, c: 25, sugars: 5, f: 15, sat: 6, fiber: 2, salt: 1 },
  { n: 'Kebab', cat: 'piatti_pronti', kcal: 220, p: 15, c: 18, sugars: 3, f: 10, sat: 4, fiber: 2, salt: 1.2 },
  { n: 'Sushi misto', cat: 'piatti_pronti', kcal: 145, p: 5, c: 27, sugars: 4, f: 1.5, sat: 0.3, fiber: 0.8, salt: 0.7 },
  { n: 'Insalata di riso', cat: 'piatti_pronti', kcal: 150, p: 3.5, c: 25, sugars: 3, f: 4, sat: 0.8, fiber: 1.5, salt: 0.6 },
  { n: 'Minestrone di verdure', cat: 'piatti_pronti', kcal: 40, p: 1.8, c: 6, sugars: 3, f: 1, sat: 0.2, fiber: 2.5, salt: 0.5 },
  { n: 'Zuppa di legumi', cat: 'piatti_pronti', kcal: 90, p: 5.5, c: 14, sugars: 2, f: 1.5, sat: 0.3, fiber: 5, salt: 0.5 },
  { n: 'Tramezzino', cat: 'piatti_pronti', kcal: 250, p: 8, c: 28, sugars: 3, f: 12, sat: 4, fiber: 1.5, salt: 0.9 },
  { n: 'Panino con salame', cat: 'piatti_pronti', kcal: 320, p: 12, c: 35, sugars: 2, f: 15, sat: 5, fiber: 1.5, salt: 1.3 },
  { n: 'Toast prosciutto e formaggio', cat: 'piatti_pronti', kcal: 270, p: 13, c: 26, sugars: 2, f: 13, sat: 5.5, fiber: 1.2, salt: 1.2 },
  { n: 'Pizza diavola', cat: 'piatti_pronti', kcal: 280, p: 12, c: 32, sugars: 3, f: 12, sat: 5, fiber: 2, salt: 1.4 },
  { n: 'Pizza quattro stagioni', cat: 'piatti_pronti', kcal: 260, p: 11, c: 30, sugars: 3, f: 11, sat: 4.5, fiber: 2, salt: 1.3 },

  { n: 'Aceto balsamico', cat: 'condimenti', kcal: 88, p: 0.5, c: 17, sugars: 15, f: 0, sat: 0, fiber: 0, salt: 0.02 },
  { n: 'Maionese', cat: 'condimenti', kcal: 680, p: 1, c: 2, sugars: 1, f: 75, sat: 11, fiber: 0, salt: 1 },
  { n: 'Ketchup', cat: 'condimenti', kcal: 100, p: 1.2, c: 24, sugars: 22, f: 0.2, sat: 0, fiber: 0.5, salt: 2.3 },
  { n: 'Senape', cat: 'condimenti', kcal: 70, p: 4, c: 8, sugars: 3, f: 3.3, sat: 0.2, fiber: 3, salt: 3 },
  { n: 'Salsa di soia', cat: 'condimenti', kcal: 60, p: 6, c: 6, sugars: 1, f: 0, sat: 0, fiber: 0.8, salt: 14 },
  { n: 'Besciamella', cat: 'condimenti', kcal: 130, p: 3, c: 8, sugars: 3, f: 10, sat: 6, fiber: 0.2, salt: 0.5 },
  { n: 'Pesto genovese', cat: 'condimenti', kcal: 435, p: 7, c: 6, sugars: 1, f: 43, sat: 8, fiber: 2, salt: 1.8 },
  { n: 'Passata di pomodoro', cat: 'condimenti', kcal: 21, p: 1.2, c: 3.5, sugars: 3, f: 0.3, sat: 0.05, fiber: 1, salt: 0.02 },

  { n: 'Barretta proteica', cat: 'integratori', kcal: 380, p: 30, c: 40, sugars: 8, f: 12, sat: 4, fiber: 8, salt: 0.5 },
  { n: 'BCAA in polvere', cat: 'integratori', kcal: 370, p: 92, c: 0, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0.1 },
  { n: 'Massa (gainer)', cat: 'integratori', kcal: 380, p: 20, c: 65, sugars: 20, f: 4, sat: 1.5, fiber: 2, salt: 0.4 },

  { n: 'Pasta cotta', cat: 'cereali', kcal: 158, p: 5.8, c: 31, sugars: 1.4, f: 0.9, sat: 0.13, fiber: 1.3, salt: 0.005 },
  { n: 'Riso cotto', cat: 'cereali', kcal: 130, p: 2.7, c: 28, sugars: 0.05, f: 0.3, sat: 0.05, fiber: 0.6, salt: 0.005 },
  { n: 'Pasta al pomodoro', cat: 'piatti_pronti', kcal: 145, p: 4.5, c: 25, sugars: 2.5, f: 3, sat: 0.5, fiber: 1.5, salt: 0.5 },
  { n: 'Riso in bianco', cat: 'piatti_pronti', kcal: 135, p: 2.8, c: 29, sugars: 0.1, f: 0.5, sat: 0.5, fiber: 0.6, salt: 0.3 },

  { n: 'Plumcake', cat: 'dolci', kcal: 380, p: 6, c: 50, sugars: 25, f: 17, sat: 6, fiber: 1.5, salt: 0.4 },
  { n: 'Crostata alla marmellata', cat: 'dolci', kcal: 380, p: 5, c: 55, sugars: 30, f: 15, sat: 5, fiber: 1.5, salt: 0.3 },
  { n: 'Cornetto vuoto (bar)', cat: 'dolci', kcal: 380, p: 7, c: 45, sugars: 15, f: 19, sat: 9, fiber: 1.5, salt: 0.5 },
  { n: 'Fette biscottate integrali', cat: 'cereali', kcal: 397, p: 10, c: 71, sugars: 6, f: 8, sat: 1.2, fiber: 7, salt: 1 },
  { n: 'Pancake', cat: 'dolci', kcal: 227, p: 6, c: 28, sugars: 8, f: 10, sat: 3, fiber: 1, salt: 0.6 },
  { n: 'Muffin', cat: 'dolci', kcal: 377, p: 6, c: 49, sugars: 28, f: 18, sat: 6, fiber: 1.5, salt: 0.5 },
  { n: "Spremuta d'arancia", cat: 'bevande', kcal: 45, p: 0.7, c: 10, sugars: 9, f: 0.2, sat: 0, fiber: 0.3, salt: 0.001 },
  { n: 'Cioccolata calda', cat: 'bevande', kcal: 85, p: 3, c: 12, sugars: 10, f: 3, sat: 2, fiber: 1, salt: 0.1 },
  { n: 'Latte macchiato', cat: 'bevande', kcal: 55, p: 3, c: 4.5, sugars: 4.5, f: 3, sat: 1.8, fiber: 0, salt: 0.06 },
  { n: 'Frullato alla frutta', cat: 'bevande', kcal: 60, p: 1, c: 14, sugars: 13, f: 0.3, sat: 0.1, fiber: 0.8, salt: 0.02 },

  { n: 'Arancini di riso', cat: 'piatti_pronti', kcal: 200, p: 5, c: 26, sugars: 1.5, f: 8, sat: 3, fiber: 1, salt: 0.8 },
  { n: 'Supplì', cat: 'piatti_pronti', kcal: 195, p: 6, c: 25, sugars: 1.5, f: 7.5, sat: 2.8, fiber: 1, salt: 0.7 },
  { n: 'Parmigiana di melanzane', cat: 'piatti_pronti', kcal: 155, p: 6, c: 8, sugars: 3, f: 11, sat: 5, fiber: 2.5, salt: 0.7 },
  { n: 'Cotoletta alla milanese', cat: 'piatti_pronti', kcal: 260, p: 20, c: 12, sugars: 0.5, f: 15, sat: 5, fiber: 0.8, salt: 0.9 },
  { n: 'Orecchiette con cime di rapa', cat: 'piatti_pronti', kcal: 155, p: 5.5, c: 24, sugars: 1.5, f: 4, sat: 1, fiber: 3, salt: 0.5 },
  { n: 'Tagliata di manzo', cat: 'carne', kcal: 200, p: 26, c: 0, sugars: 0, f: 10, sat: 4, fiber: 0, salt: 0.3 },
  { n: 'Saltimbocca alla romana', cat: 'piatti_pronti', kcal: 210, p: 27, c: 1, sugars: 0.5, f: 11, sat: 4.5, fiber: 0.3, salt: 0.9 },
  { n: 'Ossobuco', cat: 'piatti_pronti', kcal: 180, p: 22, c: 2, sugars: 1, f: 9, sat: 3.5, fiber: 0.5, salt: 0.6 },
  { n: 'Vitello tonnato', cat: 'piatti_pronti', kcal: 190, p: 20, c: 2, sugars: 0.5, f: 11, sat: 3, fiber: 0.3, salt: 0.8 },
  { n: 'Focaccia genovese', cat: 'cereali', kcal: 280, p: 7, c: 45, sugars: 2, f: 8, sat: 1.5, fiber: 2, salt: 1.4 },
  { n: 'Farinata di ceci', cat: 'piatti_pronti', kcal: 190, p: 6, c: 20, sugars: 1, f: 9, sat: 1.5, fiber: 3, salt: 0.7 },
  { n: 'Panzerotti fritti', cat: 'piatti_pronti', kcal: 310, p: 9, c: 32, sugars: 2, f: 16, sat: 5, fiber: 1.5, salt: 0.9 },
  { n: 'Piadina farcita', cat: 'piatti_pronti', kcal: 260, p: 9, c: 32, sugars: 2, f: 11, sat: 4, fiber: 1.5, salt: 1.2 },
  { n: 'Bruschetta al pomodoro', cat: 'piatti_pronti', kcal: 165, p: 4, c: 24, sugars: 3, f: 6, sat: 1, fiber: 2, salt: 0.7 },
  { n: 'Caprese (mozzarella e pomodoro)', cat: 'piatti_pronti', kcal: 180, p: 11, c: 3, sugars: 2, f: 14, sat: 6, fiber: 1, salt: 0.6 },
  { n: 'Focaccia pugliese', cat: 'cereali', kcal: 265, p: 6.5, c: 40, sugars: 2, f: 8.5, sat: 1.3, fiber: 2, salt: 1.3 },

  { n: 'Panna cotta', cat: 'dolci', kcal: 210, p: 3, c: 18, sugars: 15, f: 14, sat: 9, fiber: 0, salt: 0.05 },
  { n: 'Tiramisù', cat: 'dolci', kcal: 290, p: 5, c: 27, sugars: 20, f: 18, sat: 10, fiber: 0.5, salt: 0.15 },
  { n: 'Torta al cioccolato', cat: 'dolci', kcal: 370, p: 5, c: 45, sugars: 32, f: 19, sat: 10, fiber: 2, salt: 0.3 },
  { n: 'Budino', cat: 'dolci', kcal: 130, p: 3, c: 20, sugars: 17, f: 4, sat: 2, fiber: 0.3, salt: 0.1 },
  { n: 'Cheesecake', cat: 'dolci', kcal: 320, p: 5, c: 30, sugars: 22, f: 21, sat: 12, fiber: 0.8, salt: 0.3 },
  { n: 'Ciambellone', cat: 'dolci', kcal: 350, p: 6, c: 52, sugars: 32, f: 13, sat: 4.5, fiber: 1, salt: 0.4 },
  { n: 'Yogurt alla frutta', cat: 'latticini', kcal: 95, p: 3.5, c: 15, sugars: 14, f: 2.5, sat: 1.5, fiber: 0.3, salt: 0.1 },
  { n: 'Yogurt bianco intero', cat: 'latticini', kcal: 66, p: 3.5, c: 4.5, sugars: 4.5, f: 3.8, sat: 2.4, fiber: 0, salt: 0.1 },
  { n: 'Frutta secca mista', cat: 'frutta_secca', kcal: 570, p: 18, c: 20, sugars: 5, f: 48, sat: 7, fiber: 8, salt: 0.05 },
  { n: 'Barretta ai cereali', cat: 'dolci', kcal: 390, p: 7, c: 68, sugars: 30, f: 10, sat: 3, fiber: 4, salt: 0.2 },

  { n: 'Chicken nuggets', cat: 'piatti_pronti', kcal: 290, p: 15, c: 18, sugars: 0.5, f: 18, sat: 3, fiber: 1, salt: 1 },
  { n: 'Falafel', cat: 'vegano', kcal: 330, p: 13, c: 32, sugars: 1.5, f: 18, sat: 2, fiber: 5, salt: 0.9 },
  { n: 'Burrito', cat: 'piatti_pronti', kcal: 220, p: 9, c: 28, sugars: 2, f: 8, sat: 3, fiber: 3, salt: 0.9 },
  { n: 'Nachos con formaggio', cat: 'piatti_pronti', kcal: 330, p: 8, c: 36, sugars: 2, f: 17, sat: 6, fiber: 2, salt: 1.2 },
  { n: 'Poke bowl (salmone e riso)', cat: 'piatti_pronti', kcal: 140, p: 8, c: 18, sugars: 3, f: 4, sat: 1, fiber: 1, salt: 0.6 },
  { n: 'Onion rings', cat: 'piatti_pronti', kcal: 300, p: 4, c: 35, sugars: 3, f: 16, sat: 3, fiber: 2, salt: 1 },
  { n: 'Club sandwich', cat: 'piatti_pronti', kcal: 240, p: 12, c: 22, sugars: 3, f: 11, sat: 3, fiber: 1.5, salt: 1 },

  { n: 'Cavolo nero (kale)', cat: 'verdura', kcal: 49, p: 4.3, c: 9, sugars: 1, f: 0.9, sat: 0.1, fiber: 3.6, salt: 0.04 },
  { n: 'Cavolo rosso', cat: 'verdura', kcal: 31, p: 1.4, c: 7.4, sugars: 3.8, f: 0.2, sat: 0.02, fiber: 2.1, salt: 0.03 },
  { n: 'Bietole', cat: 'verdura', kcal: 19, p: 1.8, c: 3.7, sugars: 1.1, f: 0.2, sat: 0.03, fiber: 1.6, salt: 0.2 },
  { n: 'Germogli di soia', cat: 'verdura', kcal: 30, p: 3, c: 5, sugars: 2.5, f: 0.5, sat: 0.06, fiber: 1.9, salt: 0.007 },
  { n: 'Germogli misti', cat: 'verdura', kcal: 25, p: 2.5, c: 4, sugars: 2, f: 0.4, sat: 0.05, fiber: 2, salt: 0.007 },
  { n: 'Carciofi', cat: 'verdura', kcal: 47, p: 3.3, c: 10, sugars: 1, f: 0.2, sat: 0.03, fiber: 5.4, salt: 0.06 },
  { n: 'Rapa', cat: 'verdura', kcal: 28, p: 0.9, c: 6.4, sugars: 3.8, f: 0.1, sat: 0.01, fiber: 1.8, salt: 0.06 },
  { n: 'Rapanelli', cat: 'verdura', kcal: 16, p: 0.7, c: 3.4, sugars: 1.9, f: 0.1, sat: 0.01, fiber: 1.6, salt: 0.02 },
  { n: 'Cicoria', cat: 'verdura', kcal: 23, p: 1.7, c: 4.7, sugars: 0.7, f: 0.3, sat: 0.05, fiber: 3, salt: 0.06 },
  { n: 'Songino (valeriana)', cat: 'verdura', kcal: 21, p: 2, c: 3.6, sugars: 0.4, f: 0.4, sat: 0.05, fiber: 1.9, salt: 0.01 },

  { n: 'Grano saraceno (crudo)', cat: 'cereali', kcal: 343, p: 13, c: 72, sugars: 1, f: 3.4, sat: 0.7, fiber: 10, salt: 0.001 },
  { n: 'Amaranto (crudo)', cat: 'cereali', kcal: 371, p: 14, c: 65, sugars: 1.7, f: 7, sat: 1.5, fiber: 7, salt: 0.02 },
  { n: 'Miglio (crudo)', cat: 'cereali', kcal: 378, p: 11, c: 73, sugars: 1.5, f: 4.2, sat: 0.8, fiber: 8.5, salt: 0.005 },

  { n: 'Alga nori', cat: 'vegano', kcal: 35, p: 5.8, c: 5.1, sugars: 0.5, f: 0.3, sat: 0.1, fiber: 4, salt: 1.5 },
  { n: 'Alga wakame', cat: 'vegano', kcal: 45, p: 3, c: 9, sugars: 0.5, f: 0.6, sat: 0.1, fiber: 3, salt: 5 },
  { n: 'Semi di canapa', cat: 'frutta_secca', kcal: 553, p: 31, c: 8.7, sugars: 1.5, f: 49, sat: 4.6, fiber: 4, salt: 0.01 },
  { n: 'Semi di sesamo', cat: 'frutta_secca', kcal: 573, p: 18, c: 23, sugars: 0.3, f: 50, sat: 7, fiber: 11.8, salt: 0.01 },
  { n: 'Olio di semi di lino', cat: 'frutta_secca', kcal: 884, p: 0, c: 0, sugars: 0, f: 100, sat: 9, fiber: 0, salt: 0 },
  { n: 'Olio di noci', cat: 'frutta_secca', kcal: 884, p: 0, c: 0, sugars: 0, f: 100, sat: 9, fiber: 0, salt: 0 },
  { n: 'Curcuma in polvere', cat: 'condimenti', kcal: 354, p: 8, c: 65, sugars: 3, f: 10, sat: 3, fiber: 21, salt: 0.04 },
  { n: 'Zenzero fresco', cat: 'condimenti', kcal: 80, p: 1.8, c: 18, sugars: 1.7, f: 0.8, sat: 0.2, fiber: 2, salt: 0.02 },

  { n: 'Lenticchie rosse (cotte)', cat: 'legumi', kcal: 100, p: 7.6, c: 17, sugars: 1.5, f: 0.4, sat: 0.1, fiber: 7, salt: 0.01 },
  { n: 'Ceci neri (cotti)', cat: 'legumi', kcal: 160, p: 9, c: 26, sugars: 3, f: 2.5, sat: 0.3, fiber: 8, salt: 0.3 },
  { n: 'Fagioli borlotti (cotti)', cat: 'legumi', kcal: 130, p: 8.7, c: 22, sugars: 0.3, f: 0.5, sat: 0.1, fiber: 6, salt: 0.01 },
  { n: 'Fagioli cannellini (cotti)', cat: 'legumi', kcal: 127, p: 9, c: 21, sugars: 0.3, f: 0.4, sat: 0.1, fiber: 6.5, salt: 0.01 },
  { n: 'Fagioli azuki (cotti)', cat: 'legumi', kcal: 128, p: 7.5, c: 25, sugars: 0.5, f: 0.1, sat: 0.03, fiber: 7.3, salt: 0.01 },
  { n: 'Piselli spezzati (cotti)', cat: 'legumi', kcal: 118, p: 8.3, c: 21, sugars: 2, f: 0.4, sat: 0.1, fiber: 5.5, salt: 0.01 },

  { n: 'Yogurt greco 0% grassi', cat: 'latticini', kcal: 59, p: 10, c: 3.6, sugars: 3.6, f: 0.4, sat: 0.1, fiber: 0, salt: 0.1 },
  { n: 'Skyr', cat: 'latticini', kcal: 63, p: 11, c: 4, sugars: 4, f: 0.2, sat: 0.2, fiber: 0, salt: 0.1 },
  { n: 'Kefir di latte magro', cat: 'latticini', kcal: 35, p: 3.3, c: 4, sugars: 4, f: 0.5, sat: 0.3, fiber: 0, salt: 0.1 },
  { n: 'Kombucha', cat: 'bevande', kcal: 30, p: 0, c: 7, sugars: 6, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Crauti', cat: 'verdura', kcal: 19, p: 0.9, c: 4.3, sugars: 1.8, f: 0.1, sat: 0.02, fiber: 2.9, salt: 1.5 },
  { n: 'Kimchi', cat: 'verdura', kcal: 23, p: 1.1, c: 2.4, sugars: 1, f: 0.5, sat: 0.1, fiber: 2, salt: 2 },
  { n: 'Miso', cat: 'condimenti', kcal: 199, p: 12, c: 26, sugars: 6, f: 6, sat: 1, fiber: 5, salt: 10.5 },
  { n: 'Aceto di mele', cat: 'condimenti', kcal: 21, p: 0, c: 0.9, sugars: 0.4, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Tè verde (senza zucchero)', cat: 'bevande', kcal: 1, p: 0, c: 0.3, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0.001 },
  { n: 'Acqua di cocco', cat: 'bevande', kcal: 19, p: 0.7, c: 3.7, sugars: 3.7, f: 0.2, sat: 0.02, fiber: 1.1, salt: 0.11 },

  { n: 'Mirtilli rossi freschi (cranberry)', cat: 'frutta', kcal: 46, p: 0.4, c: 12, sugars: 4, f: 0.1, sat: 0.02, fiber: 4.6, salt: 0.002 },
  { n: 'Melograno (semi)', cat: 'frutta', kcal: 83, p: 1.7, c: 19, sugars: 14, f: 1.2, sat: 0.03, fiber: 4, salt: 0.003 },
  { n: 'Papaya', cat: 'frutta', kcal: 43, p: 0.5, c: 11, sugars: 8, f: 0.3, sat: 0.03, fiber: 1.7, salt: 0.008 },

  { n: 'Noci pecan', cat: 'frutta_secca', kcal: 691, p: 9, c: 14, sugars: 4, f: 72, sat: 6.2, fiber: 9.6, salt: 0 },
  { n: 'Noci macadamia', cat: 'frutta_secca', kcal: 718, p: 7.9, c: 14, sugars: 4.6, f: 76, sat: 12, fiber: 8.6, salt: 0.001 },
  { n: 'Noci del Brasile', cat: 'frutta_secca', kcal: 656, p: 14, c: 12, sugars: 2.3, f: 66, sat: 15.1, fiber: 7.5, salt: 0.003 },

  { n: 'Bresaola di tacchino', cat: 'salumi', kcal: 108, p: 24, c: 0, sugars: 0, f: 1, sat: 0.3, fiber: 0, salt: 3.2 },
  { n: 'Uova di quaglia', cat: 'uova', kcal: 158, p: 13, c: 0.4, sugars: 0.4, f: 11, sat: 3.6, fiber: 0, salt: 0.14 },
  { n: 'Latte di cocco', cat: 'vegano', kcal: 230, p: 2.3, c: 5.5, sugars: 3, f: 24, sat: 21, fiber: 2.2, salt: 0.02 },
  { n: 'Yogurt di soia', cat: 'vegano', kcal: 43, p: 3.3, c: 3, sugars: 2.5, f: 2, sat: 0.3, fiber: 0.8, salt: 0.05 },
  { n: 'Latte di riso', cat: 'vegano', kcal: 47, p: 0.3, c: 9.2, sugars: 5, f: 1, sat: 0.1, fiber: 0.1, salt: 0.06 },

  // --- Espansione: legumi aggiuntivi ---
  { n: 'Lenticchie verdi (crude)', cat: 'legumi', kcal: 353, p: 24, c: 52, sugars: 2, f: 1.4, sat: 0.2, fiber: 11, salt: 0.01 },
  { n: 'Ceci (crudi)', cat: 'legumi', kcal: 364, p: 19, c: 61, sugars: 11, f: 6, sat: 0.6, fiber: 17, salt: 0.02 },
  { n: 'Fagioli borlotti (secchi, crudi)', cat: 'legumi', kcal: 291, p: 20, c: 47, sugars: 3, f: 1.2, sat: 0.2, fiber: 17, salt: 0.01 },
  { n: 'Fagioli neri (cotti)', cat: 'legumi', kcal: 132, p: 8.9, c: 24, sugars: 0.3, f: 0.5, sat: 0.1, fiber: 8.7, salt: 0.001 },
  { n: 'Fagioli di Spagna (cotti)', cat: 'legumi', kcal: 127, p: 9, c: 21, sugars: 0.4, f: 0.5, sat: 0.1, fiber: 6.5, salt: 0.01 },
  { n: 'Cicerchie (cotte)', cat: 'legumi', kcal: 121, p: 8, c: 20, sugars: 2, f: 0.6, sat: 0.1, fiber: 6, salt: 0.01 },
  { n: 'Lupini (in salamoia)', cat: 'legumi', kcal: 119, p: 16, c: 8, sugars: 1, f: 3, sat: 0.4, fiber: 7.5, salt: 3.5 },

  // --- Espansione: surgelati generici ---
  { n: 'Piselli surgelati (cotti)', cat: 'surgelati', kcal: 70, p: 5, c: 10, sugars: 3, f: 0.5, sat: 0.1, fiber: 5, salt: 0.05 },
  { n: 'Spinaci surgelati (cotti)', cat: 'surgelati', kcal: 21, p: 2.6, c: 1.5, sugars: 0.3, f: 0.4, sat: 0.06, fiber: 2.5, salt: 0.1 },
  { n: 'Minestrone surgelato (crudo)', cat: 'surgelati', kcal: 35, p: 1.8, c: 6, sugars: 2.5, f: 0.3, sat: 0.05, fiber: 2.5, salt: 0.05 },
  { n: 'Fagiolini surgelati (cotti)', cat: 'surgelati', kcal: 25, p: 1.7, c: 4, sugars: 2.8, f: 0.2, sat: 0.03, fiber: 2.7, salt: 0.01 },
  { n: 'Filetti di merluzzo surgelati', cat: 'surgelati', kcal: 80, p: 17, c: 0.5, sugars: 0, f: 0.8, sat: 0.15, fiber: 0, salt: 0.4 },
  { n: 'Bastoncini di pesce surgelati', cat: 'surgelati', kcal: 210, p: 12, c: 18, sugars: 1, f: 10, sat: 1.5, fiber: 1, salt: 1 },
  { n: 'Gamberetti surgelati (cotti)', cat: 'surgelati', kcal: 73, p: 15, c: 0.5, sugars: 0, f: 1, sat: 0.2, fiber: 0, salt: 0.9 },
  { n: 'Mix di verdure surgelate (cotte)', cat: 'surgelati', kcal: 40, p: 2, c: 6, sugars: 3, f: 0.3, sat: 0.05, fiber: 3, salt: 0.03 },
  { n: 'Patatine surgelate da forno (crude)', cat: 'surgelati', kcal: 155, p: 2.5, c: 25, sugars: 0.5, f: 4.5, sat: 0.6, fiber: 2.5, salt: 0.03 },
  { n: 'Pizza surgelata margherita', cat: 'surgelati', kcal: 245, p: 9, c: 30, sugars: 3, f: 9, sat: 4, fiber: 2, salt: 1.1 },
  { n: 'Cordon bleu surgelato', cat: 'surgelati', kcal: 245, p: 14, c: 15, sugars: 1, f: 14, sat: 4, fiber: 1, salt: 1.1 },
  { n: 'Frutti di bosco surgelati', cat: 'surgelati', kcal: 45, p: 0.8, c: 8, sugars: 6, f: 0.3, sat: 0.03, fiber: 4, salt: 0.001 },

  // --- Espansione: dolci/snack generici ---
  { n: 'Snack ai cereali al cioccolato', cat: 'dolci', kcal: 460, p: 6, c: 62, sugars: 35, f: 20, sat: 10, fiber: 4, salt: 0.3 },
  { n: 'Torrone', cat: 'dolci', kcal: 450, p: 8, c: 60, sugars: 55, f: 20, sat: 6, fiber: 2, salt: 0.1 },
  { n: 'Panettone', cat: 'dolci', kcal: 333, p: 7, c: 51, sugars: 26, f: 10, sat: 4, fiber: 2, salt: 0.3 },
  { n: 'Pandoro', cat: 'dolci', kcal: 405, p: 7, c: 51, sugars: 25, f: 18, sat: 9, fiber: 1.5, salt: 0.3 },
  { n: 'Colomba pasquale', cat: 'dolci', kcal: 370, p: 7, c: 50, sugars: 24, f: 15, sat: 6, fiber: 1.5, salt: 0.3 },
  { n: 'Amaretti', cat: 'dolci', kcal: 458, p: 9, c: 63, sugars: 55, f: 19, sat: 2, fiber: 3, salt: 0.1 },
  { n: 'Baci di dama', cat: 'dolci', kcal: 500, p: 6, c: 50, sugars: 30, f: 30, sat: 10, fiber: 2, salt: 0.1 },
  { n: 'Savoiardi', cat: 'dolci', kcal: 390, p: 8, c: 75, sugars: 30, f: 5, sat: 1.5, fiber: 1.5, salt: 0.2 },
  { n: 'Girella / merenda a spirale', cat: 'dolci', kcal: 400, p: 5, c: 55, sugars: 30, f: 17, sat: 8, fiber: 1.5, salt: 0.4 },
  { n: 'Krapfen alla crema', cat: 'dolci', kcal: 350, p: 6, c: 40, sugars: 18, f: 18, sat: 7, fiber: 1.5, salt: 0.4 },
  { n: 'Cioccolato al latte', cat: 'dolci', kcal: 535, p: 7.6, c: 57, sugars: 56, f: 30, sat: 18, fiber: 3, salt: 0.2 },
  { n: 'Cioccolato bianco', cat: 'dolci', kcal: 539, p: 5.9, c: 59, sugars: 59, f: 30, sat: 18, fiber: 0, salt: 0.2 },
  { n: 'Gelatine di frutta', cat: 'dolci', kcal: 320, p: 0, c: 78, sugars: 60, f: 0, sat: 0, fiber: 0, salt: 0.02 },
  { n: 'Liquirizia', cat: 'dolci', kcal: 375, p: 2, c: 88, sugars: 60, f: 0.5, sat: 0.1, fiber: 2, salt: 1 },
  { n: 'Popcorn dolci (al caramello)', cat: 'dolci', kcal: 430, p: 3, c: 78, sugars: 45, f: 12, sat: 6, fiber: 5, salt: 0.5 },
  { n: 'Tortilla chips', cat: 'dolci', kcal: 490, p: 7, c: 60, sugars: 2, f: 25, sat: 3.5, fiber: 4, salt: 1.6 },
  { n: 'Pretzel salati', cat: 'dolci', kcal: 380, p: 10, c: 79, sugars: 2, f: 3, sat: 0.5, fiber: 3, salt: 3 },
  { n: 'Cialde/wafer semplici', cat: 'dolci', kcal: 440, p: 5, c: 68, sugars: 30, f: 16, sat: 8, fiber: 1.5, salt: 0.4 },

  // --- Espansione: bevande ---
  { n: 'Acqua naturale', cat: 'bevande', kcal: 0, p: 0, c: 0, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0.001 },
  { n: 'Acqua tonica', cat: 'bevande', kcal: 34, p: 0, c: 8.5, sugars: 8.5, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Aranciata', cat: 'bevande', kcal: 42, p: 0, c: 10.5, sugars: 10.5, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Tè freddo (zuccherato)', cat: 'bevande', kcal: 32, p: 0, c: 8, sugars: 7.5, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Caffè (senza zucchero)', cat: 'bevande', kcal: 2, p: 0.1, c: 0, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0.001, unit: 'tazzina da caffè', unitGrams: 30 },
  { n: 'Bevanda isotonica', cat: 'bevande', kcal: 24, p: 0, c: 6, sugars: 6, f: 0, sat: 0, fiber: 0, salt: 0.1 },
  { n: 'Vino spumante / prosecco', cat: 'bevande', kcal: 76, p: 0.2, c: 1.5, sugars: 1.5, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Amaro (superalcolico)', cat: 'bevande', kcal: 250, p: 0, c: 25, sugars: 25, f: 0, sat: 0, fiber: 0, salt: 0.01 },
  { n: 'Grappa / distillato', cat: 'bevande', kcal: 231, p: 0, c: 0, sugars: 0, f: 0, sat: 0, fiber: 0, salt: 0 },
  { n: 'Frappè al caffè', cat: 'bevande', kcal: 80, p: 3, c: 10, sugars: 10, f: 3, sat: 2, fiber: 0, salt: 0.08 },
  { n: 'Centrifuga di frutta e verdura', cat: 'bevande', kcal: 40, p: 1, c: 8, sugars: 7, f: 0.2, sat: 0.02, fiber: 1, salt: 0.02 },

  // --- Espansione: salumi generici ---
  { n: 'Salame Milano', cat: 'salumi', kcal: 400, p: 25, c: 1, sugars: 0.5, f: 33, sat: 12, fiber: 0, salt: 3.8 },
  { n: 'Salame Napoli (piccante)', cat: 'salumi', kcal: 410, p: 24, c: 1, sugars: 0.5, f: 34, sat: 13, fiber: 0, salt: 4 },
  { n: 'Salamino piccante', cat: 'salumi', kcal: 460, p: 22, c: 1, sugars: 0.5, f: 41, sat: 15, fiber: 0, salt: 4.2 },
  { n: "'Nduja", cat: 'salumi', kcal: 480, p: 14, c: 2, sugars: 1, f: 46, sat: 16, fiber: 1, salt: 3.5 },
  { n: 'Lardo', cat: 'salumi', kcal: 770, p: 2, c: 0, sugars: 0, f: 84, sat: 33, fiber: 0, salt: 3 },
  { n: 'Zampone', cat: 'salumi', kcal: 291, p: 15, c: 1.5, sugars: 0.5, f: 25, sat: 9, fiber: 0, salt: 1.9 },
  { n: 'Porchetta', cat: 'salumi', kcal: 280, p: 22, c: 0.5, sugars: 0, f: 21, sat: 7, fiber: 0, salt: 2 },

  // --- Espansione: senza glutine generico ---
  { n: 'Pasta di riso (cruda, senza glutine)', cat: 'cereali', kcal: 360, p: 6.5, c: 80, sugars: 0.3, f: 0.6, sat: 0.1, fiber: 1.5, salt: 0.01 },
  { n: 'Pasta di mais (cruda, senza glutine)', cat: 'cereali', kcal: 362, p: 7, c: 80, sugars: 1, f: 1.2, sat: 0.2, fiber: 2.5, salt: 0.01 },
  { n: 'Pane senza glutine', cat: 'cereali', kcal: 260, p: 4, c: 52, sugars: 3, f: 4, sat: 0.5, fiber: 3, salt: 1.1 },
  { n: 'Fette biscottate senza glutine', cat: 'cereali', kcal: 415, p: 5, c: 78, sugars: 6, f: 9, sat: 1, fiber: 3, salt: 1 },
  { n: 'Farina di riso', cat: 'cereali', kcal: 366, p: 6, c: 80, sugars: 0.1, f: 1.4, sat: 0.3, fiber: 2.4, salt: 0.01 },
  { n: 'Farina di mais senza glutine', cat: 'cereali', kcal: 353, p: 8, c: 77, sugars: 1, f: 3, sat: 0.5, fiber: 5, salt: 0.01 },
  { n: 'Biscotti senza glutine', cat: 'dolci', kcal: 470, p: 5, c: 68, sugars: 30, f: 19, sat: 9, fiber: 2, salt: 0.4 },
  { n: 'Grissini senza glutine', cat: 'cereali', kcal: 420, p: 6, c: 78, sugars: 2, f: 9, sat: 1, fiber: 2, salt: 1.8 },
  { n: 'Crackers di riso', cat: 'cereali', kcal: 387, p: 7, c: 82, sugars: 0.5, f: 2.8, sat: 0.4, fiber: 2, salt: 1 },

  // --- Espansione: alternative vegane ---
  { n: 'Proteine di soia testurizzate (secche)', cat: 'vegano', kcal: 336, p: 52, c: 30, sugars: 8, f: 0.9, sat: 0.1, fiber: 14, salt: 0.02 },
  { n: 'Proteine di piselli in polvere', cat: 'vegano', kcal: 375, p: 80, c: 5, sugars: 1, f: 5, sat: 0.6, fiber: 3, salt: 0.7 },
  { n: 'Latte di canapa', cat: 'vegano', kcal: 30, p: 1.2, c: 1, sugars: 1, f: 2.5, sat: 0.3, fiber: 0, salt: 0.1 },
  { n: 'Yogurt di cocco', cat: 'vegano', kcal: 90, p: 0.8, c: 6, sugars: 5, f: 7, sat: 6, fiber: 1, salt: 0.02 },
  { n: 'Hamburger vegetale (soia/piselli)', cat: 'vegano', kcal: 200, p: 18, c: 8, sugars: 1.5, f: 11, sat: 1.5, fiber: 4, salt: 1 },
  { n: 'Wurstel vegetali', cat: 'vegano', kcal: 180, p: 14, c: 6, sugars: 1, f: 11, sat: 1.8, fiber: 3, salt: 1.5 },
  { n: 'Formaggio vegetale (cocco/soia)', cat: 'vegano', kcal: 280, p: 2, c: 4, sugars: 1, f: 28, sat: 24, fiber: 0.5, salt: 1.8 },
  { n: 'Gelato vegano (a base vegetale)', cat: 'vegano', kcal: 190, p: 1.5, c: 24, sugars: 18, f: 9, sat: 8, fiber: 1, salt: 0.1 },

  // --- Espansione: cereali/colazione ---
  { n: 'Fiocchi di avena istantanei', cat: 'cereali', kcal: 375, p: 13, c: 62, sugars: 2, f: 7, sat: 1.3, fiber: 9, salt: 0.05 },
  { n: 'Mix per pancake (senza zucchero aggiunto)', cat: 'cereali', kcal: 320, p: 9, c: 60, sugars: 5, f: 4.5, sat: 0.8, fiber: 3, salt: 1.5 },
  { n: 'Cereali integrali soffiati', cat: 'cereali', kcal: 350, p: 10, c: 70, sugars: 5, f: 3, sat: 0.5, fiber: 10, salt: 0.8 },

  // --- Espansione: carne/pesce ---
  { n: 'Pollo intero con pelle (crudo)', cat: 'carne', kcal: 215, p: 18, c: 0, sugars: 0, f: 15, sat: 4.3, fiber: 0, salt: 0.1 },
  { n: 'Faraona', cat: 'carne', kcal: 110, p: 21, c: 0, sugars: 0, f: 2.5, sat: 0.8, fiber: 0, salt: 0.1 },
  { n: 'Cervo (selvaggina)', cat: 'carne', kcal: 120, p: 22, c: 0, sugars: 0, f: 3, sat: 1.2, fiber: 0, salt: 0.08 },
  { n: 'Halibut', cat: 'pesce', kcal: 110, p: 21, c: 0, sugars: 0, f: 2.3, sat: 0.3, fiber: 0, salt: 0.1 },
  { n: 'Tilapia', cat: 'pesce', kcal: 96, p: 20, c: 0, sugars: 0, f: 1.7, sat: 0.6, fiber: 0, salt: 0.06 },
  { n: 'Baccalà ammollato', cat: 'pesce', kcal: 68, p: 15, c: 0, sugars: 0, f: 0.3, sat: 0.05, fiber: 0, salt: 3 },
  { n: 'Stoccafisso ammollato', cat: 'pesce', kcal: 138, p: 30, c: 0, sugars: 0, f: 1, sat: 0.1, fiber: 0, salt: 0.3 },

  // --- Espansione: latticini ---
  { n: 'Scamorza', cat: 'latticini', kcal: 334, p: 25, c: 1, sugars: 0.5, f: 25, sat: 16, fiber: 0, salt: 1.6 },
  { n: 'Fontina', cat: 'latticini', kcal: 340, p: 25, c: 0, sugars: 0, f: 27, sat: 17, fiber: 0, salt: 1 },
  { n: 'Asiago', cat: 'latticini', kcal: 380, p: 27, c: 0, sugars: 0, f: 30, sat: 19, fiber: 0, salt: 1.6 },
  { n: 'Pecorino', cat: 'latticini', kcal: 387, p: 26, c: 0, sugars: 0, f: 32, sat: 21, fiber: 0, salt: 2.6 },
  { n: 'Robiola', cat: 'latticini', kcal: 300, p: 13, c: 2, sugars: 2, f: 27, sat: 18, fiber: 0, salt: 0.8 },
  { n: 'Crescenza', cat: 'latticini', kcal: 293, p: 17, c: 1.5, sugars: 1, f: 24, sat: 16, fiber: 0, salt: 1 },
];

const CATEGORIES = [
  { key: 'cereali', label: 'Cereali e pane' },
  { key: 'legumi', label: 'Legumi' },
  { key: 'carne', label: 'Carne' },
  { key: 'salumi', label: 'Salumi' },
  { key: 'pesce', label: 'Pesce' },
  { key: 'uova', label: 'Uova' },
  { key: 'latticini', label: 'Latticini' },
  { key: 'verdura', label: 'Verdura' },
  { key: 'frutta', label: 'Frutta' },
  { key: 'frutta_secca', label: 'Frutta secca e oli' },
  { key: 'dolci', label: 'Dolci e snack' },
  { key: 'bevande', label: 'Bevande' },
  { key: 'piatti_pronti', label: 'Piatti pronti' },
  { key: 'condimenti', label: 'Condimenti e salse' },
  { key: 'integratori', label: 'Integratori' },
  { key: 'vegano', label: 'Alternative vegane' },
  { key: 'surgelati', label: 'Surgelati' },
];

// Distanza di edit (Levenshtein), usata solo come fallback quando la ricerca per sottostringa
// non trova nulla: permette di trovare "mozzarella" anche digitando "mozzarela" o "pomodoroo".
function editDistance(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function fuzzyMatch(query, name) {
  const q = query.toLowerCase().trim();
  if (!q) return false;
  const words = name.toLowerCase().split(/[\s(),\/]+/).filter(Boolean);
  const threshold = q.length <= 4 ? 1 : q.length <= 8 ? 2 : 3;
  return words.some(w => editDistance(q, w) <= threshold);
}

// Campi richiesti a Open Food Facts: 'nutriments' porta con sé l'intero oggetto nutrienti
// (non è selezionabile per singolo nutriente), gli altri servono per marca/quantità/EAN.
// image_front_url/ingredients_text/allergens_tags/nutriscore_grade/nova_group sono gratuiti
// nella stessa risposta ma non venivano richiesti: mostrati nel pannello prodotto (vedi sotto).
const OFF_FIELDS = 'product_name,product_name_it,brands,quantity,serving_size,code,nutriments,image_front_url,ingredients_text,ingredients_text_it,allergens_tags,nutriscore_grade,nova_group';

// Le 14 categorie di allergeni la cui indicazione è obbligatoria per legge nell'UE (Reg. 1169/2011):
// unica traduzione affidabile dei tag della tassonomia Open Food Facts, non generata a caso.
const ALLERGEN_LABELS = {
  gluten: 'Glutine', crustaceans: 'Crostacei', eggs: 'Uova', fish: 'Pesce', peanuts: 'Arachidi',
  soybeans: 'Soia', milk: 'Latte', nuts: 'Frutta a guscio', celery: 'Sedano', mustard: 'Senape',
  'sesame-seeds': 'Sesamo', 'sulphur-dioxide-and-sulphites': 'Anidride solforosa e solfiti',
  lupin: 'Lupini', molluscs: 'Molluschi',
};
function mapAllergenTags(tags) {
  if (!Array.isArray(tags) || tags.length === 0) return undefined;
  const labels = tags.map(t => {
    const key = t.replace(/^en:/, '');
    return ALLERGEN_LABELS[key] || key.replace(/-/g, ' ');
  });
  return [...new Set(labels)];
}
// Palette ufficiale Nutri-Score (stessa usata in etichetta dai produttori UE).
const NUTRISCORE_COLORS = { A: '#1e7d34', B: '#6cb33f', C: '#f8b91e', D: '#e67e22', E: '#dd2c1a' };

function convOrUndef(v, factor, decimals) {
  if (v === undefined || v === null || v === '' || Number.isNaN(Number(v))) return undefined;
  const f = Math.pow(10, decimals);
  return Math.round(Number(v) * factor * f) / f;
}

// Etichette extra mostrate solo se il prodotto le fornisce davvero (mai un finto 0): vitamine e
// minerali sono campi volontari sull'etichetta UE, a differenza di energia/macro/sale che sono
// obbligatori e quasi sempre presenti.
const EXTRA_NUTRIENT_FIELDS = [
  ['mono', 'Grassi monoinsaturi', 'g'],
  ['poly', 'Grassi polinsaturi', 'g'],
  ['sodium', 'Sodio', 'mg'],
  ['cholesterol', 'Colesterolo', 'mg'],
  ['potassium', 'Potassio', 'mg'],
  ['calcium', 'Calcio', 'mg'],
  ['magnesium', 'Magnesio', 'mg'],
  ['iron', 'Ferro', 'mg'],
  ['vitaminA', 'Vitamina A', 'µg'],
  ['vitaminC', 'Vitamina C', 'mg'],
  ['vitaminD', 'Vitamina D', 'µg'],
  ['vitaminE', 'Vitamina E', 'mg'],
  ['vitaminB1', 'Vitamina B1', 'mg'],
  ['vitaminB2', 'Vitamina B2', 'mg'],
  ['vitaminB6', 'Vitamina B6', 'mg'],
  ['vitaminB12', 'Vitamina B12', 'µg'],
  ['folate', 'Folati (acido folico)', 'µg'],
];
// Tutte le chiavi secondarie scalabili linearmente per porzione (oltre a kcal/p/c/f) — usate sia
// nel calcolo preview sia nel salvataggio nel diario.
const NUTRIENT_KEYS = ['kj', 'sugars', 'sat', 'fiber', 'salt', ...EXTRA_NUTRIENT_FIELDS.map(([k]) => k)];

// Scala i valori nutrizionali di un alimento (sempre per 100g, sia per FOODS/coach sia per i
// risultati Open Food Facts/scanner) sulla quantità realmente inserita. Unica funzione usata sia
// dall'anteprima mostrata al cliente sia dal salvataggio nel diario (aggiunta singola e coda
// scanner): prima di questa estrazione la stessa formula era duplicata in entrambi i punti, con
// il rischio concreto che una modifica futura la corregga in un punto e non nell'altro, facendo
// divergere silenziosamente quello che il cliente vede da quello che viene davvero salvato.
// Sempre e solo valore_per_100g × grammi / 100, una volta sola: mai una doppia moltiplicazione.
export function scaleNutrientsByGrams(food, grams) {
  const r = grams / 100;
  const result = {
    kcal: Math.round(food.kcal * r),
    p: Math.round(food.p * r * 10) / 10,
    c: Math.round(food.c * r * 10) / 10,
    f: Math.round(food.f * r * 10) / 10,
  };
  NUTRIENT_KEYS.forEach(k => {
    const v = food[k];
    result[k] = (v === undefined || v === null) ? undefined : Math.round(v * r * 100) / 100;
  });
  return result;
}

// Icona per macronutriente nei suggerimenti del Coach AI (generateMealSuggestions): rende
// riconoscibile a colpo d'occhio quale macro riguarda un consiglio, senza dover leggere il testo.
const NUTRIENT_ICONS = { p: '🥩', c: '🍚', f: '🥑' };

// Sopra questa soglia una singola porzione è quasi certamente un errore di battitura (es. "31250"
// invece di "312,5" o "125") piuttosto che un pasto reale: 3kg è già estremamente generoso (più di
// una teglia di lasagne intera). Non blocca il salvataggio — chiede solo conferma esplicita, cosi
// un caso limite genuino resta comunque possibile, ma un fat-finger non produce più in silenzio un
// totale giornaliero assurdo (kcal/macro moltiplicati per centinaia di volte il valore reale).
export const IMPLAUSIBLE_GRAMS_THRESHOLD = 3000;
// Simmetrica alla soglia massima: un valore diverso da zero ma sotto 1g (es. "0.186" invece di
// "186") azzera in silenzio kcal e proteine di un pasto reale — riscontrato su un caso reale dove
// un intero secondo piatto è sparito dal totale giornaliero senza alcun avviso, portando a
// concludere erroneamente che l'apporto proteico fosse basso quando in realtà non era mai stato
// contato. Non copre lo 0 esatto (già gestito a monte come "grammi non inseriti").
export const IMPLAUSIBLE_MIN_GRAMS_THRESHOLD = 1;
export function confirmImplausibleGrams(gv, foodName) {
  if (gv > 0 && gv < IMPLAUSIBLE_MIN_GRAMS_THRESHOLD) {
    return confirm(`Hai inserito ${gv}g di "${foodName}": è una quantità quasi nulla per una singola porzione. Confermi che è corretta?`);
  }
  if (gv <= IMPLAUSIBLE_GRAMS_THRESHOLD) return true;
  return confirm(`Hai inserito ${gv}g (${(gv / 1000).toFixed(1)}kg) di "${foodName}": è una quantità molto insolita per una singola porzione. Confermi che è corretta?`);
}

// Guardia distinta da IMPLAUSIBLE_GRAMS_THRESHOLD: quando un prodotto ha una porzione/pezzo molto
// piccolo (es. 2g), un conteggio assurdo può restare comunque sotto i 3kg totali (25 pezzi da 2g =
// 50g, un peso del tutto plausibile) pur essendo chiaramente un errore come NUMERO di pezzi/porzioni
// mangiati in un pasto. Controlla solo il conteggio quando il totale in grammi non ha già fatto
// scattare l'altra guardia, per non mostrare due conferme in sequenza per lo stesso errore.
export const IMPLAUSIBLE_UNIT_QTY_THRESHOLD = 30;
export function confirmImplausibleUnitQty(qty, unitLabel, foodName) {
  if (qty <= IMPLAUSIBLE_UNIT_QTY_THRESHOLD) return true;
  return confirm(`Hai inserito ${qty} ${unitLabel} di "${foodName}": è un numero insolito per un solo pasto. Confermi che è corretto?`);
}

// selected.unit ha solo 3 valori possibili in tutto il file: 'pezzo'/'porzione' da
// resolvePieceInfo, più 'tazzina da caffè' impostato a mano su una voce di FOODS. Un caso
// esplicito per ciascuno è corretto e più sicuro di un algoritmo generico di pluralizzazione
// italiana: un precedente "finisce per 'a' -> 'e'" pluralizzava bene "tazzina da caffè" per
// coincidenza ma non gestiva affatto "porzione" (plurale "porzioni") né "pezzo" (plurale
// "pezzi"). Per qualunque valore non elencato qui, restituire il singolare invariato resta
// comunque più onesto di un plurale indovinato che potrebbe risultare sbagliato.
export function pluralizeUnit(unit) {
  if (unit === 'porzione') return 'porzioni';
  if (unit === 'pezzo') return 'pezzi';
  if (unit === 'tazzina da caffè') return 'tazzine da caffè';
  return unit;
}

// Riconosce un multipack tipo "6 x 25 g" / "10x30 g" / "4 X 125g": restituisce il peso del
// singolo pezzo SOLO quando il formato è inequivocabile, mai una stima quando non lo è. Questo
// è esattamente il caso del bug segnalato: senza distinguere un multipack da un prodotto singolo,
// l'app assumeva sempre "100g" come porzione, anche quando il barcode era quello di una confezione
// da più pezzi (es. una scatola di 6 barrette da 25g ciascuna).
export function parseMultipackPieceGrams(quantity) {
  if (!quantity) return null;
  const m = String(quantity).match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i);
  if (!m) return null;
  const pieceGrams = parseFloat(m[2].replace(',', '.'));
  return Number.isFinite(pieceGrams) && pieceGrams > 0 ? pieceGrams : null;
}

// Riconosce una porzione singola dichiarata in etichetta da Open Food Facts (serving_size), es.
// "25 g", "25 g (1 biscotto)", "30 ml". Un solo numero esplicito in grammi/millilitri, mai un
// intervallo o un formato ambiguo (che resterebbe null, non una stima inventata).
export function parseServingGrams(servingSize) {
  if (!servingSize) return null;
  const m = String(servingSize).match(/(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i);
  if (!m) return null;
  const grams = parseFloat(m[1].replace(',', '.'));
  return Number.isFinite(grams) && grams > 0 ? grams : null;
}

// Punto unico che decide il peso del "pezzo/porzione" di un prodotto scansionato, usato sia per
// i risultati freschi da Open Food Facts sia per le righe già in cache (tabella "products"): il
// multipack ha priorità perché è il dato più oggettivo (nessuna ambiguità in "6x25g"), la
// porzione dichiarata da OFF è il secondo segnale più affidabile. Se nessuno dei due è
// determinabile, unitGrams resta undefined: mai un peso a singolo pezzo inventato.
export function resolvePieceInfo(quantity, servingSize) {
  const fromMultipack = parseMultipackPieceGrams(quantity);
  if (fromMultipack) return { unit: 'pezzo', unitGrams: fromMultipack };
  const fromServing = parseServingGrams(servingSize);
  if (fromServing) return { unit: 'porzione', unitGrams: fromServing };
  return { unit: undefined, unitGrams: undefined };
}

// Mappa un prodotto Open Food Facts nell'oggetto interno usato ovunque nell'app. I nutrienti
// assenti restano undefined (mai fabbricati a 0): OFF riporta vitamine/minerali solo quando il
// produttore li ha davvero dichiarati in etichetta.
function mapOFFProduct(pr) {
  if (!pr) return null;
  const n = pr.nutriments || {};
  const name = (pr.product_name_it || pr.product_name || '').trim();
  const kcal = convOrUndef(n['energy-kcal_100g'] ?? n['energy-kcal'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : undefined), 1, 0);
  if (!name || kcal == null) return null;
  const { unit, unitGrams } = resolvePieceInfo(pr.quantity, pr.serving_size);
  return {
    n: name,
    brand: pr.brands ? pr.brands.split(',')[0].trim() : undefined,
    code: pr.code,
    quantity: pr.quantity,
    servingSize: pr.serving_size || undefined,
    unit, unitGrams,
    kcal,
    kj: convOrUndef(n['energy-kj_100g'], 1, 0),
    p: convOrUndef(n.proteins_100g, 1, 1) ?? 0,
    c: convOrUndef(n.carbohydrates_100g, 1, 1) ?? 0,
    sugars: convOrUndef(n.sugars_100g, 1, 1),
    f: convOrUndef(n.fat_100g, 1, 1) ?? 0,
    sat: convOrUndef(n['saturated-fat_100g'], 1, 1),
    mono: convOrUndef(n['monounsaturated-fat_100g'], 1, 1),
    poly: convOrUndef(n['polyunsaturated-fat_100g'], 1, 1),
    fiber: convOrUndef(n.fiber_100g, 1, 1),
    salt: convOrUndef(n.salt_100g, 1, 2),
    sodium: convOrUndef(n.sodium_100g, 1000, 0),
    cholesterol: convOrUndef(n.cholesterol_100g, 1000, 0),
    potassium: convOrUndef(n.potassium_100g, 1000, 0),
    calcium: convOrUndef(n.calcium_100g, 1000, 0),
    magnesium: convOrUndef(n.magnesium_100g, 1000, 0),
    iron: convOrUndef(n.iron_100g, 1000, 1),
    vitaminA: convOrUndef(n['vitamin-a_100g'], 1e6, 0),
    vitaminC: convOrUndef(n['vitamin-c_100g'], 1000, 1),
    vitaminD: convOrUndef(n['vitamin-d_100g'], 1e6, 1),
    vitaminE: convOrUndef(n['vitamin-e_100g'], 1000, 1),
    vitaminB1: convOrUndef(n['vitamin-b1_100g'], 1000, 2),
    vitaminB2: convOrUndef(n['vitamin-b2_100g'], 1000, 2),
    vitaminB6: convOrUndef(n['vitamin-b6_100g'], 1000, 2),
    vitaminB12: convOrUndef(n['vitamin-b12_100g'], 1e6, 2),
    folate: convOrUndef(n['folates_100g'] ?? n['vitamin-b9_100g'], 1e6, 0),
    image: pr.image_front_url || undefined,
    ingredients: (pr.ingredients_text_it || pr.ingredients_text || '').trim() || undefined,
    allergens: mapAllergenTags(pr.allergens_tags),
    nutriscore: /^[a-e]$/.test(pr.nutriscore_grade || '') ? pr.nutriscore_grade.toUpperCase() : undefined,
    novaGroup: [1, 2, 3, 4].includes(pr.nova_group) ? pr.nova_group : undefined,
    online: true,
  };
}

// Mappa una riga della tabella condivisa "products" (cache locale di prodotti già trovati su
// Open Food Facts o inseriti a mano da un utente) nello stesso formato usato ovunque nell'app.
function mapCatalogRow(row) {
  // Come mapOFFProduct: senza un kcal valido, Number(undefined) darebbe NaN (o Number(null) uno 0
  // silenzioso) che si propagherebbe nei totali del diario mostrando "NaN kcal" o una sottostima
  // silenziosa — meglio scartare la riga (dato di cache corrotto/legacy) che mostrarla sbagliata.
  const kcal = Number(row.kcal);
  if (!row.name || !Number.isFinite(kcal)) return null;
  // Stesso motivo di mapOFFProduct: senza questo, un prodotto già in cache (la stragrande
  // maggioranza delle scansioni dopo la prima volta che qualcuno lo cerca) perderebbe di nuovo
  // l'informazione di porzione/multipack, ripresentando il bug segnalato ad ogni riscansione.
  const { unit, unitGrams } = resolvePieceInfo(row.quantity, row.serving_size);
  return {
    n: row.name,
    brand: row.brand || undefined,
    code: row.barcode,
    quantity: row.quantity || undefined,
    servingSize: row.serving_size || undefined,
    unit, unitGrams,
    kcal,
    p: Number(row.protein) || 0,
    c: Number(row.carbs) || 0,
    f: Number(row.fat) || 0,
    sugars: row.sugars != null ? Number(row.sugars) : undefined,
    sat: row.saturated_fat != null ? Number(row.saturated_fat) : undefined,
    fiber: row.fiber != null ? Number(row.fiber) : undefined,
    salt: row.salt != null ? Number(row.salt) : undefined,
    image: row.image_url || undefined,
    ingredients: row.ingredients_text || undefined,
    allergens: row.allergens?.length ? row.allergens : undefined,
    nutriscore: row.nutriscore_grade || undefined,
    novaGroup: row.nova_group || undefined,
    online: true,
    catalogSource: row.source,
  };
}

// Salva in cache (upsert per barcode) un prodotto trovato su Open Food Facts, così la prossima
// scansione/ricerca dello stesso codice è istantanea e non richiede più una chiamata a OFF.
// Fire-and-forget: se fallisce (es. riga già inserita da un altro utente con source 'user',
// bloccata di proposito dalla RLS) non deve interrompere la ricerca in corso.
async function cacheOffProduct(mapped) {
  if (!mapped?.code || mapped.kcal == null) return;
  try {
    await supabase.from('products').upsert({
      barcode: mapped.code,
      name: mapped.n,
      brand: mapped.brand || null,
      image_url: mapped.image || null,
      ingredients_text: mapped.ingredients || null,
      allergens: mapped.allergens || null,
      nutriscore_grade: mapped.nutriscore || null,
      nova_group: mapped.novaGroup || null,
      quantity: mapped.quantity || null,
      serving_size: mapped.servingSize || null,
      kcal: mapped.kcal, protein: mapped.p, carbs: mapped.c, fat: mapped.f,
      sugars: mapped.sugars ?? null, saturated_fat: mapped.sat ?? null, fiber: mapped.fiber ?? null, salt: mapped.salt ?? null,
      source: 'off',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'barcode' });
  } catch {
    // Cache best-effort: un fallimento qui non deve mai bloccare la ricerca dell'utente.
  }
}

// Risolve un barcode passando dalla edge function "product-lookup": controlla il catalogo
// condiviso e, solo se assente, interroga Open Food Facts lato server (può identificarsi con uno
// User-Agent, cosa che fetch() nel browser non permette) e mette in cache il risultato per la
// prossima scansione, da chiunque. Se la edge function non risponde (rete, cold start), ripiega
// su una chiamata diretta a OFF dal client per non lasciare l'utente senza risultato.
async function fetchProductByBarcode(barcode) {
  try {
    const { data, error } = await supabase.functions.invoke('product-lookup', { body: { barcode } });
    if (error) throw error;
    return data?.product ? mapCatalogRow(data.product) : null;
  } catch {
    try {
      const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json?fields=${OFF_FIELDS}&lc=it`);
      const data = await res.json();
      const mapped = data.status === 1 ? mapOFFProduct(data.product) : null;
      if (mapped) cacheOffProduct(mapped);
      return mapped;
    } catch {
      return null;
    }
  }
}

function todayStr(base = new Date()) {
  const off = base.getTimezoneOffset();
  const local = new Date(base.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
}

function fmtDate(s) {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

// Chiave stabile per un alimento, usata sia per i preferiti (dedup su food_favorites) sia per
// riconoscere se un risultato è già tra i preferiti dell'utente.
function foodKey(food) {
  if (food.fromCoach) return `coach:${food.id}`;
  if (food.online) return `off:${food.code || food.n.toLowerCase()}`;
  return `local:${food.n.toLowerCase()}`;
}

// Il nome salvato nel diario include " (NNg)" in coda quando l'alimento è stato aggiunto tramite
// grammi (vedi addEntry): per riusarlo come voce "recente"/"più usata" va prima ripulito.
function stripGramsSuffix(name) {
  return (name || '').replace(/\s*\(\d+(\.\d+)?g\)\s*$/, '').trim();
}

// Punteggio di rilevanza per l'ordinamento di default della ricerca: nome esatto, poi "inizia
// con", poi "una parola inizia con", poi sottostringa generica, poi tutto il resto (fuzzy match).
function relevanceScore(q, name) {
  const n = name.toLowerCase();
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  if (n.split(/[\s(),\/]+/).some(w => w.startsWith(q))) return 2;
  if (n.includes(q)) return 3;
  return 4;
}

// "Dati completi" solo se il set base (zuccheri/saturi/fibre/sale) è presente per intero: sugli
// alimenti locali è sempre vero (li abbiamo compilati tutti), su quelli del coach o Open Food
// Facts dipende da cosa è stato davvero fornito — non è mai un'etichetta finta.
function hasCompleteData(food) {
  return [food.sugars, food.sat, food.fiber, food.salt].every(v => v !== undefined && v !== null);
}

const RECENT_SEARCH_LIMIT = 8;
function recentSearchKey(userId) { return `diet-recent-searches-${userId}`; }
function loadRecentSearches(userId) {
  try { return JSON.parse(localStorage.getItem(recentSearchKey(userId))) || []; } catch { return []; }
}
function saveRecentSearch(userId, term) {
  const t = term.trim();
  if (t.length < 3 || /^\d+$/.test(t)) return loadRecentSearches(userId);
  try {
    const existing = loadRecentSearches(userId).filter(s => s.toLowerCase() !== t.toLowerCase());
    const updated = [t, ...existing].slice(0, RECENT_SEARCH_LIMIT);
    localStorage.setItem(recentSearchKey(userId), JSON.stringify(updated));
    return updated;
  } catch { return loadRecentSearches(userId); }
}

function ScannerModal({ onResult, onClose, onContinuousAdd, userId }) {
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const [status, setStatus] = useState('start');
  const [manualCode, setManualCode] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [toast, setToast] = useState(null);
  const continuousModeRef = useRef(false);
  const lastCodeRef = useRef({ code: null, time: 0 });
  useEffect(() => { continuousModeRef.current = continuousMode; }, [continuousMode]);
  // Distinto dal "cancelled" locale dell'effetto di avvio fotocamera: questo resta valido per
  // tutta la vita del modale e viene controllato anche dopo un lookup di rete già in volo, così
  // un risultato arrivato in ritardo (rete lenta) non ripopola il form/la coda dopo che l'utente
  // ha già chiuso lo scanner.
  const closedRef = useRef(false);
  const handleClose = () => { closedRef.current = true; stopCamera(); onClose(); };

  // Codice non trovato né in cache né su Open Food Facts: l'utente può crearlo a mano, così
  // resta in catalogo per la prossima scansione (da chiunque) dello stesso barcode.
  const [notFoundBarcode, setNotFoundBarcode] = useState(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [createError, setCreateError] = useState('');
  const [newProduct, setNewProduct] = useState({ name: '', brand: '', kcal: '', p: '', c: '', f: '' });

  useEffect(() => {
    let cancelled = false;
    // React.StrictMode (main.jsx) in sviluppo monta, smonta e rimonta ogni effect una volta per
    // verificarne la pulizia: il cleanup qui sotto mette closedRef a true, ma senza resettarlo a
    // false al (ri)avvio dell'effect, il "rimontaggio" simulato lo lascerebbe bloccato a true per
    // sempre — ogni scansione da quel momento in poi verrebbe scartata in silenzio (vedi i
    // controlli su closedRef in lookupBarcode/lookupBarcodeContinuous più sotto).
    closedRef.current = false;

    const start = async () => {
      try {
        const codeReader = await createBarcodeReader();
        if (cancelled) return;
        const controls = await codeReader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current,
          (result, err) => {
            if (cancelled || !result) return;
            const text = result.getText();
            if (continuousModeRef.current) {
              // Cooldown: mentre il codice resta inquadrato, zxing lo ridecodifica più volte al
              // secondo — senza filtro aggiungeremmo lo stesso prodotto decine di volte.
              const now = Date.now();
              if (lastCodeRef.current.code === text && now - lastCodeRef.current.time < 4000) return;
              lastCodeRef.current = { code: text, time: now };
              lookupBarcodeContinuous(text);
              return;
            }
            cancelled = true;
            stopCamera();
            lookupBarcode(text);
          }
        );
        if (cancelled) { controls.stop(); return; }
        controlsRef.current = controls;
        setStatus('scanning');
      } catch (e) {
        if (!cancelled) {
          setStatus('error');
          setShowManual(true);
        }
      }
    };

    start();
    return () => {
      cancelled = true;
      closedRef.current = true;
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    controlsRef.current?.stop();
    controlsRef.current = null;
  };

  const lookupBarcode = async (barcode) => {
    setStatus('loading');
    try {
      const mapped = await fetchProductByBarcode(barcode);
      if (closedRef.current) return;
      if (mapped) {
        onResult(mapped);
        onClose();
      } else {
        setNotFoundBarcode(barcode);
        setStatus('notfound');
        setShowManual(true);
      }
    } catch {
      if (closedRef.current) return;
      setNotFoundBarcode(barcode);
      setStatus('notfound');
      setShowManual(true);
    }
  };

  // Variante per la scansione continua: non ferma la fotocamera né chiude il modale, aggiunge
  // il prodotto trovato a una coda e mostra una piccola conferma prima di riprendere a scansionare.
  const lookupBarcodeContinuous = async (barcode) => {
    // onContinuousAdd va sempre chiamato, anche se lo scanner è già stato chiuso ("Fine
    // scansione") mentre questa ricerca era ancora in corso: l'utente ha già scansionato quel
    // prodotto prima di chiudere, e scartarlo in silenzio perderebbe una scansione già acquisita.
    // closedRef qui va usato solo per evitare di aggiornare lo stato locale (toast) di un modale
    // che non è più visibile, non per scartare il risultato stesso.
    try {
      const mapped = await fetchProductByBarcode(barcode);
      if (mapped) {
        onContinuousAdd(mapped);
        if (!closedRef.current) setToast({ ok: true, text: mapped.n });
      } else if (!closedRef.current) {
        setToast({ ok: false, text: 'Prodotto non trovato' });
      }
    } catch {
      if (!closedRef.current) setToast({ ok: false, text: 'Errore di connessione' });
    }
    if (!closedRef.current) setTimeout(() => setToast(null), 2000);
  };

  const handleManualLookup = async () => {
    const code = manualCode.trim().replace(/\D/g, '');
    if (code.length < 8) return;
    stopCamera();
    await lookupBarcode(code);
  };

  // Prodotto non trovato né in cache né su Open Food Facts: l'utente lo crea a mano per il
  // barcode scansionato. Resta nel catalogo condiviso per la prossima scansione, da chiunque.
  const createProduct = async () => {
    const kcal = parseFloat(newProduct.kcal);
    if (!newProduct.name.trim() || !(kcal > 0) || !notFoundBarcode || creatingProduct) return;
    setCreatingProduct(true);
    setCreateError('');
    const mapped = {
      n: newProduct.name.trim(),
      brand: newProduct.brand.trim() || undefined,
      code: notFoundBarcode,
      kcal,
      p: Math.max(0, parseFloat(newProduct.p) || 0),
      c: Math.max(0, parseFloat(newProduct.c) || 0),
      f: Math.max(0, parseFloat(newProduct.f) || 0),
    };
    const { error } = await supabase.from('products').insert({
      barcode: notFoundBarcode,
      name: mapped.n,
      brand: mapped.brand || null,
      kcal: mapped.kcal, protein: mapped.p, carbs: mapped.c, fat: mapped.f,
      source: 'user',
      contributed_by: userId,
    });
    setCreatingProduct(false);
    if (closedRef.current) return;
    if (error) {
      setCreateError(error.code === '23505' ? 'Questo prodotto è stato appena aggiunto da un altro utente: riprova la scansione.' : 'Errore durante il salvataggio, riprova.');
      return;
    }
    onResult({ ...mapped, online: true, catalogSource: 'user' });
    onClose();
  };

  // Fallback per fotocamere/browser dove la scansione live non parte (es. Safari/iOS):
  // scatta una foto e la decodifica con lo stesso motore JS della scansione live.
  const handleFileInput = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus('loading');
    const url = URL.createObjectURL(file);
    try {
      const reader = await createBarcodeReader();
      const result = await reader.decodeFromImageUrl(url);
      await lookupBarcode(result.getText());
    } catch (err) {
      setStatus('notfound');
      setShowManual(true);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const scannerInputStyle = { width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '8px', padding: '10px 12px', color: 'white', fontSize: '14px', outline: 'none', boxSizing: 'border-box' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 20000, display: 'flex', flexDirection: 'column', fontFamily: 'Manrope, sans-serif' }}>
      <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(0,0,0,0.8)', borderBottom: '1px solid #27272a', flexShrink: 0 }}>
        <button onClick={handleClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '20px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ flex: 1 }}>
          <div style={{ color: 'white', fontWeight: 'bold', fontSize: '15px' }}>📷 Scansiona barcode</div>
          <div style={{ color: '#a1a1aa', fontSize: '11px' }}>{continuousMode ? 'Scansione continua: scansiona più prodotti di fila' : 'Inquadra il codice del prodotto'}</div>
        </div>
        {onContinuousAdd && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#a1a1aa', fontSize: '11px', cursor: 'pointer', flexShrink: 0 }}>
            <input type="checkbox" checked={continuousMode} onChange={e => setContinuousMode(e.target.checked)} style={{ accentColor: '#ef4444' }} />
            Continua
          </label>
        )}
      </div>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden', background: '#000' }}>
        <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        {toast && (
          <div style={{ position: 'absolute', top: '16px', left: '16px', right: '16px', background: toast.ok ? 'rgba(22,163,74,0.92)' : 'rgba(239,68,68,0.92)', color: 'white', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', fontWeight: 600, textAlign: 'center', zIndex: 5 }}>
            {toast.ok ? `✓ Aggiunto: ${toast.text}` : toast.text}
          </div>
        )}
        {continuousMode && status === 'scanning' && (
          <button onClick={handleClose} style={{ position: 'absolute', bottom: '20px', left: '50%', transform: 'translateX(-50%)', padding: '12px 28px', background: '#ef4444', border: 'none', borderRadius: '999px', color: 'white', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer', zIndex: 5 }}>
            Fine scansione
          </button>
        )}
        {status === 'scanning' && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <div style={{ width: '260px', height: '160px', border: '3px solid #ef4444', borderRadius: '12px', boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)' }} />
            <div style={{ color: 'white', fontSize: '13px', marginTop: '20px', textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}>Avvicina il telefono al barcode</div>
            <label style={{ marginTop: '16px', padding: '10px 20px', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: '8px', color: 'white', fontSize: '13px', cursor: 'pointer', pointerEvents: 'auto' }}>
              📸 Scatta foto del barcode
              <input type="file" accept="image/*" capture="environment" onChange={handleFileInput} style={{ display: 'none' }} />
            </label>
          </div>
        )}
        {status === 'loading' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
            <div style={{ fontSize: '32px' }}>🔍</div>
            <div style={{ color: 'white', fontSize: '16px', fontWeight: 'bold' }}>Cercando il prodotto...</div>
            <div style={{ color: '#a1a1aa', fontSize: '12px' }}>Connessione a Open Food Facts</div>
          </div>
        )}
        {status === 'start' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.9)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
            <div style={{ fontSize: '32px' }}>⏳</div>
            <div style={{ color: 'white', fontSize: '14px' }}>Avvio fotocamera...</div>
          </div>
        )}
        {status === 'error' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', gap: '16px' }}>
            <div style={{ fontSize: '40px' }}>📸</div>
            <div style={{ color: '#fca5a5', fontSize: '14px', textAlign: 'center', lineHeight: 1.5 }}>Fotocamera non disponibile.<br/>Scatta una foto o inserisci il codice.</div>
            <label style={{ padding: '12px 24px', background: '#ef4444', border: 'none', borderRadius: '10px', color: 'white', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer' }}>
              📸 Scatta foto barcode
              <input type="file" accept="image/*" capture="environment" onChange={handleFileInput} style={{ display: 'none' }} />
            </label>
          </div>
        )}
        {status === 'notfound' && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', gap: '16px' }}>
            <div style={{ fontSize: '40px' }}>😕</div>
            <div style={{ color: '#fca5a5', fontSize: '14px', textAlign: 'center', lineHeight: 1.5 }}>Prodotto non trovato.<br/>Inserisci il codice manualmente{notFoundBarcode ? ' oppure aggiungilo tu' : ''}.</div>
            {notFoundBarcode && !showCreateForm && (
              <button onClick={() => { setNewProduct({ name: '', brand: '', kcal: '', p: '', c: '', f: '' }); setShowCreateForm(true); }} style={{ padding: '10px 20px', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '10px', color: 'white', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                + Aggiungi questo prodotto ({notFoundBarcode})
              </button>
            )}
          </div>
        )}
      </div>
      {showCreateForm ? (
        <div style={{ padding: '16px', background: '#0f0f12', borderTop: '1px solid #27272a', flexShrink: 0, maxHeight: '55vh', overflowY: 'auto' }}>
          <div style={{ fontSize: '11px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '8px', fontWeight: 'bold' }}>NUOVO PRODOTTO · {notFoundBarcode}</div>
          <input value={newProduct.name} onChange={e => setNewProduct(p => ({ ...p, name: e.target.value }))} placeholder="Nome prodotto" style={scannerInputStyle} />
          <input value={newProduct.brand} onChange={e => setNewProduct(p => ({ ...p, brand: e.target.value }))} placeholder="Marca (opzionale)" style={{ ...scannerInputStyle, marginTop: '8px' }} />
          <div style={{ fontSize: '10px', color: '#71717a', margin: '10px 0 4px' }}>Valori per 100g</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <input type="number" value={newProduct.kcal} onChange={e => setNewProduct(p => ({ ...p, kcal: e.target.value }))} placeholder="Kcal" style={scannerInputStyle} />
            <input type="number" value={newProduct.p} onChange={e => setNewProduct(p => ({ ...p, p: e.target.value }))} placeholder="Proteine (g)" style={scannerInputStyle} />
            <input type="number" value={newProduct.c} onChange={e => setNewProduct(p => ({ ...p, c: e.target.value }))} placeholder="Carboidrati (g)" style={scannerInputStyle} />
            <input type="number" value={newProduct.f} onChange={e => setNewProduct(p => ({ ...p, f: e.target.value }))} placeholder="Grassi (g)" style={scannerInputStyle} />
          </div>
          {createError && <div style={{ color: '#fca5a5', fontSize: '12px', marginTop: '8px' }}>{createError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
            <button onClick={() => { setShowCreateForm(false); setCreateError(''); setNewProduct({ name: '', brand: '', kcal: '', p: '', c: '', f: '' }); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
            <button onClick={createProduct} disabled={!newProduct.name.trim() || !(parseFloat(newProduct.kcal) > 0) || creatingProduct}
              style={{ flex: 2, padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer', opacity: (!newProduct.name.trim() || !(parseFloat(newProduct.kcal) > 0) || creatingProduct) ? 0.4 : 1 }}>
              {creatingProduct ? 'Salvataggio...' : 'Salva e aggiungi'}
            </button>
          </div>
        </div>
      ) : showManual && (
        <div style={{ padding: '16px', background: '#0f0f12', borderTop: '1px solid #27272a', flexShrink: 0 }}>
          <div style={{ fontSize: '11px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '8px', fontWeight: 'bold' }}>INSERISCI CODICE A MANO</div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input type="tel" value={manualCode} onChange={e => setManualCode(e.target.value)} placeholder="es. 8076809513388"
              style={{ flex: 1, background: '#27272a', border: '1px solid #3f3f46', borderRadius: '8px', padding: '10px 12px', color: 'white', fontSize: '14px', outline: 'none' }} />
            <button onClick={handleManualLookup} disabled={manualCode.trim().replace(/\D/g, '').length < 8 || status === 'loading'}
              style={{ padding: '10px 16px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer', opacity: manualCode.trim().replace(/\D/g, '').length < 8 ? 0.5 : 1, flexShrink: 0 }}>
              Cerca
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Riepilogo degli ultimi 7 giorni di diario alimentare, con i consigli generati dal motore del
// Coach AI (coachAdvisor.js): stessi numeri usati per calcolare il rapporto, mai un giudizio
// generico. "Giorni loggati" conta le date distinte con almeno un pasto registrato, non i giorni
// di calendario passati: un cliente che ha iniziato da 3 giorni vedrà correttamente "3 su 7".
function WeeklyReportModal({ report, loading, targets, onClose }) {
  const severityStyle = {
    action: { color: '#f87171', icon: '⚠' },
    warning: { color: '#fbbf24', icon: '⚠' },
    positive: { color: '#4ade80', icon: '✓' },
    info: { color: '#a1a1aa', icon: 'ℹ' },
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 10001, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '480px', maxHeight: '85vh', overflowY: 'auto', background: '#18181b', borderRadius: '20px 20px 0 0', padding: '20px', fontFamily: 'Manrope, sans-serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
          <div style={{ fontSize: '16px', fontWeight: 'bold' }}>📊 Report settimanale</div>
          <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '32px', height: '32px', borderRadius: '8px', fontSize: '16px', cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '16px' }}>Ultimi 7 giorni</div>

        {loading && <div style={{ color: '#a1a1aa', fontSize: '13px', padding: '20px 0', textAlign: 'center' }}>Calcolo in corso...</div>}

        {!loading && report && (
          <>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <div style={{ flex: 1, background: '#27272a', borderRadius: '12px', padding: '12px', textAlign: 'center' }}>
                <div style={{ fontSize: '22px', fontWeight: 'bold' }}>{report.daysLogged}/7</div>
                <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#a1a1aa', marginTop: '2px' }}>Giorni loggati</div>
              </div>
              <div style={{ flex: 1, background: '#27272a', borderRadius: '12px', padding: '12px', textAlign: 'center' }}>
                <div style={{ fontSize: '22px', fontWeight: 'bold' }}>{report.avgKcal ?? '—'}</div>
                <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#a1a1aa', marginTop: '2px' }}>Kcal medie{targets?.kcal ? ` / ${targets.kcal}` : ''}</div>
              </div>
            </div>
            {report.avgProtein != null && (
              <div style={{ display: 'flex', gap: '8px', marginBottom: '18px' }}>
                {macroMini('Proteine', report.avgProtein, targets?.protein)}
                {macroMini('Carboidrati', report.avgCarbs, targets?.carbs)}
                {macroMini('Grassi', report.avgFat, targets?.fats)}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {report.messages.map(m => {
                const s = severityStyle[m.severity] || severityStyle.info;
                return (
                  <div key={m.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', background: '#27272a', borderRadius: '10px', padding: '12px', borderLeft: `3px solid ${s.color}` }}>
                    <span style={{ color: s.color, fontSize: '13px', flexShrink: 0 }}>{s.icon}</span>
                    <span style={{ fontSize: '13px', color: '#d4d4d8', lineHeight: 1.4 }}>{m.message}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
function macroMini(label, value, target) {
  return (
    <div style={{ flex: 1, background: '#27272a', borderRadius: '10px', padding: '8px', textAlign: 'center' }}>
      <div style={{ fontSize: '14px', fontWeight: 'bold' }}>{value ?? '—'}g{target ? <span style={{ fontSize: '10px', color: '#71717a' }}>/{target}g</span> : ''}</div>
      <div style={{ fontSize: '8px', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#a1a1aa', marginTop: '2px' }}>{label}</div>
    </div>
  );
}
// Pannello nutrizionale in stile etichetta UE: valori sempre per 100g, più una colonna "porzione"
// quando i grammi sono stati inseriti. I nutrienti extra (vitamine/minerali) sono nascosti dietro
// un accordion e compaiono solo per gli alimenti che li forniscono davvero (quasi solo Open Food Facts).
function NutritionTable({ food, portion }) {
  const [expanded, setExpanded] = useState(false);
  const Row = ({ label, v100, vPortion, unit = 'g', bold, indent }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid #27272a', fontSize: bold ? '13px' : '12px', fontWeight: bold ? 700 : 400, color: bold ? 'white' : '#d4d4d8' }}>
      <span style={{ paddingLeft: indent ? '12px' : 0 }}>{label}</span>
      <span style={{ display: 'flex', gap: '14px' }}>
        <span style={{ minWidth: '50px', textAlign: 'right' }}>{v100 == null ? '—' : `${v100}${unit}`}</span>
        {portion && <span style={{ minWidth: '50px', textAlign: 'right', color: '#ef4444' }}>{vPortion == null ? '—' : `${vPortion}${unit}`}</span>}
      </span>
    </div>
  );
  const kj100 = food.kj != null ? Math.round(food.kj) : Math.round(food.kcal * 4.184);
  const kjPortion = portion ? (portion.kj != null ? Math.round(portion.kj) : Math.round(portion.kcal * 4.184)) : null;
  const extras = EXTRA_NUTRIENT_FIELDS.filter(([key]) => food[key] != null);
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#52525b', paddingBottom: '4px' }}>
        <span> </span>
        <span style={{ display: 'flex', gap: '14px' }}>
          <span style={{ minWidth: '50px', textAlign: 'right' }}>100g</span>
          {portion && <span style={{ minWidth: '50px', textAlign: 'right' }}>porzione</span>}
        </span>
      </div>
      <Row label="Energia" v100={Math.round(food.kcal)} vPortion={portion ? portion.kcal : null} unit=" kcal" bold />
      <Row label="Energia" v100={kj100} vPortion={kjPortion} unit=" kJ" />
      <Row label="Proteine" v100={food.p} vPortion={portion?.p} />
      <Row label="Carboidrati" v100={food.c} vPortion={portion?.c} />
      <Row label="di cui zuccheri" v100={food.sugars} vPortion={portion?.sugars} indent />
      <Row label="Grassi" v100={food.f} vPortion={portion?.f} />
      <Row label="di cui saturi" v100={food.sat} vPortion={portion?.sat} indent />
      <Row label="Fibre" v100={food.fiber} vPortion={portion?.fiber} />
      <Row label="Sale" v100={food.salt} vPortion={portion?.salt} />
      {extras.length > 0 && (
        <>
          <button onClick={() => setExpanded(e => !e)} style={{ marginTop: '8px', background: 'none', border: 'none', color: '#ef4444', fontSize: '11px', fontWeight: 600, cursor: 'pointer', padding: '4px 0' }}>
            {expanded ? '▲ Nascondi altri valori nutrizionali' : `▼ Altri valori nutrizionali (${extras.length})`}
          </button>
          {expanded && extras.map(([key, label, unit]) => (
            <Row key={key} label={label} v100={food[key]} vPortion={portion?.[key]} unit={` ${unit}`} />
          ))}
        </>
      )}
    </div>
  );
}

// Riga alimento riusata in ricerca, preferiti, "usati di recente" e "più usati": nome/marca,
// badge qualità dati, stella preferiti, kcal/100g (o numero di utilizzi per "più usati").
function FoodRow({ food, onSelect, onToggleFavorite, isFavorite, useCount }) {
  const complete = hasCompleteData(food);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
      <button onClick={() => onSelect(food)} style={{ flex: 1, textAlign: 'left', background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', color: 'white', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <span style={{ fontSize: '14px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {food.fromCoach ? '⭐ ' : food.catalogSource === 'user' ? '👤 ' : food.online ? '🌐 ' : ''}{food.n}
          {food.brand && <span style={{ color: '#71717a', fontWeight: 400 }}> — {food.brand}</span>}
          <span style={{ marginLeft: '6px', fontSize: '9px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', color: complete ? '#4ade80' : '#fbbf24', background: complete ? 'rgba(74,222,128,0.12)' : 'rgba(251,191,36,0.12)', whiteSpace: 'nowrap' }}>
            {complete ? 'Dati completi' : 'Dati parziali'}
          </span>
        </span>
        <span style={{ fontSize: '11px', color: '#71717a', flexShrink: 0 }}>{useCount ? `×${useCount}` : `${Math.round(food.kcal)} kcal/100g`}</span>
      </button>
      {onToggleFavorite && (
        <button onClick={() => onToggleFavorite(food)} title={isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
          style={{ flexShrink: 0, background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', width: '40px', height: '40px', fontSize: '16px', cursor: 'pointer', color: isFavorite ? '#fbbf24' : '#52525b' }}>
          {isFavorite ? '★' : '☆'}
        </button>
      )}
    </div>
  );
}

export default function DietTracker({ userId, coachId, onClose, fase }) {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  // Specchia sempre l'ultimo valore di query: serve a loadMoreOnline (innescata manualmente, non
  // da un effect) per accorgersi se l'utente ha digitato una ricerca diversa mentre la richiesta
  // di pagina successiva era ancora in corso, ed evitare di mescolare risultati non pertinenti.
  const queryRef = useRef('');
  useEffect(() => { queryRef.current = query; }, [query]);
  const [selected, setSelected] = useState(null);
  const [grams, setGrams] = useState('');
  const [unitQty, setUnitQty] = useState('1');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [custom, setCustom] = useState({ name: '', kcal: '', p: '', c: '', f: '' });
  const [showScanner, setShowScanner] = useState(false);
  const [onlineResults, setOnlineResults] = useState([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [catalogResults, setCatalogResults] = useState([]);
  const [targets, setTargets] = useState(null);
  const [coachFoods, setCoachFoods] = useState([]);
  const [shopSettings, setShopSettings] = useState(null);
  const [activeCategory, setActiveCategory] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [history, setHistory] = useState([]);
  const [previousMealDate, setPreviousMealDate] = useState(null);
  const [recentSearches, setRecentSearches] = useState(() => loadRecentSearches(userId));
  const [sortMode, setSortMode] = useState('relevance');
  const [scanQueue, setScanQueue] = useState([]);
  const [offlinePage, setOfflinePage] = useState(1);
  const [hasMoreOnline, setHasMoreOnline] = useState(false);
  const [loadingMoreOnline, setLoadingMoreOnline] = useState(false);

  // Stato, non un semplice calcolo: senza questo, un cliente che lascia il contacalorie aperto
  // a cavallo della mezzanotte continuerebbe a loggare sul giorno di ieri finché non ricarica la
  // pagina, perché nessun re-render avviene da solo al passare delle ore. I dati dei giorni
  // passati non vengono mai cancellati (restano in food_log): solo la vista "oggi" avanza.
  const [date, setDate] = useState(todayStr());
  useEffect(() => {
    const id = setInterval(() => setDate(d => (d === todayStr() ? d : todayStr())), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    supabase.from('nutrition_targets').select('*').eq('athlete_id', userId).maybeSingle()
      .then(({ data }) => setTargets(data || null));
  }, [userId]);

  const [showWeeklyReport, setShowWeeklyReport] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState(null);
  const [loadingWeeklyReport, setLoadingWeeklyReport] = useState(false);

  // Report settimanale: riusa lo stesso motore del Coach AI (computeLoggedIntakeAverages e la
  // nuova assessWeeklyDietReport in coachAdvisor.js) per dire al cliente, con i numeri reali
  // degli ultimi 7 giorni, cosa ha fatto bene o cosa correggere rispetto al target del coach.
  const loadWeeklyReport = async () => {
    setLoadingWeeklyReport(true);
    // Data locale (come todayStr()) e non UTC, altrimenti per utenti avanti rispetto a UTC la
    // finestra "ultimi 7 giorni" può disallinearsi di un giorno rispetto ai log_date salvati.
    const since = todayStr(new Date(Date.now() - 7 * 86400000));
    const { data: rows, error } = await supabase.from('food_log').select('kcal,protein,carbs,fat,log_date').eq('user_id', userId).gte('log_date', since);
    if (error) { console.error('Errore caricamento report settimanale:', error); setLoadingWeeklyReport(false); return; }
    const intake = computeLoggedIntakeAverages(rows || [], 7);
    const messages = assessWeeklyDietReport({
      avgKcal: intake.avgKcal, avgProtein: intake.avgProtein, avgCarbs: intake.avgCarbs, daysLogged: intake.daysLogged,
      targetKcal: targets?.kcal ?? null, targetProtein: targets?.protein ?? null, targetCarbs: targets?.carbs ?? null,
      candidateFoods: mealSuggestionFoods,
    });
    setWeeklyReport({ ...intake, messages });
    setLoadingWeeklyReport(false);
  };

  const loadFavorites = () => {
    supabase.from('food_favorites').select('*').eq('user_id', userId).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) { console.error('Errore caricamento preferiti:', error); return; }
        setFavorites((data || []).map(r => ({ ...r.food_snapshot, favKey: r.food_key })));
      });
  };
  useEffect(loadFavorites, [userId]);

  // Cronologia completa (non solo di oggi) usata per derivare "usati di recente" e "più usati".
  const loadHistory = () => {
    supabase.from('food_log').select('food_name,kcal,protein,carbs,fat,sugars,saturated_fat,fiber,salt,grams,created_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(200)
      .then(({ data, error }) => { if (!error) setHistory(data || []); });
  };
  useEffect(loadHistory, [userId]);

  useEffect(() => {
    supabase.from('food_log').select('log_date').eq('user_id', userId).lt('log_date', date).order('log_date', { ascending: false }).limit(1)
      .then(({ data }) => setPreviousMealDate(data?.[0]?.log_date || null));
  }, [userId, date]);

  useEffect(() => {
    if (!coachId) { setCoachFoods([]); return; }
    supabase.from('foods').select('*').eq('coach_id', coachId).then(({ data, error }) => {
      if (error) { console.error('Errore caricamento alimenti del coach:', error); return; }
      setCoachFoods((data || []).map(row => {
        // I valori del coach sono "per porzione" (kcal/serving_size, es. 110kcal/30g scoop),
        // ma il calcolo della porzione più sotto (preview) assume sempre valori per 100g,
        // come FOODS locale e i risultati Open Food Facts: normalizziamo qui una volta sola.
        const factor = 100 / (Number(row.serving_size) || 100);
        const scale1 = (v) => v == null ? undefined : Math.round(Number(v) * factor * 10) / 10;
        return {
          id: row.id,
          n: row.name,
          brand: row.brand || undefined,
          cat: row.category || undefined,
          kcal: Math.round((Number(row.kcal) || 0) * factor),
          p: scale1(row.protein) ?? 0,
          c: scale1(row.carbs) ?? 0,
          f: scale1(row.fats) ?? 0,
          sugars: scale1(row.sugars),
          sat: scale1(row.saturated_fat),
          fiber: scale1(row.fiber),
          salt: row.salt != null ? Math.round(Number(row.salt) * factor * 100) / 100 : undefined,
          fromCoach: true,
        };
      }));
    });
  }, [coachId]);

  // Impostazioni "Vai allo Shop": link e codice sconto del coach, usati per gli alimenti con un
  // brand affiliato (es. One More Nutrition) selezionati dal cliente. Un solo fetch per coach,
  // non per alimento: lo stesso link/codice vale per tutti i prodotti dello stesso brand.
  useEffect(() => {
    if (!coachId) { setShopSettings(null); return; }
    supabase.from('product_link_settings').select('link_template, discount_code').eq('coach_id', coachId).maybeSingle()
      .then(({ data, error }) => {
        if (error) { console.error('Errore caricamento impostazioni shop:', error); return; }
        setShopSettings(data || null);
      });
  }, [coachId]);

  useEffect(() => {
  loadEntries();

  const channel = supabase
    .channel(`realtime-diettracker-${userId}-${date}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'food_log',
      filter: `user_id=eq.${userId}`,
    }, () => loadEntries())
    .subscribe();

  return () => { supabase.removeChannel(channel); };
}, [date, userId]);

  const loadEntries = async () => {
    setLoading(true);
    const { data } = await supabase.from('food_log').select('*').eq('user_id', userId).eq('log_date', date).order('created_at', { ascending: true });
    setEntries(data || []);
    setLoading(false);
  };

  const totals = useMemo(() => entries.reduce((a, e) => ({
    kcal: a.kcal + Number(e.kcal || 0), p: a.p + Number(e.protein || 0), c: a.c + Number(e.carbs || 0), f: a.f + Number(e.fat || 0),
    sugars: a.sugars + Number(e.sugars || 0), sat: a.sat + Number(e.saturated_fat || 0), fiber: a.fiber + Number(e.fiber || 0), salt: a.salt + Number(e.salt || 0),
  }), { kcal: 0, p: 0, c: 0, f: 0, sugars: 0, sat: 0, fiber: 0, salt: 0 }), [entries]);

  // Alimenti candidati per i suggerimenti del Coach AI: preferiti e libreria del coach hanno la
  // precedenza (sono già noti/usati dal cliente), poi il database generico. Solo dati già
  // presenti in app, nessuna chiamata esterna aggiuntiva.
  const mealSuggestionFoods = useMemo(() => [
    ...favorites.map(f => ({ ...f, source: 'favorite' })),
    ...coachFoods.map(f => ({ ...f, source: 'coach' })),
    ...FOODS.map(f => ({ ...f, source: 'generic' })),
  ], [favorites, coachFoods]);

  // "date" in questo componente è sempre oggi (nessuna navigazione tra giorni qui, a differenza
  // della vista del coach): i suggerimenti in tempo reale hanno senso solo per la giornata in corso.
  const mealSuggestions = useMemo(
    () => generateMealSuggestions({ targets, consumed: totals, candidateFoods: mealSuggestionFoods, fase }),
    [targets, totals, mealSuggestionFoods, fase]
  );

  const favoriteKeys = useMemo(() => new Set(favorites.map(f => f.favKey)), [favorites]);

  // Deriva "usati di recente" e "più usati" dalla cronologia food_log (tutte le date, non solo
  // oggi): riconverte a valori per 100g usando i grammi salvati, saltando le voci "a mano" senza
  // grammi (grams=0) perché per quelle non esiste una base per-100g su cui riscalare.
  const recentFoods = useMemo(() => {
    const seen = new Set();
    const result = [];
    for (const e of history) {
      if (!e.grams || e.grams <= 0) continue;
      const name = stripGramsSuffix(e.food_name);
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const factor = 100 / e.grams;
      result.push({
        n: name, kcal: Math.round(e.kcal * factor), p: Math.round(e.protein * factor * 10) / 10, c: Math.round(e.carbs * factor * 10) / 10, f: Math.round(e.fat * factor * 10) / 10,
        sugars: e.sugars != null ? Math.round(e.sugars * factor * 10) / 10 : undefined,
        sat: e.saturated_fat != null ? Math.round(e.saturated_fat * factor * 10) / 10 : undefined,
        fiber: e.fiber != null ? Math.round(e.fiber * factor * 10) / 10 : undefined,
        salt: e.salt != null ? Math.round(e.salt * factor * 100) / 100 : undefined,
      });
      if (result.length >= 8) break;
    }
    return result;
  }, [history]);

  const mostUsedFoods = useMemo(() => {
    const counts = new Map();
    for (const e of history) {
      if (!e.grams || e.grams <= 0) continue;
      const name = stripGramsSuffix(e.food_name);
      const key = name.toLowerCase();
      if (!counts.has(key)) counts.set(key, { count: 0, sample: e, name });
      counts.get(key).count++;
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 8).map(({ sample, name, count }) => {
      const factor = 100 / sample.grams;
      return {
        n: name, kcal: Math.round(sample.kcal * factor), p: Math.round(sample.protein * factor * 10) / 10, c: Math.round(sample.carbs * factor * 10) / 10, f: Math.round(sample.fat * factor * 10) / 10,
        sugars: sample.sugars != null ? Math.round(sample.sugars * factor * 10) / 10 : undefined,
        sat: sample.saturated_fat != null ? Math.round(sample.saturated_fat * factor * 10) / 10 : undefined,
        fiber: sample.fiber != null ? Math.round(sample.fiber * factor * 10) / 10 : undefined,
        salt: sample.salt != null ? Math.round(sample.salt * factor * 100) / 100 : undefined,
        useCount: count,
      };
    });
  }, [history]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byCategory = (food) => !activeCategory || food.cat === activeCategory;
    if (!q) {
      if (!activeCategory) return [];
      const coachByCategory = coachFoods.filter(byCategory);
      const seen = new Set(coachByCategory.map(f => f.n.toLowerCase()));
      const genericByCategory = FOODS.filter(food => byCategory(food) && !seen.has(food.n.toLowerCase()));
      return [...coachByCategory, ...genericByCategory].slice(0, 30);
    }
    const coachMatches = coachFoods.filter(food => byCategory(food) && food.n.toLowerCase().includes(q));
    let genericMatches = FOODS.filter(food => byCategory(food) && food.n.toLowerCase().includes(q));
    if (genericMatches.length === 0 && coachMatches.length === 0) {
      // Ricerca tollerante a errori di battitura: entra in gioco solo se la sottostringa non trova nulla.
      genericMatches = FOODS.filter(food => byCategory(food) && fuzzyMatch(q, food.n));
    }
    return [...coachMatches, ...genericMatches].slice(0, 6);
  }, [query, coachFoods, activeCategory]);

  const OFF_PAGE_SIZE = 8;

  useEffect(() => {
    const q = query.trim();
    setOfflinePage(1);
    setHasMoreOnline(false);
    if (q.length < 3) { setOnlineResults([]); setCatalogResults([]); setSearchingOnline(false); return; }
    let cancelled = false;
    setSearchingOnline(true);
    const isBarcode = /^\d{8,14}$/.test(q);
    const timer = setTimeout(async () => {
      try {
        if (isBarcode) {
          // Stessa risoluzione usata dallo scanner (catalogo condiviso, poi Open Food Facts via
          // la edge function "product-lookup"): un solo punto che sa come cercare un barcode.
          setCatalogResults([]);
          const mapped = await fetchProductByBarcode(q);
          if (!cancelled) setOnlineResults(mapped ? [mapped] : []);
        } else {
          const [{ data: catalogRows }, offResult] = await Promise.all([
            supabase.from('products').select('*').ilike('name', `%${q}%`).limit(6),
            fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=${OFF_PAGE_SIZE}&page=1&lc=it&fields=${OFF_FIELDS}`).then(r => r.json()),
          ]);
          if (cancelled) return;
          setCatalogResults((catalogRows || []).map(mapCatalogRow).filter(Boolean));
          const products = (offResult.products || []).map(mapOFFProduct).filter(Boolean);
          setOnlineResults(products);
          setHasMoreOnline((offResult.count || 0) > OFF_PAGE_SIZE);
          products.forEach(p => cacheOffProduct(p));
        }
      } catch {
        if (!cancelled) { setOnlineResults([]); setCatalogResults([]); }
      } finally {
        if (!cancelled) setSearchingOnline(false);
      }
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  // Caricamento progressivo: la prima ricerca resta leggera/veloce (una sola pagina), altre
  // pagine di risultati Open Food Facts si caricano solo su richiesta esplicita dell'utente.
  const loadMoreOnline = async () => {
    const q = query.trim();
    if (!q || /^\d{8,14}$/.test(q)) return;
    setLoadingMoreOnline(true);
    try {
      const nextPage = offlinePage + 1;
      const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=${OFF_PAGE_SIZE}&page=${nextPage}&lc=it&fields=${OFF_FIELDS}`);
      const data = await res.json();
      if (queryRef.current !== q) return; // l'utente ha digitato una ricerca diversa nel frattempo
      const newProducts = (data.products || []).map(mapOFFProduct).filter(Boolean);
      setOnlineResults(prev => {
        const seen = new Set(prev.map(f => f.n.toLowerCase() + '|' + (f.brand || '')));
        const uniq = newProducts.filter(f => !seen.has(f.n.toLowerCase() + '|' + (f.brand || '')));
        return [...prev, ...uniq];
      });
      setOfflinePage(nextPage);
      setHasMoreOnline((data.count || 0) > nextPage * OFF_PAGE_SIZE);
      newProducts.forEach(p => cacheOffProduct(p));
    } catch {
      setHasMoreOnline(false);
    } finally {
      setLoadingMoreOnline(false);
    }
  };

  const combinedResults = useMemo(() => {
    const seen = new Set(filtered.map(f => f.n.toLowerCase()));
    const catalogDedup = catalogResults.filter(f => !seen.has(f.n.toLowerCase()));
    catalogDedup.forEach(f => seen.add(f.n.toLowerCase()));
    const onlineDedup = onlineResults.filter(f => !seen.has(f.n.toLowerCase()));
    return [...filtered, ...catalogDedup, ...onlineDedup];
  }, [filtered, catalogResults, onlineResults]);

  // Ordinamento finale: rilevanza (default, solo con testo digitato), calorie o nome.
  const sortedResults = useMemo(() => {
    const arr = [...combinedResults];
    if (sortMode === 'calories') arr.sort((a, b) => a.kcal - b.kcal);
    else if (sortMode === 'name') arr.sort((a, b) => a.n.localeCompare(b.n, 'it'));
    else {
      const q = query.trim().toLowerCase();
      if (q) arr.sort((a, b) => relevanceScore(q, a.n) - relevanceScore(q, b.n));
    }
    return arr;
  }, [combinedResults, sortMode, query]);

  const preview = useMemo(() => {
    if (!selected || !grams) return null;
    const g = parseFloat(grams);
    if (!g || g <= 0) return null;
    return scaleNutrientsByGrams(selected, g);
  }, [selected, grams]);

  const selectFood = (food) => {
    setSelected(food);
    if (food.unit && food.unitGrams) {
      setUnitQty('1');
      setGrams(String(food.unitGrams));
    } else {
      setUnitQty('1');
      setGrams('');
    }
    const q = query.trim();
    if (q.length >= 3) setRecentSearches(saveRecentSearch(userId, q));
  };

  const changeUnitQty = (val) => {
    setUnitQty(val);
    const n = parseFloat(val);
    setGrams(n > 0 ? String(Math.round(n * selected.unitGrams * 100) / 100) : '');
  };


  // Senza food.unitGrams, "100" resta l'unica base sensata (i valori sono per 100g per
  // definizione OFF): con food.unitGrams disponibile (pezzo di un multipack o porzione
  // dichiarata), è quello — non 100g — il quantitativo realmente scansionato dall'utente.
  // Senza food.unitGrams (pezzo di un multipack o porzione dichiarata da OFF), non c'è alcuna
  // base sicura su cui indovinare la quantità scansionata: lasciare il campo vuoto (come già fa
  // selectFood nello stesso caso) impedisce di salvare finché l'utente non la indica lui stesso,
  // invece di precompilare "100" e lasciare che un tap distratto su "Aggiungi" salvi un valore
  // mai confermato dall'utente.
  const handleScanResult = (food) => {
    setSelected(food);
    setUnitQty('1');
    setGrams(food.unit && food.unitGrams ? String(food.unitGrams) : '');
    setQuery(food.n);
    setShowCustom(false);
    setShowScanner(false);
  };

  const handleContinuousAdd = (food) => {
    const defaultGrams = food.unit && food.unitGrams ? String(food.unitGrams) : '';
    setScanQueue(q => [...q, { key: foodKey(food) + '-' + Date.now() + '-' + Math.random().toString(36).slice(2), food, grams: defaultGrams }]);
  };
  const updateScanQueueGrams = (key, val) => setScanQueue(q => q.map(item => item.key === key ? { ...item, grams: val } : item));
  const removeScanQueueItem = (key) => setScanQueue(q => q.filter(item => item.key !== key));

  const addAllScanQueue = async () => {
    if (saving) return;
    // Una quantità vuota o non valida non va mai sostituita con un "100" indovinato: gli elementi
    // così restano in coda (mai salvati con un dato inventato) e l'utente viene avvisato di
    // quali, per poterli correggere a mano prima di riprovare. Tracciati per key (non per nome)
    // perché lo stesso prodotto può comparire più volte in coda con quantità diverse.
    const skippedKeys = [];
    const skippedNames = [];
    const rows = [];
    scanQueue.forEach(({ key, food, grams: g }) => {
      const gv = parseFloat(g);
      // Stessa soglia di plausibilità del salvataggio singolo (IMPLAUSIBLE_GRAMS_THRESHOLD): qui
      // niente conferma per-riga (fastidiosa su più elementi), l'elemento resta semplicemente in
      // coda da correggere, come già avviene per una quantità vuota o non valida.
      if (!gv || gv <= 0 || gv > IMPLAUSIBLE_GRAMS_THRESHOLD || gv < IMPLAUSIBLE_MIN_GRAMS_THRESHOLD) { skippedKeys.push(key); skippedNames.push(food.n); return; }
      const scaled = scaleNutrientsByGrams(food, gv);
      rows.push({
        user_id: userId, log_date: date, food_name: food.n + ` (${gv}g)`, grams: gv,
        kcal: scaled.kcal, protein: scaled.p, carbs: scaled.c, fat: scaled.f,
        sugars: scaled.sugars ?? null, saturated_fat: scaled.sat ?? null, fiber: scaled.fiber ?? null, salt: scaled.salt ?? null,
        brand: food.brand || null,
      });
    });
    if (!rows.length) {
      if (skippedNames.length) alert(`Indica la quantità per: ${skippedNames.join(', ')} prima di aggiungerli.`);
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.from('food_log').insert(rows);
      if (error) { console.error('Errore aggiunta prodotti scansionati:', error); alert('Errore durante il salvataggio, riprova.'); return; }
      // Solo gli elementi effettivamente salvati vengono tolti dalla coda: quelli senza una
      // quantità valida restano lì, pronti per essere corretti invece di andare persi.
      setScanQueue(q => q.filter(item => skippedKeys.includes(item.key)));
      if (skippedNames.length) alert(`Aggiunti gli altri alimenti. Indica ancora la quantità per: ${skippedNames.join(', ')}.`);
      loadEntries(); loadHistory();
    } catch (e) {
      console.error('Errore aggiunta prodotti scansionati:', e);
      alert('Errore durante il salvataggio, riprova.');
    } finally {
      setSaving(false);
    }
  };

  const toggleFavorite = async (food) => {
    const key = foodKey(food);
    if (favoriteKeys.has(key)) {
      await supabase.from('food_favorites').delete().eq('user_id', userId).eq('food_key', key);
      setFavorites(favs => favs.filter(f => f.favKey !== key));
    } else {
      const snapshot = { n: food.n, cat: food.cat, brand: food.brand, code: food.code, kcal: food.kcal, p: food.p, c: food.c, sugars: food.sugars, f: food.f, sat: food.sat, fiber: food.fiber, salt: food.salt, online: food.online, quantity: food.quantity, servingSize: food.servingSize, unit: food.unit, unitGrams: food.unitGrams };
      const { error } = await supabase.from('food_favorites').insert({ user_id: userId, food_key: key, food_snapshot: snapshot });
      if (!error) setFavorites(favs => [{ ...snapshot, favKey: key }, ...favs]);
    }
  };

  const copyPreviousMeal = async () => {
    if (!previousMealDate || saving) return;
    // Se oggi c'è già qualcosa nel diario, evita duplicazioni da doppio tap.
    if (entries.length > 0 && !confirm('Sei sicuro di voler copiare di nuovo il pasto precedente? Verrà aggiunto un secondo set di alimenti.')) return;
    setSaving(true);
    try {
      const { data: prevEntries, error: fetchError } = await supabase.from('food_log').select('*').eq('user_id', userId).eq('log_date', previousMealDate);
      if (fetchError) { alert('Errore nel recupero del pasto precedente, riprova.'); return; }
      if (!prevEntries?.length) { alert('Nessun pasto precedente da copiare.'); return; }
      const rows = prevEntries.map(e => ({
        user_id: userId, log_date: date, food_name: e.food_name, grams: e.grams, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat,
        sugars: e.sugars, saturated_fat: e.saturated_fat, fiber: e.fiber, salt: e.salt, brand: e.brand ?? null,
      }));
      const { error } = await supabase.from('food_log').insert(rows);
      if (error) { alert('Errore durante la copia del pasto precedente.'); return; }
      loadEntries(); loadHistory();
    } finally {
      setSaving(false);
    }
  };

  const addEntry = async () => {
    if (!selected || !preview || saving) return;
    const gv = parseFloat(grams) || 0;
    if (selected.unit && gv <= IMPLAUSIBLE_GRAMS_THRESHOLD) {
      const qty = parseFloat(unitQty) || 0;
      const label = qty === 1 ? selected.unit : pluralizeUnit(selected.unit);
      if (!confirmImplausibleUnitQty(qty, label, selected.n)) return;
    }
    if (!confirmImplausibleGrams(gv, selected.n)) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('food_log').insert({
        user_id: userId, log_date: date, food_name: selected.n + (grams ? ' (' + grams + 'g)' : ''),
        grams: parseFloat(grams) || 0, kcal: preview.kcal, protein: preview.p, carbs: preview.c, fat: preview.f,
        sugars: preview.sugars ?? null, saturated_fat: preview.sat ?? null, fiber: preview.fiber ?? null, salt: preview.salt ?? null,
        note: note.trim() || null, brand: selected.brand || null,
      });
      if (error) { console.error('Errore aggiunta alimento:', error); alert('Errore durante il salvataggio, riprova.'); return; }
      setSelected(null); setGrams(''); setUnitQty('1'); setQuery(''); setNote('');
      loadEntries(); loadHistory();
    } catch (e) {
      console.error('Errore aggiunta alimento:', e);
      alert('Errore durante il salvataggio, riprova.');
    } finally {
      setSaving(false);
    }
  };

  const addCustom = async () => {
    const k = parseFloat(custom.kcal) || 0;
    if (!custom.name.trim() || k <= 0 || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('food_log').insert({
        user_id: userId, log_date: date, food_name: custom.name.trim(), grams: 0, kcal: k,
        protein: Math.max(0, parseFloat(custom.p) || 0),
        carbs: Math.max(0, parseFloat(custom.c) || 0),
        fat: Math.max(0, parseFloat(custom.f) || 0),
        note: note.trim() || null,
      });
      if (error) { console.error('Errore aggiunta alimento personalizzato:', error); alert('Errore durante il salvataggio, riprova.'); return; }
      setCustom({ name: '', kcal: '', p: '', c: '', f: '' });
      setShowCustom(false); setNote('');
      loadEntries(); loadHistory();
    } catch (e) {
      console.error('Errore aggiunta alimento personalizzato:', e);
      alert('Errore durante il salvataggio, riprova.');
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (id) => {
    const { error } = await supabase.from('food_log').delete().eq('id', id);
    if (error) { console.error('Errore eliminazione alimento:', error); alert("Errore durante l'eliminazione, riprova."); return; }
    loadEntries(); loadHistory();
  };

  const macro = (label, val, color, target) => (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div style={{ fontSize: '18px', fontWeight: 'bold', color }}>
        {Math.round(val)}<span style={{ fontSize: '11px', color: '#a1a1aa' }}>g{target ? `/${Math.round(target)}` : ''}</span>
      </div>
      <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', marginTop: '2px' }}>{label}</div>
    </div>
  );

  const inputStyle = { width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '8px', padding: '10px 12px', color: 'white', fontSize: '14px', outline: 'none', boxSizing: 'border-box' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', zIndex: 10000, fontFamily: 'Manrope, sans-serif', display: 'flex', flexDirection: 'column' }}>
      {showScanner && <ScannerModal onResult={handleScanResult} onContinuousAdd={handleContinuousAdd} onClose={() => setShowScanner(false)} userId={userId} />}
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '18px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '16px', fontWeight: 'bold', letterSpacing: '0.05em' }}>🍎 LA MIA DIETA</div>
          <div style={{ fontSize: '11px', color: '#a1a1aa' }}>Oggi · {fmtDate(date)}</div>
        </div>
        {shopSettings?.link_template && (
          <a href={shopSettings.link_template} target="_blank" rel="noopener noreferrer" title="Vai allo Shop"
            style={{ background: '#ef4444', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '16px', cursor: 'pointer', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>🛒</a>
        )}
        <button onClick={() => { setShowWeeklyReport(true); loadWeeklyReport(); }} title="Report settimanale" style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '16px', cursor: 'pointer', flexShrink: 0 }}>📊</button>
      </div>
      {showWeeklyReport && (
        <WeeklyReportModal
          report={weeklyReport}
          loading={loadingWeeklyReport}
          targets={targets}
          onClose={() => setShowWeeklyReport(false)}
        />
      )}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        <div style={{ background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, rgba(239,68,68,0.05) 100%)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '20px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a1a1aa', marginBottom: '4px', textAlign: 'center' }}>Totale di oggi</div>
          <div style={{ textAlign: 'center', marginBottom: targets?.kcal ? '8px' : '14px' }}>
            <span style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '48px', lineHeight: 1, color: '#ef4444' }}>{Math.round(totals.kcal)}</span>
            <span style={{ fontSize: '14px', color: '#a1a1aa', marginLeft: '6px' }}>kcal{targets?.kcal ? ` / ${targets.kcal}` : ''}</span>
          </div>
          {targets?.kcal && (
            <div style={{ height: '5px', background: 'rgba(255,255,255,0.1)', borderRadius: '999px', overflow: 'hidden', marginBottom: '14px' }}>
              <div style={{ height: '100%', width: `${Math.min(100, (totals.kcal / targets.kcal) * 100)}%`, background: totals.kcal > targets.kcal ? '#f59e0b' : '#ef4444' }} />
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            {macro('Proteine', totals.p, '#ef4444', targets?.protein)}
            {macro('Carboidrati', totals.c, '#3b82f6', targets?.carbs)}
            {macro('Grassi', totals.f, '#f59e0b', targets?.fats)}
          </div>
          <div style={{ display: 'flex', gap: '10px', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '10px', color: '#a1a1aa', flexWrap: 'wrap', justifyContent: 'center' }}>
            <span>Zuccheri {Math.round(totals.sugars)}g</span>
            <span>Saturi {Math.round(totals.sat)}g</span>
            <span>Fibre {Math.round(totals.fiber)}g</span>
            <span>Sale {Math.round(totals.salt * 10) / 10}g</span>
          </div>
        </div>

        {mealSuggestions.length > 0 && (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>🤖 Coach AI · Per oggi</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {mealSuggestions.map(s => {
                const stile = s.severity === 'warning'
                  ? { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.35)', text: '#fbbf24' }
                  : s.severity === 'action'
                  ? { bg: 'rgba(34,197,94,0.12)', border: 'rgba(34,197,94,0.3)', text: '#4ade80' }
                  : { bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.3)', text: '#60a5fa' };
                // Icona per macronutriente: rende i suggerimenti "azione" (grammi mancanti + alimenti)
                // riconoscibili a colpo d'occhio senza dover leggere per intero il testo.
                const icon = NUTRIENT_ICONS[s.nutrient];
                return (
                  <div key={s.id} style={{ background: stile.bg, border: `1px solid ${stile.border}`, borderRadius: '10px', padding: '12px 14px', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                    {icon && <span style={{ fontSize: '18px', lineHeight: 1, flexShrink: 0 }}>{icon}</span>}
                    <div style={{ fontSize: '13px', color: stile.text, lineHeight: 1.4 }}>{s.message}</div>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: '9px', color: '#52525b', marginTop: '6px' }}>Suggerimenti calcolati sui tuoi obiettivi e su quanto hai già mangiato oggi: non sostituiscono il piano del coach.</div>
          </div>
        )}

        {!showCustom && (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>Aggiungi un alimento</div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
              <input value={query} onChange={e => { setQuery(e.target.value); setSelected(null); }} placeholder="🔍 Cerca cibo (es. pollo, pasta...)" style={{ ...inputStyle, flex: 1 }} />
              <button onClick={() => setShowScanner(true)} title="Scansiona barcode"
                style={{ background: 'linear-gradient(135deg, #ef4444, #b91c1c)', border: 'none', borderRadius: '8px', color: 'white', fontSize: '20px', cursor: 'pointer', width: '46px', height: '46px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                📷
              </button>
            </div>
            <div style={{ fontSize: '10px', color: '#52525b', marginBottom: '10px' }}>📷 Premi per scansionare il barcode di un prodotto, oppure digita il codice a barre nella ricerca</div>

            {!selected && !query.trim() && !activeCategory && previousMealDate && (
              <button onClick={copyPreviousMeal} disabled={saving} style={{ width: '100%', marginBottom: '12px', padding: '11px', background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: '10px', color: '#93c5fd', fontSize: '13px', fontWeight: 600, cursor: 'pointer', opacity: saving ? 0.5 : 1 }}>
                📋 Copia il pasto del {fmtDate(previousMealDate)}
              </button>
            )}

            {!selected && !query.trim() && !activeCategory && scanQueue.length === 0 && favorites.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>⭐ Preferiti</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {favorites.slice(0, 5).map((food, i) => (
                    <FoodRow key={food.favKey || i} food={food} onSelect={selectFood} onToggleFavorite={toggleFavorite} isFavorite={true} />
                  ))}
                </div>
              </div>
            )}

            {!selected && !query.trim() && !activeCategory && scanQueue.length === 0 && recentFoods.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>🕐 Usati di recente</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {recentFoods.slice(0, 5).map((food) => (
                    <FoodRow key={foodKey(food)} food={food} onSelect={selectFood} onToggleFavorite={toggleFavorite} isFavorite={favoriteKeys.has(foodKey(food))} />
                  ))}
                </div>
              </div>
            )}

            {!selected && !query.trim() && !activeCategory && scanQueue.length === 0 && mostUsedFoods.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>🔥 Più usati</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {mostUsedFoods.slice(0, 5).map((food) => (
                    <FoodRow key={foodKey(food)} food={food} onSelect={selectFood} onToggleFavorite={toggleFavorite} isFavorite={favoriteKeys.has(foodKey(food))} useCount={food.useCount} />
                  ))}
                </div>
              </div>
            )}

            {!selected && !query.trim() && !activeCategory && scanQueue.length === 0 && recentSearches.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>🔍 Ricerche recenti</div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {recentSearches.map((term, i) => (
                    <button key={i} onClick={() => setQuery(term)} style={{ padding: '6px 12px', borderRadius: '999px', border: '1px solid #27272a', background: '#18181b', color: '#a1a1aa', fontSize: '11px', cursor: 'pointer' }}>
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {scanQueue.length > 0 && !selected && (
              <div style={{ marginBottom: '14px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '14px' }}>
                <div style={{ fontSize: '12px', fontWeight: 'bold', marginBottom: '10px' }}>📷 Prodotti scansionati ({scanQueue.length})</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
                  {scanQueue.map(item => {
                    const needsQty = !(parseFloat(item.grams) > 0);
                    return (
                      <div key={item.key}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ flex: 1, fontSize: '13px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.food.n}</span>
                          <input type="number" value={item.grams} onChange={e => updateScanQueueGrams(item.key, e.target.value)} placeholder="g" style={{ width: '60px', background: '#27272a', border: needsQty ? '1px solid #fbbf24' : '1px solid #3f3f46', borderRadius: '6px', padding: '6px 8px', color: 'white', fontSize: '12px', outline: 'none' }} />
                          <span style={{ fontSize: '11px', color: '#71717a' }}>g</span>
                          <button onClick={() => removeScanQueueItem(item.key)} style={{ background: 'none', border: 'none', color: '#fca5a5', fontSize: '14px', cursor: 'pointer', padding: '2px 6px' }}>✕</button>
                        </div>
                        {needsQty && (
                          <div style={{ fontSize: '10px', color: '#fbbf24', marginTop: '3px' }}>⚠ indica la quantità: non verrà salvato finché non la inserisci</div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button onClick={addAllScanQueue} disabled={saving} style={{ width: '100%', padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', opacity: saving ? 0.4 : 1 }}>
                  Aggiungi tutti al diario ({scanQueue.length})
                </button>
              </div>
            )}

            {!selected && (
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: '10px', paddingBottom: '2px' }}>
                {CATEGORIES.map(c => (
                  <button key={c.key} onClick={() => setActiveCategory(activeCategory === c.key ? null : c.key)}
                    style={{ flexShrink: 0, padding: '6px 12px', borderRadius: '999px', border: activeCategory === c.key ? '1px solid #ef4444' : '1px solid #27272a', background: activeCategory === c.key ? 'rgba(239,68,68,0.15)' : '#18181b', color: activeCategory === c.key ? '#ef4444' : '#a1a1aa', fontSize: '11px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    {c.label}
                  </button>
                ))}
              </div>
            )}
            {sortedResults.length > 1 && !selected && (
              <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                {[['relevance', 'Rilevanza'], ['calories', 'Calorie'], ['name', 'Nome']].map(([key, label]) => (
                  <button key={key} onClick={() => setSortMode(key)} style={{ padding: '5px 10px', borderRadius: '999px', border: sortMode === key ? '1px solid #3b82f6' : '1px solid #27272a', background: sortMode === key ? 'rgba(59,130,246,0.15)' : 'transparent', color: sortMode === key ? '#93c5fd' : '#71717a', fontSize: '10px', fontWeight: 600, cursor: 'pointer' }}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {sortedResults.length > 0 && !selected && (
              <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {sortedResults.map((food) => (
                  <FoodRow key={foodKey(food)} food={food} onSelect={selectFood} onToggleFavorite={toggleFavorite} isFavorite={favoriteKeys.has(foodKey(food))} />
                ))}
                {hasMoreOnline && (
                  <button onClick={loadMoreOnline} disabled={loadingMoreOnline} style={{ padding: '10px', background: 'transparent', border: '1px dashed #3f3f46', borderRadius: '10px', color: '#71717a', fontSize: '12px', cursor: 'pointer' }}>
                    {loadingMoreOnline ? 'Carico altri risultati...' : '↓ Carica altri risultati online'}
                  </button>
                )}
              </div>
            )}
            {searchingOnline && (
              <div style={{ fontSize: '11px', color: '#52525b', padding: '6px 4px' }}>🔍 Cerco anche online...</div>
            )}
            {query.trim() && sortedResults.length === 0 && !selected && !searchingOnline && (
              <div style={{ fontSize: '12px', color: '#71717a', padding: '8px' }}>Nessun cibo trovato. Usa "Cibo non in lista" qui sotto 👇</div>
            )}
            {selected && (
              <div style={{ marginTop: '10px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  {selected.image && (
                    <img src={selected.image} alt="" style={{ width: '44px', height: '44px', objectFit: 'contain', background: 'white', borderRadius: '8px', flexShrink: 0 }} />
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '15px', fontWeight: 'bold', marginBottom: '2px' }}>{selected.n}</div>
                    {selected.brand && <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '4px' }}>{selected.brand}</div>}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '9px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', color: hasCompleteData(selected) ? '#4ade80' : '#fbbf24', background: hasCompleteData(selected) ? 'rgba(74,222,128,0.12)' : 'rgba(251,191,36,0.12)' }}>
                        {hasCompleteData(selected) ? 'Dati completi' : 'Dati parziali'}
                      </span>
                      {selected.nutriscore && (
                        <span title="Nutri-Score" style={{ fontSize: '9px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', color: 'white', background: NUTRISCORE_COLORS[selected.nutriscore] }}>
                          Nutri-Score {selected.nutriscore}
                        </span>
                      )}
                    </div>
                  </div>
                  <button onClick={() => toggleFavorite(selected)} title={favoriteKeys.has(foodKey(selected)) ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                    style={{ flexShrink: 0, background: '#27272a', border: 'none', borderRadius: '8px', width: '36px', height: '36px', fontSize: '16px', cursor: 'pointer', color: favoriteKeys.has(foodKey(selected)) ? '#fbbf24' : '#71717a' }}>
                    {favoriteKeys.has(foodKey(selected)) ? '★' : '☆'}
                  </button>
                </div>
                {selected.brand === 'One More Nutrition' && shopSettings?.link_template && (
                  <div style={{ marginTop: '10px', padding: '10px 12px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '10px' }}>
                    <a href={shopSettings.link_template} target="_blank" rel="noopener noreferrer"
                      style={{ display: 'block', textAlign: 'center', padding: '9px', background: '#ef4444', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', textDecoration: 'none' }}>
                      🛒 Vai allo Shop
                    </a>
                    {shopSettings.discount_code && (
                      <div style={{ fontSize: '11px', color: '#a1a1aa', textAlign: 'center', marginTop: '8px' }}>
                        Usa il codice sconto <b style={{ color: 'white' }}>{shopSettings.discount_code}</b> al checkout
                      </div>
                    )}
                  </div>
                )}
                {selected.unit ? (
                  <div style={{ margin: '10px 0 12px' }}>
                    {/* Placeholder esplicito "N. porzioni" (non un generico "Quantità"): un cliente
                        abituato a digitare grammi (l'altro ramo, sotto) può facilmente non accorgersi
                        che qui il numero viene moltiplicato per il peso della porzione — es. "250"
                        letto come 250 porzioni da 125g invece che come 250g diventa 31.250g in silenzio.
                        Il totale in grammi risultante è quindi mostrato subito, in evidenza, non come
                        nota secondaria. */}
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input type="number" value={unitQty} onChange={e => changeUnitQty(e.target.value)} placeholder={`N. ${selected.unit}`} autoFocus style={{ ...inputStyle, flex: 1 }} />
                      <span style={{ fontSize: '13px', color: '#a1a1aa' }}>{parseFloat(unitQty) === 1 ? selected.unit : pluralizeUnit(selected.unit)}</span>
                    </div>
                    <div style={{ fontSize: '13px', color: '#fbbf24', fontWeight: 600, marginTop: '6px' }}>= {grams || 0} g totali <span style={{ fontWeight: 400, color: '#a1a1aa' }}>({selected.unitGrams} g a {selected.unit})</span></div>
                  </div>
                ) : (
                  <div style={{ margin: '10px 0 12px' }}>
                    {selected.sizes && (
                      <div style={{ marginBottom: '8px' }}>
                        <div style={{ fontSize: '11px', color: '#a1a1aa', marginBottom: '6px' }}>Dimensione (grammi già calcolati):</div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {selected.sizes.map(size => {
                            const active = parseFloat(grams) === size.grams;
                            return (
                              <button key={size.label} type="button" onClick={() => setGrams(String(size.grams))} style={{
                                padding: '6px 10px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                                border: active ? '1px solid #ef4444' : '1px solid #3f3f46',
                                background: active ? 'rgba(239,68,68,0.15)' : '#27272a',
                                color: active ? '#ef4444' : '#e4e4e7',
                              }}>
                                {size.label} <span style={{ opacity: 0.7 }}>({size.grams}g)</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input type="number" value={grams} onChange={e => setGrams(e.target.value)} placeholder="Grammi" autoFocus style={{ ...inputStyle, flex: 1 }} />
                      <span style={{ fontSize: '13px', color: '#a1a1aa' }}>g</span>
                    </div>
                    {selected.online && (
                      <div style={{ fontSize: '11px', color: '#fbbf24', background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.25)', borderRadius: '8px', padding: '8px 10px', marginTop: '6px', lineHeight: 1.4 }}>
                        ⚠ Non è stato possibile determinare automaticamente la singola porzione di questo prodotto: i valori sono per 100g, controlla e correggi la quantità realmente consumata prima di salvare.
                      </div>
                    )}
                  </div>
                )}
                <NutritionTable food={selected} portion={preview} />
                {(selected.allergens?.length > 0 || selected.ingredients) && (
                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #27272a' }}>
                    {selected.allergens?.length > 0 && (
                      <div style={{ fontSize: '11px', color: '#fbbf24', marginBottom: selected.ingredients ? '6px' : 0 }}>
                        ⚠ Allergeni: {selected.allergens.join(', ')}
                      </div>
                    )}
                    {selected.ingredients && (
                      <div style={{ fontSize: '11px', color: '#71717a', lineHeight: 1.5 }}>
                        <span style={{ color: '#a1a1aa' }}>Ingredienti: </span>{selected.ingredients}
                      </div>
                    )}
                  </div>
                )}
                {selected.online && (
                  <div style={{ fontSize: '10px', color: '#52525b', marginTop: '8px' }}>
                    {selected.catalogSource === 'user' ? "Prodotto aggiunto da un utente dell'app" : 'Dati prodotto: Open Food Facts'}
                  </div>
                )}
                <input value={note} onChange={e => setNote(e.target.value)} placeholder="Nota per il coach (opzionale)" style={{ ...inputStyle, marginTop: '12px' }} />
                <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                  <button onClick={() => { setSelected(null); setGrams(''); setUnitQty('1'); setQuery(''); setNote(''); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
                  <button onClick={addEntry} disabled={!preview || saving} style={{ flex: 2, padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', opacity: (!preview || saving) ? 0.4 : 1 }}>Aggiungi</button>
                </div>
              </div>
            )}
            {!selected && (
              <button onClick={() => setShowCustom(true)} style={{ marginTop: '10px', width: '100%', padding: '12px', background: 'transparent', border: '1px dashed #3f3f46', borderRadius: '10px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>
                + Cibo non in lista (a mano)
              </button>
            )}
          </div>
        )}

        {showCustom && (
          <div style={{ marginBottom: '20px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '16px' }}>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginBottom: '12px' }}>Cibo non in lista</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input value={custom.name} onChange={e => setCustom({ ...custom, name: e.target.value })} placeholder="Nome cibo" style={inputStyle} />
              <input type="number" min="0" value={custom.kcal} onChange={e => setCustom({ ...custom, kcal: e.target.value })} placeholder="Calorie (kcal)" style={inputStyle} />
              <div style={{ display: 'flex', gap: '8px' }}>
                <input type="number" min="0" value={custom.p} onChange={e => setCustom({ ...custom, p: e.target.value })} placeholder="Proteine g" style={inputStyle} />
                <input type="number" min="0" value={custom.c} onChange={e => setCustom({ ...custom, c: e.target.value })} placeholder="Carbo g" style={inputStyle} />
                <input type="number" min="0" value={custom.f} onChange={e => setCustom({ ...custom, f: e.target.value })} placeholder="Grassi g" style={inputStyle} />
              </div>
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="Nota per il coach (opzionale)" style={inputStyle} />
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <button onClick={() => { setShowCustom(false); setCustom({ name: '', kcal: '', p: '', c: '', f: '' }); setNote(''); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
                <button onClick={addCustom} disabled={saving} style={{ flex: 2, padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', opacity: saving ? 0.4 : 1 }}>Aggiungi</button>
              </div>
            </div>
          </div>
        )}

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>
          Mangiato oggi {entries.length > 0 && `(${entries.length})`}
        </div>
        {loading ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Caricamento...</div>
        ) : entries.length === 0 ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Niente ancora. Aggiungi il primo cibo qui sopra! 💪</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {entries.map(e => (
              <div key={e.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: '600', marginBottom: '3px' }}>{e.food_name}</div>
                  <div style={{ fontSize: '11px', display: 'flex', gap: '8px' }}>
                    <span style={{ color: '#ef4444' }}>{Math.round(e.kcal)} kcal</span>
                    <span style={{ color: '#ef4444' }}>P{e.protein}</span>
                    <span style={{ color: '#3b82f6' }}>C{e.carbs}</span>
                    <span style={{ color: '#f59e0b' }}>G{e.fat}</span>
                  </div>
                  {(e.sugars != null || e.saturated_fat != null || e.fiber != null || e.salt != null) && (
                    <div style={{ fontSize: '10px', color: '#52525b', marginTop: '2px' }}>
                      {[e.sugars != null && `zuccheri ${e.sugars}g`, e.saturated_fat != null && `saturi ${e.saturated_fat}g`, e.fiber != null && `fibre ${e.fiber}g`, e.salt != null && `sale ${e.salt}g`].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {e.note && <div style={{ fontSize: '11px', color: '#93c5fd', marginTop: '3px', fontStyle: 'italic' }}>📝 {e.note}</div>}
                </div>
                <button onClick={() => deleteEntry(e.id)} style={{ background: '#27272a', border: 'none', borderRadius: '6px', color: '#fca5a5', fontSize: '14px', cursor: 'pointer', padding: '6px 10px', flexShrink: 0 }}>🗑</button>
              </div>
            ))}
          </div>
        )}
        <div style={{ height: '40px' }} />
      </div>
    </div>
  );
}
