require("dotenv").config();
const crypto = require("crypto");
const { validateEnv } = require("./config/env");
validateEnv(); // Fail fast if required env vars are missing

const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const connectDB = require("./config/db");
const { startDeadlineMonitor } = require("./services/deadlineMonitor");
const { startJobWorker, stopJobWorker } = require("./services/jobQueue");
const { migrateOrganizations } = require("./services/organizationMigration");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { sanitizeInput } = require("./middleware/validate");

const authRoutes = require("./routes/auth");
const claimRoutes = require("./routes/claims");
const policyRoutes = require("./routes/policies");
const clinicalDocumentRoutes = require("./routes/clinicalDocuments");
const ragRoutes = require("./routes/rag");
const appealRoutes = require("./routes/appeals");
const dashboardRoutes = require("./routes/dashboard");
const auditRoutes = require("./routes/audit");
const userRoutes = require("./routes/users");
const notificationRoutes = require("./routes/notifications");
const timeStudyRoutes = require("./routes/timeStudy");
const organizationRoutes = require("./routes/organization");
const jobRoutes = require("./routes/jobs");

const mongoose = require("mongoose");

const app = express();
const PORT = process.env.PORT || 5001;

// Render/Vercel/most PaaS put one reverse proxy in front of the app. Without
// this, req.ip is the proxy's IP, so every user shares one rate-limit bucket.
app.set("trust proxy", Number(process.env.TRUST_PROXY ?? 1));
app.disable("x-powered-by");

// Request correlation ID middleware
app.use((req, res, next) => {
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
});

// Helmet for security headers
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

// CORS configuration
const allowedOrigins = process.env.NODE_ENV === "production"
  ? [process.env.CLIENT_ORIGIN].filter(Boolean)
  : [process.env.CLIENT_ORIGIN || "http://127.0.0.1:5173", "http://localhost:5173"];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json({ limit: "2mb" }));
app.use(sanitizeInput);

// Structured logging
if (process.env.NODE_ENV === "production") {
  morgan.token("body-size", (req) => (req.headers["content-length"] || "-"));
  morgan.token("request-id", (req) => req.requestId);
  app.use(morgan(`:remote-addr [:request-id] :method :url :status :response-time ms - :body-size`, { stream: process.stdout }));
} else {
  app.use(morgan("dev"));
}

// Rate limiting
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: "Too many requests. Please slow down and try again shortly." },
  })
);

// Liveness + readiness: reports 503 when MongoDB is not connected so the
// platform's health check (Render, docker compose) can restart/route around it.
app.get("/health", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? "ok" : "degraded",
    service: "claimassist-server",
    db: dbUp ? "connected" : "disconnected",
    uptime: Math.round(process.uptime()),
  });
});

// Versioned API Router
const apiV1Router = express.Router();
apiV1Router.use("/auth", authRoutes);
apiV1Router.use("/claims", claimRoutes);
apiV1Router.use("/policies", policyRoutes);
apiV1Router.use("/clinical-documents", clinicalDocumentRoutes);
apiV1Router.use("/rag", ragRoutes);
apiV1Router.use("/appeals", appealRoutes);
apiV1Router.use("/dashboard", dashboardRoutes);
apiV1Router.use("/audit", auditRoutes);
apiV1Router.use("/users", userRoutes);
apiV1Router.use("/notifications", notificationRoutes);
apiV1Router.use("/time-study", timeStudyRoutes);
apiV1Router.use("/organization", organizationRoutes);
apiV1Router.use("/jobs", jobRoutes);

app.use("/api/v1", apiV1Router);
app.use("/api", apiV1Router);

app.use(notFoundHandler);
app.use(errorHandler);

connectDB().then(async () => {
  // Bring data from before multi-hospital support into the default hospital.
  // A failure here is logged, not fatal: the app still works for new data.
  try {
    await migrateOrganizations({ log: (m) => console.log(m) });
  } catch (err) {
    console.error("[migrate] organization migration failed:", err.message);
  }

  const server = app.listen(PORT, () => {
    console.log(`[server] ClaimAssist AI backend running on http://localhost:${PORT}`);
  });
  startDeadlineMonitor();
  startJobWorker();

  function gracefulShutdown(signal) {
    console.log(`\n[server] ${signal} received — shutting down gracefully...`);
    stopJobWorker();
    server.close(() => {
      mongoose.connection.close(false).then(() => {
        console.log("[server] MongoDB connection closed.");
        process.exit(0);
      });
    });
    setTimeout(() => {
      console.error("[server] Forced shutdown after timeout.");
      process.exit(1);
    }, 10000).unref();
  }
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
});

// Last-resort safety nets: log loudly instead of dying silently. An uncaught
// exception leaves the process in an unknown state, so exit and let the
// platform restart it.
process.on("unhandledRejection", (reason) => {
  console.error("[server] Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[server] Uncaught exception:", err);
  process.exit(1);
});
