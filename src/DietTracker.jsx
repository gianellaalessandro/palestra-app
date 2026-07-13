import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from './supabase.js';

const FOODS = [
  { n: 'Pasta di semola (cruda)', kcal: 353, p: 11, c: 71, f: 1.5 },
  { n: 'Pasta integrale (cruda)', kcal: 345, p: 13, c: 66, f: 2.5 },
  { n: 'Riso bianco (crudo)', kcal: 358, p: 6.7, c: 80, f: 0.4 },
  { n: 'Riso integrale (crudo)', kcal: 357, p: 7.5, c: 77, f: 2.5 },
  { n: 'Pane bianco', kcal: 271, p: 8.6, c: 56, f: 0.5 },
  { n: 'Pane integrale', kcal: 224, p: 7.5, c: 48, f: 1.3 },
  { n: 'Fette biscottate', kcal: 408, p: 11, c: 79, f: 6 },
  { n: 'Crackers', kcal: 428, p: 9, c: 70, f: 12 },
  { n: 'Avena / fiocchi', kcal: 389, p: 16.9, c: 66, f: 6.9 },
  { n: 'Cornflakes', kcal: 361, p: 7, c: 84, f: 0.9 },
  { n: 'Farina 00', kcal: 343, p: 11, c: 72, f: 1 },
  { n: 'Cous cous (crudo)', kcal: 376, p: 13, c: 77, f: 0.6 },
  { n: 'Gnocchi di patate', kcal: 159, p: 3.6, c: 33, f: 1 },
  { n: 'Pizza margherita', kcal: 271, p: 11, c: 33, f: 10 },
  { n: 'Piadina', kcal: 300, p: 8, c: 50, f: 8 },
  { n: 'Biscotti secchi', kcal: 416, p: 7, c: 75, f: 10 },
  { n: 'Petto di pollo', kcal: 110, p: 23, c: 0, f: 1.5 },
  { n: 'Coscia di pollo', kcal: 120, p: 19, c: 0, f: 5 },
  { n: 'Petto di tacchino', kcal: 107, p: 24, c: 0, f: 1 },
  { n: 'Coniglio', kcal: 118, p: 22, c: 0, f: 3.5 },
  { n: 'Manzo magro', kcal: 130, p: 21, c: 0, f: 5 },
  { n: 'Filetto di manzo', kcal: 127, p: 22, c: 0, f: 4 },
  { n: 'Controfiletto / bistecca', kcal: 140, p: 22, c: 0, f: 6 },
  { n: 'Macinato di manzo', kcal: 200, p: 19, c: 0, f: 14 },
  { n: 'Vitello', kcal: 107, p: 21, c: 0, f: 2.5 },
  { n: 'Agnello', kcal: 160, p: 18, c: 0, f: 9 },
  { n: 'Maiale (lonza)', kcal: 146, p: 21, c: 0, f: 7 },
  { n: 'Filetto di maiale', kcal: 120, p: 21, c: 0, f: 4 },
  { n: 'Salsiccia', kcal: 300, p: 15, c: 1, f: 26 },
  { n: 'Bresaola', kcal: 151, p: 32, c: 0, f: 2 },
  { n: 'Prosciutto crudo', kcal: 268, p: 26, c: 0, f: 18 },
  { n: 'Prosciutto cotto', kcal: 215, p: 20, c: 1, f: 14 },
  { n: 'Speck', kcal: 290, p: 28, c: 0, f: 20 },
  { n: 'Mortadella', kcal: 317, p: 15, c: 1, f: 28 },
  { n: 'Salame', kcal: 425, p: 26, c: 1, f: 35 },
  { n: 'Tonno fresco', kcal: 144, p: 23, c: 0, f: 5 },
  { n: 'Tonno in scatola (naturale)', kcal: 103, p: 25, c: 0, f: 0.8 },
  { n: "Tonno sott'olio (sgocciolato)", kcal: 190, p: 25, c: 0, f: 10 },
  { n: 'Salmone', kcal: 185, p: 20, c: 0, f: 12 },
  { n: 'Merluzzo / nasello', kcal: 71, p: 17, c: 0, f: 0.3 },
  { n: 'Orata', kcal: 121, p: 20, c: 0, f: 4 },
  { n: 'Branzino / spigola', kcal: 82, p: 17, c: 0, f: 1.5 },
  { n: 'Sgombro', kcal: 170, p: 19, c: 0, f: 11 },
  { n: 'Sardine', kcal: 130, p: 21, c: 0, f: 5 },
  { n: 'Gamberi', kcal: 71, p: 13, c: 0, f: 1 },
  { n: 'Calamari', kcal: 92, p: 16, c: 3, f: 1.5 },
  { n: 'Polpo', kcal: 82, p: 15, c: 2, f: 1 },
  { n: 'Cozze', kcal: 86, p: 12, c: 4, f: 2 },
  { n: 'Uovo intero', kcal: 143, p: 13, c: 0.7, f: 9.5 },
  { n: 'Albume', kcal: 52, p: 11, c: 0.7, f: 0.2 },
  { n: 'Latte parz. scremato', kcal: 46, p: 3.3, c: 5, f: 1.5 },
  { n: 'Yogurt greco', kcal: 97, p: 9, c: 4, f: 5 },
  { n: 'Yogurt magro', kcal: 36, p: 3.3, c: 5, f: 0.1 },
  { n: 'Mozzarella', kcal: 253, p: 19, c: 1, f: 19 },
  { n: 'Parmigiano', kcal: 392, p: 33, c: 0, f: 28 },
  { n: 'Ricotta', kcal: 146, p: 8.8, c: 4, f: 11 },
  { n: 'Fiocchi di latte', kcal: 98, p: 11, c: 3.4, f: 4 },
  { n: 'Lenticchie (cotte)', kcal: 116, p: 9, c: 20, f: 0.4 },
  { n: 'Ceci (cotti)', kcal: 164, p: 9, c: 27, f: 2.6 },
  { n: 'Fagioli (cotti)', kcal: 91, p: 6.4, c: 17, f: 0.5 },
  { n: 'Patate', kcal: 77, p: 2, c: 17, f: 0.1 },
  { n: 'Patata dolce', kcal: 86, p: 1.6, c: 20, f: 0.1 },
  { n: 'Pomodoro', kcal: 18, p: 0.9, c: 3.5, f: 0.2 },
  { n: 'Zucchine', kcal: 17, p: 1.2, c: 3, f: 0.3 },
  { n: 'Spinaci', kcal: 23, p: 2.9, c: 3.6, f: 0.4 },
  { n: 'Broccoli', kcal: 34, p: 2.8, c: 7, f: 0.4 },
  { n: 'Insalata / lattuga', kcal: 15, p: 1.4, c: 2.9, f: 0.2 },
  { n: 'Carote', kcal: 41, p: 0.9, c: 10, f: 0.2 },
  { n: 'Peperoni', kcal: 26, p: 1, c: 6, f: 0.3 },
  { n: 'Funghi', kcal: 22, p: 3.1, c: 3.3, f: 0.3 },
  { n: 'Banana', kcal: 89, p: 1.1, c: 23, f: 0.3 },
  { n: 'Mela', kcal: 52, p: 0.3, c: 14, f: 0.2 },
  { n: 'Arancia', kcal: 47, p: 0.9, c: 12, f: 0.1 },
  { n: 'Fragole', kcal: 32, p: 0.7, c: 7.7, f: 0.3 },
  { n: 'Kiwi', kcal: 61, p: 1.1, c: 15, f: 0.5 },
  { n: 'Avocado', kcal: 160, p: 2, c: 9, f: 15 },
  { n: 'Mandorle', kcal: 579, p: 21, c: 22, f: 50 },
  { n: 'Noci', kcal: 654, p: 15, c: 14, f: 65 },
  { n: 'Arachidi', kcal: 567, p: 26, c: 16, f: 49 },
  { n: 'Burro di arachidi', kcal: 588, p: 25, c: 20, f: 50 },
  { n: "Olio d'oliva", kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Miele', kcal: 304, p: 0.3, c: 82, f: 0 },
  { n: 'Cioccolato fondente', kcal: 546, p: 8, c: 46, f: 31 },
  { n: 'Proteine in polvere (whey)', kcal: 380, p: 80, c: 8, f: 5 },

  { n: 'Farro (crudo)', kcal: 335, p: 13, c: 67, f: 2.5 },
  { n: 'Orzo perlato (crudo)', kcal: 352, p: 10, c: 73, f: 2 },
  { n: 'Quinoa (cruda)', kcal: 368, p: 14, c: 64, f: 6 },
  { n: 'Polenta (farina di mais)', kcal: 353, p: 8, c: 77, f: 3 },
  { n: 'Semolino', kcal: 348, p: 12, c: 72, f: 1 },
  { n: 'Riso basmati (crudo)', kcal: 349, p: 8, c: 77, f: 1 },
  { n: 'Riso venere (crudo)', kcal: 343, p: 8.5, c: 71, f: 3 },
  { n: "Pasta all'uovo (cruda)", kcal: 368, p: 13, c: 72, f: 3.5 },
  { n: 'Pane di segale', kcal: 259, p: 8.5, c: 48, f: 1.5 },
  { n: 'Pane azzimo', kcal: 275, p: 9, c: 57, f: 1.5 },
  { n: 'Tortilla di grano', kcal: 310, p: 8, c: 50, f: 8 },
  { n: 'Taralli', kcal: 460, p: 9, c: 60, f: 20 },
  { n: 'Grissini', kcal: 400, p: 11, c: 75, f: 6 },
  { n: 'Muesli', kcal: 370, p: 10, c: 66, f: 6 },
  { n: 'Riso soffiato', kcal: 387, p: 7, c: 85, f: 1 },
  { n: 'Patatine fritte', kcal: 312, p: 3.4, c: 41, f: 15 },
  { n: 'Purè di patate', kcal: 105, p: 2, c: 16, f: 4 },
  { n: 'Wafer alla nocciola', kcal: 510, p: 6, c: 60, f: 28 },

  { n: 'Fesa di tacchino', kcal: 104, p: 24, c: 0, f: 1 },
  { n: 'Hamburger di manzo (crudo)', kcal: 215, p: 18, c: 0, f: 16 },
  { n: 'Wurstel', kcal: 260, p: 12, c: 2, f: 22 },
  { n: 'Pancetta', kcal: 380, p: 14, c: 0, f: 36 },
  { n: 'Guanciale', kcal: 656, p: 8, c: 0, f: 68 },
  { n: 'Coppa', kcal: 380, p: 24, c: 0, f: 32 },
  { n: 'Culatello', kcal: 200, p: 28, c: 0, f: 10 },
  { n: "Petto d'anatra", kcal: 135, p: 19, c: 0, f: 6.5 },
  { n: 'Cotechino', kcal: 320, p: 14, c: 2, f: 28 },
  { n: 'Bocconcini di pollo impanati', kcal: 250, p: 14, c: 18, f: 14 },

  { n: 'Merluzzo surgelato', kcal: 76, p: 17, c: 0, f: 0.5 },
  { n: 'Aringa', kcal: 158, p: 18, c: 0, f: 9 },
  { n: "Acciughe sott'olio", kcal: 210, p: 25, c: 0, f: 12 },
  { n: 'Seppia', kcal: 72, p: 14, c: 1.3, f: 1 },
  { n: 'Vongole', kcal: 72, p: 12, c: 2.5, f: 1.5 },
  { n: 'Capesante', kcal: 88, p: 17, c: 3, f: 0.8 },
  { n: 'Surimi', kcal: 95, p: 12, c: 10, f: 0.5 },
  { n: 'Pesce spada', kcal: 109, p: 20, c: 0, f: 3 },
  { n: 'Trota', kcal: 120, p: 20, c: 0, f: 4 },

  { n: 'Latte intero', kcal: 64, p: 3.2, c: 4.8, f: 3.6 },
  { n: 'Latte scremato', kcal: 35, p: 3.4, c: 5, f: 0.2 },
  { n: 'Latte di soia', kcal: 33, p: 3, c: 1, f: 1.8 },
  { n: "Latte d'avena", kcal: 47, p: 1, c: 7, f: 1.5 },
  { n: 'Latte di mandorla', kcal: 24, p: 0.5, c: 2.5, f: 1.1 },
  { n: 'Philadelphia', kcal: 253, p: 5.5, c: 4, f: 24 },
  { n: 'Stracchino', kcal: 254, p: 17, c: 1, f: 21 },
  { n: 'Gorgonzola', kcal: 330, p: 19, c: 0, f: 27 },
  { n: 'Emmental', kcal: 380, p: 28, c: 0, f: 30 },
  { n: 'Provolone', kcal: 351, p: 26, c: 2, f: 27 },
  { n: 'Caciotta', kcal: 320, p: 22, c: 1, f: 25 },
  { n: 'Burrata', kcal: 300, p: 14, c: 2, f: 26 },
  { n: 'Kefir', kcal: 41, p: 3.3, c: 4.5, f: 1 },
  { n: 'Panna da cucina', kcal: 340, p: 2.5, c: 3, f: 35 },
  { n: 'Burro', kcal: 758, p: 0.7, c: 0.1, f: 84 },

  { n: 'Piselli (cotti)', kcal: 81, p: 5.4, c: 14, f: 0.4 },
  { n: 'Fave (cotte)', kcal: 88, p: 7.6, c: 12, f: 0.7 },
  { n: 'Soia (edamame)', kcal: 122, p: 11, c: 9, f: 5 },
  { n: 'Hummus', kcal: 166, p: 8, c: 14, f: 9.6 },
  { n: 'Tofu', kcal: 76, p: 8, c: 1.9, f: 4.8 },
  { n: 'Tempeh', kcal: 195, p: 20, c: 8, f: 11 },
  { n: 'Seitan', kcal: 370, p: 75, c: 14, f: 1.9 },

  { n: 'Cavolfiore', kcal: 25, p: 1.9, c: 5, f: 0.3 },
  { n: 'Cavolo cappuccio', kcal: 25, p: 1.3, c: 6, f: 0.1 },
  { n: 'Verza', kcal: 27, p: 2, c: 5, f: 0.2 },
  { n: 'Melanzane', kcal: 25, p: 1.2, c: 6, f: 0.2 },
  { n: 'Cetrioli', kcal: 12, p: 0.7, c: 2, f: 0.2 },
  { n: 'Sedano', kcal: 16, p: 0.8, c: 3, f: 0.2 },
  { n: 'Cipolla', kcal: 26, p: 1.1, c: 6, f: 0.1 },
  { n: 'Aglio', kcal: 149, p: 6.4, c: 33, f: 0.5 },
  { n: 'Asparagi', kcal: 24, p: 2.4, c: 3.9, f: 0.2 },
  { n: 'Radicchio', kcal: 13, p: 1.4, c: 1.7, f: 0.2 },
  { n: 'Rucola', kcal: 25, p: 2.6, c: 3.7, f: 0.7 },
  { n: 'Finocchi', kcal: 9, p: 1.2, c: 1.8, f: 0.2 },
  { n: 'Barbabietola', kcal: 43, p: 1.6, c: 10, f: 0.2 },
  { n: 'Zucca', kcal: 26, p: 1, c: 6.5, f: 0.1 },
  { n: 'Fagiolini', kcal: 24, p: 1.8, c: 4.5, f: 0.2 },
  { n: 'Mais dolce', kcal: 86, p: 3.3, c: 19, f: 1.2 },
  { n: 'Olive verdi', kcal: 145, p: 1, c: 4, f: 15 },
  { n: 'Olive nere', kcal: 349, p: 2.2, c: 6, f: 36 },

  { n: 'Pera', kcal: 57, p: 0.4, c: 15, f: 0.1 },
  { n: 'Pesca', kcal: 39, p: 0.9, c: 9.5, f: 0.3 },
  { n: 'Albicocca', kcal: 48, p: 1.4, c: 11, f: 0.4 },
  { n: 'Susina', kcal: 46, p: 0.7, c: 11, f: 0.3 },
  { n: 'Uva', kcal: 67, p: 0.6, c: 17, f: 0.4 },
  { n: 'Anguria', kcal: 30, p: 0.6, c: 8, f: 0.2 },
  { n: 'Melone', kcal: 34, p: 0.8, c: 8, f: 0.2 },
  { n: 'Ananas', kcal: 50, p: 0.5, c: 13, f: 0.1 },
  { n: 'Mango', kcal: 60, p: 0.8, c: 15, f: 0.4 },
  { n: 'Ciliegie', kcal: 63, p: 1, c: 16, f: 0.2 },
  { n: 'Pompelmo', kcal: 42, p: 0.8, c: 11, f: 0.1 },
  { n: 'Mirtilli', kcal: 57, p: 0.7, c: 14, f: 0.3 },
  { n: 'Lamponi', kcal: 52, p: 1.2, c: 12, f: 0.7 },
  { n: 'More', kcal: 43, p: 1.4, c: 10, f: 0.5 },
  { n: 'Cachi', kcal: 70, p: 0.6, c: 18, f: 0.2 },
  { n: 'Fichi', kcal: 74, p: 0.8, c: 19, f: 0.3 },
  { n: 'Datteri', kcal: 282, p: 2.5, c: 75, f: 0.4 },
  { n: 'Prugne secche', kcal: 240, p: 2.2, c: 64, f: 0.4 },
  { n: 'Uvetta', kcal: 299, p: 3, c: 79, f: 0.5 },
  { n: 'Limone', kcal: 29, p: 1.1, c: 9, f: 0.3 },

  { n: 'Nocciole', kcal: 628, p: 15, c: 17, f: 61 },
  { n: 'Pistacchi', kcal: 562, p: 21, c: 28, f: 45 },
  { n: 'Anacardi', kcal: 553, p: 18, c: 30, f: 44 },
  { n: 'Semi di zucca', kcal: 559, p: 30, c: 11, f: 49 },
  { n: 'Semi di girasole', kcal: 584, p: 21, c: 20, f: 51 },
  { n: 'Semi di chia', kcal: 486, p: 17, c: 42, f: 31 },
  { n: 'Semi di lino', kcal: 534, p: 18, c: 29, f: 42 },
  { n: 'Cocco (polpa)', kcal: 354, p: 3.3, c: 15, f: 33 },
  { n: 'Olio di semi di girasole', kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Olio di cocco', kcal: 862, p: 0, c: 0, f: 99 },
  { n: 'Margarina', kcal: 717, p: 0.2, c: 1, f: 80 },
  { n: 'Tahin (crema di sesamo)', kcal: 595, p: 17, c: 21, f: 54 },

  { n: 'Gelato alla crema', kcal: 216, p: 3.8, c: 24, f: 11 },
  { n: 'Gelato al cioccolato', kcal: 216, p: 4, c: 24, f: 11 },
  { n: 'Croissant', kcal: 406, p: 8, c: 46, f: 21 },
  { n: 'Biscotti frollini', kcal: 470, p: 6, c: 65, f: 20 },
  { n: 'Merendina farcita', kcal: 440, p: 5, c: 55, f: 22 },
  { n: 'Patatine in busta (chips)', kcal: 536, p: 6.5, c: 53, f: 34 },
  { n: 'Popcorn', kcal: 480, p: 9, c: 58, f: 24 },
  { n: 'Marmellata', kcal: 250, p: 0.4, c: 62, f: 0.1 },
  { n: 'Crema alla nocciola spalmabile', kcal: 539, p: 6, c: 57, f: 31 },
  { n: 'Zucchero', kcal: 400, p: 0, c: 100, f: 0 },
  { n: 'Caramelle gommose', kcal: 340, p: 3, c: 77, f: 0 },
  { n: 'Barretta di cioccolato', kcal: 480, p: 7, c: 60, f: 24 },

  { n: "Succo di frutta (arancia)", kcal: 45, p: 0.5, c: 10, f: 0 },
  { n: 'Bevanda energetica', kcal: 45, p: 0, c: 11, f: 0 },
  { n: 'Birra', kcal: 43, p: 0.5, c: 3.5, f: 0 },
  { n: 'Vino rosso', kcal: 85, p: 0.1, c: 0.3, f: 0 },
  { n: 'Vino bianco', kcal: 82, p: 0.1, c: 0.6, f: 0 },
  { n: 'Cola', kcal: 42, p: 0, c: 10.6, f: 0 },
  { n: 'Cappuccino (con latte)', kcal: 40, p: 2, c: 3, f: 2 },

  { n: 'Lasagna al forno', kcal: 145, p: 7, c: 14, f: 7 },
  { n: 'Pasta al pesto', kcal: 175, p: 5, c: 24, f: 7 },
  { n: 'Pasta al ragù', kcal: 140, p: 7, c: 18, f: 4.5 },
  { n: 'Risotto ai funghi', kcal: 130, p: 3, c: 22, f: 3 },
  { n: 'Hamburger completo', kcal: 295, p: 15, c: 25, f: 15 },
  { n: 'Kebab', kcal: 220, p: 15, c: 18, f: 10 },
  { n: 'Sushi misto', kcal: 145, p: 5, c: 27, f: 1.5 },
  { n: 'Insalata di riso', kcal: 150, p: 3.5, c: 25, f: 4 },
  { n: 'Minestrone di verdure', kcal: 40, p: 1.8, c: 6, f: 1 },
  { n: 'Zuppa di legumi', kcal: 90, p: 5.5, c: 14, f: 1.5 },
  { n: 'Tramezzino', kcal: 250, p: 8, c: 28, f: 12 },
  { n: 'Panino con salame', kcal: 320, p: 12, c: 35, f: 15 },
  { n: 'Toast prosciutto e formaggio', kcal: 270, p: 13, c: 26, f: 13 },
  { n: 'Pizza diavola', kcal: 280, p: 12, c: 32, f: 12 },
  { n: 'Pizza quattro stagioni', kcal: 260, p: 11, c: 30, f: 11 },

  { n: 'Aceto balsamico', kcal: 88, p: 0.5, c: 17, f: 0 },
  { n: 'Maionese', kcal: 680, p: 1, c: 2, f: 75 },
  { n: 'Ketchup', kcal: 100, p: 1.2, c: 24, f: 0.2 },
  { n: 'Senape', kcal: 70, p: 4, c: 8, f: 3.3 },
  { n: 'Salsa di soia', kcal: 60, p: 6, c: 6, f: 0 },
  { n: 'Besciamella', kcal: 130, p: 3, c: 8, f: 10 },
  { n: 'Pesto genovese', kcal: 435, p: 7, c: 6, f: 43 },
  { n: 'Passata di pomodoro', kcal: 21, p: 1.2, c: 3.5, f: 0.3 },

  { n: 'Barretta proteica', kcal: 380, p: 30, c: 40, f: 12 },
  { n: 'BCAA in polvere', kcal: 370, p: 92, c: 0, f: 0 },
  { n: 'Massa (gainer)', kcal: 380, p: 20, c: 65, f: 4 },

  { n: 'Pasta cotta', kcal: 158, p: 5.8, c: 31, f: 0.9 },
  { n: 'Riso cotto', kcal: 130, p: 2.7, c: 28, f: 0.3 },
  { n: 'Pasta al pomodoro', kcal: 145, p: 4.5, c: 25, f: 3 },
  { n: 'Riso in bianco', kcal: 135, p: 2.8, c: 29, f: 0.5 },

  { n: 'Plumcake', kcal: 380, p: 6, c: 50, f: 17 },
  { n: 'Crostata alla marmellata', kcal: 380, p: 5, c: 55, f: 15 },
  { n: 'Cornetto vuoto (bar)', kcal: 380, p: 7, c: 45, f: 19 },
  { n: 'Fette biscottate integrali', kcal: 397, p: 10, c: 71, f: 8 },
  { n: 'Pancake', kcal: 227, p: 6, c: 28, f: 10 },
  { n: 'Muffin', kcal: 377, p: 6, c: 49, f: 18 },
  { n: "Spremuta d'arancia", kcal: 45, p: 0.7, c: 10, f: 0.2 },
  { n: 'Cioccolata calda', kcal: 85, p: 3, c: 12, f: 3 },
  { n: 'Latte macchiato', kcal: 55, p: 3, c: 4.5, f: 3 },
  { n: 'Frullato alla frutta', kcal: 60, p: 1, c: 14, f: 0.3 },

  { n: 'Arancini di riso', kcal: 200, p: 5, c: 26, f: 8 },
  { n: 'Supplì', kcal: 195, p: 6, c: 25, f: 7.5 },
  { n: 'Parmigiana di melanzane', kcal: 155, p: 6, c: 8, f: 11 },
  { n: 'Cotoletta alla milanese', kcal: 260, p: 20, c: 12, f: 15 },
  { n: 'Orecchiette con cime di rapa', kcal: 155, p: 5.5, c: 24, f: 4 },
  { n: 'Tagliata di manzo', kcal: 200, p: 26, c: 0, f: 10 },
  { n: 'Saltimbocca alla romana', kcal: 210, p: 27, c: 1, f: 11 },
  { n: 'Ossobuco', kcal: 180, p: 22, c: 2, f: 9 },
  { n: 'Vitello tonnato', kcal: 190, p: 20, c: 2, f: 11 },
  { n: 'Focaccia genovese', kcal: 280, p: 7, c: 45, f: 8 },
  { n: 'Farinata di ceci', kcal: 190, p: 6, c: 20, f: 9 },
  { n: 'Panzerotti fritti', kcal: 310, p: 9, c: 32, f: 16 },
  { n: 'Piadina farcita', kcal: 260, p: 9, c: 32, f: 11 },
  { n: 'Bruschetta al pomodoro', kcal: 165, p: 4, c: 24, f: 6 },
  { n: 'Caprese (mozzarella e pomodoro)', kcal: 180, p: 11, c: 3, f: 14 },
  { n: 'Focaccia pugliese', kcal: 265, p: 6.5, c: 40, f: 8.5 },

  { n: 'Panna cotta', kcal: 210, p: 3, c: 18, f: 14 },
  { n: 'Tiramisù', kcal: 290, p: 5, c: 27, f: 18 },
  { n: 'Torta al cioccolato', kcal: 370, p: 5, c: 45, f: 19 },
  { n: 'Budino', kcal: 130, p: 3, c: 20, f: 4 },
  { n: 'Cheesecake', kcal: 320, p: 5, c: 30, f: 21 },
  { n: 'Ciambellone', kcal: 350, p: 6, c: 52, f: 13 },
  { n: 'Yogurt alla frutta', kcal: 95, p: 3.5, c: 15, f: 2.5 },
  { n: 'Yogurt bianco intero', kcal: 66, p: 3.5, c: 4.5, f: 3.8 },
  { n: 'Frutta secca mista', kcal: 570, p: 18, c: 20, f: 48 },
  { n: 'Barretta ai cereali', kcal: 390, p: 7, c: 68, f: 10 },

  { n: 'Chicken nuggets', kcal: 290, p: 15, c: 18, f: 18 },
  { n: 'Falafel', kcal: 330, p: 13, c: 32, f: 18 },
  { n: 'Burrito', kcal: 220, p: 9, c: 28, f: 8 },
  { n: 'Nachos con formaggio', kcal: 330, p: 8, c: 36, f: 17 },
  { n: 'Poke bowl (salmone e riso)', kcal: 140, p: 8, c: 18, f: 4 },
  { n: 'Onion rings', kcal: 300, p: 4, c: 35, f: 16 },
  { n: 'Club sandwich', kcal: 240, p: 12, c: 22, f: 11 },

  { n: 'Cavolo nero (kale)', kcal: 49, p: 4.3, c: 9, f: 0.9 },
  { n: 'Cavolo rosso', kcal: 31, p: 1.4, c: 7.4, f: 0.2 },
  { n: 'Bietole', kcal: 19, p: 1.8, c: 3.7, f: 0.2 },
  { n: 'Germogli di soia', kcal: 30, p: 3, c: 5, f: 0.5 },
  { n: 'Germogli misti', kcal: 25, p: 2.5, c: 4, f: 0.4 },
  { n: 'Carciofi', kcal: 47, p: 3.3, c: 10, f: 0.2 },
  { n: 'Rapa', kcal: 28, p: 0.9, c: 6.4, f: 0.1 },
  { n: 'Rapanelli', kcal: 16, p: 0.7, c: 3.4, f: 0.1 },
  { n: 'Cicoria', kcal: 23, p: 1.7, c: 4.7, f: 0.3 },
  { n: 'Songino (valeriana)', kcal: 21, p: 2, c: 3.6, f: 0.4 },

  { n: 'Grano saraceno (crudo)', kcal: 343, p: 13, c: 72, f: 3.4 },
  { n: 'Amaranto (crudo)', kcal: 371, p: 14, c: 65, f: 7 },
  { n: 'Miglio (crudo)', kcal: 378, p: 11, c: 73, f: 4.2 },

  { n: 'Alga nori', kcal: 35, p: 5.8, c: 5.1, f: 0.3 },
  { n: 'Alga wakame', kcal: 45, p: 3, c: 9, f: 0.6 },
  { n: 'Semi di canapa', kcal: 553, p: 31, c: 8.7, f: 49 },
  { n: 'Semi di sesamo', kcal: 573, p: 18, c: 23, f: 50 },
  { n: 'Olio di semi di lino', kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Olio di noci', kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Curcuma in polvere', kcal: 354, p: 8, c: 65, f: 10 },
  { n: 'Zenzero fresco', kcal: 80, p: 1.8, c: 18, f: 0.8 },

  { n: 'Lenticchie rosse (cotte)', kcal: 100, p: 7.6, c: 17, f: 0.4 },
  { n: 'Ceci neri (cotti)', kcal: 160, p: 9, c: 26, f: 2.5 },
  { n: 'Fagioli borlotti (cotti)', kcal: 130, p: 8.7, c: 22, f: 0.5 },
  { n: 'Fagioli cannellini (cotti)', kcal: 127, p: 9, c: 21, f: 0.4 },
  { n: 'Fagioli azuki (cotti)', kcal: 128, p: 7.5, c: 25, f: 0.1 },
  { n: 'Piselli spezzati (cotti)', kcal: 118, p: 8.3, c: 21, f: 0.4 },

  { n: 'Yogurt greco 0% grassi', kcal: 59, p: 10, c: 3.6, f: 0.4 },
  { n: 'Skyr', kcal: 63, p: 11, c: 4, f: 0.2 },
  { n: 'Kefir di latte magro', kcal: 35, p: 3.3, c: 4, f: 0.5 },
  { n: 'Kombucha', kcal: 30, p: 0, c: 7, f: 0 },
  { n: 'Crauti', kcal: 19, p: 0.9, c: 4.3, f: 0.1 },
  { n: 'Kimchi', kcal: 23, p: 1.1, c: 2.4, f: 0.5 },
  { n: 'Miso', kcal: 199, p: 12, c: 26, f: 6 },
  { n: 'Aceto di mele', kcal: 21, p: 0, c: 0.9, f: 0 },
  { n: 'Tè verde (senza zucchero)', kcal: 1, p: 0, c: 0.3, f: 0 },
  { n: 'Acqua di cocco', kcal: 19, p: 0.7, c: 3.7, f: 0.2 },

  { n: 'Mirtilli rossi freschi (cranberry)', kcal: 46, p: 0.4, c: 12, f: 0.1 },
  { n: 'Melograno (semi)', kcal: 83, p: 1.7, c: 19, f: 1.2 },
  { n: 'Papaya', kcal: 43, p: 0.5, c: 11, f: 0.3 },

  { n: 'Noci pecan', kcal: 691, p: 9, c: 14, f: 72 },
  { n: 'Noci macadamia', kcal: 718, p: 7.9, c: 14, f: 76 },
  { n: 'Noci del Brasile', kcal: 656, p: 14, c: 12, f: 66 },

  { n: 'Bresaola di tacchino', kcal: 108, p: 24, c: 0, f: 1 },
  { n: 'Uova di quaglia', kcal: 158, p: 13, c: 0.4, f: 11 },
  { n: 'Latte di cocco', kcal: 230, p: 2.3, c: 5.5, f: 24 },
  { n: 'Yogurt di soia', kcal: 43, p: 3.3, c: 3, f: 2 },
  { n: 'Latte di riso', kcal: 47, p: 0.3, c: 9.2, f: 1 },
];

function todayStr() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
}

function fmtDate(s) {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

function ScannerModal({ onResult, onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const [status, setStatus] = useState('start');
  const [manualCode, setManualCode] = useState('');
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          setStatus('scanning');
          scanLoop(cancelled);
        }
      } catch (e) {
        if (!cancelled) {
          setStatus('error');
          setShowManual(true);
        }
      }
    };

    const scanLoop = (cancelledRef) => {
      const tick = async () => {
        if (cancelledRef) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0);
        try {
          if ('BarcodeDetector' in window) {
            const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
            const codes = await detector.detect(canvas);
            if (codes.length > 0) {
              cancelled = true;
              stopCamera();
              await lookupBarcode(codes[0].rawValue);
              return;
            }
          }
        } catch {}
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };

    start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  const lookupBarcode = async (barcode) => {
    setStatus('loading');
    try {
      const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`);
      const data = await res.json();
      if (data.status === 1 && data.product) {
        const pr = data.product;
        const n = pr.nutriments || {};
        const kcal = Math.round(n['energy-kcal_100g'] || n['energy-kcal'] || (n['energy_100g'] ? n['energy_100g'] / 4.184 : 0));
        onResult({
          n: (pr.product_name_it || pr.product_name || 'Prodotto scannerizzato').trim(),
          kcal,
          p: Math.round((n.proteins_100g || 0) * 10) / 10,
          c: Math.round((n.carbohydrates_100g || 0) * 10) / 10,
          f: Math.round((n.fat_100g || 0) * 10) / 10,
        });
        onClose();
      } else {
        setStatus('notfound');
        setShowManual(true);
      }
    } catch {
      setStatus('notfound');
      setShowManual(true);
    }
  };

  const handleManualLookup = async () => {
    const code = manualCode.trim().replace(/\D/g, '');
    if (code.length < 8) return;
    stopCamera();
    await lookupBarcode(code);
  };

  // Fallback per Safari: input file con fotocamera
  const handleFileInput = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus('loading');
    try {
      const img = document.createElement('img');
      const url = URL.createObjectURL(file);
      img.src = url;
      await new Promise(r => { img.onload = r; });
      const canvas = document.createElement('canvas');
      canvas.width = img.width; canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
        const codes = await detector.detect(canvas);
        if (codes.length > 0) { await lookupBarcode(codes[0].rawValue); return; }
      }
      setStatus('notfound');
      setShowManual(true);
    } catch {
      setStatus('notfound');
      setShowManual(true);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 20000, display: 'flex', flexDirection: 'column', fontFamily: 'Manrope, sans-serif' }}>
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px', background: 'rgba(0,0,0,0.8)', borderBottom: '1px solid #27272a', flexShrink: 0 }}>
        <button onClick={() => { stopCamera(); onClose(); }} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '20px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div>
          <div style={{ color: 'white', fontWeight: 'bold', fontSize: '15px' }}>📷 Scansiona barcode</div>
          <div style={{ color: '#a1a1aa', fontSize: '11px' }}>Inquadra il codice del prodotto</div>
        </div>
      </div>
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden', background: '#000' }}>
        <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
            <div style={{ color: '#fca5a5', fontSize: '14px', textAlign: 'center', lineHeight: 1.5 }}>Prodotto non trovato.<br/>Inserisci il codice manualmente.</div>
          </div>
        )}
      </div>
      {showManual && (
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
export default function DietTracker({ userId, coachId, onClose }) {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [grams, setGrams] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [custom, setCustom] = useState({ name: '', kcal: '', p: '', c: '', f: '' });
  const [showScanner, setShowScanner] = useState(false);
  const [onlineResults, setOnlineResults] = useState([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [targets, setTargets] = useState(null);
  const [coachFoods, setCoachFoods] = useState([]);

  const date = todayStr();

  useEffect(() => {
    supabase.from('nutrition_targets').select('*').eq('athlete_id', userId).maybeSingle()
      .then(({ data }) => setTargets(data || null));
  }, [userId]);

  useEffect(() => {
    if (!coachId) { setCoachFoods([]); return; }
    supabase.from('foods').select('*').eq('coach_id', coachId).then(({ data, error }) => {
      if (error) { console.error('Errore caricamento alimenti del coach:', error); return; }
      setCoachFoods((data || []).map(row => ({
        n: row.name + (row.brand ? ` (${row.brand})` : ''),
        kcal: Number(row.kcal) || 0,
        p: Number(row.protein) || 0,
        c: Number(row.carbs) || 0,
        f: Number(row.fats) || 0,
        fromCoach: true,
      })));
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
}, [date]);

  const loadEntries = async () => {
    setLoading(true);
    const { data } = await supabase.from('food_log').select('*').eq('user_id', userId).eq('log_date', date).order('created_at', { ascending: true });
    setEntries(data || []);
    setLoading(false);
  };

  const totals = useMemo(() => entries.reduce((a, e) => ({
    kcal: a.kcal + Number(e.kcal), p: a.p + Number(e.protein), c: a.c + Number(e.carbs), f: a.f + Number(e.fat),
  }), { kcal: 0, p: 0, c: 0, f: 0 }), [entries]);

const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const coachMatches = coachFoods.filter(food => food.n.toLowerCase().includes(q));
    const genericMatches = FOODS.filter(food => food.n.toLowerCase().includes(q));
    return [...coachMatches, ...genericMatches].slice(0, 8);
  }, [query, coachFoods]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) { setOnlineResults([]); setSearchingOnline(false); return; }
    let cancelled = false;
    setSearchingOnline(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=8&lc=it&fields=product_name,product_name_it,nutriments`);
        const data = await res.json();
        if (cancelled) return;
        const products = (data.products || [])
          .map(pr => {
            const n = pr.nutriments || {};
            const name = (pr.product_name_it || pr.product_name || '').trim();
            const kcal = Math.round(n['energy-kcal_100g'] || n['energy-kcal'] || (n['energy_100g'] ? n['energy_100g'] / 4.184 : 0));
            if (!name || !kcal) return null;
            return {
              n: name,
              kcal,
              p: Math.round((n.proteins_100g || 0) * 10) / 10,
              c: Math.round((n.carbohydrates_100g || 0) * 10) / 10,
              f: Math.round((n.fat_100g || 0) * 10) / 10,
              online: true,
            };
          })
          .filter(Boolean)
          .slice(0, 8 - filtered.length);
        setOnlineResults(products);
      } catch {
        if (!cancelled) setOnlineResults([]);
      } finally {
        if (!cancelled) setSearchingOnline(false);
      }
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, filtered.length]);

  const combinedResults = useMemo(() => {
    const seen = new Set(filtered.map(f => f.n.toLowerCase()));
    const onlineDedup = onlineResults.filter(f => !seen.has(f.n.toLowerCase()));
    return [...filtered, ...onlineDedup].slice(0, 8);
  }, [filtered, onlineResults]);

  const preview = useMemo(() => {
    if (!selected || !grams) return null;
    const g = parseFloat(grams);
    if (!g || g <= 0) return null;
    const r = g / 100;
    return { kcal: Math.round(selected.kcal * r), p: Math.round(selected.p * r * 10) / 10, c: Math.round(selected.c * r * 10) / 10, f: Math.round(selected.f * r * 10) / 10 };
  }, [selected, grams]);

  const handleScanResult = (food) => {
    setSelected(food);
    setGrams('100');
    setQuery(food.n);
    setShowCustom(false);
    setShowScanner(false);
  };

  const addEntry = async () => {
    if (!selected || !preview) return;
    setSaving(true);
    await supabase.from('food_log').insert({ user_id: userId, log_date: date, food_name: selected.n + (grams ? ' (' + grams + 'g)' : ''), grams: parseFloat(grams) || 0, kcal: preview.kcal, protein: preview.p, carbs: preview.c, fat: preview.f });
    setSelected(null); setGrams(''); setQuery(''); setSaving(false);
    loadEntries();
  };

  const addCustom = async () => {
    const k = parseFloat(custom.kcal) || 0;
    if (!custom.name.trim() || k <= 0) return;
    setSaving(true);
    await supabase.from('food_log').insert({ user_id: userId, log_date: date, food_name: custom.name.trim(), grams: 0, kcal: k, protein: parseFloat(custom.p) || 0, carbs: parseFloat(custom.c) || 0, fat: parseFloat(custom.f) || 0 });
    setCustom({ name: '', kcal: '', p: '', c: '', f: '' });
    setShowCustom(false); setSaving(false);
    loadEntries();
  };

  const deleteEntry = async (id) => {
    await supabase.from('food_log').delete().eq('id', id);
    loadEntries();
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
      {showScanner && <ScannerModal onResult={handleScanResult} onClose={() => setShowScanner(false)} />}
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '18px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '16px', fontWeight: 'bold', letterSpacing: '0.05em' }}>🍎 LA MIA DIETA</div>
          <div style={{ fontSize: '11px', color: '#a1a1aa' }}>Oggi · {fmtDate(date)}</div>
        </div>
      </div>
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
        </div>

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
            <div style={{ fontSize: '10px', color: '#52525b', marginBottom: '10px' }}>📷 Premi per scansionare il barcode di un prodotto</div>
            {combinedResults.length > 0 && !selected && (
              <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {combinedResults.map((food, i) => (
                  <button key={i} onClick={() => { setSelected(food); setGrams(''); }} style={{ textAlign: 'left', background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', color: 'white', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '14px' }}>{food.fromCoach ? '⭐ ' : food.online ? '🌐 ' : ''}{food.n}</span>
                    <span style={{ fontSize: '11px', color: '#71717a' }}>{food.kcal} kcal/100g</span>
                  </button>
                ))}
              </div>
            )}
            {searchingOnline && (
              <div style={{ fontSize: '11px', color: '#52525b', padding: '6px 4px' }}>🔍 Cerco anche online...</div>
            )}
            {query.trim() && combinedResults.length === 0 && !selected && !searchingOnline && (
              <div style={{ fontSize: '12px', color: '#71717a', padding: '8px' }}>Nessun cibo trovato. Usa "Cibo non in lista" qui sotto 👇</div>
            )}
            {selected && (
              <div style={{ marginTop: '10px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '16px' }}>
                <div style={{ fontSize: '15px', fontWeight: 'bold', marginBottom: '4px' }}>{selected.n}</div>
                <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '12px' }}>{selected.kcal} kcal · P {selected.p}g · C {selected.c}g · G {selected.f}g per 100g</div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px' }}>
                  <input type="number" value={grams} onChange={e => setGrams(e.target.value)} placeholder="Grammi" autoFocus style={{ ...inputStyle, flex: 1 }} />
                  <span style={{ fontSize: '13px', color: '#a1a1aa' }}>g</span>
                </div>
                {preview && (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', fontSize: '13px', background: '#0f0f12', borderRadius: '8px', padding: '10px' }}>
                    <span style={{ color: '#ef4444', fontWeight: 'bold' }}>{preview.kcal} kcal</span>
                    <span style={{ color: '#71717a' }}>·</span>
                    <span style={{ color: '#ef4444' }}>P {preview.p}g</span>
                    <span style={{ color: '#3b82f6' }}>C {preview.c}g</span>
                    <span style={{ color: '#f59e0b' }}>G {preview.f}g</span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => { setSelected(null); setGrams(''); setQuery(''); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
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
              <input type="number" value={custom.kcal} onChange={e => setCustom({ ...custom, kcal: e.target.value })} placeholder="Calorie (kcal)" style={inputStyle} />
              <div style={{ display: 'flex', gap: '8px' }}>
                <input type="number" value={custom.p} onChange={e => setCustom({ ...custom, p: e.target.value })} placeholder="Proteine g" style={inputStyle} />
                <input type="number" value={custom.c} onChange={e => setCustom({ ...custom, c: e.target.value })} placeholder="Carbo g" style={inputStyle} />
                <input type="number" value={custom.f} onChange={e => setCustom({ ...custom, f: e.target.value })} placeholder="Grassi g" style={inputStyle} />
              </div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <button onClick={() => { setShowCustom(false); setCustom({ name: '', kcal: '', p: '', c: '', f: '' }); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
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
