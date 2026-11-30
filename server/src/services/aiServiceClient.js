const axios = require("axios");

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://127.0.0.1:8000";

// Shared secret the AI service checks on every /ai request (AI_SERVICE_TOKEN
// must match on both sides). Empty = no header, for local development.
const internalHeaders = () =>
  process.env.AI_SERVICE_TOKEN ? { "x-internal-token": process.env.AI_SERVICE_TOKEN } : {};

const client = axios.create({
  baseURL: `${AI_SERVICE_URL}/ai`,
  timeout: 60000, // embedding + LLM calls can be slow on first run (model load)
});
client.interceptors.request.use((config) => {
  Object.assign(config.headers, internalHeaders());
  return config;
});

// Every AI service response is normalized to { success, data } by FastAPI;
// on failure we surface FastAPI's `detail` message through errorHandler.js.
async function call(method, path, payload) {
  try {
    const res = await client.request({ method, url: path, data: payload });
    return res.data.data;
  } catch (err) {
    if (err.response) {
      const wrapped = new Error(err.response.data?.detail || "AI service request failed.");
      wrapped.status = err.response.status;
      wrapped.response = err.response;
      throw wrapped;
    }
    err.userMessage = "Could not reach the AI analysis service.";
    throw err;
  }
}

module.exports = {
  internalHeaders,
  parseClaim: (payload) => call("post", "/parse-claim", payload),
  parseClaimsBatch: (payload) => call("post", "/parse-claims-batch", payload),
  getDenialCode: (code) => client.get(`/denial-codes/${encodeURIComponent(code)}`).then((r) => r.data.data),
  extractClinicalEvidence: (payload) => call("post", "/extract-clinical-evidence", payload),
  indexPolicy: (payload) => call("post", "/index-policy", payload),
  retrievePolicy: (payload) => call("post", "/retrieve-policy", payload),
  extractRequirements: (payload) => call("post", "/extract-requirements", payload),
  matchEvidence: (payload) => call("post", "/match-evidence", payload),
  scoreAppealability: (payload) => call("post", "/score-appealability", payload),
  generateAppeal: (payload) => call("post", "/generate-appeal", payload),
  translateAppeal: (payload) => call("post", "/translate-appeal", payload),
  ombudsmanComplaint: (payload) => call("post", "/ombudsman-complaint", payload),
  generatePacket: (payload) => call("post", "/generate-packet", payload),
  gapAdvice: (payload) => call("post", "/gap-advice", payload),
  claimChat: (payload) => call("post", "/claim-chat", payload),
};
