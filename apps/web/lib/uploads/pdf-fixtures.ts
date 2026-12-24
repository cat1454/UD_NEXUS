/** PDF tối thiểu cho test: một tệp hợp lệ và một tệp có JavaScript tự chạy khi mở. */
function minimalPdf(catalogExtra = "") {
  return (
    `%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R${catalogExtra}>>\nendobj\n` +
    "2 0 obj\n<</Type/Pages/Kids[]/Count 0>>\nendobj\ntrailer\n<</Root 1 0 R/Size 3>>\n%%EOF\n"
  );
}

export const SAFE_PDF = minimalPdf();
export const ACTIVE_PDF = minimalPdf("/OpenAction<</S/JavaScript/JS(app.alert\\(1\\))>>");
export const ENCRYPTED_PDF = SAFE_PDF.replace("/Size 3", "/Size 3/Encrypt 4 0 R");
