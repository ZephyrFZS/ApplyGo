/** Pixel-free scan detection: combine the text layer's coverage with large raster images. */
export function textNeedsScanCheck(text: string, textInBody: boolean): boolean {
  return text.replace(/\s/g, '').length < 200 || !textInBody;
}
export function shouldOcrPage(text: string, force: boolean, textInBody: boolean, largeRaster: boolean): boolean {
  return force || text.replace(/\s/g, '').length < 20 || (largeRaster && textNeedsScanCheck(text, textInBody));
}
type Matrix = [number, number, number, number, number, number];
function multiply(a: Matrix, b: number[]): Matrix {
  return [a[0]*b[0]!+a[2]*b[1]!, a[1]*b[0]!+a[3]*b[1]!, a[0]*b[2]!+a[2]*b[3]!, a[1]*b[2]!+a[3]*b[3]!, a[0]*b[4]!+a[2]*b[5]!+a[4], a[1]*b[4]!+a[3]*b[5]!+a[5]];
}
export function hasLargeRaster(list: { fnArray: ArrayLike<number>; argsArray: unknown[] }, ops: Record<string, number>, pageArea: number): boolean {
  if (!Number.isFinite(pageArea) || pageArea <= 0) return false;
  let matrix: Matrix = [1,0,0,1,0,0]; const stack: Matrix[] = [];
  for (let i=0; i<list.fnArray.length; i++) {
    const fn = list.fnArray[i]; const args = list.argsArray[i];
    if (fn === ops['save']) stack.push([...matrix]);
    else if (fn === ops['restore']) matrix = stack.pop() ?? [1,0,0,1,0,0];
    else if (fn === ops['transform'] && Array.isArray(args) && args.length === 6 && args.every((part) => typeof part === 'number' && Number.isFinite(part))) matrix = multiply(matrix, args);
    else {
      let area = Math.abs(matrix[0]*matrix[3]-matrix[1]*matrix[2]);
      if (fn === ops['paintImageXObjectRepeat'] || fn === ops['paintImageMaskXObjectRepeat']) {
        if (!Array.isArray(args) || typeof args[1] !== 'number' || typeof args[2] !== 'number') continue;
        area *= Math.abs(args[1]*args[2]);
      } else if (![ops['paintImageXObject'], ops['paintInlineImageXObject'], ops['paintImageMaskXObject']].includes(fn)) continue;
      if (Number.isFinite(area) && area / pageArea >= .25) return true;
    }
  }
  return false;
}
