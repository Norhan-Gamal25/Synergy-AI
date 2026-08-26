# Synergy AI

**AI Builders Challenge Submission**

## 🎯 Selected Challenge Theme
**Wild Card Challenge - Build Intelligent Systems for the Future of Work**

---

## 🚨 Problem Statement
In modern Computer Science education, instructors face a massive scaling problem. A single professor cannot provide 1-on-1 debugging help to hundreds of students. Traditional auto-graders only provide frustrating, cryptic errors that leave students stuck. On the other hand, generic AI tools (like ChatGPT) are *too* helpful—they simply write the code for the student. This completely bypasses the learning process and creates a severe academic integrity crisis. Education work needs an intelligent system that assists without doing the work for the user.

## 💡 Solution Description
Synergy AI is an enterprise-grade academic collaboration platform that transforms how computer science is taught. It features a secure, web-based coding environment with an integrated **Socratic AI Teaching Assistant (The Cat Debugger)**. 

Instead of giving away the answer, our AI uses "Graceful Degradation"—scaling from gentle hints to stronger guidance based on the student's struggle level. Furthermore, Synergy AI includes an invisible **Sentinel Anti-Cheat system** that distinguishes between normal coding behavior (copying a variable name) and academic dishonesty (pasting a massive block of code from an external LLM), instantly flagging anomalies to the professor's dashboard.

## 🧠 AI Approach and Architecture
- **Socratic Tutoring Engine:** The AI acts strictly as a guide. It is engineered with precise system prompts to refuse direct code generation for assignments, fostering critical thinking instead of rote copying.
- **RAG (Retrieval-Augmented Generation):** The AI grounds its hints in the professor's actual curriculum. Professors upload lecture PDFs via the Django Admin dashboard, which are chunked and indexed into **ChromaDB**. The tutor retrieves these chunks to ensure its advice matches the class material perfectly.
- **Multi-Agent Orchestration:** The system coordinates specialist agents to provide context-aware, safe responses.
- **Telemetry & Decision Intelligence:** The platform tracks student struggle metrics (compilation errors, idle time, paste events) to orchestrate when and how the AI intervenes, converting disjointed tasks into an outcome-driven learning system.

## 🛠️ How IBM Bob & Generative AI Were Used
This project was built through a powerful AI-collaborative workflow:
* **IBM Bob (Primary Development Tool):** IBM Bob was used as our core coding collaborator. It was utilized to write the codebase, troubleshoot complex bugs across the Next.js frontend and Django backend, and systematically refine the user interface and logic.
* **Google Gemini Pro:** Utilized for high-level architectural planning, system design, and structuring the initial multi-agent AI pipeline roadmap.

---

## 💻 Tech Stack
- **Frontend:** Next.js 16 (App Router, Turbopack), Tailwind CSS, Monaco Editor
- **Backend:** Django 5, Django Ninja (Async REST), PostgreSQL
- **AI / RAG:** LangChain, CrewAI, ChromaDB, IBM Granite / watsonx integration ready
- **Infrastructure:** Docker & Docker Compose (Sandboxed execution environments for Python, C, C++, Java)

## 🚀 Getting Started

### Prerequisites
- Docker and Docker Compose
- Node.js (for local frontend development)

### Quick Start
1. Clone the repository:
   ```bash
   git clone https://github.com/Norhan-Gamal25/Synergy-AI.git
   cd Synergy-AI
   ```
2. Set up your environment variables:
   Rename `.env.example` to `.env` in both the `frontend/` and `backend/` directories and add your API keys.
3. Build and launch the platform:
   ```bash
   docker compose up -d --build
   ```
4. Access the platform:
   - **Student Portal:** `http://localhost:3000`
   - **Professor Dashboard:** `http://localhost:3000/en/professor-login`

### Demo Video
*(Insert link to publicly accessible demo or presentation video here - Max 3 minutes)*
