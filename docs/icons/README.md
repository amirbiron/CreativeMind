# CreativeMind favicon

העלו את כל הקבצים בתיקייה לשורש האתר, והוסיפו ל-<head>:

```html
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
```

- favicon.svg: הגרסה הראשית. ה-C מתחלף לקרם במצב כהה.
- favicon.ico: 16/32/48, לדפדפנים ישנים.
- favicon-16.png, favicon-32.png: גיבוי PNG.
- apple-touch-icon.png: 180×180, על רקע קרם (iOS לא תומך ברקע שקוף).
- icon-192.png, icon-512.png + site.webmanifest: לאנדרואיד ולהוספה למסך הבית.
