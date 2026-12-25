import { canStoreSecrets } from "checker/secrets";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import v1Router from "./routes/v1/index";
import 'dotenv/config';
import { warnCertificates } from "./utils/certificates";
import { escalateDue } from "./utils/escalation";
import { adoptOrphans } from "./utils/orgs";

declare global {
    namespace Express {
      interface Request {
        userId?: string;
        user?: any; // User object from NextAuth session
      }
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
    // Whether monitors can keep a password or header (SECRETS_KEY is set).
    secrets: canStoreSecrets(),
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

// Certificates that expire soon, once an hour. Each warning is claimed in the
// database, so a restart does not send it again.
const certificates = () => warnCertificates().catch((error) => console.error("Certificate warnings failed:", error));
setTimeout(certificates, 60_000);
setInterval(certificates, 60 * 60_000);

const port = process.env.PORT || 8000;

// What an API from before teams created in its last minutes has no team yet.
adoptOrphans().catch((error) => console.error("Adopting orphans failed:", error));

app.listen(port, () => {
  console.log(`🚀 API Server is running on http://localhost:${port}`);
  console.log(`📚 API Documentation available at http://localhost:${port}/api/v1`);
});