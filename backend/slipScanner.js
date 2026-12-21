import { createRequire } from 'node:module';
import { col } from './db.js';
import { calcDiscountedUnitPrice, resolveCurrentDiscount, roundMoney } from './pricingHelper.js';

const STOP_WORDS = new Set([
  'pcs', 'pc', 'piece', 'pieces', 'nos', 'no', 'qty', 'length', 'lengths', 'len', 'mtr', 'meter', 'meters',
  'ft', 'feet', 'box', 'boxes', 'roll', 'rolls', 'tin', 'tins', 'pack', 'pkt', 'set', 'sets',
  'rs', 'pkr', 'rate', 'price', 'amount', 'total', 'item', 'items', 'sr', 'desc', 'description',
  'for', 'and', 'with', 'the', 'of', 'in', 'to', 'ka', 'ki', 'ke',
]);

const NOISE_LINE_RE = /^(estimate|quotation|invoice|bill|date|customer|name|phone|mobile|cell|total|grand total|sub total|page \d+|thank you|notes?)\b/i;

const UNIT_WORDS = 'pcs|pc|pieces|piece|nos|no|lengths?|len|mtrs?|meters?|boxes|box|rolls?|tins?|pkts?|packs?|sets?';

const SYNONYMS = {
  elb: ['elbow', 'bend'],
  elbo: ['elbow', 'bend'],
  elbw: ['elbow', 'bend'],
  elbow: ['elbow', 'bend'],
  bend: ['bend', 'elbow'],
  bends: ['bend', 'elbow'],
  soc: ['socket', 'coupling'],
  sockt: ['socket', 'coupling'],
  socket: ['socket', 'coupling'],
  coupler: ['socket', 'coupling'],
  coupling: ['coupling', 'socket'],
  t: ['tee'],
  tee: ['tee'],
  ptrap: ['p-trap', 'trap'],
  ptrp: ['p-trap', 'trap'],
  trap: ['p-trap', 'trap'],
  y: ['yee'],
  yee: ['yee'],
  red: ['reducer', 'reducing'],
  reducer: ['reducer', 'reducing'],
  reducing: ['reducing', 'reducer'],
  beral: ['barrel'],
  berrel: ['barrel'],
  barel: ['barrel'],
  nipal: ['nipple'],
  niple: ['nipple'],
  huk: ['hook'],
  huks: ['hook'],
  hook: ['hook', 'clamp'],
  hooks: ['hook', 'clamp'],
  clamp: ['clamp', 'hook'],
  clump: ['clamp', 'clump'],
  taflon: ['teflon', 'ptfe'],
  teflone: ['teflon', 'ptfe'],
  sol: ['solvent', 'bond'],
  solution: ['solvent', 'bond'],
  bond: ['bond', 'solvent'],
  glue: ['bond', 'solvent'],
  cement: ['solvent', 'bond'],
  cond: ['conduit'],
  conduite: ['conduit'],
  condute: ['conduit'],
  duct: ['trunk', 'duct'],
  trunk: ['trunk', 'duct'],
  valve: ['valve', 'gate'],
  valv: ['valve'],
  ball: ['ball', 'valve'],
  gate: ['gate', 'valve'],
  gv: ['gate', 'valve'],
  cap: ['cap', 'plug'],
  vent: ['vent', 'cowel'],
  cowel: ['cowel', 'vent'],
  cowal: ['cowel', 'vent'],
  med: ['medium'],
  eco: ['eco'],
  upvc: ['upvc', 'u-pvc', 'pvc'],
  pvc: ['upvc', 'pvc'],
  pprc: ['pprc', 'ppr'],
  ppr: ['pprc'],
};

function normalizeTextForSearch(text) {
  let s = String(text || '').toLowerCase();
  s = s.replace(/[“”″]/g, '"').replace(/[’‘]/g, "'");
  s = s.replace(/°/g, 'd');
  // Normalize inch words -> "
  s = s.replace(/(\d+(?:\s+\d+\/\d+|\.\d+|\/\d+)?)\s*(?:inches|inch|in)\b/gi, '$1"');
  // Normalize "4 in" when clearly before elbow/tee/pipe/bend
  s = s.replace(/(\d)\s*"/g, '$1"');
  // Normalize mm / ml / gram spaces
  s = s.replace(/(\d)\s*(mm|ml|gram|grm|gm)\b/gi, '$1$2');
  s = s.replace(/\bgm\b|\bgrm\b/gi, 'gram');
  s = s.replace(/(\d+)\s*deg(?:ree)?s?\b/gi, '$1d');
  return s;
}

function extractSizeTokens(normalized) {
  const sizes = new Set();
  // Fractional/numeric inch sizes like 4", 1 1/2", 3/4", 3"x4"
  const inchMatches = normalized.match(/\b\d+(?:\s+\d+\/\d+|\/\d+)?\s*"(?:\s*x\s*\d+(?:\s+\d+\/\d+|\/\d+)?\s*"?)?/g) || [];
  for (const m of inchMatches) {
    sizes.add(m.replace(/\s+/g, ' ').trim());
    sizes.add(m.replace(/["\s]+/g, ''));
  }
  // Metric / volume sizes like 25mm, 250ml, 500gram, 25x1/2"
  const metricMatches = normalized.match(/\b\d+(?:\.\d+)?(?:mm|ml|gram|g|ft)\b/g) || [];
  for (const m of metricMatches) sizes.add(m.trim());

  const crossMatches = normalized.match(/\b\d+(?:mm)?\s*[x×-]\s*\d+(?:\/\d+)?(?:"|mm)?\b/g) || [];
  for (const m of crossMatches) sizes.add(m.replace(/\s+/g, '').replace('×', 'x'));

  // Angle tokens 90 / 45
  if (/\b90d?\b/.test(normalized)) sizes.add('90');
  if (/\b45d?\b/.test(normalized)) sizes.add('45');

  // Cross-match ml and gram volumes (e.g. 250ml <-> 250gram)
  for (const s of [...sizes]) {
    if (s.endsWith('ml')) sizes.add(s.replace(/ml$/, 'gram'));
    if (s.endsWith('gram')) sizes.add(s.replace(/gram$/, 'ml'));
  }

  return [...sizes];
}

function tokenize(text) {
  const norm = normalizeTextForSearch(text);
  const raw = norm
    .replace(/[^a-z0-9"\/.\- ]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const tokens = [];
  for (const t of raw) {
    if (STOP_WORDS.has(t)) continue;
    tokens.push(t);
    const bare = t.replace(/"/g, '');
    if (bare && bare !== t) tokens.push(bare);
  }
  return [...new Set(tokens)];
}

/**
 * Parse a single line from handwritten / printed slip into { raw_line, query, quantity }.
 */
export function parseSlipLine(rawLine) {
  const cleaned = String(rawLine || '')
    .replace(/^[•*\-–—\u2022]+\s*/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) return null;
  if (NOISE_LINE_RE.test(cleaned)) return null;
  // Ignore lines that are purely phone numbers or dates
  if (/^[\d\s\-/+().:]{6,}$/.test(cleaned)) return null;

  let qty = 1;
  let queryPart = cleaned;

  // 1. Trailing qty with unit or separator: "4\" elbow 90 x 10", "4\" tee - 5 pcs", "25mm socket (12)"
  const trailingUnitMatch = queryPart.match(new RegExp(`^(.*?)\\s*(?:x|\\*|×|-|=|:)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:${UNIT_WORDS})\\.?$`, 'i'));
  if (trailingUnitMatch && trailingUnitMatch[1].trim().length >= 2) {
    qty = Number(trailingUnitMatch[2]);
    queryPart = trailingUnitMatch[1].trim();
  } else {
    // 2. Trailing explicit multiplier: "4\" elbow 90 x 10" or "4\" tee = 5" or "4\" tee (10)"
    const trailingMultMatch = queryPart.match(/^(.*?)\s*(?:x|\*|×|=)\s*(\d+(?:\.\d+)?)\s*$/i);
    if (trailingMultMatch && trailingMultMatch[1].trim().length >= 2 && !/\d\s*x\s*\d/i.test(trailingMultMatch[0].slice(-6))) {
      qty = Number(trailingMultMatch[2]);
      queryPart = trailingMultMatch[1].trim();
    } else {
      const parenMatch = queryPart.match(/^(.*?)\s*\((\d+(?:\.\d+)?)\)\s*$/);
      if (parenMatch && parenMatch[1].trim().length >= 2) {
        qty = Number(parenMatch[2]);
        queryPart = parenMatch[1].trim();
      } else {
        // 3. Leading qty: "10 pcs 4\" elbow", "10 x 4\" tee", or "10 4\" elbow" (only when NOT followed by size indicator like ", inch, mm, ft, ml, /")
        const leadingUnitMatch = queryPart.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:${UNIT_WORDS})\\.?\\s+(.+)$`, 'i'));
        if (leadingUnitMatch) {
          qty = Number(leadingUnitMatch[1]);
          queryPart = leadingUnitMatch[2].trim();
        } else {
          const leadingSepMatch = !/^\d+-\d+\/\d+/.test(queryPart)
            ? queryPart.match(/^(\d+(?:\.\d+)?)\s*(?:x|\*|×|:|-)\s+(.+)$/i) ||
              queryPart.match(/^(\d+(?:\.\d+)?)\s*(?:-|:)\s*(\d+(?:\.\d+)?(?:\s*(?:"|inch|in\b|mm\b|ml\b)|[a-z"]).+)$/i)
            : null;
          if (leadingSepMatch) {
            qty = Number(leadingSepMatch[1]);
            queryPart = leadingSepMatch[2].trim();
          } else {
            const leadingBareMatch = queryPart.match(/^(\d+(?:\.\d+)?)\s+(.+)$/);
            if (leadingBareMatch && !/^(?:"|inch|in\b|mm\b|ml\b|ft\b|gram|g\b|\/|x\b|deg|°)/i.test(leadingBareMatch[2])) {
              // Avoid treating pipe fractions like "1 1/2" as qty 1 + 1/2
              if (!/^\d+\/\d+/.test(leadingBareMatch[2])) {
                qty = Number(leadingBareMatch[1]);
                queryPart = leadingBareMatch[2].trim();
              }
            } else {
              // 4. Trailing standalone number separated by dash or spaces: "4\" elbow 90  10" (not 90/45 deg or inch)
              const trailingBare = queryPart.match(/^(.+?)\s+(?:-|:)?\s*(\d+(?:\.\d+)?)\s*$/);
              if (
                trailingBare &&
                trailingBare[1].trim().length >= 3 &&
                !/^(45|90)$/.test(trailingBare[2]) &&
                !/\b(class|sdr|pn|bs|din|sch|x)\s*$/i.test(trailingBare[1])
              ) {
                qty = Number(trailingBare[2]);
                queryPart = trailingBare[1].trim();
              }
            }
          }
        }
      }
    }
  }

  if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) qty = 1;
  queryPart = queryPart.replace(/\s+/g, ' ').trim();
  if (!queryPart || !/[a-z]/i.test(queryPart)) return null;

  return {
    raw_line: cleaned,
    query: queryPart,
    quantity: qty,
  };
}

export function parseSlipText(text) {
  const rawLines = String(text || '')
    .split(/\r?\n|;+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed = [];
  for (const line of rawLines) {
    const item = parseSlipLine(line);
    if (item) parsed.push(item);
  }
  return parsed;
}

const CORE_NOUNS = new Set([
  'elbow', 'bend', 'tee', 'socket', 'coupling', 'pipe', 'trap', 'p-trap', 'yee',
  'cap', 'vent', 'cowel', 'bush', 'valve', 'bond', 'solvent', 'nipple', 'hook',
  'clamp', 'clump', 'tape', 'screw', 'plug', 'union', 'switch', 'breaker', 'mcb',
  'cable', 'box', 'trunk', 'duct',
]);

function buildProductSearchIndex(item) {
  const nameText = `${item.name} ${item.size || ''} ${item.specification || ''} ${item.product_line_name || ''}`;
  const fullText = `${nameText} ${item.sku || ''} ${item.upc || ''}`;
  const nameNorm = normalizeTextForSearch(item.name);
  const norm = normalizeTextForSearch(nameText);
  const tokens = new Set(tokenize(fullText));
  const sizeTokens = extractSizeTokens(norm);
  return { nameNorm, norm, tokens, sizeTokens };
}

function scoreCandidate(query, candidateIdx) {
  const normQuery = normalizeTextForSearch(query);
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return 0;

  const querySizes = extractSizeTokens(normQuery);
  let score = 0;
  let matchedWords = 0;

  for (const qt of queryTokens) {
    const bare = qt.replace(/"/g, '');
    const variants = [qt, ...(SYNONYMS[qt] || []), ...(SYNONYMS[bare] || [])];
    const isCoreNoun = CORE_NOUNS.has(qt) || (SYNONYMS[qt] || []).some((v) => CORE_NOUNS.has(v));
    let hit = false;
    for (const v of variants) {
      if (candidateIdx.tokens.has(v)) {
        score += (v === qt ? 14 : 11) + (isCoreNoun ? 16 : 0);
        hit = true;
        break;
      }
      if (v.length >= 3 && candidateIdx.norm.includes(v)) {
        score += 7 + (isCoreNoun ? 10 : 0);
        hit = true;
        break;
      }
    }
    if (hit) {
      matchedWords += 1;
      if (isCoreNoun && variants.some((v) => candidateIdx.nameNorm.includes(v))) {
        score += 4;
      }
    } else if (isCoreNoun) {
      score -= 15;
    }
  }

  // Do not let pipe clips/hooks/clamps tie with actual pipes when query didn't ask for hook/clip/clamp
  if (
    /\bpipe\b/.test(normQuery) &&
    !/\b(hook|clamp|clump|clip|huk)\b/.test(normQuery) &&
    /\b(hook|clamp|clump|clip)\b/.test(candidateIdx.nameNorm)
  ) {
    score -= 18;
  }

  // Exact size/dimension matching boost + mismatch penalty
  for (const qs of querySizes) {
    const altMlGram = qs.endsWith('ml') ? qs.replace(/ml$/, 'gram') : qs.endsWith('gram') ? qs.replace(/gram$/, 'ml') : null;
    if (
      candidateIdx.sizeTokens.includes(qs) ||
      candidateIdx.norm.includes(qs) ||
      (altMlGram && (candidateIdx.sizeTokens.includes(altMlGram) || candidateIdx.norm.includes(altMlGram)))
    ) {
      score += 22;
    } else if (qs.length >= 2) {
      score -= 10;
    }
  }

  // Exact angle preservation (prevent 45° matching 90°)
  const wants90 = /\b90d?\b/.test(normQuery);
  const wants45 = /\b45d?\b/.test(normQuery);
  const candHas90 = /\b90d?\b/.test(candidateIdx.norm);
  const candHas45 = /\b45d?\b/.test(candidateIdx.norm);
  if (wants90 && candHas90) score += 16;
  if (wants45 && candHas45) score += 16;
  if (wants90 && candHas45) score -= 25;
  if (wants45 && candHas90) score -= 25;

  // Coverage ratio reward
  const coverage = matchedWords / queryTokens.length;
  score += Math.round(coverage * 25);

  return score;
}

/**
 * Loads active products of a brand (each priced from its Product Line's latest price list,
 * optionally overridden by a specific price_list_id) plus all active Shop Items,
 * and matches parsed slip lines against them.
 */
export async function matchLinesAgainstBrand(_db, { brand_id, customer_id = null, price_list_id = null, lines = [] }) {
  const bId = Number(brand_id);
  const brand = await col('brands').findOne({ id: bId }, { projection: { _id: 0 } });
  if (!brand) throw new Error('Target brand not found');

  const discInfo = await resolveCurrentDiscount(null, customer_id, brand.id);

  let validPriceListId = price_list_id ? Number(price_list_id) : null;
  if (validPriceListId) {
    const plRow = await col('price_lists').findOne(
      { id: validPriceListId },
      { projection: { _id: 0, id: 1, brand_id: 1 } }
    );
    if (!plRow || Number(plRow.brand_id) !== Number(brand.id)) {
      validPriceListId = null;
    }
  }

  const [brandProductsAll, productLinesAll, universalAll, brandPriceLists, shopItemsRaw] = await Promise.all([
    col('brand_products').find({ brand_id: brand.id, is_active: 1 }, { projection: { _id: 0 } }).toArray(),
    col('brand_product_lines').find({ brand_id: brand.id }, { projection: { _id: 0 } }).toArray(),
    col('universal_products').find({}, { projection: { _id: 0, id: 1, upc: 1 } }).toArray(),
    col('price_lists').find({ brand_id: brand.id }, { projection: { _id: 0, id: 1, product_line_id: 1, effective_date: 1 } }).sort({ effective_date: -1, id: -1 }).toArray(),
    col('shop_items').find({ is_active: 1 }, { projection: { _id: 0 } }).toArray(),
  ]);

  const lineNameMap = new Map(productLinesAll.map((l) => [l.id, l.name]));
  const upcMap = new Map(universalAll.map((u) => [u.id, u.upc]));
  const brandProductsRaw = brandProductsAll.map((bp) => ({
    ...bp,
    product_line_name: bp.product_line_id ? lineNameMap.get(bp.product_line_id) || '' : '',
    upc: bp.universal_product_id ? upcMap.get(bp.universal_product_id) || null : null,
  }));

  const plIds = brandPriceLists.map((pl) => pl.id);
  const priceItemsAll = plIds.length
    ? await col('price_list_items').find({ price_list_id: { $in: plIds } }, { projection: { _id: 0, price_list_id: 1, brand_product_id: 1, list_price: 1 } }).toArray()
    : [];

  const priceByPlAndBp = new Map();
  for (const pli of priceItemsAll) {
    priceByPlAndBp.set(`${pli.price_list_id}:${pli.brand_product_id}`, Number(pli.list_price));
  }

  const latestBrandPlId = brandPriceLists[0]?.id || null;
  const linePlCache = new Map();
  const plOrderIndex = new Map(brandPriceLists.map((pl, idx) => [pl.id, idx]));
  const latestAnyByBp = new Map();
  for (const pli of priceItemsAll) {
    const bpId = Number(pli.brand_product_id);
    const rank = plOrderIndex.get(Number(pli.price_list_id)) ?? 999999;
    const prev = latestAnyByBp.get(bpId);
    if (!prev || rank < prev.rank) {
      latestAnyByBp.set(bpId, { list_price: Number(pli.list_price), price_list_id: Number(pli.price_list_id), rank });
    }
  }

  const candidates = [];

  for (const bp of brandProductsRaw) {
    let plId = validPriceListId;
    if (!plId) {
      const key = bp.product_line_id || 0;
      if (!linePlCache.has(key)) {
        const linePl = bp.product_line_id
          ? brandPriceLists.find((pl) => Number(pl.product_line_id) === Number(bp.product_line_id))
          : null;
        linePlCache.set(key, linePl?.id || latestBrandPlId || null);
      }
      plId = linePlCache.get(key);
    }
    let listPriceVal = plId ? priceByPlAndBp.get(`${plId}:${bp.id}`) : undefined;
    let resolvedPlId = plId;
    if (listPriceVal === undefined && !validPriceListId) {
      const latestAny = latestAnyByBp.get(Number(bp.id));
      if (latestAny) {
        listPriceVal = latestAny.list_price;
        resolvedPlId = latestAny.price_list_id;
      }
    }
    if (listPriceVal === undefined) continue;

    const listPrice = Number(listPriceVal);
    const netUnit = calcDiscountedUnitPrice(listPrice, discInfo.discount_pct);
    const cand = {
      match_type: 'brand',
      brand_product_id: bp.id,
      shop_item_id: null,
      universal_product_id: bp.universal_product_id,
      price_list_id: resolvedPlId,
      upc: bp.upc || null,
      sku: bp.brand_sku,
      name: bp.brand_product_name,
      brand_name: brand.name,
      product_line_name: bp.product_line_name || '',
      size: bp.size || '',
      specification: bp.specification || '',
      unit: bp.unit || 'Pcs',
      list_price: listPrice,
      discount_pct: discInfo.discount_pct,
      discounted_unit_price: netUnit,
    };
    cand._idx = buildProductSearchIndex(cand);
    candidates.push(cand);
  }

  // Also include Shop Items (Barrel Nipple, Pipe Hooks, Teflon Tape, etc.)
  for (const si of shopItemsRaw) {
    const listPrice = Number(si.selling_price);
    const discPct = Number(si.default_discount_pct || 0);
    const netUnit = calcDiscountedUnitPrice(listPrice, discPct);
    const cand = {
      match_type: 'shop',
      brand_product_id: null,
      shop_item_id: si.id,
      universal_product_id: null,
      price_list_id: null,
      upc: null,
      sku: si.sku,
      name: si.name,
      brand_name: 'Shop Item',
      product_line_name: 'Shop Item (Hardware)',
      size: si.size || '',
      specification: si.specification || '',
      unit: si.unit || 'Pcs',
      list_price: listPrice,
      discount_pct: discPct,
      discounted_unit_price: netUnit,
    };
    cand._idx = buildProductSearchIndex(cand);
    candidates.push(cand);
  }

  const matchedLines = lines.map((lineInput, idx) => {
    const parsed =
      typeof lineInput === 'string'
        ? parseSlipLine(lineInput) || { raw_line: lineInput, query: lineInput, quantity: 1 }
        : {
            raw_line: lineInput.raw_line || lineInput.query || '',
            query: lineInput.query || lineInput.raw_line || '',
            quantity: Math.max(0.01, Number(lineInput.quantity) || 1),
          };

    const scored = [];
    for (const c of candidates) {
      const s = scoreCandidate(parsed.query, c._idx);
      if (s > 10) scored.push({ cand: c, score: s });
    }
    scored.sort((a, b) => b.score - a.score);

    const top = scored[0] || null;
    const normQ = normalizeTextForSearch(parsed.query);
    const hasGradeSpec = GRADE_SPEC_RE.test(normQ);
    const hasSizeSpec = extractSizeTokens(normQ).length > 0;
    const tiedTop = top && top.score >= 28 ? scored.filter((x) => top.score - x.score <= 6) : [];
    const hasVariants = tiedTop.length >= 2;
    const needsExplicitChoice = tiedTop.length >= 2 && (tiedTop.length >= 3 || !hasGradeSpec || !hasSizeSpec);

    const confidence = !top
      ? 'unmatched'
      : needsExplicitChoice
        ? 'choose_variant'
        : top.score >= 48
          ? 'high'
          : top.score >= 28
            ? 'medium'
            : 'low';

    const bestMatch = !needsExplicitChoice && top && confidence !== 'unmatched' ? stripIndex(top.cand) : null;
    const rawVariants = hasVariants ? tiedTop.slice(0, 24).map((x) => ({ ...stripIndex(x.cand), score: x.score })) : [];
    const variantOptions = assignDistinctVariantLabels(rawVariants, brand.name);

    const rawSuggestions = scored.slice(0, 25).map((x) => ({ ...stripIndex(x.cand), score: x.score }));
    const suggestions = assignDistinctVariantLabels(rawSuggestions, brand.name);

    return {
      id: `line-${idx + 1}`,
      raw_line: parsed.raw_line,
      query: parsed.query,
      quantity: parsed.quantity,
      confidence,
      is_ambiguous: hasVariants,
      best_match: bestMatch,
      line_total: bestMatch ? roundMoney(bestMatch.discounted_unit_price * parsed.quantity) : 0,
      variant_options: variantOptions,
      suggestions,
    };
  });

  const matchedCount = matchedLines.filter((l) => l.best_match !== null).length;
  const estimatedGrandTotal = roundMoney(matchedLines.reduce((sum, l) => sum + (l.line_total || 0), 0));

  return {
    brand: {
      id: brand.id,
      name: brand.name,
      code: brand.code,
      discount_pct: discInfo.discount_pct,
      discount_source: discInfo.source,
    },
    matched_count: matchedCount,
    total_lines: matchedLines.length,
    estimated_grand_total: estimatedGrandTotal,
    lines: matchedLines,
    catalog_options: candidates.map(stripIndex),
  };
}

const GRADE_SPEC_RE = /\b(class\s*[a-eo]|cl\s*[a-eo]|eco|medium|med|classic|conduit|cond|sdr\s*\d+|pn\s*-?\s*\d+|sch\s*\.?\s*\d+|bs\s*en|1329|slotted|plain|fancy|max|single|heavy)\b/i;

function assignDistinctVariantLabels(options, brandName) {
  if (!options || options.length === 0) return [];
  const brandPrefixRe = new RegExp(`^${String(brandName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i');
  const trimmedNames = options.map((o) => o.name.replace(brandPrefixRe, '').trim());

  // Compute longest common word prefix across >=2 options so pills stay super concise (e.g. "Class B", "25mm", "1/2 Inch")
  let commonWordCount = 0;
  if (trimmedNames.length >= 2) {
    const splitWords = trimmedNames.map((n) => n.split(/\s+/));
    const minLen = Math.min(...splitWords.map((w) => w.length));
    for (let i = 0; i < minLen - 1; i++) {
      const w0 = splitWords[0][i].toLowerCase();
      if (splitWords.every((arr) => arr[i].toLowerCase() === w0)) {
        commonWordCount = i + 1;
      } else {
        break;
      }
    }
  }

  return options.map((o, idx) => {
    const base = trimmedNames[idx];
    const words = base.split(/\s+/);
    let label = commonWordCount > 0 && words.length > commonWordCount ? words.slice(commonWordCount).join(' ') : base;
    // Strip wrapping parentheses if the entire remaining label is "(Class B)" -> "Class B"
    if (/^\([^()]+\)$/.test(label)) {
      label = label.slice(1, -1).trim();
    }
    if (o.product_line_name && /conduit/i.test(o.product_line_name) && !/conduit/i.test(label)) {
      label = `Conduit ${label}`;
    }
    return {
      ...o,
      variant_label: label || base,
    };
  });
}
function stripIndex(cand) {
  const { _idx, ...rest } = cand;
  return rest;
}

/**
 * Extracts lines from an uploaded paper slip image using:
 * 1) Gemini Vision (if gemini_api_key configured in Company Settings or env), OR
 * 2) 100% offline local Tesseract OCR (@tesseract.js-data/eng bundled traineddata).
 */
export async function extractLinesFromSlipImage(imageBuffer, mimeType, geminiApiKey = '') {
  const key = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (key) {
    try {
      const visionResult = await extractWithGeminiVision(imageBuffer, mimeType, key);
      if (visionResult && visionResult.lines.length > 0) {
        return visionResult;
      }
    } catch (err) {
      console.warn('Gemini Vision fallback to offline OCR:', err.message);
    }
  }

  return extractWithOfflineTesseract(imageBuffer);
}

async function extractWithOfflineTesseract(imageBuffer) {
  const [{ createWorker }, engMod] = await Promise.all([
    import('tesseract.js'),
    import('@tesseract.js-data/eng').catch(() => {
      const reqFn = typeof require === 'function' ? require : createRequire(import.meta.url);
      return reqFn('@tesseract.js-data/eng');
    }),
  ]);
  const engData = engMod?.default || engMod;
  const worker = await createWorker('eng', 1, {
    langPath: engData.langPath,
    cacheMethod: 'none',
    gzip: engData.gzip !== false,
  });
  try {
    const { data } = await worker.recognize(imageBuffer);
    const rawText = (data?.text || '').trim();
    const lines = parseSlipText(rawText);
    return {
      engine: 'offline_tesseract',
      raw_text: rawText,
      lines,
    };
  } finally {
    await worker.terminate();
  }
}

async function extractWithGeminiVision(imageBuffer, mimeType, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `You are reading a customer's handwritten or printed Sanitary/Electrical material slip from a Pakistani hardware store.
Extract every ordered material line with its quantity and cleaned search query (expand common shorthand like "elbo" -> "elbow", "beral nipal" -> "barrel nipple", "4in" -> "4\\"").
Ignore store headers, dates, phone numbers, and totals.
Return ONLY valid JSON: {"raw_text": "...", "items": [{"raw_line": "...", "query": "...", "quantity": number}]}`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType || 'image/jpeg',
                data: imageBuffer.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });

  if (!resp.ok) {
    throw new Error(`Gemini Vision HTTP ${resp.status}`);
  }
  const payload = await resp.json();
  const txt = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(txt);
  const items = Array.isArray(parsed.items) ? parsed.items : [];
  const lines = items
    .map((it) => ({
      raw_line: String(it.raw_line || it.query || '').trim(),
      query: String(it.query || it.raw_line || '').trim(),
      quantity: Math.max(0.01, Number(it.quantity) || 1),
    }))
    .filter((it) => it.query.length > 0);

  return {
    engine: 'gemini_vision',
    raw_text: parsed.raw_text || lines.map((l) => l.raw_line).join('\n'),
    lines,
  };
}
