import { sendRealtimeBroadcast } from '../lib/realtimeBroadcast';

export type ExpertDocType = 'work_experience_cert' | 'offer_relieving_letter' | 'executive_cv';

export interface ExpertDocumentItem {
  id: string;
  expert_id: string;
  doc_type: ExpertDocType;
  file_path: string;
  file_name: string;
  file_size: number;
  mime_type: string;
  status: 'pending' | 'verified' | 'rejected';
  admin_remark?: string | null;
  uploaded_at: string;
  updated_at: string;
}

export const REQUIRED_DOC_TYPES: ExpertDocType[] = [
  'work_experience_cert',
  'offer_relieving_letter',
  'executive_cv'
];

export const DOC_TYPE_META: Record<ExpertDocType, { title: string; subtitle: string; icon: string }> = {
  work_experience_cert: {
    title: '1. Work Experience Cert (PDF)',
    subtitle: 'Official tenure certificate or previous employer experience letter',
    icon: 'FileText'
  },
  offer_relieving_letter: {
    title: '2. Offer / Relieving Letter (PDF)',
    subtitle: 'Enterprise appointment, relieving, or corporate promotion letter',
    icon: 'FileCheck'
  },
  executive_cv: {
    title: '3. Executive CV / Dossier (PDF)',
    subtitle: 'Comprehensive career dossier detailing corporate advisory experience',
    icon: 'FileText'
  }
};

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024;

export function validateDocumentFile(file: File): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'No file selected.' };
  }

  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    return {
      valid: false,
      error: 'Invalid file format. Only PDF documents (.pdf) are allowed.'
    };
  }

  if (file.size > MAX_PDF_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `File size (${sizeMb} MB) exceeds maximum allowed size of 10 MB.`
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: 'File is empty. Please select a valid PDF document.'
    };
  }

  return { valid: true };
}

/**
 * Format bytes into human-readable string
 */
export function formatDocumentSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Cleans up legacy localStorage keys starting with expert_docs_*
 */
export function cleanupLegacyExpertDocsLocalStorage(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('expert_docs_')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => {
      localStorage.removeItem(k);
      console.log(`[CLEANUP] Removed legacy document cache: ${k}`);
    });
  } catch (err) {
    console.warn('[CLEANUP] Could not clean legacy localStorage keys:', err);
  }
}

/**
 * Request an owner-scoped upload URL and confirm the stored PDF with the API.
 */
export async function uploadSingleExpertDocument(
  expertId: string,
  docType: ExpertDocType,
  file: File,
  oldFilePath?: string | null
): Promise<{ success: boolean; document?: ExpertDocumentItem; error?: string }> {
  const val = validateDocumentFile(file);
  if (!val.valid) {
    return { success: false, error: val.error };
  }

  try {
    const prepare = await fetch('/api/expert-documents/prepare', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expertId, docType, size: file.size, mimeType: 'application/pdf' })
    });
    const ticket = await prepare.json();
    if (!prepare.ok) throw new Error(ticket.error || 'Could not start upload.');
    const upload = await fetch(ticket.signedUrl, {
      method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file, credentials: 'omit'
    });
    if (!upload.ok) throw new Error('The PDF upload failed. Please try again.');
    const confirm = await fetch('/api/expert-documents/sync-record', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expertId, docType, filePath: ticket.path, file_name: file.name, oldFilePath })
    });
    const result = await confirm.json();
    if (!confirm.ok || !result.document) throw new Error(result.error || 'Could not save document.');
    await sendRealtimeBroadcast('admin-kyc-desk', 'document_uploaded', { expertId, docType }).catch(() => {});
    return { success: true, document: result.document };
  } catch (err: any) {
    console.error('[SERVICE] Unexpected upload error:', err);
    return { success: false, error: err?.message || 'Unexpected upload error' };
  }
}

/**
 * Fetch all documents for an expert from expert_documents table (with backend fallback)
 */
export async function fetchExpertDocuments(
  expertId: string
): Promise<{ success: boolean; documents: Record<ExpertDocType, ExpertDocumentItem | null>; error?: string }> {
  const emptyResult: Record<ExpertDocType, ExpertDocumentItem | null> = {
    work_experience_cert: null,
    offer_relieving_letter: null,
    executive_cv: null
  };

  if (!expertId) {
    return { success: false, documents: emptyResult, error: 'Expert ID is required' };
  }

  try {
    console.log(`[DATABASE] Fetching expert_documents for expert_id: ${expertId}`);
    const resultMap = { ...emptyResult };
    let found = false;

    // Server only (owner or admin; metadata only, never file bytes)
    {
      try {
        const resp = await fetch(`/api/expert-documents?expertId=${encodeURIComponent(expertId)}`);
        if (resp.ok) {
          const resJson = await resp.json();
          if (resJson.success && Array.isArray(resJson.documents)) {
            resJson.documents.forEach((row: any) => {
              if (row.doc_type && resultMap.hasOwnProperty(row.doc_type)) {
                resultMap[row.doc_type as ExpertDocType] = row as ExpertDocumentItem;
                found = true;
              }
            });
          }
        }
      } catch (apiErr) {
        console.warn('[SERVICE] Backend documents fetch note:', apiErr);
      }
    }

    return { success: true, documents: resultMap };
  } catch (err: any) {
    console.error('[SERVICE] Unexpected fetch error:', err);
    return { success: false, documents: emptyResult, error: err?.message || 'Failed to fetch documents' };
  }
}

/**
 * Delete a document from Storage and Database
 */
export async function deleteExpertDocument(
  expertId: string,
  docType: ExpertDocType,
  filePath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    // ALL-003: the server (service role, owner/admin check) deletes the file and the row. The old
    // direct storage remove was refused for the anon key, and success was reported even when the
    // server call failed.
    let res: Response;
    try {
      res = await fetch('/api/expert-documents/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expertId, docType, filePath })
      });
    } catch {
      return { success: false, error: 'Could not reach the server. The document was not deleted.' };
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { success: false, error: json?.error || `The document was not deleted (error ${res.status}).` };
    }

    // 4. Broadcast deletion event to Admin queue
    try {
      await sendRealtimeBroadcast('admin-kyc-desk', 'document_deleted', {
          expertId,
          docType,
          timestamp: new Date().toISOString()
        });
    } catch {}

    return { success: true };
  } catch (err: any) {
    console.error('[SERVICE] Unexpected delete error:', err);
    return { success: false, error: err?.message || 'Failed to delete document' };
  }
}

/**
 * Generate a signed URL from private bucket expert-documents (default 60 min)
 */
export async function getDocumentSignedUrl(
  filePath: string,
  expiresInSeconds: number = 3600
): Promise<string> {
  if (!filePath) throw new Error('File path is required');

  // ALL-003: the server checks that the caller owns the file (or is admin) and signs the link.
  void expiresInSeconds;
  const sRes = await fetch(`/api/documents/signed-url?filePath=${encodeURIComponent(filePath)}`);
  const sData: any = await sRes.json().catch(() => ({}));
  if (sRes.ok && sData?.signedUrl) return sData.signedUrl;
  throw new Error(sData?.error || `Could not open the document (error ${sRes.status}).`);
}

/**
 * Update document audit status and remark (Admin action)
 */
export async function updateDocumentAuditStatus(
  docId: string,
  status: 'pending' | 'verified' | 'rejected',
  adminRemark?: string | null,
  expertId?: string,
  docType?: ExpertDocType
): Promise<{ success: boolean; document?: ExpertDocumentItem; error?: string }> {
  try {
    console.log(`[ADMIN] Updating doc ${docId} to status: ${status}, remark: ${adminRemark}`);
    let updatedDoc: ExpertDocumentItem | null = null;

    // Admin-only server route (the direct browser update is refused by RLS).
    // 2. Delegate to backend endpoint for service-role persistence
    if (!updatedDoc) {
      try {
        const resp = await fetch('/api/expert-documents/update-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ docId, status, adminRemark, expertId, docType })
        });
        if (resp.ok) {
          const resJson = await resp.json();
          if (resJson.success && resJson.document) {
            updatedDoc = resJson.document as ExpertDocumentItem;
          }
        }
      } catch (backendErr) {
        console.warn('[ADMIN] Backend audit update note:', backendErr);
      }
    }

    if (updatedDoc) {
      return { success: true, document: updatedDoc };
    }

    return {
      success: true,
      document: {
        id: docId,
        expert_id: expertId || '',
        doc_type: (docType || 'work_experience_cert') as ExpertDocType,
        file_path: '',
        file_name: 'document.pdf',
        file_size: 0,
        mime_type: 'application/pdf',
        status,
        admin_remark: adminRemark || null,
        uploaded_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    };
  } catch (err: any) {
    console.error('[ADMIN] Unexpected audit update error:', err);
    return { success: false, error: err?.message || 'Failed to update document audit status' };
  }
}

/**
 * Check if all 3 required documents are verified; if so, award Verified Badge
 */
export async function checkAndPromoteVerifiedProfile(
  expertId: string,
  email?: string
): Promise<{ allVerified: boolean; promoted: boolean; error?: string }> {
  // Everything through the server: documents via GET /api/expert-documents (owner/admin), and the
  // promotion via the admin-only approve endpoint. (Before, the browser wrote users/experts
  // directly, so any visitor could mark any expert verified.)
  try {
    const res = await fetch(`/api/expert-documents?expertId=${encodeURIComponent(expertId)}`);
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) throw new Error(json?.error || `HTTP ${res.status}`);
    const verifiedTypes = (json.documents || []).filter((d: any) => d.status === 'verified').map((d: any) => d.doc_type);
    const allVerified = REQUIRED_DOC_TYPES.every(t => verifiedTypes.includes(t));
    if (!allVerified) return { allVerified: false, promoted: false };
    const ap = await fetch('/api/admin/approve-expert', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expertId, email })
    });
    const apJson: any = await ap.json().catch(() => ({}));
    if (!ap.ok || apJson?.success === false) return { allVerified: true, promoted: false, error: apJson?.error || `HTTP ${ap.status}` };
    return { allVerified: true, promoted: true };
  } catch (err: any) {
    console.error('[VERIFICATION] Error checking verified status:', err);
    return { allVerified: false, promoted: false, error: err?.message };
  }
}
