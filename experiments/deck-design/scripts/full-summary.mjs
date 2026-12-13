/**
 * סיכום מספרי של שלב 2 לכל מצגת: סבבים, ציוני ה-Critic לכל גרסה, blocker/major, בידוד (דגש 2), פגמים אוטומטיים, ייצוא.
 * הפלט: out/full/summary.json — חומר הגלם לדו"ח.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "out", "full");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const summary = { architect: readJson(path.join(OUT, "architect-check.json")), decks: {} };
for (const deck of ["investor", "cafe", "training"]) {
  const dir = path.join(OUT, deck, "A");
  if (!fs.existsSync(path.join(dir, "rounds.json"))) continue;
  const rounds = readJson(path.join(dir, "rounds.json"));
  const versions = fs.readdirSync(dir).filter((f) => /^v\d$/.test(f)).sort();
  const perVersion = versions.map((v) => {
    const rep = readJson(path.join(dir, v, "report.json"));
    const crit = fs.existsSync(path.join(dir, `critic.${v}.json`)) ? readJson(path.join(dir, `critic.${v}.json`)) : null;
    const sev = (s) => (crit?.slides ?? []).flatMap((x) => x.issues ?? []).filter((i) => i.severity === s).length;
    return {
      version: v, criticDeck: crit?.deck?.score ?? null, criticSlides: crit ? crit.slides.map((s) => s.score) : null,
      blockers: crit ? sev("blocker") : null, majors: crit ? sev("major") : null,
      defects: rep.slides.map((s) => s.defects), defectList: rep.slides.flatMap((s) => [...s.measured.map((d) => `${s.order}:${d.check}:${d.el ?? ""}`), ...s.pipeline.map((d) => `${s.order}:${d.check}:${(d.msg ?? "").slice(0, 50)}`)]),
    };
  });
  const px = readJson(path.join(dir, "pptx-analysis.json"));
  summary.decks[deck] = {
    final: rounds.final, rounds: rounds.rounds.map((r) => ({ version: r.version, critic: r.critic, flagged: r.flagged, replaced: r.replaced ?? 0, stop: r.stop ?? null, isolationOk: r.isolation ? r.isolation.every((x) => x.ok) : null })),
    perVersion,
    export: {
      editable: px.analysis.slides.map((s) => `${s.editableTexts}/${s.expectedTexts}`), exactSpaces: px.analysis.slides.map((s) => `${s.exactTexts}/${s.expectedTexts}`), spaceLost: px.analysis.slides.flatMap((s) => s.spaceLost.map((t) => `${s.slide}: ${t}`)), rtl: px.analysis.slides.map((s) => `${s.hebrewRtl}/${s.hebrewParagraphs}`),
      pictures: px.analysis.slides.map((s) => s.pictures), fonts: px.analysis.embeddedFontFiles, fontNames: px.analysis.embeddedFontNames, notes: px.analysis.notesSlides, log: px.log,
    },
  };
}
fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary.decks, null, 1));
