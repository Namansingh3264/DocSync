import { marked } from 'marked';
import JSZip from 'jszip'
import mammoth from 'mammoth';

export interface ParsedDocumentResult {
  title: string;
  content: string;
  fileType: 'txt' | 'md' | 'docx' | 'unknown';
  originalFileName: string;
}

export function cleanTitleFromFileName(fileName: string): string {
  // Strip extension and replace underscores/dashes with spaces
  const nameWithoutExt = fileName.replace(/\.[^/.]+$/, '');
  const clean = nameWithoutExt.replace(/[-_]+/g, ' ').trim();
  if (!clean) return 'Untitled Document';
  // Capitalize first letter of each word
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function parseUploadedFile(
  fileBuffer: Buffer | ArrayBuffer,
  fileName: string
): Promise<ParsedDocumentResult> {
  const ext = fileName.split('.').pop()?.toLowerCase();
  const title = cleanTitleFromFileName(fileName);
  const buffer = Buffer.isBuffer(fileBuffer) ? fileBuffer : Buffer.from(fileBuffer);

  if (ext === 'md' || ext === 'markdown') {
    const rawText = new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    // Parse markdown to HTML
    const html = await marked.parse(rawText, { gfm: true, breaks: true });
    return {
      title,
      content: html,
      fileType: 'md',
      originalFileName: fileName,
    };
  }

  if (ext === 'txt') {
    const rawText = new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    // Convert plain text lines into paragraphs
    const paragraphs = rawText
      .split(/\r?\n\r?\n/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => {
        const escaped = para
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\r?\n/g, '<br />');
        return `<p>${escaped}</p>`;
      })
      .join('');

    return {
      title,
      content: paragraphs || '<p></p>',
      fileType: 'txt',
      originalFileName: fileName,
    };
  }

  if (ext === 'docx') {
    const zip=await JSZip.loadAsync(buffer)
    const entries=Object.values(zip.files)
    const bytes=entries.reduce((sum,item)=>sum+((item as unknown as {_data?:{uncompressedSize:number}})._data?.uncompressedSize||0),0)
    if(!zip.file('word/document.xml')||entries.length>500||bytes>8000000)throw Error('Invalid or oversized DOCX')
    const result = await mammoth.convertToHtml({ buffer });
    return {
      title,
      content: result.value || '<p></p>',
      fileType: 'docx',
      originalFileName: fileName,
    };
  }

  throw new Error(
    `Unsupported file format: .${ext || 'unknown'}. Supported formats: .docx, .md, .txt`
  );
}
