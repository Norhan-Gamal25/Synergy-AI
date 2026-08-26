/**
 * i18n type definitions for Synergy AI.
 *
 * All translation dictionaries must conform to the `Dictionary` interface.
 * This gives us compile-time safety — missing keys cause TypeScript errors,
 * not silent runtime `undefined` renders.
 */

export interface Dictionary {
  /** Metadata used in <head> and breadcrumbs */
  meta: {
    appName: string;
    tagline: string;
  };

  /** Navigation and global UI chrome */
  nav: {
    switchLanguage: string;
    logout: string;
    backToHome: string;
    /** Link shown at the bottom of the home page for professors */
    professorLogin: string;
  };

  /** Professor login form */
  auth: {
    signInTitle: string;
    signUpTitle: string;
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
    continueAs: string;
    roleStudent: string;
    roleStudentHint: string;
    roleProfessor: string;
    roleProfessorHint: string;
    professorAccessCode: string;
    createAccount: string;
    creatingAccount: string;
    haveAccount: string;
    noAccountYet: string;
    passwordMismatch: string;
    passwordsRule: string;
    /** Button label on the professor login form */
    enterDashboard: string;
    /** Error shown when professor credentials are wrong */
    invalidProfessorCredentials: string;
  };

  /** Student name-entry modal shown before entering the workspace */
  studentEntry: {
    modalTitle: string;
    modalBody: string;
    namePlaceholder: string;
    startButton: string;
    nameRequired: string;
  };

  /** Workspace page */
  workspace: {
    problemTitle: string;
    problemDescription: string;
    editorPlaceholder: string;
    runCode: string;
    submitSolution: string;
    hintRequest: string;
    outputLabel: string;
    outputEmpty: string;
    statusRunning: string;
    statusPassed: string;
    statusFailed: string;
    reviewDone: string;
    reviewBlocked: string;
    compilerMissing: string;
  };

  /** Sentinel / integrity alerts shown to the student */
  integrity: {
    pasteNotedTitle: string;
    pasteNotedBody: string;
    largePasteTitle: string;
    largePasteBody: string;
    sessionWarning: string;
    sessionLocked: string;
    sentinelClearing: string;
  };

  /** Tutor chat panel */
  tutor: {
    panelTitle: string;
    inputPlaceholder: string;
    sendButton: string;
    thinking: string;
    refusedBySentinel: string;
    networkError: string;
    emptyResponse: string;
    riskLabel: string;
    struggleLevelLabel: string;
  };

  /** ChatInterface-specific strings */
  chat: {
    codeContextActive: string;
    workContextActive: string;
    lines: string;
    ctrlEnterHint: string;
    sentinelWarningLabel: string;
    sentinelWarningTitle: string;
    detectedRules: string;
  };

  /** Landing / home page — assignment grid */
  home: {
    heroTitle: string;
    heroSubtitle: string;
    subjectCS: string;
    startAssignment: string;
    noAssignments: string;
    professorLoginLink: string;
  };

  /** Accessibility labels */
  a11y: {
    editorRegion: string;
    problemRegion: string;
    tutorRegion: string;
  };
}

