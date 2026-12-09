/*
 * בדיקות לבקשת יצירת התמונה (lib/studio/image.ts): הבחירה של סגנון ויחס מתוך הבקשה, גוף הבקשה לספק, ופרופיל הספק.
 *     npm test        (או: node --test "tests/studio/*.test.ts")
 *
 * הבדיקה של "toString" נוספה עם התיקון: בנתיב הקודם `sizes[body.ratio]||sizes.square` החזיר פונקציה, ‏JSON.stringify
 * השמיט אותה, והבקשה יצאה בלי size. ריצת בקרה כשהבדיקה נכתבה: סקריפט שהריץ את הביטוי הישן מול החדש על 264 צירופים —
 * 216 זהים, וכל 48 ההבדלים היו ratio ‏"toString" / ‏"constructor", שבהם לבקשה הישנה לא היה size.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_IMAGE_MODEL, imageGenerationBody, imageProviderProfile, imageRatio, imageStyle } from "../../lib/studio/image.ts";

test("imageRatio / imageStyle: ערך שאינו אחד המפתחות — ברירת המחדל, גם שמות של Object.prototype ואובייקטים", () => {
  for (const bad of ["toString", "constructor", "__proto__", "", "bogus", 5, null, undefined, {}, ["square"]]) {
    assert.equal(imageRatio(bad), "square", String(bad));
    assert.equal(imageStyle(bad), "natural", String(bad));
  }
  assert.equal(imageRatio("portrait"), "portrait");
  assert.equal(imageStyle("watercolor"), "watercolor");
});

test("imageGenerationBody: תמיד עם size מהטבלה, וההנחיה היא התיאור ועוד שורת סגנון — כמו שהנתיב שלח עד עכשיו", () => {
  const saved = process.env.OPENAI_IMAGE_MODEL;
  try {
    delete process.env.OPENAI_IMAGE_MODEL;
    assert.deepEqual(imageGenerationBody({ prompt: "חתול על גג", style: imageStyle("illustration"), ratio: imageRatio("toString") }), {
      model: DEFAULT_IMAGE_MODEL, prompt: "חתול על גג\nסגנון: איור", size: "1024x1024", n: 1, quality: "medium",
    });
    process.env.OPENAI_IMAGE_MODEL = "other-image-model";
    assert.equal(imageGenerationBody({ prompt: "x", style: "natural", ratio: "landscape" }).model, "other-image-model");
  } finally {
    if (saved === undefined) delete process.env.OPENAI_IMAGE_MODEL; else process.env.OPENAI_IMAGE_MODEL = saved;
  }
});

test("imageProviderProfile: רק למודל שנבדק מול מקור; מודל אחר — null, ולא ערכים שהומצאו", () => {
  const profile = imageProviderProfile("gpt-image-1");
  assert.ok(profile);
  assert.equal(profile.maxPromptChars, 32_000);
  for (const size of ["1024x1024", "1536x1024", "1024x1536"]) assert.ok(profile.sizes.includes(size), size);
  assert.equal(imageProviderProfile("gpt-image-2.6-sunburst"), null);
  assert.equal(imageProviderProfile("toString"), null);
});
