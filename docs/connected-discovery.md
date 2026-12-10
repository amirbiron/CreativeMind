# Discovery — הארכיטקטורה המחוברת (שלב C)

המסמך הזה עונה על סעיף 3.2 ועל סעיף 19.2 ב-[connected-architecture.md](connected-architecture.md), ועל שש התוספות של שלב C בבריף (`docs/briefs/cc-brief-CreativeMind-Connected-Architecture-v0.2.md`). הוא קריאה בלבד: לא שיניתי בשבילו שום דבר בסכמה או בקוד. אמיר כבר בחר בחלופה B (registry, ‏9.12), ולכן המסמך לא מכריע בין חלופות. הוא בודק מה צריך להתאים בפרקים 7 ו-12 כדי לבנות את B על הקוד שקיים היום, ומציע התאמות **בלי לממש אותן**.

**על מה זה נבדק (10.12.2026):**
- **הקוד** — הריפו אחרי שלב B (D6, ‏D11 והגרסה האוטומטית). כשמשהו קיים רק אחרי שלב B, זה כתוב לידו.
- **המסד בייצור** — פרויקט ה-Supabase של האתר, דרך הקונקטור, בשאילתות קריאה בלבד. רוב השאילתות שמורות ב-notebook בשם "CreativeMind — Discovery (Connected Architecture)", ושלוש השלמות (הרשאות טבלה, טריגרים וסוג ההחזרה של פונקציות) הורצו בנפרד. אין בתוצאות תוכן של משתמשים: רק מבנה, ספירות וגדלים.
- **מצב הייצור ביום הבדיקה:** הסכמה בייצור היא הסכמה של הריפו לפני שלב B. הקטע של D3 (העמודות `source_manifest` והגרסה החדשה של `finish_workflow_step`) הורץ שם ב-10.12, באישור של אמיר. שלב B עוד לא הורץ בייצור, ולכן מדיניות ה-RLS שמצוטטות כאן הן הגרסה שלפניו (בסוף כל אחת כתוב מה שלב B משנה בה). **עדכון:** אחרי הבדיקה, עוד ב-10.12, הקטע של שלב B הורץ בייצור (PR #22), באישור של אמיר. אחרי ההרצה הפונקציות, כל המדיניות והבדיקה של `document_versions` זהות בטביעות האצבע לסכמה של הריפו, והנתונים לא השתנו.

## בקצרה

- **כמעט אין נתונים.** בייצור יש משתמש אחד, פרויקט אחד ושני מסמכים (שניהם בתוך הפרויקט). אין מצגות, לוחות סיפור, תמונות, ריצות, הצעות או גרסאות של מסמכים. לכן המיגרציה של S8 (‏backfill של ה-registry) כמעט לא נוגעת בנתונים קיימים, והסיכון שלה הוא בקוד ולא בנתונים. מצד שני, אין כאן מדידה של שימוש אמיתי: שאלות כמו "כמה תוצרים יש בפרויקט טיפוסי" (A2) נשארות פתוחות.
- **הדפדפן לא כותב לטבלאות בכלל.** הלקוח של Supabase בדפדפן משמש רק להתחברות ולהתנתקות. כל כתיבה עוברת בשרת, בנתיבי ה-API, עם ההרשאות של המשתמש המחובר, ובקוד אין מפתח service role בכלל. לכן הצעד M4 (לסגור את הכתיבה הישירה לטבלאות הסטודיו אחרי המעבר ל-RPC) אפשרי בלי לשבור לקוח.
- **כל כתיבה רב-טבלאית שכולה במסד כבר עוברת דרך פונקציית Postgres אחת** (D7). מה שעדיין לא אטומי נוגע תמיד במערכת חיצונית: Storage, ‏OpenAI, או הצעה שמבוצעת. הפירוט בסעיף 11.3.
- **`generations` ו-`workflows` לא בשימוש:** 0 שורות בייצור, ואף קוד לא קורא מהן או כותב אליהן. אם למחוק אותן — החלטה של אמיר (סעיף 15).
- **ארבעה פערים בין התכנון בפרק 7 לקוד שקיים, שכדאי לסגור לפני S8** (פירוט בסעיף 13):
  1. ה-hash שנרשם ב-manifest (D3) הוא hash **של מה שנשלח למודל** — לפעמים רק חלק מהתוצר — ולא של התוכן השמור. לכן אי אפשר להשוות אותו ל-`live_hash` כללי של התוצר, כמו שפרק 7 מתכנן.
  2. ל-`document_versions` אין עמודת גרסה, והגרסאות הישנות נמחקות (50, ו-20 אוטומטיות). לכן manifest שמצביע על "מסמך בגרסה 7" לא יכול להגיע ל-snapshot של אותה גרסה.
  3. למצגות וללוחות סיפור אין מונה גרסה, והשמירה שלהם היא "האחרון קובע".
  4. לטבלת `artifacts` בתכנון אין עמודת בעלים, ותוצר בלי פרויקט (ה"מרחב האישי") צריך אותה. בנוסף, התכנון מגדיר `on delete cascade` לפרויקט, וטבלאות הסטודיו מגדירות `on delete set null`.

## 1. נפח (3.2 סעיף 6, ‏19.2 סעיף 6)

| מה | בייצור |
|---|---|
| משתמשים | 1 |
| פרויקטים | 1 (אף אחד לא מחוק) |
| מסמכים | 2, שניהם בפרויקט. ממוצע 14,864 תווים, הגדול 27,787 תווים (15,664 בייטים אחרי הדחיסה של Postgres) |
| גרסאות מסמך (`document_versions`) | 0 |
| מצגות, לוחות סיפור, תמונות (`assets`), ‏`generations` | 0 |
| קבצים ב-Storage | 0 |
| ריצות (`workflow_runs`), שלבים, הצעות פעולה | 0 |
| שיחות והודעות | 0 (לפי הספירה המשוערת של Postgres) |
| בריפים שנשמרו (`brief_version > 0`) | 0 |
| תוצרים לפרויקט | הכי הרבה 2, בממוצע 2 |

## 2. תרשים ER — טבלאות עם תוכן של משתמשים (19.2 סעיף 1)

טבלאות המכסה והתקציב (`*_quota_events`, ‏`global_ai_events`, ‏`ai_cost_events`) לא בתרשים: הן רישום של שימוש, בלי תוכן. הקשר בין שלב בריצה לתוצר שלו (`workflow_steps.artifact_id`) הוא בלי FK, כי הוא יכול להצביע על שלוש טבלאות שונות.

```mermaid
erDiagram
  auth_users ||--o{ projects : "user_id (cascade)"
  auth_users ||--|| profiles : "id"
  projects |o--o{ documents : "project_id (set null)"
  projects |o--o{ presentations : "project_id (set null)"
  projects |o--o{ storyboards : "project_id (set null)"
  projects |o--o{ assets : "project_id (set null)"
  projects |o--o{ generations : "project_id (set null) — לא בשימוש"
  projects |o--o{ conversations : "project_id (set null)"
  projects |o--o{ action_proposals : "project_id (set null)"
  projects ||--o{ workflow_runs : "project_id (cascade, not null)"
  documents ||--o{ document_versions : "document_id (cascade)"
  conversations ||--o{ messages : "conversation_id (cascade)"
  conversations ||--o{ action_proposals : "conversation_id (cascade)"
  messages |o--o{ action_proposals : "message_id (set null)"
  action_proposals |o--o| workflow_runs : "proposal_id (unique, set null)"
  conversations |o--o{ workflow_runs : "conversation_id (set null)"
  workflow_runs ||--o{ workflow_steps : "run_id (cascade)"
  workflow_steps }o..o| documents : "artifact_id (בלי FK)"
  workflow_steps }o..o| presentations : "artifact_id (בלי FK)"
  workflow_steps }o..o| assets : "artifact_id (בלי FK)"
```

בכל הטבלאות בתרשים יש גם `user_id`, חוץ מ-`messages` ו-`workflow_steps`, שהבעלות שלהן עוברת דרך שורת האב (השיחה והריצה). הטבלה `workflows` (סוכני היצירה הישנים) לא בתרשים: אין לה קשר לפרויקט, ואף קוד לא משתמש בה.

## 3. כל טבלת סטודיו (19.2 סעיף 2)

**הרשאות טבלה (בייצור, ‏`has_table_privilege`):** ל-`anon` ול-`authenticated` יש SELECT, ‏INSERT, ‏UPDATE ו-DELETE על כל טבלאות התוכן. זו ברירת המחדל של Supabase ל-schema `public`, וכל ההגנה היא RLS. החריגים: ב-`action_proposals` רק SELECT ו-INSERT (העדכון והמחיקה בוטלו, והם עוברים דרך פונקציות), ב-`workflow_runs` וב-`workflow_steps` רק SELECT, ובטבלאות המכסה והתקציב אין שום הרשאה. **הרשאות ברמת עמודה:** אין. **ל-anon יש אותן הרשאות טבלה כמו למשתמש מחובר**, ומה שעוצר אותו הוא שבמדיניות `auth.uid()` הוא null.

| טבלה | id | בעלות ופרויקט | איך התוכן נשמר | איפה נכתבת (קובץ ← פונקציה) | רב-טבלאית? |
|---|---|---|---|---|---|
| `documents` | uuid | `user_id` not null, ‏`project_id` nullable (set null) | `title` ו-`content` טקסט. ‏`revision` — מונה שמירות | יצירה: `lib/documents/create.ts` (מ-`app/api/documents/route.ts` ומכלי `create_document`). שמירה: RPC ‏`save_document`. העברה לפרויקט ומחיקה: `app/api/documents/[id]/route.ts`. מסמך השמות של ריצה: `finish_workflow_step` | השמירה (עם גרסה) — כן, בתוך `save_document`. השאר — טבלה אחת |
| `document_versions` | uuid | `user_id`, ‏`document_id` (cascade) | `title`, ‏`content`, ‏`reason`. **אין עמודת גרסה** | `save_document`, ‏`restore_document_version`, ‏`checkpoint_document` (שלב B), ו-INSERT ישיר של `conflict_copy` ב-`app/api/documents/[id]/versions/route.ts`. טריגר `prune_document_versions` מקצץ | טריגר הקיצוץ באותה טרנזקציה |
| `presentations` | uuid | `user_id`, ‏`project_id` nullable (set null) | `title`, ‏`slides` jsonb (לכל שקופית `id` יציב — D1), ‏`theme`, ‏`source_manifest` jsonb (D3). **אין מונה גרסה** | `app/api/presentations/route.ts` (INSERT או UPDATE ישיר, "האחרון קובע"). ריצות: `finish_workflow_step` (יצירה, ועדכון מותנה בסבב התיקון — D6) | לא |
| `storyboards` | uuid | `user_id`, ‏`project_id` nullable (set null) | `title`, ‏`characters` טקסט, ‏`scenes` jsonb (לכל סצנה `id` — D1), ‏`source_manifest`. **אין מונה גרסה** | `app/api/storyboards/route.ts` (INSERT, ‏UPDATE ו-DELETE ישירים) | לא |
| `assets` (תמונות) | uuid | `user_id`, ‏`project_id` nullable (set null) | שורה עם `storage_path`, ‏`file_name`, ‏`mime_type`, ו-`metadata` jsonb (ההנחיה, ההנחיה של המוח, `scene_id`, ‏`manifest`). הקובץ ב-Storage | `lib/studio/image-service.ts` ← `createImageAsset` (מהסטודיו, מכלי `generate_image` ומשלב תמונה בריצה) | Storage ואז שורה, עם מחיקת הקובץ אם השורה נכשלה (סעיף 11.3) |
| `projects` (כולל הבריף) | uuid | `user_id` | `title`, ‏`description`, ושש עמודות `brief_*` עם `brief_version` | `app/api/projects/route.ts` (יצירה), ‏`app/api/projects/[id]/route.ts` (עדכון, ומחיקה לוגית `status='deleted'`), RPC ‏`save_project_brief` | לא |

**מדיניות ה-RLS בייצור, מילה במילה (לפני שלב B):**

```text
documents      "Own documents"            ALL    using (auth.uid() = user_id)
               with check ((auth.uid() = user_id) AND ((project_id IS NULL) OR (EXISTS ( SELECT 1 FROM projects p WHERE ((p.id = documents.project_id) AND (p.user_id = auth.uid()))))))
presentations  "Own presentations"        ALL    using (auth.uid() = user_id)
               with check ((auth.uid() = user_id) AND ((project_id IS NULL) OR (EXISTS ( SELECT 1 FROM projects p WHERE ((p.id = presentations.project_id) AND (p.user_id = auth.uid()))))))
storyboards    "Own storyboards"          ALL    using (auth.uid() = user_id)
               with check ((auth.uid() = user_id) AND ((project_id IS NULL) OR (EXISTS ( SELECT 1 FROM projects p WHERE ((p.id = storyboards.project_id) AND (p.user_id = auth.uid()))))))
assets         "Users manage own assets"  ALL    using (auth.uid() = user_id)
               with check ((auth.uid() = user_id) AND ((project_id IS NULL) OR (EXISTS ( SELECT 1 FROM projects p WHERE ((p.id = assets.project_id) AND (p.user_id = auth.uid()))))))
document_versions "Read own document versions"   SELECT using (auth.uid() = user_id)
                  "Add own document versions"    INSERT with check ((auth.uid() = user_id) AND (EXISTS ( SELECT 1 FROM documents d WHERE ((d.id = document_versions.document_id) AND (d.user_id = auth.uid())))))
                  "Delete own document versions" DELETE using (auth.uid() = user_id)
projects       "Users manage own projects" ALL   using (auth.uid() = user_id) with check (auth.uid() = user_id)
```

**אחרי שלב B (D11):** בארבע הטבלאות הראשונות, וגם ב-`conversations`, ‏`generations` ו-`action_proposals`, החלק `EXISTS (... projects ...)` מוחלף ב-`private.can_access_project(project_id)` (ובהצעות `private.can_access_project(project_id, false)`, כי שם פרויקט מחוק לא נחשב). ההתנהגות זהה, וזה נבדק בטבלה של כל המצבים מול הסכמה הקודמת (`tests/db/rls-projects.sql.mjs`).

## 4. Postgres (19.2 סעיף 3; ‏3.2 סעיף 5)

- **גרסה:** PostgreSQL 17.12. ‏`ON DELETE SET NULL (cols)` קיים מגרסה 15, כך ש-A9 נכון.
- **הרחבות:** `pgcrypto`, ‏`uuid-ossp`, ‏`pg_stat_statements`, ‏`supabase_vault`, ‏`plpgsql`. **אין** `pgvector`, ‏`pg_trgm`, ‏`pg_cron` או `pgmq`. חיפוש סמנטי (S13 ואילך) ידרוש להפעיל את `pgvector`.
- **schemas:** ביום הבדיקה לא היה `private` בייצור. הוא נוצר בהרצה של שלב B, אחרי הבדיקה.
- **פונקציות `security definer`:** כל הפונקציות שבסכמה הן עם `search_path=''`, ובכולן EXECUTE ל-`authenticated` בלבד. החריגים, שבהן גם ל-`anon` יש EXECUTE:
  - `handle_new_user`, ‏`prune_document_versions` ו-`touch_conversation` — פונקציות טריגר (מחזירות `trigger`).
  - `rls_auto_enable` — לא בסכמה של הריפו. היא פונקציית event trigger (מחזירה `event_trigger`) של ה-event trigger ‏`ensure_rls`, שרץ אחרי כל פקודת DDL. זה נראה כמו האפשרות של Supabase להפעיל RLS אוטומטית בטבלאות חדשות. **הנחה:** לא מצאתי את זה בתיעוד של Supabase, אלא הסקתי מהשם ומה-event trigger.
  - **זה לא פתח:** פונקציית טריגר אי אפשר להפעיל בקריאה ישירה. בדקתי את זה ב-PGlite (Postgres 17): גם `trigger` וגם `event_trigger` נכשלות עם "trigger functions can only be called as triggers".
- **טריגרים בייצור:** `on_auth_user_created` על `auth.users` (יוצר פרופיל), ‏`prune_document_versions` על `document_versions`, ו-`touch_conversation` על `messages`.

## 5. כתיבה מהדפדפן (A4; ‏19.2 סעיף 4)

**אין.** `lib/supabase/client.ts` (הלקוח של הדפדפן) מיובא רק ב-`app/login/page.tsx` (‏`signInWithPassword`, ‏`signUp`) וב-`app/settings/page.tsx` (‏`signOut`). אף רכיב בדפדפן לא קורא `.from(...)`. כל הכתיבות בנתיבים תחת `app/api/` ובפונקציות ב-`lib/`, דרך `createSupabaseServerClient` — עם העוגייה של המשתמש והמפתח הציבורי, כלומר בהרשאות של המשתמש. ‏service role לא קיים בקוד (חיפשתי `SERVICE_ROLE` ו-`service_role`), ולא ב-`render.yaml`.

## 6. Storage (19.2 סעיף 5; ‏3.2 סעיף 3)

- **bucket אחד:** `creative-assets`, פרטי, עד 20MB לקובץ, בלי הגבלת סוגי קבצים. 0 קבצים בייצור, ו-0 שורות `assets` בלי קובץ.
- **מבנה הנתיב:** `{userId}/{uuid}.png` (`lib/studio/image-service.ts`). אין פרויקט בנתיב (החלטה של אמיר, 9.12: "לא עכשיו").
- **מדיניות:** קריאה, העלאה, עדכון ומחיקה רק כשהתיקייה הראשונה בנתיב היא `auth.uid()`.
- **כתובות חתומות:** נוצרות בשרת בלבד, ב-`GET /api/images` (‏`createSignedUrl`, לשעה).
- **מחיקות:** אין מחיקה דרך SQL. הקוד מוחק קובץ רק כשהשורה ב-`assets` נכשלה אחרי ההעלאה. **אין באפליקציה פעולה שמוחקת תמונה**: אין מחיקה של שורה מ-`assets`.

## 7. AI: איפה נבנה ההקשר, ואיך נשמרות ריצות (3.2 סעיף 4)

- **העוזרים:** `copilotContext` ב-`lib/ai/context.ts` — הפרויקט, הבריף, צורת הפנייה והיכולות (`capabilitiesText`, מקור אחד — D9).
- **הסטודיו:** `projectContext` ב-`lib/provenance/build.ts` מחזירה גם את הפרויקט כפי שנשלח וגם את רשומת הבריף ל-manifest. כל מי שבונה הקשר עם פרויקט קורא לה: מצגות, לוחות סיפור ומוח התמונות.
- **הריצות:** כל שלב ב-`lib/runs/execute.ts` בונה את הבקשה שלו (ה-Director, הכותב, המצגת, ה-Reviewer והתיקון).
- **הריצות במסד:** `workflow_runs` ו-`workflow_steps`. לכל שלב יש `artifact_type` ו-`artifact_id` אחד (מסמך, מצגת או תמונה), ‏`unique (run_id, key)`, ‏lease (`lease_owner`, ‏`lease_until`), ומצב `dispatched` לפני קריאה לשירות התמונות (D5). הפלט של שלב הביקורת כולל משלב B גם את `reviewed: {artifact_id, content_hash}` (D6).

## 8. תשתית (3.2 סעיף 5)

`render.yaml` מגדיר שירות אחד: Web Service בשם `creativemind-ai` (Node 22, פרנקפורט). אין בו Cron Job או Background Worker. **לא בדקתי את מה שפרוס בפועל ב-Render**, כי הקונקטור של Render דורש שאמיר יבחר workspace, ולא בחרתי במקומו.

## 9. מה כבר בוצע מ-D1–D13 (19.2 סעיף 7)

| | מצב | איפה |
|---|---|---|
| D1 | בוצע | מזהה יציב לשקופית ולסצנה, בתוך ה-jsonb |
| D3 | בוצע | ה-manifests **לצד התוצר**: `presentations.source_manifest`, ‏`storyboards.source_manifest`, ‏`assets.metadata.manifest`. לא ב-run/step, ולא ב-`generations` |
| D4 | בוצע | `projects.brief_version` |
| D5 | בוצע | `executeNextStep`, ‏lease, ‏`dispatched`. במקום `output_artifact_ids` עם `output_slot` — תוצר אחד לשלב, ו-`unique (run_id, key)` |
| D6 | בוצע בשלב B | `reviewed` בפלט הביקורת, ועדכון מותנה ב-`finish_workflow_step` |
| D7 | בוצע במסד | ראו 11.3 |
| D8 | קיים בצורה שקולה | הצעת `update_brief` שומרת את `brief_version`, וההחלה נכשלת אם הבריף התקדם (`lib/ai/tools/execute.ts`) |
| D9 | בוצע | `capabilitiesText` |
| D10 | לא בוצע | אין recipe; ‏`projectContext` היא הצעד שקיים |
| D11 | בוצע בשלב B | `private.can_access_project` |
| D12 | חלקי | ההנחיה והפרמטרים נשמרים ב-`metadata`. הנתיב בלי פרויקט (החלטה). ספק ומודל — A3, מחכה לאמיר |
| D13 | במסמכים | `documents.revision` ו-409. מצגות ולוחות סיפור — "האחרון קובע" |

## 10. הנחות A1–A10 (19.2 סעיף 8; תוספת 5 בבריף)

| # | הנחה | מצב | ראיה |
|---|---|---|---|
| A1 | לכל סטודיו טבלה משלו, עם id מסוג UUID | **נכונה** | `documents`, ‏`presentations`, ‏`storyboards`, ‏`assets` — כולן `uuid` (עמודות בייצור) |
| A2 | עשרות תוצרים בפרויקט, לא אלפים | **לא ידוע** | בייצור פרויקט אחד עם 2 תוצרים. אין מספיק נתונים כדי לאשר או לשלול |
| A3 | כל פרויקט שייך למשתמש אחד | **נכונה** | `projects.user_id`, אין טבלת חברים, וכל המדיניות לפי בעלים |
| A4 | הכתיבה בעיקר מהשרת | **נכונה, ויותר מזה** | הדפדפן לא כותב לטבלאות בכלל (סעיף 5) |
| A5 | מצגות ולוחות סיפור ב-jsonb | **נכונה** | `slides` ו-`scenes` הן jsonb, ולכל פריט מזהה יציב (D1) |
| A6 | תמונות ב-Storage עם שורה בטבלה | **נכונה לפי הקוד** | `createImageAsset`: העלאה ואז שורה ב-`assets`. בייצור אין עדיין תמונות, כך שאין ראיה מנתונים |
| A7 | אין worker או תור, והזרימות רצות מהדפדפן | **נכונה** | `render.yaml` — שירות אחד; הריצה מתקדמת מ-`POST /api/runs/[id]` של עמוד הריצה. לא נבדק מול Render עצמו |
| A8 | המודל הוא OpenAI בלבד | **נכונה** | התלות היחידה של מודל היא `openai`; גם התמונות דרך `images/generations` של OpenAI |
| A9 | Postgres 15 ומעלה | **נכונה** | 17.12 |
| A10 | תוכן מצגת או לוח סיפור בעמודת jsonb אחת | **חלקית** | השקופיות והסצנות ב-jsonb אחד, אבל הכותרת בעמודה נפרדת, ובמצגת גם `theme` ובלוח סיפור גם `characters` (טקסט) |

## 11. התוספות של שלב C בבריף

### 11.1 תוצרים שנוצרו מתוך תוצרים (תוספת 1)

**בייצור: אף אחד.** אין מצגות, לוחות סיפור, תמונות או ריצות, ולכן אין manifests. ‏(גם העמודות של D3 נוספו בייצור רק ב-10.12.) **לפי הקוד, אלה הזוגות שיכולים להירשם היום:**

| מקור ← תוצר | מתי | איפה |
|---|---|---|
| בריף ← מצגת | יצירה בסטודיו או בריצה, כשיש בריף שמולא | `presentations.source_manifest` |
| בריף ← לוח סיפור | יצירה בסטודיו | `storyboards.source_manifest` |
| בריף ← תמונה | כשההנחיה של מוח התמונות שימשה ליצירה | `assets.metadata.manifest` |
| מסמך ← מצגת | רק בתבנית "מצגת ממסמך" של הריצות | `presentations.source_manifest` |
| סצנה בלוח סיפור ← תמונה | תמונת סצנה מסיפור שמור, כשהתיאור במסד זהה | `assets.metadata.manifest` |
| מצגת ← (ביקורת ← תיקון) | סבב התיקון מעדכן את אותה מצגת | `workflow_steps.output.reviewed` (D6), לא manifest |

### 11.2 תוצרים בלי פרויקט (תוספת 2)

**בייצור: 0 בכל טבלה** (`documents` ‏0 מתוך 2, ובשאר הטבלאות אין שורות). הקוד מאפשר תוצר בלי פרויקט בכל הסטודיו (`project_id` nullable), וזו ההחלטה של אמיר מ-9.12 ("מרחב אישי": תוצרים בלי פרויקט נשארים כך). המשמעות ל-S8 בסעיף 13.

### 11.3 כתיבות רב-טבלאיות שעדיין לא אטומיות (תוספת 3; D7)

**כתיבות שכולן במסד — אטומיות.** כל מה שנוגע ביותר מטבלה אחת עובר דרך פונקציה אחת: `save_document`, ‏`restore_document_version`, ‏`checkpoint_document`, ‏`create_workflow_run`, ‏`finish_workflow_step` (כולל יצירת התוצר), ‏`claim_action_proposal` ו-`finish_action_proposal`, ‏`attach_action_proposals`, והפונקציות של המכסות והתקציב. מחיקת מסמך מוחקת את הגרסאות שלו ב-cascade, באותה פקודה.

**מה שלא אטומי — וכולו נוגע במערכת חיצונית או בפרט קוסמטי:**

| כתיבה | מה עלול להישאר אחרי כשל באמצע | מה קיים היום |
|---|---|---|
| שמירת תור בשיחה: ההודעות ואז שם השיחה (`lib/ai/chat.ts`, ‏`saveTurn`) | שיחה בשם "שיחה חדשה" | השם לא קריטי, והכשל נרשם בלוג |
| הצעות של תור: נוצרות בזמן הזרם, ומקושרות להודעה אחרי שהתור נשמר (`lib/ai/tools/proposals.ts`) | הצעה בלי הודעה, "ממתינה", עד שפג תוקפה (24 שעות) | לא מוצגת ולא נמסרת לעוזר. אין משימה שמנקה (בעיה פתוחה ב-`docs/ai-and-chat.md`) |
| ביצוע הצעה: claim ← ביצוע (מסמך, בריף, תמונה או ריצה) ← סימון (`app/api/proposals/[id]/route.ts`) | התוצר נוצר וההצעה נשארת "בביצוע" | אחרי זמן קבוע מוצגת "לא ידוע" ולא מבוצעת שוב; התשובה למשתמש אומרת שהתוצאה לא נשמרה |
| תמונה: העלאה ל-Storage ← שורה ב-`assets` (`createImageAsset`) | קובץ בלי שורה, אם התהליך נפל ביניהן או שהמחיקה המפצה נכשלה | מחיקה מפצה, וכשל שלה נרשם בלוג. אין סריקת יתומים |
| תקציב: הזמנה ← קריאה למודל ← סגירה (`lib/ai/budget.ts`) | הזמנה שנשארת בגובה ההערכה | שמרני: התקציב מחושב לפי ההערכה ולא נשאר פתוח |
| שלב תמונה בריצה: `dispatched` ← תמונה ← סיום | שורת `assets` לפני שהשלב נסגר | השלב מסומן "לא ידוע", והמשתמש מחליט אם לנסות שוב |
| יצירה בסטודיו ← שמירה (בקשה נפרדת מהדפדפן) | יצירה שלא נשמרה (המכסה נוצלה) | בכוונה: המשתמש מחליט אם לשמור |

### 11.4 הטבלה `generations` (תוספת 4)

**0 שורות בייצור, ואף קוד לא קורא ממנה או כותב אליה** (אין `from("generations")` בכל הריפו). היא בסכמה עם RLS, ובשלב B המדיניות שלה עודכנה ל-`can_access_project` כמו כל השאר — רק כדי לא להשאיר חריג, ולא כי היא בשימוש. מה שהיא נועדה לשמור כבר נשמר במקום אחר: ההנחיה והפרמטרים של תמונה ב-`assets.metadata`, והעלות והתוצר של כל שלב ב-`workflow_steps`. **אותו מצב בטבלה `workflows`** (סוכני היצירה הישנים, שעמוד `/workflows` החליף בשלב 7): 0 שורות ואין קוד. בנוסף, ה-check של `assets.asset_type` מתיר `document`, ‏`presentation` ו-`other`, ובקוד נכתב רק `image`.

## 12. מה עוד לא ידוע

- **המצב בפועל ב-Render** (סעיף 8).
- **שימוש אמיתי:** אין נתונים על גודל פרויקט, תדירות ריצות או משך שלבים, ולכן גם לא על המדדים של 5.5 שקובעים אם ה-worker עוזר.
- **שיחות והודעות:** הספירה היא המשוערת של Postgres (`n_live_tup`), לא `count(*)`.
- **`rls_auto_enable`:** ההסבר שלה הוא הנחה (סעיף 4).

## 13. התאמות מוצעות לפרקים 7 ו-12 (תוספת 6) — לא ממומשות

כל התאמה כאן היא הצעה לבריף של S8, ולא החלטה. מה שהוא החלטת מוצר מסומן, ומחכה לאמיר.

1. **M1 ו-M6 כבר בוצעו (שלב B), עם חתימה אחרת.** בתכנון (7.2): `can_access_project(p uuid, min_role text default 'viewer')`. בקוד: `private.can_access_project(p_project_id uuid, p_include_deleted boolean default true)`, והמדיניות של שבע הטבלאות כבר קוראות לה. **הצעה:** לעדכן את 7.2 ואת M1/M6 ל"בוצע", להוסיף את `min_role` רק כשיגיע שיתוף, ולעדכן את ההערה "(0.3) מצב היום" ב-7.5, שתהיה לא נכונה אחרי שלב B.
2. **ה-hash ב-manifest הוא של מה שנשלח, לא של התוצר.** בקוד (`lib/provenance/build.ts`): לבריף — רק השדות שמולאו, כפי שנשלחו; למסמך — `{title, content}`; לסצנה — רק התיאור החזותי (החלטה של אמיר); לביקורת — המצגת בלי מזהים (`deckForModel`). ה-hash הוא sha256 של JSON קנוני שמחושב ב-TypeScript, כשהמפתחות ממוינים לפי סדר המחרוזות. בתכנון (7.2): `live_hash` כמראה של `content_hash` של כל טבלת סטודיו, ו"מיושן" כהשוואה אליו. שני אלה לא ייתנו אותו ערך, גם על אותו תוכן: (א) הם מכסים חלקים שונים של התוצר, ו-(ב) ‏`jsonb::text` ב-Postgres כותב JSON אחר: קודם המפתחות הקצרים, ועם רווחים. נמדד ב-PGlite: אותו אובייקט נותן `{"b": 1, "aa": 2}` ב-Postgres ו-`{"aa":2,"b":1}` ב-`canonicalJson`. **הצעה:** ב-S9, "המקור השתנה" יחושב באותה פונקציה שבנתה את הרשומה (למשל `documentEntry(המסמך החי).contentHash`), ולא מול `live_hash` כללי. ‏`content_hash` של התוצר כולו יכול להישאר כ-ETag (‏I15), אבל לא כבסיס להשוואה מול manifests.
3. **"מיושן" לפי חלק — רק קדימה.** ברשומה של D3 יש hash אחד לכל המקור ורשימת `parts`, בלי hash לכל חלק. לכן לתוצרים מתקופת D3, ‏S9 יכול לומר רק "המקור השתנה", ולא איזה חלק. ‏`part_hashes` (7.2) יתחיל רק עם S8. **הצעה:** לכתוב את זה ב-12 (M8), ולא להבטיח בממשק דיוק לפי חלק על תוצרים ישנים.
4. **`document_versions` לא יכולה לשמש כ-snapshot של גרסה ב-manifest כמו שהיא.** אין בה עמודת `revision`, כך שאי אפשר לדעת איזו שורה היא "מסמך בגרסה 7". בנוסף, הטריגר מוחק גרסאות ישנות (מעבר ל-50, ול-20 אוטומטיות), גם אם manifest מצביע עליהן — בניגוד לכלל ב-9 ("versions שמשהו מצביע עליהם לא נמחקים לעולם"). **הצעה ל-S8:** אם `artifact_versions` נבנית מ-`document_versions`, להוסיף את מונה הגרסה ל-snapshot, ולקצץ רק גרסאות שאף manifest לא מצביע עליהן. אם היא מחליפה אותה, להעביר את שש הסיבות הקיימות (`manual`, ‏`before_ai`, ‏`before_restore`, ‏`before_overwrite`, ‏`conflict_copy`, ‏`auto`) לרשימת הסיבות של 7.2, שהיום שונה מהן.
5. **למצגות וללוחות סיפור אין מונה גרסה, והשמירה "האחרון קובע".** ‏(ברשומת `storyboard` של D3 אין `revision` מסיבה זו.) ‏`current_version` ב-registry, ו-ETag לשמירה (I15, ‏D13), צריכים מונה. **הצעה:** להוסיף `revision` לשתי הטבלאות ב-M3, באותה צורה של `documents.revision` ו-`save_document` (השוואה תחת נעילת שורה ו-409), כי שם הדפוס כבר נבדק.
6. **לטבלת `artifacts` חסרה עמודת בעלים.** בתכנון יש רק `created_by_user` (‏nullable, ‏set null), וכשאין פרויקט (ה"מרחב האישי") `can_access_project` לא חלה. **הצעה:** `user_id uuid not null`, כמו בכל טבלת סטודיו, ומדיניות `user_id = auth.uid() and (project_id is null or private.can_access_project(project_id))` — אותה צורה שכבר קיימת בטבלאות הסטודיו.
7. **מחיקת פרויקט: cascade מול set null.** בתכנון, `artifacts.project_id` הוא `on delete cascade`. בטבלאות הסטודיו הוא `on delete set null`, וב-`workflow_runs` הוא `cascade` (ו-not null). היום פרויקט נמחק רק לוגית (`status='deleted'`), כך שאף אחד מאלה לא רץ בפועל. **אבל** ה-FK המורכב מ-I1 (סטודיו ← registry) ייכשל אם שני הצדדים יתנהגו אחרת במחיקה פיזית. **מה קורה לתוצרים כשפרויקט נמחק פיזית — החלטת מוצר של אמיר.** ההצעה הטכנית: שה-registry יתנהג בדיוק כמו טבלאות הסטודיו.
8. **FK מורכב עם `project_id` ריק לא נבדק** (I8; ‏MATCH SIMPLE — נבדק מול Postgres בשלב A). **הצעה:** בטבלאות קשר (S9, ‏S11) FK מורכב על `(id, user_id)` (שאף פעם לא ריק), ובנוסף check שקשר בין שני תוצרים מותר רק כששניהם באותו פרויקט, או ששניהם בלי פרויקט.
9. **`workflow_steps.artifact_id` בלי FK.** הוא יכול להצביע על מסמך או לוח סיפור שנמחקו (מחיקה פיזית קיימת בשניהם), ואין דבר שמונע זאת. **הצעה:** ב-M4, להחליף את הצמד `artifact_type`/`artifact_id` ב-FK ל-`artifacts`. זה גם הבסיס של I6.
10. **הרשאות טבלה ל-anon.** ‏M4 מתכנן `revoke insert, delete` מטבלאות הסטודיו. היום ל-anon יש בהן את כל ההרשאות (סעיף 3). **הצעה:** שה-revoke יכלול גם את anon (ובאותה הזדמנות SELECT, אם אין לו שימוש), ושה-default privileges מ-7.5 יחולו מ-M1.
11. **רשימת D7 קצרה.** כל הכתיבות הרב-טבלאיות שכולן במסד כבר ב-RPC (11.3). ה-RPC החדשים של S8 (`artifact_create`, ‏`artifact_commit`) יחליפו INSERT ו-UPDATE ישירים בארבעה מקומות בלבד: `lib/documents/create.ts`, ‏`app/api/presentations/route.ts`, ‏`app/api/storyboards/route.ts` ו-`createImageAsset`. בתמונה ההעלאה ל-Storage נשארת לפני ה-RPC, עם המחיקה המפצה הקיימת.
12. **M2 (backfill) כמעט ריק.** בייצור שני מסמכים, ותו לא. **הצעה:** להשאיר את ה-backfill בפונקציה אחת כמו שמתוכנן, ולבדוק אותו על מסד בדיקה עם נתונים סינתטיים (כמו הבדיקות ב-`tests/db/`), כי בייצור אין מה שיחשוף בו באגים.

## 14. החלטות שעולות מה-Discovery (מחכות לאמיר)

1. **`generations` ו-`workflows`:** למחוק במיגרציה של S8, או להכניס לשימוש? ‏(הפשוט ביותר: למחוק. 0 שורות, אין קוד, ומה שהן נועדו לשמור כבר נשמר במקום אחר.)
2. **`assets.asset_type`:** לצמצם את ה-check ל-`image`, או להשאיר מקום לסוגים עתידיים?
3. **מחיקה פיזית של פרויקט:** התוצרים נשארים בלי פרויקט (כמו היום בטבלאות הסטודיו), או נמחקים איתו? ‏(סעיף 13, התאמה 7.)
4. **A3 — מודל וספק ב-metadata של תמונות:** עדיין פתוח מהבריף.
