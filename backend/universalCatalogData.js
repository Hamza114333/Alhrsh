/**
 * Shared Universal Product Codes (UPCs) linking equivalent products across brands
 * (Dura Flow, Popular, Dura Max, Master Sanitary, etc.) by exact size and specification.
 */

import { col, findAll, insertManyDocs } from './db.js';

export const SHARED_UPCS = [
  // ---- Existing Core uPVC Fittings (keep exact UPC codes) ----
  ['SAN-ELB-090-004', 'Elbow 90° 4 Inch', 'sanitary_pipe', '4 Inch', '90°', 'uPVC', 'Pcs', '4-inch 90 degree uPVC elbow'],
  ['SAN-ELB-045-004', 'Elbow 45° 4 Inch', 'sanitary_pipe', '4 Inch', '45°', 'uPVC', 'Pcs', '4-inch 45 degree uPVC elbow'],
  ['SAN-TEE-004', 'Tee 4 Inch', 'sanitary_pipe', '4 Inch', 'Equal Tee', 'uPVC', 'Pcs', '4-inch uPVC equal tee'],
  ['SAN-SOC-004', 'Socket 4 Inch', 'sanitary_pipe', '4 Inch', 'Plain Socket', 'uPVC', 'Pcs', '4-inch uPVC coupler socket'],
  ['SAN-PIP-004-10F', 'uPVC Pipe 4 Inch Class B (Std)', 'sanitary_pipe', '4 Inch', 'Class B', 'uPVC', 'Length', 'uPVC pressure pipe 4 inch Class B'],
  ['SAN-ELB-090-003', 'Elbow 90° 3 Inch', 'sanitary_pipe', '3 Inch', '90°', 'uPVC', 'Pcs', '3-inch 90 degree uPVC elbow'],
  ['SAN-TEE-003', 'Tee 3 Inch', 'sanitary_pipe', '3 Inch', 'Equal Tee', 'uPVC', 'Pcs', '3-inch uPVC equal tee'],
  ['SAN-RED-043', 'Socket Reducer 3x4 Inch', 'sanitary_pipe', '3x4 Inch', 'Socket Reducer', 'uPVC', 'Pcs', '3x4 inch uPVC socket reducer'],
  ['SAN-TRP-004', 'P-Trap 4 Inch', 'sanitary_pipe', '4 Inch', 'Deep Seal', 'uPVC', 'Pcs', '4-inch uPVC P-Trap'],

  // ---- uPVC Pipes (Medium / Class O, B, C, D, E - 13ft Std Length) ----
  ['SAN-PIP-002-MED', 'uPVC Pipe 2 Inch Medium / Class O', 'sanitary_pipe', '2 Inch', 'Medium / Class O', 'uPVC', 'Length', '2-inch uPVC Medium / Class O pipe'],
  ['SAN-PIP-003-MED', 'uPVC Pipe 3 Inch Medium / Class O', 'sanitary_pipe', '3 Inch', 'Medium / Class O', 'uPVC', 'Length', '3-inch uPVC Medium / Class O pipe'],
  ['SAN-PIP-004-MED', 'uPVC Pipe 4 Inch Medium / Class O', 'sanitary_pipe', '4 Inch', 'Medium / Class O', 'uPVC', 'Length', '4-inch uPVC Medium / Class O pipe'],
  ['SAN-PIP-005-MED', 'uPVC Pipe 5 Inch Medium / Class O', 'sanitary_pipe', '5 Inch', 'Medium / Class O', 'uPVC', 'Length', '5-inch uPVC Medium / Class O pipe'],
  ['SAN-PIP-006-MED', 'uPVC Pipe 6 Inch Medium / Class O', 'sanitary_pipe', '6 Inch', 'Medium / Class O', 'uPVC', 'Length', '6-inch uPVC Medium / Class O pipe'],
  ['SAN-PIP-008-MED', 'uPVC Pipe 8 Inch Medium / Class O', 'sanitary_pipe', '8 Inch', 'Medium / Class O', 'uPVC', 'Length', '8-inch uPVC Medium / Class O pipe'],

  ['SAN-PIP-003-CLB', 'uPVC Pipe 3 Inch Class B', 'sanitary_pipe', '3 Inch', 'Class B', 'uPVC', 'Length', '3-inch uPVC pipe Class B'],
  ['SAN-PIP-005-CLB', 'uPVC Pipe 5 Inch Class B', 'sanitary_pipe', '5 Inch', 'Class B', 'uPVC', 'Length', '5-inch uPVC pipe Class B'],
  ['SAN-PIP-006-CLB', 'uPVC Pipe 6 Inch Class B', 'sanitary_pipe', '6 Inch', 'Class B', 'uPVC', 'Length', '6-inch uPVC pipe Class B'],
  ['SAN-PIP-008-CLB', 'uPVC Pipe 8 Inch Class B', 'sanitary_pipe', '8 Inch', 'Class B', 'uPVC', 'Length', '8-inch uPVC pipe Class B'],

  ['SAN-PIP-002-CLC', 'uPVC Pipe 2 Inch Class C', 'sanitary_pipe', '2 Inch', 'Class C', 'uPVC', 'Length', '2-inch uPVC pipe Class C'],
  ['SAN-PIP-003-CLC', 'uPVC Pipe 3 Inch Class C', 'sanitary_pipe', '3 Inch', 'Class C', 'uPVC', 'Length', '3-inch uPVC pipe Class C'],
  ['SAN-PIP-004-CLC', 'uPVC Pipe 4 Inch Class C', 'sanitary_pipe', '4 Inch', 'Class C', 'uPVC', 'Length', '4-inch uPVC pipe Class C'],
  ['SAN-PIP-005-CLC', 'uPVC Pipe 5 Inch Class C', 'sanitary_pipe', '5 Inch', 'Class C', 'uPVC', 'Length', '5-inch uPVC pipe Class C'],
  ['SAN-PIP-006-CLC', 'uPVC Pipe 6 Inch Class C', 'sanitary_pipe', '6 Inch', 'Class C', 'uPVC', 'Length', '6-inch uPVC pipe Class C'],
  ['SAN-PIP-008-CLC', 'uPVC Pipe 8 Inch Class C', 'sanitary_pipe', '8 Inch', 'Class C', 'uPVC', 'Length', '8-inch uPVC pipe Class C'],

  ['SAN-PIP-0125-CLD', 'uPVC Pipe 1 1/4 Inch Class D', 'sanitary_pipe', '1 1/4 Inch', 'Class D', 'uPVC', 'Length', '1 1/4-inch uPVC pipe Class D'],
  ['SAN-PIP-015-CLD', 'uPVC Pipe 1 1/2 Inch Class D', 'sanitary_pipe', '1 1/2 Inch', 'Class D', 'uPVC', 'Length', '1 1/2-inch uPVC pipe Class D'],
  ['SAN-PIP-002-CLD', 'uPVC Pipe 2 Inch Class D', 'sanitary_pipe', '2 Inch', 'Class D', 'uPVC', 'Length', '2-inch uPVC pipe Class D'],
  ['SAN-PIP-003-CLD', 'uPVC Pipe 3 Inch Class D', 'sanitary_pipe', '3 Inch', 'Class D', 'uPVC', 'Length', '3-inch uPVC pipe Class D'],
  ['SAN-PIP-004-CLD', 'uPVC Pipe 4 Inch Class D', 'sanitary_pipe', '4 Inch', 'Class D', 'uPVC', 'Length', '4-inch uPVC pipe Class D'],
  ['SAN-PIP-005-CLD', 'uPVC Pipe 5 Inch Class D', 'sanitary_pipe', '5 Inch', 'Class D', 'uPVC', 'Length', '5-inch uPVC pipe Class D'],
  ['SAN-PIP-006-CLD', 'uPVC Pipe 6 Inch Class D', 'sanitary_pipe', '6 Inch', 'Class D', 'uPVC', 'Length', '6-inch uPVC pipe Class D'],
  ['SAN-PIP-008-CLD', 'uPVC Pipe 8 Inch Class D', 'sanitary_pipe', '8 Inch', 'Class D', 'uPVC', 'Length', '8-inch uPVC pipe Class D'],

  ['SAN-PIP-002-CLE', 'uPVC Pipe 2 Inch Class E', 'sanitary_pipe', '2 Inch', 'Class E', 'uPVC', 'Length', '2-inch uPVC pipe Class E'],
  ['SAN-PIP-003-CLE', 'uPVC Pipe 3 Inch Class E', 'sanitary_pipe', '3 Inch', 'Class E', 'uPVC', 'Length', '3-inch uPVC pipe Class E'],
  ['SAN-PIP-004-CLE', 'uPVC Pipe 4 Inch Class E', 'sanitary_pipe', '4 Inch', 'Class E', 'uPVC', 'Length', '4-inch uPVC pipe Class E'],
  ['SAN-PIP-005-CLE', 'uPVC Pipe 5 Inch Class E', 'sanitary_pipe', '5 Inch', 'Class E', 'uPVC', 'Length', '5-inch uPVC pipe Class E'],
  ['SAN-PIP-006-CLE', 'uPVC Pipe 6 Inch Class E', 'sanitary_pipe', '6 Inch', 'Class E', 'uPVC', 'Length', '6-inch uPVC pipe Class E'],
  ['SAN-PIP-008-CLE', 'uPVC Pipe 8 Inch Class E', 'sanitary_pipe', '8 Inch', 'Class E', 'uPVC', 'Length', '8-inch uPVC pipe Class E'],

  // ---- Additional uPVC Sch.40 / Medium Fittings ----
  ['SAN-ELB-090-0125', 'Elbow 90° 1 1/4 Inch', 'sanitary_pipe', '1 1/4 Inch', '90°', 'uPVC', 'Pcs', '1 1/4-inch 90 degree uPVC elbow'],
  ['SAN-ELB-090-015', 'Elbow 90° 1 1/2 Inch', 'sanitary_pipe', '1 1/2 Inch', '90°', 'uPVC', 'Pcs', '1 1/2-inch 90 degree uPVC elbow'],
  ['SAN-ELB-090-002', 'Elbow 90° 2 Inch', 'sanitary_pipe', '2 Inch', '90°', 'uPVC', 'Pcs', '2-inch 90 degree uPVC elbow'],
  ['SAN-ELB-090-006', 'Elbow 90° 6 Inch', 'sanitary_pipe', '6 Inch', '90°', 'uPVC', 'Pcs', '6-inch 90 degree uPVC elbow'],

  ['SAN-PLGELB-003', 'Plug Elbow 3 Inch', 'sanitary_pipe', '3 Inch', 'Plug Elbow', 'uPVC', 'Pcs', '3-inch uPVC plug elbow'],
  ['SAN-PLGELB-004', 'Plug Elbow 4 Inch', 'sanitary_pipe', '4 Inch', 'Plug Elbow', 'uPVC', 'Pcs', '4-inch uPVC plug elbow'],

  ['SAN-ELB-045-002', 'Elbow 45° 2 Inch', 'sanitary_pipe', '2 Inch', '45°', 'uPVC', 'Pcs', '2-inch 45 degree uPVC elbow'],
  ['SAN-ELB-045-003', 'Elbow 45° 3 Inch', 'sanitary_pipe', '3 Inch', '45°', 'uPVC', 'Pcs', '3-inch 45 degree uPVC elbow'],
  ['SAN-ELB-045-006', 'Elbow 45° 6 Inch', 'sanitary_pipe', '6 Inch', '45°', 'uPVC', 'Pcs', '6-inch 45 degree uPVC elbow'],

  ['SAN-REDELB-034', 'Reducer Elbow 3x4 Inch', 'sanitary_pipe', '3x4 Inch', 'Reducer Elbow', 'uPVC', 'Pcs', '3x4 inch uPVC reducer elbow'],
  ['SAN-MFELB-003', 'Male/Female Elbow 3 Inch', 'sanitary_pipe', '3 Inch', 'M/F Elbow', 'uPVC', 'Pcs', '3-inch uPVC male/female elbow'],
  ['SAN-MFELB-004', 'Male/Female Elbow 4 Inch', 'sanitary_pipe', '4 Inch', 'M/F Elbow', 'uPVC', 'Pcs', '4-inch uPVC male/female elbow'],

  ['SAN-SOC-0125', 'Socket 1 1/4 Inch', 'sanitary_pipe', '1 1/4 Inch', 'Plain Socket', 'uPVC', 'Pcs', '1 1/4-inch uPVC socket'],
  ['SAN-SOC-015', 'Socket 1 1/2 Inch', 'sanitary_pipe', '1 1/2 Inch', 'Plain Socket', 'uPVC', 'Pcs', '1 1/2-inch uPVC socket'],
  ['SAN-SOC-002', 'Socket 2 Inch', 'sanitary_pipe', '2 Inch', 'Plain Socket', 'uPVC', 'Pcs', '2-inch uPVC socket'],
  ['SAN-SOC-003', 'Socket 3 Inch', 'sanitary_pipe', '3 Inch', 'Plain Socket', 'uPVC', 'Pcs', '3-inch uPVC socket'],

  ['SAN-REDYEE-034', 'Reducer Yee 3x4 Inch', 'sanitary_pipe', '3x4 Inch', 'Reducer Yee', 'uPVC', 'Pcs', '3x4 inch uPVC reducer yee'],
  ['SAN-YEE-003', 'Yee 3 Inch', 'sanitary_pipe', '3 Inch', 'Equal Yee', 'uPVC', 'Pcs', '3-inch uPVC equal yee'],
  ['SAN-YEE-004', 'Yee 4 Inch', 'sanitary_pipe', '4 Inch', 'Equal Yee', 'uPVC', 'Pcs', '4-inch uPVC equal yee'],

  ['SAN-TEE-0125', 'Tee 1 1/4 Inch', 'sanitary_pipe', '1 1/4 Inch', 'Equal Tee', 'uPVC', 'Pcs', '1 1/4-inch uPVC equal tee'],
  ['SAN-TEE-015', 'Tee 1 1/2 Inch', 'sanitary_pipe', '1 1/2 Inch', 'Equal Tee', 'uPVC', 'Pcs', '1 1/2-inch uPVC equal tee'],
  ['SAN-TEE-002', 'Tee 2 Inch', 'sanitary_pipe', '2 Inch', 'Equal Tee', 'uPVC', 'Pcs', '2-inch uPVC equal tee'],
  ['SAN-TEE-006', 'Tee 6 Inch', 'sanitary_pipe', '6 Inch', 'Equal Tee', 'uPVC', 'Pcs', '6-inch uPVC equal tee'],

  ['SAN-PLGTEE-003', 'Plug Tee 3 Inch', 'sanitary_pipe', '3 Inch', 'Plug Tee', 'uPVC', 'Pcs', '3-inch uPVC plug tee'],
  ['SAN-PLGTEE-004', 'Plug Tee 4 Inch', 'sanitary_pipe', '4 Inch', 'Plug Tee', 'uPVC', 'Pcs', '4-inch uPVC plug tee'],
  ['SAN-MFTEE-003', 'Male/Female Tee 3 Inch', 'sanitary_pipe', '3 Inch', 'M/F Tee', 'uPVC', 'Pcs', '3-inch uPVC male/female tee'],
  ['SAN-MFTEE-004', 'Male/Female Tee 4 Inch', 'sanitary_pipe', '4 Inch', 'M/F Tee', 'uPVC', 'Pcs', '4-inch uPVC male/female tee'],

  ['SAN-CAP-002', 'End Cap 2 Inch', 'sanitary_pipe', '2 Inch', 'End Cap', 'uPVC', 'Pcs', '2-inch uPVC end cap'],
  ['SAN-CAP-003', 'End Cap 3 Inch', 'sanitary_pipe', '3 Inch', 'End Cap', 'uPVC', 'Pcs', '3-inch uPVC end cap'],
  ['SAN-CAP-004', 'End Cap 4 Inch', 'sanitary_pipe', '4 Inch', 'End Cap', 'uPVC', 'Pcs', '4-inch uPVC end cap'],

  ['SAN-VENT-002', 'Vent Cowel 2 Inch', 'sanitary_pipe', '2 Inch', 'Vent Cowel', 'uPVC', 'Pcs', '2-inch uPVC vent cowel'],
  ['SAN-VENT-003', 'Vent Cowel 3 Inch', 'sanitary_pipe', '3 Inch', 'Vent Cowel', 'uPVC', 'Pcs', '3-inch uPVC vent cowel'],
  ['SAN-VENT-004', 'Vent Cowel 4 Inch', 'sanitary_pipe', '4 Inch', 'Vent Cowel', 'uPVC', 'Pcs', '4-inch uPVC vent cowel'],

  ['SAN-REDBUSH-034', 'Reducing Bush 3x4 Inch', 'sanitary_pipe', '3x4 Inch', 'Reducing Bush', 'uPVC', 'Pcs', '3x4 inch uPVC reducing bush'],
  ['SAN-TRP-003', 'P-Trap 3 Inch', 'sanitary_pipe', '3 Inch', 'Deep Seal', 'uPVC', 'Pcs', '3-inch uPVC P-Trap'],
  ['SAN-TRP-004-SGL', 'P-Trap 4 Inch Single', 'sanitary_pipe', '4 Inch Single', 'Single Piece', 'uPVC', 'Pcs', '4-inch single uPVC P-Trap'],
  ['SAN-SOCRED-024', 'Socket Reducer 2x4 Inch', 'sanitary_pipe', '2x4 Inch', 'Socket Reducer', 'uPVC', 'Pcs', '2x4 inch uPVC socket reducer'],

  ['SAN-BOND-075', 'uPVC Solvent Cement 75ml/75g', 'sanitary_pipe', '75ml/75g', 'Solvent Cement', 'Solvent', 'Pcs', '75ml/75g PVC solvent cement'],
  ['SAN-BOND-125', 'uPVC Solvent Cement 125ml/125g', 'sanitary_pipe', '125ml/125g', 'Solvent Cement', 'Solvent', 'Pcs', '125ml/125g PVC solvent cement'],
  ['SAN-BOND-250', 'uPVC Solvent Cement 250ml/250g', 'sanitary_pipe', '250ml/250g', 'Solvent Cement', 'Solvent', 'Pcs', '250ml/250g PVC solvent cement'],
  ['SAN-BOND-500', 'uPVC Solvent Cement 500ml/500g', 'sanitary_pipe', '500ml/500g', 'Solvent Cement', 'Solvent', 'Pcs', '500ml/500g PVC solvent cement'],

  // ---- Electric Conduit Pipes & Fittings (BS-6099) ----
  ['ELC-COND-PIP-050-10', 'Electric Conduit Pipe 1/2" (10ft)', 'electrical_conduit', '10 FT 1/2"', 'BS-6099', 'uPVC', 'Length', '10ft 1/2 inch conduit pipe'],
  ['ELC-COND-PIP-075-10', 'Electric Conduit Pipe 3/4" (10ft)', 'electrical_conduit', '10 FT 3/4"', 'BS-6099', 'uPVC', 'Length', '10ft 3/4 inch conduit pipe'],
  ['ELC-COND-PIP-100-10', 'Electric Conduit Pipe 1" (10ft)', 'electrical_conduit', '10 FT 1"', 'BS-6099', 'uPVC', 'Length', '10ft 1 inch conduit pipe'],
  ['ELC-COND-PIP-125-13', 'Electric Conduit Pipe 1 1/4" (13ft)', 'electrical_conduit', '13 FT 1 1/4"', 'BS-6099', 'uPVC', 'Length', '13ft 1 1/4 inch conduit pipe'],
  ['ELC-COND-PIP-150-13', 'Electric Conduit Pipe 1 1/2" (13ft)', 'electrical_conduit', '13 FT 1 1/2"', 'BS-6099', 'uPVC', 'Length', '13ft 1 1/2 inch conduit pipe'],
  ['ELC-COND-PIP-200-13', 'Electric Conduit Pipe 2" (13ft)', 'electrical_conduit', '13 FT 2"', 'BS-6099', 'uPVC', 'Length', '13ft 2 inch conduit pipe'],

  ['ELC-COND-BND-050', 'Conduit Bend 1/2"', 'electrical_conduit', '1/2"', 'Conduit Bend', 'uPVC', 'Pcs', '1/2 inch conduit bend'],
  ['ELC-COND-BND-075', 'Conduit Bend 3/4"', 'electrical_conduit', '3/4"', 'Conduit Bend', 'uPVC', 'Pcs', '3/4 inch conduit bend'],
  ['ELC-COND-BND-100', 'Conduit Bend 1"', 'electrical_conduit', '1"', 'Conduit Bend', 'uPVC', 'Pcs', '1 inch conduit bend'],
  ['ELC-COND-BND-125', 'Conduit Bend 1 1/4"', 'electrical_conduit', '1 1/4"', 'Conduit Bend', 'uPVC', 'Pcs', '1 1/4 inch conduit bend'],
  ['ELC-COND-BND-150', 'Conduit Bend 1 1/2"', 'electrical_conduit', '1 1/2"', 'Conduit Bend', 'uPVC', 'Pcs', '1 1/2 inch conduit bend'],
  ['ELC-COND-BND-200', 'Conduit Bend 2"', 'electrical_conduit', '2"', 'Conduit Bend', 'uPVC', 'Pcs', '2 inch conduit bend'],
  ['ELC-COND-BND-300', 'Conduit Bend 3"', 'electrical_conduit', '3"', 'Conduit Bend', 'uPVC', 'Pcs', '3 inch conduit bend'],
  ['ELC-COND-BND-400', 'Conduit Bend 4"', 'electrical_conduit', '4"', 'Conduit Bend', 'uPVC', 'Pcs', '4 inch conduit bend'],

  ['ELC-COND-SOC-125', 'Conduit Socket 1 1/4"', 'electrical_conduit', '1 1/4"', 'Conduit Socket', 'uPVC', 'Pcs', '1 1/4 inch conduit socket'],
  ['ELC-COND-SOC-150', 'Conduit Socket 1 1/2"', 'electrical_conduit', '1 1/2"', 'Conduit Socket', 'uPVC', 'Pcs', '1 1/2 inch conduit socket'],
  ['ELC-COND-SOC-200', 'Conduit Socket 2"', 'electrical_conduit', '2"', 'Conduit Socket', 'uPVC', 'Pcs', '2 inch conduit socket'],
  ['ELC-COND-FBOX-006', 'Conduit Fan Box 6"', 'electrical_conduit', '6"', 'Fan Box', 'uPVC', 'Pcs', '6 inch electric fan box'],

  // ---- PPRC Fittings (DIN 8077/8078) ----
  ['PPR-SOC-025', 'PPRC Socket 25mm', 'sanitary_pipe', '25mm', 'Fusion Socket', 'PPRC', 'Pcs', '25mm PPRC socket'],
  ['PPR-SOC-032', 'PPRC Socket 32mm', 'sanitary_pipe', '32mm', 'Fusion Socket', 'PPRC', 'Pcs', '32mm PPRC socket'],
  ['PPR-SOC-040', 'PPRC Socket 40mm', 'sanitary_pipe', '40mm', 'Fusion Socket', 'PPRC', 'Pcs', '40mm PPRC socket'],
  ['PPR-SOC-050', 'PPRC Socket 50mm', 'sanitary_pipe', '50mm', 'Fusion Socket', 'PPRC', 'Pcs', '50mm PPRC socket'],
  ['PPR-SOC-063', 'PPRC Socket 63mm', 'sanitary_pipe', '63mm', 'Fusion Socket', 'PPRC', 'Pcs', '63mm PPRC socket'],
  ['PPR-SOC-075', 'PPRC Socket 75mm', 'sanitary_pipe', '75mm', 'Fusion Socket', 'PPRC', 'Pcs', '75mm PPRC socket'],
  ['PPR-SOC-090', 'PPRC Socket 90mm', 'sanitary_pipe', '90mm', 'Fusion Socket', 'PPRC', 'Pcs', '90mm PPRC socket'],
  ['PPR-SOC-110', 'PPRC Socket 110mm', 'sanitary_pipe', '110mm', 'Fusion Socket', 'PPRC', 'Pcs', '110mm PPRC socket'],

  ['PPR-ELB90-025', 'PPRC Elbow 90° 25mm', 'sanitary_pipe', '25mm', '90° Elbow', 'PPRC', 'Pcs', '25mm PPRC 90° elbow'],
  ['PPR-ELB90-032', 'PPRC Elbow 90° 32mm', 'sanitary_pipe', '32mm', '90° Elbow', 'PPRC', 'Pcs', '32mm PPRC 90° elbow'],
  ['PPR-ELB90-040', 'PPRC Elbow 90° 40mm', 'sanitary_pipe', '40mm', '90° Elbow', 'PPRC', 'Pcs', '40mm PPRC 90° elbow'],
  ['PPR-ELB90-050', 'PPRC Elbow 90° 50mm', 'sanitary_pipe', '50mm', '90° Elbow', 'PPRC', 'Pcs', '50mm PPRC 90° elbow'],
  ['PPR-ELB90-063', 'PPRC Elbow 90° 63mm', 'sanitary_pipe', '63mm', '90° Elbow', 'PPRC', 'Pcs', '63mm PPRC 90° elbow'],
  ['PPR-ELB90-075', 'PPRC Elbow 90° 75mm', 'sanitary_pipe', '75mm', '90° Elbow', 'PPRC', 'Pcs', '75mm PPRC 90° elbow'],
  ['PPR-ELB90-090', 'PPRC Elbow 90° 90mm', 'sanitary_pipe', '90mm', '90° Elbow', 'PPRC', 'Pcs', '90mm PPRC 90° elbow'],
  ['PPR-ELB90-110', 'PPRC Elbow 90° 110mm', 'sanitary_pipe', '110mm', '90° Elbow', 'PPRC', 'Pcs', '110mm PPRC 90° elbow'],

  ['PPR-ELB45-025', 'PPRC Elbow 45° 25mm', 'sanitary_pipe', '25mm', '45° Elbow', 'PPRC', 'Pcs', '25mm PPRC 45° elbow'],
  ['PPR-ELB45-032', 'PPRC Elbow 45° 32mm', 'sanitary_pipe', '32mm', '45° Elbow', 'PPRC', 'Pcs', '32mm PPRC 45° elbow'],
  ['PPR-ELB45-040', 'PPRC Elbow 45° 40mm', 'sanitary_pipe', '40mm', '45° Elbow', 'PPRC', 'Pcs', '40mm PPRC 45° elbow'],

  ['PPR-TEE-025', 'PPRC Tee 25mm', 'sanitary_pipe', '25mm', 'Equal Tee', 'PPRC', 'Pcs', '25mm PPRC tee'],
  ['PPR-TEE-032', 'PPRC Tee 32mm', 'sanitary_pipe', '32mm', 'Equal Tee', 'PPRC', 'Pcs', '32mm PPRC tee'],
  ['PPR-TEE-040', 'PPRC Tee 40mm', 'sanitary_pipe', '40mm', 'Equal Tee', 'PPRC', 'Pcs', '40mm PPRC tee'],
  ['PPR-TEE-050', 'PPRC Tee 50mm', 'sanitary_pipe', '50mm', 'Equal Tee', 'PPRC', 'Pcs', '50mm PPRC tee'],
  ['PPR-TEE-063', 'PPRC Tee 63mm', 'sanitary_pipe', '63mm', 'Equal Tee', 'PPRC', 'Pcs', '63mm PPRC tee'],
  ['PPR-TEE-075', 'PPRC Tee 75mm', 'sanitary_pipe', '75mm', 'Equal Tee', 'PPRC', 'Pcs', '75mm PPRC tee'],
  ['PPR-TEE-090', 'PPRC Tee 90mm', 'sanitary_pipe', '90mm', 'Equal Tee', 'PPRC', 'Pcs', '90mm PPRC tee'],
  ['PPR-TEE-110', 'PPRC Tee 110mm', 'sanitary_pipe', '110mm', 'Equal Tee', 'PPRC', 'Pcs', '110mm PPRC tee'],

  ['PPR-UNI-025', 'PPRC Union 25mm', 'sanitary_pipe', '25mm', 'Union Joint', 'PPRC', 'Pcs', '25mm PPRC union'],
  ['PPR-UNI-032', 'PPRC Union 32mm', 'sanitary_pipe', '32mm', 'Union Joint', 'PPRC', 'Pcs', '32mm PPRC union'],
  ['PPR-UNI-040', 'PPRC Union 40mm', 'sanitary_pipe', '40mm', 'Union Joint', 'PPRC', 'Pcs', '40mm PPRC union'],

  ['PPR-CAP-025', 'PPRC End Cap 25mm', 'sanitary_pipe', '25mm', 'End Cap', 'PPRC', 'Pcs', '25mm PPRC end cap'],
  ['PPR-CAP-032', 'PPRC End Cap 32mm', 'sanitary_pipe', '32mm', 'End Cap', 'PPRC', 'Pcs', '32mm PPRC end cap'],
  ['PPR-CAP-040', 'PPRC End Cap 40mm', 'sanitary_pipe', '40mm', 'End Cap', 'PPRC', 'Pcs', '40mm PPRC end cap'],
  ['PPR-CAP-050', 'PPRC End Cap 50mm', 'sanitary_pipe', '50mm', 'End Cap', 'PPRC', 'Pcs', '50mm PPRC end cap'],
  ['PPR-CAP-063', 'PPRC End Cap 63mm', 'sanitary_pipe', '63mm', 'End Cap', 'PPRC', 'Pcs', '63mm PPRC end cap'],

  ['PPR-CRS-025', 'PPRC Over Cross 25mm', 'sanitary_pipe', '25mm', 'Over Cross', 'PPRC', 'Pcs', '25mm PPRC crossover bridge'],
  ['PPR-CRS-032', 'PPRC Over Cross 32mm', 'sanitary_pipe', '32mm', 'Over Cross', 'PPRC', 'Pcs', '32mm PPRC crossover bridge'],

  ['PPR-CLM-025', 'PPRC Pipe Clamp 25mm', 'sanitary_pipe', '25mm', 'Pipe Clamp', 'PPRC', 'Pcs', '25mm PPRC clamp'],
  ['PPR-CLM-032', 'PPRC Pipe Clamp 32mm', 'sanitary_pipe', '32mm', 'Pipe Clamp', 'PPRC', 'Pcs', '32mm PPRC clamp'],
  ['PPR-CLM-040', 'PPRC Pipe Clamp 40mm', 'sanitary_pipe', '40mm', 'Pipe Clamp', 'PPRC', 'Pcs', '40mm PPRC clamp'],
  ['PPR-CLMN-025', 'PPRC Pipe Clamp 25mm (Nail)', 'sanitary_pipe', '25mm (Nail)', 'Nail Clamp', 'PPRC', 'Pcs', '25mm PPRC nail clamp'],
  ['PPR-CLMN-032', 'PPRC Pipe Clamp 32mm (Nail)', 'sanitary_pipe', '32mm (Nail)', 'Nail Clamp', 'PPRC', 'Pcs', '32mm PPRC nail clamp'],

  ['PPR-GV-025', 'PPRC Gate Valve Metal 25mm', 'sanitary_valve', '25mm', 'Metal Gate Valve', 'PPRC/Brass', 'Pcs', '25mm PPRC gate valve'],
  ['PPR-GV-032', 'PPRC Gate Valve Metal 32mm', 'sanitary_valve', '32mm', 'Metal Gate Valve', 'PPRC/Brass', 'Pcs', '32mm PPRC gate valve'],
  ['PPR-GV-040', 'PPRC Gate Valve Metal 40mm', 'sanitary_valve', '40mm', 'Metal Gate Valve', 'PPRC/Brass', 'Pcs', '40mm PPRC gate valve'],
  ['PPR-GV-050', 'PPRC Gate Valve Metal 50mm', 'sanitary_valve', '50mm', 'Metal Gate Valve', 'PPRC/Brass', 'Pcs', '50mm PPRC gate valve'],
  ['PPR-GV-063', 'PPRC Gate Valve Metal 63mm', 'sanitary_valve', '63mm', 'Metal Gate Valve', 'PPRC/Brass', 'Pcs', '63mm PPRC gate valve'],

  // PPRC Female / Male Threaded Fittings
  ['PPR-FSOC-25-05', 'PPRC Female Threaded Socket 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC female socket'],
  ['PPR-FSOC-25-075', 'PPRC Female Threaded Socket 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC female socket'],
  ['PPR-FSOC-32-05', 'PPRC Female Threaded Socket 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC female socket'],
  ['PPR-FSOC-32-075', 'PPRC Female Threaded Socket 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC female socket'],
  ['PPR-FSOC-32-10', 'PPRC Female Threaded Socket 32x1"', 'sanitary_pipe', '32x1"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC female socket'],
  ['PPR-FSOC-40-10', 'PPRC Female Threaded Socket 40x1"', 'sanitary_pipe', '40x1"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 PPRC female socket'],
  ['PPR-FSOC-40-125', 'PPRC Female Threaded Socket 40x1 1/4"', 'sanitary_pipe', '40x1 1/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 1/4 PPRC female socket'],
  ['PPR-FSOC-50-15', 'PPRC Female Threaded Socket 50x1 1/2"', 'sanitary_pipe', '50x1 1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '50x1 1/2 PPRC female socket'],
  ['PPR-FSOC-63-20', 'PPRC Female Threaded Socket 63x2"', 'sanitary_pipe', '63x2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '63x2 PPRC female socket'],

  ['PPR-FELB-25-05', 'PPRC Female Threaded Elbow 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC female elbow'],
  ['PPR-FELB-25-075', 'PPRC Female Threaded Elbow 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC female elbow'],
  ['PPR-FELB-32-05', 'PPRC Female Threaded Elbow 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC female elbow'],
  ['PPR-FELB-32-075', 'PPRC Female Threaded Elbow 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC female elbow'],
  ['PPR-FELB-32-10', 'PPRC Female Threaded Elbow 32x1"', 'sanitary_pipe', '32x1"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC female elbow'],
  ['PPR-FELB-40-10', 'PPRC Female Threaded Elbow 40x1"', 'sanitary_pipe', '40x1"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 PPRC female elbow'],
  ['PPR-FELB-40-125', 'PPRC Female Threaded Elbow 40x1 1/4"', 'sanitary_pipe', '40x1 1/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 1/4 PPRC female elbow'],
  ['PPR-FELB-50-15', 'PPRC Female Threaded Elbow 50x1 1/2"', 'sanitary_pipe', '50x1 1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '50x1 1/2 PPRC female elbow'],
  ['PPR-FELB-63-20', 'PPRC Female Threaded Elbow 63x2"', 'sanitary_pipe', '63x2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '63x2 PPRC female elbow'],

  ['PPR-FTEE-25-05', 'PPRC Female Threaded Tee 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC female tee'],
  ['PPR-FTEE-25-075', 'PPRC Female Threaded Tee 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC female tee'],
  ['PPR-FTEE-32-05', 'PPRC Female Threaded Tee 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC female tee'],
  ['PPR-FTEE-32-075', 'PPRC Female Threaded Tee 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC female tee'],
  ['PPR-FTEE-32-10', 'PPRC Female Threaded Tee 32x1"', 'sanitary_pipe', '32x1"', 'Female Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC female tee'],

  ['PPR-MSOC-25-05', 'PPRC Male Threaded Socket 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC male socket'],
  ['PPR-MSOC-25-075', 'PPRC Male Threaded Socket 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC male socket'],
  ['PPR-MSOC-32-05', 'PPRC Male Threaded Socket 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC male socket'],
  ['PPR-MSOC-32-075', 'PPRC Male Threaded Socket 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC male socket'],
  ['PPR-MSOC-32-10', 'PPRC Male Threaded Socket 32x1"', 'sanitary_pipe', '32x1"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC male socket'],
  ['PPR-MSOC-40-125', 'PPRC Male Threaded Socket 40x1 1/4"', 'sanitary_pipe', '40x1 1/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 1/4 PPRC male socket'],
  ['PPR-MSOC-50-15', 'PPRC Male Threaded Socket 50x1 1/2"', 'sanitary_pipe', '50x1 1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '50x1 1/2 PPRC male socket'],
  ['PPR-MSOC-63-20', 'PPRC Male Threaded Socket 63x2"', 'sanitary_pipe', '63x2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '63x2 PPRC male socket'],

  ['PPR-MELB-25-05', 'PPRC Male Threaded Elbow 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC male elbow'],
  ['PPR-MELB-25-075', 'PPRC Male Threaded Elbow 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC male elbow'],
  ['PPR-MELB-32-05', 'PPRC Male Threaded Elbow 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC male elbow'],
  ['PPR-MELB-32-075', 'PPRC Male Threaded Elbow 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC male elbow'],
  ['PPR-MELB-32-10', 'PPRC Male Threaded Elbow 32x1"', 'sanitary_pipe', '32x1"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC male elbow'],
  ['PPR-MELB-40-125', 'PPRC Male Threaded Elbow 40x1 1/4"', 'sanitary_pipe', '40x1 1/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '40x1 1/4 PPRC male elbow'],
  ['PPR-MELB-50-15', 'PPRC Male Threaded Elbow 50x1 1/2"', 'sanitary_pipe', '50x1 1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '50x1 1/2 PPRC male elbow'],
  ['PPR-MELB-63-20', 'PPRC Male Threaded Elbow 63x2"', 'sanitary_pipe', '63x2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '63x2 PPRC male elbow'],

  ['PPR-MTEE-25-05', 'PPRC Male Threaded Tee 25x1/2"', 'sanitary_pipe', '25x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x1/2 PPRC male tee'],
  ['PPR-MTEE-25-075', 'PPRC Male Threaded Tee 25x3/4"', 'sanitary_pipe', '25x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '25x3/4 PPRC male tee'],
  ['PPR-MTEE-32-05', 'PPRC Male Threaded Tee 32x1/2"', 'sanitary_pipe', '32x1/2"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1/2 PPRC male tee'],
  ['PPR-MTEE-32-075', 'PPRC Male Threaded Tee 32x3/4"', 'sanitary_pipe', '32x3/4"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x3/4 PPRC male tee'],
  ['PPR-MTEE-32-10', 'PPRC Male Threaded Tee 32x1"', 'sanitary_pipe', '32x1"', 'Male Brass Thread', 'PPRC/Brass', 'Pcs', '32x1 PPRC male tee'],

  ['PPR-REDTEE-25-32', 'PPRC Reducing Tee 32x25x32mm', 'sanitary_pipe', '32x25x32mm', 'Reducing Tee', 'PPRC', 'Pcs', '32x25x32mm PPRC reducing tee'],
  ['PPR-REDTEE-25-40', 'PPRC Reducing Tee 40x25x40mm', 'sanitary_pipe', '40x25x40mm', 'Reducing Tee', 'PPRC', 'Pcs', '40x25x40mm PPRC reducing tee'],
  ['PPR-REDTEE-32-40', 'PPRC Reducing Tee 40x32x40mm', 'sanitary_pipe', '40x32x40mm', 'Reducing Tee', 'PPRC', 'Pcs', '40x32x40mm PPRC reducing tee'],
  ['PPR-REDTEE-25-50', 'PPRC Reducing Tee 50x25x50mm', 'sanitary_pipe', '50x25x50mm', 'Reducing Tee', 'PPRC', 'Pcs', '50x25x50mm PPRC reducing tee'],
  ['PPR-REDTEE-32-50', 'PPRC Reducing Tee 50x32x50mm', 'sanitary_pipe', '50x32x50mm', 'Reducing Tee', 'PPRC', 'Pcs', '50x32x50mm PPRC reducing tee'],
  ['PPR-REDTEE-40-50', 'PPRC Reducing Tee 50x40x50mm', 'sanitary_pipe', '50x40x50mm', 'Reducing Tee', 'PPRC', 'Pcs', '50x40x50mm PPRC reducing tee'],
  ['PPR-REDTEE-25-63', 'PPRC Reducing Tee 63x25x63mm', 'sanitary_pipe', '63x25x63mm', 'Reducing Tee', 'PPRC', 'Pcs', '63x25x63mm PPRC reducing tee'],
  ['PPR-REDTEE-32-63', 'PPRC Reducing Tee 63x32x63mm', 'sanitary_pipe', '63x32x63mm', 'Reducing Tee', 'PPRC', 'Pcs', '63x32x63mm PPRC reducing tee'],
];

/**
 * Ensures all shared UPCs exist in `universal_products` and returns a Map<upc, id>.
 */
export async function ensureSharedUpcs(_db, categoryMap) {
  const existingRows = await findAll('universal_products', {});
  const existingSet = new Set(existingRows.map((r) => r.upc));
  const missing = SHARED_UPCS.filter(([upc]) => !existingSet.has(upc));
  if (missing.length > 0) {
    await insertManyDocs(
      'universal_products',
      missing.map(([upc, name, catKey, size, angleOrSpec, material, unit, desc]) => ({
        upc,
        name,
        category_id: categoryMap[catKey] ?? null,
        size,
        angle_or_spec: angleOrSpec,
        material,
        unit,
        description: desc,
        is_active: 1,
      }))
    );
  }
  const rows = await col('universal_products').find({}, { projection: { id: 1, upc: 1, _id: 0 } }).toArray();
  return new Map(rows.map((r) => [r.upc, r.id]));
}
