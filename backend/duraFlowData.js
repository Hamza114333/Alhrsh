/**
 * Official Dura Flow Price Lists extracted from the 3 company rate-list PDFs:
 * 1. Dura Flow Price List UPVC 28-09-2026.pdf (Effective: 2026-09-28)
 * 2. Dura Rate List Conduit Pipe & Fitting 28-09-2026.pdf (Effective: 2026-09-28)
 * 3. DuraFlow PPRC Price List 08-09-2026.pdf (Effective: 2026-09-08)
 */

import { ensureSharedUpcs } from './universalCatalogData.js';

function sanitizeSkuPart(value) {
  return String(value)
    .toUpperCase()
    .replace(/"/g, 'IN')
    .replace(/\//g, '_')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function makeItem({ sku, name, categoryKey, size, spec, unit, price, upcCode = null }) {
  return { sku, name, categoryKey, size, spec, unit, price, upcCode };
}

function buildUpvcPipeItems() {
  const rows = [
    ['1 1/4"', { 'Dura Eco': 1070, 'Class D': 1916 }],
    ['1 1/2"', { 'Dura Eco': 1468, 'Class D': 2456 }],
    ['2"', { 'Dura Eco': 2224, 'Dura Medium': 2555, 'Dura Classic': 3177, 'Class C': 3177, 'Class D': 3762, 'Class E': 4779 }],
    ['3"', { 'Dura Eco': 3077, 'Dura Medium': 4036, 'Dura Classic': 5408, 'Class B': 5408, 'Class C': 6486, 'Class D': 8311, 'Class E': 10287 }],
    ['4"', { 'Dura Eco': 4118, 'Dura Medium': 5289, 'Dura Classic': 6849, 'Class B': 8139, 'Class C': 10627, 'Class D': 13925, 'Class E': 17042 }],
    ['5"', { 'Dura Eco': 6752, 'Dura Medium': 8028, 'Class B': 11289, 'Class C': 16056, 'Class D': 20926, 'Class E': 25848 }],
    ['6"', { 'Dura Eco': 9514, 'Dura Medium': 11902, 'Dura Classic': 14570, 'Class B': 15720, 'Class C': 22785, 'Class D': 29972, 'Class E': 36803 }],
    ['8"', { 'Dura Medium': 19528, 'Dura Classic': 23780, 'Class B': 23780, 'Class C': 35248, 'Class D': 46213, 'Class E': 56591 }],
  ];

  const pipeUpcMap = {
    '1 1/4"|Class D': 'SAN-PIP-0125-CLD',
    '1 1/2"|Class D': 'SAN-PIP-015-CLD',
    '2"|Dura Medium': 'SAN-PIP-002-MED',
    '2"|Class C': 'SAN-PIP-002-CLC',
    '2"|Class D': 'SAN-PIP-002-CLD',
    '2"|Class E': 'SAN-PIP-002-CLE',
    '3"|Dura Medium': 'SAN-PIP-003-MED',
    '3"|Class B': 'SAN-PIP-003-CLB',
    '3"|Class C': 'SAN-PIP-003-CLC',
    '3"|Class D': 'SAN-PIP-003-CLD',
    '3"|Class E': 'SAN-PIP-003-CLE',
    '4"|Dura Medium': 'SAN-PIP-004-MED',
    '4"|Class B': 'SAN-PIP-004-10F',
    '4"|Class C': 'SAN-PIP-004-CLC',
    '4"|Class D': 'SAN-PIP-004-CLD',
    '4"|Class E': 'SAN-PIP-004-CLE',
    '5"|Dura Medium': 'SAN-PIP-005-MED',
    '5"|Class B': 'SAN-PIP-005-CLB',
    '5"|Class C': 'SAN-PIP-005-CLC',
    '5"|Class D': 'SAN-PIP-005-CLD',
    '5"|Class E': 'SAN-PIP-005-CLE',
    '6"|Dura Medium': 'SAN-PIP-006-MED',
    '6"|Class B': 'SAN-PIP-006-CLB',
    '6"|Class C': 'SAN-PIP-006-CLC',
    '6"|Class D': 'SAN-PIP-006-CLD',
    '6"|Class E': 'SAN-PIP-006-CLE',
    '8"|Dura Medium': 'SAN-PIP-008-MED',
    '8"|Class B': 'SAN-PIP-008-CLB',
    '8"|Class C': 'SAN-PIP-008-CLC',
    '8"|Class D': 'SAN-PIP-008-CLD',
    '8"|Class E': 'SAN-PIP-008-CLE',
  };

  const items = [];
  for (const [size, classes] of rows) {
    for (const [grade, price] of Object.entries(classes)) {
      const upcCode = pipeUpcMap[`${size}|${grade}`] ?? null;
      items.push(
        makeItem({
          sku: `DF-UPVC-PIPE-${sanitizeSkuPart(size)}-${sanitizeSkuPart(grade)}`,
          name: `Dura Flow uPVC Pipe ${size} (${grade})`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${grade} uPVC Pipe`,
          unit: 'Length',
          price,
          upcCode,
        })
      );
    }
  }
  return items;
}

function buildUpvcFittingItems() {
  const groups = [
    ['Elbow 90°', 'ELB90', '90° uPVC Elbow', [
      ['1 1/4"', 126, 'SAN-ELB-090-0125'],
      ['1 1/2"', 156, 'SAN-ELB-090-015'],
      ['2"', 234, 'SAN-ELB-090-002'],
      ['3"', 474, 'SAN-ELB-090-003'],
      ['4" (Eco)', 647],
      ['4" (Max)', 787, 'SAN-ELB-090-004'],
      ['5"', 1529],
      ['6"', 2043, 'SAN-ELB-090-006'],
    ]],
    ['Plug Elbow', 'PLGELB', 'uPVC Plug Elbow', [
      ['3"', 866, 'SAN-PLGELB-003'], ['4"', 1075, 'SAN-PLGELB-004'], ['5"', 2286], ['6"', 2920],
    ]],
    ['Elbow 45°', 'ELB45', '45° uPVC Elbow', [
      ['2"', 218, 'SAN-ELB-045-002'], ['3"', 458, 'SAN-ELB-045-003'], ['4"', 622, 'SAN-ELB-045-004'], ['6"', 2028, 'SAN-ELB-045-006'],
    ]],
    ['Reducer Elbow', 'REDELB', 'uPVC Reducer Elbow', [
      ['3"x4"', 834, 'SAN-REDELB-034'],
    ]],
    ['Male/Female Elbow', 'MFELB', 'uPVC Male/Female Elbow', [
      ['3"', 501, 'SAN-MFELB-003'], ['4"', 667, 'SAN-MFELB-004'],
    ]],
    ['Socket', 'SOC', 'uPVC Plain Socket', [
      ['1 1/4"', 74, 'SAN-SOC-0125'], ['1 1/2"', 88, 'SAN-SOC-015'], ['2"', 168, 'SAN-SOC-002'], ['3"', 347, 'SAN-SOC-003'], ['4"', 463, 'SAN-SOC-004'],
    ]],
    ['Reducer Yee', 'REDYEE', 'uPVC Reducer Yee', [
      ['3"x4"', 1340, 'SAN-REDYEE-034'],
    ]],
    ['Yee', 'YEE', 'uPVC Equal Yee', [
      ['3"', 911, 'SAN-YEE-003'], ['4"', 1210, 'SAN-YEE-004'],
    ]],
    ['Tee', 'TEE', 'uPVC Equal Tee', [
      ['1 1/4"', 163, 'SAN-TEE-0125'], ['1 1/2"', 218, 'SAN-TEE-015'], ['2"', 280, 'SAN-TEE-002'], ['3"', 709, 'SAN-TEE-003'],
      ['4"', 1006, 'SAN-TEE-004'], ['5"', 2499], ['6"', 3335, 'SAN-TEE-006'],
    ]],
    ['Plug Tee', 'PLGTEE', 'uPVC Plug Tee', [
      ['3"', 1081, 'SAN-PLGTEE-003'], ['4"', 1323, 'SAN-PLGTEE-004'], ['5"', 2811], ['6"', 4709],
    ]],
    ['Male/Female Tee', 'MFTEE', 'uPVC Male/Female Tee', [
      ['3"', 683, 'SAN-MFTEE-003'], ['4"', 1011, 'SAN-MFTEE-004'],
    ]],
    ['Reducer Tee', 'REDTEE', 'uPVC Reducer Tee', [
      ['3"x4"', 1158],
    ]],
    ['End Cap', 'CAP', 'uPVC End Cap', [
      ['2"', 230, 'SAN-CAP-002'], ['3"', 386, 'SAN-CAP-003'], ['4"', 434, 'SAN-CAP-004'],
    ]],
    ['Vent Cowel', 'VENT', 'uPVC Vent Cowel', [
      ['2"', 198, 'SAN-VENT-002'], ['3"', 331, 'SAN-VENT-003'], ['4"', 403, 'SAN-VENT-004'],
    ]],
    ['Reducing Bush', 'REDBUSH', 'uPVC Reducing Bush', [
      ['2"x3"', 408], ['3"x4"', 437, 'SAN-REDBUSH-034'], ['2"x4"', 434], ['4"x6"', 1121],
    ]],
    ['P-Trap', 'PTRAP', 'uPVC P-Trap', [
      ['3"', 1061, 'SAN-TRP-003'], ['4"', 1519, 'SAN-TRP-004'], ['4" Single', 1107, 'SAN-TRP-004-SGL'],
    ]],
    ['Multi Flow Trap', 'MFTRAP', 'uPVC Multi Flow Trap', [
      ['5"x3"', 1267],
    ]],
    ['Socket Reducer', 'SOCRED', 'uPVC Socket Reducer', [
      ['2"x4"', 418, 'SAN-SOCRED-024'], ['3"x4"', 442, 'SAN-RED-043'],
    ]],
    ['Dura Bond', 'BOND', 'uPVC Solvent Cement', [
      ['75ml', 283, 'SAN-BOND-075'], ['125ml', 449, 'SAN-BOND-125'], ['250ml', 740, 'SAN-BOND-250'], ['500ml', 1441, 'SAN-BOND-500'],
    ]],
  ];

  const items = [];
  for (const [label, code, spec, entries] of groups) {
    for (const [size, price, upcCode = null] of entries) {
      items.push(
        makeItem({
          sku: `DF-UPVC-${code}-${sanitizeSkuPart(size)}`,
          name: `Dura Flow uPVC ${label} ${size}`,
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

function buildConduitItems() {
  const pipes = [
    ['10 FT 1/2"', '10FT-0_5', 283, 'ELC-COND-PIP-050-10'],
    ['10 FT 3/4"', '10FT-0_75', 401, 'ELC-COND-PIP-075-10'],
    ['10 FT 1"', '10FT-1', 578, 'ELC-COND-PIP-100-10'],
    ['10 FT 1 1/4"', '10FT-1_25', 823, null],
    ['10 FT 1 1/2"', '10FT-1_5', 1129, null],
    ['13 FT 1 1/4"', '13FT-1_25', 1070, 'ELC-COND-PIP-125-13'],
    ['13 FT 1 1/2"', '13FT-1_5', 1468, 'ELC-COND-PIP-150-13'],
    ['10 FT 2"', '10FT-2', 1711, null],
    ['13 FT 2"', '13FT-2', 2224, 'ELC-COND-PIP-200-13'],
  ].map(([size, skuSuffix, price, upcCode]) =>
    makeItem({
      sku: `DF-COND-PIPE-${skuSuffix}`,
      name: `Dura Flow Dura Eco Conduit Pipe ${size}`,
      categoryKey: 'electrical_conduit',
      size,
      spec: 'BS-6099 Electric Conduit Pipe',
      unit: 'Length',
      price,
      upcCode,
    })
  );

  const fittingGroups = [
    ['Conduit Bend', 'BEND', 'BS-6099 Electric Conduit Bend', [
      ['1/2"', 22, 'ELC-COND-BND-050'], ['3/4"', 36, 'ELC-COND-BND-075'], ['1"', 50, 'ELC-COND-BND-100'], ['1 1/4"', 81, 'ELC-COND-BND-125'],
      ['1 1/2"', 123, 'ELC-COND-BND-150'], ['2"', 205, 'ELC-COND-BND-200'], ['3"', 357, 'ELC-COND-BND-300'], ['4"', 635, 'ELC-COND-BND-400'],
    ]],
    ['Conduit Socket', 'SOC', 'Electric Conduit Socket', [
      ['1 1/4"', 43, 'ELC-COND-SOC-125'], ['1 1/2"', 58, 'ELC-COND-SOC-150'], ['2"', 89, 'ELC-COND-SOC-200'],
    ]],
    ['Conduit Socket (Injection Moulded)', 'SOCINJ', 'Injection Moulded Conduit Socket', [
      ['3/4"', 21], ['1"', 26],
    ]],
    ['Wall Box', 'WBOX', 'Electric Conduit Wall Box', [
      ['3"x3"', 131], ['3"x5"', 186],
    ]],
    ['Connector', 'CONN', 'Electric Conduit Connector', [
      ['3/4"', 28],
    ]],
    ['Fan Box', 'FBOX', 'Electric Ceiling Fan Box', [
      ['6"', 463, 'ELC-COND-FBOX-006'],
    ]],
    ['Joint Box Wall', 'JBWALL', 'Wall Joint Box', [
      ['1"x1 1/2"', 101], ['3/4"x1 1/2"', 100],
    ]],
    ['Joint Box Roof', 'JBROOF', 'Roof Joint Box', [
      ['1"x3"', 141], ['3/4"x3"', 130],
    ]],
    ['Joint Box Cover', 'JBCOV', 'Joint Box Cover', [
      ['60mm', 39],
    ]],
    ['Light Box', 'LBOX', 'Electric Ceiling Light Box', [
      ['3" Small', 105], ['3" Tall', 127], ['4"', 147],
    ]],
  ];

  const fittings = [];
  for (const [label, code, spec, entries] of fittingGroups) {
    for (const [size, price, upcCode = null] of entries) {
      fittings.push(
        makeItem({
          sku: `DF-COND-${code}-${sanitizeSkuPart(size)}`,
          name: `Dura Flow ${label} ${size}`,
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

function buildPprcItems() {
  const pipeRows = [
    ['25mm', { 'PN-16': 1527, 'PN-20': 1736 }],
    ['32mm', { 'PN-16': 2381, 'PN-20': 2840 }],
    ['40mm', { 'PN-16': 3878, 'PN-20': 4370 }],
    ['50mm', { 'PN-16': 6184, 'PN-20': 7252 }],
    ['63mm', { 'PN-16': 9802, 'PN-20': 11779 }],
    ['75mm', { 'PN-20': 18598 }],
    ['90mm', { 'PN-20': 27197 }],
    ['110mm', { 'PN-20': 40707 }],
  ];

  const pipes = [];
  for (const [size, classes] of pipeRows) {
    for (const [pn, price] of Object.entries(classes)) {
      pipes.push(
        makeItem({
          sku: `DF-PPRC-PIPE-${sanitizeSkuPart(size)}-${sanitizeSkuPart(pn)}`,
          name: `Dura Flow PPRC Pipe ${size} ${pn} (13ft)`,
          categoryKey: 'sanitary_pipe',
          size,
          spec: `${pn} 13ft PPRC Pipe`,
          unit: 'Length',
          price,
        })
      );
    }
  }

  const fittingGroups = [
    ['PPRC Socket', 'SOC', 'PPRC Fusion Socket', 'sanitary_pipe', [
      ['25mm', 43, 'PPR-SOC-025'], ['32mm', 61, 'PPR-SOC-032'], ['40mm', 111, 'PPR-SOC-040'], ['50mm', 222, 'PPR-SOC-050'],
      ['63mm', 364, 'PPR-SOC-063'], ['75mm', 661, 'PPR-SOC-075'], ['90mm', 1246, 'PPR-SOC-090'], ['110mm', 1842, 'PPR-SOC-110'],
    ]],
    ['PPRC Elbow', 'ELB', 'PPRC 90° Elbow', 'sanitary_pipe', [
      ['25mm', 59, 'PPR-ELB90-025'], ['32mm', 88, 'PPR-ELB90-032'], ['40mm', 149, 'PPR-ELB90-040'], ['50mm', 284, 'PPR-ELB90-050'],
      ['63mm', 519, 'PPR-ELB90-063'], ['75mm', 1246, 'PPR-ELB90-075'], ['90mm', 2494, 'PPR-ELB90-090'], ['110mm', 3462, 'PPR-ELB90-110'],
    ]],
    ['PPRC Tee', 'TEE', 'PPRC Equal Tee', 'sanitary_pipe', [
      ['25mm', 68, 'PPR-TEE-025'], ['32mm', 121, 'PPR-TEE-032'], ['40mm', 182, 'PPR-TEE-040'], ['50mm', 398, 'PPR-TEE-050'],
      ['63mm', 740, 'PPR-TEE-063'], ['75mm', 2170, 'PPR-TEE-075'], ['90mm', 3115, 'PPR-TEE-090'], ['110mm', 5553, 'PPR-TEE-110'],
    ]],
    ['PPRC Female Threaded Socket', 'FSOC', 'PPRC Female Brass Threaded Socket', 'sanitary_pipe', [
      ['25x1/2"', 312, 'PPR-FSOC-25-05'], ['25x3/4"', 419, 'PPR-FSOC-25-075'], ['32x1/2"', 528, 'PPR-FSOC-32-05'], ['32x3/4"', 569, 'PPR-FSOC-32-075'],
      ['32x1"', 750, 'PPR-FSOC-32-10'], ['40x1"', 1024, 'PPR-FSOC-40-10'], ['40x1 1/4"', 1749, 'PPR-FSOC-40-125'], ['50x1 1/2"', 2515, 'PPR-FSOC-50-15'], ['63x2"', 3271, 'PPR-FSOC-63-20'],
    ]],
    ['PPRC Female Threaded Elbow', 'FELB', 'PPRC Female Brass Threaded Elbow', 'sanitary_pipe', [
      ['25x1/2"', 341, 'PPR-FELB-25-05'], ['25x3/4"', 453, 'PPR-FELB-25-075'], ['32x1/2"', 554, 'PPR-FELB-32-05'], ['32x3/4"', 616, 'PPR-FELB-32-075'],
      ['32x1"', 801, 'PPR-FELB-32-10'], ['40x1"', 1046, 'PPR-FELB-40-10'], ['40x1 1/4"', 1797, 'PPR-FELB-40-125'], ['50x1 1/2"', 2789, 'PPR-FELB-50-15'], ['63x2"', 4400, 'PPR-FELB-63-20'],
    ]],
    ['PPRC Female Threaded Tee', 'FTEE', 'PPRC Female Brass Threaded Tee', 'sanitary_pipe', [
      ['25x1/2"', 364, 'PPR-FTEE-25-05'], ['25x3/4"', 506, 'PPR-FTEE-25-075'], ['32x1/2"', 590, 'PPR-FTEE-32-05'], ['32x3/4"', 651, 'PPR-FTEE-32-075'], ['32x1"', 853, 'PPR-FTEE-32-10'],
    ]],
    ['PPRC Male Threaded Socket', 'MSOC', 'PPRC Male Brass Threaded Socket', 'sanitary_pipe', [
      ['25x1/2"', 460, 'PPR-MSOC-25-05'], ['25x3/4"', 544, 'PPR-MSOC-25-075'], ['32x1/2"', 618, 'PPR-MSOC-32-05'], ['32x3/4"', 680, 'PPR-MSOC-32-075'],
      ['32x1"', 931, 'PPR-MSOC-32-10'], ['40x1 1/4"', 2389, 'PPR-MSOC-40-125'], ['50x1 1/2"', 3096, 'PPR-MSOC-50-15'], ['63x2"', 4682, 'PPR-MSOC-63-20'],
    ]],
    ['PPRC Male Threaded Elbow', 'MELB', 'PPRC Male Brass Threaded Elbow', 'sanitary_pipe', [
      ['25x1/2"', 463, 'PPR-MELB-25-05'], ['25x3/4"', 554, 'PPR-MELB-25-075'], ['32x1/2"', 654, 'PPR-MELB-32-05'], ['32x3/4"', 734, 'PPR-MELB-32-075'],
      ['32x1"', 1056, 'PPR-MELB-32-10'], ['40x1 1/4"', 2573, 'PPR-MELB-40-125'], ['50x1 1/2"', 3361, 'PPR-MELB-50-15'], ['63x2"', 5208, 'PPR-MELB-63-20'],
    ]],
    ['PPRC Male Threaded Tee', 'MTEE', 'PPRC Male Brass Threaded Tee', 'sanitary_pipe', [
      ['25x1/2"', 506, 'PPR-MTEE-25-05'], ['25x3/4"', 656, 'PPR-MTEE-25-075'], ['32x1/2"', 783, 'PPR-MTEE-32-05'], ['32x3/4"', 824, 'PPR-MTEE-32-075'], ['32x1"', 1098, 'PPR-MTEE-32-10'],
    ]],
    ['PPRC Reducing Socket', 'REDSOC', 'PPRC Reducing Socket', 'sanitary_pipe', [
      ['25x32mm', 67], ['32x40mm', 94], ['25x40mm', 127],
    ]],
    ['PPRC Reducing Elbow', 'REDELB', 'PPRC Reducing Elbow', 'sanitary_pipe', [
      ['25x32mm', 136], ['32x40mm', 203], ['25x40mm', 234], ['40x50mm', 426],
    ]],
    ['PPRC Reducing Tee', 'REDTEE', 'PPRC Reducing Tee', 'sanitary_pipe', [
      ['25x32mm', 133, 'PPR-REDTEE-25-32'], ['25x40mm', 243, 'PPR-REDTEE-25-40'], ['25x50mm', 465, 'PPR-REDTEE-25-50'], ['25x63mm', 749, 'PPR-REDTEE-25-63'],
      ['32x40mm', 247, 'PPR-REDTEE-32-40'], ['32x50mm', 504, 'PPR-REDTEE-32-50'], ['32x63mm', 788, 'PPR-REDTEE-32-63'], ['40x50mm', 536, 'PPR-REDTEE-40-50'],
    ]],
    ['PPRC Gate Valve', 'GVALVE', 'PPRC Concealed/Gate Valve', 'sanitary_valve', [
      ['25mm', 1552, 'PPR-GV-025'], ['32mm', 1964, 'PPR-GV-032'], ['40mm', 3584, 'PPR-GV-040'], ['50mm', 5398, 'PPR-GV-050'],
      ['63mm', 8274, 'PPR-GV-063'], ['25mm (Fancy)', 2491], ['32mm (Fancy)', 2940],
    ]],
    ['PPRC Plug', 'PLUG', 'PPRC Threaded Test Plug', 'sanitary_pipe', [
      ['20mm (1/2")', 31], ['25mm (3/4")', 39], ['32mm (1")', 63],
    ]],
    ['PPRC End Cap', 'CAP', 'PPRC Fusion End Cap', 'sanitary_pipe', [
      ['25mm', 39, 'PPR-CAP-025'], ['32mm', 56, 'PPR-CAP-032'], ['40mm', 93, 'PPR-CAP-040'], ['50mm', 167, 'PPR-CAP-050'], ['63mm', 394, 'PPR-CAP-063'],
    ]],
    ['PPRC Mixture Elbow', 'MIXELB', 'PPRC Concealed Mixture Elbow', 'sanitary_pipe', [
      ['25mm', 860],
    ]],
    ['PPRC Elbow 45°', 'ELB45', 'PPRC 45° Elbow', 'sanitary_pipe', [
      ['25mm', 54, 'PPR-ELB45-025'], ['32mm', 83, 'PPR-ELB45-032'], ['40mm', 142, 'PPR-ELB45-040'],
    ]],
    ['PPRC Union', 'UNION', 'PPRC Union Joint', 'sanitary_pipe', [
      ['25mm', 212, 'PPR-UNI-025'], ['32mm', 342, 'PPR-UNI-032'], ['40mm', 677, 'PPR-UNI-040'],
    ]],
    ['PPRC Over Cross', 'OVRCROSS', 'PPRC Crossover Bridge', 'sanitary_pipe', [
      ['25mm', 159, 'PPR-CRS-025'], ['32mm', 262, 'PPR-CRS-032'],
    ]],
    ['PPRC Reducer', 'REDUCER', 'PPRC Bush Reducer', 'sanitary_pipe', [
      ['25x50mm', 89], ['32x50mm', 138], ['40x50mm', 141],
      ['25x63mm', 205], ['32x63mm', 220], ['40x63mm', 223], ['50x63mm', 234],
    ]],
    ['PPRC Clamp', 'CLAMP', 'PPRC Pipe Clamp', 'sanitary_pipe', [
      ['25mm', 31, 'PPR-CLM-025'], ['32mm', 36, 'PPR-CLM-032'], ['40mm', 46, 'PPR-CLM-040'], ['25mm (Nail)', 37, 'PPR-CLMN-025'], ['32mm (Nail)', 39, 'PPR-CLMN-032'],
    ]],
  ];

  const fittings = [];
  for (const [label, code, spec, categoryKey, entries] of fittingGroups) {
    for (const [size, price, upcCode = null] of entries) {
      fittings.push(
        makeItem({
          sku: `DF-PPRC-${code}-${sanitizeSkuPart(size)}`,
          name: `Dura Flow ${label} ${size}`,
          categoryKey,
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

export const DURA_FLOW_PRODUCT_LINES = [
  ['PPRC Pipes & Fittings', 'PPRC pipes, sockets, elbows, tees, valves, clamps'],
  ['uPVC Pipes & Fittings', 'uPVC drainage/pressure pipes, elbows, tees, traps, solvent bond'],
  ['Electric Conduit Pipes & Fittings', 'BS-6099 electric conduit pipes, bends, wall/fan/light boxes'],
  ['Water Tanks', 'Overhead and underground water storage tanks'],
  ['Flush Tanks', 'WC flush tanks and cistern fittings'],
  ['Manhole Covers', 'Heavy-duty manhole covers and frames'],
];

export const DURA_FLOW_PRICE_LISTS = [
  {
    key: 'upvc',
    productLine: 'uPVC Pipes & Fittings',
    name: 'Dura Flow uPVC Price List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:00:00',
    sourceFilename: 'Dura Flow Price List UPVC 28-09-2026.pdf',
    notes: 'Official Dura Flow uPVC Pipes & Fittings Rate List (Effective 28-09-2026)',
    items: [...buildUpvcPipeItems(), ...buildUpvcFittingItems()],
  },
  {
    key: 'conduit',
    productLine: 'Electric Conduit Pipes & Fittings',
    name: 'Dura Flow Electric Conduit Price List (28-09-2026)',
    effectiveDate: '2026-09-28',
    importDate: '2026-09-28 09:05:00',
    sourceFilename: 'Dura Rate List Conduit Pipe & Fitting 28-09-2026.pdf',
    notes: 'Official Dura Flow Electric Conduit Pipe & Fitting Rate List BS-6099 (Effective 28-09-2026)',
    items: buildConduitItems(),
  },
  {
    key: 'pprc',
    productLine: 'PPRC Pipes & Fittings',
    name: 'Dura Flow PPRC Price List (08-09-2026)',
    effectiveDate: '2026-09-08',
    importDate: '2026-09-08 09:00:00',
    sourceFilename: 'DuraFlow PPRC Price List 08-09-2026.pdf',
    notes: 'Official Dura Flow PPRC Pipes & Fittings Price List (Effective 08-09-2026)',
    items: buildPprcItems(),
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
    'Dura Flow BS-6099 electric conduit pipes, bends, sockets, and boxes'
  );

  return {
    sanitary_pipe: sanitaryPipe,
    sanitary_valve: sanitaryValve,
    electrical_conduit: electricalConduit,
  };
}

/**
 * Replaces all Dura Flow products and price lists cleanly with the 3 official PDF price lists.
 * Safely re-points existing quotations/invoices referencing old Dura Flow price lists and
 * clears stale brand_product_id foreign keys without deleting any user transactions or other brands.
 */
export function syncDuraFlowOfficialLists(db, createdByUserId = 1, { manageTransaction = true } = {}) {
  const runSync = () => {
    const duraFlow = db.prepare(`SELECT id, default_discount_pct FROM brands WHERE name = 'Dura Flow'`).get();
    if (!duraFlow) {
      throw new Error('Brand "Dura Flow" not found in database.');
    }

    const brandId = duraFlow.id;
    const brandDiscount = Number(duraFlow.default_discount_pct ?? 49);
    const categories = resolveCategoryIds(db);
    const upcMap = ensureSharedUpcs(db, categories);

    const productLineMap = new Map();
    for (const [lineName, desc] of DURA_FLOW_PRODUCT_LINES) {
      const existingLine = db
        .prepare('SELECT id FROM brand_product_lines WHERE brand_id = ? AND LOWER(name) = LOWER(?)')
        .get(brandId, lineName);
      if (existingLine) {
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

    // 1. Insert the 3 official price lists first so existing quotations/invoices can be re-pointed cleanly
    for (const pl of DURA_FLOW_PRICE_LISTS) {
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
        name: pl.name,
        effectiveDate: pl.effectiveDate,
        itemCount: pl.items.length,
      };
    }

    const defaultNewPlId = createdLists.upvc.id;

    // 2. Preserve any existing quotations / invoices / line items while clearing old Dura Flow catalog links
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

    // 3. Insert all official Dura Flow products and their price list items
    for (const pl of DURA_FLOW_PRICE_LISTS) {
      const plId = createdLists[pl.key].id;
      const lineId = createdLists[pl.key].productLineId;
      for (const item of pl.items) {
        const bpId = Number(
          insertBP.run(
            brandId,
            lineId,
            item.upcCode ? upcMap.get(item.upcCode) ?? null : null,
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

    return {
      brandId,
      totalItems: totalItemsInserted,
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
