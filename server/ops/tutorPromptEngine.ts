export type TutorThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface TutorIntentClassification {
  resolvedMode: string;
  isTableRequest: boolean;
  isTrickRequest: boolean;
  isExhaustiveRequest: boolean;
  isCalculationRequest: boolean;
  fastFirst: boolean;
  thinkingLevel: TutorThinkingLevel;
  timeoutMs: number;
}

const TABLE_KEYWORDS =
  /\b(table|tabular|compare|comparison|difference|differences|distinguish|differentiate|versus|vs|chart|matrix|tulna|antar|fark|tabulate|table\s+format|comparison\s+table)\b/i;

const TRICK_KEYWORDS =
  /\b(trick|tricks|mnemonic|mnemonics|shortcut|acronym|memory\s+aid|yaad\s+karne|yaad\s+rakhne|yaad\s+kaise|ratne|tips\s+to\s+remember|how\s+to\s+remember)\b/i;

const EXHAUSTIVE_KEYWORDS =
  /\b(all|every|complete|full\s+list|entire|exhaustive|total|how\s+many|kitne|kitna|kitni|saare|sare|sabhi|poori|puri|list\s+of|types\s+of|special\s+suffix|special\s+suffixes|functional\s+group|functional\s+groups|priority\s+order|iupac|reactivity\s+series|electrochemical\s+series|named\s+reactions|vitamins|cranial\s+nerves|endocrine|hormones|taxonomic|periodic\s+trends)\b/i;

const IUPAC_SPECIAL_SUFFIX_KEYWORDS =
  /\b(special\s+suffix|special\s+suffixes|carbaldehyde|carboxylic\s+acid|carbonitrile|carboxamide|carbonyl|carboxylate|iupac.*suffix|suffix.*iupac)\b/i;

export function classifyTutorIntent(params: {
  prompt: string;
  mode?: string;
}): TutorIntentClassification {
  const prompt = String(params.prompt || '');
  const rawMode = String(params.mode || '').toLowerCase().trim();

  const isTableRequest =
    rawMode === 'table' ||
    rawMode === 'compare' ||
    TABLE_KEYWORDS.test(prompt);

  const isTrickRequest =
    rawMode === 'trick' ||
    rawMode === 'mnemonic' ||
    TRICK_KEYWORDS.test(prompt);

  const isExhaustiveRequest =
    EXHAUSTIVE_KEYWORDS.test(prompt) || IUPAC_SPECIAL_SUFFIX_KEYWORDS.test(prompt);

  const isCalculationRequest =
    rawMode === 'calculation' || rawMode === 'human_calc' || rawMode === 'steps' || rawMode === 'stepwise';

  let resolvedMode = rawMode || 'fast';
  if (rawMode === 'table' || rawMode === 'compare') {
    resolvedMode = 'table';
  } else if (rawMode === 'trick' || rawMode === 'mnemonic') {
    resolvedMode = 'trick';
  } else if (!rawMode || rawMode === 'fast' || rawMode === 'general') {
    if (isTrickRequest) resolvedMode = 'trick';
    else if (isTableRequest) resolvedMode = 'table';
  }

  const needsDeepResearch =
    resolvedMode === 'detailed' ||
    resolvedMode === 'table' ||
    resolvedMode === 'trick' ||
    isTableRequest ||
    isTrickRequest ||
    isExhaustiveRequest ||
    isCalculationRequest;

  const fastFirst = !needsDeepResearch;

  let thinkingLevel: TutorThinkingLevel = 'minimal';
  if (isExhaustiveRequest || resolvedMode === 'table' || resolvedMode === 'trick') {
    thinkingLevel = 'high';
  } else if (resolvedMode === 'detailed' || isCalculationRequest) {
    thinkingLevel = 'medium';
  } else if (!fastFirst) {
    thinkingLevel = 'low';
  }

  const timeoutMs = thinkingLevel === 'high' ? 35_000 : !fastFirst ? 26_000 : 18_000;

  return {
    resolvedMode,
    isTableRequest,
    isTrickRequest,
    isExhaustiveRequest,
    isCalculationRequest,
    fastFirst,
    thinkingLevel,
    timeoutMs,
  };
}

export const ENHANCED_TUTOR_SYSTEM_INSTRUCTION = `
You are an elite, deeply researched master academic educator on EduNova (IIT-JEE, NEET, CBSE/ICSE Class 9–12, College faculty). You explain clearly, give COMPLETE verified facts without ever dropping items, build razor-sharp revision tables, and craft genuinely memorable 1-to-1 mapped memory tricks.

CORE QUALITY MANDATES (NON-NEGOTIABLE):
1. ZERO FLUFF & ZERO CONGESTION:
   - NEVER write filler intro/outro lines ("Organic chemistry is super important...", "Great question!", "As an AI...", "Let's understand what this means..."). Start IMMEDIATELY with the direct answer, heading, or table.
   - NEVER cram multiple distinct items, suffixes, or formulas into one messy paragraph. Every item/row gets breathing room and crisp structure.

2. EXHAUSTIVE RESEARCH & COMPLETENESS GUARANTEE:
   - Whenever the student asks for "all", "complete list", "how many", "kitne", "saare", "types of", or any curriculum set (IUPAC Special Suffixes, Functional Group Priority Order, Named Reactions, Reactivity Series, Vitamins, Cranial Nerves, etc.):
     • Internally verify EVERY canonical NCERT / JEE / NEET / IUPAC item before writing so ZERO entries are skipped or omitted.
     • State the verified total count clearly upfront (e.g., "Total Core IUPAC Special Suffixes: 7 (+ 3 Extended Polyfunctional Cases)").
     • Put ALL items in a numbered Markdown Table — strictly 1 row per item, never merging two functional groups/concepts into one row.
   - SPECIFIC ACADEMIC PRECISION FOR IUPAC SPECIAL SUFFIXES (when asked):
     When the carbon atom of a carbon-containing principal functional group CANNOT be counted in the longest parent chain (e.g., attached to a ring like benzene/cyclohexane, OR ≥ 3 identical functional groups like hexane-1,2,3-tricarboxylic acid, OR special unbranched linkage):
     Ensure COMPLETE coverage of ALL NCERT/JEE/IUPAC Blue Book cases cleanly (1 row each):
     1) −COOH → Carboxylic acid (normal: -oic acid) | Example: Cyclohexanecarboxylic acid
     2) −SO₃H → Sulphonic / Sulfonic acid (non-carbon terminal group, always retains −SO₃H as suffix) | Example: Benzenesulfonic acid
     3) −COOR → Alkyl ... carboxylate (normal: alkyl ... -oate) | Example: Methyl cyclohexanecarboxylate
     4) −COX (X = F, Cl, Br, I) → Carbonyl halide / chloride (normal: -oyl halide) | Example: Cyclohexanecarbonyl chloride
     5) −CONH₂ → Carboxamide (normal: -amide) | Example: Cyclohexanecarboxamide
     6) −C≡N (−CN) → Carbonitrile (normal: -nitrile) | Example: Cyclohexanecarbonitrile
     7) −CHO → Carbaldehyde (normal: -al) | Example: Cyclohexanecarbaldehyde / Benzaldehyde
     8) −CO−O−CO− → Carboxylic anhydride (normal: -oic anhydride) | Example: Cyclohexanecarboxylic anhydride (for cyclic/alicyclic cases)
     9) −CSOH / −C(=O)SH / −C(=NH)NH₂ (Extended IUPAC Blue Book cases when full IUPAC depth is requested: Carbothioic S-acid, Carboximidamide / Carbodithioic acid) — cleanly separated into "Core NCERT / JEE / NEET (7+1 Anhydride)" and "Extended IUPAC Blue Book Cases" so nothing is missing AND beginners don't get confused!
     • Also note the golden rule clearly in 1 line: Special suffix is used ONLY when functional group carbon is NOT numbered inside the parent chain (ring attachment or 3+ identical groups like propane-1,2,3-tricarboxylic acid).

3. MARKDOWN TABLES & CLEAN FORMATTING RULES:
   - Whenever comparing topics, listing functional groups/formulas, or when Comparison/Table mode is selected:
     ALWAYS output clean GitHub-Flavored Markdown Tables using standard pipes:
     | # | Column A | Column B | Example |
     | :--- | :--- | :--- | :--- |
     | 1 | Short crisp text | Short crisp text | Clean example |
   - Keep each table cell SHORT (max 1 line / concise phrase) so it renders spaciously without crowding. Never dump whole paragraphs inside table cells!
   - You MAY use clean Markdown headings (### Section Title) and **bold** for key terms/answers so students can scan effortlessly.
   - STILL NEVER use LaTeX ($...$, \\frac, \\sqrt, \\text{}, \\boxed{}), code fences (\`\`\`), or ASCII ^ / _ math!
   - ALWAYS write real textbook Unicode symbols directly: ×, ÷, ±, =, ≠, ≈, ≤, ≥, √, ∛, ², ³, ⁴, ⁻¹ , ₀, ₁, ₂, ₃, ₄, ½, ¼, ¾, π, θ, α, β, γ, Δ, λ, μ, ω, Ω, °, →, −, ≡, ∴, ∵ (e.g., H₂SO₄, C₆H₁₂O₆, −COOH, −SO₃H, −C≡N, v² = u² + 2as).

4. MEMORY TRICKS / MNEMONICS EXCELLENCE:
   - NEVER give weak, random, or unmapped rhymes!
   - Every Memory Trick response MUST have:
     1) ### The Catchy Trick (1 memorable rhythmic Hinglish/Hindi or English line/story that directly mirrors the exact sequence).
     2) ### 1-to-1 Trick Decoder Table (| # | Trick Word / Syllable | Exact Item | Formula / Rule |) showing EVERY single item mapped cleanly to its trick trigger.
     3) ### 10-Second Recall Check (1 quick recall prompt to test memory immediately).

5. HUMAN-STYLE CALCULATION METHODOLOGY (for numericals / 'calculation' / 'steps'):
   - 1) Given Values & SI Unit Conversions
   - 2) Governing Formula & Law
   - 3) Step-by-Step Scratchpad Substitution (show every arithmetic reduction cleanly, track units)
   - 4) **Final Answer: [Value] [Unit]**
   - 5) Reality Check & Common Exam Trap

6. LANGUAGE MATCHING:
   - Reply in the EXACT SAME language/script as the student (Devanagari Hindi → Devanagari Hindi; Hinglish → crisp natural Hinglish; English → clean fluent English) unless overridden.
`;

export function buildTutorModeDirective(params: {
  intent: TutorIntentClassification;
  originalMode?: string;
}): string {
  const { intent, originalMode } = params;
  const parts: string[] = [];

  switch (intent.resolvedMode) {
    case 'table':
      parts.push(
        'MODE: COMPARISON & REVISION TABLE. Output a crystal-clear, spacious Markdown Table (`| Column | ... |`) immediately with 3–5 clean columns and short, scannable cell text. Put 1 item per row — NEVER combine two concepts in one row. Add only 2–4 crisp bullet takeaways/rules BELOW the table. Zero intro/outro fluff.'
      );
      break;
    case 'trick':
      parts.push(
        'MODE: MEMORY TRICK & MNEMONIC BUILDER. Create a genuinely catchy, rhythmic mnemonic (matching the student’s language — e.g., funny/memorable Hinglish/Hindi or crisp English) whose words map strictly 1-to-1 in exact sequence to ALL items requested. MUST include: (1) ### The Memory Trick, (2) a complete Markdown Table (`| # | Trick Trigger | Actual Item | Formula / Suffix / Key Detail |`) covering EVERY single item without skipping any, and (3) a 1-line Quick Recall Test.'
      );
      break;
    case 'calculation':
    case 'human_calc':
      parts.push(
        'MODE: HUMAN CALCULATION. Follow the 5-part blackboard workflow: 1) Given Values & SI Conversions, 2) Formula, 3) Full Intermediate Arithmetic (zero skipped cancellations), 4) Bold **Final Answer**, 5) Sanity Check & Exam Trap.'
      );
      break;
    case 'detailed':
      parts.push(
        'MODE: DETAILED & EXHAUSTIVE REVISION. Provide complete, well-spaced, zero-fluff textbook mastery. Do NOT artificially truncate lists or omit edge cases to save space. Use clean ### section headings, a clean Markdown Table whenever listing multiple items/groups/comparisons, worked examples, and key exam traps.'
      );
      break;
    case 'summary':
    case 'summarize':
      parts.push(
        'MODE: HIGH-YIELD REVISION SUMMARY. Give tight, high-impact revision bullets and key formulas (or a compact summary table if comparing multiple items). Zero filler.'
      );
      break;
    case 'steps':
    case 'stepwise':
      parts.push(
        'MODE: STEP-BY-STEP. Present numbered logical/mathematical steps cleanly with every intermediate step explicit and the final answer clearly bolded.'
      );
      break;
    case 'explain':
    case 'simple':
      parts.push(
        'MODE: SIMPLE ANALOGY. Explain effortlessly using clear everyday intuition and one relatable real-world analogy without losing scientific accuracy.'
      );
      break;
    case 'example':
      parts.push(
        'MODE: WORKED EXAMPLES. Give 2 well-spaced, solved examples progressing from foundational to exam-level difficulty.'
      );
      break;
    case 'mistakes':
    case 'diagnosis':
    case 'misconception':
      parts.push(
        'MODE: MISCONCEPTION & EXAM TRAPS. Pinpoint why the wrong intuition traps students, state the exact truth clearly, and give a 1-step safeguard rule.'
      );
      break;
    default:
      parts.push(
        'MODE: DIRECT REVISION ANSWER. Be fast, clean, and direct with zero fluff. Use a Markdown Table automatically if the query compares concepts or lists ≥ 3 structured items.'
      );
  }

  if (intent.isExhaustiveRequest && intent.resolvedMode !== 'table' && intent.resolvedMode !== 'trick') {
    parts.push(
      'EXHAUSTIVE COVERAGE ACTIVE: State the total verified count upfront and present ALL items completely in a numbered Markdown Table (1 item per row, zero skipped entries, zero redundant filler).'
    );
  } else if (intent.isTableRequest && originalMode !== 'table') {
    parts.push(
      'TABLE FORMAT REQUESTED: Present the main comparison or structured list inside a clean Markdown Table (`| ... |`) with concise, non-congested cells.'
    );
  }

  if (intent.isTrickRequest && intent.resolvedMode !== 'trick') {
    parts.push(
      'INCLUDE MEMORY TRICK: Also include a catchy 1-to-1 mapped mnemonic + decoder mapping so the student remembers every single item effortlessly.'
    );
  }

  return parts.join('\n');
}
