import express from "express";
import cookieSession from "cookie-session";
import dotenv from "dotenv";
import { google } from "googleapis";
import cors from "cors";

dotenv.config();

const app = express();
app.use(cors());
const PORT = 3000;

// Serve frontend (important!)
app.use(express.static("public"));

// Session setup
app.use(
  cookieSession({
    name: "session",
    keys: [process.env.SESSION_SECRET],
    maxAge: 24 * 60 * 60 * 1000,
  })
);

app.use(express.json());

// Google OAuth client
const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Start OAuth
app.get("/auth/google", (req, res) => {
  const scopes = ["https://www.googleapis.com/auth/gmail.readonly"];

  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: scopes,
  });

  res.redirect(url);
});

// OAuth callback
app.get("/auth/google/callback", async (req, res) => {
  const code = req.query.code;

  if (!code) return res.status(400).send("No code provided.");

  try {
    const { tokens } = await oauth2Client.getToken(code);
    req.session.tokens = tokens;

    // redirect to your real frontend
    res.redirect("/");
  } catch (err) {
    console.error("Error retrieving access token", err);
    res.status(500).send("Authentication failed.");
  }
});

// Require Google auth
function requireAuth(req, res, next) {
  if (!req.session || !req.session.tokens) {
    return res.status(401).json({ error: "Not authenticated with Google" });
  }
  next();
}

// Email route
app.get("/api/emails", requireAuth, async (req, res) => {
  try {
    oauth2Client.setCredentials(req.session.tokens);
    const gmail = google.gmail({ version: "v1", auth: oauth2Client });

    const listRes = await gmail.users.messages.list({
      userId: "me",
      maxResults: 10,
    });

    const messages = listRes.data.messages || [];

    const emailPromises = messages.map(async (msg) => {
      const msgRes = await gmail.users.messages.get({
        userId: "me",
        id: msg.id,
        format: "metadata",
        metadataHeaders: ["Subject", "From", "Date"],
      });

      const headers = msgRes.data.payload.headers;
      const getHeader = (name) =>
        headers.find((h) => h.name === name)?.value || "";

      return {
        id: msg.id,
        subject: getHeader("Subject"),
        from: getHeader("From"),
        date: getHeader("Date"),
        snippet: msgRes.data.snippet,
      };
    });

    const emails = await Promise.all(emailPromises);
    res.json({ emails });

  } catch (err) {
    console.error("Error fetching emails", err);
    if (err.code === 401) req.session = null;
    res.status(500).json({ error: "Failed to fetch emails" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
