/** Memory guard applies to non-PDF formats that are read in full; PDF sources use byte ranges. */
export const MAX_STUDY_PDF_BYTES = 50 * 1024 * 1024;
export const nonPdfBytes = (files: readonly File[]) => files.reduce((total, file) => total + (/\.pdf$/iu.test(file.name) ? 0 : file.size), 0);
