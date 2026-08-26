import type { Dictionary } from "../types";

const ar: Dictionary = {
  meta: {
    appName: "سينرجي AI",
    tagline: "منصة تطوير المهارات المؤسسية",
  },

  nav: {
    switchLanguage: "English",
    logout: "تسجيل الخروج",
    backToHome: "العودة إلى الرئيسية",
    professorLogin: "دخول الأستاذ",
  },

  auth: {
    signInTitle: "دخول الأستاذ",
    signUpTitle: "أنشئ حسابك",
    fullName: "الاسم الكامل",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    confirmPassword: "تأكيد كلمة المرور",
    continueAs: "أنا…",
    roleStudent: "طالب",
    roleStudentHint: "اعمل على الواجبات مع مساعد ذكي",
    roleProfessor: "أستاذ",
    roleProfessorHint: "أنشئ الواجبات وراقب النزاهة الأكاديمية",
    professorAccessCode: "رمز الأستاذ (إن لزم)",
    createAccount: "إنشاء الحساب",
    creatingAccount: "جارٍ إنشاء الحساب…",
    haveAccount: "لديك حساب بالفعل؟",
    noAccountYet: "مستخدم جديد في سينرجي AI؟",
    passwordMismatch: "كلمتا المرور غير متطابقتين.",
    passwordsRule: "٨ أحرف على الأقل؛ تجنّب كلمات المرور الشائعة أو الأرقام فقط.",
    enterDashboard: "الدخول إلى لوحة التحكم",
    invalidProfessorCredentials: "بريد إلكتروني أو كلمة مرور غير صحيحة.",
  },

  studentEntry: {
    modalTitle: "أهلاً! ما اسمك؟",
    modalBody: "أدخل اسمك حتى يتمكن أستاذك من متابعة تقدّمك.",
    namePlaceholder: "اسمك الكامل",
    startButton: "ابدأ الواجب",
    nameRequired: "الرجاء إدخال اسمك للمتابعة.",
  },

  workspace: {
    problemTitle: "المسألة",
    problemDescription: "الوصف",
    editorPlaceholder: "// اكتب الحل هنا…",
    runCode: "تشغيل",
    submitSolution: "إرسال",
    hintRequest: "اطلب تلميحاً",
    outputLabel: "المخرجات",
    outputEmpty: "اضغط تشغيل لتنفيذ الكود — ستظهر المخرجات هنا.",
    statusRunning: "جارٍ التشغيل…",
    statusPassed: "اجتازت جميع الاختبارات",
    statusFailed: "فشلت الاختبارات",
    reviewDone: "اكتملت المراجعة",
    reviewBlocked: "فشل فحص النزاهة",
    compilerMissing: "غير مثبت على الخادم",
  },

  integrity: {
    pasteNotedTitle: "تم تسجيل عملية لصق",
    pasteNotedBody:
      "اللصق الصغير جزء طبيعي من البرمجة — تم تسجيله بهدوء دون أي إشارة.",
    largePasteTitle: "تم اكتشاف لصق كبير",
    largePasteBody:
      "تم تسجيل هذا الحدث وقد تتم مراجعته. إذا سُئلت، كن مستعداً لشرح الكود بأسلوبك.",
    sessionWarning:
      "تمّت الإشارة إلى جلستك. تم إخطار المعلم.",
    sessionLocked:
      "تم قفل جلستك بسبب انتهاكات متكررة لقواعد النزاهة الأكاديمية.",
    sentinelClearing: "جارٍ التحقق من نزاهة الجلسة…",
  },

  tutor: {
    panelTitle: "مساعد التلميحات",
    inputPlaceholder: "صف أين أنت عالق…",
    sendButton: "اسأل",
    thinking: "يفكر…",
    refusedBySentinel:
      "خدمة الإرشاد غير متاحة مؤقتاً أثناء مراجعة جلستك.",
    networkError: "تعذّر الوصول إلى المساعد. حاول مرة أخرى.",
    emptyResponse: "لم يُرجع المساعد أي رد. حاول مرة أخرى.",
    riskLabel: "المخاطرة",
    struggleLevelLabel: "المحاولة",
  },

  chat: {
    codeContextActive: "الكود مرفق",
    workContextActive: "الحل مرفق",
    lines: "سطر",
    ctrlEnterHint: "Ctrl + Enter للإرسال",
    sentinelWarningLabel: "تم اكتشاف انتهاك للنزاهة",
    sentinelWarningTitle: "تنبيه النزاهة الأكاديمية",
    detectedRules: "القواعد المُكتشَفة",
  },

  home: {
    heroTitle: "الواجبات",
    heroSubtitle: "اختر واجباً للبدء. سيرشدك مساعد الذكاء الاصطناعي.",
    subjectCS: "برمجة",
    startAssignment: "ابدأ ←",
    noAssignments: "لا توجد واجبات منشورة بعد. عد قريباً!",
    professorLoginLink: "أستاذ؟ سجّل الدخول إلى لوحتك ←",
  },

  a11y: {
    editorRegion: "محرر الكود",
    problemRegion: "وصف المسألة",
    tutorRegion: "مساعد التلميحات",
  },
};

export default ar;

