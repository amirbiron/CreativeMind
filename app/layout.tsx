import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Varela_Round } from "next/font/google";
import "./globals.css";
import "./markdown.css";

/*
 * פונט הממשק: Varela Round. מסמך העיצוב מבוסס על ABeeZee, אבל ל-ABeeZee אין
 * אותיות עבריות (ב-next/font הוא מוגדר עם latin ו-latin-ext בלבד). Varela Round
 * הוא פונט מעוגל עם משקל יחיד (400), כמו ABeeZee, וכולל עברית.
 * מקור: node_modules/next/dist/compiled/@next/font/dist/google/font-data.json
 */
const varela = Varela_Round({
  weight: "400",
  subsets: ["hebrew", "latin"],
  display: "swap",
  variable: "--font-varela",
});

/*
 * מטא-דאטה (מספרים, פורמטים, מונים). ל-JetBrains Mono אין עברית, ולכן ב-globals.css
 * Varela Round בא מיד אחריו ברשימת הפונטים, כדי שאותיות עבריות בתוך תווית mono
 * ייצאו ב-Varela ולא בפונט מערכת. adjustFontFallback: false מונע מ-next/font להכניס
 * לפניו פונט גיבוי מבוסס Arial (שיש בו עברית ולכן היה "תופס" את האותיות העבריות).
 * מקור: next/dist/build/webpack/loaders/next-font-loader/postcss-next-font.js (formattedFontFamilies)
 */
const jetbrains = JetBrains_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jetbrains",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "CreativeMind AI — סטודיו היצירה החכם שלך",
  description: "סביבת יצירה חכמה בעברית המבוססת על בינה מלאכותית.",
};

// צבע הדפדפן במובייל תואם למשטח ה-panel של ההדר
export const viewport: Viewport = {
  themeColor: "#faf7f0",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="he" dir="rtl" className={`${varela.variable} ${jetbrains.variable}`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
