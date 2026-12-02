/** The browser's version of receiptFiles.ts, for the web build used in development. */
import { ApiError, type PrivateImage, type ReceiptFile } from './model';

export function pickReceiptFile(): Promise<ReceiptFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,image/*';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const kind = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf') ? 'pdf' : f.type.startsWith('image/') ? 'image' : null;
      if (!kind) return reject(new ApiError('BAD_FILE', 'هذا الملف ليس صورة ولا ملف PDF. اختر صورة الإيصال أو ملف PDF.'));
      resolve({ uri: URL.createObjectURL(f), kind, name: f.name, size: f.size });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function openLocalPdf(uri: string): Promise<void> {
  window.open(uri, '_blank', 'noopener');
}

/** `source.uri` is already a local link here: the API fetched the file with the session. */
export async function openReceiptPdf(source: PrivateImage): Promise<void> {
  window.open(source.uri, '_blank', 'noopener');
}
