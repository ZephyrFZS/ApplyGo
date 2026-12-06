// All fixture content is fictional; no user documents or external services are used.
import { ZipWriter, Uint8ArrayWriter, TextReader } from '@zip.js/zip.js';
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const lines = ['姓名：虚构文档用户', '邮箱：document@example.com', '手机号：13800000000', '教育经历', '学校：虚构测试大学', '学历：硕士', '专业：软件工程', '入学时间：2024-09', '毕业时间：2026-10', '项目经历', '项目名称：虚构导入工具', '角色：产品经理', '开始时间：2026', '结束时间：至今', '描述：用于本地解析验收，未上传任何真实资料。'];
const escape = (text) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const contentTypes = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
async function docx(filename, paragraphs, options = {}) {
 const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers:false, useCompressionStream:true });
 await writer.add('[Content_Types].xml',new TextReader(contentTypes));
 await writer.add('word/document.xml',new TextReader('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paragraphs.map((text)=>'<w:p><w:r><w:t>'+escape(text)+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>'),options);
 await writeFile(path.join(root,filename),await writer.close());
}
function pdf(filename, textLines, encrypted = false) {
 const content = textLines.length ? 'BT /F1 12 Tf 72 760 Td '+textLines.map((text,index)=>(index?'0 -18 Td ':'')+'('+text.replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)')+') Tj').join('\n')+' ET' : '0 0 20 20 re S';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`];
 if(encrypted) objects.push('<< /Filter /Standard /V 1 /R 2 /Length 40 /O <'+ '00'.repeat(32)+'> /U <'+'00'.repeat(32)+'> /P -4 >>');
 let out='%PDF-1.7\n';const offsets=[0];objects.forEach((object,index)=>{ offsets.push(Buffer.byteLength(out));out+=`${index+1} 0 obj\n${object}\nendobj\n`; });
 const xref=Buffer.byteLength(out);out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R ${encrypted?'/Encrypt 6 0 R /ID [<00000000000000000000000000000000><00000000000000000000000000000000>]':''} >>\nstartxref\n${xref}\n%%EOF\n`;
 return writeFile(path.join(root,filename),out);
}
await docx('resume.docx',lines);
await docx('resume-additional.docx', ['姓名：补充映射测试用户', '求职意向：产品经理、产品运营 ｜ 3 年经验 ｜ 随时到岗', '意向城市：杭州、上海', '专业技能', 'SQL、Python、Figma；负责需求分析。', '证书', '2024.06 软件设计师', '获奖经历', '奖项名称：优秀毕业生', '获奖时间：2021', '颁发机构：虚构大学', '语言能力', '英语 IELTS 7.0', '自我介绍', '关注产品增长与数据分析。']);
await docx('resume-layout.docx', ['张三', '13800000000 | layout@example.com', '教育背景', '2024.09—2026.10 虚构大学 计算机科学 硕士', '实习经历', '示例科技有限公司 产品经理实习生 2025.06—2025.09', '• 完成用户访谈与需求整理。', '项目经历', '简历导入工具 产品经理 2026.03—2026.05', '• 支持文档导入和字段核对。']);
await docx('oversized-xml.docx',['x'.repeat(2*1024*1024+1)]);
await docx('encrypted.docx',['private fictional text'], {password:'fictional-fixture-secret',encryptionStrength:3});
await pdf('resume.pdf',['Name: Fictional PDF User','Email: pdf@example.com','Phone: 13800000000','Education: source text only']);
await pdf('scan.pdf',[]);
await pdf('encrypted.pdf',['private fixture'],true);
await writeFile(path.join(root,'broken.pdf'),'%PDF-1.7\nnot a valid document');
await writeFile(path.join(root,'fake.docx'),'not a ZIP archive');
await writeFile(path.join(root,'legacy.doc'),Buffer.from([0xd0,0xcf,0x11,0xe0]));
console.log('Generated fictional PDF/DOCX fixtures.');
// A small Type0/CID PDF with a local predefined CMap and an explicit ToUnicode map.
const simpleCjkLines = ['姓名：虚构PDF用户', '邮箱：cjk@example.com', '教育经历', '学校：虚构中文大学', '学历：硕士', '开始时间：2024-09', '结束时间：2026-10'];
async function cjkPdf(filename, cjkLines) {
const hex = (text) => Buffer.from(text, 'utf16le').swap16().toString('hex');
const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /FictionalUnicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange '+[...new Set(cjkLines.join(''))].length+' beginbfchar '+[...new Set(cjkLines.join(''))].map(char=>'<'+hex(char)+'> <'+hex(char)+'>').join('\n')+' endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
const fontSize = Math.min(12, Math.floor(520 / Math.max(...cjkLines.map((line) => line.length))));
const cjkContent=`BT /F1 ${fontSize} Tf 72 760 Td `+cjkLines.map((line,index)=>(index?'0 -20 Td ':'')+'<'+hex(line)+'> Tj').join('\n')+' ET';
const cjkObjects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>',`<< /Length ${Buffer.byteLength(cjkContent)} >>\nstream\n${cjkContent}\nendstream`,'<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 8 0 R /DW 1000 >>',`<< /Length ${Buffer.byteLength(cmap)} >>\nstream\n${cmap}\nendstream`,'<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 680 /StemV 80 >>'];
let cjk='%PDF-1.7\n';const cjkOffsets=[0];cjkObjects.forEach((object,index)=>{cjkOffsets.push(Buffer.byteLength(cjk));cjk+=`${index+1} 0 obj\n${object}\nendobj\n`;});const cjkXref=Buffer.byteLength(cjk);cjk+=`xref\n0 9\n0000000000 65535 f \n`+cjkOffsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n${cjkXref}\n%%EOF\n`;await writeFile(path.join(root,filename),cjk);
}
await cjkPdf('resume-cjk.pdf', simpleCjkLines);
await cjkPdf('resume-spaced.pdf', (await readFile(path.join(root,'resume-spaced.txt'),'utf8')).trim().split('\n'));
