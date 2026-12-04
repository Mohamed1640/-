# إعداد تسجيل Google

يحتاج تسجيل Google إلى OAuth Client ID من نوع Web application، وخادم التطبيق، ونطاق HTTPS منشور. لا تضع Client Secret في الواجهة أو في ملف HTML.

1. افتح [Google Cloud Console](https://console.cloud.google.com/) واختر مشروعًا أو أنشئ مشروعًا.
2. افتح صفحة Clients في Google Auth Platform، ثم اختر إنشاء OAuth client من نوع **Web application**.
3. في **Authorized JavaScript origins** أضف أصل موقعك المنشور، مثل `https://app.example.com` (من دون مسار مثل `/login`).
4. احفظ وانسخ قيمة **Client ID** التي تنتهي عادةً بـ `apps.googleusercontent.com`.
5. أضفها إلى متغير بيئة الخادم `GOOGLE_CLIENT_ID`، واضبط `CLIENT_ORIGIN` على نفس أصل HTTPS، ثم أعد تشغيل الخادم.
6. افتح صفحة الدخول على النطاق المنشور. سيظهر زر Google بعد أن يعيد `/api/auth/social/providers` قيمة Client ID.

النسخة المستقلة التي تفتح من ملف HTML تعمل دون خادم، لذلك تعرض زر Google معطّلًا. تسجيل الدخول الحقيقي يحتاج تحققًا من Google على الخادم. راجع [دليل Google الرسمي للحصول على Client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
