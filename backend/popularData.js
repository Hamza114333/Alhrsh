/**
 * Official Popular Pipes Group Price Lists extracted from the 9 company rate-list PDFs:
 * 1. PPRC 08-09-2026.pdf (Effective: 2026-09-08)
 * 2. CONDUIT 28-09-2026.pdf (Effective: 2026-09-28)
 * 3. duct rate list 28-09-2026.pdf (Effective: 2026-09-28)
 * 4. Popular UPVC Pipes Class O (Meduim) & SDR 2241 28-09-2026.pdf (Effective: 2026-09-28)
 * 5. SCH.40 & Medium Fittings 28-09-2026.pdf (Effective: 2026-09-28)
 * 6. WATER CLASS 28-09-2026.pdf (Effective: 2026-09-28)
 * 7. SOCKET & END PLUG 28-09-2026.pdf (Effective: 2026-09-28)
 * 8. 1329 STD 28-09-2026 Corporate List.pdf (Effective: 2026-09-28)
 * 9. SOLVENT RATE 05-10-2026.pdf (Effective: 2026-10-05)
 */

import { ensureSharedUpcs } from './universalCatalogData.js';

function sanitizeSkuPart(value) {
  return String(value)
    .toUpperCase()
    .replace(/"/g, 'IN')
    .replace(/\//g, '_')
    .replace(/\*/g, '-')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function makeItem({ sku, name, categoryKey, size, spec, unit, price, upcCode = null }) {
  return { sku, name, categoryKey, size, spec, unit, price, upcCode };
}

function buildPopularPprcItems() {
  const items = [];

  // Pipe (4 Meter) - priced per Meter (Rs./MTR)
  const pipeRows = [
    ['20mm', { 'PN-16': 237, 'PN-20': 324, 'PN-25': 379 }],
    ['25mm', { 'PN-16': 365, 'PN-20': 477, 'PN-25': 587 }],
    ['32mm', { 'PN-16': 587, 'PN-20': 796, 'PN-25': 953 }],
    ['40mm', { 'PN-16': 1033, 'PN-20': 1204, 'PN-25': 1484 }],
    ['50mm', { 'PN-16': 1647, 'PN-20': 1913, 'PN-25': 2315 }],
    ['63mm', { 'PN-16': 2593, 'PN-20': 3142, 'PN-25': 3653 }],
    ['75mm', { 'PN-16': 3827, 'PN-20': 4419 }],
    ['90mm', { 'PN-16': 5474, 'PN-20': 6520 }],
    ['110mm', { 'PN-16': 8185, 'PN-20': 9310 }],
  ];
  for (const [size, classes] of pipeRows) {
    for (const [pn, price] of Object.entries(classes)) {
      items.push(
        makeItem({
          sku: `POP-PPRC-PIPE-${sanitizeSkuPart(size)}-${sanitizeSkuPart(pn)}`,
          name: `Popular PPRC Pipe ${size} ${pn} (Per Mtr)`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${pn} PPR-100 Pipe (4m Length, Rate/Mtr)`,
          unit: 'Mtr',
          price,
        })
      );
    }
  }

  // Main PPRC Fittings
  const mainFittings = [
    ['PPRC Elbow 90°', 'ELB90', 'PPRC 90° Elbow', 'sanitary_pipe', [
      ['25mm', 54.5, 'PPR-ELB90-025'], ['32mm', 93, 'PPR-ELB90-032'], ['40mm', 160, 'PPR-ELB90-040'], ['50mm', 361, 'PPR-ELB90-050'],
      ['63mm', 695, 'PPR-ELB90-063'], ['75mm', 1341, 'PPR-ELB90-075'], ['90mm', 2333, 'PPR-ELB90-090'], ['110mm', 4797, 'PPR-ELB90-110'],
    ]],
    ['PPRC Elbow 45°', 'ELB45', 'PPRC 45° Elbow', 'sanitary_pipe', [
      ['25mm', 52.5, 'PPR-ELB45-025'], ['32mm', 91, 'PPR-ELB45-032'], ['40mm', 154, 'PPR-ELB45-040'], ['50mm', 355],
      ['63mm', 667], ['75mm', 1001], ['90mm', 1706], ['110mm', 3144],
    ]],
    ['PPRC Socket', 'SOC', 'PPRC Fusion Socket', 'sanitary_pipe', [
      ['25mm', 38.5, 'PPR-SOC-025'], ['32mm', 64.5, 'PPR-SOC-032'], ['40mm', 111, 'PPR-SOC-040'], ['50mm', 256, 'PPR-SOC-050'],
      ['63mm', 422, 'PPR-SOC-063'], ['75mm', 506, 'PPR-SOC-075'], ['90mm', 1120, 'PPR-SOC-090'], ['110mm', 2266, 'PPR-SOC-110'],
    ]],
    ['PPRC Tee', 'TEE', 'PPRC Equal Tee', 'sanitary_pipe', [
      ['25mm', 71.5, 'PPR-TEE-025'], ['32mm', 139, 'PPR-TEE-032'], ['40mm', 203, 'PPR-TEE-040'], ['50mm', 512, 'PPR-TEE-050'],
      ['63mm', 825, 'PPR-TEE-063'], ['75mm', 1613, 'PPR-TEE-075'], ['90mm', 2718, 'PPR-TEE-090'], ['110mm', 4437, 'PPR-TEE-110'],
    ]],
    ['PPRC Union', 'UNION', 'PPRC Union Joint', 'sanitary_pipe', [
      ['25mm', 289, 'PPR-UNI-025'], ['32mm', 381, 'PPR-UNI-032'], ['40mm', 781, 'PPR-UNI-040'], ['50mm', 1527], ['63mm', 2793],
    ]],
    ['PPRC Spindle Metal', 'SPINDLE', 'PPRC Concealed Spindle Metal', 'sanitary_valve', [
      ['25mm', 1045], ['32mm', 1340], ['40mm', 1628], ['50mm', 4576], ['63mm', 8508], ['75mm', 5854], ['90mm', 8508],
    ]],
    ['PPRC Gate Valve Metal', 'GVALVE', 'PPRC Gate Valve Metal', 'sanitary_valve', [
      ['25mm', 1432, 'PPR-GV-025'], ['32mm', 1936, 'PPR-GV-032'], ['40mm', 2889, 'PPR-GV-040'], ['50mm', 5498, 'PPR-GV-050'],
      ['63mm', 10243, 'PPR-GV-063'], ['75mm', 12633], ['90mm', 14282],
    ]],
    ['PPRC Over Cross', 'OVRCROSS', 'PPRC Over Cross', 'sanitary_pipe', [
      ['25mm', 159.5, 'PPR-CRS-025'], ['32mm', 291, 'PPR-CRS-032'],
    ]],
    ['PPRC Pipe Clamp', 'CLAMP', 'PPRC Pipe Clamp', 'sanitary_pipe', [
      ['25mm', 35.5, 'PPR-CLM-025'], ['32mm', 44, 'PPR-CLM-032'], ['40mm', 53.5, 'PPR-CLM-040'], ['50mm', 70], ['63mm', 72],
    ]],
    ['PPRC Threaded Cap', 'THRCAP', 'PPRC Threaded Test Cap', 'sanitary_pipe', [
      ['20mm', 33.5], ['25mm', 43], ['32mm', 44],
    ]],
    ['PPRC End Cap', 'CAP', 'PPRC Fusion End Cap', 'sanitary_pipe', [
      ['25mm', 43.5, 'PPR-CAP-025'], ['32mm', 62.5, 'PPR-CAP-032'], ['40mm', 109, 'PPR-CAP-040'], ['50mm', 220, 'PPR-CAP-050'],
      ['63mm', 489, 'PPR-CAP-063'], ['75mm', 565], ['90mm', 920], ['110mm', 1547],
    ]],
    ['PPRC Pipe Cross Over', 'CROSSOVR', 'PPRC Pipe Cross Over', 'sanitary_pipe', [
      ['25mm', 233], ['32mm', 390], ['40mm', 609],
    ]],
    ['PPRC Pipe Clamp With Nail', 'CLAMPNAIL', 'PPRC Pipe Clamp With Nail', 'sanitary_pipe', [
      ['25mm (Nail)', 45, 'PPR-CLMN-025'], ['32mm (Nail)', 47, 'PPR-CLMN-032'],
    ]],
    ['PPRC Ball Valve', 'BVALVE', 'PPRC Ball Valve', 'sanitary_valve', [
      ['25mm', 2280], ['32mm', 3120],
    ]],
    ['PPRC Gate Valve Metal Full Bore', 'GVFB', 'PPRC Gate Valve Metal Full Bore', 'sanitary_valve', [
      ['25mm', 2365], ['32mm', 2688],
    ]],
  ];
  for (const [label, code, spec, catKey, entries] of mainFittings) {
    for (const [size, price, upcCode = null] of entries) {
      items.push(
        makeItem({
          sku: `POP-PPRC-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular ${label} ${size}`,
          categoryKey: catKey,
          size,
          spec,
          unit: 'Pcs',
          price,
          upcCode,
        })
      );
    }
  }

  // Threaded Brass Fittings (Elbow FM/M, Socket FM/M, Tee FM/M)
  const threadedFittings = [
    ['PPRC Female Threaded Elbow', 'FELB', 'Female Brass Thread', [
      ['25x1/2"', 361, 'PPR-FELB-25-05'], ['25x3/4"', 412, 'PPR-FELB-25-075'], ['25x1"', 741],
      ['32x1/2"', 426, 'PPR-FELB-32-05'], ['32x3/4"', 566, 'PPR-FELB-32-075'], ['32x1"', 760, 'PPR-FELB-32-10'],
      ['40x1"', 965, 'PPR-FELB-40-10'], ['40x1 1/4"', 1938, 'PPR-FELB-40-125'], ['50x1 1/2"', 2813, 'PPR-FELB-50-15'],
      ['63x2"', 4612, 'PPR-FELB-63-20'], ['75x2 1/2"', 9455], ['90x3"', 11533],
    ]],
    ['PPRC Male Threaded Elbow', 'MELB', 'Male Brass Thread', [
      ['25x1/2"', 487, 'PPR-MELB-25-05'], ['25x3/4"', 619, 'PPR-MELB-25-075'],
      ['32x1/2"', 580, 'PPR-MELB-32-05'], ['32x3/4"', 686, 'PPR-MELB-32-075'], ['32x1"', 918, 'PPR-MELB-32-10'],
      ['40x1 1/4"', 2645, 'PPR-MELB-40-125'], ['50x1 1/2"', 3139, 'PPR-MELB-50-15'], ['63x2"', 5240, 'PPR-MELB-63-20'],
    ]],
    ['PPRC Female Threaded Socket', 'FSOC', 'Female Brass Thread', [
      ['25x1/2"', 336, 'PPR-FSOC-25-05'], ['25x3/4"', 385, 'PPR-FSOC-25-075'], ['25x1"', 679],
      ['32x1/2"', 457, 'PPR-FSOC-32-05'], ['32x3/4"', 533, 'PPR-FSOC-32-075'], ['32x1"', 711, 'PPR-FSOC-32-10'],
      ['40x1"', 736, 'PPR-FSOC-40-10'], ['40x1 1/4"', 1866, 'PPR-FSOC-40-125'], ['50x1 1/2"', 2654, 'PPR-FSOC-50-15'],
      ['63x2"', 4255, 'PPR-FSOC-63-20'], ['75x2 1/2"', 8597], ['90x3"', 10203],
    ]],
    ['PPRC Male Threaded Socket', 'MSOC', 'Male Brass Thread', [
      ['25x1/2"', 465, 'PPR-MSOC-25-05'], ['25x3/4"', 589, 'PPR-MSOC-25-075'],
      ['32x1/2"', 571, 'PPR-MSOC-32-05'], ['32x3/4"', 645, 'PPR-MSOC-32-075'], ['32x1"', 844, 'PPR-MSOC-32-10'],
      ['40x1 1/4"', 2606, 'PPR-MSOC-40-125'], ['50x1 1/2"', 2953, 'PPR-MSOC-50-15'], ['63x2"', 4994, 'PPR-MSOC-63-20'],
      ['75x2 1/2"', 9587], ['90x3"', 12932],
    ]],
    ['PPRC Female Threaded Tee', 'FTEE', 'Female Brass Thread', [
      ['25x1/2"', 380, 'PPR-FTEE-25-05'], ['25x3/4"', 466, 'PPR-FTEE-25-075'],
      ['32x1/2"', 490, 'PPR-FTEE-32-05'], ['32x3/4"', 588, 'PPR-FTEE-32-075'], ['32x1"', 772, 'PPR-FTEE-32-10'],
      ['40x1 1/4"', 2065], ['50x1 1/2"', 2922], ['63x2"', 4739], ['75x2 1/2"', 9717], ['90x3"', 12389],
    ]],
    ['PPRC Male Threaded Tee', 'MTEE', 'Male Brass Thread', [
      ['25x1/2"', 503, 'PPR-MTEE-25-05'], ['25x3/4"', 685, 'PPR-MTEE-25-075'],
      ['32x1/2"', 602, 'PPR-MTEE-32-05'], ['32x3/4"', 783, 'PPR-MTEE-32-075'], ['32x1"', 947, 'PPR-MTEE-32-10'],
      ['40x1 1/4"', 2794], ['50x1 1/2"', 3397], ['63x2"', 6077], ['90x3"', 14886],
    ]],
  ];
  for (const [label, code, spec, entries] of threadedFittings) {
    for (const [size, price, upcCode = null] of entries) {
      items.push(
        makeItem({
          sku: `POP-PPRC-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular ${label} ${size}`,
          categoryKey: 'sanitary_pipe',
          size,
          spec,
          unit: 'Pcs',
          price,
          upcCode,
        })
      );
    }
  }

  // Reducing Elbows, Socket Reducing, Tee Reducing & Special
  const extraReducing = [
    ['Reducing Elbow', 'REDELB', 'PPRC Reducing Elbow', [
      ['25x32mm', 158], ['40x25mm', 171], ['40x32mm', 253], ['50x40mm', 339],
    ]],
    ['Double Elbow Female', 'DBLFELB', 'PPRC Double Female Elbow', [
      ['25x1/2"', 810],
    ]],
    ['Spindle Cap (Metal)', 'SPINCAP', 'Metal Spindle Cap', [
      ['Standard', 132],
    ]],
    ['Reducing Socket', 'REDSOC', 'PPRC Socket Reducing', [
      ['32-25 i', 86], ['32-25 o', 96], ['40-25', 147], ['40-32 i', 143], ['40-32 o', 172],
      ['50-25', 191], ['50-32', 210], ['50-40', 228], ['63-25', 327], ['63-32', 360],
      ['63-40', 340], ['63-50', 406], ['75-25', 505], ['75-32', 513], ['75-40', 507],
      ['75-50', 565], ['75-63', 633], ['90-63', 886], ['90-75', 941],
      ['110-63', 1493], ['110-75', 1520], ['110-90', 1759],
    ]],
    ['Reducing Tee', 'REDTEE', 'PPRC Tee Reducing', [
      ['25-20-25', 90], ['32-25-32', 145, 'PPR-REDTEE-25-32'], ['40-20-40', 196],
      ['40-25-40', 246, 'PPR-REDTEE-25-40'], ['40-32-40', 265, 'PPR-REDTEE-32-40'],
      ['50-25-50', 405, 'PPR-REDTEE-25-50'], ['50-32-50', 469, 'PPR-REDTEE-32-50'],
      ['50-40-50', 508, 'PPR-REDTEE-40-50'], ['63-25-63', 686, 'PPR-REDTEE-25-63'],
      ['63-32-63', 734, 'PPR-REDTEE-32-63'], ['63-40-63', 816], ['63-50-63', 915],
      ['75-40-75', 1069], ['75-50-75', 1200], ['75-63-75', 1386],
    ]],
  ];
  for (const [label, code, spec, entries] of extraReducing) {
    for (const [size, price, upcCode = null] of entries) {
      items.push(
        makeItem({
          sku: `POP-PPRC-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular PPRC ${label} ${size}`,
          categoryKey: 'sanitary_pipe',
          size,
          spec,
          unit: 'Pcs',
          price,
          upcCode,
        })
      );
    }
  }

  return items;
}

function buildPopularConduitItems() {
  const pipes = [
    ['1/2" (10ft)', '0_5', 331, 'ELC-COND-PIP-050-10'],
    ['3/4" (10ft)', '0_75', 450, 'ELC-COND-PIP-075-10'],
    ['1" (10ft)', '1', 617, 'ELC-COND-PIP-100-10'],
    ['1 1/4" (13ft)', '1_25', 1124.5, 'ELC-COND-PIP-125-13'],
    ['1 1/2" (13ft)', '1_5', 1554.8, 'ELC-COND-PIP-150-13'],
    ['2" (13ft)', '2', 2332.2, 'ELC-COND-PIP-200-13'],
    ['3" (13ft)', '3', 3367, null],
    ['4" (13ft)', '4', 4663.1, null],
    ['5" (13ft)', '5', 9066.2, null],
  ].map(([size, skuPart, price, upcCode]) =>
    makeItem({
      sku: `POP-COND-PIPE-${skuPart}`,
      name: `Popular uPVC Electric Conduit Pipe ${size}`,
      categoryKey: 'electrical_conduit',
      size,
      spec: 'PS-1905 & BS-6099 Conduit Pipe (Grey)',
      unit: 'Length',
      price,
      upcCode,
    })
  );

  const fittingGroups = [
    ['Conduit Socket', 'SOC', 'Electric Conduit Socket', [
      ['1/2"', 11.9], ['3/4"', 11], ['1"', 20], ['1 1/4"', 57, 'ELC-COND-SOC-125'],
      ['1 1/2"', 78, 'ELC-COND-SOC-150'], ['2"', 109, 'ELC-COND-SOC-200'], ['3"', 180], ['4"', 272], ['5"', 657],
    ]],
    ['Conduit Bend 90°/45°', 'BEND', 'Electric Conduit Bend', [
      ['1/2"', 22.1, 'ELC-COND-BND-050'], ['3/4"', 36, 'ELC-COND-BND-075'], ['1"', 47, 'ELC-COND-BND-100'], ['1 1/4"', 102, 'ELC-COND-BND-125'],
      ['1 1/2"', 141, 'ELC-COND-BND-150'], ['2"', 222, 'ELC-COND-BND-200'], ['3"', 375, 'ELC-COND-BND-300'], ['4"', 652, 'ELC-COND-BND-400'], ['5"', 1995],
    ]],
    ['Conduit Bend Injection Moulded', 'BNDINJ', 'Injection Moulded Conduit Bend', [
      ['3/4"', 35.9], ['1"', 61],
    ]],
    ['Conduit Bend Long Radius', 'BNDLONG', 'Long Radius Conduit Bend', [
      ['3/4"', 42], ['1"', 57], ['1 1/4"', 156], ['1 1/2"', 225], ['2"', 321],
    ]],
    ['Conduit End Cap (Joint Box)', 'CAP', 'End Cap for Joint Box', [
      ['3/4"', 18], ['1"', 22],
    ]],
    ['Conduit Elbow', 'ELB', 'Electric Conduit Elbow', [
      ['1/2"', 17],
    ]],
    ['Conduit Tee', 'TEE', 'Electric Conduit Tee', [
      ['1/2"', 20],
    ]],
    ['Conduit Clip', 'CLIP', 'Electric Conduit Clip', [
      ['3/4"', 22], ['1"', 31],
    ]],
    ['Conduit Wall Box', 'WBOX', 'Electric Conduit Wall Box', [
      ['Small', 120], ['Large', 185],
    ]],
    ['Conduit Wall Box Open', 'WBOXOPEN', 'Electric Conduit Wall Box Open', [
      ['Small', 91], ['Large', 121],
    ]],
    ['Wall Box Jointer', 'WBJOINTER', 'Wall Box Jointer', [
      ['Small', 13],
    ]],
    ['Conduit Light Box', 'LBOX', 'Electric Conduit Light Box', [
      ['2.5"', 72], ['3" (Small)', 105], ['3" (Large)', 134], ['3" (Large Color)', 160], ['4" (Large)', 170],
    ]],
    ['Light Box Cover', 'LBOXCOV', 'Light Box Cover', [
      ['Small', 28.3],
    ]],
    ['Fan Box (Electric Proof)', 'FBOX', 'Electric Proof Fan Box', [
      ['6"', 460, 'ELC-COND-FBOX-006'],
    ]],
    ['Joint Box Wall (Type 1-1/2")', 'JBWALL', 'Wall Joint Box Type 1-1/2"', [
      ['3/4" (1,2 Way)', 69], ['3/4" (3,4 Way)', 77], ['1" (1,2 Way)', 72], ['1" (3,4 Way)', 83], ['1 1/4"', 219], ['1 1/2"', 338],
    ]],
    ['Joint Box Roof (Type 3")', 'JBROOF', 'Roof Joint Box Type 3"', [
      ['3/4" (1,2 Way)', 107], ['3/4" (3,4 Way)', 114], ['1" (1,2 Way)', 114], ['1" (3,4 Way)', 127], ['1 1/4"', 303], ['1 1/2"', 385],
    ]],
  ];

  const fittings = [];
  for (const [label, code, spec, entries] of fittingGroups) {
    for (const [size, price, upcCode = null] of entries) {
      fittings.push(
        makeItem({
          sku: `POP-COND-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular ${label} ${size}`,
          categoryKey: 'electrical_conduit',
          size,
          spec,
          unit: 'Pcs',
          price,
          upcCode,
        })
      );
    }
  }
  return [...pipes, ...fittings];
}

function buildPopularDuctItems() {
  const rows = [
    ['16 X 16', 'Plain', 432],
    ['16 X 25', 'Plain', 539],
    ['16 X 38', 'Plain', 712],
    ['25 X 25', 'Plain', 712],
    ['25 X 25', 'Slotted', 541],
    ['25 X 38', 'Plain', 1078],
    ['33 X 33', 'Plain', 1132],
    ['40 X 40', 'Plain', 1402],
    ['40 X 40', 'Slotted', 1070],
    ['40 X 60', 'Plain', 1995],
    ['40 X 60', 'Slotted', 1512],
    ['50 X 50', 'Plain', 1887],
    ['60 X 60', 'Plain', 2426],
    ['60 X 60', 'Slotted', 1844],
    ['80 X 80', 'Plain', 4162],
    ['100 X 100', 'Plain', 5896],
  ];
  return rows.map(([size, type, price]) =>
    makeItem({
      sku: `POP-DUCT-${sanitizeSkuPart(size)}-${type.toUpperCase()}`,
      name: `Popular Cable Trunk ${size} (${type})`,
      categoryKey: 'electrical_conduit',
      size,
      spec: `IEC 61084-2-1 ${type} Cable Trunk (${type === 'Plain' ? '3m' : '2m'})`,
      unit: 'Length',
      price,
    })
  );
}

function buildPopularClassOSdrItems() {
  const classORows = [
    ['1 1/2"', 2033.2, null],
    ['2"', 2622.1, 'SAN-PIP-002-MED'],
    ['3"', 4326.4, 'SAN-PIP-003-MED'],
    ['4"', 6358.3, 'SAN-PIP-004-MED'],
    ['5"', 8658, 'SAN-PIP-005-MED'],
    ['6"', 13438.1, 'SAN-PIP-006-MED'],
    ['8"', 19665.1, 'SAN-PIP-008-MED'],
    ['10"', 22614.8, null],
    ['12"', 28514.2, null],
    ['14"', 36380.5, null],
  ].map(([size, price, upcCode]) =>
    makeItem({
      sku: `POP-UPVC-CLSO-${sanitizeSkuPart(size)}`,
      name: `Popular uPVC Pipe ${size} Class O / Medium`,
      categoryKey: 'sanitary_pipe',
      size,
      spec: 'BS-3506 Class O (Medium) Grey & White',
      unit: 'Length',
      price,
      upcCode,
    })
  );

  const sdrRows = [
    ['2"', 'SDR 32.5', 3091.4],
    ['2"', 'SDR 26', 3614],
    ['3"', 'SDR 41', 4712.5],
    ['3"', 'SDR 32.5', 6237.4],
    ['4"', 'SDR 64', 5710.9],
    ['4"', 'SDR 41', 8386.3],
    ['4"', 'SDR 32.5', 10257],
    ['6"', 'SDR 64', 11642.8],
    ['6"', 'SDR 41', 17630.6],
    ['6"', 'SDR 32.5', 22176.7],
    ['8"', 'SDR 64', 19819.8],
    ['8"', 'SDR 41', 29799.9],
    ['10"', 'SDR 64', 29799.9],
    ['10"', 'SDR 41', 46432.1],
    ['12"', 'SDR 64', 42273.4],
    ['12"', 'SDR 41', 64034.1],
  ].map(([size, sdr, price]) =>
    makeItem({
      sku: `POP-UPVC-${sanitizeSkuPart(sdr)}-${sanitizeSkuPart(size)}`,
      name: `Popular uPVC Pipe ${size} ${sdr} White`,
      categoryKey: 'sanitary_pipe',
      size,
      spec: `ASTM D-2241 ${sdr} White`,
      unit: 'Length',
      price,
    })
  );

  return [...classORows, ...sdrRows];
}

function buildPopularSch40FittingsItems() {
  const groups = [
    ['Elbow 45°', 'ELB45', 'Sch.40 / Medium 45° Elbow', [
      ['2"', 182, 'SAN-ELB-045-002'], ['3"', 463, 'SAN-ELB-045-003'], ['4"', 717, 'SAN-ELB-045-004'], ['6"', 2156, 'SAN-ELB-045-006'],
    ]],
    ['Elbow 90°', 'ELB90', 'Sch.40 / Medium 90° Elbow', [
      ['3/4"', 62], ['1"', 97], ['1 1/4"', 147, 'SAN-ELB-090-0125'], ['1 1/2"', 186, 'SAN-ELB-090-015'],
      ['2"', 277, 'SAN-ELB-090-002'], ['3"', 548, 'SAN-ELB-090-003'], ['3" M/F', 407, 'SAN-MFELB-003'],
      ['4"', 894, 'SAN-ELB-090-004'], ['4" M/F', 664, 'SAN-MFELB-004'], ['6"', 2530, 'SAN-ELB-090-006'],
    ]],
    ['Socket', 'SOC', 'Sch.40 / Medium Socket', [
      ['3/4"', 43], ['1"', 66], ['1 1/4"', 93, 'SAN-SOC-0125'], ['1 1/2"', 115, 'SAN-SOC-015'],
      ['2"', 156, 'SAN-SOC-002'], ['3"', 377, 'SAN-SOC-003'], ['4"', 514, 'SAN-SOC-004'], ['6"', 1584],
    ]],
    ['Tee', 'TEE', 'Sch.40 / Medium Equal Tee', [
      ['1"', 110], ['1 1/4"', 199, 'SAN-TEE-0125'], ['1 1/2"', 230, 'SAN-TEE-015'],
      ['2"', 355, 'SAN-TEE-002'], ['3"', 792, 'SAN-TEE-003'], ['3" M/F', 571, 'SAN-MFTEE-003'],
      ['4"', 1312, 'SAN-TEE-004'], ['4" M/F', 895, 'SAN-MFTEE-004'], ['6"', 3809, 'SAN-TEE-006'],
    ]],
    ['Yee', 'YEE', 'Sch.40 / Medium Yee', [
      ['2"', 648], ['3"', 1017, 'SAN-YEE-003'], ['4"', 1558, 'SAN-YEE-004'], ['6"', 4392],
    ]],
    ['Plug Elbow', 'PLGELB', 'Sch.40 / Medium Plug Elbow', [
      ['3"', 862, 'SAN-PLGELB-003'], ['3" M/F', 597], ['4"', 1298, 'SAN-PLGELB-004'], ['4" M/F', 915],
    ]],
    ['Plug Tee', 'PLGTEE', 'Sch.40 / Medium Plug Tee', [
      ['3"', 1071, 'SAN-PLGTEE-003'], ['3" M/F', 758], ['4"', 1718, 'SAN-PLGTEE-004'], ['4" M/F', 1164],
    ]],
    ['Plug Socket', 'PLGSOC', 'Sch.40 / Medium Plug Socket', [
      ['3"', 778], ['4"', 1302],
    ]],
    ['Plug Cap', 'PLGCAP', 'Sch.40 / Medium Plug Cap', [
      ['3"', 235], ['4"', 299],
    ]],
    ['End Cap', 'CAP', 'Sch.40 / Medium End Cap', [
      ['1 1/4"', 93], ['1 1/2"', 110], ['2"', 116, 'SAN-CAP-002'], ['3"', 225, 'SAN-CAP-003'], ['4"', 276, 'SAN-CAP-004'], ['6"', 1311],
    ]],
    ['Cross Tee', 'CRSTEE', 'Sch.40 / Medium Cross Tee', [
      ['3"', 1476], ['4"', 2142],
    ]],
    ['Clean Out', 'CLNOUT', 'Sch.40 / Medium Clean Out', [
      ['3"', 583], ['4"', 739],
    ]],
    ['Clean Out Cap', 'CLNCAP', 'Sch.40 / Medium Clean Out Cap', [
      ['3"', 234], ['4"', 323],
    ]],
    ['Vent Cowel', 'VENT', 'Sch.40 / Medium Vent Cowel', [
      ['2"', 148, 'SAN-VENT-002'], ['3"', 191, 'SAN-VENT-003'], ['4"', 231, 'SAN-VENT-004'],
    ]],
    ['Clip', 'CLIP', 'uPVC Pipe Clip', [
      ['2"', 65], ['3"', 120], ['4"', 308],
    ]],
    ['Bend Medium Gray 90°/45°', 'BNDGRY', 'Medium Gray Bend 90°/45°', [
      ['3"', 501], ['4"', 827], ['6"', 3753], ['8"', 12447],
    ]],
    ['Socket Medium Gray', 'SOCGRY', 'Medium Gray Socket', [
      ['3"', 226], ['4"', 344], ['6"', 1050], ['8"', 2249],
    ]],
    ['Toptile', 'TOPTILE', 'Floor Trap Toptile', [
      ['6"', 314],
    ]],
    ['Reducing Yee', 'REDYEE', 'uPVC Reducing Yee', [
      ['3"x4"', 1341, 'SAN-REDYEE-034'],
    ]],
    ['Reducing Elbow', 'REDELB', 'uPVC Reducing Elbow', [
      ['3"x4"', 840, 'SAN-REDELB-034'],
    ]],
    ['Reducing Plug Tee', 'REDPLGTEE', 'uPVC Reducing Plug Tee', [
      ['3"x4"', 1535],
    ]],
    ['Reducing Bush', 'REDBUSH', 'uPVC Reducing Bush', [
      ['2"x4"', 248], ['3"x4"', 273, 'SAN-REDBUSH-034'], ['3"x2"', 272], ['6"x4"', 1271],
    ]],
    ['Reducing Socket', 'REDSOC', 'uPVC Reducing Socket', [
      ['2"x4"', 427, 'SAN-SOCRED-024'], ['3"x4"', 494, 'SAN-RED-043'], ['3"x2"', 405], ['6"x4"', 1515],
    ]],
    ['Reducing Tee', 'REDTEE', 'uPVC Reducing Tee', [
      ['3"x4"', 995], ['3"x2"', 703], ['4"x2"', 1195],
    ]],
    ['Floor Trap (Without Toptile)', 'FLTRAP', 'Floor Trap Without Toptile', [
      ['5"x3"', 1032], ['4"x3"x2"x1-1/2"', 899], ['4"x3"x2"', 925],
    ]],
    ['Floor Trap Shutter', 'FTSHUTTER', 'Floor Trap Shutter', [
      ['5"x3"', 181],
    ]],
    ['P-Trap', 'PTRAP', 'uPVC P-Trap', [
      ['3"', 1202, 'SAN-TRP-003'], ['3" Single', 614], ['4"', 1766, 'SAN-TRP-004'], ['4" Single', 1410, 'SAN-TRP-004-SGL'],
    ]],
  ];

  const items = [];
  for (const [label, code, spec, entries] of groups) {
    for (const [size, price, upcCode = null] of entries) {
      items.push(
        makeItem({
          sku: `POP-SCH40-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular uPVC ${label} ${size}`,
          categoryKey: 'sanitary_pipe',
          size,
          spec,
          unit: 'Pcs',
          price,
          upcCode,
        })
      );
    }
  }
  return items;
}

function buildPopularWaterClassItems() {
  const classes = [
    ['Class-B', 'CLB', '6 Bar PS-3051/BS-3505', [
      ['3"', 6448, 758, 427, 'SAN-PIP-003-CLB'],
      ['4"', 9698, 1425, 726, 'SAN-PIP-004-10F'],
      ['5"', 13585, 3270, 1072, 'SAN-PIP-005-CLB'],
      ['6"', 18707, 5629, 1547, 'SAN-PIP-006-CLB'],
      ['8"', 29783, 15173, 3147, 'SAN-PIP-008-CLB'],
      ['10"', 45708, 43839, 7392, null],
      ['12"', 63999, 66970, 11940, null],
      ['14"', 76869, 146820, 23305, null],
    ]],
    ['Class-C', 'CLC', '9 Bar PS-3051/BS-3505', [
      ['2"', 3601, 335, 176, 'SAN-PIP-002-CLC'],
      ['2 1/2"', 5551, 654, 336, null],
      ['3"', 7761, 1038, 514, 'SAN-PIP-003-CLC'],
      ['4"', 12883, 2365, 947, 'SAN-PIP-004-CLC'],
      ['5"', 19396, 5278, 1658, 'SAN-PIP-005-CLC'],
      ['6"', 27703, 10423, 2771, 'SAN-PIP-006-CLC'],
      ['8"', 42939, 28303, 5063, 'SAN-PIP-008-CLC'],
      ['10"', 66482, 62970, 10759, null],
      ['12"', 93496, 88716, 16853, null],
      ['14"', 112190, 185635, 29191, null],
    ]],
    ['Class-D', 'CLD', '12 Bar PS-3051/BS-3505', [
      ['1 1/4"', 2327, 213, 110, 'SAN-PIP-0125-CLD'],
      ['1 1/2"', 2912, 277, 153, 'SAN-PIP-015-CLD'],
      ['2"', 4576, 494, 232, 'SAN-PIP-002-CLD'],
      ['2 1/2"', 6799, 1121, 445, null],
      ['3"', 10114, 2061, 680, 'SAN-PIP-003-CLD'],
      ['4"', 16900, 3674, 1266, 'SAN-PIP-004-CLD'],
      ['5"', 25207, 8540, 2783, 'SAN-PIP-005-CLD'],
      ['6"', 36426, 19180, 3582, 'SAN-PIP-006-CLD'],
      ['8"', 55679, 52322, 7236, 'SAN-PIP-008-CLD'],
      ['10"', 86567, 76509, 15165, null],
      ['12"', 121472, 184422, 24442, null],
      ['14"', 146822, 223758, 36011, null],
    ]],
    ['Class-E', 'CLE', '15 Bar PS-3051/BS-3505', [
      ['1/2"', 859.3, 85, 48, null],
      ['3/4"', 1248, 112, 60, null],
      ['1"', 1807, 166, 92, null],
      ['1 1/4"', 2782, 259, 145, null],
      ['1 1/2"', 3601, 335, 194, null],
      ['2"', 5681, 686, 336, 'SAN-PIP-002-CLE'],
      ['2 1/2"', 8593, 1830, 662, null],
      ['3"', 12337, 2769, 977, 'SAN-PIP-003-CLE'],
      ['4"', 20371, 6171, 1708, 'SAN-PIP-004-CLE'],
      ['5"', 30888, 12269, 2796, 'SAN-PIP-005-CLE'],
      ['6"', 44044, 36012, 5104, 'SAN-PIP-006-CLE'],
      ['8"', 67600, 61775, 9603, 'SAN-PIP-008-CLE'],
      ['10"', 104572, 94256, 18436, null],
      ['12"', 148200, 218148, 30995, null],
      ['14"', 178672, 241444, 60234, null],
    ]],
  ];

  const items = [];
  for (const [clsName, clsCode, spec, rows] of classes) {
    for (const [size, pipePrice, bendPrice, sockPrice, pipeUpc] of rows) {
      const sz = sanitizeSkuPart(size);
      items.push(
        makeItem({
          sku: `POP-WC-${clsCode}-PIPE-${sz}`,
          name: `Popular uPVC Pipe ${size} (${clsName})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${clsName} ${spec} Pressure Pipe`,
          unit: 'Length',
          price: pipePrice,
          upcCode: pipeUpc,
        }),
        makeItem({
          sku: `POP-WC-${clsCode}-BEND-${sz}`,
          name: `Popular uPVC Pressure Bend ${size} (${clsName})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${clsName} 90°/45° Pressure Bend`,
          unit: 'Pcs',
          price: bendPrice,
        }),
        makeItem({
          sku: `POP-WC-${clsCode}-SOC-${sz}`,
          name: `Popular uPVC Pressure Socket ${size} (${clsName})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${clsName} Pressure Socket`,
          unit: 'Pcs',
          price: sockPrice,
        })
      );
    }
  }
  return items;
}

function buildPopularSocketEndPlugItems() {
  const reducingSockets = [
    ['1/2" x 3/4"', { 'E-Class': 79 }],
    ['3/4" x 1"', { 'E-Class': 128 }],
    ['1" x 1-1/4"', { 'E-Class': 166 }],
    ['1" x 2"', { 'E-Class': 242 }],
    ['1-1/4" x 1-1/2"', { 'D-Class': 202, 'E-Class': 231 }],
    ['1-1/4" x 2"', { 'D-Class': 202, 'E-Class': 265 }],
    ['1-1/2" x 2"', { 'D-Class': 233, 'E-Class': 290 }],
    ['2" x 3"', { 'C-Class': 330, 'D-Class': 454, 'E-Class': 637 }],
    ['2" x 4"', { 'C-Class': 510, 'D-Class': 726 }],
    ['3" x 4"', { 'B-Class': 465, 'C-Class': 641, 'D-Class': 926, 'E-Class': 1259 }],
    ['3" x 5"', { 'B-Class': 869, 'C-Class': 1155, 'D-Class': 1611 }],
    ['4" x 5"', { 'B-Class': 857, 'C-Class': 1256, 'D-Class': 1755, 'E-Class': 2285 }],
    ['4" x 6"', { 'B-Class': 1281, 'C-Class': 1801, 'D-Class': 1967 }],
    ['5" x 6"', { 'B-Class': 1464, 'C-Class': 2106, 'D-Class': 3006, 'E-Class': 3858 }],
    ['6" x 7"', { 'B-Class': 2260, 'C-Class': 3113, 'D-Class': 4517, 'E-Class': 5629 }],
    ['6" x 8"', { 'B-Class': 3757, 'C-Class': 5387, 'D-Class': 8676, 'E-Class': 9426 }],
    ['7" x 8"', { 'B-Class': 3401, 'C-Class': 4583, 'D-Class': 7055, 'E-Class': 8689 }],
    ['8" x 10"', { 'B-Class': 6521, 'C-Class': 8165, 'D-Class': 12152, 'E-Class': 20793 }],
    ['10" x 12"', { 'B-Class': 10377, 'C-Class': 14045, 'D-Class': 23172, 'E-Class': 37350 }],
  ];

  const endPlugs = [
    ['2"', { 'D-Class': 377, 'E-Class': 363 }],
    ['3"', { 'B-Class': 521, 'C-Class': 523, 'D-Class': 843, 'E-Class': 812 }],
    ['4"', { 'B-Class': 668, 'C-Class': 1134, 'D-Class': 1467, 'E-Class': 1611 }],
    ['5"', { 'B-Class': 1273, 'C-Class': 1794, 'D-Class': 2333, 'E-Class': 2725 }],
    ['6"', { 'B-Class': 1668, 'C-Class': 2716, 'D-Class': 3525, 'E-Class': 4458 }],
    ['7"', { 'B-Class': 2648, 'C-Class': 3962, 'D-Class': 5256, 'E-Class': 7393 }],
    ['8"', { 'B-Class': 3319, 'C-Class': 4953, 'D-Class': 7247, 'E-Class': 8901 }],
    ['10"', { 'B-Class': 7182, 'C-Class': 11907, 'D-Class': 15600, 'E-Class': 21995 }],
    ['12"', { 'B-Class': 11983, 'C-Class': 19359, 'D-Class': 20811, 'E-Class': 35847 }],
    ['14"', { 'B-Class': 18384, 'C-Class': 24481, 'D-Class': 37350, 'E-Class': 54967 }],
  ];

  const items = [];
  for (const [size, classes] of reducingSockets) {
    for (const [cls, price] of Object.entries(classes)) {
      items.push(
        makeItem({
          sku: `POP-HP-RSOC-${sanitizeSkuPart(cls)}-${sanitizeSkuPart(size)}`,
          name: `Popular HP Reducing Socket ${size} (${cls})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `High Pressure ${cls} Reducing Socket`,
          unit: 'Pcs',
          price,
        })
      );
    }
  }
  for (const [size, classes] of endPlugs) {
    for (const [cls, price] of Object.entries(classes)) {
      items.push(
        makeItem({
          sku: `POP-HP-EPLUG-${sanitizeSkuPart(cls)}-${sanitizeSkuPart(size)}`,
          name: `Popular HP End Plug ${size} (${cls})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `High Pressure ${cls} End Plug`,
          unit: 'Pcs',
          price,
        })
      );
    }
  }
  return items;
}

function buildPopular1329Items() {
  const pipes = [
    ['56mm (2.20")', 'B SERIES', 'BSEN-1329', 4238],
    ['63mm (2.48")', 'B SERIES', 'BSEN-1329', 4914],
    ['82mm (3.23")', 'BD SERIES', 'BSEN-1329', 6123],
    ['90mm (3.54")', 'BD SERIES', 'BSEN-1329', 6864],
    ['110mm (4.33")', 'BD SERIES', 'BSEN-1329', 8619],
    ['160mm (6.29")', 'BD SERIES', 'BSEN-1329', 16484],
    ['160mm (6.29")', 'B SERIES', 'BSEN-1329', 13455],
    ['200mm (7.87")', 'BD SERIES', 'BSEN-1329', 25220],
    ['315mm (12.40")', 'BD SERIES', 'BSEN-1329', 62621],
    ['63mm', 'S-20', 'DIN-8062', 2899],
    ['90mm', 'S-20', 'DIN-8062', 5382],
    ['90mm', 'S-25', 'DIN-8062', 4043],
    ['110mm', 'S-25', 'DIN-8062', 6591],
    ['110mm', 'S-63', 'DIN-8062', 5187],
    ['160mm', 'S-25', 'DIN-8062', 14261],
    ['160mm', 'S-63', 'DIN-8062', 7813],
  ].map(([size, series, std, price]) =>
    makeItem({
      sku: `POP-1329-PIPE-${sanitizeSkuPart(size)}-${sanitizeSkuPart(series)}`,
      name: `Popular uPVC Pipe ${size} ${series} (${std})`,
      categoryKey: 'sanitary_pipe',
      size,
      spec: `${std} ${series}`,
      unit: 'Length',
      price,
    })
  );

  const fittingGroups = [
    ['Elbow 45°', 'ELB45', [['56mm', 125], ['63mm', 160], ['82mm', 255], ['90mm', 300], ['110mm', 485], ['160mm', 830]]],
    ['Elbow 90°', 'ELB90', [['56mm', 140], ['63mm', 195], ['82mm', 305], ['90mm', 365], ['110mm', 670], ['160mm', 1370]]],
    ['Plug Elbow', 'PLGELB', [['82mm', 485], ['90mm', 565], ['110mm', 925], ['160mm', 1730]]],
    ['Coupling', 'CPLG', [['56mm', 75], ['63mm', 115], ['82mm', 180], ['90mm', 215], ['110mm', 295], ['160mm', 575]]],
    ['Tee', 'TEE', [['56mm', 195], ['63mm', 255], ['82mm', 480], ['90mm', 545], ['110mm', 925], ['160mm', 1870]]],
    ['Plug Tee', 'PLGTEE', [['82mm', 665], ['90mm', 755], ['110mm', 1090], ['160mm', 2475]]],
    ['Yee', 'YEE', [['56mm', 245], ['63mm', 315], ['82mm', 515], ['90mm', 600], ['110mm', 1090], ['160mm', 2175]]],
    ['P-Trap', 'PTRAP', [['63mm', 410], ['82mm', 680], ['90mm', 845], ['110mm', 1205]]],
    ['P-Trap (Base Type)', 'PTRAPBASE', [['110mm', 1750]]],
    ['End Cap', 'CAP', [['56mm', 55], ['63mm', 65], ['82mm', 105], ['90mm', 130], ['110mm', 200], ['160mm', 460]]],
    ['Clean Out', 'CLNOUT', [['56mm', 155], ['63mm', 200], ['82mm', 270], ['90mm', 305], ['110mm', 415], ['160mm', 960]]],
    ['Vent Cowel', 'VENT', [['56mm', 40], ['63mm', 40], ['82mm', 70], ['90mm', 90], ['110mm', 145]]],
    ['Cross Tee', 'CRSTEE', [['110mm', 920]]],
    ['Roof Drain', 'ROOFDRN', [['110mm', 1230]]],
    ['Double Yee', 'DBLYEE', [['110mm', 1135]]],
    ['Boss Pipe M/F', 'BOSSMF', [['110mm', 715]]],
    ['Elbow M/F', 'ELBMF', [['110mm', 565]]],
    ['Elbow 45° M/F', 'ELB45MF', [['110mm', 435]]],
    ['Plug Socket', 'PLGSOC', [['110mm', 925]]],
    ['Patch Boss Connector', 'PATCHBOSS', [['56x110mm', 115], ['63x110mm', 135], ['160x110mm', 345]]],
    ['Reducer Bush', 'REDBUSH', [
      ['56x63mm', 70], ['56x82mm', 130], ['56x90mm', 160], ['56x110mm', 220], ['63x82mm', 135], ['63x90mm', 160],
      ['56x43mm', 70], ['63x43mm', 85], ['63x110mm', 235], ['82x90mm', 135], ['82x110mm', 230], ['90x110mm', 255], ['160x110mm', 515],
    ]],
    ['Floor Trap', 'FLTRAP', [['82x110mm', 980], ['90x110mm', 1025], ['160x110mm', 2160], ['110x82x56', 1065]]],
    ['Reducer Plug Tee', 'REDPLGTEE', [['160x110mm', 2265]]],
    ['Socket Reducer', 'SOCRED', [['63x2"', 105], ['82x3"', 205], ['90x3"', 205], ['110x4"', 295], ['160x6"', 665]]],
  ];

  const fittings = [];
  for (const [label, code, entries] of fittingGroups) {
    for (const [size, price] of entries) {
      fittings.push(
        makeItem({
          sku: `POP-1329-${code}-${sanitizeSkuPart(size)}`,
          name: `Popular BSEN-1329 ${label} ${size}`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `BSEN-1329 ${label}`,
          unit: 'Pcs',
          price,
        })
      );
    }
  }
  return [...pipes, ...fittings];
}

function buildPopularSolventItems() {
  const rows = [
    ['25 Gram (Prime Red)', 'RED-25G', '25 Gram', 'Prime Quality Slow Set (Red)', 124, null],
    ['50 Gram (Prime Red)', 'RED-50G', '50 Gram', 'Prime Quality Slow Set (Red)', 186, null],
    ['75 Gram (Prime Red)', 'RED-75G', '75 Gram', 'Prime Quality Slow Set (Red)', 300, 'SAN-BOND-075'],
    ['125 Gram (Prime Red)', 'RED-125G', '125 Gram', 'Prime Quality Slow Set (Red)', 420, 'SAN-BOND-125'],
    ['250 Gram (Prime Red)', 'RED-250G', '250 Gram', 'Prime Quality Slow Set (Red)', 772, 'SAN-BOND-250'],
    ['500 Gram (Prime Red)', 'RED-500G', '500 Gram', 'Prime Quality Slow Set (Red)', 1427, 'SAN-BOND-500'],
    ['250 Gram (Premium Tin)', 'TIN-250G', '250 Gram', 'Premium Quality Slow Set (Tin)', 772, null],
    ['500 Gram (Premium Tin)', 'TIN-500G', '500 Gram', 'Premium Quality Slow Set (Tin)', 1427, null],
  ];
  return rows.map(([label, code, size, spec, price, upcCode]) =>
    makeItem({
      sku: `POP-SOLV-${code}`,
      name: `Popular PVC Solvent Cement ${label}`,
      categoryKey: 'sanitary_pipe',
      size,
      spec,
      unit: 'Pcs',
      price,
      upcCode,
    })
  );
}

export const POPULAR_PRODUCT_LINES = [
  ['PPRC Pipes & Fittings', 'Popular PPR-100 DIN 8077/8078 pipes and fittings'],
  ['uPVC Sch.40 & Medium Fittings', 'Popular uPVC Sch.40 & Medium sanitary fittings'],
  ['uPVC Pipes - Class O / Medium & SDR-2241', 'Popular BS-3506 Class O (Medium) & ASTM D-2241 SDR pipes'],
  ['uPVC Water Class B/C/D/E Pipes & Fittings', 'Popular PS-3051/BS-3505 Class B, C, D & E pressure pipes and fittings'],
  ['uPVC High Pressure Sockets & End Plugs', 'Popular High Pressure Class B/C/D/E reducing sockets and end plugs'],
  ['uPVC BSEN-1329 & DIN-8062 (mm)', 'Popular BSEN-1329 & DIN-8062 corporate metric pipes and fittings'],
  ['PVC Solvent Cement', 'Popular Prime Red & Premium Tin PVC solvent cement'],
  ['Electric Conduit Pipes & Fittings', 'Popular PS-1905 & BS-6099 electric conduit pipes, fittings, and boxes'],
  ['Cable Trunk / Duct', 'Popular IEC 61084-2-1 plain & slotted cable trunking'],
];

export const POPULAR_PRICE_LISTS = [
  {
    key: 'sch40',
    productLine: 'uPVC Sch.40 & Medium Fittings',
    name: 'Popular uPVC Sch.40 & Medium Fittings (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:00:00',
    sourceFilename: 'SCH.40 & Medium Fittings 28-09-2026.pdf',
    notes: 'Official Popular uPVC Sch.40 & Medium Fittings Rate List (Effective 28-09-2026)',
    items: buildPopularSch40FittingsItems(),
  },
  {
    key: 'waterclass',
    productLine: 'uPVC Water Class B/C/D/E Pipes & Fittings',
    name: 'Popular uPVC Water Class B/C/D/E List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:05:00',
    sourceFilename: 'WATER CLASS 28-09-2026.pdf',
    notes: 'Official Popular uPVC Pressure Pipes & Fittings Class B/C/D/E (Effective 28-09-2026)',
    items: buildPopularWaterClassItems(),
  },
  {
    key: 'classo_sdr',
    productLine: 'uPVC Pipes - Class O / Medium & SDR-2241',
    name: 'Popular uPVC Class O (Medium) & SDR-2241 Pipes (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:10:00',
    sourceFilename: 'Popular UPVC Pipes Class O (Meduim) & SDR 2241 28-09-2026.pdf',
    notes: 'Official Popular BS-3506 Class O & ASTM D-2241 SDR Pipes (Effective 28-09-2026)',
    items: buildPopularClassOSdrItems(),
  },
  {
    key: 'hp_socket',
    productLine: 'uPVC High Pressure Sockets & End Plugs',
    name: 'Popular HP Reducing Sockets & End Plugs (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:15:00',
    sourceFilename: 'SOCKET & END PLUG 28-09-2026.pdf',
    notes: 'Official Popular High Pressure Reducing Sockets & End Plugs (Effective 28-09-2026)',
    items: buildPopularSocketEndPlugItems(),
  },
  {
    key: 'bsen1329',
    productLine: 'uPVC BSEN-1329 & DIN-8062 (mm)',
    name: 'Popular BSEN-1329 & DIN-8062 Corporate List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:20:00',
    sourceFilename: '1329 STD 28-09-2026 Corporate List.pdf',
    notes: 'Official Popular BSEN-1329 & DIN-8062 Corporate List (Effective 28-09-2026)',
    items: buildPopular1329Items(),
  },
  {
    key: 'solvent',
    productLine: 'PVC Solvent Cement',
    name: 'Popular PVC Solvent Cement Rate List (05-10-2026)',
    effectiveDate: '2026-10-05',
    importDate: '2026-10-05 09:00:00',
    sourceFilename: 'SOLVENT RATE 05-10-2026.pdf',
    notes: 'Official Popular PVC Solvent Cement Prime & Premium List (Effective 05-10-2026)',
    items: buildPopularSolventItems(),
  },
  {
    key: 'pprc',
    productLine: 'PPRC Pipes & Fittings',
    name: 'Popular PPRC Price List (08-09-2026)',
    effectiveDate: '2026-09-08',
    importDate: '2026-09-08 09:00:00',
    sourceFilename: 'PPRC 08-09-2026.pdf',
    notes: 'Official Popular PPR-100 Pipes & Fittings Price List (Effective 08-09-2026)',
    items: buildPopularPprcItems(),
  },
  {
    key: 'conduit',
    productLine: 'Electric Conduit Pipes & Fittings',
    name: 'Popular Electric Conduit Price List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:25:00',
    sourceFilename: 'CONDUIT 28-09-2026.pdf',
    notes: 'Official Popular Electric Conduit Pipes, Fittings & Boxes (Effective 28-09-2026)',
    items: buildPopularConduitItems(),
  },
  {
    key: 'duct',
    productLine: 'Cable Trunk / Duct',
    name: 'Popular Cable Trunk / Duct Rate List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:30:00',
    sourceFilename: 'duct rate list 28-09-2026.pdf',
    notes: 'Official Popular Cable Trunk IEC 61084-2-1 Rate List (Effective 28-09-2026)',
    items: buildPopularDuctItems(),
  },
];

function resolveCategoryIds(db) {
  const ensureCat = (name, parentType, description) => {
    const existing = db.prepare(`SELECT id FROM categories WHERE name = ?`).get(name);
    if (existing) return existing.id;
    return Number(
      db
        .prepare(`INSERT INTO categories (name, parent_type, description) VALUES (?, ?, ?)`)
        .run(name, parentType, description).lastInsertRowid
    );
  };

  const sanitaryPipe =
    db.prepare(`SELECT id FROM categories WHERE name = 'Sanitary - Pipes & Fittings'`).get()?.id ??
    ensureCat('Sanitary - Pipes & Fittings', 'Sanitary', 'uPVC, PPRC pipes, elbows, tees, sockets, traps');
  const sanitaryValve =
    db.prepare(`SELECT id FROM categories WHERE name = 'Sanitary - Valves & Taps'`).get()?.id ??
    ensureCat('Sanitary - Valves & Taps', 'Sanitary', 'Brass ball valves, gate valves, bib cocks');
  const electricalConduit = ensureCat(
    'Electrical - Conduit Pipes & Fittings',
    'Electrical',
    'Electric conduit pipes, bends, sockets, boxes, and cable trunking'
  );

  return {
    sanitary_pipe: sanitaryPipe,
    sanitary_valve: sanitaryValve,
    electrical_conduit: electricalConduit,
  };
}

/**
 * Replaces all Popular products and price lists cleanly with the 9 official PDF price lists.
 * Also removes placeholder default product line if empty, preserves all existing quotations/invoices,
 * and links matching products to shared Universal Product Codes (UPCs).
 */
export function syncPopularOfficialLists(db, createdByUserId = 1, { manageTransaction = true } = {}) {
  const runSync = () => {
    const popular = db.prepare(`SELECT id, default_discount_pct FROM brands WHERE name = 'Popular'`).get();
    if (!popular) {
      throw new Error('Brand "Popular" not found in database.');
    }

    const brandId = popular.id;
    const brandDiscount = Number(popular.default_discount_pct ?? 40);
    const categories = resolveCategoryIds(db);
    const upcMap = ensureSharedUpcs(db, categories);

    const productLineMap = new Map();
    for (const [lineName, desc] of POPULAR_PRODUCT_LINES) {
      const existingLine = db
        .prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?)')
        .get(brandId, lineName);
      if (existingLine) {
        db.prepare('UPDATE brand_product_lines SET is_active = 1 WHERE id = ?').run(existingLine.id);
        productLineMap.set(lineName, existingLine.id);
      } else {
        const lineId = Number(
          db
            .prepare('INSERT INTO brand_product_lines (brand_id, name, description, is_active) VALUES (?, ?, ?, 1)')
            .run(brandId, lineName, desc).lastInsertRowid
        );
        productLineMap.set(lineName, lineId);
      }
    }

    const oldPriceListIds = db
      .prepare(`SELECT id FROM price_lists WHERE brand_id = ?`)
      .all(brandId)
      .map((r) => r.id);

    const customerDiscounts = db
      .prepare(`SELECT customer_id, discount_pct FROM customer_brand_discounts WHERE brand_id = ?`)
      .all(brandId);

    const insertPL = db.prepare(
      `INSERT INTO price_lists (brand_id, product_line_id, name, effective_date, import_date, source_filename, default_discount_pct_snapshot, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPLCD = db.prepare(
      `INSERT INTO price_list_customer_discounts (price_list_id, customer_id, discount_pct) VALUES (?, ?, ?)`
    );
    const insertBP = db.prepare(
      `INSERT INTO brand_products (brand_id, product_line_id, universal_product_id, brand_product_name, brand_sku, category_id, size, specification, unit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPLI = db.prepare(
      `INSERT INTO price_list_items (price_list_id, brand_product_id, list_price) VALUES (?, ?, ?)`
    );

    const createdLists = {};
    let totalItemsInserted = 0;

    // 1. Insert the 9 official price lists first
    for (const pl of POPULAR_PRICE_LISTS) {
      const lineId = productLineMap.get(pl.productLine) ?? null;
      const plId = Number(
        insertPL.run(
          brandId,
          lineId,
          pl.name,
          pl.effectiveDate,
          pl.importDate,
          pl.sourceFilename,
          brandDiscount,
          pl.notes,
          createdByUserId
        ).lastInsertRowid
      );
      for (const cd of customerDiscounts) {
        insertPLCD.run(plId, cd.customer_id, cd.discount_pct);
      }
      createdLists[pl.key] = {
        id: plId,
        productLineId: lineId,
        productLine: pl.productLine,
        name: pl.name,
        effectiveDate: pl.effectiveDate,
        itemCount: pl.items.length,
      };
    }

    const defaultNewPlId = createdLists.sch40.id;

    // 2. Preserve existing quotations / invoices while replacing old Popular catalog
    if (oldPriceListIds.length > 0) {
      const placeholders = oldPriceListIds.map(() => '?').join(',');
      db.prepare(`UPDATE quotations SET price_list_id = ? WHERE price_list_id IN (${placeholders})`).run(
        defaultNewPlId,
        ...oldPriceListIds
      );
      db.prepare(`UPDATE invoices SET price_list_id = ? WHERE price_list_id IN (${placeholders})`).run(
        defaultNewPlId,
        ...oldPriceListIds
      );
      db.prepare(`DELETE FROM price_lists WHERE id IN (${placeholders})`).run(...oldPriceListIds);
    }

    db.prepare(
      `UPDATE quotation_items SET brand_product_id = NULL WHERE brand_product_id IN (SELECT id FROM brand_products WHERE brand_id = ?)`
    ).run(brandId);
    db.prepare(
      `UPDATE invoice_items SET brand_product_id = NULL WHERE brand_product_id IN (SELECT id FROM brand_products WHERE brand_id = ?)`
    ).run(brandId);
    db.prepare(`DELETE FROM brand_products WHERE brand_id = ?`).run(brandId);

    // 3. Insert all official Popular products and their price list items
    let linkedUpcCount = 0;
    for (const pl of POPULAR_PRICE_LISTS) {
      const plId = createdLists[pl.key].id;
      const lineId = createdLists[pl.key].productLineId;
      for (const item of pl.items) {
        const upcId = item.upcCode ? upcMap.get(item.upcCode) ?? null : null;
        if (upcId) linkedUpcCount += 1;
        const bpId = Number(
          insertBP.run(
            brandId,
            lineId,
            upcId,
            item.name,
            item.sku,
            categories[item.categoryKey],
            item.size,
            item.spec,
            item.unit
          ).lastInsertRowid
        );
        insertPLI.run(plId, bpId, item.price);
        totalItemsInserted += 1;
      }
    }

    // 4. Remove the generic 'uPVC Pipes & Fittings' placeholder line under Popular if empty
    const placeholderLine = db
      .prepare("SELECT id FROM brand_product_lines WHERE brand_id = ? AND name = 'uPVC Pipes & Fittings'")
      .get(brandId);
    if (placeholderLine) {
      const usedCount =
        db.prepare('SELECT COUNT(*) AS c FROM brand_products WHERE product_line_id = ?').get(placeholderLine.id).c +
        db.prepare('SELECT COUNT(*) AS c FROM price_lists WHERE product_line_id = ?').get(placeholderLine.id).c;
      if (usedCount === 0) {
        db.prepare('DELETE FROM brand_product_lines WHERE id = ?').run(placeholderLine.id);
      }
    }

    return {
      brandId,
      totalItems: totalItemsInserted,
      linkedUpcCount,
      priceLists: Object.values(createdLists),
    };
  };

  if (!manageTransaction) {
    return runSync();
  }

  db.exec('BEGIN');
  try {
    const result = runSync();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
