import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { FixtureError, SUITES, parseFixture, type Fixture, type Suite } from "./fixtures.ts";

/**
 * טוען את כל מקרי הבדיקה מ-evals/fixtures: תיקייה לכל ערכה (copilot, ‏presentation, ‏storyboard, ‏image, ‏document),
 * וקובץ YAML לכל מקרה. קובץ בתיקייה הלא נכונה, קובץ שאינו ‎.yaml, תיקייה לא מוכרת או מזהה כפול — שגיאה, ולא דילוג.
 */
export function loadFixtures(root: string): Fixture[] {
  const fixtures: Fixture[] = [];
  const seen = new Map<string, string>();
  for (const dir of readdirSync(root).sort()) {
    const path = join(root, dir);
    if (!statSync(path).isDirectory()) throw new FixtureError(`${dir}: רק תיקיות של ערכות יושבות ב-${root}`);
    if (!(SUITES as readonly string[]).includes(dir)) throw new FixtureError(`${dir}: תיקייה לא מוכרת (מותר: ${SUITES.join(", ")})`);
    for (const file of readdirSync(path).sort()) {
      if (!file.endsWith(".yaml")) throw new FixtureError(`${dir}/${file}: רק קובצי ‎.yaml`);
      const fixture = parseFixture(readFileSync(join(path, file), "utf8"), file);
      if (fixture.suite !== (dir as Suite)) throw new FixtureError(`${dir}/${file}: המקרה שייך לערכה ${fixture.suite} ולא לתיקייה ${dir}`);
      const other = seen.get(fixture.id);
      if (other) throw new FixtureError(`${fixture.id}: מזהה כפול (${other}, ${dir}/${file})`);
      seen.set(fixture.id, `${dir}/${file}`);
      fixtures.push(fixture);
    }
  }
  return fixtures;
}
