import express from "express";
import cookieParser from "cookie-parser";
import session from "express-session";
import cors from "cors";
import v1Router from "./routes/v1/index";
import 'dotenv/config';
import { escalateDue } from "./utils/escalation";

declare global {
    namespace Express {
      interface Request {
        userId?: string;
        user?: any; // User object from NextAuth session
      }
    }
  }

declare module 'express-session' {
  interface SessionData {
    oauthState?: string;
  }
}


const app = express();

// Browsers that may call this API directly. CORS_ORIGINS adds more, comma
// separated. Calls that come through the web app's own /api/v1 proxy are
// server to server and do not need an entry here.
const allowedOrigins = [
  'http://localhost:3001',
  'http://localhost:3000',
  'https://avadhi.bearerop.in',
  ...(process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean),
];

app.use(cors({
  origin: allowedOrigins,
  credentials: true, // Allow cookies to be sent
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Cookie']
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Session middleware for OAuth state management
app.use(session({
  secret: process.env.SESSION_SECRET || 'your-session-secret-change-this-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production', // Use secure cookies in production
    httpOnly: true,
    maxAge: 1000 * 60 * 15 // 15 minutes
  }
}));

// Health check endpoint
// When this process started. A free Render service that was put to sleep is
// started afresh by the next request, so a start time many hours back is the
// proof that the keep-awake request in server.ts is doing its job.
const startedAt = new Date();

app.get("/health", (req, res) => {
  res.json({ 
    status: "healthy", 
    timestamp: new Date().toISOString(),
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
    message: "API server is running" 
  });
});

app.use("/api/v1", v1Router);

// Open incidents that nobody has acknowledged climb their escalation levels.
// Checked once a minute; a run that is still going is not started again.
let escalating = false;
setInterval(async () => {
  if (escalating) return;
  escalating = true;
  try {
    await escalateDue();
  } catch (error) {
    console.error("Escalation run failed:", error);
  } finally {
    escalating = false;
  }
}, 60_000);

const port = process.env.PORT || 8000;

app.listen(port, () => {
  console.log(`🚀 API Server is running on http://localhost:${port}`);
  console.log(`📚 API Documentation available at http://localhost:${port}/api/v1`);
});