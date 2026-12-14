import { VercelRequest, VercelResponse } from "@vercel/node";
import { query, queryOne, execute } from "../../lib/db";

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

// Middleware: Verify API key
function verifyApiKey(req: VercelRequest): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader) return false;
  const token = authHeader.replace("Bearer ", "");
  return token === process.env.OPENCODE_API_KEY;
}

// Register agent
async function registerAgent(req: VercelRequest, res: VercelResponse) {
  try {
    const { name, key } = req.body;
    if (!name || !key) {
      return res.status(400).json({ error: "name and key required" });
    }

    const result = await queryOne(
      `INSERT INTO opencode_agents (name, key, status) VALUES ($1, $2, 'ONLINE')
       ON CONFLICT (name) DO UPDATE SET key = $2, status = 'ONLINE', last_seen = NOW()
       RETURNING id, name, status`,
      [name, key]
    );

    res.status(200).json({ agent: result });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
}

// Store chat message
async function storeChat(agentId: string, role: string, content: string) {
  await execute(
    `INSERT INTO opencode_chats (agent_id, role, content) VALUES ($1, $2, $3)`,
    [agentId, role, content]
  );
}

// Forward to Groq LLM
async function forwardToGroq(messages: any[]) {
  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "mixtral-8x7b-32768",
      messages,
      temperature: 0.7,
      max_tokens: 1024,
    }),
  });

  if (!response.ok) {
    throw new Error(`Groq API error: ${response.statusText}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

// Chat handler
async function handleChat(req: VercelRequest, res: VercelResponse) {
  try {
    if (!verifyApiKey(req)) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { agentId, agentName, agentKey, messages } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "messages array required" });
    }

    let agent = null;

    // If agentId provided, fetch existing agent
    if (agentId) {
      agent = await queryOne(
        `SELECT * FROM opencode_agents WHERE id = $1`,
        [agentId]
      );
    }

    // If no agent found, try to register new one
    if (!agent && agentName && agentKey) {
      const result = await queryOne(
        `INSERT INTO opencode_agents (name, key, status) VALUES ($1, $2, 'ONLINE')
         ON CONFLICT (name) DO UPDATE SET status = 'ONLINE', last_seen = NOW()
         RETURNING id, name, status`,
        [agentName, agentKey]
      );
      agent = result;
    }

    if (!agent) {
      return res.status(404).json({ error: "Agent not found or not registered" });
    }

    // Store user message
    const lastUserMsg = messages[messages.length - 1];
    if (lastUserMsg.role === "user") {
      await storeChat(agent.id, "user", lastUserMsg.content);
    }

    // Get response from Groq
    const groqResponse = await forwardToGroq(messages);

    // Store assistant response
    await storeChat(agent.id, "assistant", groqResponse);

    // Update agent last_seen
    await execute(
      `UPDATE opencode_agents SET last_seen = NOW() WHERE id = $1`,
      [agent.id]
    );

    res.status(200).json({
      agent: {
        id: agent.id,
        name: agent.name,
        status: "ONLINE",
      },
      response: groqResponse,
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
}

// Main handler
export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method === "POST") {
    if (req.url?.includes("/register")) {
      return registerAgent(req, res);
    }
    if (req.url?.includes("/chat")) {
      return handleChat(req, res);
    }
  }

  res.status(404).json({ error: "Not found" });
}
