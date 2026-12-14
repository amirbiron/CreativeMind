/**
 * ההמרה של תמונה מהייצוא ל-JPEG (Presentation Studio V2, שלב 4ב) — **בדפדפן**, בעורך, ל-finishPptx (pptx-post.ts). עצמאית, בלי ייבוא
 * ובלי משתנה מחוץ לגוף שלה, כמו exportInPage: בדיקת הדפדפן שולחת את הטקסט שלה לעמוד (Function.prototype.toString) ומריצה אותה שם,
 * עם המקודד של הדפדפן.
 *
 * אטימות: כל פיקסל עם אלפא 255 — אחרת null, והתמונה נשארת PNG (פינות מעוגלות, צורה על רקע שקוף). הספרייה שומרת גם צילום אטום כ-RGBA,
 * ולכן סוג הצבע שבכותרת ה-PNG לא מספיק, ובודקים את הפיקסלים. ‏createImageBitmap בלי המרת צבע ובלי הכפלה מוקדמת של האלפא, כך שהערכים
 * הם אלה שבקובץ. ההמרה באותה רזולוציה, באיכות JPEG_QUALITY.
 *
 * זורקת כשהתמונה לא נפתחה או לא קודדה (למשל canvas גדול מהמגבלה של הדפדפן) — finishPptx משאירה אותה PNG וסופרת אותה.
 */
export async function pngToJpegInBrowser(png: ArrayBuffer, quality: number): Promise<ArrayBuffer | null> {
  const bmp = await createImageBitmap(new Blob([png], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("jpeg: no 2d context");
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) return null;
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (!blob) throw new Error("jpeg: encoding failed");
    return await blob.arrayBuffer();
  } finally {
    bmp.close();
  }
}

/**
 * האיכות של ה-JPEG (החלטה של אמיר, 14.12.2026). נמדד על שבעת הצילומים של מצגת בית הקפה מהניסוי, במקודד של Chromium: 27.3MB של PNG ←
 * 3.1MB ב-0.9, עם PSNR בין 43.1 ל-48.3 dB מול ה-PNG (ב-0.85 — 2.5MB, ‏41.5–46.7 dB)
 */
export const JPEG_QUALITY = 0.9;
