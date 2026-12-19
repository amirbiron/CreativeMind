// Playwright מותקן בסביבה מראש (עם Chromium מותאם), ולא כתלות של הניסוי — כדי לא להתקין גרסה שלא תמצא את הדפדפן.
// ייבוא ESM לא מכבד NODE_PATH, ולכן הטעינה דרך require.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export const { chromium } = require("playwright");
