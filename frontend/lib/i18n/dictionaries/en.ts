import type { Dictionary } from "../types";

const en: Dictionary = {
  meta: {
    appName: "Synergy AI",
    tagline: "Enterprise Upskilling Platform",
  },

  nav: {
    switchLanguage: "العربية",
    logout: "Log out",
    backToHome: "Back to home",
    professorLogin: "Professor Login",
  },

  auth: {
    signInTitle: "Professor Login",
    signUpTitle: "Create your account",
    fullName: "Full name",
    email: "Email",
    password: "Password",
    confirmPassword: "Confirm password",
    continueAs: "I am a…",
    roleStudent: "Student",
    roleStudentHint: "Work on assignments with an AI tutor",
    roleProfessor: "Professor",
    roleProfessorHint: "Create assignments and monitor integrity",
    professorAccessCode: "Professor access code (if required)",
    createAccount: "Create account",
    creatingAccount: "Creating account…",
    haveAccount: "Already have an account?",
    noAccountYet: "New to Synergy AI?",
    passwordMismatch: "Passwords do not match.",
    passwordsRule: "At least 8 characters; avoid common or numeric-only passwords.",
    enterDashboard: "Enter Dashboard",
    invalidProfessorCredentials: "Invalid professor email or password.",
  },

  studentEntry: {
    modalTitle: "Welcome! What's your name?",
    modalBody: "Enter your name so your professor can track your progress.",
    namePlaceholder: "Your full name",
    startButton: "Start Assignment",
    nameRequired: "Please enter your name to continue.",
  },

  workspace: {
    problemTitle: "Problem",
    problemDescription: "Description",
    editorPlaceholder: "// Write your solution here…",
    runCode: "Run",
    submitSolution: "Submit",
    hintRequest: "Ask for a hint",
    outputLabel: "Output",
    outputEmpty: "Hit Run to execute your code — output appears here.",
    statusRunning: "Running…",
    statusPassed: "All tests passed",
    statusFailed: "Tests failed",
    reviewDone: "Review complete",
    reviewBlocked: "Integrity check failed",
    compilerMissing: "not installed on the server",
  },

  integrity: {
    pasteNotedTitle: "Paste noted",
    pasteNotedBody:
      "Small pastes are part of normal coding — logged silently, nothing flagged.",
    largePasteTitle: "Large paste detected",
    largePasteBody:
      "This was logged and may be reviewed. If asked, be ready to explain the code in your own words.",
    sessionWarning:
      "Your session has been flagged. A teacher has been notified.",
    sessionLocked:
      "Your session has been locked due to repeated integrity violations.",
    sentinelClearing: "Verifying session integrity…",
  },

  tutor: {
    panelTitle: "Hint Assistant",
    inputPlaceholder: "Describe where you are stuck…",
    sendButton: "Ask",
    thinking: "Thinking…",
    refusedBySentinel:
      "Tutoring is temporarily unavailable while your session is being reviewed.",
    networkError: "Could not reach the tutor. Please try again.",
    emptyResponse: "The tutor did not return a response. Please try again.",
    riskLabel: "Risk",
    struggleLevelLabel: "Attempt",
  },

  chat: {
    codeContextActive: "Code attached",
    workContextActive: "Work attached",
    lines: "lines",
    ctrlEnterHint: "Ctrl + Enter to send",
    sentinelWarningLabel: "Integrity violation detected",
    sentinelWarningTitle: "Academic Integrity Alert",
    detectedRules: "Detected rules",
  },

  home: {
    heroTitle: "Assignments",
    heroSubtitle: "Choose an assignment to begin. Your AI tutor will guide you.",
    subjectCS: "Code",
    startAssignment: "Start →",
    noAssignments: "No assignments published yet. Check back soon!",
    professorLoginLink: "Professor? Log in to your dashboard →",
  },

  a11y: {
    editorRegion: "Code editor",
    problemRegion: "Problem description",
    tutorRegion: "Hint assistant",
  },
};

export default en;

