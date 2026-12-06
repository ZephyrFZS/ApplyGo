import { expect, it } from 'vitest';
import { hasLargeRaster, shouldOcrPage } from '../../src/shared/resume/pdf-ocr-policy';
const ops = { save: 1, restore: 2, transform: 3, paintImageXObject: 4, paintInlineImageXObject: 5, paintImageMaskXObject: 6, paintImageXObjectRepeat: 7, paintImageMaskXObjectRepeat: 8 };
it('正文大图和文字页脚组合触发 OCR，完整文本和小 logo 不触发额外 OCR', () => {
  const large = hasLargeRaster({ fnArray: [1,3,4,2], argsArray: [[],[700,0,0,900,0,50],['scan'],[]] }, ops, 700*950);
  const logo = hasLargeRaster({ fnArray: [1,3,4,2], argsArray: [[],[50,0,0,50,0,50],['logo'],[]] }, ops, 700*950);
  expect(large).toBe(true); expect(logo).toBe(false);
  expect(shouldOcrPage('Scanned document exported by office scanner', false, false, large)).toBe(true);
  expect(shouldOcrPage('Scanned document exported by office scanner', false, false, logo)).toBe(false);
  expect(shouldOcrPage('完整文本'.repeat(200), false, true, large)).toBe(false);
  expect(shouldOcrPage('完整文本'.repeat(200), true, true, false)).toBe(true);
});
it('矩阵的保存恢复及复合变换不污染后续图像面积', () => {
  expect(hasLargeRaster({ fnArray: [1,3,2,4], argsArray: [[],[700,0,0,900,0,50],[],['small']] }, ops,700*950)).toBe(false);
  expect(hasLargeRaster({ fnArray: [3,3,4], argsArray: [[2,0,0,2,0,0],[350,0,0,450,0,0],['scan']] }, ops,700*950)).toBe(true);
});
