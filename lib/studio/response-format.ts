/**
 * מצב JSON של OpenAI, שהמצגות ולוחות הסיפור מבקשים (המודל מחויב להחזיר JSON תקין, אבל לא סכמה מסוימת — את המבנה
 * בודקות isDeck ו-isStory). מקום אחד לנתיבים ולסקריפט scripts/check-json-object.ts, שבודק מול המודל האמיתי שהמצב
 * הזה עובד עם gpt-6.2-sol.
 */
export const JSON_OBJECT_FORMAT = { type: "json_object" } as const;
