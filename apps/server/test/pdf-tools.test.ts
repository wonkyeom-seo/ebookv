import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseBboxPageOutput, parsePdfInfoOutput } from '../src/pdf-tools.js';
import { buildBookId, createSnippet } from '../src/utils.js';

describe('pdf-tools', () => {
  it('parses pdfinfo output', () => {
    const parsed = parsePdfInfoOutput(`
Title:          Sample
Pages:          184
Page size:      595.276 x 841.89 pts (A4)
`);

    assert.equal(parsed.pageCount, 184);
    assert.equal(parsed.pageWidthPts, 595.276);
    assert.equal(parsed.pageHeightPts, 841.89);
  });

  it('creates stable book identifiers', () => {
    assert.equal(buildBookId('국어/book.pdf'), buildBookId('국어/book.pdf'));
    assert.notEqual(buildBookId('국어/book.pdf'), buildBookId('수학/book.pdf'));
  });

  it('creates readable search snippets', () => {
    const snippet = createSnippet('교과서 본문에서 중요한 용어를 검색하는 예시 문장입니다.', '용어');
    assert.match(snippet, /용어/);
  });

  it('extracts bbox text blocks', () => {
    const page = parseBboxPageOutput(`
      <html>
        <body>
          <doc>
            <page width="600" height="800">
              <flow>
                <block>
                  <line xMin="60" yMin="100" xMax="220" yMax="124">
                    <word xMin="60" yMin="100" xMax="120" yMax="124">교과서</word>
                    <word xMin="132" yMin="100" xMax="220" yMax="124">예시</word>
                  </line>
                </block>
              </flow>
            </page>
          </doc>
        </body>
      </html>
    `, 1);

    assert.equal(page.blocks.length, 1);
    assert.equal(page.blocks[0]?.text, '교과서 예시');
    assert.equal(page.widthPts, 600);
    assert.equal(page.heightPts, 800);
  });
});
