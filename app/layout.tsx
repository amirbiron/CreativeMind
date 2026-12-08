import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CreativeMind AI — סטודיו היצירה החכם שלך",
  description: "סביבת יצירה חכמה בעברית המבוססת על בינה מלאכותית.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
