import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTutorModeDirective,
  classifyTutorIntent,
} from '../server/ops/tutorPromptEngine.ts';
import { humanizeAIRichText, humanizeAIText } from '../src/lib/humanizeText.ts';
import { parseStudyBlocks, tableBlockToCsv } from '../src/lib/markdownBlocks.ts';

test('classifyTutorIntent routes IUPAC special suffixes, comparison tables, and memory tricks to deep non-lite reasoning', () => {
  const suffixIntent = classifyTutorIntent({
    prompt: 'Mujhe IUPAC ke saare special suffix batao aur yaad karne ki trick bhi do',
    mode: 'detailed',
  });
  assert.equal(suffixIntent.isExhaustiveRequest, true);
  assert.equal(suffixIntent.isTrickRequest, true);
  assert.equal(suffixIntent.fastFirst, false);
  assert.equal(suffixIntent.thinkingLevel, 'high');

  const tableIntent = classifyTutorIntent({
    prompt: 'Compare SN1 and SN2 reactions in table format',
    mode: 'fast',
  });
  assert.equal(tableIntent.resolvedMode, 'table');
  assert.equal(tableIntent.isTableRequest, true);
  assert.equal(tableIntent.fastFirst, false);
  assert.equal(tableIntent.thinkingLevel, 'high');

  const trickIntent = classifyTutorIntent({
    prompt: 'Koi achhi si yaad karne ki trick batao periodic table group 17 ke liye',
    mode: 'trick',
  });
  assert.equal(trickIntent.resolvedMode, 'trick');
  assert.equal(trickIntent.isTrickRequest, true);
  assert.equal(trickIntent.fastFirst, false);
  assert.equal(trickIntent.thinkingLevel, 'high');

  const directive = buildTutorModeDirective({ intent: suffixIntent, originalMode: 'detailed' });
  assert.match(directive, /EXHAUSTIVE COVERAGE ACTIVE/);
  assert.match(directive, /INCLUDE MEMORY TRICK/);
});

test('humanizeAIRichText preserves Markdown tables, bold markers, and headings while cleaning formulas', () => {
  const sample = `### IUPAC Special Suffixes (Total: 7)

| # | Functional Group | Formula | Special Suffix | Example |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Carboxylic acid | -COOH | **-carboxylic acid** | Cyclohexanecarboxylic acid |
| 2 | Sulfonic acid | $H_2SO_4$ / $-SO_3H$ | **-sulfonic acid** | Benzenesulfonic acid |

1. Note: $v^2 = u^2 + 2as$ and C_6H_12O_6 -> energy.`;

  const rich = humanizeAIRichText(sample);
  assert.match(rich, /^### IUPAC Special Suffixes/m);
  assert.match(rich, /\| :--- \| :--- \|/);
  assert.match(rich, /\*\*-carboxylic acid\*\*/);
  assert.match(rich, /H₂SO₄/);
  assert.match(rich, /C₆H₁₂O₆ → energy/);
  assert.match(rich, /v² = u² \+ 2as/);

  const plain = humanizeAIText(sample);
  assert.equal(plain.includes('**'), false);
  assert.equal(plain.includes('###'), false);
});

test('parseStudyBlocks parses Markdown tables cleanly alongside headings, lists, and CSV export', () => {
  const md = `### Complete Suffix Table

| # | Group | Suffix |
| :--- | :--- | :--- |
| 1 | **-COOH** | -carboxylic acid |
| 2 | **-CHO** | -carbaldehyde |

- Use when carbon is not in parent chain.
- Keep rows clean.

**Final Answer: 7 core special suffixes**`;

  const blocks = parseStudyBlocks(md);
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[1]?.type, 'table');
  if (blocks[1]?.type === 'table') {
    assert.deepEqual(blocks[1].headers, ['#', 'Group', 'Suffix']);
    assert.equal(blocks[1].rows.length, 2);
    assert.equal(blocks[1].rows[0]?.[2], '-carboxylic acid');
    const csv = tableBlockToCsv(blocks[1].headers, blocks[1].rows);
    assert.match(csv, /#,Group,Suffix/);
    assert.match(csv, /1,-COOH,-carboxylic acid/);
  }
  assert.equal(blocks[2]?.type, 'ul');
  assert.equal(blocks[3]?.type, 'highlight');
});
