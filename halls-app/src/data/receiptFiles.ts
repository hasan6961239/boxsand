/**
 * Picking a receipt file on the phone, and opening a PDF receipt in the
 * phone's own viewer. The web build has its own version of this file.
 */
import { File, Paths } from 'expo-file-system';

import { ApiError, type PrivateImage, type ReceiptFile } from './model';

const isPdf = (type: string, name: string) => type === 'application/pdf' || name.toLowerCase().endsWith('.pdf');

/** A receipt from the phone's files: a PDF the bank's app saved, or a screenshot. Null when nothing was chosen. */
export async function pickReceiptFile(): Promise<ReceiptFile | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['application/pdf', 'image/*'] });
  if (picked.canceled) return null;
  const f = picked.result;
  const type = f.type ?? '';
  const kind = isPdf(type, f.name) ? 'pdf' : type.startsWith('image/') ? 'image' : null;
  if (!kind) throw new ApiError('BAD_FILE', 'هذا الملف ليس صورة ولا ملف PDF. اختر صورة الإيصال أو ملف PDF.');
  return { uri: f.uri, kind, name: f.name, size: f.size };
}

const NO_VIEWER = 'لا يوجد على هذا الهاتف تطبيق يفتح ملفات PDF. ثبّت قارئ PDF (مثل Google Drive) ثم حاول مرة أخرى.';

/** Opens a PDF already on this phone (one just picked, before it is sent). */
export async function openLocalPdf(uri: string): Promise<void> {
  try {
    await new File(uri).preview({ mimeType: 'application/pdf', title: 'إيصال العربون' });
  } catch {
    throw new ApiError('NO_VIEWER', NO_VIEWER);
  }
}

/** Fetches a PDF receipt with the session, then opens it in the phone's viewer. */
export async function openReceiptPdf(source: PrivateImage, name: string): Promise<void> {
  let file: File;
  try {
    file = await File.downloadFileAsync(source.uri, new File(Paths.cache, `${name}.pdf`), { headers: source.headers, idempotent: true });
  } catch {
    throw new ApiError('NETWORK', 'تعذّر تحميل ملف الإيصال. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.');
  }
  await openLocalPdf(file.uri);
}
