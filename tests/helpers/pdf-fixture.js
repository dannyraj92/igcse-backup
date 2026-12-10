// Small, original PDFs for isolated access tests and temporary UI previews.
// No library document, customer data or third-party source is embedded here.
function pdfFixture(pageCount = 4, { rotation = 0 } = {}) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10) throw new Error("Choose 1–10 fixture pages.");
  if (![0, 90, 180, 270].includes(rotation)) throw new Error("Choose a quarter-turn fixture rotation.");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, index) => `${4 + index * 2} 0 R`).join(" ")}] /Count ${pageCount} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let number = 1; number <= pageCount; number++) {
    const stream = `BT /F1 22 Tf 48 738 Td (Mathematics practice) Tj 0 -40 Td /F1 14 Tf (Actual uploaded PDF - test page ${number}) Tj 0 -40 Td (Question ${number}: Solve 2x + ${number} = ${number + 8}.) Tj 0 -34 Td (Show your working in the space below.) Tj ET
BT /F1 14 Tf 48 430 Td (Boundary-adjacent confidential text ${number}) Tj ET
BT /F1 18 Tf 48 342 Td (Private answer ${number}: 314159265358979) Tj ET
BT /F1 14 Tf 410 510 Td (Rotated hidden line ${number}) Tj ET
0.15 0.10 0.25 rg 48 100 200 140 re f`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Rotate ${rotation} /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + (number - 1) * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

module.exports = { pdfFixture };
