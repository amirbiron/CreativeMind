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
import { DEFAULT_IMAGE_MODEL, IMAGE_SIZES, fallbackImagePrompt, imageGenerationBody, imageGenerationsUrl, imageProviderProfile, imageRatio, imageStyle } from "../../lib/studio/image.ts";

test("imageRatio / imageStyle: ערך שאינו אחד המפתחות — ברירת המחדל, גם שמות של Object.prototype ואובייקטים", () => {
  for (const bad of ["toString", "constructor", "__proto__", "", "bogus", 5, null, undefined, {}, ["square"]]) {
    assert.equal(imageRatio(bad), "square", String(bad));
    assert.equal(imageStyle(bad), "natural", String(bad));
  }
  assert.equal(imageRatio("portrait"), "portrait");
  assert.equal(imageStyle("watercolor"), "watercolor");
});

test("imageGenerationBody: ההנחיה כמו שהיא (הסגנון כבר בתוכה), ותמיד עם size מהטבלה", () => {
  const saved = process.env.OPENAI_IMAGE_MODEL;
  try {
    delete process.env.OPENAI_IMAGE_MODEL;
    assert.deepEqual(imageGenerationBody({ prompt: "A cat on a tiled roof", ratio: imageRatio("toString") }), {
      model: DEFAULT_IMAGE_MODEL, prompt: "A cat on a tiled roof", size: "1024x1024", n: 1, quality: "medium",
    });
    process.env.OPENAI_IMAGE_MODEL = "other-image-model";
    assert.equal(imageGenerationBody({ prompt: "x", ratio: "landscape" }).model, "other-image-model");
  } finally {
    if (saved === undefined) delete process.env.OPENAI_IMAGE_MODEL; else process.env.OPENAI_IMAGE_MODEL = saved;
  }
});

test("fallbackImagePrompt: כשהמוח נכשל — התיאור ועוד שורת סגנון בעברית, בדיוק מה שנשלח למחולל לפני שלב 5", () => {
  assert.equal(fallbackImagePrompt("חתול על גג", imageStyle("illustration")), "חתול על גג\nסגנון: איור");
  assert.equal(fallbackImagePrompt("x", imageStyle("toString")), "x\nסגנון: טבעי");
});

test("imageProviderProfile: רק למודל שנבדק מול מקור; מודל אחר — null, ולא ערכים שהומצאו", () => {
  for (const model of ["gpt-image-2.6-sunburst", "gpt-image-1"]) {
    const profile = imageProviderProfile(model);
    assert.ok(profile, model);
    assert.equal(profile.maxPromptChars, 32_000);
    for (const size of ["1024x1024", "1536x1024", "1024x1536"]) assert.ok(profile.sizes.includes(size), `${model} ${size}`);
  }
  assert.equal(imageProviderProfile("gpt-image-9"), null);
  assert.equal(imageProviderProfile("toString"), null);
});

test("מודל ברירת המחדל: יש לו פרופיל ספק, וכל גודל שהסטודיו שולח נמצא בו — בלי זה מוח התמונות כבוי בשקט", () => {
  // בלי פרופיל, engineeredPrompt (lib/studio/image-service.ts) מדלג על המוח, וכל תמונה נוצרת מהתיאור המקורי
  const profile = imageProviderProfile(DEFAULT_IMAGE_MODEL);
  assert.ok(profile, `אין פרופיל ל-${DEFAULT_IMAGE_MODEL}`);
  for (const size of Object.values(IMAGE_SIZES)) assert.ok(profile.sizes.includes(size), size);
});

test("imageGenerationsUrl: הנתיב אחרי הכתובת של הלקוח, בלי לוכסן כפול — כמו buildURL של ה-SDK", () => {
  assert.equal(imageGenerationsUrl("https://api.openai.com/v1"), "https://api.openai.com/v1/images/generations");
  assert.equal(imageGenerationsUrl("http://127.0.0.1:54399/v1/"), "http://127.0.0.1:54399/v1/images/generations");
});
