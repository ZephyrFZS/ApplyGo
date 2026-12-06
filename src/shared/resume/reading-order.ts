import { classifyResumeHeading, type ResumeBlock } from './structure';
import { RESUME_DATE_RANGE } from './dates';

export interface PdfGlyph {
  str: string;
  x: number;
  y: number;
  width?: number;
}

export interface ReadingOrderResult {
  text: string;
  blocks: ResumeBlock[];
  reordered: boolean;
  warnings: string[];
  /** Ephemeral page geometry; not persisted as profile facts. */
  columnStarts?: number[];
}

function paragraphText(paragraph: Element, ns: string | null): string {
  const parts: string[] = [];
  const walker = paragraph.ownerDocument!.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const element = node as Element;
    let owner = element.parentElement;
    while (owner && owner !== paragraph && owner.localName !== 'p') owner = owner.parentElement;
    if (owner !== paragraph || (ns && element.namespaceURI !== ns)) continue;
    if (element.localName === 't') parts.push(element.textContent ?? '');
    else if (element.localName === 'tab') parts.push('\t');
    else if (element.localName === 'br' || element.localName === 'cr') parts.push('\n');
  }
  return parts.join('');
}

function makeBlocks(
  lines: Array<{ text: string; page?: number; column?: number; table?: { index: number; row: number; col: number } }>,
  format: ResumeBlock['source']['format'],
): ResumeBlock[] {
  return lines.map((line, index) => ({
    id: `source-line-${index + 1}`,
    text: line.text,
    source: {
      format,
      line: index + 1,
      ...(line.page ? { page: line.page } : {}),
      ...(line.column !== undefined ? { column: line.column } : {}),
      ...(line.table ? { table: line.table } : {}),
    },
  }));
}

/** Join glyphs on one visual line; keep explicit spaces and insert gaps when items are clearly separated. */
export function joinPdfGlyphLine(glyphs: PdfGlyph[]): string {
  const sorted = [...glyphs].sort((a, b) => a.x - b.x);
  let text = '';
  let cursor = Number.NEGATIVE_INFINITY;
  for (const glyph of sorted) {
    if (!glyph.str) continue;
    const raw = glyph.str.replace(/[^\S\n]+/g, ' ');
    if (!raw) continue;
    const width = glyph.width && glyph.width > 0 ? glyph.width : Math.max(raw.replace(/\s/g, '').length || 1, 1) * 4;
    if (!raw.trim()) {
      if (text && !/\s$/.test(text)) text += ' ';
      cursor = Math.max(cursor, glyph.x + width);
      continue;
    }
    if (text && !/\s$/.test(text) && !/^\s/.test(raw) && glyph.x > cursor + Math.max(1.2, width * 0.12)) text += ' ';
    else if (text && !/\s$/.test(text) && /^\s/.test(raw)) text += ' ';
    text += raw.trim();
    if (/\s$/.test(raw)) text += ' ';
    cursor = Math.max(cursor, glyph.x + width);
  }
  return text.replace(/[^\S\n]+/g, ' ').trim();
}

interface PdfColumnGap {
  mid: number;
  gap: number;
}

/** Find clear gutters (largest first). Midpoint must sit in page interior. */
function glyphWidth(glyph: PdfGlyph): number {
  return glyph.width && glyph.width > 0 ? glyph.width : Math.max(glyph.str.trim().length, 1) * 4;
}
function findPdfColumnGaps(glyphs: PdfGlyph[], pageWidth: number): PdfColumnGap[] {
  const intervals = glyphs.map(g => ({ start: g.x, end: g.x + glyphWidth(g) })).sort((a,b) => a.start-b.start);
  const gaps: PdfColumnGap[] = [];
  let end = intervals[0]?.end ?? 0;
  for (const interval of intervals.slice(1)) {
    const gap = interval.start-end, mid = (interval.start+end)/2;
    if (mid > pageWidth*.18 && mid < pageWidth*.82 && gap >= pageWidth*.08) gaps.push({mid,gap});
    end = Math.max(end,interval.end);
  }
  return gaps.sort((a,b) => b.gap-a.gap);
}
function dateOnlyColumn(glyphs: PdfGlyph[]): boolean {
  return clusterPdfLines(glyphs).every(line => {
    const text=joinPdfGlyphLine(line);
    if (text.match(RESUME_DATE_RANGE)?.[0] === text) return true;
    if (!/\d{4}/.test(text)) return /^(?:present|current|expected|至今)$/i.test(text);
    return !text.replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|present|current|expected)\b/gi,'').replace(/[\d\s./–—\-年月至今日]/gu,'');
  });
}

function partitionPdfBySplits(glyphs: PdfGlyph[], splits: number[]): PdfGlyph[][] {
  const orderedSplits = [...splits].sort((a, b) => a - b);
  const buckets: PdfGlyph[][] = Array.from({ length: orderedSplits.length + 1 }, () => []);
  for (const glyph of glyphs) {
    let index = 0;
    while (index < orderedSplits.length && glyph.x >= orderedSplits[index]!) index += 1;
    buckets[index]!.push(glyph);
  }
  return buckets;
}

/** Detect clear 2–3 column gutters and emit columns left→right. No wrap/float claims. */
export function orderPdfPageGlyphs(glyphs: PdfGlyph[], pageWidth: number, pageNumber: number): ReadingOrderResult {
  // Keep whitespace glyphs so phone numbers and Latin spacing survive CID/per-glyph extraction.
  const usable = glyphs.filter((item) => item.str.length > 0);
  const contentGlyphs = usable.filter((item) => item.str.trim());
  if (contentGlyphs.length < 4 || pageWidth <= 0) {
    const lines = clusterPdfLines(usable).map(joinPdfGlyphLine).filter(Boolean);
    const numbered = lines.map((text) => ({ text, page: pageNumber }));
    return { text: numbered.map((item) => item.text).join('\n'), blocks: makeBlocks(numbered, 'pdf'), reordered: false, warnings: [] };
  }

  // Full-width headers/footers bound vertical bands; they are not column gutters.
  const columnGlyphs = contentGlyphs.filter(g => glyphWidth(g) < pageWidth*.65);
  const gaps = findPdfColumnGaps(columnGlyphs, pageWidth);

  let splits: number[] = [];
  if (gaps.length >= 2) {
    const candidate = [gaps[0]!.mid, gaps[1]!.mid].sort((a, b) => a - b);
    if (candidate[1]! - candidate[0]! >= pageWidth * 0.12) {
      const buckets = partitionPdfBySplits(columnGlyphs, candidate);
      if (buckets.every((bucket) => bucket.length >= 2)) splits = candidate;
    }
  }
  if (!splits.length && gaps[0]) {
    const mid = gaps[0].mid;
    const leftCount = columnGlyphs.filter((item) => item.x < mid).length;
    const rightCount = columnGlyphs.length - leftCount;
    if (leftCount >= 2 && rightCount >= 2) splits = [mid];
  }

  // Right-aligned dates are attached to the line's employer, not an independent column.
  if (splits.length && partitionPdfBySplits(columnGlyphs,splits).some(dateOnlyColumn)) splits=[];
  if (!splits.length) {
    const lines = clusterPdfLines(usable)
      .map(joinPdfGlyphLine)
      .filter(Boolean)
      .map((text) => ({ text, page: pageNumber }));
    return { text: lines.map((item) => item.text).join('\n'), blocks: makeBlocks(lines, 'pdf'), reordered: false, warnings: [] };
  }

  const ordered: Array<{text:string;page:number;column?:number}> = [];
  const emitColumns = (band: PdfGlyph[]) => partitionPdfBySplits(band,splits).forEach((bucket,column) => {
    ordered.push(...clusterPdfLines(bucket).map(joinPdfGlyphLine).filter(Boolean).map(text=>({text,page:pageNumber,column})));
  });
  const spanning = clusterPdfLines(usable).filter(line=>line.some(g=>glyphWidth(g)>=pageWidth*.65 && splits.some(s=>g.x<s && g.x+glyphWidth(g)>s)));
  const spanningGlyphs = new Set(spanning.flat());
  let remaining=usable.filter(g=>!spanningGlyphs.has(g));
  for(const line of spanning){
    const y=line.reduce((sum,g)=>sum+g.y,0)/line.length;
    emitColumns(remaining.filter(g=>g.y>y));remaining=remaining.filter(g=>g.y<=y);
    const text=joinPdfGlyphLine(line);if(text)ordered.push({text,page:pageNumber});
  }
  emitColumns(remaining);
  const count = splits.length+1;
  return {
    text: ordered.map((item) => item.text).join('\n'),
    blocks: makeBlocks(ordered, 'pdf'),
    columnStarts: partitionPdfBySplits(columnGlyphs,splits).map(bucket=>Math.min(...bucket.map(g=>g.x))/pageWidth),
    reordered: true,
    warnings: [
      count >= 3
        ? `第 ${pageNumber} 页检测到约 ${count} 栏版式，已按左→右重排阅读顺序；绕排与复杂分栏仍请对照原件核对。`
        : `第 ${pageNumber} 页检测到双栏版式，已按左栏→右栏重排阅读顺序，请对照原件核对。`,
    ],
  };
}

function clusterPdfLines(glyphs: PdfGlyph[]): PdfGlyph[][] {
  if (!glyphs.length) return [];
  const sorted = [...glyphs].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfGlyph[][] = [];
  const tolerance = 3.5;
  for (const glyph of sorted) {
    const current = lines[lines.length - 1];
    if (!current) {
      lines.push([glyph]);
      continue;
    }
    const avgY = current.reduce((sum, item) => sum + item.y, 0) / current.length;
    if (Math.abs(glyph.y - avgY) <= tolerance) current.push(glyph);
    else lines.push([glyph]);
  }
  return lines;
}

interface DocxLine {
  text: string;
  table?: { index: number; row: number; col: number };
  column?: number;
}

export type DocxBodyNode =
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; rows: string[][] };

function cellParagraphs(cell: Element, ns: string | null): string[] {
  const lines: string[] = [];
  for (const child of Array.from(cell.childNodes)) {
    if (!(child instanceof Element) || child.namespaceURI !== ns || child.localName !== 'p') continue;
    const text = paragraphText(child, ns);
    if (text.trim()) lines.push(text);
  }
  return lines;
}

/** Layout tables with 2–4 equal columns (content, not label/value). */
export function layoutColumnCount(rows: string[][]): number | null {
  if (rows.length < 2) return null;
  const ncol = rows[0]?.length ?? 0;
  if (ncol < 2 || ncol > 4) return null;
  if (!rows.every((row) => row.length === ncol)) return null;
  const chars = Array.from({ length: ncol }, () => 0);
  for (const row of rows) {
    for (let col = 0; col < ncol; col++) chars[col]! += row[col]!.replace(/\s/g, '').length;
  }
  if (chars.some((count) => count < 12)) return null;
  // Label/value tables keep short keys on the left; keep row-major.
  if (ncol === 2) {
    const leftLooksLikeLabels = rows.every((row) => {
      const left = row[0]!.trim();
      return left.length <= 12 && !left.includes('\n');
    });
    if (leftLooksLikeLabels) return null;
  }
  return ncol;
}

/** Reorder abstract DOCX body nodes (testable without DOMParser). */
export function orderDocxBody(nodes: DocxBodyNode[]): ReadingOrderResult {
  const lines: DocxLine[] = [];
  const warnings: string[] = [];
  let reordered = false;
  let tableIndex = 0;

  for (const node of nodes) {
    if (node.kind === 'paragraph') {
      if (node.text.trim()) lines.push({ text: node.text });
      continue;
    }
    const currentTable = tableIndex++;
    const cellLines: string[][][] = node.rows.map((row) => row.map((cell) => cell.split(/\n/).map((part) => part.trim()).filter(Boolean)));
    if (!cellLines.length) continue;

    const layoutCols = layoutColumnCount(node.rows);
    if (layoutCols) {
      reordered = true;
      for (let col = 0; col < layoutCols; col++) {
        cellLines.forEach((row, rowIndex) => {
          for (const text of row[col] ?? []) {
            lines.push({ text, column: col, table: { index: currentTable, row: rowIndex, col } });
          }
        });
      }
      warnings.push(
        layoutCols >= 3
          ? `检测到 ${layoutCols} 列版式表（表 ${currentTable + 1}），已按左→右重排；复杂绕排仍请对照原件核对。`
          : `检测到双列版式表（表 ${currentTable + 1}），已按左栏→右栏重排，请对照原件核对。`,
      );
    } else {
      cellLines.forEach((row, rowIndex) => {
        row.forEach((cell, col) => {
          for (const text of cell) {
            lines.push({ text, table: { index: currentTable, row: rowIndex, col } });
          }
        });
      });
    }
  }

  const blocks = makeBlocks(lines, 'docx');
  return {
    text: lines.map((item) => item.text).join('\n'),
    blocks,
    reordered,
    warnings: [...new Set(warnings)],
  };
}

/** Walk DOCX body: layout 2-col tables become column-major; others stay document order. */
export function orderDocxDocumentXml(xml: string): ReadingOrderResult {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DOCX 含不支持的 XML 声明。');
  if (typeof DOMParser === 'undefined') throw new Error('当前环境缺少 DOMParser，无法解析 DOCX。');
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  if (dom.getElementsByTagName('parsererror').length) throw new Error('DOCX 的正文结构已损坏。');
  const ns = dom.documentElement.namespaceURI;
  if (!['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(ns ?? '')) {
    throw new Error('DOCX 正文不是支持的 Word 文档。');
  }
  const body = dom.getElementsByTagNameNS(ns, 'body')[0];
  if (!body) throw new Error('DOCX 缺少正文。');

  const nodes: DocxBodyNode[] = [];
  for (const child of Array.from(body.childNodes)) {
    if (!(child instanceof Element) || child.namespaceURI !== ns) continue;
    if (child.localName === 'p') {
      const text = paragraphText(child, ns);
      if (text.trim()) nodes.push({ kind: 'paragraph', text });
      continue;
    }
    if (child.localName !== 'tbl') continue;
    const rows: string[][] = [];
    for (const rowNode of Array.from(child.childNodes)) {
      if (!(rowNode instanceof Element) || rowNode.namespaceURI !== ns || rowNode.localName !== 'tr') continue;
      const cells: string[] = [];
      for (const cellNode of Array.from(rowNode.childNodes)) {
        if (!(cellNode instanceof Element) || cellNode.namespaceURI !== ns || cellNode.localName !== 'tc') continue;
        cells.push(cellParagraphs(cellNode, ns).join('\n'));
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length) nodes.push({ kind: 'table', rows });
  }
  return orderDocxBody(nodes);
}

export function joinReadingOrderPages(pages: ReadingOrderResult[]): ReadingOrderResult {
  const sidebarContinuation = pages.length > 1 && pages.every(p=>p.columnStarts?.length===2 && p.blocks.length>0 && p.blocks.every(b=>b.source.column!==undefined)) &&
    pages.every(p=>p.columnStarts!.every((x,i)=>Math.abs(x-pages[0]!.columnStarts![i]!)<=.03)) &&
    pages.every(p=>{
      const side=p.blocks.filter(b=>b.source.column===0);
      return side.some(b=>classifyResumeHeading(b.text)?.kind==='boundary') && !side.some(b=>classifyResumeHeading(b.text)?.kind==='known');
    }) && pages[0]!.blocks.some(b=>b.source.column===1 && classifyResumeHeading(b.text)?.kind==='known') &&
    pages.slice(1).every(p=>/^[•●·*\-]/.test(p.blocks.find(b=>b.source.column===1)?.text.trim()??''));
  const orderedPages=sidebarContinuation ? [
    ...pages.map(p=>({...p,blocks:p.blocks.filter(b=>b.source.column===0)})),
    ...pages.map(p=>({...p,blocks:p.blocks.filter(b=>b.source.column===1)})),
  ] : pages;
  const blocks: ResumeBlock[] = [];
  const warnings: string[] = [];
  const pageTexts: string[] = [];
  let reordered = false;
  let line = 1;
  for (const page of orderedPages) {
    reordered = reordered || page.reordered;
    warnings.push(...page.warnings);
    const pageLines: string[] = [];
    for (const block of page.blocks) {
      blocks.push({
        ...block,
        id: `source-line-${line}`,
        source: { ...block.source, line },
      });
      pageLines.push(block.text);
      line += 1;
    }
    if (pageLines.length) pageTexts.push(pageLines.join('\n'));
  }
  if(sidebarContinuation)warnings.push('检测到栏位稳定的侧栏与项目符号续段，已连续输出跨页主栏；请对照原件核对。');
  return {
    text: pageTexts.join('\n\n').trim(),
    blocks,
    reordered,
    warnings: [...new Set(warnings)],
  };
}
